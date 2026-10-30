import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  addDrawEntry,
  CHAT_ACTIVITY_KEY,
  checkAndClaimQuiz,
  formatMention,
  formatSumamComment,
  formatSumamTelegram,
  getTopChatters,
  normalizeQuizAnswer,
  pickDrawWinner,
  readAttendanceState,
  readDrawState,
  readQuizState,
  recordAttendance,
  renderDrawOverlay,
  resetDraw,
  startDraw,
  startQuiz,
  stopQuiz,
  tallyChatActivity,
} from "./engagement.ts";
import { telegramCommands } from "./tg_commands.ts";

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

Deno.test("formatMention: 중복 @ 기호 방어 및 @ 1개로 통일", () => {
  assertEquals(formatMention("JiN_KY_00"), "@JiN_KY_00");
  assertEquals(formatMention("@JiN_KY_00"), "@JiN_KY_00");
  assertEquals(formatMention("@@JiN_KY_00"), "@JiN_KY_00");
  assertEquals(formatMention("@@@수맘WantYou"), "@수맘WantYou");
  assertEquals(formatMention("＠전각골뱅이"), "@전각골뱅이");
  assertEquals(formatMention("  @공백포함  "), "@공백포함");
  assertEquals(formatMention(""), "@시청자");
  assertEquals(formatMention(null), "@시청자");
  assertEquals(formatMention(undefined), "@시청자");
});

Deno.test("normalizeQuizAnswer: 공백·특수문자 무시 및 정규화", () => {
  assertEquals(normalizeQuizAnswer("  우럭!  "), "우럭");
  assertEquals(normalizeQuizAnswer("참돔?"), "참돔");
  assertEquals(normalizeQuizAnswer("Hello World!"), "helloworld");
  assertEquals(normalizeQuizAnswer("1등 입니다 ^^"), "1등입니다");
});

Deno.test("스피드 퀴즈: 시작, 정답 판정(선착순 1등), 마감", async () => {
  const blob = memoryBlob();
  await startQuiz(blob, "우럭", "지금 잡은 물고기는?");

  const st = await readQuizState(blob);
  assertEquals(st?.active, true);
  assertEquals(st?.displayAnswer, "우럭");

  // 오답 제출 -> null
  const wrong = await checkAndClaimQuiz(blob, "시청자1", "u1", "광어");
  assertEquals(wrong, null);

  // 정답 제출 (특수문자/공백 포함되어도 매칭) -> 최초 우승자 탄생!
  const win = await checkAndClaimQuiz(blob, "철수", "u2", " 우럭!! ", Date.now() + 1500);
  assertNotEquals(win, null);
  assertEquals(win?.author, "철수");
  assertEquals(win?.elapsedSec, 1.5);

  // 이후 다른 사람이 정답을 맞춰도 이미 마감되어 null
  const late = await checkAndClaimQuiz(blob, "영희", "u3", "우럭");
  assertEquals(late, null);

  // 퀴즈 상태 확인
  const endState = await readQuizState(blob);
  assertEquals(endState?.active, false);
  assertEquals(endState?.winner?.author, "철수");

  // 수동 마감
  await stopQuiz(blob);
  const stopped = await readQuizState(blob);
  assertEquals(stopped?.active, false);
});

Deno.test("출석체크: 첫 출석 순번 부여 및 당일 중복 출석 방어", async () => {
  const blob = memoryBlob();
  const day = "2026-10-23";

  // 첫 번째 시청자 출석
  const r1 = await recordAttendance(blob, "김철수", "u1", day);
  assertEquals(r1.isFirst, true);
  assertEquals(r1.entry.seq, 1);
  assertEquals(r1.total, 1);

  // 두 번째 시청자 출석
  const r2 = await recordAttendance(blob, "이영희", "u2", day);
  assertEquals(r2.isFirst, true);
  assertEquals(r2.entry.seq, 2);
  assertEquals(r2.total, 2);

  // 첫 번째 시청자 다시 출석 -> 순번 유지, isFirst: false
  const r3 = await recordAttendance(blob, "김철수", "u1", day);
  assertEquals(r3.isFirst, false);
  assertEquals(r3.entry.seq, 1);
  assertEquals(r3.total, 2);

  // 날짜가 바뀌면 리셋
  const r4 = await recordAttendance(blob, "김철수", "u1", "2026-10-24");
  assertEquals(r4.isFirst, true);
  assertEquals(r4.entry.seq, 1);
  assertEquals(r4.total, 1);
});

Deno.test("채팅 활력왕: 작성자별 메시지 수 집계 및 Top 3 추출", () => {
  const state = { authors: {} };
  const msgs = [
    { author: "철수", authorId: "u1" },
    { author: "영희", authorId: "u2" },
    { author: "철수", authorId: "u1" },
    { author: "민수", authorId: "u3" },
    { author: "철수", authorId: "u1" },
    { author: "영희", authorId: "u2" },
  ];
  tallyChatActivity(state, msgs);

  const top = getTopChatters(state, 3);
  assertEquals(top.length, 3);
  assertEquals(top[0].author, "철수");
  assertEquals(top[0].count, 3);
  assertEquals(top[1].author, "영희");
  assertEquals(top[1].count, 2);
  assertEquals(top[2].author, "민수");
  assertEquals(top[2].count, 1);
});

Deno.test("오늘의 수맘 TOP 10: 텔레그램 /chatters 및 /수맘 명령어 응답 검증", async () => {
  const blob = memoryBlob({
    [CHAT_ACTIVITY_KEY]: {
      videoId: "v123",
      authors: {
        u1: { author: "시청자A", count: 15 },
        u2: { author: "시청자B", count: 8 },
      },
    },
  });
  const hook = telegramCommands(blob, new URL("https://example.val.run"));
  const rep = await hook("수맘", "", "steven");
  assertEquals(rep?.title, "🏆 오늘의 수맘 TOP 10");
  assertEquals(rep?.suffix, "총 2명 (23채팅)");
  const lines = (rep?.body as { lines: string[] }).lines.join("\n");
  assertEquals(lines.includes("시청자A") && lines.includes("15회"), true);
  assertEquals(lines.includes("시청자B") && lines.includes("8회"), true);
  // 점유율(%) 표시 확인
  assertEquals(lines.includes("%"), true);
});

Deno.test("시청자 즉석 추첨: 시작, 참여(1인 1참여), 당첨자 추첨, 초기화", async () => {
  const blob = memoryBlob();
  await startDraw(blob, "물고기 이름 짓기");

  const st = await readDrawState(blob);
  assertEquals(st.active, true);
  assertEquals(st.title, "물고기 이름 짓기");

  // 참여 등록
  const e1 = await addDrawEntry(blob, "철수", "u1", "아구몬");
  assertEquals(e1.success, true);
  assertEquals(e1.isNew, true);
  assertEquals(e1.total, 1);

  // 동일인 수정 등록 (1인 1참여 유지)
  const e2 = await addDrawEntry(blob, "철수", "u1", "수혁몬");
  assertEquals(e2.success, true);
  assertEquals(e2.isNew, false);
  assertEquals(e2.total, 1);

  // 다른 시청자 참여
  const e3 = await addDrawEntry(blob, "영희", "u2", "대왕문어");
  assertEquals(e3.total, 2);

  // 추첨하기
  const res = await pickDrawWinner(blob);
  assertEquals(res.total, 2);
  assertNotEquals(res.winner, null);
  const winnerName = res.winner!.entry.author;
  assertEquals(["철수", "영희"].includes(winnerName), true);

  // 초기화
  await resetDraw(blob);
  const resetSt = await readDrawState(blob);
  assertEquals(resetSt.active, false);
  assertEquals(Object.keys(resetSt.entries).length, 0);
});

Deno.test("renderDrawOverlay: OBS 브라우저 소스 오버레이 HTML 생성", () => {
  const html = renderDrawOverlay();
  assertEquals(html.includes("<!doctype html>"), true);
  assertEquals(html.includes("confetti"), true);
  assertEquals(html.includes("/api/draw"), true);
});
