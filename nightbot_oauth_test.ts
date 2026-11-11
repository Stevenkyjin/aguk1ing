// 2026.11.11 Ver. 2.4.23
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleNightbotStatus, handleNightbotDisconnect } from "./nightbot_oauth.ts";
import type { BlobStore } from "./core.ts";

function createMockBlob(data: Record<string, unknown> = {}): BlobStore {
  const store = new Map<string, unknown>(Object.entries(data));
  return {
    async getJSON(key: string) {
      return store.get(key) ?? null;
    },
    async setJSON(key: string, value: unknown) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

Deno.test("nightbot_oauth: handleNightbotStatus - 비인가 요청 차단 (401)", async () => {
  const blob = createMockBlob();
  const req = new Request("https://aguking-stack.val.run/admin/nightbot-status");
  const url = new URL(req.url);

  const res = await handleNightbotStatus(req, url, blob);
  assertEquals(res.status, 401);
});

Deno.test("nightbot_oauth: handleNightbotDisconnect - 비인가 차단 (401)", async () => {
  const blob = createMockBlob({
    nightbot_oauth_tokens: {
      accessToken: "token_123",
      refreshToken: "refresh_123",
      tokenType: "bearer",
      scope: "channel",
      expiresAt: Date.now() + 3600000,
      updatedAt: new Date().toISOString(),
    },
  });

  const unauthReq = new Request("https://aguking-stack.val.run/admin/nightbot-disconnect", {
    method: "POST",
  });
  const res1 = await handleNightbotDisconnect(unauthReq, new URL(unauthReq.url), blob);
  assertEquals(res1.status, 401);
});

