// 2026.10.16 Ver. 1.8.5
// ops_toonation_test.ts — 투네이션 중계기 헬스체크, 알림 및 /status 연동 테스트.
import {
  checkToonationAlerts,
  fetchToonationHealth,
  telegramStatusBody,
} from "./ops.ts";
import type { BlobStore } from "./core.ts";

function memoryBlob(init: Record<string, unknown> = {}): BlobStore & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...init };
  return {
    data,
    getJSON: async (key: string) => data[key],
    setJSON: async (key: string, value: unknown) => {
      data[key] = value;
    },
    delete: async (key: string) => {
      delete data[key];
    },
    list: async (prefix = "") => {
      return Object.keys(data)
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key }));
    },
  } as unknown as BlobStore & { data: Record<string, unknown> };
}

Deno.test("fetchToonationHealth: 정상 연결 상태 파싱", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            connected: true,
            pending: 0,
            lastError: null,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    const res = await fetchToonationHealth();
    if (!res.ok || !res.data || res.data.connected !== true || res.data.pending !== 0) {
      throw new Error(`정상 응답 파싱 실패: ${JSON.stringify(res)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("fetchToonationHealth: 웹소켓 끊김 상태 (503) 파싱", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: false,
            connected: false,
            pending: 2,
            lastError: "Connection closed",
          }),
          { status: 503, headers: { "content-type": "application/json" } },
        ),
      );

    const res = await fetchToonationHealth();
    if (res.ok !== false || !res.data || res.data.connected !== false) {
      throw new Error(`연결 끊김 파싱 실패: ${JSON.stringify(res)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("fetchToonationHealth: 네트워크 오류 또는 타임아웃 처리", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () => Promise.reject(new Error("The operation was aborted due to timeout"));

    const res = await fetchToonationHealth();
    if (res.ok !== false || !res.error || !res.error.includes("응답 시간 초과")) {
      throw new Error(`타임아웃 처리 실패: ${JSON.stringify(res)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("checkToonationAlerts: 연결 끊김 시 장애 등록, 정상 시 자동 해결", async () => {
  const originalFetch = globalThis.fetch;
  const originalToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  Deno.env.set("TELEGRAM_BOT_TOKEN", "123456:fake_token");

  const blob = memoryBlob({
    telegram_settings: { chatId: 123456, threadId: 1 },
  });

  try {
    // 1. 연결 끊김 감지 -> toonation_listener 문제 등록
    globalThis.fetch = (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.telegram.org")) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ ok: false, connected: false, pending: 0 }),
          { status: 503, headers: { "content-type": "application/json" } },
        ),
      );
    };

    await checkToonationAlerts(blob);
    const alertsAfterDown = (await blob.getJSON("telegram_alerts") || {}) as Record<string, unknown>;
    if (!alertsAfterDown["toonation_listener"]) {
      throw new Error("투네이션 웹소켓 끊김 알림이 등록되지 않았습니다.");
    }

    // 2. 정상 복구 감지 -> toonation_listener 문제 해결
    globalThis.fetch = (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.telegram.org")) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, result: { message_id: 1000 } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ ok: true, connected: true, pending: 0, lastError: null }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    };

    await checkToonationAlerts(blob);
    const alertsAfterUp = (await blob.getJSON("telegram_alerts") || {}) as Record<string, unknown>;
    if (alertsAfterUp["toonation_listener"]) {
      throw new Error("투네이션 복구 후 알림이 정상적으로 해결(제거)되지 않았습니다.");
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken) Deno.env.set("TELEGRAM_BOT_TOKEN", originalToken);
    else Deno.env.delete("TELEGRAM_BOT_TOKEN");
  }
});

Deno.test("checkToonationAlerts: 후원 대기열 3건 이상 누적 시 지연 경보", async () => {
  const originalFetch = globalThis.fetch;
  const originalToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  Deno.env.set("TELEGRAM_BOT_TOKEN", "123456:fake_token");

  const blob = memoryBlob({
    telegram_settings: { chatId: 123456, threadId: 1 },
  });

  try {
    globalThis.fetch = (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api.telegram.org")) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            connected: true,
            pending: 4,
            lastError: "Nightbot rate limit",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    };

    await checkToonationAlerts(blob);
    const alerts = (await blob.getJSON("telegram_alerts") || {}) as Record<string, unknown>;
    if (!alerts["toonation_queue"]) {
      throw new Error("대기열 지연 알림이 등록되지 않았습니다.");
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken) Deno.env.set("TELEGRAM_BOT_TOKEN", originalToken);
    else Deno.env.delete("TELEGRAM_BOT_TOKEN");
  }
});

Deno.test("telegramStatusBody: /status 본문에 투네이션 및 4대 핵심 항목 포함", async () => {
  const originalFetch = globalThis.fetch;
  const blob = memoryBlob({
    ops_last_run_due: { at: new Date(Date.now() - 30_000).toISOString() },
  });

  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ ok: true, connected: true, pending: 0 }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    const body = await telegramStatusBody(blob);
    const text = (body.lines || []).join("\n");
    if (!text.includes("📡 투네이션: 🟢 연결됨")) {
      throw new Error(`투네이션 상태 라인 누락: ${text}`);
    }
    if (!text.includes("⚡ 스택 엔진: 🟢 정상")) {
      throw new Error(`스택 엔진 라인 누락: ${text}`);
    }
    if (!text.includes("⏰ 크론 발송: 🟢 정상")) {
      throw new Error(`크론 발송 라인 누락: ${text}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
