// 2026.11.21 Ver. 2.4.31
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
  renderCard,
} from "./notify.ts";
import { kstFullNow } from "./shared.ts";
import { telegramCommands } from "./tg_commands.ts";
import { type BlobStore, maskSensitive, maskSensitiveUrl } from "./core.ts";
import { ADMIN_TELEGRAM_JS } from "./admin_panels.ts";
import excel, { useExcelDbForTest } from "./excel.ts";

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

Deno.test("audit masking: duplicate, encoded, mixed-case parameters; request remains unchanged", () => {
  const secret = "fixture-secret-123456";
  const input = "/excel?ch=test&q=today&key=" + secret + "&%6bey=" + secret + "&KEY=" + secret + "&access_token=" + secret;
  const url = new URL(input, "https://example.test");
  const before = url.href;
  const masked = maskSensitiveUrl(url.pathname + url.search);
  assertEquals(masked.includes(secret), false);
  const parsed = new URL(masked, url.origin);
  assertEquals(parsed.searchParams.get("ch"), "test");
  assertEquals(parsed.searchParams.get("q"), "today");
  assertEquals(parsed.searchParams.getAll("key").length, 2);
  assertEquals(url.href, before);
  assertEquals(maskSensitive("failure ?%6bey=" + secret + "&q=ok").includes(secret), false);
});

Deno.test("nested URL credentials: scrub storage, legacy reads and Telegram rendering", async () => {
  const secret = "fixture-nested-secret-123";
  const nested = "https://outer.invalid/?next=https://inner.invalid/?%6bey=" + secret;
  for (const name of ["key", "KEY", "%6bey", "access_token", "token"]) {
    const text = "https://outer.invalid/?next=https://middle.invalid/?url=https://inner.invalid/?" + name + "=" + secret + "&page=1";
    assertEquals(maskSensitive(text).includes(secret), false);
    assertEquals(maskSensitiveUrl("/?redirect=" + encodeURIComponent(text)).includes(secret), false);
    assertEquals(renderCard("warning", "fixture", { quote: text }).includes(secret), false);
  }
  const blob = createMockBlob();
  await blob.setJSON("security_audit_logs", [{ id: "legacy", path: "/?redirect=" + encodeURIComponent(nested), userAgent: nested, reason: nested }]);
  assertEquals(JSON.stringify(await readSecurityAuditLogs(blob)).includes(secret), false);
  const originalToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  Deno.env.delete("TELEGRAM_BOT_TOKEN");
  try {
    const url = new URL("https://example.test/?ch=test&q=today&redirect=" + encodeURIComponent(nested));
    await recordSecurityIncident(blob, url, new Request(url, { headers: { "user-agent": nested } }), nested);
    assertEquals(JSON.stringify(await blob.getJSON("security_audit_logs")).includes(secret), false);
  } finally {
    if (originalToken === undefined) Deno.env.delete("TELEGRAM_BOT_TOKEN");
    else Deno.env.set("TELEGRAM_BOT_TOKEN", originalToken);
  }
});

Deno.test("audit storage: redact before truncation, sanitize legacy reads without mutating storage, retain 100", async () => {
  const blob = createMockBlob();
  const secret = "fixture-secret-abcdef";
  const old = { id: "old", timestamp: "2026-11-22T00:00:00Z", kstTime: "old", ip: "192.0.2.9", method: "GET", path: "/?%6bey=" + secret, host: "example.test", reason: "?key=" + secret, extra: secret };
  await blob.setJSON("security_audit_logs", [null, old]);
  const legacy = await readSecurityAuditLogs(blob);
  assertEquals(JSON.stringify(legacy).includes(secret), false);
  assertEquals(JSON.stringify(await blob.getJSON("security_audit_logs")).includes(secret), true);
  const tokenBefore = Deno.env.get("TELEGRAM_BOT_TOKEN");
  Deno.env.delete("TELEGRAM_BOT_TOKEN");
  try {
    const url = new URL("https://example.test/?key=" + secret + "&ch=" + secret);
    const req = new Request(url, { headers: { "user-agent": "a".repeat(145) + secret, "x-excel-key": secret } });
    const record = await recordSecurityIncident(blob, url, req, "reflected " + secret);
    assertEquals(JSON.stringify(record).includes(secret), false);
    assertEquals(record.userAgent?.includes(secret.slice(0, 5)), false);
    assertEquals(JSON.stringify(await blob.getJSON("security_audit_logs")).includes(secret), false);
    for (let i = 0; i < 101; i++) await recordSecurityIncident(blob, url, req, "denied");
    assertEquals((await readSecurityAuditLogs(blob)).length, 100);
  } finally {
    if (tokenBefore === undefined) Deno.env.delete("TELEGRAM_BOT_TOKEN");
    else Deno.env.set("TELEGRAM_BOT_TOKEN", tokenBefore);
  }
});

Deno.test("audit notification: outgoing Telegram body contains no query or reflected header credential", async () => {
  const blob = createMockBlob();
  const originalFetch = globalThis.fetch;
  const names = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"];
  const previous = names.map((name) => Deno.env.get(name));
  const secret = "fixture-notification-secret";
  const nestedSecret = "fixture-nested-alert-secret";
  const nested = "https://outer.invalid/?next=https://inner.invalid/?key=" + nestedSecret;
  const bodies: string[] = [];
  Deno.env.set(names[0], "123456:fixture-only-token-abcdefghijklmnop");
  Deno.env.set(names[1], "12345678");
  globalThis.fetch = async (_input, init) => {
    bodies.push(String(init?.body || ""));
    return Response.json({ ok: true, result: { message_id: 1 } });
  };
  try {
    const url = new URL("https://example.test/?%6bey=" + secret);
    await recordSecurityIncident(blob, url, new Request(url, { headers: { "cf-connecting-ip": "192.0.2.221", "x-excel-key": secret, "user-agent": secret + " " + nested } }), secret + " " + nested);
    assertEquals(bodies.length > 0, true);
    assertEquals(bodies.join("").includes(secret), false);
    assertEquals(bodies.join("").includes(nestedSecret), false);
  } finally {
    globalThis.fetch = originalFetch;
    names.forEach((name, i) => previous[i] === undefined ? Deno.env.delete(name) : Deno.env.set(name, previous[i]!));
  }
});

Deno.test("excel audit: missing, wrong, cross-channel, blocked keys are recorded; allowed request stays silent", async () => {
  const blob = createMockBlob();
  await blob.setJSON("channel_keys", { test: "fixture-channel-key-123", other: "fixture-other-key-456" });
  await blob.setJSON("channel_access", { test: { user: "fixture", status: "active" } });
  useExcelDbForTest({ execute: async () => ({ rows: [] }), batch: async () => [] }, blob);
  const names = ["TELEGRAM_BOT_TOKEN", "EXCEL_CHAT_COMMANDS_ENABLED"];
  const previous = names.map((name) => Deno.env.get(name));
  names.forEach((name) => Deno.env.delete(name));
  try {
    for (const key of ["", "fixture-wrong-key", "fixture-other-key-456"]) {
      const url = "https://example.test/?ch=test&q=today&key=" + key;
      const response = await excel(new Request(url));
      assertEquals(response.status, 200);
      assertEquals((await response.text()).includes("권한"), true);
    }
    const allowed = await excel(new Request("https://example.test/?ch=test&q=today", { headers: { "x-excel-key": "fixture-channel-key-123" } }));
    assertEquals(await allowed.text(), "");
    assertEquals((await readSecurityAuditLogs(blob)).length, 3);
    await blob.setJSON("channel_access", { test: { user: "fixture", status: "blocked" } });
    await excel(new Request("https://example.test/?ch=test&q=today&key=fixture-channel-key-123"));
    const logs = await readSecurityAuditLogs(blob);
    assertEquals(logs.length, 4);
    assertEquals(JSON.stringify(logs).includes("fixture-channel-key-123"), false);
    // Audit failure must not change the access decision or rejection response.
    const failing = { ...blob, setJSON: async () => { throw new Error("fixture-channel-key-123"); } };
    useExcelDbForTest({}, failing);
    const originalError = console.error;
    const errors: string[] = [];
    console.error = (...args: unknown[]) => { errors.push(args.map(String).join(" ")); };
    try {
      assertEquals((await excel(new Request("https://example.test/?ch=test&q=today"))).status, 200);
      assertEquals(errors.join("").includes("fixture-channel-key-123"), false);
    } finally { console.error = originalError; }
  } finally {
    names.forEach((name, i) => previous[i] === undefined ? Deno.env.delete(name) : Deno.env.set(name, previous[i]!));
  }
});

Deno.test("admin audit renderer: all untrusted fields are literal text and display limit is 20", async () => {
  class Element {
    children: Element[] = [];
    style = { cssText: "" };
    textContent = "";
    constructor(public tag: string) {}
    set innerHTML(_value: string) { throw new Error("HTML insertion is forbidden"); }
    append(...nodes: Element[]) { this.children.push(...nodes); }
    replaceChildren() { this.children = []; this.textContent = ""; }
    text(): string { return this.textContent + this.children.map((n) => n.text()).join(""); }
  }
  const start = ADMIN_TELEGRAM_JS.indexOf("function renderSecurityLogs(");
  const end = ADMIN_TELEGRAM_JS.indexOf("async function loadSecurityLogs", start);
  const render = new Function("document", ADMIN_TELEGRAM_JS.slice(start, end) + "; return renderSecurityLogs;")({ createElement: (tag: string) => new Element(tag) });
  const malicious = '<img src=x onerror="alert(1)"><script>throw 1</script>';
  const row = { kstTime: malicious, ip: malicious, method: malicious, path: malicious, reason: malicious };
  const list = new Element("div");
  render(list, Array(25).fill(row));
  assertEquals(list.children.length, 20);
  assertEquals(list.text().includes(malicious), true);
  const tags = (el: Element): string[] => [el.tag, ...el.children.flatMap(tags)];
  assertEquals(tags(list).some((tag) => ["script", "img"].includes(tag)), false);
  const blob = createMockBlob();
  const secret = "fixture-screen-key-123";
  await blob.setJSON("security_audit_logs", [{ ...row, id: "legacy", path: "/?%6bey=" + secret, reason: "blocked" }]);
  render(list, await readSecurityAuditLogs(blob));
  assertEquals(list.text().includes(secret), false);
  render(list, []);
  assertEquals(list.text().includes("시스템 정상"), false);
});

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

Deno.test("excel denial persists audit but returns before a stalled Telegram send completes", async () => {
  const blob = createMockBlob();
  useExcelDbForTest({}, blob);
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const names = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"];
  const previous = names.map((name) => Deno.env.get(name));
  Date.now = () => originalNow() + 60_000; // Advance beyond the alert cooldown deterministically.
  Deno.env.set(names[0], "123456:fixture-only-token-abcdefghijklmnop");
  Deno.env.set(names[1], "12345678");
  let start!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => { start = resolve; });
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const tasks: Promise<unknown>[] = [];
  let returned = false, delivered = false;
  globalThis.fetch = async () => {
    start();
    await blocked;
    delivered = true;
    return Response.json({ ok: true, result: { message_id: 1 } });
  };
  const invoke = excel as (request: Request, options: { waitUntil: (task: Promise<unknown>) => void }) => Promise<Response>;
  const response = invoke(new Request("https://example.test/?ch=test&q=today&key=fixture-denied-key", {
    headers: { "cf-connecting-ip": "192.0.2.242" },
  }), { waitUntil: (task) => { tasks.push(task); } }).then((result) => { returned = true; return result; });
  try {
    await started;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assertEquals(returned, true);
    assertEquals(delivered, false);
    assertEquals(tasks.length, 1);
    const result = await response;
    assertEquals(result.status, 200);
    assertEquals((await result.text()).includes("권한"), true);
    const saved = await readSecurityAuditLogs(blob);
    assertEquals(saved.length, 1);
    assertEquals(JSON.stringify(saved).includes("fixture-denied-key"), false);
    release();
    await Promise.all(tasks);
    assertEquals(delivered, true);
  } finally {
    release();
    await response;
    await Promise.all(tasks);
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    names.forEach((name, i) => previous[i] === undefined ? Deno.env.delete(name) : Deno.env.set(name, previous[i]!));
  }
});
