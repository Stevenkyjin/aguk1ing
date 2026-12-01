// 2026.12.01 Ver. 2.4.33
// ops_toonation_test.ts — 투네이션 중계기 헬스체크, 알림 및 /status 연동 테스트.
import {
  checkDailyMorningBriefing,
  checkToonationAlerts,
  fetchToonationHealth,
  runFullDiagnostics,
  telegramStatusBody,
} from "./ops.ts";
import { telegramCommands } from "./tg_commands.ts";
import { renderCard } from "./notify.ts";
import { kstClockNow, kstDateNow } from "./shared.ts";
import type { BlobStore } from "./core.ts";

Deno.env.set("TG_COMMANDS_ENABLED", "1");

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

Deno.test("runFullDiagnostics: 정상 상태에서 5대 항목 정상 및 카드 생성", async () => {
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

    const reply = await runFullDiagnostics(blob);
    if (reply.title !== "서버 종합 점검" || reply.level !== "resolved") {
      throw new Error(`진단 제목 또는 레벨 오류: title=${reply.title}, level=${reply.level}`);
    }
    const text = (reply.body?.lines || []).join("\n");
    if (!text.includes("📡 투네이션: 🟢 연결됨")) throw new Error(`투네이션 누락: ${text}`);
    if (!text.includes("⚡ 스택/저장소: 🟢 정상")) throw new Error(`저장소 누락: ${text}`);
    if (!text.includes("⏰ 1분 크론: 🟢 정상")) throw new Error(`크론 누락: ${text}`);
    if (!text.includes("🎁 후원 대기열: 🟢 정상")) throw new Error(`대기열 누락: ${text}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("telegramCommands: /sever_maintance, /diag, /check 별칭 동작 검증", async () => {
  const originalFetch = globalThis.fetch;
  const blob = memoryBlob({
    ops_last_run_due: { at: new Date(Date.now() - 30_000).toISOString() },
  });
  const hook = telegramCommands(blob, new URL("https://example.val.run"));

  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ ok: true, connected: true, pending: 0 }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    for (const cmd of ["sever_maintance", "diag", "check"]) {
      const reply = await hook(cmd, "", "관리자");
      if (!reply || reply.title !== "서버 종합 점검") {
        throw new Error(`${cmd} 명령 처리 실패: ${JSON.stringify(reply)}`);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("renderCard: 프리미엄 카드 디자인, 레벨 배지, 구분선 및 마크다운 볼드 검증", () => {
  // 1. 긴급 장애 카드
  const card1 = renderCard("critical", "투네이션 중계기 연결 끊김", {
    facts: ["2026.10.18 16:05 KST", "Cloudflare Worker"],
    lines: ["세션이 끊겼습니다.", "• **복구 진행 중** (`code: 1006`)"],
    hint: "관리 대시보드를 확인하세요.",
  });
  if (!card1.includes("🔴 <b>[긴급] 투네이션 중계기 연결 끊김</b>")) {
    throw new Error(`긴급 배지 누락: ${card1}`);
  }
  if (!card1.includes("2026.10.18 16:05 KST │ Cloudflare Worker")) {
    throw new Error(`파이프 구분선 메타 누락: ${card1}`);
  }
  if (!card1.includes("• <b>복구 진행 중</b> (<code>code: 1006</code>)")) {
    throw new Error(`마크다운 볼드 및 코드 변환 누락: ${card1}`);
  }
  if (!card1.includes("👉 <b>조치 안내:</b> 관리 대시보드를 확인하세요.")) {
    throw new Error(`조치 안내 프리픽스 누락: ${card1}`);
  }

  // 2. 정상 복구 카드
  const card2 = renderCard("resolved", "투네이션 중계기 정상화", {
    facts: ["소요 시간 4분"],
    lines: ["정상 복구되었습니다."],
  });
  if (!card2.includes("🟢 <b>[정상 복구] 투네이션 중계기 정상화</b>")) {
    throw new Error(`정상 복구 배지 누락: ${card2}`);
  }

  // 3. 라이브 카드
  const card3 = renderCard("live", "라이브 방송 송출 시작", {
    lines: ["방송 시작"],
  });
  if (!card3.includes("🟣 <b>[LIVE] 라이브 방송 송출 시작</b>")) {
    throw new Error(`LIVE 배지 누락: ${card3}`);
  }

  // 4. 타임스탬프 형식 검증
  const dateStr = kstDateNow();
  if (!/^\d{2}\.\d{2} \d{2}:\d{2} KST$/.test(dateStr)) {
    throw new Error(`kstDateNow 형식 오류: ${dateStr}`);
  }
  const clockStr = kstClockNow();
  if (!/^\d{2}:\d{2} KST$/.test(clockStr)) {
    throw new Error(`kstClockNow 형식 오류: ${clockStr}`);
  }
});

Deno.test("checkDailyMorningBriefing: 오전 9시 안심 브리핑 리포트 생성 및 중복 발송 방지", async () => {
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

    // 1. 강제 실행 (force=true) 시 리포트 생성
    const reply = await checkDailyMorningBriefing(blob, true);
    if (!reply || reply.title !== "일일 정기 시스템 점검 리포트" || reply.level !== "resolved") {
      throw new Error(`브리핑 응답 이상: ${JSON.stringify(reply)}`);
    }
    const text = (reply.body?.lines || []).join("\n");
    if (!text.includes("장애 모니터링 결산")) throw new Error(`모니터링 결산 누락: ${text}`);
    if (!text.includes("📡 투네이션: 🟢 연결됨")) throw new Error(`투네이션 라인 누락: ${text}`);

    // 2. 저장된 날짜 확인
    const record = await blob.getJSON("ops_morning_briefing") as { date?: string; allHealthy?: boolean } | null;
    if (!record || !record.date || record.allHealthy !== true) {
      throw new Error(`브리핑 기록 저장 누락: ${JSON.stringify(record)}`);
    }

    // 3. 같은 날 재호출(force=false) 시 null 반환 (중복 발송 방지)
    const secondCall = await checkDailyMorningBriefing(blob, false);
    if (secondCall !== null) {
      throw new Error(`중복 발송 방지 실패: ${JSON.stringify(secondCall)}`);
    }

    // 4. /briefing 명령어 동작 검증
    const hook = telegramCommands(blob, new URL("https://example.val.run"));
    const cmdReply = await hook("briefing", "", "관리자");
    if (!cmdReply || cmdReply.title !== "일일 정기 시스템 점검 리포트") {
      throw new Error(`/briefing 명령어 처리 실패: ${JSON.stringify(cmdReply)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});



Deno.test("후원 1건 지연 또는 인증 중단을 알리고 대기열 복구를 알린다", async () => {
  const previousFetch = globalThis.fetch;
  const previousToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  Deno.env.set("TELEGRAM_BOT_TOKEN", "local-test-only");
  const blob = memoryBlob({telegram_settings:{chatId:"12345"}});
  let status = { connected:true, pending:1, oldestPendingAt:new Date(Date.now()-130_000).toISOString(), deliveryAuthBlocked:false };
  const active = async () => Boolean(((await blob.getJSON("telegram_alerts") ?? {}) as Record<string,unknown>).toonation_queue);
  try {
    globalThis.fetch = async input => String(input).includes("api.telegram.org") ? Response.json({ok:true,result:{message_id:7}}) : Response.json(status);
    await checkToonationAlerts(blob);
    if (!await active()) throw new Error("단건 지연 경보 누락");
    status = {...status, pending:0, deliveryAuthBlocked:false};
    await checkToonationAlerts(blob);
    if (await active()) throw new Error("복구 알림 누락");
    status.deliveryAuthBlocked=true;
    await checkToonationAlerts(blob);
    if (!await active()) throw new Error("인증 중단 경보 누락");
  } finally {
    globalThis.fetch=previousFetch;
    if (previousToken === undefined) Deno.env.delete("TELEGRAM_BOT_TOKEN");
    else Deno.env.set("TELEGRAM_BOT_TOKEN",previousToken);
  }
});
