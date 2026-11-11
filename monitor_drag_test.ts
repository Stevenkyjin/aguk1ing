// 2026.11.11 Ver. 2.4.23
// monitor_drag_test.ts — 방송 화면 배지 자리 저장(POST /api/monitor-pos) 권한 회귀 테스트.
import { handleMonitorPos } from "./monitor_drag.ts";
import { type BlobStore, resetLoginLimits } from "./core.ts";

const ORIGIN = "https://aguking.val.run";
const URL_POS = new URL(ORIGIN + "/api/monitor-pos");
const TOKEN = "AbCdEf1234";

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
  } as unknown as BlobStore & { data: Record<string, unknown> };
}

function posRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(URL_POS, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-requested-with": "aguking-admin",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function pbkdf2Account(user: string, password: string): Promise<string> {
  const iterations = 10000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      key,
      256,
    ),
  );
  const b = (u: Uint8Array) => btoa(String.fromCharCode(...u));
  return `${user}:pbkdf2$${iterations}$${b(salt)}$${b(hash)}`;
}

Deno.test("monitor-pos: 로그인 없이 채널 이름으로는 저장할 수 없다", async () => {
  const blob = memoryBlob();
  const res = await handleMonitorPos(
    posRequest({ channel: "aguking", pos: { a: { x: 5000, y: 5000 } } }),
    URL_POS,
    blob,
  );
  if (res.status !== 401) throw new Error(`401 이어야 하는데 ${res.status}`);
  if ("monitor_pos_aguking" in blob.data) throw new Error("로그인 없이 자리가 저장되었습니다.");
});

Deno.test("monitor-pos: 짧은 주소 토큰으로는 로그인 없이 저장된다", async () => {
  const blob = memoryBlob({ monitor_tokens: { aguking: TOKEN } });
  const res = await handleMonitorPos(
    posRequest({ m: TOKEN, pos: { a: { x: 10, y: -20 } } }),
    URL_POS,
    blob,
  );
  if (res.status !== 200) throw new Error(`200 이어야 하는데 ${res.status}`);
  const saved = blob.data["monitor_pos_aguking"] as Record<string, { x: number; y: number }>;
  if (!saved || saved.a.x !== 10 || saved.a.y !== -20) {
    throw new Error(`저장 값이 다릅니다: ${JSON.stringify(saved)}`);
  }
});

Deno.test("monitor-pos: 틀린 토큰은 채널 이름이 함께 와도 저장하지 않는다", async () => {
  const blob = memoryBlob({ monitor_tokens: { aguking: TOKEN } });
  const res = await handleMonitorPos(
    posRequest({ m: "ZZZZZZZZZZ", channel: "aguking", pos: { a: { x: 1, y: 1 } } }),
    URL_POS,
    blob,
  );
  if (res.status !== 404) throw new Error(`404 이어야 하는데 ${res.status}`);
  if ("monitor_pos_aguking" in blob.data) throw new Error("틀린 토큰으로 자리가 저장되었습니다.");
});

Deno.test("monitor-pos: 관리자 로그인이 있으면 채널 이름으로 저장된다", async () => {
  const pw = "test-secret-pass-1234";
  Deno.env.set("ADMIN_ACCOUNTS", await pbkdf2Account("admin", pw));
  try {
    const blob = memoryBlob();
    const res = await handleMonitorPos(
      posRequest(
        { channel: "aguking", pos: { a: { x: 3, y: 4 } } },
        { authorization: "Basic " + btoa(`admin:${pw}`), "cf-connecting-ip": "198.51.100.7" },
      ),
      URL_POS,
      blob,
    );
    if (res.status !== 200) throw new Error(`200 이어야 하는데 ${res.status}`);
    if (!blob.data["monitor_pos_aguking"]) throw new Error("관리자 저장이 되지 않았습니다.");
  } finally {
    resetLoginLimits();
    Deno.env.delete("ADMIN_ACCOUNTS");
  }
});

