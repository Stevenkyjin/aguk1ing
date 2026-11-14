// 2026.11.04 Ver. 2.4.22
// ytchat_test.ts — YouTube 채팅 하이라이트(ytchat.ts) 순수 로직 테스트.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  addMessages,
  BUCKET_MS,
  clockFromMs,
  evaluateBucket,
  finalizeBuckets,
  formatHighlightComment,
  formatHighlightTimeline,
  isLaughMessage,
  mergeConsecutiveHighlights,
  type Highlight,
  type YtChatState,
  parseVoteSpec,
  tallyVote,
  voteCounts,
  formatVoteResult,
  countCommands,
  formatCmdStats,
  moderationHits,
  parseReport,
  tallyReports,
  ingestChatConsumers,
  isDuplicateOrSimilar,
  isSpamExempt,
  readReports,
  readSpamTracker,
  REPORTS_KEY,
  type ReportsState,
  stringSimilarity,
  checkSpamMessages,
} from "./ytchat.ts";

Deno.test("isLaughMessage: ㅋㅋ·웃음 이모지·lol 을 웃음으로 본다", () => {
  assert(isLaughMessage("ㅋㅋㅋㅋ"));
  assert(isLaughMessage("아 ㅋㅋ 개웃기네"));
  assert(isLaughMessage("😂😂"));
  assert(isLaughMessage("lmao"));
  assert(isLaughMessage("ㅎㅎ"));
  assert(!isLaughMessage("ㅋ")); // 한 글자는 웃음 아님
  assert(!isLaughMessage("안녕하세요"));
  assert(!isLaughMessage(""));
});

Deno.test("clockFromMs: 방송 상대 시각을 H:MM:SS / M:SS 로", () => {
  assertEquals(clockFromMs(0), "0:00");
  assertEquals(clockFromMs(90_000), "1:30");
  assertEquals(clockFromMs(3_661_000), "1:01:01");
});

Deno.test("evaluateBucket: 최소치 미만은 무시, 폭증은 burst, 웃음 비율 높으면 laugh, 둘다면 combo, 초대박은 super", () => {
  assertEquals(evaluateBucket(15, 15, [3, 2, 3]), null); // 최소 16 미만
  assertEquals(evaluateBucket(19, 10, [5, 4, 6]), null); // 최소 28 미만
  const burst = evaluateBucket(30, 2, [5, 4, 6]); // 평균 대비 폭증
  assert(burst && burst.kind === "burst");
  const laugh = evaluateBucket(22, 16, [30, 32, 28]); // 물량은 평범해도 웃음 73%
  assert(laugh && laugh.kind === "laugh");
  const combo = evaluateBucket(30, 20, [5, 4, 6]); // 폭발 + 웃음 67%
  assert(combo && combo.kind === "combo");
  const superBurst = evaluateBucket(45, 2, [5, 4, 6]); // 35개 이상 초대박 폭발
  assert(superBurst && superBurst.kind === "super");
});

Deno.test("addMessages + finalizeBuckets: 폭발 구간을 타임라인으로 기록한다", () => {
  const start = Date.parse("2026-10-21T10:00:00.000Z");
  const state: YtChatState = { startedAt: new Date(start).toISOString(), buckets: {}, recent: [], highlights: [] };
  const at = (bucket: number, i: number) => new Date(start + bucket * BUCKET_MS + i).toISOString();

  // 버킷 0~3: 평범(각 3개), 버킷 4: 폭발(40개)
  const msgs: { publishedAt: string; text: string }[] = [];
  for (let b = 0; b < 4; b++) for (let i = 0; i < 3; i++) msgs.push({ publishedAt: at(b, i), text: "ㅇㅇ" });
  for (let i = 0; i < 40; i++) msgs.push({ publishedAt: at(4, i), text: i % 2 ? "ㅋㅋㅋ" : "대박" });
  addMessages(state, msgs);

  // 버킷 5 이후 시점에서 완료 처리 → 버킷 4 가 하이라이트로
  finalizeBuckets(state, start + 6 * BUCKET_MS);
  const hl = state.highlights ?? [];
  assert(hl.length >= 1, "폭발 구간이 기록되지 않음");
  const burst = hl.find((h) => h.msgs === 40);
  assert(burst, "40개 버킷이 하이라이트에 없음");
  assertEquals(burst!.atMs, 4 * BUCKET_MS + BUCKET_MS / 2);
});

Deno.test("mergeConsecutiveHighlights: 30초 이내 연속 하이라이트를 피크 1개로 합친다", () => {
  const h = (atMs: number, msgs: number, laughPct = 0, kind: "burst" | "laugh" = "burst"): Highlight =>
    ({ atMs, msgs, laughPct, kind });

  // 연속 3개 (30초 간격): 20개, 35개, 28개 → 피크(35개)만 남음
  const group = [h(15_000, 20, 5), h(45_000, 35, 10), h(75_000, 28, 30)];
  const merged = mergeConsecutiveHighlights(group);
  assertEquals(merged.length, 1);
  assertEquals(merged[0].msgs, 35); // 피크
  assertEquals(merged[0].laughPct, 30); // 그룹 내 최대 웃음 비율

  // 떨어진 구간은 따로 유지
  const separate = [h(15_000, 25), h(120_000, 30), h(150_000, 22)];
  const merged2 = mergeConsecutiveHighlights(separate);
  assertEquals(merged2.length, 2); // [0]=25개 단독, [1,2]=30초 간격 → 30개 피크
  assertEquals(merged2[0].msgs, 25);
  assertEquals(merged2[1].msgs, 30);

  // burst 와 laugh 가 함께 있으면 콤보(combo)
  const withLaugh = [h(15_000, 20, 10, "burst"), h(45_000, 25, 70, "laugh")];
  const merged3 = mergeConsecutiveHighlights(withLaugh);
  assertEquals(merged3.length, 1);
  assertEquals(merged3[0].kind, "combo");
  assertEquals(merged3[0].msgs, 25);
  assertEquals(merged3[0].totalMsgs, 45); // 20 + 25 누적 메시지
  assertEquals(merged3[0].durationSec, 60); // 15s to 45s + 30s = 60s 지속

  // 빈 배열 / 1개는 그대로
  assertEquals(mergeConsecutiveHighlights([]).length, 0);
  assertEquals(mergeConsecutiveHighlights([h(0, 30)]).length, 1);
});

Deno.test("finalizeBuckets: 100개 초과 시 오래된 앞부분이 아닌 최하위 화력 점수를 제거하여 초반 명장면을 보존한다", () => {
  const start = Date.parse("2026-10-21T10:00:00.000Z");
  const state: YtChatState = {
    startedAt: new Date(start).toISOString(),
    buckets: {},
    recent: [],
    // 방송 10분 시점의 초대박 명장면 (화력 50개)
    highlights: [{ atMs: 600_000, msgs: 50, laughPct: 80, kind: "combo", score: 100 }],
  };

  // 이후 약한 하이라이트(화력 20개, score 20) 105개를 시간순으로 추가
  for (let i = 1; i <= 105; i++) {
    state.highlights!.push({
      atMs: 600_000 + i * 120_000, // 2분 간격으로 떨어져 있음
      msgs: 20,
      laughPct: 0,
      kind: "burst",
      score: 20,
    });
  }

  // 이제 총 106개 상태에서 finalizeBuckets 호출
  finalizeBuckets(state, start + 300 * BUCKET_MS);

  // 최대 100개로 압축됨
  assertEquals(state.highlights?.length, 100);
  // 방송 초반(600_000)의 초대박 명장면이 FIFO로 잘리지 않고 100개 안에 살아남았는지 검증!
  const earlyLegend = state.highlights?.find((h) => h.atMs === 600_000);
  assert(earlyLegend, "초반 초대박 명장면이 보존되지 않고 잘림");
  assertEquals(earlyLegend!.msgs, 50);
});

Deno.test("formatHighlightTimeline: videoId 가 있으면 유튜브 타임스탬프 바로가기 링크를 생성한다", () => {
  const lines = formatHighlightTimeline(
    [{ atMs: 90_000, msgs: 30, laughPct: 0, kind: "burst" }],
    "TEST_VID_123",
  );
  assertEquals(lines[0].includes("[1:30](https://youtu.be/TEST_VID_123?t=90)"), true);
});

Deno.test("formatHighlightTimeline: 비어 있으면 안내, 있으면 시각순 줄", () => {
  assertEquals(formatHighlightTimeline([]).length >= 1, true);
  const lines = formatHighlightTimeline([
    { atMs: 120_000, msgs: 40, laughPct: 50, kind: "burst" },
    { atMs: 30_000, msgs: 15, laughPct: 80, kind: "laugh" },
  ]);
  // 시각순 정렬: 0:30 이 먼저
  assert(lines[0].includes("0:30"));
  assert(lines[1].includes("2:00"));
  assert(lines.some((l) => l.includes("😂")) && lines.some((l) => l.includes("🔥")));
});

Deno.test("formatHighlightComment: VOD 댓글용 — 시각순·클릭형 시각·마크다운 없음", () => {
  const text = formatHighlightComment([
    { atMs: 3_750_000, msgs: 40, laughPct: 50, kind: "burst" }, // 1:02:30
    { atMs: 30_000, msgs: 15, laughPct: 80, kind: "laugh" }, // 0:30
  ]);
  const lines = text.split("\n");
  // 유튜브가 자동 링크로 거는 H:MM:SS / M:SS 형태가 줄 앞에 있어야 한다
  assert(lines.some((l) => l.startsWith("0:30 ")));
  assert(lines.some((l) => l.startsWith("1:02:30 ")));
  // 0:30 이 1:02:30 보다 먼저 (시각순)
  assert(text.indexOf("0:30 ") < text.indexOf("1:02:30 "));
  // 텔레그램용 마크다운(백틱·**)을 쓰지 않는다 (유튜브 댓글은 평문)
  assert(!text.includes("`") && !text.includes("**"));
});

Deno.test("parseVoteSpec: 질문 | 보기... 파싱 (보기 2~6개)", () => {
  const ok = parseVoteSpec("오늘 뭐할까 | 롤 | 발로 | 옵치");
  assertEquals(ok?.question, "오늘 뭐할까");
  assertEquals(ok?.options, ["롤", "발로", "옵치"]);
  assertEquals(parseVoteSpec("질문만있음"), null); // 보기 없음
  assertEquals(parseVoteSpec("질문 | 하나"), null); // 보기 1개
});

Deno.test("투표 집계: 번호/보기글자, 1인 1표(마지막 유효)", () => {
  const vote = { active: true, question: "Q", options: ["A", "B"], voters: {} as Record<string, number> };
  tallyVote(vote, [
    { publishedAt: "", text: "1", authorId: "u1" },
    { publishedAt: "", text: "B", authorId: "u2" },
    { publishedAt: "", text: "2", authorId: "u1" }, // u1 가 마음 바꿈 → B
    { publishedAt: "", text: "안녕", authorId: "u3" }, // 투표 아님
  ]);
  assertEquals(voteCounts(vote), [0, 2]); // A:0, B:2 (u1 최종 B, u2 B)
  const lines = formatVoteResult(vote);
  assert(lines.some((l) => l.includes("총 2표")));
});

Deno.test("countCommands: !명령 집계 상위 정렬", () => {
  const stats = { commands: {}, total: 0 };
  countCommands(stats, [
    { publishedAt: "", text: "!스택", authorId: "a" },
    { publishedAt: "", text: "!스택 흡연", authorId: "b" },
    { publishedAt: "", text: "!호출", authorId: "c" },
    { publishedAt: "", text: "그냥 채팅", authorId: "d" },
  ]);
  assertEquals(stats.total, 3);
  assertEquals(stats.commands["스택"], 2);
  assert(formatCmdStats(stats)[1].includes("스택"));
});

Deno.test("moderationHits: 링크·금지어·도배 감지 (읽기 전용)", () => {
  const hits = moderationHits([
    { publishedAt: "", text: "내 채널 봐주세요 https://spam.com", authorId: "a" },
    { publishedAt: "", text: "정상 채팅", authorId: "b" },
    { publishedAt: "", text: "이 바보야", authorId: "c" },
    { publishedAt: "", text: "ㅋ".repeat(25), authorId: "d" },
  ], ["바보"]);
  assertEquals(hits.length, 3);
  assert(hits.some((h) => h.reason.includes("링크")));
  assert(hits.some((h) => h.reason.includes("금지어")));
  assert(hits.some((h) => h.reason.includes("도배")));
});

Deno.test("parseReport: !신고 @대상 [사유] 에서 대상 추출 (@ 필수)", () => {
  assertEquals(parseReport("!신고 @악성유저"), "악성유저");
  assertEquals(parseReport("!report @BadGuy"), "BadGuy");
  assertEquals(parseReport("!신고 @수맘_개굴 수맘"), "수맘_개굴");
  assertEquals(parseReport("!신고 @수맘_개굴 도배 및 욕설"), "수맘_개굴");
  assertEquals(parseReport("!신고 ＠수맘_개굴 전각골뱅이"), "수맘_개굴");
  // @가 없으면 null (신고 불가)
  assertEquals(parseReport("!신고 악성유저"), null);
  assertEquals(parseReport("!report BadGuy"), null);
  assertEquals(parseReport("!신고 수맘_개굴 수맘"), null);
  assertEquals(parseReport("!신고"), null); // 대상 없음
  assertEquals(parseReport("그냥 채팅"), null);
});

Deno.test("parseReport: ④ 한 글자·링크·명령 모양은 무시", () => {
  assertEquals(parseReport("!신고 @X"), null); // 한 글자
  assertEquals(parseReport("!신고 @http://spam.com"), null); // 링크
  assertEquals(parseReport("!신고 @spam.gg/abc"), null); // 도메인 모양
  assertEquals(parseReport("!신고 @!스택"), null); // 또 다른 명령
  assertEquals(parseReport("!신고 @정상유저"), "정상유저"); // 정상은 통과
});

Deno.test("tallyReports: ② 보호 대상·자기 신고 무시, ③ 신고자 대상 상한", () => {
  Deno.env.set("YT_REPORT_IGNORE", "아구킹,매니저");
  Deno.env.set("YT_REPORT_MAX_PER_USER", "2");
  try {
    const state = { targets: {} as Record<string, { target: string; reporters: Record<string, string>; alerted: number }> };
    // ② 보호 대상은 아무리 신고해도 집계 안 됨
    tallyReports(state, [
      { publishedAt: "", text: "!신고 @아구킹", authorId: "u1", author: "트롤" },
      { publishedAt: "", text: "!신고 @매니저", authorId: "u2", author: "트롤2" },
    ], 1);
    assertEquals(Object.keys(state.targets).length, 0);
    // 자기 자신(표시 이름) 신고 무시
    tallyReports(state, [{ publishedAt: "", text: "!신고 @홍길동", authorId: "u3", author: "홍길동" }], 1);
    assertEquals(state.targets["홍길동"], undefined);
    // ③ 한 신고자(u9)는 서로 다른 대상 2명까지만
    tallyReports(state, [
      { publishedAt: "", text: "!신고 @대상가", authorId: "u9", author: "도배" },
      { publishedAt: "", text: "!신고 @대상나", authorId: "u9", author: "도배" },
      { publishedAt: "", text: "!신고 @대상다", authorId: "u9", author: "도배" }, // 상한 초과 → 무시
    ], 1);
    assert(state.targets["대상가"] && state.targets["대상나"]);
    assertEquals(state.targets["대상다"], undefined);
  } finally {
    Deno.env.delete("YT_REPORT_IGNORE");
    Deno.env.delete("YT_REPORT_MAX_PER_USER");
  }
});

Deno.test("tallyReports: 같은 대상 중복 신고자 1명으로, 기준 넘으면 알림(중복 안 함)", () => {
  const state = { targets: {} as Record<string, { target: string; reporters: Record<string, string>; alerted: number }> };
  // min=2: 서로 다른 2명이 신고해야 알림
  const a1 = tallyReports(state, [
    { publishedAt: "", text: "!신고 @트롤", authorId: "u1", author: "홍길동" },
    { publishedAt: "", text: "!신고 @트롤", authorId: "u1", author: "홍길동" }, // 같은 사람 중복
  ], 2);
  assertEquals(a1.length, 0); // 아직 1명
  const a2 = tallyReports(state, [
    { publishedAt: "", text: "!신고 @트롤", authorId: "u2", author: "철수" },
  ], 2);
  assertEquals(a2.length, 1); // 2명 → 알림
  assertEquals(a2[0].target, "트롤");
  assertEquals(a2[0].count, 2);
  assert(a2[0].reporters.includes("홍길동") && a2[0].reporters.includes("철수"));
  // 더 쌓이지 않으면 다시 알리지 않음
  const a3 = tallyReports(state, [{ publishedAt: "", text: "안녕", authorId: "u3", author: "영희" }], 2);
  assertEquals(a3.length, 0);
});

Deno.test("ingestChatConsumers: 자동채금 켜면 신고 3명마다 10분씩 계속 누적 (3차 30분, 4차 40분, 5차 50분... /ban 없음)", async () => {
  const store = new Map<string, unknown>();
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
    setJSON: (k: string, v: unknown) => { store.set(k, JSON.parse(JSON.stringify(v))); return Promise.resolve(); },
    delete: (k: string) => { store.delete(k); return Promise.resolve(); },
  };
  Deno.env.set("YT_AUTO_TIMEOUT", "1");
  Deno.env.set("YT_REPORT_TIMEOUT_AT", "3");
  Deno.env.set("YT_REPORT_TIMEOUT_SEC", "600");
  try {
    const msg = (id: string, name: string) => ({ publishedAt: "", text: "!신고 @트롤", authorId: id, author: name });
    let r = await ingestChatConsumers(blob as never, "vid1", [msg("u1", "A"), msg("u2", "B")]);
    assertEquals(r.timeouts.length, 0); // 2명 → 아직

    // 1단계 (3명 누적) → 1차 10분(600초) 채금 & 신고자 리셋
    r = await ingestChatConsumers(blob as never, "vid1", [msg("u3", "C")]);
    assertEquals(r.timeouts.length, 1);
    assertEquals(r.timeouts[0].target, "트롤");
    assertEquals(r.timeouts[0].count, 3);
    assertEquals(r.timeouts[0].step, 1);
    assertEquals(r.timeouts[0].durationSeconds, 600); // 10분
    assertEquals(r.timeouts[0].kind, "timeout");

    // 저장소 확인: 신고자 목록이 초기화되고 timeoutUntil 이 설정되었는지 확인
    const rs1 = store.get(REPORTS_KEY) as ReportsState;
    assertEquals(Object.keys(rs1.targets["트롤"].reporters).length, 0);
    assert(rs1.targets["트롤"].timeoutUntil! > Date.now());

    // 1차 채금 진행 중 추가 신고는 무시됨
    r = await ingestChatConsumers(blob as never, "vid1", [msg("u4", "D"), msg("u5", "E"), msg("u6", "F")]);
    assertEquals(r.timeouts.length, 0);

    // 1차 채금 만료 시점 시뮬레이션 (timeoutUntil 과거로 설정)
    rs1.targets["트롤"].timeoutUntil = Date.now() - 1000;
    store.set(REPORTS_KEY, rs1);

    // 2단계 (동일했던 이전 신고자 u1, u2, u3 가 다시 신고 가능!) → 2차 20분(1200초) 채금
    r = await ingestChatConsumers(blob as never, "vid1", [msg("u1", "A"), msg("u2", "B"), msg("u3", "C")]);
    assertEquals(r.timeouts.length, 1);
    assertEquals(r.timeouts[0].target, "트롤");
    assertEquals(r.timeouts[0].step, 2);
    assertEquals(r.timeouts[0].durationSeconds, 1200); // 20분
    assertEquals(r.timeouts[0].kind, "timeout");

    // 2차 채금 만료 시뮬레이션
    const rs2 = store.get(REPORTS_KEY) as ReportsState;
    assertEquals(Object.keys(rs2.targets["트롤"].reporters).length, 0);
    rs2.targets["트롤"].timeoutUntil = Date.now() - 1000;
    store.set(REPORTS_KEY, rs2);

    // 3단계 (3차 누적 시) → 3차 30분(1800초) 채금! (/ban 아님)
    r = await ingestChatConsumers(blob as never, "vid1", [msg("u4", "D"), msg("u5", "E"), msg("u6", "F")]);
    assertEquals(r.timeouts.length, 1);
    assertEquals(r.timeouts[0].target, "트롤");
    assertEquals(r.timeouts[0].step, 3);
    assertEquals(r.timeouts[0].durationSeconds, 1800); // 30분
    assertEquals(r.timeouts[0].kind, "timeout");

    // 3차 채금 만료 시뮬레이션
    const rs3 = store.get(REPORTS_KEY) as ReportsState;
    rs3.targets["트롤"].timeoutUntil = Date.now() - 1000;
    store.set(REPORTS_KEY, rs3);

    // 4단계 (4차 누적 시) → 4차 40분(2400초) 채금!
    r = await ingestChatConsumers(blob as never, "vid1", [msg("u7", "G"), msg("u8", "H"), msg("u9", "I")]);
    assertEquals(r.timeouts.length, 1);
    assertEquals(r.timeouts[0].target, "트롤");
    assertEquals(r.timeouts[0].step, 4);
    assertEquals(r.timeouts[0].durationSeconds, 2400); // 40분
    assertEquals(r.timeouts[0].kind, "timeout");

    // 4차 채금 만료 시뮬레이션
    const rs4 = store.get(REPORTS_KEY) as ReportsState;
    rs4.targets["트롤"].timeoutUntil = Date.now() - 1000;
    store.set(REPORTS_KEY, rs4);

    // 5단계 (5차 누적 시) → 5차 50분(3000초) 채금!
    r = await ingestChatConsumers(blob as never, "vid1", [msg("u1", "A"), msg("u2", "B"), msg("u3", "C")]);
    assertEquals(r.timeouts.length, 1);
    assertEquals(r.timeouts[0].target, "트롤");
    assertEquals(r.timeouts[0].step, 5);
    assertEquals(r.timeouts[0].durationSeconds, 3000); // 50분
    assertEquals(r.timeouts[0].kind, "timeout");
  } finally {
    Deno.env.delete("YT_AUTO_TIMEOUT");
    Deno.env.delete("YT_REPORT_TIMEOUT_AT");
    Deno.env.delete("YT_REPORT_TIMEOUT_SEC");
  }
});

Deno.test("readReports: 사유나 공백이 포함된 오염 타겟 키를 정상 대상 키로 자동 정제하고 병합한다", async () => {
  const store = new Map<string, unknown>();
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
    setJSON: (k: string, v: unknown) => { store.set(k, JSON.parse(JSON.stringify(v))); return Promise.resolve(); },
    delete: (k: string) => { store.delete(k); return Promise.resolve(); },
  };

  // 기존 DB에 사유가 붙은 오염 타겟("수맘_개굴 수맘")과 정상 타겟("수맘_개굴")이 공존하는 상황 재현
  store.set(REPORTS_KEY, {
    targets: {
      "수맘_개굴": {
        target: "수맘_개굴",
        reporters: { "u1": "신고자1" },
        alerted: 1,
      },
      "수맘_개굴 수맘": {
        target: "수맘_개굴 수맘",
        reporters: { "u2": "신고자2" },
        alerted: 1,
      },
    },
  });

  const cleaned = await readReports(blob as never);
  // 오염된 키("수맘_개굴 수맘")는 삭제되고 "수맘_개굴"로 병합되어야 함
  assertEquals(Object.keys(cleaned.targets), ["수맘_개굴"]);
  assertEquals(cleaned.targets["수맘_개굴"].target, "수맘_개굴");
  assertEquals(Object.keys(cleaned.targets["수맘_개굴"].reporters).length, 2);
  assertEquals(cleaned.targets["수맘_개굴"].reporters["u1"], "신고자1");
  assertEquals(cleaned.targets["수맘_개굴"].reporters["u2"], "신고자2");
});

Deno.test("readReports: 새로운 방송(videoId 변경) 감지 시 이전 방송의 신고 집계를 자동 초기화한다", async () => {
  const store = new Map<string, unknown>();
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
    setJSON: (k: string, v: unknown) => { store.set(k, JSON.parse(JSON.stringify(v))); return Promise.resolve(); },
    delete: (k: string) => { store.delete(k); return Promise.resolve(); },
  };

  // 1. 이전 방송(vid_old)의 신고 데이터 저장
  store.set(REPORTS_KEY, {
    videoId: "vid_old",
    targets: {
      "트롤": { target: "트롤", reporters: { "u1": "신고자1" }, alerted: 1, timedOut: true },
    },
  });

  // 2. 새 방송(vid_new) 상태 저장
  store.set("stream_reminder_state", { videoId: "vid_new", live: true });

  // 3. readReports 호출 시 새로운 방송 감지로 초기화
  const rs = await readReports(blob as never);
  assertEquals(rs.videoId, "vid_new");
  assertEquals(Object.keys(rs.targets).length, 0);
});

Deno.test("readReports: 대상별 중복 신고자를 자동 정제하여 1인 1회로 집계한다", async () => {
  const store = new Map<string, unknown>();
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
    setJSON: (k: string, v: unknown) => { store.set(k, JSON.parse(JSON.stringify(v))); return Promise.resolve(); },
    delete: (k: string) => { store.delete(k); return Promise.resolve(); },
  };

  // 동일 신고자가 키 불일치(Nightbot 닉네임 vs 유튜브 채널 ID 등)로 중복 등록된 상황 재현
  store.set(REPORTS_KEY, {
    targets: {
      "수맘_개굴": {
        target: "수맘_개굴",
        reporters: {
          "UC_01": "@JiN_KY_00",
          "jin_ky_00": "@JiN_KY_00",
          "UC_02": "@석이-s1n",
          "석이-s1n": "석이-s1n",
          "UC_03": "@시방_병신탐지기",
          "시방_병신탐지기": "@시방_병신탐지기",
          "u4": "@sasa-p8f1e",
        },
        alerted: 7,
      },
    },
  });

  const cleaned = await readReports(blob as never);
  // 중복 3명이 정리되어 고유 인원 4명만 남아야 함
  const repList = Object.values(cleaned.targets["수맘_개굴"].reporters);
  assertEquals(repList.length, 4);
  assertEquals(Object.keys(cleaned.targets["수맘_개굴"].reporters).length, 4);
  assertEquals(cleaned.targets["수맘_개굴"].alerted, 4);
  // @ 표기명이 우선 보존되었는지 검증
  assert(repList.includes("@JiN_KY_00"));
  assert(repList.includes("@석이-s1n"));
  assert(repList.includes("@시방_병신탐지기"));
  assert(repList.includes("@sasa-p8f1e"));
});

Deno.test("tallyReports: 나이트봇으로 이미 신고한 사용자가 유튜브 채팅 크론에서 다시 집계되지 않는다", () => {
  const state = {
    targets: {
      "수맘_개굴": {
        target: "수맘_개굴",
        reporters: {
          "석이-s1n": "@석이-s1n",
        },
        alerted: 1,
      },
    },
  };

  // 동일 사용자가 유튜브 채팅으로 재신고 (authorId 는 채널 ID, author 는 @석이-s1n)
  const alerts = tallyReports(state as never, [
    { publishedAt: "", text: "!신고 @수맘_개굴 분란", authorId: "UC_9999", author: "@석이-s1n" },
  ], 1);

  // 이미 1회 인정되었으므로 중복 집계되지 않고 알림도 발생하지 않음
  assertEquals(alerts.length, 0);
  assertEquals(Object.keys(state.targets["수맘_개굴"].reporters).length, 1);
  assertEquals(Object.values(state.targets["수맘_개굴"].reporters), ["@석이-s1n"]);
});

Deno.test("stringSimilarity: 텍스트 유사도 검증", () => {
  assertEquals(stringSimilarity("안녕하세요", "안녕하세요"), 1.0);
  assertEquals(stringSimilarity("안녕하세요!", "안녕하세요~"), 1.0);
  assert(stringSimilarity("구독과 좋아요 부탁드립니다", "구독과 좋아요 부탁드립니다ㅋㅋ") >= 0.8);
  assert(stringSimilarity("오늘 날씨 좋네요", "오늘 저녁 뭐 먹지") < 0.5);
});

Deno.test("isSpamExempt: 8자 이하 연호, 명령어, 단순 자음/웃음/반응, ~업 제외 검증", () => {
  assertEquals(isSpamExempt("누구업 누구업"), true); // 7자 -> 허용
  assertEquals(isSpamExempt("ㅋㄹㅇ ㅋㄹㅇ"), true); // 7자 & 초성 -> 허용
  assertEquals(isSpamExempt("수혁업 화이팅"), true); // 7자 -> 허용
  assertEquals(isSpamExempt("대단장회장님업"), true); // ~업 연호 -> 허용
  assertEquals(isSpamExempt("나이스샷"), true); // 4자 -> 허용
  assertEquals(isSpamExempt("!출석"), true);
  assertEquals(isSpamExempt("!참여 상품권"), true);
  assertEquals(isSpamExempt("ㅋㅋㅋㅋ"), true);
  assertEquals(isSpamExempt("ㅎㅎㅎㅎ"), true);
  assertEquals(isSpamExempt("???"), true);
  assertEquals(isSpamExempt("❤️"), true);
  assertEquals(isSpamExempt("구독과 좋아요 부탁드립니다"), false); // 14자 문장 -> 도배 검사 대상
  assertEquals(isSpamExempt("사칭 계정 주의하세요 링크"), false); // 14자 문장 -> 도배 검사 대상
});

Deno.test("isDuplicateOrSimilar: 완전 일치, 부호 차이, 끝자리 숫자/부호 우회 방어 검증", () => {
  assertEquals(isDuplicateOrSimilar("동일한 내용입니다", "동일한 내용입니다"), true);
  assertEquals(isDuplicateOrSimilar("동일한 내용입니다!", "동일한 내용입니다~"), true);
  assertEquals(isDuplicateOrSimilar("도배테스트문장 1", "도배테스트문장 2"), true);
  assertEquals(isDuplicateOrSimilar("구독과 좋아요 부탁해요", "구독과 좋아요 부탁해요!!"), true);
  assertEquals(isDuplicateOrSimilar("전혀 다른 문장입니다", "완전히 다른 내용입니다"), false);
});

Deno.test("checkSpamMessages: 8자 이하 연호(누구업/ㅋㄹㅇ)는 5회 이상 쳐도 채금되지 않음", () => {
  const state = { authors: {} };
  const baseTime = Date.parse("2026-10-25T12:00:00.000Z");

  // 시청자가 "누구업 누구업" 5회 연속 전송 -> 8자 이하 연호이므로 채금 없음!
  const msgs = [
    { publishedAt: "2026-10-25T12:00:05.000Z", text: "누구업 누구업", authorId: "UC_cheer", author: "응원단" },
    { publishedAt: "2026-10-25T12:00:10.000Z", text: "누구업 누구업", authorId: "UC_cheer", author: "응원단" },
    { publishedAt: "2026-10-25T12:00:15.000Z", text: "누구업 누구업", authorId: "UC_cheer", author: "응원단" },
    { publishedAt: "2026-10-25T12:00:20.000Z", text: "누구업 누구업", authorId: "UC_cheer", author: "응원단" },
    { publishedAt: "2026-10-25T12:00:25.000Z", text: "누구업 누구업", authorId: "UC_cheer", author: "응원단" },
  ];
  const timeouts = checkSpamMessages(state, msgs, baseTime + 25_000);
  assertEquals(timeouts.length, 0);
});

Deno.test("checkSpamMessages: 1분 이내 9자 이상 동일/유사 문장 5회 도배 시 60분(3600초) 자동 채금", () => {
  const state = { authors: {} };
  const baseTime = Date.parse("2026-10-25T12:00:00.000Z");

  // 1~4회차 긴 문장 전송 -> 5회 미만이므로 채금 없음
  for (let i = 1; i <= 4; i++) {
    const timeouts = checkSpamMessages(state, [
      { publishedAt: `2026-10-25T12:00:0${i * 5}.000Z`, text: "구독과 좋아요 부탁드립니다", authorId: "UC_spammer1", author: "스패머1" },
    ], baseTime + i * 5000);
    assertEquals(timeouts.length, 0);
  }

  // 5회차 유사 메시지 (80% 이상 유사) -> 5회 누적으로 즉시 60분(3600초) 자동 채금 발동!
  const timeouts = checkSpamMessages(state, [
    { publishedAt: "2026-10-25T12:00:30.000Z", text: "구독과 좋아요 부탁드립니다~~", authorId: "UC_spammer1", author: "스패머1" },
  ], baseTime + 30_000);
  assertEquals(timeouts.length, 1);
  assertEquals(timeouts[0].target, "UC_spammer1");
  assertEquals(timeouts[0].author, "스패머1");
  assertEquals(timeouts[0].durationSeconds, 3600); // 60분
  assertEquals(timeouts[0].count, 5);
  assert(timeouts[0].reason?.includes("도배"));
});

Deno.test("checkSpamMessages: 도배 1차 60분 -> 2차 3시간 -> 3차 영구 숨김 3단계 차등 제재 검증", () => {
  const state = { authors: {} };
  const baseTime = Date.parse("2026-10-25T12:00:00.000Z");

  // 1차 도배 (5회): 60분(3600초) 채금
  const msgs1 = [
    { publishedAt: "2026-10-25T12:00:05.000Z", text: "불법 도박 사이트 링크 홍보합니다", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: "2026-10-25T12:00:10.000Z", text: "불법 도박 사이트 링크 홍보합니다!", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: "2026-10-25T12:00:15.000Z", text: "불법 도박 사이트 링크 홍보합니다~", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: "2026-10-25T12:00:20.000Z", text: "불법 도박 사이트 링크 홍보합니다..", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: "2026-10-25T12:00:25.000Z", text: "불법 도박 사이트 링크 홍보합니다^^", authorId: "UC_spammer", author: "스패머" },
  ];
  const t1 = checkSpamMessages(state, msgs1, baseTime + 25_000);
  assertEquals(t1.length, 1);
  assertEquals(t1[0].step, 1);
  assertEquals(t1[0].durationSeconds, 3600); // 60분
  assertEquals(t1[0].kind, "timeout");

  // 60분 채금 진행 중 (예: 30분 경과 시점) 추가 도배 시도 -> 채금 중이므로 추가 제재 없음
  const duringT1 = checkSpamMessages(state, [
    { publishedAt: "2026-10-25T12:30:00.000Z", text: "불법 도박 사이트 링크 홍보합니다", authorId: "UC_spammer", author: "스패머" },
  ], baseTime + 1800_000);
  assertEquals(duringT1.length, 0);

  // 60분 채금 만료 후 (61분 시점), 다시 5회 도배 -> 2차: 3시간(10800초) 채금 발동!
  const t2Base = baseTime + 3660_000;
  const msgs2 = [
    { publishedAt: new Date(t2Base + 5000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 1", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t2Base + 10000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 2", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t2Base + 15000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 3", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t2Base + 20000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 4", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t2Base + 25000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 5", authorId: "UC_spammer", author: "스패머" },
  ];
  const t2 = checkSpamMessages(state, msgs2, t2Base + 25_000);
  assertEquals(t2.length, 1);
  assertEquals(t2[0].step, 2);
  assertEquals(t2[0].durationSeconds, 10800); // 3시간
  assertEquals(t2[0].kind, "timeout");

  // 3시간(10800초) 채금 만료 후 (3시간 1분 시점), 또다시 5회 도배 -> 3차: 영구 숨김(/ban) 발동!
  const t3Base = t2Base + 25_000 + 10860_000;
  const msgs3 = [
    { publishedAt: new Date(t3Base + 5000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 a", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t3Base + 10000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 b", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t3Base + 15000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 c", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t3Base + 20000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 d", authorId: "UC_spammer", author: "스패머" },
    { publishedAt: new Date(t3Base + 25000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다 e", authorId: "UC_spammer", author: "스패머" },
  ];
  const t3 = checkSpamMessages(state, msgs3, t3Base + 25_000);
  assertEquals(t3.length, 1);
  assertEquals(t3[0].step, 3);
  assertEquals(t3[0].durationSeconds, 0);
  assertEquals(t3[0].kind, "permanent"); // 3차 영구 숨김!

  // 영구 숨김 이후에는 추가 도배 메시지가 와도 영구 차단 유지 (무시)
  const afterBanned = checkSpamMessages(state, [
    { publishedAt: new Date(t3Base + 30000).toISOString(), text: "불법 도박 사이트 링크 홍보합니다", authorId: "UC_spammer", author: "스패머" },
  ], t3Base + 30_000);
  assertEquals(afterBanned.length, 0);
});

Deno.test("checkSpamMessages: 서로 다른 사용자, 단순 웃음, 명령어는 도배 채금되지 않음", () => {
  const state = { authors: {} };
  const baseTime = Date.parse("2026-10-25T12:00:00.000Z");

  // 서로 다른 사용자가 같은 말 1회씩 전송 -> 채금 없음
  let timeouts = checkSpamMessages(state, [
    { publishedAt: "2026-10-25T12:00:10.000Z", text: "안녕하세요 반갑습니다", authorId: "UC_user1", author: "유저1" },
    { publishedAt: "2026-10-25T12:00:15.000Z", text: "안녕하세요 반갑습니다", authorId: "UC_user2", author: "유저2" },
    { publishedAt: "2026-10-25T12:00:20.000Z", text: "안녕하세요 반갑습니다", authorId: "UC_user3", author: "유저3" },
  ], baseTime + 20_000);
  assertEquals(timeouts.length, 0);

  // 한 사용자가 ㅋㅋㅋ 5회 연속 전송 -> 단순 웃음이므로 채금 없음
  timeouts = checkSpamMessages(state, [
    { publishedAt: "2026-10-25T12:00:25.000Z", text: "ㅋㅋㅋㅋ", authorId: "UC_user4", author: "웃는사람" },
    { publishedAt: "2026-10-25T12:00:30.000Z", text: "ㅋㅋㅋㅋㅋ", authorId: "UC_user4", author: "웃는사람" },
    { publishedAt: "2026-10-25T12:00:35.000Z", text: "ㅋㅋㅋㅋ", authorId: "UC_user4", author: "웃는사람" },
    { publishedAt: "2026-10-25T12:00:40.000Z", text: "ㅋㅋㅋㅋㅋ", authorId: "UC_user4", author: "웃는사람" },
    { publishedAt: "2026-10-25T12:00:45.000Z", text: "ㅋㅋㅋㅋ", authorId: "UC_user4", author: "웃는사람" },
  ], baseTime + 45_000);
  assertEquals(timeouts.length, 0);

  // 한 사용자가 !출석 5회 연속 전송 -> 명령어이므로 채금 없음
  timeouts = checkSpamMessages(state, [
    { publishedAt: "2026-10-25T12:00:50.000Z", text: "!출석", authorId: "UC_user5", author: "출석자" },
    { publishedAt: "2026-10-25T12:00:51.000Z", text: "!출석", authorId: "UC_user5", author: "출석자" },
    { publishedAt: "2026-10-25T12:00:52.000Z", text: "!출석", authorId: "UC_user5", author: "출석자" },
    { publishedAt: "2026-10-25T12:00:53.000Z", text: "!출석", authorId: "UC_user5", author: "출석자" },
    { publishedAt: "2026-10-25T12:00:54.000Z", text: "!출석", authorId: "UC_user5", author: "출석자" },
  ], baseTime + 55_000);
  assertEquals(timeouts.length, 0);
});

Deno.test("ingestChatConsumers: 자동 채금 기본 활성화 및 도배 제재 검증 (2.4.24)", async () => {
  const store = new Map<string, unknown>();
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
    setJSON: (k: string, v: unknown) => { store.set(k, JSON.parse(JSON.stringify(v))); return Promise.resolve(); },
    delete: (k: string) => { store.delete(k); return Promise.resolve(); },
  };

  const msgs = [
    { publishedAt: "2026-10-25T12:00:00.000Z", text: "링크 홍보합니다 도배글입니다", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:05.000Z", text: "링크 홍보합니다 도배글입니다!", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:10.000Z", text: "링크 홍보합니다 도배글입니다~", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:15.000Z", text: "링크 홍보합니다 도배글입니다..", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:20.000Z", text: "링크 홍보합니다 도배글입니다^^", authorId: "UC_spammer_test", author: "도배꾼" },
  ];

  // 기본값 활성화(ON) 상태에서 5회 도배 시 60분 자동 채금 발생
  const res = await ingestChatConsumers(blob as never, "vid_spam_test", msgs);
  assertEquals(res.timeouts.length, 1);
  assertEquals(res.timeouts[0].durationSeconds, 3600);
});

Deno.test("ingestChatConsumers: 9자 이상 긴 문장 5회 도배 시 60분 자동 채금 전달 (YT_SPAM_TIMEOUT=1 활성화 시)", async () => {
  const store = new Map<string, unknown>();
  const blob = {
    getJSON: (k: string) => Promise.resolve(store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
    setJSON: (k: string, v: unknown) => { store.set(k, JSON.parse(JSON.stringify(v))); return Promise.resolve(); },
    delete: (k: string) => { store.delete(k); return Promise.resolve(); },
  };

  const msgs = [
    { publishedAt: "2026-10-25T12:00:00.000Z", text: "링크 홍보합니다 도배글입니다", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:05.000Z", text: "링크 홍보합니다 도배글입니다!", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:10.000Z", text: "링크 홍보합니다 도배글입니다~", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:15.000Z", text: "링크 홍보합니다 도배글입니다..", authorId: "UC_spammer_test", author: "도배꾼" },
    { publishedAt: "2026-10-25T12:00:20.000Z", text: "링크 홍보합니다 도배글입니다^^", authorId: "UC_spammer_test", author: "도배꾼" },
  ];

  Deno.env.set("YT_SPAM_TIMEOUT", "1");
  try {
    const res = await ingestChatConsumers(blob as never, "vid_spam_test", msgs);
    assertEquals(res.timeouts.length, 1);
    assertEquals(res.timeouts[0].target, "UC_spammer_test");
    assertEquals(res.timeouts[0].durationSeconds, 3600); // 60분
    assertEquals(res.timeouts[0].count, 5);
    assert(res.timeouts[0].reason?.includes("도배"));
  } finally {
    Deno.env.delete("YT_SPAM_TIMEOUT");
  }
});
