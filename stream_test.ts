// 2026.10.19 stream_test.ts — 방송 시작/종료 감지 최적화 단위 테스트
import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { markStreamOff, STREAM_CHECK_INTERVAL_MS } from "./announce.ts";

Deno.test("STREAM_CHECK_INTERVAL_MS: 1분 크론마다 매번 실행될 수 있도록 50초 이하로 설정", () => {
  assertEquals(STREAM_CHECK_INTERVAL_MS, 50_000);
});

Deno.test("markStreamOff: YouTube에서 endedAt(actualEndTime) 반환 시 1회차 보류 없이 즉각 종료 감지", () => {
  const now = Date.now();
  const startedAt = new Date(now - 3600_000).toISOString();
  const endedAt = new Date(now - 60_000).toISOString();
  const state: any = {
    live: true,
    videoId: "vid_test_123",
    startedAt,
  };

  const videos: any = {
    vid_test_123: {
      startedAt,
      endedAt,
      title: "테스트 방송",
    },
  };

  // 1회차 확인
  const result = markStreamOff(state, videos, now);

  // 대기(offSince) 없이 바로 종료 알림 대상이어야 함
  assertNotEquals(result, null);
  assertEquals(result?.endIso, endedAt);
  assertEquals(state.live, false);
  assertEquals(state.endedAt, endedAt);
  assertEquals(state.endNotified, "vid_test_123");
  assertEquals(state.offSince, undefined);
});

Deno.test("markStreamOff: endedAt 미제공 시(일시적 API 오류) 1회차는 offSince 기록 후 2회차에 종료 확인", () => {
  const now = Date.now();
  const startedAt = new Date(now - 3600_000).toISOString();
  const state: any = {
    live: true,
    videoId: "vid_test_456",
    startedAt,
  };

  // 영상 정보에 endedAt 없음 (API 일시 누락)
  const videos: any = {};

  // 1회차: 보류 (다음 50초 점검까지 대기)
  const result1 = markStreamOff(state, videos, now);
  assertEquals(result1, null);
  assertEquals(state.live, false);
  assertNotEquals(state.offSince, undefined);
  assertEquals(state.endNotified, undefined);

  // 2회차 (50초 뒤): 종료 확정
  const now2 = now + 50_000;
  const result2 = markStreamOff(state, videos, now2);
  assertNotEquals(result2, null);
  assertEquals(result2?.endIso, state.endedAt);
  assertEquals(state.endNotified, "vid_test_456");
  assertEquals(state.offSince, undefined);
});
