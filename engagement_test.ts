// 2026.11.03 Ver. 2.4.16
import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  addDrawEntry,
  CHAT_ACTIVITY_KEY,
  checkAndClaimQuiz,
  findChatterRecord,
  formatDurationKst,
  formatMention,
  formatSumamComment,
  formatSumamTelegram,
  formatSumamWatchRanking,
  formatTimeKst,
  formatUserWatchRecord,
  getChatterDurationMs,
  getTopChatters,
  getTopWatchers,
  isNightbotUser,
  matchUserIdentity,
  normalizeQuizAnswer,
  pickDrawWinner,
  RANK_MEDALS,
  readAttendanceState,
  readDrawState,
  readQuizState,
  recordAttendance,
  renderDrawOverlay,
  resetDraw,
  sanitizeAttendanceState,
  startDraw,
  startQuiz,
  stopQuiz,
  tallyChatActivity,
} from "./engagement.ts";
import { broadcastDay } from "./core.ts";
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

Deno.test("출석체크: 나이트봇과 유튜브 실시간 채팅 크론 간 동일인 인식 및 1인 1회 엄격 중복 방지", async () => {
  const blob = memoryBlob();
  const day = "2026-10-31";

  // 1. 나이트봇으로 먼저 출석 접수 (@JiN_KY_00)
  const r1 = await recordAttendance(blob, "@JiN_KY_00", "@JiN_KY_00", day);
  assertEquals(r1.isFirst, true);
  assertEquals(r1.entry.seq, 1);
  assertEquals(r1.entry.author, "@JiN_KY_00");
  assertEquals(r1.total, 1);

  // 2. 유튜브 실시간 채팅 크론에서 동일 메시지 수신 (authorId는 채널ID uca1o4nqxetr9-7noisj3uwa)
  const r2 = await recordAttendance(blob, "@JiN_KY_00", "uca1o4nqxetr9-7noisj3uwa", day);
  assertEquals(r2.isFirst, false); // 중복 방어 성공!
  assertEquals(r2.entry.seq, 1); // 기존 1등 순번 유지
  assertEquals(r2.entry.authorId, "uca1o4nqxetr9-7noisj3uwa"); // 실제 유튜브 채널 ID로 보강
  assertEquals(r2.total, 1); // 총원 증가하지 않음!

  // 3. 골뱅이 없이 다시 호출 (JiN_KY_00)
  const r3 = await recordAttendance(blob, "JiN_KY_00", "JiN_KY_00", day);
  assertEquals(r3.isFirst, false);
  assertEquals(r3.entry.seq, 1);
  assertEquals(r3.total, 1);

  // 4. 다른 사용자 출석 (@석이-s1n)
  const r4 = await recordAttendance(blob, "@석이-s1n", "@석이-s1n", day);
  assertEquals(r4.isFirst, true);
  assertEquals(r4.entry.seq, 2);
  assertEquals(r4.total, 2);

  // 5. 그 사용자도 유튜브 크론 수신
  const r5 = await recordAttendance(blob, "@석이-s1n", "ucwsnv69io8a_kmxoa4dm9wq", day);
  assertEquals(r5.isFirst, false);
  assertEquals(r5.entry.seq, 2);
  assertEquals(r5.total, 2);
});

Deno.test("출석체크: 기존 중복 출석 데이터(14건->7건) 자동 정제 및 순번 연속 재부여", async () => {
  // 실제 라이브에서 발생했던 14건의 중복 데이터 시뮬레이션
  const dirtyState = {
    dayKey: broadcastDay(),
    total: 14,
    entries: {
      "@jin_ky_00": { seq: 1, author: "@JiN_KY_00", authorId: "@jin_ky_00", at: "2026-10-31T03:52:16.262Z" },
      "uca1o4nqxetr9-7noisj3uwa": { seq: 2, author: "@JiN_KY_00", authorId: "uca1o4nqxetr9-7noisj3uwa", at: "2026-10-31T03:52:18.422Z" },
      "@병신탐지기so": { seq: 3, author: "@병신탐지기so", authorId: "@병신탐지기so", at: "2026-10-31T03:52:26.353Z" },
      "@석이-s1n": { seq: 4, author: "@석이-s1n", authorId: "@석이-s1n", at: "2026-10-31T03:52:47.114Z" },
      "@할머니-samsinhalmeoni": { seq: 5, author: "@할머니-Samsinhalmeoni", authorId: "@할머니-samsinhalmeoni", at: "2026-10-31T03:52:56.058Z" },
      "@min-n1m7p": { seq: 6, author: "@MIN-n1m7p", authorId: "@min-n1m7p", at: "2026-10-31T03:53:08.905Z" },
      "ucp8t0n08yjjxls5dvylvaww": { seq: 7, author: "@병신탐지기so", authorId: "ucp8t0n08yjjxls5dvylvaww", at: "2026-10-31T03:53:19.240Z" },
      "ucwsnv69io8a_kmxoa4dm9wq": { seq: 8, author: "@석이-s1n", authorId: "ucwsnv69io8a_kmxoa4dm9wq", at: "2026-10-31T03:53:19.840Z" },
      "uccz9ak6m8xxgmjd3g64k6lg": { seq: 9, author: "@할머니-Samsinhalmeoni", authorId: "uccz9ak6m8xxgmjd3g64k6lg", at: "2026-10-31T03:53:20.780Z" },
      "ucz1-2mc4kobixa6pqwo0p_a": { seq: 10, author: "@MIN-n1m7p", authorId: "ucz1-2mc4kobixa6pqwo0p_a", at: "2026-10-31T03:53:21.367Z" },
      "@윤이23": { seq: 11, author: "@윤이23", authorId: "@윤이23", at: "2026-10-31T03:53:54.378Z" },
      "@수맘_개굴": { seq: 12, author: "@수맘_개굴", authorId: "@수맘_개굴", at: "2026-10-31T03:54:08.015Z" },
      "ucsqatkfb-9mak3eiwionq3a": { seq: 13, author: "@윤이23", authorId: "ucsqatkfb-9mak3eiwionq3a", at: "2026-10-31T03:54:19.375Z" },
      "ucsf8keokwjhoqwp5clp_peq": { seq: 14, author: "@수맘_개굴", authorId: "ucsf8keokwjhoqwp5clp_peq", at: "2026-10-31T03:54:20.104Z" },
    },
  };

  const { state: clean, changed } = sanitizeAttendanceState(dirtyState as never);
  assertEquals(changed, true);
  assertEquals(clean.total, 7); // 정확히 7명으로 정제

  const list = Object.values(clean.entries).sort((a, b) => a.seq - b.seq);
  assertEquals(list.length, 7);
  assertEquals(list.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7]);
  assertEquals(list[0].author, "@JiN_KY_00");
  assertEquals(list[0].authorId, "uca1o4nqxetr9-7noisj3uwa"); // 유튜브 채널 ID 보존
  assertEquals(list[1].author, "@병신탐지기so");
  assertEquals(list[2].author, "@석이-s1n");
  assertEquals(list[3].author, "@할머니-Samsinhalmeoni");
  assertEquals(list[4].author, "@MIN-n1m7p");
  assertEquals(list[5].author, "@윤이23");
  assertEquals(list[6].author, "@수맘_개굴");

  // readAttendanceState 를 통해서도 자동 저장 및 정제되는지 확인
  const blob = memoryBlob({ engagement_attendance: dirtyState });
  const readSt = await readAttendanceState(blob);
  assertEquals(readSt.total, 7);
  const readList = Object.values(readSt.entries).sort((a, b) => a.seq - b.seq);
  assertEquals(readList.length, 7);
  assertEquals(readList[0].seq, 1);
  assertEquals(readList[6].seq, 7);
});

Deno.test("matchUserIdentity: 닉네임 @ 유무, 채널ID 교차, 대소문자 무관 매칭", () => {
  assertEquals(
    matchUserIdentity({ author: "@JiN_KY_00", authorId: "@jin_ky_00" }, { author: "@JiN_KY_00", authorId: "uca123" }),
    true,
  );
  assertEquals(
    matchUserIdentity({ author: "@JiN_KY_00", authorId: "uca123" }, { author: "jin_ky_00", authorId: "jin_ky_00" }),
    true,
  );
  assertEquals(
    matchUserIdentity({ author: "김철수", authorId: "u1" }, { author: "이영희", authorId: "u2" }),
    false,
  );
  assertEquals(
    matchUserIdentity({ author: "시청자", authorId: "u1" }, { author: "시청자", authorId: "u2" }),
    false,
  );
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

Deno.test("isNightbotUser: 대소문자, 골뱅이 유무, 한국어/영어 나이트봇 표기 판정", () => {
  assertEquals(isNightbotUser("Nightbot"), true);
  assertEquals(isNightbotUser("@Nightbot"), true);
  assertEquals(isNightbotUser("nightbot"), true);
  assertEquals(isNightbotUser("@nightbot"), true);
  assertEquals(isNightbotUser("나이트봇"), true);
  assertEquals(isNightbotUser("@나이트봇"), true);
  assertEquals(isNightbotUser("시청자", "nightbot"), true);
  assertEquals(isNightbotUser("시청자", "나이트봇"), true);

  // 일반 시청자
  assertEquals(isNightbotUser("철수"), false);
  assertEquals(isNightbotUser("수혁"), false);
  assertEquals(isNightbotUser("nightbot_fan"), false);
  assertEquals(isNightbotUser("Nightbot fan", "UC_viewerA"), false);
  assertEquals(isNightbotUser("나이트봇 팬", "UC_viewerB"), false);
  assertEquals(isNightbotUser(" nightbot "), true);
  assertEquals(isNightbotUser("＠Nightbot"), true);
  assertEquals(isNightbotUser("나이트봇팬"), false);
  assertEquals(isNightbotUser(""), false);
  assertEquals(isNightbotUser(undefined, undefined), false);
});

Deno.test("수맘 집계 및 Top 10 순위에서 나이트봇(Nightbot) 완전 제외 검증", () => {
  const state = {
    authors: {
      legacy_nb: { author: "Nightbot", count: 100 }, // 기존 레거시 데이터
    },
  };
  const msgs = [
    { author: "철수", authorId: "u1" },
    { author: "Nightbot", authorId: "uc_nb" },
    { author: "@nightbot", authorId: "uc_nb2" },
    { author: "나이트봇", authorId: "uc_nb3" },
    { author: "철수", authorId: "u1" },
    { author: "영희", authorId: "u2" },
  ];
  tallyChatActivity(state, msgs);

  // 신규 Nightbot 메시지는 state.authors에 등록되지 않음
  assertEquals(Object.keys(state.authors).includes("uc_nb"), false);
  assertEquals(Object.keys(state.authors).includes("uc_nb2"), false);

  // getTopChatters 호출 시 레거시 Nightbot(100회)도 1위가 아니라 완전히 걸러짐
  const top = getTopChatters(state, 5);
  assertEquals(top.length, 2);
  assertEquals(top[0].author, "철수");
  assertEquals(top[0].count, 2);
  assertEquals(top[1].author, "영희");
  assertEquals(top[1].count, 1);
  assertEquals(top.some((c) => c.author.toLowerCase().includes("nightbot")), false);

  // VOD 댓글 포맷에서도 Nightbot 제외 및 참여자/채팅 수에서 제외
  const comment = formatSumamComment(state, 10);
  assertEquals(comment.includes("Nightbot"), false);
  assertEquals(comment.includes("총 참여 시청자: 2명"), true);
  assertEquals(comment.includes("총 채팅: 3개"), true);

  // 텔레그램 카드 포맷에서도 Nightbot 제외
  const tgLines = formatSumamTelegram(state, 10).join("\n");
  assertEquals(tgLines.includes("Nightbot"), false);
  assertEquals(tgLines.includes("총 참여 시청자: 2명"), true);
  assertEquals(tgLines.includes("총 채팅: 3개"), true);
});

Deno.test("!수맘: 나이트봇 제외 시 점유율(%) 및 TOP 5 정상 산정 검증", () => {
  const chatAct = {
    authors: {
      nb: { author: "Nightbot", count: 100 },
      u1: { author: "철수", count: 10 },
      u2: { author: "영희", count: 10 },
    },
  };
  const top = getTopChatters(chatAct, 10);
  const validAuthors = Object.entries(chatAct.authors)
    .filter(([id, a]) => !isNightbotUser(a.author, id))
    .map(([_, a]) => a);
  const total = validAuthors.reduce((s, a) => s + a.count, 0);
  assertEquals(total, 20); // 나이트봇 100건이 빠진 20이어야 함
  const medals = ["🥇", "🥈", "🥉"];
  const lines = top.slice(0, 5).map((c, i) => {
    const pct = total > 0 ? ((c.count / total) * 100).toFixed(1) : "0.0";
    const medal = medals[i] ?? `${i + 1}위`;
    return `${medal}${c.author}(${c.count}회,${pct}%)`;
  });
  const text = `🏆 수맘 TOP 5: ${lines.join(" ")}`;
  assertEquals(text.includes("Nightbot"), false);
  assertEquals(text.includes("50.0%"), true); // 나이트봇 제외로 점유율 50.0% 정확히 산출
});


Deno.test("수맘: 나이트봇 이름으로 시작하는 일반 시청자도 집계한다", () => {
  const state = { authors: {} };
  tallyChatActivity(state, [
    { author: "Nightbot fan", authorId: "UC_viewerA" },
    { author: "나이트봇 팬", authorId: "UC_viewerB" },
    { author: "Nightbot fan", authorId: "UC_viewerA" },
    { author: " Nightbot ", authorId: "UC_bot" },
    { author: "@나이트봇", authorId: "UC_botKR" },
  ]);
  assertEquals(state, { authors: {
    UC_viewerA: { author: "Nightbot fan", count: 2 },
    UC_viewerB: { author: "나이트봇 팬", count: 1 },
  } });
  assertEquals(getTopChatters(state, 10), [
    { author: "Nightbot fan", count: 2 },
    { author: "나이트봇 팬", count: 1 },
  ]);
});

Deno.test("수맘: 레거시 이름 접두어 시청자의 총합과 점유율을 보존한다", async () => {
  const state = { authors: {
    UC_bot: { author: "Nightbot", count: 100 },
    UC_viewerA: { author: "Nightbot fan", count: 3 },
    UC_viewerB: { author: "나이트봇 팬", count: 1 },
  } };
  const comment = formatSumamComment(state, 10);
  const telegram = formatSumamTelegram(state, 10).join("\n");
  for (const text of [comment, telegram]) {
    assertEquals(text.includes("Nightbot fan"), true);
    assertEquals(text.includes("나이트봇 팬"), true);
    assertEquals(text.includes("75.0%"), true);
    assertEquals(text.includes("25.0%"), true);
    assertEquals(text.includes("총 참여 시청자: 2명"), true);
    assertEquals(text.includes("총 채팅: 4개"), true);
    assertEquals(text.includes("100회"), false);
  }
  const hook = telegramCommands(memoryBlob({ [CHAT_ACTIVITY_KEY]: state }),
    new URL("https://example.val.run"));
  const reply = await hook("수맘", "", "steven");
  assertEquals(reply?.suffix, "총 2명 (4채팅)");
  assertEquals((reply?.body as { lines: string[] }).lines.join("\n"), telegram);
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

Deno.test("tallyChatActivity: 첫 활동 시각(firstAt)과 최근 활동 시각(lastAt) 누적 및 체류 시간 계산", () => {
  const state = { authors: {} };
  const msgs = [
    { author: "유저A", authorId: "u1", publishedAt: "2026-11-02T01:00:00.000Z" }, // 10:00 KST
    { author: "유저B", authorId: "u2", publishedAt: "2026-11-02T02:00:00.000Z" }, // 11:00 KST
    { author: "유저A", authorId: "u1", publishedAt: "2026-11-02T03:30:00.000Z" }, // 12:30 KST
    { author: "Nightbot", authorId: "nb", publishedAt: "2026-11-02T03:31:00.000Z" },
  ];

  tallyChatActivity(state, msgs);

  // Nightbot 제외 확인
  assertEquals(state.authors["nb"], undefined);

  // 유저A: firstAt = 01:00, lastAt = 03:30 (2시간 30분 = 150분 = 9,000,000ms)
  const userA = state.authors["u1"];
  assertEquals(userA.count, 2);
  assertEquals(userA.firstAt, "2026-11-02T01:00:00.000Z");
  assertEquals(userA.lastAt, "2026-11-02T03:30:00.000Z");

  const durA = getChatterDurationMs(userA);
  assertEquals(durA, 2.5 * 3600 * 1000);
  assertEquals(formatDurationKst(durA), "2시간 30분");

  // 유저B: firstAt === lastAt (체류 1분 미만)
  const userB = state.authors["u2"];
  assertEquals(userB.count, 1);
  assertEquals(getChatterDurationMs(userB), 0);
  assertEquals(formatDurationKst(0), "1분 미만");
});

Deno.test("getTopWatchers: 체류 시간 내림차순 및 채팅 수 동률 처리 정렬", () => {
  const state = {
    authors: {
      u1: { author: "짧게침", count: 100, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T01:30:00Z" }, // 30분 체류
      u2: { author: "오래봄", count: 10, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T06:00:00Z" },  // 5시간 체류
      u3: { author: "중간봄A", count: 50, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T03:00:00Z" }, // 2시간 체류
      u4: { author: "중간봄B", count: 20, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T03:00:00Z" }, // 2시간 체류 (채팅 적음)
      nb: { author: "나이트봇", count: 500, firstAt: "2026-11-02T00:00:00Z", lastAt: "2026-11-02T10:00:00Z" },
    },
  };

  const watchers = getTopWatchers(state, 5);
  assertEquals(watchers.length, 4); // 나이트봇 제외
  assertEquals(watchers[0].author, "오래봄");   // 5시간 체류로 1위
  assertEquals(watchers[1].author, "중간봄A"); // 2시간 체류 중 채팅 50회로 2위
  assertEquals(watchers[2].author, "중간봄B"); // 2시간 체류 중 채팅 20회로 3위
  assertEquals(watchers[3].author, "짧게침");  // 30분 체류로 4위
});

Deno.test("formatSumamWatchRanking: !수맘시청 TOP 5 포맷 검증", () => {
  const state = {
    authors: {
      u1: { author: "시청자1", count: 50, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T05:00:00Z" },
      u2: { author: "@시청자2", count: 30, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T03:30:00Z" },
    },
  };

  const text = formatSumamWatchRanking(state, 5);
  assertEquals(text.startsWith("⏱️ 수맘 시청 TOP 2:"), true);
  assertEquals(text.includes("🥇@시청자1(4시간,50회)"), true);
  assertEquals(text.includes("🥈@시청자2(2시간 30분,30회)"), true);
});

Deno.test("findChatterRecord & formatUserWatchRecord: 개인 시청 기록 상세 조회", () => {
  const state = {
    authors: {
      u1: { author: "@석이-s1n", count: 261, firstAt: "2026-11-02T00:00:00.000Z", lastAt: "2026-11-02T09:34:00.000Z" }, // 09:00 ~ 18:34 KST (9시간 34분)
      u2: { author: "@신규유저", count: 1, firstAt: "2026-11-02T09:30:00.000Z", lastAt: "2026-11-02T09:30:00.000Z" },   // 18:30 KST (1분 미만)
    },
  };

  // 1. @ 유무 무관 정확 매칭
  const rec1 = findChatterRecord(state, "석이-s1n");
  assertNotEquals(rec1, null);
  assertEquals(rec1!.count, 261);
  assertEquals(rec1!.rank, 1);
  assertEquals(formatDurationKst(rec1!.durationMs), "9시간 34분");

  // 포맷 확인
  const msg1 = formatUserWatchRecord(state, "@석이-s1n");
  assertEquals(msg1.includes("첫 활동 09:00 ~ 최근 18:34 (체류 9시간 34분)"), true);
  assertEquals(msg1.includes("총 261회 (채팅 1위"), true);

  // 2. 1분 미만 체류자 포맷
  const msg2 = formatUserWatchRecord(state, "신규유저");
  assertEquals(msg2.includes("최근 18:30 (체류 1분 미만)"), true);
  assertEquals(msg2.includes("총 1회 (채팅 2위"), true);

  // 3. 존재하지 않는 시청자
  const msg3 = formatUserWatchRecord(state, "없는사람");
  assertEquals(msg3, "⏱️ '없는사람'님의 시청/채팅 기록을 찾을 수 없어요.");
});

Deno.test("formatSumamComment & formatSumamTelegram: 체류 시간 미표기 및 순수 채팅수/비율 포맷 검증 (2.4.18)", () => {
  const state = {
    authors: {
      u1: { author: "유저A", count: 10, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T03:00:00Z" }, // 2시간
      u2: { author: "유저B", count: 5, firstAt: "2026-11-02T01:00:00Z", lastAt: "2026-11-02T01:00:30Z" },  // 30초
    },
  };

  const comment = formatSumamComment(state, 10);
  assertEquals(comment.includes("유저A: 10회 (66.7%)"), true);
  assertEquals(comment.includes("체류"), false);
  assertEquals(comment.includes("유저B: 5회 (33.3%)"), true);

  const tgLines = formatSumamTelegram(state, 10).join("\n");
  assertEquals(tgLines.includes("유저A: **10회** (66.7%)"), true);
  assertEquals(tgLines.includes("체류"), false);
});

Deno.test("RANK_MEDALS: 1위~10위 왕관 및 메달·보석·스타 10개 뱃지 전수 적용 검증", () => {
  assertEquals(RANK_MEDALS.length, 10);
  assertEquals(RANK_MEDALS, [
    "🥇", // 1위 (금메달)
    "🥈", // 2위 (은메달)
    "🥉", // 3위 (동메달)
    "🏅", // 4위 (메달)
    "🎖️", // 5위 (훈장)
    "💎", // 6위 (다이아몬드)
    "🔮", // 7위 (수정구)
    "🌟", // 8위 (빛나는 별)
    "⭐", // 9위 (스타)
    "✨", // 10위 (반짝이)
  ]);

  // 11명 시청자 생성
  const authors: Record<string, { author: string; count: number; firstAt?: string; lastAt?: string }> = {};
  for (let i = 1; i <= 11; i++) {
    authors[`u${i}`] = {
      author: `시청자${i}`,
      count: 100 - i * 5,
      firstAt: "2026-11-03T01:00:00Z",
      lastAt: `2026-11-03T0${Math.min(9, i)}:00:00Z`,
    };
  }
  const state = { authors };

  // 1. VOD 댓글에서 1위~10위 각각에 해당하는 메달 적용 확인
  const comment = formatSumamComment(state, 11);
  for (let i = 0; i < 10; i++) {
    const expectedBadge = RANK_MEDALS[i];
    assertEquals(comment.includes(`${expectedBadge} 시청자${i + 1}:`), true);
  }
  // 11위는 "11위" 텍스트 폴백
  assertEquals(comment.includes("11위 시청자11:"), true);

  // 2. 텔레그램 카드에서 1위~10위 각각 적용 확인
  const tgLines = formatSumamTelegram(state, 10).join("\n");
  for (let i = 0; i < 10; i++) {
    const expectedBadge = RANK_MEDALS[i];
    assertEquals(tgLines.includes(`${expectedBadge} @시청자${i + 1}:`), true);
  }

  // 3. 시청 시간 TOP 랭킹 포맷에서 1위~5위 메달 적용 확인
  const watchRanking = formatSumamWatchRanking(state, 5);
  for (let i = 0; i < 5; i++) {
    const expectedBadge = RANK_MEDALS[i];
    assertEquals(watchRanking.includes(`${expectedBadge}@시청자`), true);
  }
});
