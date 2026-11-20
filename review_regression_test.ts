// 2026.11.20 Ver. 2.4.29
import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type BlobStore, resetRateLimits, sleep } from "./core.ts";
import { handleRequest } from "./main.ts";
import { PRIMARY_CHANNEL } from "./shared.ts";
import { SUMMARY_COOLDOWN_KEY } from "./summary.ts";
import {
  addDrawEntry,
  ATTENDANCE_KEY,
  CHAT_ACTIVITY_KEY,
  pickDrawWinner,
  readDrawState,
  startDraw,
} from "./engagement.ts";
import { restoreBackup } from "./ops.ts";
import { applyStackAction, readStack } from "./stack.ts";
import { telegramCommandsEnabled } from "./notify.ts";
import { telegramCommands } from "./tg_commands.ts";
import { cronResetEnabled } from "./cron.ts";

function memoryBlob(seed: Record<string, unknown> = {}) {
  const data = new Map(Object.entries(seed));
  const blob: BlobStore & {
    list: (prefix?: string) => Promise<{ key: string }[]>;
  } = {
    getJSON: async (key) => structuredClone(data.get(key) ?? null),
    setJSON: async (key, value) => {
      data.set(key, structuredClone(value));
    },
    delete: async (key) => {
      data.delete(key);
    },
    list: async (prefix = "") =>
      [...data.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({
        key,
      })),
  };
  return { blob, data };
}

Deno.test("요약 force: 인증 없는 요청과 위조 Nightbot 등급을 거부한다", async () => {
  resetRateLimits();
  const { blob } = memoryBlob();
  for (
    const headers of [
      new Headers(),
      new Headers({ "nightbot-user": "name=viewer&userLevel=owner" }),
    ]
  ) {
    const response = await handleRequest(
      new Request("http://localhost/api/summary?force=1", { headers }),
      blob,
    );
    assertEquals(response.status, 403);
  }
});

Deno.test("인가된 사용자의 요약 명령은 나이트봇 비활성화로 200 무음 반환", async () => {
  const { blob } = memoryBlob({
    access_users: [{ id: "summary-user", user: "요약 사용자", key: "summary-user-key", status: "active", createdAt: "2026-11-20T00:00:00Z" }],
    [SUMMARY_COOLDOWN_KEY]: {
      lastAt: Date.now(),
      cachedText: "cached-summary",
    },
  });
  const response = await handleRequest(
    new Request(
      `http://localhost/?ch=${
        encodeURIComponent(PRIMARY_CHANNEL)
      }&q=요약&force=1&key=summary-user-key`,
    ),
    blob,
  );
  assertEquals(response.status, 200);
  assertEquals(await response.text(), "");
});

Deno.test("출석 직접 등록은 key를 요구하고 공개 명단 조회는 유지한다", async () => {
  const { blob, data } = memoryBlob();
  const url = "http://localhost/attendance?user=viewer";
  assertEquals((await handleRequest(new Request(url), blob)).status, 403);
  assertEquals(data.has(ATTENDANCE_KEY), false);
  assertEquals(
    (await handleRequest(new Request("http://localhost/attendance"), blob))
      .status,
    200,
  );
  const previous = Deno.env.get("NIGHTBOT_API_SECRET");
  try {
    Deno.env.set("NIGHTBOT_API_SECRET", "local-test-only");
    const response = await handleRequest(
      new Request(url, { headers: { "x-nightbot-key": "local-test-only" } }),
      blob,
    );
    assertEquals(response.status, 200);
    assert(data.has(ATTENDANCE_KEY));
  } finally {
    if (previous === undefined) Deno.env.delete("NIGHTBOT_API_SECRET");
    else Deno.env.set("NIGHTBOT_API_SECRET", previous);
  }
});

Deno.test("추첨과 신규 응모가 겹쳐도 당첨자와 이력을 보존한다", async () => {
  const { blob } = memoryBlob();
  await startDraw(blob, "동시성 테스트");
  await addDrawEntry(blob, "A", "id-a");
  const [picked, added] = await Promise.all([
    pickDrawWinner(blob),
    addDrawEntry(blob, "B", "id-b"),
  ]);
  assert(picked.winner);
  assertEquals(added.success, true);
  const state = await readDrawState(blob);
  assertEquals(state.winner, picked.winner);
  assertEquals(state.history.length, 1);
  assertEquals(Object.keys(state.entries).length, 2);
});

Deno.test("복원 실패 롤백 이후 대기 중이던 후원 적립을 한 번 반영한다", async () => {
  const { blob } = memoryBlob({
    stack_review: { 흡연: 1 },
    history_review: [],
  });
  let ready!: () => void, resume!: () => void;
  const reached = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const blocked = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const setJSON = blob.setJSON;
  let pause = true;
  blob.setJSON = async (key, value) => {
    await setJSON(key, value);
    if (key === "stack_review" && pause) {
      pause = false;
      ready();
      await blocked;
    }
  };
  const tables = [
    "excel_items",
    "excel_logs",
    "excel_emojis",
    "excel_settings",
  ];
  let fail = true;
  const sqlite = {
    execute: async (query: string | { sql: string; args?: unknown[] }) => {
      const sql = typeof query === "string" ? query : query.sql;
      return sql.includes("sqlite_master")
        ? { columns: ["name"], rows: tables.map((table) => [table]) }
        : { columns: ["id"], rows: [[1]] };
    },
    batch: async () => {
      if (fail) {
        fail = false;
        throw new Error("injected SQL failure");
      }
      return [];
    },
  };
  const backup = {
    type: "aguking-stack-backup",
    version: 1,
    blob: { stack_review: { 흡연: 5 }, history_review: [] },
    excel: Object.fromEntries(
      tables.map((table) => [table, { columns: ["id"], rows: [[5]] }]),
    ),
  };
  // Attach the rejection assertion before intentionally failing the SQL step.
  const restoring = assertRejects(
    () => restoreBackup(blob, backup, sqlite),
    Error,
    "복원 중 오류",
  );
  await reached;
  let completed = false;
  const credit = applyStackAction(blob, "review", "추가", "흡연", 1, {
    source: "toonation",
  })
    .then((result) => {
      completed = true;
      return result;
    });
  try {
    await sleep(10);
    assertEquals(completed, false);
  } finally {
    resume();
  }
  await restoring;
  assertEquals((await credit).ok, true);
  assertEquals((await readStack(blob, "review")).흡연, 2);
});

Deno.test("서버 key로 인증한 요약 force는 캐시를 갱신한다", async () => {
  const { blob } = memoryBlob({
    ytchat_state: {
      videoId: "review",
      startedAt: new Date(Date.now() - 60_000).toISOString(),
    },
    [SUMMARY_COOLDOWN_KEY]: { lastAt: Date.now(), cachedText: "old-summary" },
  });
  const previousStack = Deno.env.get("STACK_API_SECRET");
  const previousGemini = Deno.env.get("GEMINI_API_KEY");
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    Deno.env.set("STACK_API_SECRET", "local-test-only");
    Deno.env.set("GEMINI_API_KEY", "local-test-only");
    globalThis.fetch = (() => {
      calls++;
      return Promise.resolve(
        Response.json({
          candidates: [{ content: { parts: [{ text: "new-summary" }] } }],
        }),
      );
    }) as typeof fetch;
    const response = await handleRequest(
      new Request("http://localhost/api/summary?force=1", {
        headers: { "x-stack-key": "local-test-only" },
      }),
      blob,
    );
    assertEquals(response.status, 200);
    assert((await response.text()).includes("new-summary"));
    assertEquals(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousStack === undefined) Deno.env.delete("STACK_API_SECRET");
    else Deno.env.set("STACK_API_SECRET", previousStack);
    if (previousGemini === undefined) Deno.env.delete("GEMINI_API_KEY");
    else Deno.env.set("GEMINI_API_KEY", previousGemini);
  }
});

Deno.test("나이트봇 키 인가 후 기본 무응답과 수맘 제외를 유지한다", async () => {
  const previousNightbot = Deno.env.get("NIGHTBOT_API_SECRET");
  Deno.env.set("NIGHTBOT_API_SECRET", "mock_nightbot_secret");
  try {
    resetRateLimits();
    const { blob } = memoryBlob({
      access_users: [{ id: "viewer-access", user: "이용자", key: "mock_nightbot_secret", status: "active", createdAt: "2026-11-20T00:00:00Z" }],
      [CHAT_ACTIVITY_KEY]: {
        authors: {
          viewer1: { author: "시청자1", count: 10, firstAt: "2026-11-03T01:00:00Z", lastAt: "2026-11-03T01:30:00Z" },
        },
      },
    });

    const res1 = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구") + "&q=수맘"),
      blob,
    );
    assertEquals(res1.status, 200);
    const text1 = await res1.text();
    assertEquals(text1, "");
    assert(!text1.includes("권한"));

    const res2 = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구") + "&q=!수맘"),
      blob,
    );
    assertEquals(res2.status, 200);
    const text2 = await res2.text();
    assertEquals(text2, "");

    const res3 = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구이뽀") + "&q=!수맘시청"),
      blob,
    );
    assertEquals(res3.status, 200);
    const text3 = await res3.text();
    assertEquals(text3, "");

    const origSecret = Deno.env.get("STACK_API_SECRET");
    Deno.env.set("STACK_API_SECRET", "mock_secret");
    try {
      const res4 = await handleRequest(
        new Request("https://aguking-stack.val.run/?ch=unauthorized_streamer&q=수맘"),
        blob,
      );
      assertEquals(res4.status, 200);
      const text4 = await res4.text();
      assert(text4.includes("Copyright (c)"));
    } finally {
      if (origSecret) Deno.env.set("STACK_API_SECRET", origSecret);
      else Deno.env.delete("STACK_API_SECRET");
    }

    const resStack1 = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구") + "&q=스택"),
      blob,
    );
    assertEquals(resStack1.status, 200);
    const textStack1 = await resStack1.text();
    assertEquals(textStack1, "");

    const resStack2 = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구") + "&q=!스택"),
      blob,
    );
    assertEquals(resStack2.status, 200);
    const textStack2 = await resStack2.text();
    assertEquals(textStack2, "");

    const resAttendance1 = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구") + "&q=출석&user=" + encodeURIComponent("테스트시청자1")),
      blob,
    );
    assertEquals(resAttendance1.status, 200);
    const textAttendance1 = await resAttendance1.text();
    assertEquals(textAttendance1, "");

    const resParticipation = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구") + "&q=참여&user=" + encodeURIComponent("테스트시청자3")),
      blob,
    );
    assertEquals(resParticipation.status, 200);
    const textParticipation = await resParticipation.text();
    assertEquals(textParticipation, "");

    const resStackEdit = await handleRequest(
      new Request("http://localhost/?key=mock_nightbot_secret&ch=" + encodeURIComponent("아구") + "&q=스택%20추가%2010"),
      blob,
    );
    assertEquals(resStackEdit.status, 200);
    assertEquals(await resStackEdit.text(), "");
  } finally {
    if (previousNightbot === undefined) Deno.env.delete("NIGHTBOT_API_SECRET");
    else Deno.env.set("NIGHTBOT_API_SECRET", previousNightbot);
  }
});

Deno.test("텔레그램 원격 봇 명령어 복구 및 활성화 검증 (2.4.24)", async () => {
  const origEnv = Deno.env.get("TG_COMMANDS_ENABLED");
  Deno.env.delete("TG_COMMANDS_ENABLED");
  try {
    // 1. 기본값은 활성화(true)
    assertEquals(telegramCommandsEnabled(), true);

    // 2. telegramCommands 호출 시 정상 스택 카드 반환
    const { blob } = memoryBlob();
    const hook = telegramCommands(blob, new URL("https://aguking-stack.val.run"));
    const reply = await hook("stack", "", "관리자");
    assertEquals(reply?.title, "현재 스택");

    // 3. TG_COMMANDS_ENABLED=0 로 비활성화 오버라이드 가능
    Deno.env.set("TG_COMMANDS_ENABLED", "0");
    assertEquals(telegramCommandsEnabled(), false);
    const replyDisabled = await hook("stack", "", "관리자");
    assertEquals(replyDisabled?.title, "⛔ 명령어 비활성화 (완전 셧다운)");
  } finally {
    if (origEnv !== undefined) Deno.env.set("TG_COMMANDS_ENABLED", origEnv);
    else Deno.env.delete("TG_COMMANDS_ENABLED");
  }
});

Deno.test("스택 자동 초기화 크론 및 후원/공지 수신 엔드포인트 활성화 검증 (2.4.24)", async () => {
  // 1. 크론 자동 초기화 기본값 활성화(true) 검증
  assertEquals(cronResetEnabled(), true);

  // 2. CRON_RESET_ENABLED=0 로 비활성화 오버라이드 가능
  const origCron = Deno.env.get("CRON_RESET_ENABLED");
  try {
    Deno.env.set("CRON_RESET_ENABLED", "0");
    assertEquals(cronResetEnabled(), false);
  } finally {
    if (origCron !== undefined) Deno.env.set("CRON_RESET_ENABLED", origCron);
    else Deno.env.delete("CRON_RESET_ENABLED");
  }
});
