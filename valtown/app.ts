/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// app.ts — Val Town 실행 환경에 맞춘 로더 인스턴스. (fetch · 환경 변수 · std/blob 캐시)
import { BUNDLE } from "./bundle.ts";
import { type CacheStore, createLoader, importFromText } from "./loader.ts";

export const load = createLoader(BUNDLE, {
  fetch: (input, init) => fetch(input, init),
  getEnv: (name) => Deno.env.get(name),
  getCache: async () => (await import("https://esm.town/v/std/blob")).blob as unknown as CacheStore,
  importCode: importFromText,
});

export function loadFailed(file: string, err: unknown): Response {
  console.error(`[loader] ${file} 실행 준비 실패:`, err);
  // 503 + Retry-After: 투네이션 중계기 등은 버리지 않고 다시 보낸다.
  return new Response("⏳ 서버 준비 중입니다. 잠시 뒤 다시 시도해 주세요.", {
    status: 503,
    headers: { "Retry-After": "30", "Content-Type": "text/plain; charset=utf-8" },
  });
}
