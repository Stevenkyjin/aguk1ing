// 2026.10.31 Ver. 2.4.12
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
  pickDrawWinner,
  readDrawState,
  startDraw,
} from "./engagement.ts";
import { restoreBackup } from "./ops.ts";
import { applyStackAction, readStack } from "./stack.ts";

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

Deno.test("공개 요약 명령은 force=1로 10분 캐시를 우회하지 못한다", async () => {
  const { blob } = memoryBlob({
    [SUMMARY_COOLDOWN_KEY]: {
      lastAt: Date.now(),
      cachedText: "cached-summary",
    },
  });
  const response = await handleRequest(
    new Request(
      `http://localhost/?ch=${
        encodeURIComponent(PRIMARY_CHANNEL)
      }&q=요약&force=1`,
    ),
    blob,
  );
  assertEquals(response.status, 200);
  assert((await response.text()).includes("cached-summary"));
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
