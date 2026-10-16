// 2026.10.16 Ver. 1.8.3
// core_test.ts — KST 방송일 경계 및 자동 초기화 설정 안전성 회귀 테스트.
import {
  broadcastDay,
  getAuthenticatedAdminUser,
  lastResetBoundary,
  loginClient,
  NO_FRAME_HEADERS,
  readAuthFailures,
  readAutoResetChannels,
  resetLoginLimits,
  sameOrigin,
} from "./core.ts";
import { PRIMARY_CHANNEL } from "./shared.ts";
import { sanitizeBackup } from "./ops.ts";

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

Deno.test("sanitizeBackup: 민감 정보(채널키, 텔레그램 설정) 제거 검증", () => {
  const rawBackup = {
    createdAt: "2026-10-16T19:00:00.000Z",
    version: "1.8.0",
    blob: {
      channel_keys: {
        primary: "super-secret-key-1",
        secondary: "super-secret-key-2",
      },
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

  // 2. 비민감 데이터 보존 확인
  if (!blob.stack_primary || !blob.announcements) {
    throw new Error("안전 모드 백업에서 일반 스택 및 공지 데이터가 손실되었습니다.");
  }

  // 3. 원본 객체 불변성 검증
  if (!("channel_keys" in rawBackup.blob)) {
    throw new Error("sanitizeBackup이 원본 객체를 직접 변경(mutation)했습니다.");
  }
});


