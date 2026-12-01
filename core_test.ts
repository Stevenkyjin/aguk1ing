// 2026.12.01 Ver. 2.4.32
// core_test.ts — KST 방송일 경계 및 자동 초기화 설정 안전성 회귀 테스트.
import {
  broadcastDay,
  getAuthenticatedAdminUser,
  lastResetBoundary,
  isKst06Hour,
  loginClient,
  NO_FRAME_HEADERS,
  readAuthFailures,
  readAutoResetChannels,
  resetLoginLimits,
  sameOrigin,
  applyGlobalSecurityHeaders,
  checkCommandRateLimit,
  checkRateLimit,
  RATE_BLOCK_KEY,
  syncRateBlocks,
  maskSensitive,
  resetRateLimits,
} from "./core.ts";
import { PRIMARY_CHANNEL } from "./shared.ts";
import { sanitizeBackup } from "./ops.ts";
import { UpstashKvBlobStore } from "./storage.ts";

Deno.test("loginClient: cf-connecting-ip 만 믿고 위조 가능한 헤더는 무시한다 (1.8.3)", () => {
  const ip = (headers: Record<string, string>) =>
    loginClient(new Request("https://aguking.val.run/admin", { headers }));

  // Cloudflare 가 붙이는 헤더는 그대로 쓴다.
  if (ip({ "cf-connecting-ip": "198.51.100.5" }) !== "198.51.100.5") {
    throw new Error("cf-connecting-ip 를 읽지 못했습니다.");
  }
  // 보낸 쪽이 넣을 수 있는 헤더만 있으면 특정 IP 로 인식하지 않는다. (잠금·우회 방지)
  const forgedHeaders: Record<string, string>[] = [
    { "x-forwarded-for": "10.0.0.1" },
    { "x-real-ip": "10.0.0.2" },
    { "x-forwarded-for": "10.0.0.3, 198.51.100.9", "x-real-ip": "10.0.0.4" },
  ];
  for (const forged of forgedHeaders) {
    if (ip(forged) !== "unknown") {
      throw new Error(`위조 헤더가 IP 로 쓰였습니다: ${JSON.stringify(forged)}`);
    }
  }
  // cf-connecting-ip 가 있으면 함께 온 위조 헤더는 영향을 주지 않는다.
  if (ip({ "cf-connecting-ip": "198.51.100.5", "x-forwarded-for": "10.0.0.1" }) !== "198.51.100.5") {
    throw new Error("위조 헤더가 cf-connecting-ip 를 덮었습니다.");
  }
});

Deno.test("자동 초기화 설정이 없을 때만 기본 채널을 사용한다", async () => {
  const channels = await readAutoResetChannels({
    getJSON: async () => undefined,
  });
  if (channels.length !== 1 || channels[0] !== PRIMARY_CHANNEL) {
    throw new Error(`예상하지 못한 기본 채널: ${JSON.stringify(channels)}`);
  }
});

Deno.test("자동 초기화 설정 저장소 오류는 호출자에게 전파한다", async () => {
  const expected = new Error("simulated blob read failure");
  let caught: unknown;
  try {
    await readAutoResetChannels({
      getJSON: async () => {
        throw expected;
      },
    });
  } catch (err) {
    caught = err;
  }
  if (caught !== expected) {
    throw new Error("저장소 읽기 오류가 숨겨졌거나 다른 오류로 바뀌었습니다.");
  }
});

Deno.test("잘못된 자동 초기화 설정은 기본 채널로 대체하지 않는다", async () => {
  let rejected = false;
  try {
    await readAutoResetChannels({
      getJSON: async () => ({ channel: "unexpected" }),
    });
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("잘못된 설정을 거부하지 않았습니다.");
});

Deno.test("방송일 경계는 매일 06:00 KST다", () => {
  const before = Date.parse("2026-10-14T20:59:59.000Z");
  const boundary = Date.parse("2026-10-14T21:00:00.000Z");
  if (lastResetBoundary(before) !== Date.parse("2026-10-13T21:00:00.000Z")) {
    throw new Error("06:00 KST 직전 경계가 잘못되었습니다.");
  }
  if (lastResetBoundary(boundary) !== boundary) {
    throw new Error("06:00 KST 정각 경계가 잘못되었습니다.");
  }
  if (broadcastDay(before) !== "2026-10-14") {
    throw new Error("06:00 KST 직전 방송일이 잘못되었습니다.");
  }
  if (broadcastDay(boundary) !== "2026-10-15") {
    throw new Error("06:00 KST 정각 방송일이 잘못되었습니다.");
  }
});

Deno.test("sameOrigin: Sec-Fetch-Site 및 커스텀 헤더 기반 CSRF 방어 검증", () => {
  const targetUrl = new URL("https://aguking.val.run/admin/settings");

  // 1. 정상 Same-Origin 요청
  const validReq = new Request(targetUrl, {
    headers: { origin: "https://aguking.val.run" },
  });
  if (!sameOrigin(validReq, targetUrl)) {
    throw new Error("정상 Same-Origin 요청이 거부되었습니다.");
  }

  // 2. 다른 사이트에서 보낸 요청 (Origin 불일치)
  const crossOriginReq = new Request(targetUrl, {
    headers: { origin: "https://malicious-site.com" },
  });
  if (sameOrigin(crossOriginReq, targetUrl)) {
    throw new Error("Cross-Origin 요청이 허용되었습니다.");
  }

  // 3. 브라우저 Sec-Fetch-Site: cross-site 헤더 감지 시 즉시 차단
  const secFetchCrossReq = new Request(targetUrl, {
    headers: {
      origin: "https://aguking.val.run",
      "sec-fetch-site": "cross-site",
      "x-requested-with": "aguking-admin",
    },
  });
  if (sameOrigin(secFetchCrossReq, targetUrl)) {
    throw new Error("sec-fetch-site: cross-site 요청이 차단되지 않았습니다.");
  }

  // 4. x-requested-with 커스텀 헤더 포함 시 신뢰
  const customHeaderReq = new Request(targetUrl, {
    headers: {
      "x-requested-with": "aguking-admin",
    },
  });
  if (!sameOrigin(customHeaderReq, targetUrl)) {
    throw new Error("x-requested-with 커스텀 헤더가 신뢰되지 않았습니다.");
  }
});

Deno.test("NO_FRAME_HEADERS: 관리자 CSP 및 클릭재킹 방어 헤더 검증", () => {
  if (NO_FRAME_HEADERS["x-frame-options"] !== "DENY") {
    throw new Error("x-frame-options가 DENY로 설정되지 않았습니다.");
  }
  const csp = NO_FRAME_HEADERS["content-security-policy"];
  if (!csp || !csp.includes("frame-ancestors 'none'")) {
    throw new Error("CSP frame-ancestors 'none'이 누락되었습니다.");
  }
  if (!csp.includes("default-src 'self'")) {
    throw new Error("CSP default-src 'self' 제한이 누락되었습니다.");
  }
});

Deno.test("분산 로그인 IP 차단 동기화 검증", async () => {
  resetLoginLimits();
  const testIp = "203.0.113.199";
  const now = Date.now();

  // 1. 원격 인스턴스에서 저장된 차단 목록 시뮬레이션
  const remoteStorageData = {
    since: now - 1000,
    count: 10,
    lastAt: now - 500,
    blocked: {
      [testIp]: now + 600_000, // 10분간 차단
    },
  };

  // 2. readAuthFailures 실행 시 인메모리 분산 차단 목록에 즉시 복원됨
  readAuthFailures(remoteStorageData, now);

  // 3. getAuthenticatedAdminUser 시도시 해당 IP는 인증 계산 없이 즉각 거부
  const pw = "test-secret-pass-1234";
  const it = 10000;
  const s = crypto.getRandomValues(new Uint8Array(16));
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pw),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const h = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: s, iterations: it },
      k,
      256,
    ),
  );
  const b = (u: Uint8Array) => btoa(String.fromCharCode(...u));
  const pbkdf2Str = `pbkdf2$${it}$${b(s)}$${b(h)}`;

  Deno.env.set("ADMIN_ACCOUNTS", `admin:${pbkdf2Str}`);
  try {
    const authHeader = "Basic " + btoa(`admin:${pw}`);
    const blockedReq = new Request("https://aguking.val.run/admin", {
      headers: {
        authorization: authHeader,
        "cf-connecting-ip": testIp,
      },
    });

    const user = await getAuthenticatedAdminUser(blockedReq);
    if (user !== null) {
      throw new Error("분산 차단된 IP가 로그인을 통과했습니다.");
    }

    // 다른 IP는 정상 로그인 가능해야 함
    const normalReq = new Request("https://aguking.val.run/admin", {
      headers: {
        authorization: authHeader,
        "cf-connecting-ip": "198.51.100.5",
      },
    });
    const normalUser = await getAuthenticatedAdminUser(normalReq);
    if (normalUser !== "admin") {
      throw new Error("정상 IP의 유효한 로그인이 실패했습니다.");
    }
  } finally {
    resetLoginLimits();
    Deno.env.delete("ADMIN_ACCOUNTS");
  }
});

Deno.test("sanitizeBackup: 채널 키, 방송 화면 토큰, 텔레그램 설정을 제외한다", () => {
  const rawBackup = {
    createdAt: "2026-10-16T19:00:00.000Z",
    version: "1.8.0",
    blob: {
      channel_keys: {
        primary: "super-secret-key-1",
        secondary: "super-secret-key-2",
      },
      monitor_tokens: { primary: "testScreen" },
      telegram_settings: {
        botToken: "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11",
        chatId: "987654321",
      },
      stack_primary: {
        itemA: 10,
        itemB: 5,
      },
      announcements: ["공지사항 내용"],
    },
    excel: {},
  };

  const safeBackup = sanitizeBackup(rawBackup);

  // 1. 민감 키 제거 확인
  const blob = safeBackup.blob as Record<string, unknown>;
  if ("channel_keys" in blob) {
    throw new Error("안전 모드 백업에 channel_keys가 남아있습니다.");
  }
  if ("telegram_settings" in blob) {
    throw new Error("안전 모드 백업에 telegram_settings가 남아있습니다.");
  }
  if ("monitor_tokens" in blob) {
    throw new Error("공유용 백업에 방송 화면 토큰이 남아있습니다.");
  }

  // 2. 비민감 데이터 보존 확인
  if (!blob.stack_primary || !blob.announcements) {
    throw new Error("안전 모드 백업에서 일반 스택 및 공지 데이터가 손실되었습니다.");
  }

  // 3. 원본 객체 불변성 검증
  if (!("channel_keys" in rawBackup.blob) || rawBackup.blob.monitor_tokens.primary !== "testScreen") {
    throw new Error("sanitizeBackup이 원본 객체를 직접 변경(mutation)했습니다.");
  }
});



Deno.test("checkRateLimit: 10초 내 40회 초과 고속 플러딩(DDoS) 차단 및 리셋 검증", () => {
  resetRateLimits();
  try {
    const makeReq = () => new Request("https://aguking.val.run/?ch=아구킹", {
      headers: { "cf-connecting-ip": "203.0.113.195" },
    });

    // 1~40회까지는 정상 통과
    for (let i = 0; i < 40; i++) {
      const res = checkRateLimit(makeReq());
      if (res.limited) throw new Error(`${i + 1}회차 요청에서 비정상적으로 차단되었습니다.`);
    }

    // 41회차에서 속도 제한 발동
    const blocked = checkRateLimit(makeReq());
    if (!blocked.limited) throw new Error("41회차 요청이 차단되지 않았습니다.");
    if (typeof blocked.retryAfter !== "number" || blocked.retryAfter <= 0) {
      throw new Error("retryAfter 값이 올바르게 반환되지 않았습니다.");
    }

    // 다른 IP는 정상 통과 가능해야 함
    const otherReq = new Request("https://aguking.val.run/?ch=아구킹", {
      headers: { "cf-connecting-ip": "203.0.113.196" },
    });
    if (checkRateLimit(otherReq).limited) {
      throw new Error("다른 정상 IP가 함께 차단되었습니다.");
    }

    // 리셋 후 다시 허용
    resetRateLimits();
    if (checkRateLimit(makeReq()).limited) {
      throw new Error("resetRateLimits 후에도 차단이 유지되었습니다.");
    }
  } finally {
    resetRateLimits();
  }
});

Deno.test("checkCommandRateLimit: Nightbot 명령은 채널+유저 기준으로 제한하고 한 IP 로 묶지 않는다", () => {
  resetRateLimits();
  try {
    // 모든 요청이 같은 Nightbot 서버 IP + 같은 채널로 들어오지만 유저가 다르다.
    const cmdReq = (user: string) =>
      new Request("https://aguking-stack.val.run/?ch=aguking", {
        headers: {
          "cf-connecting-ip": "203.0.113.50", // 전부 같은 IP (Nightbot 서버)
          "nightbot-user": `name=${user}&displayName=${user}&userLevel=regular`,
        },
      });

    // alice 가 한도(12/10초)를 초과해 차단되어도
    let aliceBlocked = false;
    for (let i = 0; i < 20; i++) {
      if (checkCommandRateLimit(cmdReq("alice")).limited) aliceBlocked = true;
    }
    if (!aliceBlocked) throw new Error("한 유저의 명령 폭주가 차단되지 않았습니다.");

    // 같은 IP·채널의 다른 유저 bob 은 영향을 받지 않아야 한다.
    if (checkCommandRateLimit(cmdReq("bob")).limited) {
      throw new Error("한 유저 차단이 같은 IP 의 다른 시청자까지 막았습니다.");
    }

    // Nightbot 유저 헤더가 없으면 IP 기준으로 되돌아간다. (낮은 한도가 아니라 공개 한도)
    const noUser = new Request("https://aguking-stack.val.run/?ch=aguking", {
      headers: { "cf-connecting-ip": "203.0.113.51" },
    });
    if (checkCommandRateLimit(noUser).limited) {
      throw new Error("유저 헤더 없는 첫 요청이 곧바로 차단되었습니다.");
    }
  } finally {
    resetRateLimits();
  }
});

Deno.test("syncRateBlocks: 차단을 인스턴스 간에 blob 으로 공유한다", async () => {
  resetRateLimits();
  // 간단한 메모리 blob 스텁
  const store = new Map<string, unknown>();
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? store.get(k) : null),
    setJSON: (k: string, v: unknown) => {
      store.set(k, JSON.parse(JSON.stringify(v)));
      return Promise.resolve();
    },
  };
  try {
    // 인스턴스 A: 한 IP 를 한도 초과로 차단시킨다.
    const reqA = new Request("https://aguking-stack.val.run/x", {
      headers: { "cf-connecting-ip": "203.0.113.77" },
    });
    let blocked = false;
    for (let i = 0; i < 45; i++) if (checkRateLimit(reqA).limited) blocked = true;
    if (!blocked) throw new Error("한도 초과가 차단되지 않았습니다.");

    // A 가 동기화하면 차단이 blob 에 올라간다.
    await syncRateBlocks(blob);
    const stored = store.get(RATE_BLOCK_KEY) as Record<string, number>;
    if (!stored || !stored["ip:203.0.113.77"]) {
      throw new Error("차단이 blob 에 공유되지 않았습니다.");
    }

    // 인스턴스 B(메모리 비움)가 동기화하면 같은 IP 를 바로 차단해야 한다.
    resetRateLimits();
    if (checkRateLimit(reqA).limited) throw new Error("동기화 전인데 이미 차단됨(상태 누수).");
    await syncRateBlocks(blob);
    if (!checkRateLimit(reqA).limited) {
      throw new Error("blob 에서 가져온 차단이 다른 인스턴스에 적용되지 않았습니다.");
    }
  } finally {
    resetRateLimits();
  }
});

Deno.test("syncRateBlocks: 만료된 차단은 blob 에서 지워진다", async () => {
  resetRateLimits();
  const store = new Map<string, unknown>();
  store.set(RATE_BLOCK_KEY, { "ip:1.2.3.4": Date.now() - 1000 }); // 이미 만료
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? store.get(k) : null),
    setJSON: (k: string, v: unknown) => {
      store.set(k, JSON.parse(JSON.stringify(v)));
      return Promise.resolve();
    },
  };
  try {
    await syncRateBlocks(blob);
    const stored = store.get(RATE_BLOCK_KEY) as Record<string, number>;
    if (stored["ip:1.2.3.4"]) throw new Error("만료된 차단이 남아 있습니다.");
  } finally {
    resetRateLimits();
  }
});

Deno.test("applyGlobalSecurityHeaders: 전역 웹 보안 헤더 및 HSTS 주입 검증", () => {
  const baseRes = new Response("ok", { status: 200, headers: { "content-type": "text/plain" } });
  const httpsUrl = new URL("https://aguking-stack.val.run/");
  const secured = applyGlobalSecurityHeaders(baseRes, httpsUrl);

  if (secured.headers.get("x-content-type-options") !== "nosniff") {
    throw new Error("x-content-type-options 헤더 누락");
  }
  if (secured.headers.get("x-xss-protection") !== "1; mode=block") {
    throw new Error("x-xss-protection 헤더 누락");
  }
  if (secured.headers.get("referrer-policy") !== "strict-origin-when-cross-origin") {
    throw new Error("referrer-policy 헤더 누락");
  }
  if (secured.headers.get("x-protected-by") !== "Stevenkyjin-Proprietary-Armor") {
    throw new Error("x-protected-by 저작권 방어 헤더 누락");
  }
  if (!secured.headers.get("strict-transport-security")?.includes("max-age=31536000")) {
    throw new Error("HSTS (strict-transport-security) 헤더 누락");
  }
});

Deno.test("maskSensitive: 토큰, 쿼리 시크릿, GitHub 토큰 및 비밀번호 해시 마스킹 검증", () => {
  const sample = "Error at https://api.telegram.org/bot123456789:ABCdefGHIjklMNOpqrSTUvwxYZ123456789/send " +
    "with ?key=super_secret_channel_key and token=ghp_123456789012345678901234567890123456 " +
    "and hash=pbkdf2$600000$c2FsdHNhbHQ=$aGFzaGFzaA== and Bearer my_oauth_token_123";

  const masked = maskSensitive(sample);

  if (masked.includes("123456789:ABCdefGHI")) {
    throw new Error("텔레그램 봇 토큰이 마스킹되지 않았습니다: " + masked);
  }
  if (masked.includes("super_secret_channel_key")) {
    throw new Error("쿼리 key가 마스킹되지 않았습니다: " + masked);
  }
  if (masked.includes("ghp_1234567890")) {
    throw new Error("GitHub 토큰이 마스킹되지 않았습니다: " + masked);
  }
  if (masked.includes("c2FsdHNhbHQ=")) {
    throw new Error("PBKDF2 해시가 마스킹되지 않았습니다: " + masked);
  }
  if (masked.includes("my_oauth_token_123")) {
    throw new Error("Bearer 토큰이 마스킹되지 않았습니다: " + masked);
  }
});

Deno.test("isKst06Hour: 한국 시각 기준 06시대(06:00~06:59)만 정확히 true 반환 검증", () => {
  // 06:00:00 KST = UTC 21:00:00
  const kst0600 = Date.parse("2026-10-20T21:00:00.000Z");
  // 06:30:00 KST = UTC 21:30:00
  const kst0630 = Date.parse("2026-10-20T21:30:00.000Z");
  // 06:59:59 KST = UTC 21:59:59
  const kst0659 = Date.parse("2026-10-20T21:59:59.000Z");

  if (!isKst06Hour(kst0600)) throw new Error("06:00:00 KST가 false로 판정됨");
  if (!isKst06Hour(kst0630)) throw new Error("06:30:00 KST가 false로 판정됨");
  if (!isKst06Hour(kst0659)) throw new Error("06:59:59 KST가 false로 판정됨");

  // 다른 시간대는 모두 false
  const kst0559 = Date.parse("2026-10-20T20:59:59.000Z"); // 05:59 KST
  const kst0700 = Date.parse("2026-10-20T22:00:00.000Z"); // 07:00 KST
  const kst1200 = Date.parse("2026-10-20T03:00:00.000Z"); // 12:00 KST
  const kst0000 = Date.parse("2026-10-20T15:00:00.000Z"); // 00:00 KST

  if (isKst06Hour(kst0559)) throw new Error("05:59:59 KST가 true로 판정됨");
  if (isKst06Hour(kst0700)) throw new Error("07:00:00 KST가 true로 판정됨");
  if (isKst06Hour(kst1200)) throw new Error("12:00:00 KST가 true로 판정됨");
  if (isKst06Hour(kst0000)) throw new Error("00:00:00 KST가 true로 판정됨");
});

Deno.test("UpstashKvBlobStore.list: 다중 SCAN 커서와 glob 특수문자 prefix 를 안전하게 처리한다", async () => {
  const originalFetch = globalThis.fetch;
  const seenCommands: unknown[][] = [];
  globalThis.fetch = async (_input, init) => {
    const cmd = JSON.parse(String(init?.body || "[]")) as unknown[];
    seenCommands.push(cmd);
    if (cmd[1] === "0") {
      return Response.json({
        result: ["17", ["stack_[a]*_1", "stack_[a]*_2", "stack_other"]],
      });
    }
    return Response.json({
      result: ["0", ["stack_[a]*_2", "stack_[a]*_3"]],
    });
  };
  try {
    const kv = new UpstashKvBlobStore("https://kv.example/", "test-token");
    const list = await kv.list("stack_[a]*_");
    if (
      JSON.stringify(list) !==
        JSON.stringify([
          { key: "stack_[a]*_1" },
          { key: "stack_[a]*_2" },
          { key: "stack_[a]*_3" },
        ])
    ) {
      throw new Error(`예상과 다른 KV list 결과: ${JSON.stringify(list)}`);
    }
    if (seenCommands[0]?.[3] !== "stack_\\[a\\]\\*_*") {
      throw new Error(`glob 이스케이프가 누락됨: ${JSON.stringify(seenCommands[0])}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
