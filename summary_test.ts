// 2026.10.31 Ver. 2.4.11
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { generateStreamSummary, SUMMARY_COOLDOWN_KEY } from "./summary.ts";
import { YT_CHAT_STATE_KEY } from "./ytchat.ts";
import { CHAT_ACTIVITY_KEY } from "./engagement.ts";

function memoryBlob(seed: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(seed));
  return {
    getJSON: (key: string) => Promise.resolve(store.get(key) ?? null),
    setJSON: (key: string, val: unknown) => {
      store.set(key, val);
      return Promise.resolve();
    },
  };
}

Deno.test("generateStreamSummary: 방송 데이터 없을 때 안내 메시지", async () => {
  const blob = memoryBlob();
  const res = await generateStreamSummary(blob as any, new URL("https://example.val.run"));
  assertEquals(res.includes("아직 방송 데이터가 수집되지 않았어요"), true);
});

Deno.test("generateStreamSummary: 팩트 기반 요약 생성 및 10분 쿨다운 캐싱 동작", async () => {
  const startedAt = new Date(Date.now() - 3600000 * 2).toISOString(); // 2시간 전 시작
  const blob = memoryBlob({
    [YT_CHAT_STATE_KEY]: {
      videoId: "test_vid",
      startedAt,
      highlights: [
        { atMs: 1800000, msgs: 35, laughPct: 80, kind: "laugh" },
      ],
    },
    [CHAT_ACTIVITY_KEY]: {
      videoId: "test_vid",
      authors: {
        u1: { author: "릴라rr", count: 120 },
        u2: { author: "맥스", count: 80 },
      },
    },
  });

  // 1회차 호출 (요약 생성)
  const res1 = await generateStreamSummary(blob as any, new URL("https://example.val.run"));
  assertEquals(res1.startsWith("💡"), true);
  assertEquals(res1.includes("방송 중"), true);

  // 2회차 호출 (10분 쿨다운 작동 -> 이전 요약 캐시 및 잔여시간 반환)
  const res2 = await generateStreamSummary(blob as any, new URL("https://example.val.run"));
  assertEquals(res2.includes("다음 요약:"), true);

  // 쿨다운 상태 저장 확인
  const cd = await blob.getJSON(SUMMARY_COOLDOWN_KEY) as any;
  assertEquals(cd.videoId, "test_vid");
  assertEquals(typeof cd.lastAt, "number");
});
