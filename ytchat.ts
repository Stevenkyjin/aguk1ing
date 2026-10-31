// 2026.10.23 Ver. 2.0.0
// ytchat.ts — YouTube 라이브 채팅 리더 (기반) + #2 "채팅 폭발(ㅋㅋㅋ)" 하이라이트 타임라인.
//
// 설계
//  - 1분 크론(run-due) 안에서 방송 중일 때만 liveChatMessages.list 를 1회 호출해 새 메시지를 읽는다.
//    (읽기는 쿼터가 싸다 ~1~5 units/call → 하루 수천 units, 10k 한도 안)
//  - 메시지를 "방송 시작 기준 30초 버킷"으로 묶어 메시지 수·웃음 수를 센다.
//  - 지나간(완료된) 버킷이 평소보다 폭증하거나 웃음 비율이 높으면 하이라이트로 기록한다.
//  - 하이라이트는 방송 다시보기(VOD) 챕터·클립 따기용 타임라인으로 /하이라이트 에서 본다.
//  - 환경 변수 YT_CHAT_ENABLED 가 켜져 있어야 동작한다. (기본 꺼짐 — 쿼터·OAuth 준비 후 켠다)
//
// 쓰기(명령 답장·모더레이션)는 이 파일에 없다. (#5·#6 에서 확장) 지금은 전부 읽기 전용이다.

import { type BlobStore, getJSONOr } from "./core.ts";
import { deduplicateReporters, extractReportTarget, normalizeReporterName, toNfc } from "./shared.ts";
import {
  addDrawEntry,
  CHAT_ACTIVITY_KEY,
  checkAndClaimQuiz,
  type QuizWinner,
  readChatActivityState,
  readQuizState,
  recordAttendance,
  tallyChatActivity,
} from "./engagement.ts";

export const YT_CHAT_STATE_KEY = "ytchat_state";
export const BUCKET_MS = 30_000; // 30초 버킷
export const MIN_MSGS = 28; // 일반 폭발 기준: 30초당 28개 이상 (환경변수 YT_HIGHLIGHT_MIN 으로 조절 가능)
export const MIN_LAUGH_MSGS = 16; // 빵터짐 최소 기준: 30초당 16개 이상
export const SUPER_MSGS = 35; // 초대박 폭발 최소 기준: 30초당 35개 이상
export const SPIKE_FACTOR = 2.5; // 최근 평균 대비 배수 (2.5배 이상 급증)
export const LAUGH_PCT = 65; // 웃음 비율(%) 65% 이상이면 "빵 터진" 구간
export const RECENT_WINDOW = 20; // 최근 20개 버킷 (10분 윈도우) 평균 계산용
export const MAX_HIGHLIGHTS = 100; // 보관하는 하이라이트 최대 수
export const MERGE_GAP_MS = 60_000; // 1분 이내 연속 하이라이트는 1개 씬으로 합침 (피크 선별)

export type HighlightKind = "burst" | "laugh" | "combo" | "super";

export type Highlight = {
  atMs: number; // 방송 시작 기준 경과(ms)
  msgs: number; // 그 30초 메시지 수 (피크)
  laughPct: number; // 웃음 비율(%)
  kind: HighlightKind; // burst(채팅 폭발) | laugh(빵터짐) | combo(폭발+빵터짐) | super(초대박 폭발)
  score?: number; // 화력 점수 (액기스 랭킹 및 장시간 방송 보존용)
  totalMsgs?: number; // 클러스터 씬 내 누적 메시지 수
  durationSec?: number; // 클러스터 씬 지속 시간(초)
};

export type YtChatState = {
  videoId?: string;
  liveChatId?: string;
  pageToken?: string;
  startedAt?: string; // 방송 시작 ISO (상대 시각 기준)
  buckets?: Record<string, { m: number; l: number }>; // 열려 있는 버킷 (idx → 수)
  recent?: number[]; // 최근 완료된 버킷의 메시지 수 (평균용)
  highlights?: Highlight[];
  commentedVideoId?: string; // 하이라이트를 VOD 댓글로 이미 올린 방송 ID (중복 방지)
  updatedAt?: string;
};

// 웃음 메시지 판정: ㅋ/ㅎ 2개 이상, 또는 웃음 이모지, 또는 lol/lmao.
export function isLaughMessage(text: string): boolean {
  if (!text) return false;
  const kh = (text.match(/[ㅋㅎ]/g) || []).length;
  if (kh >= 2) return true;
  if (/[😂🤣]/u.test(text)) return true;
  if (/\b(l+o+l+|lmao+|rofl)\b/i.test(text)) return true;
  return false;
}

// 상대 시각(ms)을 "H:MM:SS" 로. (VOD 챕터 표기용)
export function clockFromMs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const a = [...nums].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

// 완료된 버킷 하나가 하이라이트인지 판정한다. (순수 함수 — 테스트 용이)
export function evaluateBucket(
  msgs: number,
  laughs: number,
  recent: number[],
  minMsgs?: number,
): Highlight | null {
  const threshold = minMsgs ?? MIN_MSGS;
  if (msgs < Math.min(threshold, MIN_LAUGH_MSGS)) return null;

  const laughPct = msgs > 0 ? Math.round((laughs / msgs) * 100) : 0;
  const med = median(recent);
  const spikeThreshold = Math.max(threshold, med * SPIKE_FACTOR);

  const isBurst = msgs >= spikeThreshold;
  const isLaugh = laughPct >= LAUGH_PCT && msgs >= Math.min(threshold, MIN_LAUGH_MSGS);

  if (!isBurst && !isLaugh) return null;

  const isSuper = msgs >= SUPER_MSGS || (med >= 10 && msgs >= med * 3.5);

  let kind: HighlightKind = "burst";
  if (isBurst && isLaugh) {
    kind = "combo";
  } else if (isSuper) {
    kind = "super";
  } else if (isLaugh) {
    kind = "laugh";
  }

  // 화력 점수: 메시지 수 기본 + 웃음 가산 + 초대박/콤보 가산 (액기스 우선순위 산정용)
  const laughBonus = laughPct >= 50 ? 1 + (laughPct / 100) * 0.4 : 1.0;
  const superBonus = isSuper ? 1.5 : (kind === "combo" ? 1.3 : 1.0);
  const score = Math.round(msgs * laughBonus * superBonus);

  return { atMs: 0, msgs, laughPct, kind, score };
}

// 지금 시각(now)까지 완료된 버킷을 평가해 하이라이트를 뽑고, state 를 정리한다. (순수 함수)
export function finalizeBuckets(state: YtChatState, now: number): void {
  if (!state.startedAt) return;
  const startMs = Date.parse(state.startedAt);
  const curIdx = Math.floor((now - startMs) / BUCKET_MS);
  const buckets = state.buckets ?? {};
  const recent = state.recent ?? [];
  let highlights = state.highlights ?? [];
  // 완료된(현재보다 이전) 버킷을 인덱스 순서로 처리
  const doneIdx = Object.keys(buckets).map(Number).filter((i) => i < curIdx).sort((a, b) => a - b);
  for (const idx of doneIdx) {
    const b = buckets[idx];
    const hit = evaluateBucket(b.m, b.l, recent);
    if (hit) {
      hit.atMs = idx * BUCKET_MS + Math.floor(BUCKET_MS / 2);
      highlights.push(hit);
    }
    recent.push(b.m);
    while (recent.length > RECENT_WINDOW) recent.shift();
    delete buckets[idx];
  }
  // 연속 구간 합치기: 1분 이내 연속 하이라이트는 1개 씬으로 합치고 피크 선정
  highlights = mergeConsecutiveHighlights(highlights);

  // 보관 개수(MAX_HIGHLIGHTS)를 초과할 경우:
  // 단순히 시간순 앞부분을 삭제(FIFO)하면 장시간 방송에서 초반 하이라이트가 유실되므로,
  // 화력 점수(score)가 가장 낮은 하이라이트를 삭제하여 방송 전체의 최고 액기스 명장면들을 보존한다.
  if (highlights.length > MAX_HIGHLIGHTS) {
    highlights.sort((a, b) => (b.score ?? b.msgs) - (a.score ?? a.msgs));
    highlights = highlights.slice(0, MAX_HIGHLIGHTS);
    highlights.sort((a, b) => a.atMs - b.atMs);
  }

  state.buckets = buckets;
  state.recent = recent;
  state.highlights = highlights;
}

/**
 * 연속된 하이라이트(MERGE_GAP_MS 이내 간격)를 1개로 합친다.
 * 그룹 내에서 메시지 수가 가장 큰(피크) 하이라이트를 대표로 남기고,
 * 웃음 비율은 그룹 중 최대값, kind 는 laugh 가 하나라도 있으면 laugh.
 */
export function mergeConsecutiveHighlights(highlights: Highlight[]): Highlight[] {
  if (highlights.length <= 1) return highlights;
  const sorted = [...highlights].sort((a, b) => a.atMs - b.atMs);
  const merged: Highlight[] = [];
  let group: Highlight[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].atMs - group[group.length - 1].atMs <= MERGE_GAP_MS) {
      group.push(sorted[i]);
    } else {
      merged.push(pickPeak(group));
      group = [sorted[i]];
    }
  }
  merged.push(pickPeak(group));
  return merged;
}

function pickPeak(group: Highlight[]): Highlight {
  let peak = group[0];
  let maxLaughPct = group[0].laughPct;
  let maxScore = group[0].score ?? group[0].msgs;
  let hasLaugh = group[0].kind === "laugh" || group[0].kind === "combo";
  let hasBurst = group[0].kind === "burst" || group[0].kind === "super" || group[0].kind === "combo";
  let hasSuper = group[0].kind === "super" || group[0].msgs >= SUPER_MSGS;
  let totalMsgs = group[0].msgs;

  for (let i = 1; i < group.length; i++) {
    const h = group[i];
    totalMsgs += h.msgs;
    if (h.msgs > peak.msgs) peak = h;
    if (h.laughPct > maxLaughPct) maxLaughPct = h.laughPct;
    if ((h.score ?? h.msgs) > maxScore) maxScore = h.score ?? h.msgs;
    if (h.kind === "laugh" || h.kind === "combo") hasLaugh = true;
    if (h.kind === "burst" || h.kind === "super" || h.kind === "combo") hasBurst = true;
    if (h.kind === "super" || h.msgs >= SUPER_MSGS) hasSuper = true;
  }

  let kind: HighlightKind = peak.kind;
  if (hasBurst && hasLaugh) {
    kind = "combo";
  } else if (hasSuper) {
    kind = "super";
  } else if (hasLaugh) {
    kind = "laugh";
  } else {
    kind = "burst";
  }

  const durationSec = Math.max(30, Math.round((group[group.length - 1].atMs - group[0].atMs) / 1000) + 30);

  return {
    atMs: peak.atMs,
    msgs: peak.msgs,
    laughPct: maxLaughPct,
    kind,
    score: maxScore,
    totalMsgs: group.length > 1 ? totalMsgs : undefined,
    durationSec: group.length > 1 ? durationSec : undefined,
  };
}

// 새 메시지들을 버킷에 더한다. (순수 함수) msg: { publishedAt, text }
export function addMessages(
  state: YtChatState,
  messages: { publishedAt: string; text: string }[],
): void {
  if (!state.startedAt) return;
  const startMs = Date.parse(state.startedAt);
  const buckets = state.buckets ?? {};
  for (const msg of messages) {
    const rel = Date.parse(msg.publishedAt) - startMs;
    if (!Number.isFinite(rel) || rel < 0) continue;
    const idx = Math.floor(rel / BUCKET_MS);
    const b = buckets[idx] ?? { m: 0, l: 0 };
    b.m++;
    if (isLaughMessage(msg.text)) b.l++;
    buckets[idx] = b;
  }
  state.buckets = buckets;
}

// 하이라이트 종류별 아이콘 및 태그 문구 판정
export function highlightTag(h: Highlight): { icon: string; tag: string } {
  if (h.kind === "combo") {
    return { icon: "🔥🤣", tag: "폭발+빵터짐" };
  }
  if (h.kind === "super") {
    return { icon: "💥", tag: "초대박 폭발" };
  }
  if (h.kind === "laugh") {
    return { icon: "😂", tag: "빵터짐" };
  }
  return { icon: "🔥", tag: "채팅 폭발" };
}

// 하이라이트 타임라인을 텔레그램 카드 본문 줄로 만든다.
export function formatHighlightTimeline(highlights: Highlight[], videoId?: string): string[] {
  if (!highlights.length) {
    return ["아직 기록된 하이라이트가 없어요.", "방송 중 채팅이 폭발하거나 빵 터진 구간이 자동으로 쌓입니다."];
  }
  const top = [...highlights].sort((a, b) => a.atMs - b.atMs);
  return top.map((h) => {
    const { icon, tag } = highlightTag(h);
    const timeStr = clockFromMs(h.atMs);
    const timeDisplay = videoId
      ? `[${timeStr}](https://youtu.be/${videoId}?t=${Math.floor(h.atMs / 1000)})`
      : `\`${timeStr}\``;
    const laughInfo = h.laughPct ? `, ㅋ ${h.laughPct}%` : "";
    const durationInfo = h.durationSec && h.durationSec > 30 ? `, 약 ${Math.max(1, Math.round(h.durationSec / 60))}분 지속` : "";
    return `${icon} ${timeDisplay} ${tag} (${h.msgs}개${laughInfo}${durationInfo})`;
  });
}

export async function readChatState(blob: Pick<BlobStore, "getJSON">): Promise<YtChatState> {
  return (await getJSONOr<YtChatState | null>(blob, YT_CHAT_STATE_KEY, null)) ?? {};
}

export function chatEnabled(): boolean {
  return (typeof Deno !== "undefined" ? Deno.env.get("YT_CHAT_ENABLED") : "")?.trim() === "1";
}

// 방송 종료 후 VOD 에 하이라이트 타임라인을 "스패너(모더레이터) 계정 댓글" 로 올릴지. (기본 꺼짐)
//   영상 설명 편집(videos.update)은 영상 주인만 가능하지만, 댓글(commentThreads.insert)은
//   force-ssl 스코프면 주인이 아니어도 쓸 수 있어서 스패너 계정으로 가능하다.
export function vodCommentEnabled(): boolean {
  return (typeof Deno !== "undefined" ? Deno.env.get("YT_VOD_COMMENT") : "")?.trim() === "1";
}

// VOD 댓글용 하이라이트 타임라인 (일반 텍스트). 유튜브가 "H:MM:SS" 를 자동으로 클릭 이동 링크로 만든다.
// (텔레그램 카드용 formatHighlightTimeline 과 달리 백틱·** 같은 마크다운을 쓰지 않는다)
export function formatHighlightComment(highlights: Highlight[]): string {
  const top = [...highlights].sort((a, b) => a.atMs - b.atMs);
  const lines = top.map((h) => {
    const { icon, tag } = highlightTag(h);
    const extra = h.laughPct ? `, ㅋ ${h.laughPct}%` : "";
    const durationInfo = h.durationSec && h.durationSec > 30 ? ` [약 ${Math.max(1, Math.round(h.durationSec / 60))}분 지속]` : "";
    return `${clockFromMs(h.atMs)} ${icon} ${tag} (${h.msgs}개${extra}${durationInfo})`;
  });
  return [
    "📺 오늘 방송 하이라이트 타임라인",
    "",
    ...lines,
    "",
    "※ 채팅 반응을 보고 AguKing_Timeline_Bot이 자동으로 선별한 명장면 구간이에요. 시각을 누르면 그 장면으로 이동합니다.",
  ].join("\n");
}

// ── 공통: 채팅 메시지 한 건 ──────────────────────────────────
export type ChatMessage = { publishedAt: string; text: string; authorId: string; author?: string };

// ── 시청자 신고 (!신고 대상): 읽기 전용, 텔레그램 알림만 ─────────
export const REPORTS_KEY = "ytchat_reports";
export type ReportsState = {
  videoId?: string;
  // 대상(소문자) → { 표기용 대상, 신고자ID→이름, 이미 알린 신고자 수, 채금 완료 여부 및 단계, 만료 시각, 영구 숨김 여부 }
  targets: Record<
    string,
    {
      target: string;
      reporters: Record<string, string>;
      alerted: number;
      timedOut?: boolean;
      timeoutStep?: number;
      timeoutUntil?: number;
      banApplied?: boolean;
    }
  >;
};
export type ReportAlert = { target: string; reporters: string[]; count: number };
export type TimeoutAction = {
  target: string;
  count: number;
  durationSeconds: number;
  step: number;
  kind?: "timeout" | "permanent";
  author?: string;
  reason?: string;
  alertTitle?: string;
  alertDetail?: string;
};

// 몇 명이 같은 대상을 신고하면 알릴지. 기본 1(첫 신고부터). 많게 잡으면 장난 신고를 거른다.
export function reportMin(): number {
  const v = Number((typeof Deno !== "undefined" ? Deno.env.get("YT_REPORT_MIN") : "") || "");
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1;
}

// 유튜브 실시간 채팅 크론 신고 알림 발송 여부.
// Nightbot 실시간 !신고(report.ts)가 도입되었으므로 기본값은 꺼짐(false)으로 하여 중복 알림을 방지한다.
// 환경변수 YT_REPORT_ALERT=1 로 설정할 때만 1회성 알림을 발송한다.
export function reportAlertEnabled(): boolean {
  return (typeof Deno !== "undefined" ? Deno.env.get("YT_REPORT_ALERT") : "")?.trim() === "1";
}

// 신고 차단 목록 (환경변수 REPORT_BLOCKED_USERS / YT_REPORT_BLOCKED_USERS)
export function reportBlockedList(): string[] {
  const raw = ((typeof Deno !== "undefined"
    ? (Deno.env.get("REPORT_BLOCKED_USERS") || Deno.env.get("YT_REPORT_BLOCKED_USERS"))
    : "") ?? "").trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim().replace(/^@+/, "").toLowerCase())
    .filter(Boolean);
}

// ② 보호 대상: 신고해도 무시할 이름 목록(소문자). 스트리머·매니저·봇 등. 쉼표로 구분. (YT_REPORT_IGNORE)
export function reportIgnore(): string[] {
  const raw = (typeof Deno !== "undefined" ? Deno.env.get("YT_REPORT_IGNORE") : "") ?? "";
  return raw
    .split(",")
    .map((s) => s.trim().replace(/^@+/, "").toLowerCase())
    .filter(Boolean);
}

// ③ 한 신고자가 한 방송에서 신고할 수 있는 서로 다른 대상 수 상한. 기본 10. (YT_REPORT_MAX_PER_USER)
//   이 수를 넘으면 그 신고자의 새 대상 신고는 무시한다. ("아무나 다 신고" 도배 차단)
export function reportMaxPerUser(): number {
  const v = Number((typeof Deno !== "undefined" ? Deno.env.get("YT_REPORT_MAX_PER_USER") : "") || "");
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 10;
}

// 자동 채금: 기본 켜짐 (YT_AUTO_TIMEOUT=0 이면 꺼짐). 신고 YT_REPORT_TIMEOUT_AT명(기본 3) 누적 시
// YT_REPORT_TIMEOUT_SEC초(기본 600=10분)씩 단계별 누적 (1차 10분, 2차 20분, 3차 영구 숨김 /ban).
export function autoTimeoutEnabled(): boolean {
  const env = typeof Deno !== "undefined" ? Deno.env.get("YT_AUTO_TIMEOUT") : undefined;
  if (env !== undefined) return env.trim() !== "0";
  return true;
}
export function autoTimeoutAt(): number {
  const v = Number((typeof Deno !== "undefined" ? Deno.env.get("YT_REPORT_TIMEOUT_AT") : "") || "");
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 3;
}
export function timeoutSeconds(): number {
  const v = Number((typeof Deno !== "undefined" ? Deno.env.get("YT_REPORT_TIMEOUT_SEC") : "") || "");
  return Number.isFinite(v) && v >= 1 ? Math.min(Math.floor(v), 86400) : 600;
}

// "!신고 @대상 [사유]" 또는 "!report @대상 [사유]" 에서 대상을 뽑는다. @가 없으면 null.
// ④ 형식 검증: @가 없거나, 너무 짧거나(1글자) 링크·또 다른 명령 모양이면 무시한다. (장난·도배 차단)
export function parseReport(text: string): string | null {
  const m = (text || "").trim().match(/^!(?:신고|report)\s+(.+)/i);
  if (!m) return null;
  const { target, hasAt } = extractReportTarget(m[1]);
  if (!hasAt) return null; // @가 없으면 신고 불가
  if (!target || target === "신고대상" || target.length < 2) return null;
  if (/^!/.test(target)) return null; // "!신고 !스택" 같은 또 다른 명령
  if (/https?:\/\/|www\.|[\w-]+\.(?:com|net|kr|gg|io|xyz|link|tv|me)\b/i.test(target)) return null; // 링크/홍보
  return target;
}

// 메시지로 신고를 집계하고, 새로 기준을 넘은 대상의 알림 목록을 돌려준다. (순수 함수)
export function tallyReports(state: ReportsState, messages: ChatMessage[], min: number, now = Date.now()): ReportAlert[] {
  state.targets = state.targets ?? {};
  const ignore = reportIgnore(); // ② 보호 대상
  const cap = reportMaxPerUser(); // ③ 신고자별 대상 수 상한
  const blocked = reportBlockedList(); // 신고 차단 대상

  // 채금 만료된 대상은 신고자 목록을 리셋하여 재신고 가능하도록 정리
  for (const t of Object.values(state.targets)) {
    if (t.timedOut && t.timeoutUntil && now >= t.timeoutUntil) {
      t.timedOut = false;
      delete t.timeoutUntil;
      t.reporters = {};
      t.alerted = 0;
    }
  }

  // 신고자별로 이미 신고한 서로 다른 대상 수 (상한 판정용)
  const perUser: Record<string, number> = Object.create(null);
  for (const t of Object.values(state.targets)) {
    for (const [rid, rname] of Object.entries(t.reporters)) {
      const norm = normalizeReporterName(rname || rid);
      if (norm) perUser[norm] = (perUser[norm] || 0) + 1;
      perUser[rid] = (perUser[rid] || 0) + 1;
    }
  }
  for (const m of messages) {
    const target = parseReport(m.text);
    if (!target || !m.authorId) continue;
    const authorNorm = normalizeReporterName(m.author || "");
    if (authorNorm && blocked.includes(authorNorm)) continue; // 차단된 신고자 무시
    const key = target.toLowerCase();
    if (ignore.includes(key)) continue; // ② 보호 대상은 무시
    if (key === authorNorm || key === String(m.author || "").trim().toLowerCase()) continue; // 자기 자신 신고 무시
    const existing = state.targets[key];
    if (existing?.banApplied) continue; // 3차 영구 숨김 처리된 대상 무시
    if (existing?.timedOut && existing.timeoutUntil && now < existing.timeoutUntil) continue; // 채금 진행 중 무시

    const already = !!existing && (
      Object.hasOwn(existing.reporters, m.authorId) ||
      (authorNorm ? Object.hasOwn(existing.reporters, authorNorm) : false) ||
      (authorNorm ? Object.values(existing.reporters).some((name) => normalizeReporterName(name) === authorNorm) : false)
    );
    if (already) {
      // 신고자는 해당 대상에게 1회만 적용 (중복 집계 무시)
      continue;
    }
    // ③ 이 신고자가 새 대상을 신고하려는데 이미 상한을 채웠으면 무시
    const userReportCount = Math.max(
      perUser[m.authorId] || 0,
      authorNorm ? (perUser[authorNorm] || 0) : 0,
    );
    if (userReportCount >= cap) continue;
    perUser[m.authorId] = userReportCount + 1;
    if (authorNorm) perUser[authorNorm] = userReportCount + 1;

    const t = existing ?? { target, reporters: {}, alerted: 0 };
    if (authorNorm) {
      for (const [rid, rname] of Object.entries(t.reporters)) {
        if (rid === authorNorm || normalizeReporterName(rname) === authorNorm) {
          delete t.reporters[rid];
        }
      }
    }
    const reporterKey = authorNorm || m.authorId;
    t.reporters[reporterKey] = m.author || m.authorId.slice(0, 8);
    t.target = target;
    const dedup = deduplicateReporters(t.reporters);
    t.reporters = dedup.reporters;
    state.targets[key] = t;
  }
  // 대상이 너무 많아지지 않게 (오래된 소량 신고부터 정리)
  const keys = Object.keys(state.targets);
  if (keys.length > 200) {
    keys.sort((a, b) =>
      Object.keys(state.targets[a].reporters).length - Object.keys(state.targets[b].reporters).length
    );
    for (const k of keys.slice(0, keys.length - 200)) delete state.targets[k];
  }
  const alerts: ReportAlert[] = [];
  for (const t of Object.values(state.targets)) {
    const count = Object.keys(t.reporters).length;
    if (count >= min && count > t.alerted) {
      alerts.push({ target: t.target, reporters: Object.values(t.reporters), count });
      t.alerted = count;
    }
  }
  return alerts;
}

export function formatReportAlert(alert: ReportAlert): string[] {
  const names = alert.reporters.slice(0, 10).join(", ");
  const more = alert.reporters.length > 10 ? ` 외 ${alert.reporters.length - 10}명` : "";
  return [
    `🚨 신고 대상: **${alert.target}**`,
    `신고자 ${alert.count}명: ${names}${more}`,
    "필요하면 `/ban 대상` 으로 조치하세요. (자동 차단은 하지 않았어요)",
  ];
}

export function formatReportList(state: ReportsState): string[] {
  const ignore = reportIgnore();
  const rows = Object.values(state.targets ?? {})
    .filter((t) => !ignore.includes(t.target.trim().replace(/^@+/, "").toLowerCase()))
    .map((t) => ({
      target: t.target,
      count: Object.keys(t.reporters).length,
      step: t.timeoutStep || 0,
      banned: t.banApplied || false,
    }))
    .filter((r) => r.count > 0 || r.step > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);
  if (!rows.length) return ["접수된 시청자 신고가 없어요. (채팅에 `!신고 대상`)"];
  return ["이번 방송 신고 접수", ...rows.map((r, i) => {
    let status = `${r.count}명`;
    if (r.banned) status += " (🚫 영구 숨김)";
    else if (r.step > 0) status += ` (⚠️ ${r.step}차 누적)`;
    return `${i + 1}. ${r.target} — ${status}`;
  })];
}

export async function readReports(blob: Pick<BlobStore, "getJSON" | "setJSON">): Promise<ReportsState> {
  const rs = (await getJSONOr<ReportsState | null>(blob, REPORTS_KEY, null)) ?? { targets: {} };
  if (!rs.targets) rs.targets = {};
  const ignore = reportIgnore();
  let changed = false;

  // 0. 새로운 방송(videoId 변경) 감지 시 자동 초기화
  const st = await getJSONOr<{ videoId?: string } | null>(blob, "stream_reminder_state", null);
  if (st?.videoId && rs.videoId && rs.videoId !== st.videoId) {
    rs.videoId = st.videoId;
    rs.targets = {};
    changed = true;
  } else if (st?.videoId && !rs.videoId) {
    rs.videoId = st.videoId;
    changed = true;
  }

  // 1. 오염된 타겟 키 자동 정제 (사유나 공백이 붙은 타겟명을 정상 분리하여 병합)
  for (const k of Object.keys(rs.targets)) {
    const entry = rs.targets[k];
    if (!entry) {
      delete rs.targets[k];
      changed = true;
      continue;
    }
    const rawTarget = entry.target || k;
    const { target: cleanTarget, reason } = extractReportTarget(rawTarget);
    const cleanKey = (cleanTarget || "").trim().toLowerCase();

    if ((reason || k !== cleanKey) && cleanTarget && cleanTarget !== "신고대상") {
      if (cleanKey !== k) {
        if (!rs.targets[cleanKey]) {
          rs.targets[cleanKey] = {
            target: cleanTarget,
            reporters: { ...entry.reporters },
            alerted: entry.alerted || 0,
            timedOut: entry.timedOut,
            timeoutStep: entry.timeoutStep,
            timeoutUntil: entry.timeoutUntil,
            banApplied: entry.banApplied,
          };
        } else {
          Object.assign(rs.targets[cleanKey].reporters, entry.reporters);
          const dedup = deduplicateReporters(rs.targets[cleanKey].reporters);
          rs.targets[cleanKey].reporters = dedup.reporters;
          rs.targets[cleanKey].alerted = Math.min(
            Math.max(rs.targets[cleanKey].alerted || 0, entry.alerted || 0),
            Object.keys(rs.targets[cleanKey].reporters).length,
          );
          if (entry.timedOut) rs.targets[cleanKey].timedOut = true;
          if (entry.timeoutStep) {
            rs.targets[cleanKey].timeoutStep = Math.max(
              rs.targets[cleanKey].timeoutStep || 0,
              entry.timeoutStep,
            );
          }
          if (entry.timeoutUntil) {
            rs.targets[cleanKey].timeoutUntil = Math.max(
              rs.targets[cleanKey].timeoutUntil || 0,
              entry.timeoutUntil,
            );
          }
          if (entry.banApplied) rs.targets[cleanKey].banApplied = true;
        }
        delete rs.targets[k];
        changed = true;
      }
    }
  }

  // 2. 보호 대상 정리
  if (ignore.length > 0) {
    for (const k of Object.keys(rs.targets)) {
      const norm = (rs.targets[k]?.target || k).trim().replace(/^[@＠]+/, "").toLowerCase();
      if (ignore.includes(k) || ignore.includes(norm)) {
        delete rs.targets[k];
        changed = true;
      }
    }
  }

  // 3. 신고자 중복 정리 (대상별 동일 신고자는 1회만 인정)
  for (const t of Object.values(rs.targets)) {
    if (!t.reporters) {
      t.reporters = {};
      continue;
    }
    const dedup = deduplicateReporters(t.reporters);
    if (dedup.changed) {
      t.reporters = dedup.reporters;
      t.alerted = Math.min(t.alerted || 0, Object.keys(t.reporters).length);
      changed = true;
    }
  }
  if (changed && "setJSON" in blob) {
    await (blob as BlobStore).setJSON(REPORTS_KEY, rs);
  }
  return rs;
}

// 시청자 신고 누적 기록 초기화 (대상 지정 시 해당 대상만, 생략 시 방송 전체 초기화)
export async function clearReports(
  blob: BlobStore,
  target?: string,
): Promise<{ cleared: "all" | "target"; target?: string; remainingCount: number }> {
  const rs = await readReports(blob);
  if (!rs.targets) rs.targets = {};

  if (target && target.trim()) {
    const key = target.trim().replace(/^@+/, "").toLowerCase();
    const found = Object.keys(rs.targets).find((k) => k === key);
    if (found) {
      delete rs.targets[found];
    }
    await blob.setJSON(REPORTS_KEY, rs);
    const remainingCount = Object.keys(rs.targets).length;
    return { cleared: "target", target: target.trim(), remainingCount };
  }

  rs.targets = {};
  await blob.setJSON(REPORTS_KEY, rs);
  return { cleared: "all", remainingCount: 0 };
}

// ── #7 투표 (읽기 전용: 채팅으로 투표, 결과는 텔레그램) ──────────
export const VOTE_KEY = "ytchat_vote";
export type VoteState = {
  active: boolean;
  question: string;
  options: string[];
  voters: Record<string, number>; // 작성자 → 고른 번호(0-based). 마지막 투표가 유효.
  startedAt?: string;
};

// "투표 질문 | 보기1 | 보기2" 를 파싱한다. 보기는 2~6개.
export function parseVoteSpec(input: string): { question: string; options: string[] } | null {
  const parts = input.split("|").map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) return null; // 질문 + 보기 2개 이상
  const question = parts[0];
  const options = parts.slice(1, 7);
  if (options.length < 2) return null;
  return { question, options };
}

// 메시지가 어떤 보기에 투표하는지. 번호(1..N) 또는 보기 글자와 정확히 일치. 없으면 -1.
export function parseVoteChoice(text: string, options: string[]): number {
  const t = (text || "").trim();
  const num = Number(t);
  if (Number.isInteger(num) && num >= 1 && num <= options.length) return num - 1;
  const lower = t.toLowerCase();
  const idx = options.findIndex((o) => o.trim().toLowerCase() === lower);
  return idx;
}

export function voteCounts(vote: VoteState): number[] {
  const counts = vote.options.map(() => 0);
  for (const idx of Object.values(vote.voters)) {
    if (idx >= 0 && idx < counts.length) counts[idx]++;
  }
  return counts;
}

// 메시지들로 투표를 집계한다. (순수 함수 — voters 갱신)
export function tallyVote(vote: VoteState, messages: ChatMessage[]): void {
  if (!vote.active) return;
  for (const m of messages) {
    if (!m.authorId) continue;
    const idx = parseVoteChoice(m.text, vote.options);
    if (idx >= 0) vote.voters[m.authorId] = idx; // 마지막 선택이 유효
  }
}

export function formatVoteResult(vote: VoteState): string[] {
  const counts = voteCounts(vote);
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(0, ...counts);
  return [
    `**${vote.question}**`,
    `총 ${total}표`,
    ...vote.options.map((o, i) => {
      const n = counts[i];
      const pct = total ? Math.round((n / total) * 100) : 0;
      const win = n === max && n > 0 ? " 🏆" : "";
      return `${i + 1}. ${o} — ${n}표 (${pct}%)${win}`;
    }),
  ];
}

// ── #5 명령/키워드 집계 (읽기 전용) ─────────────────────────
export const CMD_STATS_KEY = "ytchat_cmdstats";
export type CmdStats = { videoId?: string; commands: Record<string, number>; total: number };

// 메시지에서 `!명령` 을 세어 stats 에 더한다. (순수 함수)
export function countCommands(stats: CmdStats, messages: ChatMessage[]): void {
  stats.commands = stats.commands ?? {};
  for (const m of messages) {
    const match = (m.text || "").trim().match(/^!([^\s!]{1,30})/);
    if (!match) continue;
    const cmd = match[1].toLowerCase();
    stats.commands[cmd] = (stats.commands[cmd] || 0) + 1;
    stats.total = (stats.total || 0) + 1;
  }
}

export function formatCmdStats(stats: CmdStats): string[] {
  const entries = Object.entries(stats.commands ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 12);
  if (!entries.length) return ["아직 집계된 채팅 명령이 없어요. (`!명령` 형태)"];
  return [
    `이번 방송 채팅 명령 ${stats.total || 0}회`,
    ...entries.map(([cmd, n], i) => `${i + 1}. \`!${cmd}\` — ${n}회`),
  ];
}

// ── #6 자동 모더레이션 (읽기 전용: 위반 감지 → 신고만) ──────────
export type ModHit = { authorId: string; text: string; reason: string };

export function moderationEnabled(): boolean {
  return (typeof Deno !== "undefined" ? Deno.env.get("YT_MOD_ENABLED") : "")?.trim() === "1";
}

export function bannedWords(): string[] {
  const raw = (typeof Deno !== "undefined" ? Deno.env.get("YT_MOD_BANNED") : "") ?? "";
  return raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

// 위반 메시지를 찾는다. (순수 함수) 링크·금지어·과도한 도배(같은 글자 20회+) 감지.
export function moderationHits(messages: ChatMessage[], banned: string[]): ModHit[] {
  const hits: ModHit[] = [];
  for (const m of messages) {
    const text = m.text || "";
    const lower = text.toLowerCase();
    let reason = "";
    if (/https?:\/\/|\b[\w-]+\.(?:com|net|kr|gg|io|xyz|link)\b/i.test(text)) reason = "링크/홍보 의심";
    else {
      const bad = banned.find((w) => w && lower.includes(w));
      if (bad) reason = `금지어(${bad})`;
      else if (/(.)\1{19,}/.test(text)) reason = "같은 글자 도배";
    }
    if (reason) hits.push({ authorId: m.authorId, text: text.slice(0, 120), reason });
  }
  return hits;
}

export function formatModHits(hits: ModHit[]): string[] {
  const top = hits.slice(0, 10);
  return [
    `채팅 위반 의심 ${hits.length}건 감지 (자동 삭제는 하지 않았어요)`,
    ...top.map((h) => `• [${h.reason}] ${h.text}`),
    hits.length > top.length ? `…외 ${hits.length - top.length}건` : "",
  ].filter(Boolean);
}

// ── #6.5 단시간 동일/유사 문장 도배 감지 및 자동 채금 ─────────
export const SPAM_TRACKER_KEY = "ytchat_spam_tracker";

export type SpamTracker = {
  videoId?: string;
  authors: Record<
    string,
    {
      author: string;
      messages: { text: string; at: number }[];
      lastTimeoutAt?: number;
      step?: number;
      timeoutUntil?: number;
      banApplied?: boolean;
    }
  >;
};

export function spamTimeoutEnabled(): boolean {
  const env = typeof Deno !== "undefined" ? Deno.env.get("YT_SPAM_TIMEOUT") : undefined;
  if (env !== undefined) return env.trim() !== "0";
  return true;
}

export function spamWindowMs(): number {
  const v = Number((typeof Deno !== "undefined" ? Deno.env.get("YT_SPAM_WINDOW_SEC") : "") || "");
  return (Number.isFinite(v) && v >= 10 ? Math.floor(v) : 60) * 1000;
}

export function spamThreshold(): number {
  const v = Number((typeof Deno !== "undefined" ? Deno.env.get("YT_SPAM_THRESHOLD") : "") || "");
  return Number.isFinite(v) && v >= 2 ? Math.floor(v) : 5; // 기본 5회 반복 시 채금
}

export function spamTimeoutSeconds(): number {
  const v = Number((typeof Deno !== "undefined" ? Deno.env.get("YT_SPAM_TIMEOUT_SEC") : "") || "");
  return Number.isFinite(v) && v >= 10 ? Math.min(Math.floor(v), 86400) : 3600; // 기본 60분(3600초)
}

// 텍스트 유사도 계산 (Levenshtein 거리 기반, 0.0 ~ 1.0)
export function stringSimilarity(a: string, b: string): number {
  const s1 = toNfc(a).trim().toLowerCase().replace(/\s+/g, " ");
  const s2 = toNfc(b).trim().toLowerCase().replace(/\s+/g, " ");
  if (s1 === s2) return 1.0;
  if (!s1 || !s2) return 0.0;

  // 문장 부호 및 기호 제외 순수 글자 일치 검사
  const c1 = s1.replace(/[^\p{L}\p{N}]+/gu, "");
  const c2 = s2.replace(/[^\p{L}\p{N}]+/gu, "");
  if (c1 && c1 === c2) return 1.0;

  const len1 = s1.length;
  const len2 = s2.length;
  const maxLen = Math.max(len1, len2);
  if (maxLen === 0) return 1.0;

  let prev = new Array(len2 + 1);
  let curr = new Array(len2 + 1);
  for (let j = 0; j <= len2; j++) prev[j] = j;

  for (let i = 1; i <= len1; i++) {
    curr[0] = i;
    const char1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= len2; j++) {
      const cost = char1 === s2.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    const temp = prev;
    prev = curr;
    curr = temp;
  }
  return Math.max(0, 1 - prev[len2] / maxLen);
}

// 도배 판정 제외 대상 여부 (8자 이하 짧은 연호/응원, 명령어, 자음/초성/웃음/반응, 이모지 등)
export function isSpamExempt(text: string): boolean {
  const t = toNfc(text).trim();
  // 8자 이하의 짧은 단어/연호(예: "누구업 누구업", "수혁업", "ㅋㄹㅇ", "나이스", "대박")는 무조건 허용
  if (t.length <= 8) return true;
  // !명령어 (예: !출석, !참여, !스택)
  if (/^![^\s]+/u.test(t)) return true;
  // 순수 자음/초성/웃음/반응 (ㅋ, ㅎ, ㅋㄹㅇ, ㅅㅅ, ㄲㅂ, ㄷㄷ, ?, !, ~, ^, ., 공백만으로 구성된 경우)
  if (/^[ㄱ-ㅎ\s!?~^.,]+$/u.test(t)) return true;
  // ~업 으로 끝나는 방송 응원 연호 (예: "OOO업", "누구누구업")
  if (/업[!?~^.\s]*$/u.test(t)) return true;
  // 이모지만으로 구성된 메시지
  const withoutEmoji = t.replace(/[\p{Extended_Pictographic}\uFE0F\u200D\s]/gu, "").trim();
  if (withoutEmoji.length === 0) return true;
  return false;
}

// 완전 일치 또는 유사도(기본 80% 이상) 판정
export function isDuplicateOrSimilar(a: string, b: string, threshold = 0.8): boolean {
  const s1 = toNfc(a).trim().toLowerCase().replace(/\s+/g, " ");
  const s2 = toNfc(b).trim().toLowerCase().replace(/\s+/g, " ");
  if (s1 === s2) return true;
  if (!s1 || !s2) return false;

  // 문장 부호/공백 제외 일치
  const c1 = s1.replace(/[^\p{L}\p{N}]+/gu, "");
  const c2 = s2.replace(/[^\p{L}\p{N}]+/gu, "");
  if (c1 && c1 === c2) return true;

  // 뒤에 숫자나 부호만 바꿔서 우회하는 경우 (예: "도배 1", "도배 2")
  const base1 = s1.replace(/[\d\s!?~^.,]+$/gu, "");
  const base2 = s2.replace(/[\d\s!?~^.,]+$/gu, "");
  if (base1.length >= 2 && base1 === base2) return true;

  return stringSimilarity(s1, s2) >= threshold;
}

export async function readSpamTracker(blob: Pick<BlobStore, "getJSON">): Promise<SpamTracker> {
  const st = await getJSONOr<SpamTracker | null>(blob, SPAM_TRACKER_KEY, null);
  return st && typeof st === "object" && st.authors ? st : { authors: {} };
}

export function checkSpamMessages(
  state: SpamTracker,
  messages: ChatMessage[],
  now = Date.now(),
): TimeoutAction[] {
  if (!state.authors) state.authors = {};
  const timeouts: TimeoutAction[] = [];
  const ignore = reportIgnore();
  const windowMs = spamWindowMs();
  const threshold = spamThreshold();
  const baseDurSec = spamTimeoutSeconds();

  for (const m of messages) {
    if (!m.text || !m.authorId) continue;
    if (isSpamExempt(m.text)) continue;

    const authorId = m.authorId.trim();
    const authorName = (m.author || "").trim();
    const authorNorm = (authorName || authorId).replace(/^[@＠]+/, "").toLowerCase();

    // 보호 대상(화이트리스트)은 도배 채금에서 제외
    if (ignore.includes(authorId.toLowerCase()) || (authorNorm && ignore.includes(authorNorm))) {
      continue;
    }

    const entry = state.authors[authorId] = state.authors[authorId] ?? {
      author: authorName,
      messages: [],
      step: 0,
    };
    if (authorName) entry.author = authorName;

    // 이미 3차 영구 숨김 처리된 사용자는 무시
    if (entry.banApplied) {
      continue;
    }

    let at = m.publishedAt ? Date.parse(m.publishedAt) : now;
    if (!Number.isFinite(at)) at = now;

    // 현재 채금 진행 중이면 추가 메시지 수집 및 중복 채금 방어
    if (entry.timeoutUntil && at < entry.timeoutUntil) {
      continue;
    }

    // 이미 최근 타임아웃을 받았다면 해당 윈도우 내 중복 채금 방어
    if (entry.lastTimeoutAt && (at - entry.lastTimeoutAt < windowMs)) {
      continue;
    }

    // 윈도우(기본 60초) 지난 과거 메시지 정리
    entry.messages = entry.messages.filter((prev) => at - prev.at <= windowMs && at >= prev.at - 5000);

    // 새 메시지 추가
    entry.messages.push({ text: m.text, at });

    // 현재 메시지와 동일/유사한 메시지 카운트
    const matching = entry.messages.filter((prev) => isDuplicateOrSimilar(prev.text, m.text));

    if (matching.length >= threshold) {
      const nextStep = (entry.step ?? 0) + 1;
      entry.step = nextStep;
      entry.lastTimeoutAt = at;
      entry.messages = entry.messages.filter((prev) => !matching.includes(prev));

      if (nextStep >= 3) {
        // 3차 도배: 영구 숨김 (/ban)
        entry.banApplied = true;
        delete entry.timeoutUntil;
        timeouts.push({
          target: authorId,
          author: authorName,
          count: matching.length,
          durationSeconds: 0,
          step: nextStep,
          kind: "permanent",
          reason: `단시간 동일/유사 문장 도배 3차 누적 (${matching.length}회 반복으로 영구 숨김): "${m.text.slice(0, 30)}"`,
          alertTitle: "🚨 자동 영구 숨김 (도배 3차 누적)",
          alertDetail: `1분 내 동일/유사 문장 ${matching.length}회 반복 도배 (3차) → **채널에서 사용자 영구 숨김(/ban)** 적용\n• 도배 내용: \`${m.text.slice(0, 60)}\``,
        });
      } else if (nextStep === 2) {
        // 2차 도배: 3시간 (10,800초 / 180분)
        const durSec = 10800;
        entry.timeoutUntil = at + durSec * 1000;
        timeouts.push({
          target: authorId,
          author: authorName,
          count: matching.length,
          durationSeconds: durSec,
          step: nextStep,
          kind: "timeout",
          reason: `단시간 동일/유사 문장 도배 2차 누적 (${matching.length}회 반복, 3시간 채금): "${m.text.slice(0, 30)}"`,
          alertTitle: "⛔ 자동 채금 (도배 감지 2차)",
          alertDetail: `1분 내 동일/유사 문장 ${matching.length}회 반복 도배 (2차) → **3시간(180분) 채팅 금지** 적용\n• 도배 내용: \`${m.text.slice(0, 60)}\``,
        });
      } else {
        // 1차 도배: 60분 (3,600초)
        const durSec = baseDurSec;
        const mins = Math.round(durSec / 60);
        entry.timeoutUntil = at + durSec * 1000;
        timeouts.push({
          target: authorId,
          author: authorName,
          count: matching.length,
          durationSeconds: durSec,
          step: nextStep,
          kind: "timeout",
          reason: `단시간 동일/유사 문장 도배 1차 (${matching.length}회 반복): "${m.text.slice(0, 30)}"`,
          alertTitle: "⛔ 자동 채금 (도배 감지 1차)",
          alertDetail: `1분 내 동일/유사 문장 ${matching.length}회 반복 도배 (1차) → **${mins}분(1시간) 채팅 금지** 적용\n• 도배 내용: \`${m.text.slice(0, 60)}\``,
        });
      }
    }
  }

  // 메모리 정리: 12시간 이상 지난 비활성 유저 정리 (영구 숨김 대상 및 채금 진행 중 대상은 보존)
  for (const [k, v] of Object.entries(state.authors)) {
    if (v.banApplied) continue;
    if (v.timeoutUntil && now < v.timeoutUntil) continue;
    v.messages = v.messages.filter((m) => now - m.at <= windowMs);
    if (v.messages.length === 0 && (!v.lastTimeoutAt || now - v.lastTimeoutAt > 43_200_000)) {
      delete state.authors[k];
    }
  }

  return timeouts;
}

// ── blob 래퍼 & run-due 소비자 묶음 ───────────────────────────
export async function readVote(blob: Pick<BlobStore, "getJSON">): Promise<VoteState | null> {
  return await getJSONOr<VoteState | null>(blob, VOTE_KEY, null);
}

export async function readCmdStats(blob: Pick<BlobStore, "getJSON">): Promise<CmdStats> {
  return (await getJSONOr<CmdStats | null>(blob, CMD_STATS_KEY, null)) ?? { commands: {}, total: 0 };
}

// run-due(1분) 안에서, 폴링한 메시지로 투표·명령통계를 갱신하고 모더레이션 위반을 돌려준다.
// (모두 읽기 전용: YouTube 에 아무것도 쓰지 않는다)
export async function ingestChatConsumers(
  blob: BlobStore,
  videoId: string | undefined,
  messages: ChatMessage[],
): Promise<{
  modHits: ModHit[];
  reports: ReportAlert[];
  timeouts: TimeoutAction[];
  quizWinner?: QuizWinner;
}> {
  if (!messages.length) return { modHits: [], reports: [], timeouts: [] };

  // 0. 시청자 참여 (스피드 퀴즈 감지, 출석, 추첨, 채팅 활력 집계)
  let quizWinner: QuizWinner | undefined;
  try {
    const quiz = await readQuizState(blob);
    if (quiz?.active) {
      for (const m of messages) {
        const win = await checkAndClaimQuiz(blob, m.author || "시청자", m.authorId, m.text);
        if (win) {
          quizWinner = win;
          break;
        }
      }
    }
  } catch (err) {
    console.error("퀴즈 감지 오류:", String(err));
  }

  for (const m of messages) {
    const txt = m.text.trim();
    if (/^!(출석|출첵)(\s|$)/.test(txt)) {
      await recordAttendance(blob, m.author || "시청자", m.authorId).catch(() => {});
    } else if (/^!(참여|응모)(\s|$)/.test(txt)) {
      const entryText = txt.replace(/^!(참여|응모)\s*/, "");
      await addDrawEntry(blob, m.author || "시청자", m.authorId, entryText).catch(() => {});
    }
  }

  try {
    const act = await readChatActivityState(blob);
    if (videoId && act.videoId !== videoId) {
      act.videoId = videoId;
      act.authors = {};
    }
    tallyChatActivity(act, messages);
    await blob.setJSON(CHAT_ACTIVITY_KEY, act);
  } catch (err) {
    console.error("채팅 활력 집계 오류:", String(err));
  }

  // 투표: 진행 중이면 집계
  try {
    const vote = await readVote(blob);
    if (vote?.active) {
      tallyVote(vote, messages);
      await blob.setJSON(VOTE_KEY, vote);
    }
  } catch (err) {
    console.error("투표 집계 오류:", String(err));
  }
  // 명령 통계: 방송 바뀌면 초기화
  try {
    const stats = await readCmdStats(blob);
    if (videoId && stats.videoId !== videoId) {
      stats.videoId = videoId;
      stats.commands = {};
      stats.total = 0;
    }
    countCommands(stats, messages);
    await blob.setJSON(CMD_STATS_KEY, stats);
  } catch (err) {
    console.error("명령 통계 오류:", String(err));
  }
  // 시청자 신고(!신고 대상): 기준 넘은 대상 알림 목록 + 자동 채금 대상
  let reports: ReportAlert[] = [];
  const timeouts: TimeoutAction[] = [];
  try {
    const rs = await readReports(blob);
    if (videoId && rs.videoId !== videoId) {
      rs.videoId = videoId;
      rs.targets = {};
    }
    reports = tallyReports(rs, messages, reportMin());
    // 자동 채금: 켜져 있고, 신고자 수가 임계값(기본 3명)을 넘을 때마다 채금/숨김 발동
    if (autoTimeoutEnabled()) {
      const at = autoTimeoutAt();
      const baseSec = timeoutSeconds();
      const now = Date.now();
      for (const t of Object.values(rs.targets)) {
        if (t.banApplied) continue;

        // 아직 이전 채금이 진행 중인 경우 추가 채금 보류
        if (t.timedOut && t.timeoutUntil && now < t.timeoutUntil) {
          continue;
        }

        const count = Object.keys(t.reporters).length;
        if (count >= at) {
          const nextStep = (t.timeoutStep ?? 0) + 1;
          t.timeoutStep = nextStep;
          t.timedOut = true;

          if (nextStep >= 3) {
            // 4. 3차 채금이 발동되면, 자동으로 유튜브 숨김(/ban) 영구 차단 자동처리
            t.banApplied = true;
            t.reporters = {};
            t.alerted = 0;
            delete t.timeoutUntil;
            timeouts.push({
              target: t.target,
              count,
              durationSeconds: 0,
              step: nextStep,
              kind: "permanent",
              reason: `시청자 신고 3차 누적 제재 (${count}명 누적으로 영구 숨김)`,
              alertTitle: "🚨 자동 영구 숨김 (/ban)",
              alertDetail: `신고 3차 누적 (${count}명) → **채널에서 사용자 영구 숨김(/ban)** 적용`,
            });
          } else {
            // 1차: 10분(600초), 2차: 20분(1200초)
            const durationSeconds = Math.min(baseSec * nextStep, 86400);
            const mins = Math.round(durationSeconds / 60);
            t.timeoutUntil = now + durationSeconds * 1000;
            // 3. 대상자가 자동채금 후 풀리면 다시 초기화되게 만들어서 재신고 가능
            t.reporters = {};
            t.alerted = 0;
            timeouts.push({
              target: t.target,
              count,
              durationSeconds,
              step: nextStep,
              kind: "timeout",
              reason: `시청자 신고 ${count}명 누적 (${nextStep}차 누적 채금, ${mins}분)`,
              alertTitle: `⛔ 자동 채금 (신고 누적 ${nextStep}차)`,
              alertDetail: `신고 ${count}명 누적 (${nextStep}차) → **${mins}분 채팅 금지** 적용`,
            });
          }
        }
      }
    }
    await blob.setJSON(REPORTS_KEY, rs);
  } catch (err) {
    console.error("시청자 신고 집계 오류:", String(err));
  }
  // 단시간 동일/유사 문장 도배 감지 및 자동 채금 (기본 5분)
  if (spamTimeoutEnabled() && messages.length > 0) {
    try {
      const spamTracker = await readSpamTracker(blob);
      if (videoId && spamTracker.videoId !== videoId) {
        spamTracker.videoId = videoId;
        spamTracker.authors = {};
      }
      const spamTimeouts = checkSpamMessages(spamTracker, messages);
      timeouts.push(...spamTimeouts);
      await blob.setJSON(SPAM_TRACKER_KEY, spamTracker);
    } catch (err) {
      console.error("도배 감지 오류:", String(err));
    }
  }
  // 모더레이션: 켜져 있으면 위반 목록 (신고 발송은 부르는 쪽에서)
  const modHits = moderationEnabled() ? moderationHits(messages, bannedWords()) : [];
  return { modHits, reports, timeouts, quizWinner };
}
