// 2026.10.21 Ver. 1.9.6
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

export const YT_CHAT_STATE_KEY = "ytchat_state";
export const BUCKET_MS = 30_000; // 30초 버킷
const MIN_MSGS = 8; // 버킷이 하이라이트가 되려면 최소 메시지 수
const SPIKE_FACTOR = 2; // 최근 평균 대비 이 배수 이상이면 폭발
const LAUGH_PCT = 60; // 웃음 비율(%) 이 이상이면 "빵 터진" 구간
const RECENT_WINDOW = 10; // 평균 계산에 쓰는 최근 버킷 수
const MAX_HIGHLIGHTS = 60; // 보관하는 하이라이트 최대 수

export type Highlight = {
  atMs: number; // 방송 시작 기준 경과(ms)
  msgs: number; // 그 30초 메시지 수
  laughPct: number; // 웃음 비율(%)
  kind: "burst" | "laugh"; // 폭발(물량) · 빵터짐(웃음)
};

export type YtChatState = {
  videoId?: string;
  liveChatId?: string;
  pageToken?: string;
  startedAt?: string; // 방송 시작 ISO (상대 시각 기준)
  buckets?: Record<string, { m: number; l: number }>; // 열려 있는 버킷 (idx → 수)
  recent?: number[]; // 최근 완료된 버킷의 메시지 수 (평균용)
  highlights?: Highlight[];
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
): Highlight | null {
  if (msgs < MIN_MSGS) return null;
  const laughPct = msgs > 0 ? Math.round((laughs / msgs) * 100) : 0;
  const base = Math.max(MIN_MSGS, median(recent) * SPIKE_FACTOR);
  if (msgs >= base) return { atMs: 0, msgs, laughPct, kind: "burst" };
  if (laughPct >= LAUGH_PCT) return { atMs: 0, msgs, laughPct, kind: "laugh" };
  return null;
}

// 지금 시각(now)까지 완료된 버킷을 평가해 하이라이트를 뽑고, state 를 정리한다. (순수 함수)
export function finalizeBuckets(state: YtChatState, now: number): void {
  if (!state.startedAt) return;
  const startMs = Date.parse(state.startedAt);
  const curIdx = Math.floor((now - startMs) / BUCKET_MS);
  const buckets = state.buckets ?? {};
  const recent = state.recent ?? [];
  const highlights = state.highlights ?? [];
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
  while (highlights.length > MAX_HIGHLIGHTS) highlights.shift();
  state.buckets = buckets;
  state.recent = recent;
  state.highlights = highlights;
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

// 하이라이트 타임라인을 텔레그램 카드 본문 줄로 만든다.
export function formatHighlightTimeline(highlights: Highlight[]): string[] {
  if (!highlights.length) {
    return ["아직 기록된 하이라이트가 없어요.", "방송 중 채팅이 폭발하거나 빵 터진 구간이 자동으로 쌓입니다."];
  }
  const top = [...highlights].sort((a, b) => a.atMs - b.atMs);
  return top.map((h) => {
    const icon = h.kind === "laugh" ? "😂" : "🔥";
    const tag = h.kind === "laugh" ? "빵터짐" : "채팅 폭발";
    return `${icon} \`${clockFromMs(h.atMs)}\` ${tag} (${h.msgs}개${h.laughPct ? `, ㅋ ${h.laughPct}%` : ""})`;
  });
}

export async function readChatState(blob: Pick<BlobStore, "getJSON">): Promise<YtChatState> {
  return (await getJSONOr<YtChatState | null>(blob, YT_CHAT_STATE_KEY, null)) ?? {};
}

export function chatEnabled(): boolean {
  return (typeof Deno !== "undefined" ? Deno.env.get("YT_CHAT_ENABLED") : "")?.trim() === "1";
}
