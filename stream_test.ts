// 2026.10.31 Ver. 2.4.13
// 2026.10.19 stream_test.ts — 방송 시작/종료 감지 최적화 단위 테스트
import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildStreamSettlement,
  markStreamOff,
  prepareVodComments,
  STREAM_CHECK_INTERVAL_MS,
} from "./announce.ts";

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

Deno.test("buildStreamSettlement: 방송 시간·후원 합계·스택을 결산 카드로 모은다", () => {
  const state = { startedAt: "2026-10-21T10:00:00.000Z", title: "테스트 방송" };
  const endIso = "2026-10-21T13:30:00.000Z"; // 3시간 30분 방송
  const donation = {
    day: "2026-10-21",
    count: 5,
    won: 52000,
    matched: 4,
    pending: 1,
    ignored: 0,
    items: { "흡연": 3, "커피": 2 },
  };
  const stack = { "흡연": 12, "커피": 2 };
  const card = buildStreamSettlement(state, endIso, donation, stack);
  assertEquals(card.title, "방송 결산");
  // 방송 시간, 후원 건수·합계, 적립 항목, 스택이 본문에 들어간다
  const text = card.body.lines.join("\n");
  if (!card.suffix || !text.includes("5건")) throw new Error("후원 건수 누락");
  if (!text.includes("52,000원")) throw new Error("후원 합계 누락");
  if (!text.includes("흡연")) throw new Error("적립 항목/스택 누락");
  if (!card.body.facts.some((f) => f.includes("테스트 방송"))) throw new Error("방송 제목 누락");
});

Deno.test("buildStreamSettlement: 후원이 없어도 안전하게 결산한다", () => {
  const card = buildStreamSettlement(
    { startedAt: "2026-10-21T10:00:00.000Z" },
    "2026-10-21T11:00:00.000Z",
    { day: "2026-10-21", count: 0, won: 0, matched: 0, pending: 0, ignored: 0, items: {} },
    {},
  );
  const text = card.body.lines.join("\n");
  if (!text.includes("후원 0건")) throw new Error("0건 표기 안 됨");
  if (!text.includes("적립한 것 없음")) throw new Error("빈 적립 안내 없음");
});

Deno.test("prepareVodComments: 하이라이트 타임라인과 수맘 TOP 10을 각각 독립 댓글로 분리", () => {
  const highlights = [
    { atMs: 120_000, msgs: 35, laughPct: 70, kind: "super" as const, score: 90 },
  ];
  const chatAct = {
    authors: {
      u1: { author: "시청자A", count: 10 },
      u2: { author: "시청자B", count: 5 },
    },
  };

  // 1. 둘 다 있을 때: 각각 분리된 2개의 독립 댓글 생성
  const both = prepareVodComments(highlights, chatAct);
  assertNotEquals(both.highlightComment, null);
  assertNotEquals(both.sumamComment, null);

  // 하이라이트 댓글에는 수맘 내용이 포함되지 않음
  assertEquals(both.highlightComment?.includes("오늘 방송 하이라이트 타임라인"), true);
  assertEquals(both.highlightComment?.includes("수맘 TOP 10"), false);

  // 수맘 댓글에는 하이라이트 내용이 포함되지 않음
  assertEquals(both.sumamComment?.includes("오늘의 수맘 TOP 10"), true);
  assertEquals(both.sumamComment?.includes("시청자A: 10회"), true);
  assertEquals(both.sumamComment?.includes("하이라이트 타임라인"), false);

  // 2. 하이라이트만 있을 때: 수맘 댓글은 null
  const onlyHl = prepareVodComments(highlights, null);
  assertNotEquals(onlyHl.highlightComment, null);
  assertEquals(onlyHl.sumamComment, null);

  // 3. 수맘만 있을 때: 하이라이트 댓글은 null
  const onlySm = prepareVodComments([], chatAct);
  assertEquals(onlySm.highlightComment, null);
  assertNotEquals(onlySm.sumamComment, null);

  // 4. 둘 다 없을 때: 둘 다 null
  const neither = prepareVodComments([], { authors: {} });
  assertEquals(neither.highlightComment, null);
  assertEquals(neither.sumamComment, null);
});
