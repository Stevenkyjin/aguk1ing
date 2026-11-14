// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.19 integrity_test.ts — 코드 무결성 및 저작권 변조 감지 단위 테스트
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  checkCodeIntegrity,
  COPYRIGHT_OWNER,
  MONITORED_CORE_FILES,
  runIntegrityCheck,
  verifyCopyrightHeader,
  verifyDeploymentAuthorization,
} from "./integrity.ts";

function memoryBlob(seed: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(seed));
  return {
    getJSON: (key: string) => Promise.resolve(store.get(key) ?? null),
    setJSON: (key: string, val: unknown) => {
      store.set(key, val);
      return Promise.resolve();
    },
    delete: (key: string) => {
      store.delete(key);
      return Promise.resolve();
    },
    list: () => Promise.resolve([...store.keys()].map((key) => ({ key }))),
  } as any;
}

Deno.test("verifyCopyrightHeader: Stevenkyjin 저작권 및 비인가 복제 금지 문구 포함 여부 검증", () => {
  const valid = `/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 */
console.log("hello");`;
  assertEquals(verifyCopyrightHeader(valid), true);

  const invalid = `// 일반 오픈소스 파일
console.log("no header");`;
  assertEquals(verifyCopyrightHeader(invalid), false);
});

Deno.test("runIntegrityCheck: 모든 모니터링 핵심 파일의 정품 저작권 헤더 무결성 검증 통과", async () => {
  const report = await runIntegrityCheck();
  assertEquals(report.owner, COPYRIGHT_OWNER);
  assertEquals(report.ok, true, `변조된 파일 감지: ${report.tampered.join(", ")}`);
  assertEquals(report.tampered.length, 0);
  assertEquals(report.results.length, MONITORED_CORE_FILES.length);
});

Deno.test("checkCodeIntegrity: 정상 상태에서는 tamper 경보가 해결(해제)됨", async () => {
  const originalFetch = globalThis.fetch;
  const originalToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const originalChatId = Deno.env.get("TELEGRAM_CHAT_ID");
  Deno.env.set("TELEGRAM_BOT_TOKEN", "mock_bot_token");
  Deno.env.set("TELEGRAM_CHAT_ID", "123456");

  globalThis.fetch = () =>
    Promise.resolve(
      new Response(JSON.stringify({ ok: true, result: { message_id: 1001 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

  const blob = memoryBlob({
    telegram_alerts: {
      code_tamper_detected: { title: "변조 경보", msgId: 999 },
    },
  });

  try {
    const report = await checkCodeIntegrity(blob);
    assertEquals(report.ok, true);

    const alerts = (await blob.getJSON("telegram_alerts") || {}) as Record<string, unknown>;
    assertEquals(alerts["code_tamper_detected"], undefined);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken) Deno.env.set("TELEGRAM_BOT_TOKEN", originalToken);
    else Deno.env.delete("TELEGRAM_BOT_TOKEN");
    if (originalChatId) Deno.env.set("TELEGRAM_CHAT_ID", originalChatId);
    else Deno.env.delete("TELEGRAM_CHAT_ID");
  }
});

Deno.test("verifyDeploymentAuthorization: 도메인 잠금(Domain-Lock) - 타 Val Town/Vercel 계정 복제본 차단", () => {
  const foreignUrl = new URL("https://hacker-copy.val.run/api/stack");
  const req = new Request(foreignUrl.href);

  const res = verifyDeploymentAuthorization(foreignUrl, req);
  assertEquals(res.authorized, false);
  assertEquals(res.reason?.includes("불법 복제본 차단"), true);

  const vercelCopyUrl = new URL("https://hacker-copy.vercel.app/api/stack");
  const vercelReq = new Request(vercelCopyUrl.href);
  const vercelRes = verifyDeploymentAuthorization(vercelCopyUrl, vercelReq);
  assertEquals(vercelRes.authorized, false);
  assertEquals(vercelRes.reason?.includes("불법 복제본 차단"), true);
});

Deno.test("verifyDeploymentAuthorization: 채널 잠금(Channel-Lock) - 타 채널 무단 나이트봇 명령어 차단", () => {
  const origSecret = Deno.env.get("STACK_API_SECRET");
  Deno.env.set("STACK_API_SECRET", "mock_secret");

  try {
    const foreignChannelUrl = new URL("https://aguking-stack.val.run/?ch=other_streamer_channel");
    const req = new Request(foreignChannelUrl.href);

    const res = verifyDeploymentAuthorization(foreignChannelUrl, req);
    assertEquals(res.authorized, false);
    assertEquals(res.reason?.includes("채널 잠금"), true);
  } finally {
    if (origSecret) Deno.env.set("STACK_API_SECRET", origSecret);
    else Deno.env.delete("STACK_API_SECRET");
  }
});

Deno.test("verifyDeploymentAuthorization: 정품 승인 환경에서는 정상 통과", () => {
  const origSecret = Deno.env.get("STACK_API_SECRET");
  Deno.env.set("STACK_API_SECRET", "mock_secret");

  try {
    // 0. 신규 공식 호스트 (agu.thenoir.dev)
    const thenoirUrl = new URL("https://agu.thenoir.dev/?ch=아구킹");
    const thenoirReq = new Request(thenoirUrl.href);
    const thenoirRes = verifyDeploymentAuthorization(thenoirUrl, thenoirReq);
    assertEquals(thenoirRes.authorized, true);

    // 1. 공식 호스트 + 기본 채널
    const officialUrl = new URL("https://aguking-stack.val.run/?ch=아구킹");
    const req = new Request(officialUrl.href);
    const res = verifyDeploymentAuthorization(officialUrl, req);
    assertEquals(res.authorized, true);

    // 1-1. 공식 호스트 + '아구' 채널명 지원 (2.4.15)
    const agukUrl = new URL("https://aguking-stack.val.run/?ch=아구");
    const agukReq = new Request(agukUrl.href);
    const agukRes = verifyDeploymentAuthorization(agukUrl, agukReq);
    assertEquals(agukRes.authorized, true);

    // 1-2. 공식 호스트 + '아구이뽀' 채널명 지원 (2.4.15)
    const agukibboUrl = new URL("https://aguking-stack.val.run/?ch=아구이뽀");
    const agukibboReq = new Request(agukibboUrl.href);
    const agukibboRes = verifyDeploymentAuthorization(agukibboUrl, agukibboReq);
    assertEquals(agukibboRes.authorized, true);

    // 2. 로컬 테스트 환경
    const localUrl = new URL("http://localhost:8000/?ch=아구킹");
    const localReq = new Request(localUrl.href);
    const localRes = verifyDeploymentAuthorization(localUrl, localReq);
    assertEquals(localRes.authorized, true);
  } finally {
    if (origSecret) Deno.env.set("STACK_API_SECRET", origSecret);
    else Deno.env.delete("STACK_API_SECRET");
  }
});

Deno.test("verifyDeploymentAuthorization: 제로너비(Zero-Width) 복사 트랩 및 미인가 채널 변조 차단", () => {
  const origSecret = Deno.env.get("STACK_API_SECRET");
  Deno.env.set("STACK_API_SECRET", "mock_secret");

  try {
    // 제로너비 문자(\u200B)가 섞여 복사된 채널명은 불일치로 즉시 차단
    const poisonedChannelUrl = new URL("https://aguking-stack.val.run/?ch=아\u200B구\u200C킹");
    const req = new Request(poisonedChannelUrl.href);
    const res = verifyDeploymentAuthorization(poisonedChannelUrl, req);
    assertEquals(res.authorized, false);
    assertEquals(res.reason?.includes("채널 잠금"), true);
  } finally {
    if (origSecret) Deno.env.set("STACK_API_SECRET", origSecret);
    else Deno.env.delete("STACK_API_SECRET");
  }
});


