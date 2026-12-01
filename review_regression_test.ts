// 2026.12.01 Ver. 2.4.33
import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type BlobStore, canEditFromNightbot, canToggleFromNightbot, resetRateLimits, sleep } from "./core.ts";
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

Deno.test("미등록 API는 채널 선택 여부와 관계없이 404를 반환한다", async () => {
  resetRateLimits();
  const { blob } = memoryBlob();
  for (const path of ["/api", "/api/unused", "/api/unused?ch=test"]) {
    const res = await handleRequest(new Request(new URL(path, "http://localhost")), blob);
    assertEquals(res.status, 404);
  }
});

Deno.test("채널 키가 유효해도 Nightbot 헤더가 없는 요약 조회는 HTTP 200 빈 본문을 반환한다", async () => {
  const { blob } = memoryBlob({
    channel_keys: { [PRIMARY_CHANNEL]: "summary-channel-key" },
    [SUMMARY_COOLDOWN_KEY]: {
      lastAt: Date.now(),
      cachedText: "cached-summary",
    },
  });
  const response = await handleRequest(
    new Request(
      `http://localhost/?ch=${
        encodeURIComponent(PRIMARY_CHANNEL)
      }&q=요약&force=1&key=summary-channel-key`,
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
    globalThis.fetch = ((input, init) => {
      calls++;
      assertEquals(new URL(String(input)).search, "");
      assertEquals(new Headers(init?.headers).get("x-goog-api-key"), "local-test-only");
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
    const summary = await response.json();
    assertEquals(summary.summary, "💡 new-summary");
    assertEquals(Object.hasOwn(summary, "geminiError"), false);
    assertEquals(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousStack === undefined) Deno.env.delete("STACK_API_SECRET");
    else Deno.env.set("STACK_API_SECRET", previousStack);
    if (previousGemini === undefined) Deno.env.delete("GEMINI_API_KEY");
    else Deno.env.set("GEMINI_API_KEY", previousGemini);
  }
});

Deno.test("요약 제공자 장애 시 공개 응답과 로그에서 외부 응답 본문을 제외한다", async () => {
  resetRateLimits();
  const { blob } = memoryBlob({
    ytchat_state: { videoId: "review", startedAt: new Date().toISOString() },
  });
  const oldKey = Deno.env.get("GEMINI_API_KEY");
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const logs: string[] = [];
  try {
    Deno.env.set("GEMINI_API_KEY", "local-test-only");
    globalThis.fetch = () => Promise.resolve(new Response("provider-diagnostic-fixture", { status: 503 }));
    console.error = (...args: unknown[]) => logs.push(args.join(" "));
    const res = await handleRequest(new Request("http://localhost/api/summary"), blob);
    const body = await res.json();
    assertEquals(res.status, 200);
    assert(typeof body.summary === "string" && body.summary.length > 0);
    assertEquals(Object.hasOwn(body, "geminiError"), false);
    assert(logs.some((line) => line.includes("503")));
    assert(![JSON.stringify(body), ...logs].join(" ").includes("provider-diagnostic-fixture"));
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    if (oldKey === undefined) Deno.env.delete("GEMINI_API_KEY");
    else Deno.env.set("GEMINI_API_KEY", oldKey);
  }
});

Deno.test("나이트봇 직접 조회는 무음이고 수맘 명령은 채팅에서도 제외한다", async () => {
  resetRateLimits();
  const keys = { "아구": "fixture-primary", "아구이뽀": "fixture-secondary" };
  const { blob } = memoryBlob({
    channel_keys: keys,
    [CHAT_ACTIVITY_KEY]: {
      authors: {
        viewer1: { author: "시청자1", count: 10, firstAt: "2026-11-03T01:00:00Z", lastAt: "2026-11-03T01:30:00Z" },
      },
    },
  });
  function request(channel: keyof typeof keys, q: string, headers?: HeadersInit) {
    const url = new URL("http://localhost/");
    url.search = new URLSearchParams({ ch: channel, key: keys[channel], q, user: "테스트시청자" }).toString();
    return handleRequest(new Request(url, { headers }), blob);
  }

  for (const q of ["스택", "!스택", "출석", "참여", "스택 추가 10", "수맘"]) {
    const response = await request("아구", q);
    assertEquals(response.status, 200);
    assertEquals(await response.text(), "", q);
  }

  const viewer = { "Nightbot-User": "name=viewer&userLevel=subscriber" };
  const lookup = await request("아구", "스택", viewer);
  assertEquals(lookup.status, 200);
  assert((await lookup.text()).includes("없음"));

  for (const q of ["수맘", "!수맘", "!수맘시청", "!내시청", "!내기록"]) {
    const response = await request("아구이뽀", q, viewer);
    assertEquals(response.status, 200);
    assertEquals(await response.text(), "", q);
  }

  const denied = await handleRequest(new Request("http://localhost/?ch=unauthorized_streamer&q=수맘"), blob);
  assertEquals(denied.status, 200);
  assert((await denied.text()).includes("Copyright (c)"));
});

Deno.test("나이트봇 변경과 점검 전환에 같은 사용자 등급을 적용한다", () => {
  const channel = { "Nightbot-Channel": "name=test" };
  const cases: [HeadersInit, boolean][] = [
    [{}, true], // 이 함수는 공개 경로의 채널 키·헤더 검사 이후에 사용한다.
    [channel, false],
    [{ ...channel, "Nightbot-User": "" }, false],
    [{ "Nightbot-User": "name=viewer" }, false],
    [{ "Nightbot-User": "userLevel=subscriber" }, false],
    [{ "Nightbot-User": "userLevel=regular" }, true],
    [{ ...channel, "Nightbot-User": "userLevel=moderator" }, true],
    [{ "Nightbot-User": "userLevel=OWNER" }, true],
  ];
  for (const [headers, allowed] of cases) {
    const request = new Request("http://localhost/", { headers });
    assertEquals(canEditFromNightbot(request), allowed);
    assertEquals(canToggleFromNightbot(request), allowed);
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

Deno.test("일일 초기화는 미설정 또는 공백을 제거한 1에서만 활성화된다", () => {
  const origCron = Deno.env.get("CRON_RESET_ENABLED");
  try {
    Deno.env.delete("CRON_RESET_ENABLED");
    assertEquals(cronResetEnabled(), true);
    for (const value of ["1", " 1 ", "0", "", "true"]) {
      Deno.env.set("CRON_RESET_ENABLED", value);
      assertEquals(cronResetEnabled(), value.trim() === "1");
    }
  } finally {
    if (origCron !== undefined) Deno.env.set("CRON_RESET_ENABLED", origCron);
    else Deno.env.delete("CRON_RESET_ENABLED");
  }
});
