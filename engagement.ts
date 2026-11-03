// 2026.11.03 Ver. 2.4.16
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// engagement.ts — 시청자 참여 및 호응 유도 모듈 (스피드 퀴즈, 출석체크 & 채팅 활력왕, OBS 즉석 룰렛 추첨)
//
// 1. 스피드 퀴즈:
//    - 텔레그램 /quiz [정답] [질문] → 실시간 채팅(유튜브/나이트봇)에서 최초 정답자를 0.1초 단위로 감지
//    - 첫 정답자 감지 즉시 텔레그램 알림 발송 및 퀴즈 자동 마감
// 2. 출석체크 & 채팅 활력왕:
//    - 시청자 !출석 → 일자별 출석 번호 부여 ("15번째 출석 완료!")
//    - 방송 중 채팅 메시지 수 집계 → 방송 종료 결산 리포트에 "오늘 출석 1등" & "채팅 활력왕 Top 3" 자동 반영
// 3. OBS 즉석 돌림판 / 추첨기:
//    - 시청자 !참여 [사연/내용] → 실시간 참여 풀 수집 (1인 1참여)
//    - 텔레그램 /drawpick (또는 관리 화면) → OBS 화면에서 화려한 룰렛 회전 및 폭죽 이펙트와 함께 당첨자 팝업

import {
  type BlobStore,
  broadcastDay,
  getJSONOr,
  withBlobGuard,
  withLedgerGuard,
} from "./core.ts";
import { escapeHtml } from "./notify.ts";
import {
  cleanReporterDisplayName,
  normalizeReporterName,
  toNfc,
} from "./shared.ts";

// 닉네임 앞의 중복 @를 정리하여 항상 @ 1개로 통일 ("@@홍길동" -> "@홍길동")
export function formatMention(name?: string | null): string {
  const clean = toNfc(String(name || "")).trim().replace(/^[@＠]+/, "");
  return clean ? `@${clean}` : "@시청자";
}

// ── 1. 스피드 퀴즈 (Speed Quiz) ───────────────────────────────────

export const QUIZ_STATE_KEY = "engagement_quiz";

export type QuizWinner = {
  author: string;
  authorId: string;
  text: string;
  elapsedSec: number;
  at: string;
};

export type QuizState = {
  active: boolean;
  displayAnswer: string;
  normalizedAnswer: string;
  question?: string;
  startedAt: string;
  startedAtMs: number;
  winner?: QuizWinner;
};

// 정답 비교를 위해 공백, 특수문자 제거 및 소문자 정규화
export function normalizeQuizAnswer(raw: string): string {
  return toNfc(String(raw || ""))
    .toLowerCase()
    .replace(/[!?,.~@#$%^&*()_+\-=[\]{};':"\\|<>/`\s]/g, "")
    .trim();
}

export async function readQuizState(
  blob: Pick<BlobStore, "getJSON">,
): Promise<QuizState | null> {
  return await getJSONOr<QuizState | null>(blob, QUIZ_STATE_KEY, null);
}

export async function startQuiz(
  blob: Pick<BlobStore, "setJSON">,
  answer: string,
  question?: string,
): Promise<QuizState> {
  const norm = normalizeQuizAnswer(answer);
  if (!norm) {
    throw new Error("퀴즈 정답을 입력해주세요.");
  }
  const now = Date.now();
  const state: QuizState = {
    active: true,
    displayAnswer: answer.trim(),
    normalizedAnswer: norm,
    question: question?.trim() || undefined,
    startedAt: new Date(now).toISOString(),
    startedAtMs: now,
  };
  await blob.setJSON(QUIZ_STATE_KEY, state);
  return state;
}

export async function stopQuiz(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
): Promise<QuizState | null> {
  const state = await readQuizState(blob);
  if (!state || !state.active) return state;
  state.active = false;
  await blob.setJSON(QUIZ_STATE_KEY, state);
  return state;
}

// 주어진 메시지가 정답인지 판정하고 최초 우승자 기록
export async function checkAndClaimQuiz(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
  author?: string | null,
  authorId?: string | null,
  text?: string,
  nowMs = Date.now(),
): Promise<QuizWinner | null> {
  const state = await readQuizState(blob);
  if (!state || !state.active || state.winner) return null;

  const norm = normalizeQuizAnswer(text || "");
  if (norm !== state.normalizedAnswer) return null;

  const elapsedSec = Math.max(
    0.1,
    Math.round(((nowMs - state.startedAtMs) / 1000) * 10) / 10,
  );
  const safeAuthor = (author || "").trim() || "시청자";
  const safeId = (authorId || safeAuthor).trim().toLowerCase() || "guest";
  const winner: QuizWinner = {
    author: safeAuthor,
    authorId: safeId,
    text: (text || "").trim(),
    elapsedSec,
    at: new Date(nowMs).toISOString(),
  };

  state.active = false;
  state.winner = winner;
  await blob.setJSON(QUIZ_STATE_KEY, state);
  return winner;
}

// ── 2. 출석체크 (Attendance) ──────────────────────────────────────

export const ATTENDANCE_KEY = "engagement_attendance";

export type AttendanceEntry = {
  seq: number;
  author: string;
  authorId: string;
  at: string;
};

export type AttendanceState = {
  dayKey: string; // 06:00 기준 방송일 YYYY-MM-DD
  entries: Record<string, AttendanceEntry>; // authorId -> Entry
  total: number;
};

export async function readAttendanceState(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
): Promise<AttendanceState> {
  const curDay = broadcastDay();
  const st = await getJSONOr<AttendanceState | null>(
    blob,
    ATTENDANCE_KEY,
    null,
  );
  if (!st || st.dayKey !== curDay) {
    return { dayKey: curDay, entries: {}, total: 0 };
  }
  const sanitized = sanitizeAttendanceState(st);
  if (
    sanitized.changed && "setJSON" in blob && typeof blob.setJSON === "function"
  ) {
    await blob.setJSON(ATTENDANCE_KEY, sanitized.state);
  }
  return sanitized.state;
}

// 동일 사용자 판별 (대소문자 무관, @ 유무 무관, YouTube 채널 ID와 닉네임 교차 매칭)
export function matchUserIdentity(
  existing: { author: string; authorId?: string | null },
  query: { author?: string | null; authorId?: string | null },
): boolean {
  const eId = (existing.authorId || "").trim().toLowerCase();
  const qId = (query.authorId || "").trim().toLowerCase();
  if (
    eId &&
    qId &&
    eId !== "guest" &&
    eId !== "anonymous" &&
    eId !== "시청자" &&
    eId === qId
  ) {
    return true;
  }

  const eAuthorNorm = normalizeReporterName(existing.author);
  const qAuthorNorm = normalizeReporterName(query.author || "");
  if (
    eAuthorNorm &&
    qAuthorNorm &&
    eAuthorNorm !== "시청자" &&
    eAuthorNorm !== "anonymous" &&
    eAuthorNorm !== "guest" &&
    eAuthorNorm === qAuthorNorm
  ) {
    return true;
  }

  const eIdNorm = normalizeReporterName(existing.authorId || "");
  const qIdNorm = normalizeReporterName(query.authorId || "");
  if (
    eIdNorm &&
    qAuthorNorm &&
    eIdNorm !== "시청자" &&
    eIdNorm !== "anonymous" &&
    eIdNorm !== "guest" &&
    eIdNorm === qAuthorNorm
  ) {
    return true;
  }
  if (
    eAuthorNorm &&
    qIdNorm &&
    eAuthorNorm !== "시청자" &&
    eAuthorNorm !== "anonymous" &&
    eAuthorNorm !== "guest" &&
    eAuthorNorm === qIdNorm
  ) {
    return true;
  }

  return false;
}

// 출석 상태 무결성 검증 및 중복 정제: 동일 인물 중복 제거, 최초 출석 시각 기준 순번(1, 2, 3...) 재부여
export function sanitizeAttendanceState(
  st: AttendanceState,
): { state: AttendanceState; changed: boolean } {
  if (!st || !st.entries || typeof st.entries !== "object") {
    return {
      state: { dayKey: st?.dayKey || broadcastDay(), entries: {}, total: 0 },
      changed: false,
    };
  }

  const rawList = Object.values(st.entries).filter(
    (e): e is AttendanceEntry =>
      !!e && typeof e === "object" && typeof e.author === "string" &&
      typeof e.seq === "number",
  );

  if (rawList.length === 0) {
    const emptyChanged = st.total !== 0 || Object.keys(st.entries).length !== 0;
    return {
      state: { dayKey: st.dayKey || broadcastDay(), entries: {}, total: 0 },
      changed: emptyChanged,
    };
  }

  // 순번 오름차순, 등록시각 오름차순으로 정렬
  const sorted = [...rawList].sort((a, b) => {
    if (a.seq !== b.seq) return a.seq - b.seq;
    return Date.parse(a.at || "") - Date.parse(b.at || "");
  });

  const uniqueList: AttendanceEntry[] = [];
  let hasDuplicate = false;

  for (const item of sorted) {
    const existingIndex = uniqueList.findIndex((u) =>
      matchUserIdentity(u, item)
    );
    if (existingIndex >= 0) {
      hasDuplicate = true;
      const prev = uniqueList[existingIndex];
      // YouTube channel ID(uc...)를 우선 보존하고, @가 있는 닉네임을 우선 보존
      const itemIsChannelId = (item.authorId || "").toLowerCase().startsWith(
        "uc",
      );
      const prevIsChannelId = (prev.authorId || "").toLowerCase().startsWith(
        "uc",
      );
      const bestId = itemIsChannelId && !prevIsChannelId
        ? item.authorId
        : prev.authorId;

      const itemHasAt = (item.author || "").startsWith("@");
      const prevHasAt = (prev.author || "").startsWith("@");
      const bestAuthor = itemHasAt && !prevHasAt ? item.author : prev.author;

      const earliestAt = Date.parse(item.at || "") < Date.parse(prev.at || "")
        ? item.at
        : prev.at;

      uniqueList[existingIndex] = {
        ...prev,
        author: bestAuthor,
        authorId: bestId,
        at: earliestAt,
      };
    } else {
      uniqueList.push({ ...item });
    }
  }

  // 최초 등록 시각(at) 기준 순서대로 재정렬
  uniqueList.sort((a, b) => {
    const diffAt = Date.parse(a.at || "") - Date.parse(b.at || "");
    if (!isNaN(diffAt) && diffAt !== 0) return diffAt;
    return a.seq - b.seq;
  });

  // 1부터 순번 재부여
  const nextEntries: Record<string, AttendanceEntry> = {};
  uniqueList.forEach((entry, index) => {
    const newSeq = index + 1;
    if (entry.seq !== newSeq) {
      hasDuplicate = true;
    }
    const cleanEntry: AttendanceEntry = {
      ...entry,
      seq: newSeq,
    };
    const key =
      (cleanEntry.authorId || cleanEntry.author).trim().toLowerCase() ||
      `u_${newSeq}`;
    nextEntries[key] = cleanEntry;
  });

  const changed = hasDuplicate ||
    st.total !== uniqueList.length ||
    Object.keys(st.entries).length !== uniqueList.length;

  return {
    state: {
      dayKey: st.dayKey || broadcastDay(),
      entries: nextEntries,
      total: uniqueList.length,
    },
    changed,
  };
}

// 출석 등록: 1인당 1회만 인정 (중복 출석 시 기존 순번 반환, 신규면 새 순번 부여)
export async function recordAttendance(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
  author?: string | null,
  authorId?: string | null,
  dayKey?: string,
): Promise<{ isFirst: boolean; entry: AttendanceEntry; total: number }> {
  const curDay = dayKey || broadcastDay();
  const safeAuthor = (author || "").trim() || "시청자";
  const rawId = (authorId || safeAuthor).trim();
  const safeId = rawId.toLowerCase() || "guest";

  const run = async () => {
    let st = await getJSONOr<AttendanceState | null>(
      blob,
      ATTENDANCE_KEY,
      null,
    );
    if (!st || st.dayKey !== curDay) {
      st = { dayKey: curDay, entries: {}, total: 0 };
    }

    const { state: cleanSt, changed: sanitizedChanged } =
      sanitizeAttendanceState(st);
    st = cleanSt;

    // 이미 출석한 사용자인지 판별
    const existingKey = Object.keys(st.entries).find((k) =>
      matchUserIdentity(st.entries[k], { author: safeAuthor, authorId: safeId })
    );

    if (existingKey) {
      const existing = st.entries[existingKey];
      let updated = false;
      if (
        safeId.startsWith("uc") &&
        !existing.authorId.toLowerCase().startsWith("uc")
      ) {
        existing.authorId = safeId;
        updated = true;
      }
      if (safeAuthor.startsWith("@") && !existing.author.startsWith("@")) {
        existing.author = safeAuthor;
        updated = true;
      }
      if (sanitizedChanged || updated) {
        await blob.setJSON(ATTENDANCE_KEY, st);
      }
      return { isFirst: false, entry: existing, total: st.total };
    }

    st.total++;
    const entry: AttendanceEntry = {
      seq: st.total,
      author: safeAuthor,
      authorId: safeId,
      at: new Date().toISOString(),
    };
    st.entries[safeId] = entry;
    await blob.setJSON(ATTENDANCE_KEY, st);
    return { isFirst: true, entry, total: st.total };
  };

  if ("delete" in blob && typeof (blob as BlobStore).delete === "function") {
    return await withBlobGuard(blob as BlobStore, "lock_attendance", run);
  }
  return await run();
}

// ── 3. 채팅 활력왕 집계 (Chat Activity Champions) ─────────────────

export const CHAT_ACTIVITY_KEY = "engagement_chat_activity";

export type ChatterEntry = {
  author: string;
  count: number;
  firstAt?: string;
  lastAt?: string;
};

export type ChatActivityState = {
  videoId?: string;
  authors: Record<string, ChatterEntry>;
};

/**
 * 채팅 작성자가 나이트봇(Nightbot)인지 판별한다.
 * 대소문자 무관, @ 접두어 유무 무관, 한국어/영어 표기 지원.
 */
export function isNightbotUser(
  author?: string | null,
  authorId?: string | null,
): boolean {
  const normName = String(author ?? "")
    .trim()
    .replace(/^[@＠]+/, "")
    .toLowerCase();
  const normId = String(authorId ?? "")
    .trim()
    .replace(/^[@＠]+/, "")
    .toLowerCase();

  return (
    normName === "nightbot" ||
    normName === "나이트봇" ||
    normId === "nightbot" ||
    normId === "나이트봇"
  );
}

export async function readChatActivityState(
  blob: Pick<BlobStore, "getJSON">,
): Promise<ChatActivityState> {
  return (
    (await getJSONOr<ChatActivityState | null>(
      blob,
      CHAT_ACTIVITY_KEY,
      null,
    )) ?? {
      authors: {},
    }
  );
}

export function tallyChatActivity(
  state: ChatActivityState,
  messages: { author?: string; authorId: string; publishedAt?: string }[],
  fallbackNow?: string,
): void {
  for (const m of messages) {
    if (isNightbotUser(m.author, m.authorId)) continue;
    const id = (m.authorId || m.author || "").trim();
    if (!id) continue;
    const name = (m.author || "시청자").trim();
    const cur = state.authors[id] ?? { author: name, count: 0 };
    cur.count++;
    if (name) cur.author = name;

    const at = m.publishedAt || fallbackNow;
    if (at) {
      const atMs = Date.parse(at);
      if (!isNaN(atMs)) {
        if (!cur.firstAt || atMs < Date.parse(cur.firstAt)) {
          cur.firstAt = at;
        }
        if (!cur.lastAt || atMs > Date.parse(cur.lastAt)) {
          cur.lastAt = at;
        }
      }
    }
    state.authors[id] = cur;
  }
}

/**
 * 시청자의 첫 활동~최근 활동 간 체류 시간(ms)을 계산한다.
 */
export function getChatterDurationMs(
  entry?: { firstAt?: string; lastAt?: string } | null,
): number {
  if (!entry?.firstAt || !entry?.lastAt) return 0;
  const start = Date.parse(entry.firstAt);
  const end = Date.parse(entry.lastAt);
  if (isNaN(start) || isNaN(end) || end < start) return 0;
  return end - start;
}

/**
 * 밀리초(ms) 단위 체류 시간을 사람이 읽기 쉬운 한국어("9시간 15분", "45분", "1분 미만")로 포맷한다.
 */
export function formatDurationKst(ms: number): string {
  if (ms <= 0) return "1분 미만";
  const totalMinutes = Math.floor(ms / 60000);
  if (totalMinutes < 1) return "1분 미만";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분`;
  if (minutes === 0) return `${hours}시간`;
  return `${hours}시간 ${minutes}분`;
}

/**
 * ISO 시각 문자열을 KST 기준 HH:MM 으로 변환한다.
 */
export function formatTimeKst(iso?: string): string {
  if (!iso) return "-";
  const date = new Date(Date.parse(iso) + 9 * 3600000);
  if (isNaN(date.getTime())) return "-";
  const h = String(date.getUTCHours()).padStart(2, "0");
  const m = String(date.getUTCMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export function getTopChatters(
  state: ChatActivityState,
  limit = 3,
): { author: string; count: number; firstAt?: string; lastAt?: string }[] {
  return Object.entries(state.authors)
    .filter(([id, a]) => a.count > 0 && !isNightbotUser(a.author, id))
    .map(([_, a]) => ({
      author: a.author,
      count: a.count,
      ...(a.firstAt ? { firstAt: a.firstAt } : {}),
      ...(a.lastAt ? { lastAt: a.lastAt } : {}),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/**
 * 체류(시청) 시간 기준 상위 시청자 목록을 추출한다.
 * 동률 시 작성 채팅 수 기준 내림차순 정렬.
 */
export function getTopWatchers(
  state: ChatActivityState,
  limit = 5,
): { author: string; authorId: string; count: number; durationMs: number; firstAt?: string; lastAt?: string }[] {
  return Object.entries(state.authors)
    .filter(([id, a]) => a.count > 0 && !isNightbotUser(a.author, id))
    .map(([id, a]) => ({
      author: a.author,
      authorId: id,
      count: a.count,
      durationMs: getChatterDurationMs(a),
      firstAt: a.firstAt,
      lastAt: a.lastAt,
    }))
    .sort((a, b) => {
      if (b.durationMs !== a.durationMs) {
        return b.durationMs - a.durationMs;
      }
      return b.count - a.count;
    })
    .slice(0, limit);
}

/**
 * 수맘 랭킹 1위~10위 아이콘 (메달, 훈장, 보석, 스타)
 * 1~3위 올림픽 메달, 4~5위 명예 훈장, 6~7위 보석, 8~10위 스타/반짝이
 */
export const RANK_MEDALS: readonly string[] = [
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
];

/**
 * !수맘시청 랭킹 응답 메시지 포맷 (시청 시간 TOP 5)
 */
export function formatSumamWatchRanking(
  state: ChatActivityState,
  limit = 5,
): string {
  const top = getTopWatchers(state, limit);
  if (!top.length) return "⏱️ 아직 집계된 시청 기록이 없어요.";
  const lines = top.map((w, i) => {
    const medal = RANK_MEDALS[i] ?? `${i + 1}위`;
    const dur = formatDurationKst(w.durationMs);
    const authorName = formatMention(w.author).replace(/^@/, "");
    return `${medal}@${authorName}(${dur},${w.count}회)`;
  });
  return `⏱️ 수맘 시청 TOP ${top.length}: ${lines.join(" ")}`;
}

/**
 * 닉네임 또는 채널 ID로 시청자의 기록을 조회한다.
 */
export function findChatterRecord(
  state: ChatActivityState,
  query: string,
): { author: string; authorId: string; count: number; durationMs: number; firstAt?: string; lastAt?: string; rank: number; totalChatters: number; pct: string } | null {
  const qClean = query.trim().replace(/^[!@＠]+/, "").toLowerCase();
  if (!qClean) return null;

  const validEntries = Object.entries(state.authors)
    .filter(([id, a]) => a.count > 0 && !isNightbotUser(a.author, id))
    .map(([id, a]) => ({ id, ...a }));

  if (!validEntries.length) return null;

  const totalMessages = validEntries.reduce((s, a) => s + a.count, 0);

  // 1. 정확한 일치
  let found = validEntries.find((e) => {
    const normAuthor = e.author.trim().replace(/^[!@＠]+/, "").toLowerCase();
    const normId = e.id.trim().replace(/^[!@＠]+/, "").toLowerCase();
    return normAuthor === qClean || normId === qClean;
  });

  // 2. 부분 일치
  if (!found) {
    found = validEntries.find((e) => {
      const normAuthor = e.author.trim().replace(/^[!@＠]+/, "").toLowerCase();
      return normAuthor.includes(qClean);
    });
  }

  if (!found) return null;

  const sortedByCount = [...validEntries].sort((a, b) => b.count - a.count);
  const rank = sortedByCount.findIndex((e) => e.id === found!.id) + 1;
  const pct = totalMessages > 0 ? ((found.count / totalMessages) * 100).toFixed(1) : "0.0";
  const durationMs = getChatterDurationMs(found);

  return {
    author: found.author,
    authorId: found.id,
    count: found.count,
    durationMs,
    firstAt: found.firstAt,
    lastAt: found.lastAt,
    rank,
    totalChatters: validEntries.length,
    pct,
  };
}

/**
 * 특정 시청자의 개인 시청 기록 메시지 포맷
 */
export function formatUserWatchRecord(
  state: ChatActivityState,
  query: string,
): string {
  const record = findChatterRecord(state, query);
  if (!record) {
    const cleanQ = query.trim().replace(/^[!@＠]+/, "");
    return `⏱️ '${cleanQ}'님의 시청/채팅 기록을 찾을 수 없어요.`;
  }

  const name = formatMention(record.author);
  const dur = formatDurationKst(record.durationMs);
  const first = formatTimeKst(record.firstAt);
  const last = formatTimeKst(record.lastAt);

  if (!record.firstAt) {
    return `⏱️ ${name}님의 기록: 총 ${record.count}회 (채팅 ${record.rank}위, ${record.pct}%) | 💡 다음 채팅 시 체류시간이 자동 누적됩니다.`;
  }

  if (record.durationMs < 60000) {
    return `⏱️ ${name}님의 시청기록: 최근 ${last} (체류 1분 미만) | 총 ${record.count}회 (채팅 ${record.rank}위, ${record.pct}%)`;
  }

  return `⏱️ ${name}님의 시청기록: 첫 활동 ${first} ~ 최근 ${last} (체류 ${dur}) | 총 ${record.count}회 (채팅 ${record.rank}위, ${record.pct}%)`;
}

// 오늘의 수맘 TOP 10 포맷 (VOD 댓글용 — 일반 텍스트, 마크다운 없음)
export function formatSumamComment(
  state: ChatActivityState,
  limit = 10,
): string {
  const top = getTopChatters(state, limit);
  if (!top.length) return "";
  const validAuthors = Object.entries(state.authors)
    .filter(([id, a]) => !isNightbotUser(a.author, id))
    .map(([_, a]) => a);
  const total = validAuthors.reduce((s, a) => s + a.count, 0);
  const totalChatters = validAuthors.length;
  const lines = top.map((c, i) => {
    const pct = total > 0 ? ((c.count / total) * 100).toFixed(1) : "0.0";
    const medal = RANK_MEDALS[i] ?? `${i + 1}위`;
    const durMs = getChatterDurationMs(c);
    const durStr = durMs >= 60000 ? ` (체류 ${formatDurationKst(durMs)})` : "";
    return `${medal} ${
      formatMention(c.author).replace(/^@/, "")
    }: ${c.count}회 (${pct}%)${durStr}`;
  });
  return [
    "🏆 오늘의 수맘 TOP 10",
    "",
    ...lines,
    "",
    `📊 총 참여 시청자: ${totalChatters}명 · 총 채팅: ${total}개`,
  ].join("\n");
}

// 오늘의 수맘 TOP 10 포맷 (텔레그램 카드용 — 마크다운 OK)
export function formatSumamTelegram(
  state: ChatActivityState,
  limit = 10,
): string[] {
  const top = getTopChatters(state, limit);
  if (!top.length) return ["현재 집계된 실시간 채팅 내역이 없습니다."];
  const validAuthors = Object.entries(state.authors)
    .filter(([id, a]) => !isNightbotUser(a.author, id))
    .map(([_, a]) => a);
  const total = validAuthors.reduce((s, a) => s + a.count, 0);
  const totalChatters = validAuthors.length;
  return [
    `현재 방송 실시간 수맘 순위 (Top ${top.length})`,
    "",
    ...top.map((c, i) => {
      const pct = total > 0 ? ((c.count / total) * 100).toFixed(1) : "0.0";
      const medal = RANK_MEDALS[i] ?? `${i + 1}위.`;
      const durMs = getChatterDurationMs(c);
      const durStr = durMs >= 60000 ? ` · ⏱️ 체류 ${formatDurationKst(durMs)}` : "";
      return `${medal} ${formatMention(c.author)}: **${c.count}회** (${pct}%)${durStr}`;
    }),
    "",
    `총 참여 시청자: ${totalChatters}명 · 총 채팅: ${total}개`,
  ];
}

// ── 4. 시청자 즉석 추첨기 / 룰렛 (Viewer Raffle & OBS Overlay) ────

export const DRAW_STATE_KEY = "engagement_draw";

export type DrawEntry = {
  author: string;
  authorId: string;
  text: string;
  at: string;
};

export type DrawWinner = {
  entry: DrawEntry;
  drawnAt: string;
  animationKey: string;
};

export type DrawState = {
  active: boolean;
  title?: string;
  entries: Record<string, DrawEntry>;
  winner?: DrawWinner;
  history: DrawWinner[];
};

export async function readDrawState(
  blob: Pick<BlobStore, "getJSON">,
): Promise<DrawState> {
  return (
    (await getJSONOr<DrawState | null>(blob, DRAW_STATE_KEY, null)) ?? {
      active: false,
      entries: {},
      history: [],
    }
  );
}

export async function startDraw(
  blob: BlobStore,
  title?: string,
): Promise<DrawState> {
  return withLedgerGuard(blob, async () => {
    const state: DrawState = {
      active: true,
      title: title?.trim() || undefined,
      entries: {},
      history: [],
    };
    await blob.setJSON(DRAW_STATE_KEY, state);
    return state;
  });
}

export async function addDrawEntry(
  blob: BlobStore,
  author?: string | null,
  authorId?: string | null,
  text?: string,
): Promise<
  { success: boolean; isNew: boolean; total: number; title?: string }
> {
  return withLedgerGuard(blob, async () => {
    const state = await readDrawState(blob);
    if (!state.active) {
      return { success: false, isNew: false, total: 0 };
    }
    const safeAuthor = (author || "").trim() || "시청자";
    const rawId = (authorId || safeAuthor).trim();
    const safeId = rawId.toLowerCase() || "guest";

    const existingKey = Object.keys(state.entries).find((k) =>
      matchUserIdentity(state.entries[k], {
        author: safeAuthor,
        authorId: safeId,
      })
    );

    const key = existingKey || safeId;
    const isNew = !existingKey;

    const existingEntry = existingKey ? state.entries[existingKey] : null;
    const bestAuthor = safeAuthor.startsWith("@") || !existingEntry
      ? safeAuthor
      : existingEntry.author;
    const bestId = safeId.startsWith("uc") || !existingEntry
      ? safeId
      : existingEntry.authorId;

    state.entries[key] = {
      author: bestAuthor,
      authorId: bestId,
      text: (text || "").trim(),
      at: existingEntry?.at || new Date().toISOString(),
    };
    await blob.setJSON(DRAW_STATE_KEY, state);
    return {
      success: true,
      isNew,
      total: Object.keys(state.entries).length,
      title: state.title,
    };
  });
}

export async function pickDrawWinner(
  blob: BlobStore,
): Promise<{ winner: DrawWinner | null; total: number }> {
  return withLedgerGuard(blob, async () => {
    const state = await readDrawState(blob);
    const items = Object.values(state.entries);
    if (!items.length) {
      return { winner: null, total: 0 };
    }

    // 무작위 1명 추첨
    const idx = Math.floor(Math.random() * items.length);
    const picked = items[idx];
    const winner: DrawWinner = {
      entry: picked,
      drawnAt: new Date().toISOString(),
      animationKey: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };

    state.winner = winner;
    state.history = [winner, ...(state.history || [])].slice(0, 20);
    await blob.setJSON(DRAW_STATE_KEY, state);
    return { winner, total: items.length };
  });
}

export async function resetDraw(
  blob: BlobStore,
): Promise<void> {
  return withLedgerGuard(blob, async () => {
    await blob.setJSON(DRAW_STATE_KEY, {
      active: false,
      entries: {},
      history: [],
    });
  });
}

// ── 5. OBS 오버레이 페이지 (투명 배경 추첨기 위젯) ────────────────

export function renderDrawOverlay(): string {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>시청자 추첨기 오버레이</title>
<style>
  :root { color-scheme: light dark; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: transparent; overflow: hidden;
    font-family: Pretendard, system-ui, -apple-system, sans-serif;
  }
  #widget {
    position: absolute; top: 20px; left: 20px;
    display: none; align-items: center; gap: 10px;
    background: rgba(18, 20, 28, 0.88);
    border: 2px solid rgba(255, 180, 50, 0.6);
    border-radius: 14px; padding: 10px 18px;
    color: #fff; box-shadow: 0 4px 20px rgba(0,0,0,0.5);
    backdrop-filter: blur(8px);
    transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  }
  #badge-icon { font-size: 24px; animation: bounce 2s infinite ease-in-out; }
  #badge-title { font-size: 15px; font-weight: 800; color: #ffb432; }
  #badge-cmd { font-size: 13px; color: #e0e0e0; margin-top: 2px; }
  #badge-count {
    background: #ff5f6d; color: #fff; font-size: 12px;
    font-weight: 800; padding: 3px 8px; border-radius: 999px;
    margin-left: 6px;
  }
  @keyframes bounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }

  /* 팝업 당첨 연출 */
  #winner-modal {
    position: fixed; inset: 0; display: none;
    align-items: center; justify-content: center;
    pointer-events: none;
  }
  #roulette-box {
    background: linear-gradient(145deg, #1f1b2e, #110f1a);
    border: 3px solid #ffd700; border-radius: 24px;
    padding: 30px 50px; text-align: center; color: #fff;
    box-shadow: 0 0 50px rgba(255, 215, 0, 0.6), inset 0 0 20px rgba(255, 215, 0, 0.2);
    transform: scale(0.8); opacity: 0;
    transition: all 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275);
  }
  #roulette-box.show { transform: scale(1); opacity: 1; }
  #roulette-title { font-size: 22px; font-weight: 700; color: #ffd700; letter-spacing: 2px; }
  #roulette-name {
    font-size: 42px; font-weight: 900; margin: 16px 0;
    color: #fff; text-shadow: 0 0 20px rgba(255,255,255,0.8);
    min-height: 50px;
  }
  #roulette-text { font-size: 18px; color: #ddd; max-width: 420px; word-break: break-all; }
  canvas#confetti { position: fixed; inset: 0; pointer-events: none; z-index: 99; }
</style>
</head>
<body>
<canvas id="confetti"></canvas>

<!-- 평상시 좌상단 참여 안내 배지 -->
<div id="widget">
  <div id="badge-icon">🎰</div>
  <div>
    <div id="badge-title">시청자 실시간 추첨 중</div>
    <div id="badge-cmd">채팅에 <strong style="color:#ffd700">!참여 [내용]</strong> 입력<span id="badge-count">0명</span></div>
  </div>
</div>

<!-- 추첨 당첨 팝업 모달 -->
<div id="winner-modal">
  <div id="roulette-box">
    <div id="roulette-title">🎉 당첨을 축하합니다! 🎉</div>
    <div id="roulette-name">추첨 중...</div>
    <div id="roulette-text"></div>
  </div>
</div>

<script>
let lastAnimationKey = "";
let isSpinning = false;

async function poll() {
  try {
    const res = await fetch("/api/draw");
    if (!res.ok) return;
    const data = await res.json();
    updateUI(data);
  } catch (e) {
    console.error(e);
  }
}

function updateUI(data) {
  const widget = document.getElementById("widget");
  const badgeTitle = document.getElementById("badge-title");
  const badgeCount = document.getElementById("badge-count");

  if (data.active && !isSpinning) {
    widget.style.display = "flex";
    badgeTitle.textContent = data.title ? ("🎰 " + data.title) : "🎰 시청자 실시간 추첨 중";
    const count = Object.keys(data.entries || {}).length;
    badgeCount.textContent = count + "명";
  } else if (!isSpinning) {
    widget.style.display = "none";
  }

  // 새로운 당첨자 트리거 감지
  if (data.winner && data.winner.animationKey && data.winner.animationKey !== lastAnimationKey) {
    lastAnimationKey = data.winner.animationKey;
    triggerRoulette(data.winner, Object.values(data.entries || {}));
  }
}

function triggerRoulette(winner, entries) {
  isSpinning = true;
  document.getElementById("widget").style.display = "none";
  const modal = document.getElementById("winner-modal");
  const box = document.getElementById("roulette-box");
  const nameEl = document.getElementById("roulette-name");
  const textEl = document.getElementById("roulette-text");

  modal.style.display = "flex";
  box.classList.add("show");
  textEl.textContent = "";

  // 룰렛 회전 애니메이션 (시청자 이름들이 휙휙 지나감)
  const names = entries.map(e => e.author);
  if (!names.includes(winner.entry.author)) names.push(winner.entry.author);

  let step = 0;
  const maxSteps = 25;
  let speed = 60;

  function spin() {
    nameEl.textContent = names[Math.floor(Math.random() * names.length)];
    step++;
    if (step < maxSteps) {
      speed += 10;
      setTimeout(spin, speed);
    } else {
      // 당첨자 확정 쿵!
      nameEl.textContent = "👑 " + winner.entry.author;
      textEl.textContent = winner.entry.text ? ('"' + winner.entry.text + '"') : "";
      shootConfetti();

      // 10초 후 팝업 닫기
      setTimeout(() => {
        box.classList.remove("show");
        setTimeout(() => {
          modal.style.display = "none";
          isSpinning = false;
        }, 500);
      }, 10000);
    }
  }
  spin();
}

// 간단한 폭죽/컨페티 이펙트
function shootConfetti() {
  const canvas = document.getElementById("confetti");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const particles = [];
  const colors = ["#ffd700", "#ff5f6d", "#ffb020", "#4cd964", "#5ac8fa"];
  for (let i = 0; i < 100; i++) {
    particles.push({
      x: canvas.width / 2, y: canvas.height / 2,
      vx: (Math.random() - 0.5) * 16, vy: (Math.random() - 0.7) * 16,
      size: Math.random() * 8 + 4, color: colors[Math.floor(Math.random() * colors.length)],
      life: 80,
    });
  }

  function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    for (const p of particles) {
      if (p.life > 0) {
        alive = true;
        p.x += p.vx; p.y += p.vy; p.vy += 0.3; p.life--;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
    }
    if (alive) requestAnimationFrame(render);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  render();
}

setInterval(poll, 2000);
poll();
</script>
</body>
</html>`;
}
