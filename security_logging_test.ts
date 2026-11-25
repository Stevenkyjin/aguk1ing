// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 보안 감사 로깅 (시간, 요청 경로, 클라이언트 IP) 단위 테스트
 */
import { assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  extractClientIp,
  readSecurityAuditLogs,
  recordSecurityIncident,
} from "./notify.ts";
import { kstFullNow } from "./shared.ts";
import { telegramCommands } from "./tg_commands.ts";
import { type BlobStore } from "./core.ts";

Deno.env.set("TG_COMMANDS_ENABLED", "1");

function createMockBlob(): BlobStore {
  const store = new Map<string, string>();
  return {
    async getJSON(key: string): Promise<unknown> {
      const v = store.get(key);
      return v ? JSON.parse(v) : null;
    },
    async setJSON(key: string, value: unknown): Promise<void> {
      store.set(key, JSON.stringify(value));
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
  };
}

Deno.test("extractClientIp: 다양한 프록시 헤더로부터 정확한 클라이언트 IP 추출", () => {
  // 1. Cloudflare cf-connecting-ip 우선
  const req1 = new Request("https://aguking-stack.val.run/", {
    headers: {
      "cf-connecting-ip": "1.2.3.4",
      "x-forwarded-for": "5.6.7.8, 9.10.11.12",
      "x-real-ip": "13.14.15.16",
    },
  });
  assertEquals(extractClientIp(req1), "1.2.3.4");

  // 2. cf-connecting-ip 없을 때 x-real-ip
  const req2 = new Request("https://aguking-stack.val.run/", {
    headers: {
      "x-real-ip": "13.14.15.16",
      "x-forwarded-for": "5.6.7.8, 9.10.11.12",
    },
  });
  assertEquals(extractClientIp(req2), "13.14.15.16");

  // 3. x-forwarded-for 첫 번째 IP 추출
  const req3 = new Request("https://aguking-stack.val.run/", {
    headers: {
      "x-forwarded-for": "5.6.7.8, 9.10.11.12",
    },
  });
  assertEquals(extractClientIp(req3), "5.6.7.8");

  // 4. 헤더가 없는 경우 unknown 반환
  const req4 = new Request("https://aguking-stack.val.run/");
  assertEquals(extractClientIp(req4), "unknown");
});

Deno.test("kstFullNow: 한국 표준시 YYYY-MM-DD HH:mm:ss KST 포맷 검증", () => {
  const kst = kstFullNow();
  assertMatch(kst, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} KST$/);
});

Deno.test("recordSecurityIncident: 시간, 요청 경로, 클라이언트 IP가 포함된 영구 감사 로그 저장", async () => {
  const blob = createMockBlob();
  const testUrl = new URL("https://aguking-stack.val.run/?ch=other_streamer");
  const testReq = new Request(testUrl.href, {
    method: "GET",
    headers: {
      "cf-connecting-ip": "211.234.123.45",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    },
  });

  const record = await recordSecurityIncident(
    blob,
    testUrl,
    testReq,
    "타 채널 무단 사용 (Channel-Lock)",
  );

  assertEquals(record.ip, "211.234.123.45");
  assertEquals(record.method, "GET");
  assertEquals(record.path, "/?ch=other_streamer");
  assertEquals(record.host, "aguking-stack.val.run");
  assertEquals(record.reason, "타 채널 무단 사용 (Channel-Lock)");
  assertMatch(record.kstTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} KST$/);

  // 저장소(Blob) 조회 검증
  const logs = await readSecurityAuditLogs(blob);
  assertEquals(logs.length, 1);
  assertEquals(logs[0].ip, "211.234.123.45");
  assertEquals(logs[0].path, "/?ch=other_streamer");
  assertEquals(logs[0].reason, "타 채널 무단 사용 (Channel-Lock)");
});

Deno.test("tg_commands: /security 및 /audit 명령어 응답 검증", async () => {
  const blob = createMockBlob();
  const dummyUrl = new URL("https://aguking-stack.val.run/");
  const cmdHandler = telegramCommands(blob, dummyUrl);

  // 1. 기록이 없을 때
  const emptyReply = await cmdHandler("security", "", "admin_user");
  assertEquals(emptyReply?.title, "최근 보안 차단 기록이 없어요");

  // 2. 기록이 1건 이상 발생한 뒤
  const testUrl = new URL("https://aguking-stack.val.run/api/donation");
  const testReq = new Request(testUrl.href, {
    method: "POST",
    headers: { "cf-connecting-ip": "112.187.99.10" },
  });
  await recordSecurityIncident(blob, testUrl, testReq, "비인가 시크릿 키 불일치");

  const reply = await cmdHandler("security", "", "admin_user");
  assertEquals(reply?.title, "최근 보안 차단 기록");
  const lines = (reply?.body as { lines: string[] }).lines.join("\n");
  assertEquals(lines.includes("112.187.99.10"), true);
  assertEquals(lines.includes("[POST] /api/donation"), true);
  assertEquals(lines.includes("비인가 시크릿 키 불일치"), true);

  // /audit 별칭도 동일하게 동작
  const auditReply = await cmdHandler("audit", "", "admin_user");
  assertEquals(auditReply?.title, "최근 보안 차단 기록");
});

Deno.test("goal.ts: renderGoalOverlay 및 renderGoalAdmin 인라인 스크립트 탈출 방어 (< 이스케이프)", async () => {
  const { renderGoalOverlay, renderGoalAdmin } = await import("./goal.ts");
  const maliciousChannel = "</script><script>alert('xss')</script>";

  const overlayHtml = renderGoalOverlay(maliciousChannel);
  assertEquals(overlayHtml.includes("</script><script>"), false);
  assertEquals(overlayHtml.includes("\\u003c/script>"), true);

  const adminHtml = renderGoalAdmin(maliciousChannel, 100000);
  assertEquals(adminHtml.includes("</script><script>"), false);
  assertEquals(adminHtml.includes("\\u003c/script>"), true);
});
