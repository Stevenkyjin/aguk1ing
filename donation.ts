// 2026.12.01 Ver. 2.4.33
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// donation.ts — 투네이션 후원 적립 API (/api/donation).
// main.ts 가 80,000자 제한을 넘지 않도록 분리한 파일이다.
// 스택 엔진은 stack.ts, 공통 도구는 core.ts 에서 바로 가져온다.
//
// 흡연↔금연, 먹어↔먹지마 상쇄처럼 "현재 스택을 읽고 → 차감 → 추가" 하는 작업과 선택 대기 목록 변경은
// withStackGuard() 로 감싸서 다른 요청(다른 프로세스 포함)과 섞이지 않게 한다.
//
// 텔레그램 알림은 채널 락 밖에서 보낸다. (Ver. 0.3.2)
//   processDonation 은 보낼 알림을 outcome.after 에 담아 두고, handleDonationApi 가 락을 푼 뒤·채팅 답장을 보낸 뒤 보낸다.
//   (예전에는 락 안에서 기다려서, 텔레그램이 느리면 같은 채널의 다른 후원·명령이 최대 20초 넘게 줄을 섰다)
//
// 적립 실패 후원의 "적립" 버튼 (Ver. 0.3.2)
//   적립이 중간에 실패하면 pending 에 원래 적립할 몫(plan)과 실패 전까지 실제로 반영된 변동(changes)을 남긴다.
//   남은 몫 = plan - changes. 텔레그램 [적립] 버튼(creditHeldDonation)이 남은 몫만 적립하고 확인 완료로 표시한다.
//   반영 여부를 확실히 모르면(uncertain · 오류 기록 없이 멈춘 후원) 적립 버튼을 달지 않는다. (두 번 적립 방지)
//
// 룰렛 후원 (1.4.0, 1.4.1 대상 룰렛만, 1.4.2 짠 룰렛 2개, 1.4.3 룰렛은 룰렛 결과로만)
//   중계기가 body.roulette 로 [룰렛 이름, 당첨 항목] 을 보낸다. (중계기 1.5.0 부터 당첨 항목 하나만)
//   중계기가 대상 룰렛(짠풍 · 존나게큰짠풍)만 보내고, 다른 룰렛은 아예 보내지 않는다.
//   ROULETTE_LIVE=on  : 룰렛 후원은 금액 규칙을 건너뛰고 룰렛 결과로만 적립한다. (1.4.3)
//                       ROULETTE_RESULTS 에 없는 결과(꽝·나가리 등)는 적립하지 않는다.
//                       (1.4.2 까지는 등록된 결과가 없으면 금액 규칙으로 넘어갔다)
//   ROULETTE_LIVE 없음 : 모든 룰렛을 예전처럼 금액 규칙으로 처리한다.
//   룰렛을 연속으로 돌리면 같은 결과가 몇 초 간격으로 와서, 룰렛은 "중복 의심" 알림을 보내지 않는다. (1.4.3)
//   룰렛 결과 텔레그램 알림은 ROULETTE_NOTIFY=on 일 때만 보낸다. (1.4.3, 기본 끔 · 적립 실패 알림은 그대로)
//
// 후원 채팅 답장 (1.4.4)
//   "💸 홍길동님 후원 / 🚭 금연 +1 / 🚭 금연 2(누적)" 처럼 이번에 쌓인 수와 누적을 함께 보여 준다.
//   룰렛은 "🎰 … 룰렛", 상쇄는 "🚬 흡연 -1(상쇄) / 🚬 흡연 0(누적)". 채팅 !스택 추가 응답은 그대로.
import { label, toNfc } from "./shared.ts";
import {
  type BlobStore,
  broadcastDay,
  checkDonationApiKey,
  forbiddenResponse,
  getJSONOr,
  getValidatedChannel,
  hasSecret,
  jsonResponse,
  listBlobKeys,
  LockBusyError,
  readJsonBody,
  sha256Hex,
  sleep,
  usedQueryKey,
  withBlobMark,
  withChannelLock,
  withLedgerGuard,
} from "./core.ts";
import {
  appendHistory,
  applyStackAction,
  getMaintenanceMode,
  type HistoryEntry,
  NIGHTBOT_MESSAGE_MAX,
  readStack,
  roundAmount,
  sendNightbotChat,
  withStackGuard,
} from "./stack.ts";
import {
  channelTag,
  choiceKeyboard,
  heldKeyboard,
  notifyTelegram,
  reportProblem,
  reportResolved,
  resolveNotice,
  sendAlert,
  won,
} from "./notify.ts";

// 후원 단가. primary(흡연·금연)는 기존 단가라 금액이 겹치면 먼저 쓴다.
const DONATION_UNITS: readonly {
  unit: number;
  item: string;
  primary?: true;
}[] = [
  { unit: 11900, item: "흡연", primary: true },
  { unit: 12000, item: "금연", primary: true },
  { unit: 14000, item: "먹어" },
  { unit: 15000, item: "먹지마" },
];
const PRIMARY_ITEMS = new Set(
  DONATION_UNITS.filter((u) => u.primary).map((u) => u.item),
);
// "11,900원(흡연)·12,000원(금연)·14,000원(먹어)·15,000원(먹지마)"
const DONATION_UNITS_TEXT = DONATION_UNITS
  .map((u) => `${u.unit.toLocaleString("ko-KR")}원(${u.item})`)
  .join("·");

// 단가의 배수여도 적립하지 않는 금액. 여기서 빼면 원래대로 적립한다.
//   30,000원 : 15,000원(먹지마) × 2 → 당분간 적립하지 않는다.
//   150,000원 : 15,000원(먹지마) × 10 → 당분간 적립하지 않는다.
//   300,000원 : 12,000원(금연) × 25 / 15,000원(먹지마) × 20 → 당분간 적립하지 않는다.
// 받은 후원 집계(/today)에는 "적립 안 함"으로 센다.
const DONATION_EXCLUDED_AMOUNTS: ReadonlySet<number> = new Set([
  30_000,
  150_000,
  300_000,
]);

// 서로 상쇄되는 짝. 한쪽이 남아 있으면 다른 쪽을 추가할 때 먼저 깎고, 남는 만큼만 더한다.
// 후원(흡연·금연·먹어·먹지마)과 채팅 "!스택 추가" 에 적용된다. (관리 화면의 + 버튼은 상쇄 없이 그대로 더함)
const DONATION_OPPOSITE: Record<string, string> = {
  "흡연": "금연",
  "금연": "흡연",
  "먹어": "먹지마",
  "먹지마": "먹어",
};

// ── 룰렛 (1.4.2) ──
// 대상 룰렛 결과 → 적립. 키는 투네이션 룰렛 항목 이름 그대로 (공백은 하나로 줄여서 비교).
// 대상: 10,000원 룰렛(존나게큰짠풍) · 2,000원 룰렛(짠풍). 결과는 모두 "짠" 스택으로 간다.
// 같은 이름(3잔·짠)은 두 룰렛에서 수량이 같아서 한 줄로 충분하다.
// 여기 없는 결과(꽝·나가리 등)는 적립하지 않는다. (1.4.3 부터 금액 규칙으로 넘어가지 않음)
const ROULETTE_RESULTS: Record<string, { item: string; count: number }> = {
  // 10,000원 룰렛
  "10잔": { item: "짠", count: 10 },
  "5잔": { item: "짠", count: 5 },
  "20잔": { item: "짠", count: 20 },
  "술100짠": { item: "짠", count: 100 },
  // 10,000원 · 2,000원 룰렛 공통
  "3잔": { item: "짠", count: 3 },
  "짠": { item: "짠", count: 1 },
  // 2,000원 룰렛
  "2잔": { item: "짠", count: 2 },
};
// 룰렛으로 쌓이는 항목 (적립 실패 때 [적립] 버튼의 남은 몫 계산에 쓴다)
const ROULETTE_ITEMS = new Set(
  Object.values(ROULETTE_RESULTS).map((r) => r.item).filter(Boolean),
);

// ROULETTE_LIVE=on 일 때만 룰렛 결과로 적립한다. 꺼져 있으면 예전처럼 금액 규칙.
const rouletteLive = () =>
  (Deno.env.get("ROULETTE_LIVE") || "").trim().toLowerCase() === "on";

// 룰렛 후원 결과 알림. ROULETTE_NOTIFY=on 일 때만 보낸다. (1.4.3, 기본 끔 · 적립 실패는 따로 알림)
const rouletteNotifyOn = () =>
  (Deno.env.get("ROULETTE_NOTIFY") || "").trim().toLowerCase() === "on";

const normRoulette = (r: string) => toNfc(r).replace(/\s+/g, " ").trim();

// 등록된 결과가 하나라도 있으면 대상 룰렛.
export function isTargetRoulette(results: string[]): boolean {
  return results.some((r) => Object.hasOwn(ROULETTE_RESULTS, normRoulette(r)));
}

// 룰렛 결과 여러 개(연속 룰렛)는 항목별로 합친다. 적립할 게 없으면 후보 없음.
export function rouletteCandidates(results: string[]): DonationSplit[] {
  const sum = new Map<string, number>();
  for (const r of results) {
    const key = normRoulette(r);
    if (!Object.hasOwn(ROULETTE_RESULTS, key)) continue;
    const { item, count } = ROULETTE_RESULTS[key];
    if (!item || !(count > 0)) continue;
    sum.set(item, roundAmount((sum.get(item) ?? 0) + count));
  }
  const split = [...sum].map(([item, count]) => ({ item, count }));
  return split.length ? [split] : [];
}

const MAX_DONATION_IDS = 300;

type DonationSplit = { item: string; count: number }[];

// 한 종류 단가의 배수일 때만 적립한다. (여러 단가를 섞은 조합은 인정하지 않음)
//  - 11,900원의 배수 → 흡연      - 14,000원의 배수 → 먹어
//  - 12,000원의 배수 → 금연      - 15,000원의 배수 → 먹지마
// 여러 단가의 배수(공배수)면 후보가 여러 개다. 고르는 규칙은 donationCandidates() 참고.
function solveDonation(amount: number): DonationSplit[] {
  const out: DonationSplit[] = [];
  for (const { unit, item } of DONATION_UNITS) {
    if (amount >= unit && amount % unit === 0) {
      out.push([{ item, count: amount / unit }]);
    }
  }
  return out;
}

// 후원 금액 → 적립 후보. 후보가 하나면 자동 적립, 여러 개면 선택 대기, 없으면 무시.
//  0) 적립 제외 금액(DONATION_EXCLUDED_AMOUNTS)이면 후보 없음 → 적립하지 않는다.
//  1) 기존 단가(흡연·금연)가 후보에 있으면 그것만 남긴다.
//     먹어·먹지마를 넣기 전에 자동 적립되던 금액(60,000원 = 금연 5 등)이 그대로 자동으로 남게 하려는 것.
//     그래서 공배수 금액에서는 메시지에 "먹지마"가 있어도 금연으로 적립된다.
//  2) 그래도 여러 개면 후원 메시지에 항목 이름이 하나만 있을 때 그걸로 고른다.
//     (흡연·금연 공배수 1,428,000원, 먹어·먹지마 공배수 210,000원 등)
export function donationCandidates(
  amount: number,
  message = "",
): DonationSplit[] {
  if (DONATION_EXCLUDED_AMOUNTS.has(amount)) return [];
  let candidates = solveDonation(amount);
  if (candidates.length > 1) {
    const primary = candidates.filter((c) =>
      c.every((piece) => PRIMARY_ITEMS.has(piece.item))
    );
    if (primary.length) candidates = primary;
  }
  if (candidates.length > 1) {
    const picked = pickCandidateByMessage(candidates, message);
    if (picked) candidates = [picked];
  }
  return candidates;
}

async function readDonationIds(
  blob: Pick<BlobStore, "getJSON">,
  channel: string,
): Promise<string[]> {
  const raw = await getJSONOr<unknown>(blob, `donation_ids_${channel}`, null);
  return Array.isArray(raw) ? raw.filter((v) => typeof v === "string") : [];
}

// ── 투네이션 중복 방지 / 닉네임 정리 / 채팅 응답 ──────────────────

// 같은 (후원자, 금액, 메시지) 후원이 "방금" 들어왔다고 보는 시간.
// 아래 셋 중 하나라도 해당하면 방금 들어온 것으로 본다.
//  - 첫 요청이 들어온 뒤 5초 이내
//  - 첫 요청의 처리가 끝난 뒤 3초 이내 (처리가 느린 날에도 구멍이 생기지 않게)
//  - 첫 요청이 아직 처리 중 (단, 멈춘 요청에 막히지 않도록 최대 30초까지만)
// UID 가 없으면: 다시 보낸 것과 새 후원을 가를 방법이 없어서 중복으로 막는다.
// UID 가 다르면: 새 후원일 수 있으므로 적립하고, 사람이 확인하도록 텔레그램으로 알린다.
//   (예전에는 UID 가 달라도 막았는데, 같은 사람이 같은 금액을 연달아 후원하면 한 건이 사라졌다)
//   룰렛은 연속으로 돌리면 같은 결과가 몇 초 간격으로 오는 게 정상이라 알리지 않는다. (1.4.3)
const DONATION_DEDUPE_WINDOW_MS = 5 * 1000;
const DONATION_DEDUPE_AFTER_DONE_MS = 3 * 1000;
const DONATION_INFLIGHT_MAX_MS = 30 * 1000;
// Val Town 은 요청마다 다른 프로세스에서 돌 수 있어 withChannelLock(메모리 락)이
// 요청 사이에 공유되지 않는다. 그래서 "선점 기록 → 잠깐 대기 → 다시 읽어 내 것인지 확인"
// 방식으로 동시에 들어온 중복 요청 중 하나만 통과시킨다.
const DONATION_CLAIM_SETTLE_MS = 800;
const DONATION_FP_TTL_MS = 60 * 60 * 1000;
const DONATION_DONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DONATION_CLEANUP_MAX_DELETE = 30;
// 같은 UID 의 pending 표시가 이보다 새것이고 오류가 없으면 "아직 처리 중"으로 본다.
// 이보다 오래됐거나 오류가 있으면 처리가 멈춘 것이라 관리 화면에 보여 준다.
const DONATION_INFLIGHT_GRACE_MS = 60 * 1000;

// 후원 적립 후 Nightbot 으로 채팅 응답을 보낸다. DONATION_CHAT_REPLY=off 로 끌 수 있다.
const donationChatReplyOn = () =>
  (Deno.env.get("DONATION_CHAT_REPLY") || "on").trim().toLowerCase() !== "off";
// 채팅 응답에 후원자 닉네임을 넣을지 여부. DONATION_REPLY_SHOW_DONOR=off 면 넣지 않는다. (1.3.0)
const showDonorInChat = () =>
  (Deno.env.get("DONATION_REPLY_SHOW_DONOR") || "on").trim().toLowerCase() !==
    "off";

// 후원자 이름은 후원한 사람이 마음대로 적는 글자다. Nightbot(보통 모더레이터라 링크 필터를 받지 않음)이
// 채팅에 그대로 옮기면 주소·명령처럼 보이는 글이 봇 이름으로 퍼질 수 있어서, 채팅에 넣기 전에 걸러 낸다. (1.3.0)
//   - 주소처럼 보이는 부분(http·www·도메인 모양)은 지운다
//   - 앞의 ! / . 은 지운다 (명령처럼 보이지 않게)
//   - 20자까지만
const URL_LIKE_RE =
  /(?:[a-z][a-z0-9+.-]*:\/\/\S*|www\.\S*|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|kr|co|io|gg|tv|me|ly|xyz|link|site|shop|live|app)\b(?:\/\S*)?)/gi;

export function chatDonorName(donor: string): string {
  if (!showDonorInChat()) return "";
  const cleaned = String(donor ?? "")
    .replace(URL_LIKE_RE, "")
    .replace(/[\s.]+$/g, "")
    .replace(/^[\s!/.]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return [...cleaned].slice(0, 20).join("");
}

// "독허니)" → "독허니", "독허니(dokhoney)" → "독허니"
export function cleanDonorName(raw: unknown): string {
  let s = toNfc(String(raw ?? ""))
    // deno-lint-ignore no-control-regex
    .replace(/[\x00-\x1F\x7F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // 끝에 붙은 "(아이디)" 같은 괄호 묶음은 떼어 낸다. (앞에 닉네임이 남을 때만)
  const m = s.match(/^(.+?)\s*[(\[（【][^)\]）】]*[)\]）】]$/);
  if (m) s = m[1];
  // 짝이 안 맞게 남은 괄호 기호는 모두 지운다.
  s = s.replace(/[()[\]{}<>（）【】「」]/g, "");
  return s.replace(/\s+/g, " ").trim().slice(0, 50);
}

// 예전 기록("투네이션 독허니)")까지 닉네임만 보이도록 변환한다.
export function displayToonationActor(actor: unknown): string | undefined {
  if (typeof actor !== "string") return undefined;
  const cleaned = cleanDonorName(actor.replace(/^투네이션(?:\s+|$)/, ""));
  return cleaned || undefined;
}

async function shortHash(value: string): Promise<string> {
  return (await sha256Hex(value)).slice(0, 32);
}

type DonationPending = {
  uid: string;
  channel?: string;
  amount: number;
  donor: string;
  startedAt: string;
  token?: string;
  changes?: DonationChange[];
  error?: string;
  plan?: DonationSplit; // 원래 적립할 몫 (적립 실패 때만)
  uncertain?: true; // 마지막 변동이 반영됐는지 확인하지 못함 → 적립 버튼 없음
};

type DonationClaim = {
  token: string;
  at: string; // 요청 도착(선점) 시각
  doneAt?: string; // 처리 완료 시각
  uid?: string;
};

async function donationPendingKey(
  channel: string,
  uid: string,
): Promise<string> {
  // uid 원문을 Blob key 에 직접 넣지 않고 해시해 특수문자/길이 문제를 피한다.
  return `donation_pending_${channel}_${await shortHash(uid)}`;
}

async function donationDoneKey(channel: string, uid: string): Promise<string> {
  return `donation_done_${channel}_${await shortHash(uid)}`;
}

async function donationFingerprintKey(
  channel: string,
  amount: number,
  donor: string,
  message: string,
): Promise<string> {
  const fp = await shortHash(JSON.stringify([amount, donor, message]));
  return `donation_fp_${channel}_${fp}`;
}

function isFreshClaim(claim: DonationClaim | null, now = Date.now()): boolean {
  if (!claim || typeof claim !== "object") return false;
  const at = Date.parse(String(claim.at ?? ""));
  if (!Number.isFinite(at)) return false;
  if (now - at < DONATION_DEDUPE_WINDOW_MS) return true;
  const doneAt = Date.parse(String(claim.doneAt ?? ""));
  if (Number.isFinite(doneAt)) {
    return now - doneAt < DONATION_DEDUPE_AFTER_DONE_MS;
  }
  // 아직 처리 중인 요청
  return now - at < DONATION_INFLIGHT_MAX_MS;
}

type DonationChange = {
  action: "추가" | "차감";
  item: string;
  amount: number;
  total: number;
};

function applyDonationPiece(
  blob: BlobStore,
  channel: string,
  item: string,
  count: number,
  historyMeta: Pick<HistoryEntry, "source" | "actor">,
): Promise<DonationChange[]> {
  // 상쇄할 양을 정하는 읽기부터 차감·추가까지 한 덩어리로 처리한다.
  return withStackGuard(
    blob,
    channel,
    async () => {
      const changes = await applyDonationPieceInner(
        blob,
        channel,
        item,
        count,
        historyMeta,
      );
      // 후원으로 적립한 몫만 오늘 집계에 넣는다. (채팅 !스택 추가 도 이 함수를 쓰지만 source 가 다르다)
      if (historyMeta.source === "toonation") {
        await tallyToday(blob, channel, (t) => {
          t.items[item] = roundAmount((t.items[item] || 0) + count);
        });
      }
      return changes;
    },
  );
}

// ── 오늘 받은 후원 집계 (텔레그램 /today, 2026.09.30) ──
// donation_today_<채널> = { day, count, won, matched, pending, ignored, items: { 항목: 적립한 수 } }
//   count·won : 받은 후원 (중복 제외). 단가에 안 맞아 적립하지 않은 금액도 센다.
//   matched · pending · ignored : 바로 적립 · 선택 대기 · 적립 안 함(단가 아님) 건수
//   items     : 실제로 적립한 몫. 선택 대기·멈춘 후원을 나중에 적립한 것도 들어간다.
// 방송일(06시)이 바뀌면 새로 센다. 스택 잠금 안에서 바꾼다. 실패해도 적립에는 영향이 없다. 백업하지 않는다.
export type DonationToday = {
  day: string;
  count: number;
  won: number;
  matched: number;
  pending: number;
  ignored: number;
  items: Record<string, number>;
};
const donationTodayKey = (channel: string) => `donation_today_${channel}`;

export async function readDonationToday(
  blob: Pick<BlobStore, "getJSON">,
  channel: string,
  day = broadcastDay(),
): Promise<DonationToday> {
  const raw = await getJSONOr<Partial<DonationToday> | null>(
    blob,
    donationTodayKey(channel),
    null,
  );
  const empty: DonationToday = {
    day,
    count: 0,
    won: 0,
    matched: 0,
    pending: 0,
    ignored: 0,
    items: {},
  };
  if (!raw || raw.day !== day) return empty;
  return { ...empty, ...raw, items: { ...(raw.items ?? {}) } };
}

async function tallyToday(
  blob: BlobStore,
  channel: string,
  patch: (t: DonationToday) => void,
): Promise<void> {
  try {
    const t = await readDonationToday(blob, channel);
    patch(t);
    await blob.setJSON(donationTodayKey(channel), t);
  } catch (err) {
    console.error("오늘 후원 집계 실패:", String(err));
  }
}

// 적립 도중 실패. changes 는 실패 전까지 실제로 스택에 반영된 변동.
// uncertain 이면 마지막 변동이 반영됐는지 확인하지 못했다.
class DonationPieceError extends Error {
  constructor(
    message: string,
    readonly changes: DonationChange[],
    readonly uncertain: boolean,
  ) {
    super(message);
  }
}

// 예전에는 차감(상쇄)이 끝나고 추가에서 실패하면 차감한 것이 changes 에서 빠졌다.
// (함수가 던지면서 안쪽 changes 를 버렸다) 그래서 "반영된 것 없음"으로 알렸지만 실제로는 상쇄가 반영돼 있었다.
// 이제 실패하면 스택을 다시 읽어, 스택은 바뀌고 기록(History)만 실패한 경우까지 반영된 것으로 센다.
async function applyDonationPieceInner(
  blob: BlobStore,
  channel: string,
  item: string,
  count: number,
  historyMeta: Pick<HistoryEntry, "source" | "actor">,
): Promise<DonationChange[]> {
  const changes: DonationChange[] = [];
  // 지금 하는 변동: 성공하면 스택의 그 항목이 expect 가 된다.
  let step: { change: DonationChange; expect: number } | null = null;
  try {
    return await applyDonationSteps(
      blob,
      channel,
      item,
      count,
      historyMeta,
      changes,
      (s) => {
        step = s;
      },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    let uncertain = false;
    const s = step as { change: DonationChange; expect: number } | null;
    if (s) {
      const now = await readStack(blob, channel).catch(() => null);
      if (!now) uncertain = true;
      else if (roundAmount(now[s.change.item] || 0) === s.expect) {
        changes.push(s.change);
      }
    }
    throw new DonationPieceError(message, changes, uncertain);
  }
}

async function applyDonationSteps(
  blob: BlobStore,
  channel: string,
  item: string,
  count: number,
  historyMeta: Pick<HistoryEntry, "source" | "actor">,
  changes: DonationChange[],
  begin: (s: { change: DonationChange; expect: number } | null) => void,
): Promise<DonationChange[]> {
  let rest = count;
  const stack = await readStack(blob, channel);

  const opposite = DONATION_OPPOSITE[item];
  if (opposite) {
    const offset = roundAmount(Math.min(stack[opposite] || 0, rest));
    if (offset > 0) {
      const after = roundAmount((stack[opposite] || 0) - offset);
      begin({
        change: {
          action: "차감",
          item: opposite,
          amount: offset,
          total: after,
        },
        expect: after,
      });
      const r = await applyStackAction(
        blob,
        channel,
        "차감",
        opposite,
        offset,
        historyMeta,
      );
      if (!r.ok) throw new Error(r.message);
      begin(null);
      changes.push({
        action: "차감",
        item: opposite,
        amount: offset,
        total: r.count ?? 0,
      });
      rest = roundAmount(rest - offset);
    }
  }

  if (rest > 0) {
    const after = roundAmount((stack[item] || 0) + rest);
    begin({
      change: { action: "추가", item, amount: rest, total: after },
      expect: after,
    });
    const r = await applyStackAction(
      blob,
      channel,
      "추가",
      item,
      rest,
      historyMeta,
    );
    if (!r.ok) throw new Error(r.message);
    begin(null);
    changes.push({ action: "추가", item, amount: rest, total: r.count ?? 0 });
  }

  return changes;
}

// 남은 몫 = 원래 적립할 몫 - 실제로 반영된 것. 확실히 알 수 있을 때만 돌려준다.
// (한 단가의 배수만 적립하므로 plan 은 항목 하나. 상쇄로 깎은 반대 항목도 이 후원의 몫으로 센다)
// 룰렛 항목(짠 등)도 남은 몫을 계산한다. (1.4.2)
function heldRemainder(
  p: DonationPending,
): { item: string; count: number } | null {
  if (
    !p.error || p.uncertain || !Array.isArray(p.plan) || p.plan.length !== 1
  ) return null;
  const { item, count } = p.plan[0] ?? {};
  if (
    !(DONATION_UNITS.some((u) => u.item === item) ||
      ROULETTE_ITEMS.has(item)) ||
    !(Number(count) > 0)
  ) {
    return null;
  }
  const opposite = DONATION_OPPOSITE[item];
  const applied = (Array.isArray(p.changes) ? p.changes : []).reduce(
    (sum, c) =>
      (c.action === "추가" && c.item === item) ||
        (c.action === "차감" && c.item === opposite)
        ? sum + (Number(c.amount) || 0)
        : sum,
    0,
  );
  const rest = roundAmount(Number(count) - applied);
  return rest > 0 ? { item, count: rest } : null;
}

function formatDonationChanges(changes: DonationChange[]): string {
  return changes
    .map((c) =>
      c.action === "추가"
        ? `${label(c.item)} +${c.amount}`
        : `${label(c.item)} -${c.amount}${c.total === 0 ? " (삭제)" : ""}`
    )
    .join(", ") || "변동 없음";
}

// Nightbot "!스택 추가 흡연" 응답("🚬 흡연 2")과 같은 모양으로 만든다.
// (채팅 !스택 추가 응답용. 후원 채팅 답장은 formatDonationReply 가 따로 만든다)
function formatChangeParts(changes: DonationChange[]): string[] {
  return changes.map((c) =>
    c.action === "추가"
      ? `${label(c.item)} ${c.total}`
      : c.total === 0
      ? `${label(c.item)} 0`
      : `${label(c.item)} ${c.total} (상쇄 -${c.amount})`
  );
}

// 후원 채팅 답장 (1.4.4): "💸 홍길동님 후원 / 🚭 금연 +1 / 🚭 금연 2(누적)"
// roulette 이면 "🎰 홍길동님 룰렛 / 🍻 짠 +2 / 🍻 짠 15(누적)"
// 상쇄(반대 항목 차감)는 "🚬 흡연 -1(상쇄) / 🚬 흡연 0(누적)" 으로, 여러 변동은 ", " 로 잇는다.
function formatDonationReply(
  donor: string,
  changes: DonationChange[],
  roulette = false,
): string {
  const parts = changes.map((c) => {
    const name = label(c.item);
    const delta = c.action === "추가" ? `+${c.amount}` : `-${c.amount}(상쇄)`;
    return `${name} ${delta} / ${name} ${c.total}(누적)`;
  });
  if (!parts.length) return "";
  const who = chatDonorName(donor);
  const icon = roulette ? "🎰" : "💸";
  const what = roulette ? "룰렛" : "후원";
  const head = who ? `${icon} ${who}님 ${what}` : `${icon} ${what}`;
  return `${head} / ${parts.join(", ")}`.slice(0, NIGHTBOT_MESSAGE_MAX);
}

// 공배수 금액(예: 1,428,000원)
// → "💸 홍길동님 후원 · 🚬 흡연(120) or 🚭 금연(119) 중에 골라주세요. (!스택 선택 흡연/금연)"
// 명령 안내에는 이 후원의 후보 항목만 보여 준다.
function formatDonationChoiceReply(
  donor: string,
  candidates: DonationSplit[],
): string {
  const options = candidates
    .map((split) =>
      split.map((s) => `${label(s.item)}(${s.count})`).join(" + ")
    )
    .join(" or ");
  const name = chatDonorName(donor);
  const head = name ? `💸 ${name}님 후원` : "💸 후원";
  const how = `(!스택 선택 ${candidateItems(candidates).join("/")})`;
  return `${head} · ${options} 중에 골라주세요. ${how}`.slice(
    0,
    NIGHTBOT_MESSAGE_MAX,
  );
}

// Nightbot "!스택 추가 흡연 2" 처럼 채팅으로 넣을 때도 후원과 같은 상쇄 규칙을 쓴다.
// 상쇄 대상(흡연/금연, 먹어/먹지마)이 아니면 null 을 돌려주고, main.ts 가 일반 추가로 처리한다.
// main.ts 가 채널 락 안에서 호출한다.
export async function addWithOffset(
  blob: BlobStore,
  channel: string,
  item: string,
  amount: number,
  historyMeta: Pick<HistoryEntry, "source" | "actor">,
): Promise<string | null> {
  if (!DONATION_OPPOSITE[item]) return null;
  const changes = await applyDonationPiece(
    blob,
    channel,
    item,
    amount,
    historyMeta,
  );
  return formatChangeParts(changes).join(", ") || `${label(item)} 0`;
}

// 후보 목록의 항목 이름 (중복 없이, 후보 순서대로)
function candidateItems(candidates: DonationSplit[]): string[] {
  return [...new Set(candidates.flatMap((split) => split.map((s) => s.item)))];
}

// ── 공배수 금액 선택 (1순위: 후원 메시지, 2순위: 채팅 "!스택 선택 금연" 등) ──

const DONATION_CHOICE_TTL_MS = 10 * 60 * 1000; // 채팅 선택 대기 시간: 10분
// 시간이 지난 선택 대기도 관리자가 처리할 수 있게 7일 동안 남겨둔다.
const DONATION_CHOICE_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const DONATION_CHOICE_MAX = 20;

type DonationChoice = {
  id: string;
  donor: string;
  amount: number;
  candidates: DonationSplit;
  at: string;
};

function donationChoiceKey(channel: string): string {
  return `donation_choice_${channel}`;
}

// 후원 메시지에 항목 이름(흡연·금연·먹어·먹지마)이 하나만 들어 있으면 그 후보를 고른다.
// 둘 이상 있거나, 없거나, 이 후원의 후보가 아니면 null.
function pickCandidateByMessage(
  candidates: DonationSplit[],
  message: string,
): DonationSplit | null {
  const text = toNfc(message || "");
  const mentioned = DONATION_UNITS.map((u) => u.item).filter((item) =>
    text.includes(item)
  );
  if (mentioned.length !== 1) return null;
  return candidates.find((c) => c.length === 1 && c[0].item === mentioned[0]) ??
    null;
}

// 투네이션 닉네임과 채팅 닉네임 비교용: 괄호·공백·@ 제거, 소문자.
function donorMatchKey(name: unknown): string {
  return cleanDonorName(String(name ?? "").replace(/^@+/, ""))
    .replace(/\s+/g, "")
    .toLowerCase();
}

function isChoiceActive(c: DonationChoice, now = Date.now()): boolean {
  return now - Date.parse(String(c.at)) < DONATION_CHOICE_TTL_MS;
}

// 7일 안의 선택 대기 전부 (채팅 선택 시간이 지난 것 포함)
async function readDonationChoices(
  blob: Pick<BlobStore, "getJSON">,
  channel: string,
): Promise<DonationChoice[]> {
  const raw = await getJSONOr<unknown>(blob, donationChoiceKey(channel), null);
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  return raw.filter((c): c is DonationChoice =>
    !!c && typeof c === "object" &&
    Array.isArray((c as DonationChoice).candidates) &&
    now - Date.parse(String((c as DonationChoice).at)) < DONATION_CHOICE_KEEP_MS
  );
}

// 선택 대기에 넣고 그 id 를 돌려준다. (텔레그램 버튼이 이 id 로 처리한다)
async function saveDonationChoice(
  blob: BlobStore,
  channel: string,
  donor: string,
  amount: number,
  candidates: DonationSplit[],
): Promise<string> {
  const id = crypto.randomUUID();
  await withStackGuard(blob, channel, async () => {
    const list = await readDonationChoices(blob, channel);
    list.push({
      id,
      donor,
      amount,
      candidates: candidates.map((c) => c[0]).filter(Boolean),
      at: new Date().toISOString(),
    });
    await blob.setJSON(
      donationChoiceKey(channel),
      list.slice(-DONATION_CHOICE_MAX),
    );
  });
  return id;
}

// Nightbot "!스택 선택 흡연" 처리. 스스로 스택 잠금을 잡는다.
// 반환값은 채팅에 그대로 보낼 문구.
// 고르면 텔레그램 "선택 대기" 알림의 버튼을 지우고 답장으로 알린다. (채팅 답장이 늦지 않게 최대 1.5초만 기다린다)
export async function chooseDonation(
  blob: BlobStore,
  channel: string,
  rawUser: unknown,
  rawItem: unknown,
): Promise<string> {
  const item = toNfc(String(rawItem ?? "").trim());
  const items = DONATION_UNITS.map((u) => u.item);
  if (!items.includes(item)) {
    return `사용법 : !스택 선택 [${items.join(" / ")}]`;
  }
  const user = donorMatchKey(rawUser);
  if (!user) {
    return "선택한 사람을 확인할 수 없습니다. 채팅의 !스택 선택 명령으로 골라 주세요.";
  }

  // 채팅 선택과 관리자 처리가 동시에 와도 한 번만 적립되도록 목록 확인부터 적립까지 잠근다.
  let picked: { id: string; text: string } | undefined;
  const reply = await withStackGuard(blob, channel, async () => {
    const list = await readDonationChoices(blob, channel);
    if (!list.some((c) => isChoiceActive(c))) {
      return "선택을 기다리는 후원이 없습니다.";
    }

    // 채팅 선택은 10분 안의 대기만 받는다. (지난 것은 관리자 화면에서 처리)
    const idx = list.findIndex((c) =>
      isChoiceActive(c) && donorMatchKey(c.donor) === user
    );
    if (idx < 0) return "후원자 본인만 선택할 수 있습니다.";

    const choice = list[idx];
    const piece = choice.candidates.find((c) => c.item === item);
    if (!piece) {
      const allowed = [...new Set(choice.candidates.map((c) => c.item))];
      return `이 후원은 ${allowed.join(" / ")} 중에서 고를 수 있습니다.`;
    }

    // 적립 전에 대기 목록에서 먼저 빼서 두 번 적립되지 않게 한다.
    list.splice(idx, 1);
    await blob.setJSON(donationChoiceKey(channel), list);

    const changes = await applyDonationPiece(
      blob,
      channel,
      piece.item,
      piece.count,
      {
        source: "toonation",
        ...(choice.donor ? { actor: choice.donor } : {}),
      },
    );
    picked = { id: choice.id, text: `${label(piece.item)} +${piece.count}` };
    return formatDonationReply(choice.donor, changes) || "변동 없음";
  });
  const done = picked as { id: string; text: string } | undefined; // 잠금 안에서 정해진다
  if (done) {
    await Promise.race([
      resolveNotice(
        blob,
        { kind: "choice", channel, id: done.id },
        "후원자가 선택",
        [done.text],
      ),
      sleep(1500),
    ]);
  }
  return reply;
}

// ── 관리자 화면: 선택 대기 후원 목록 / 처리 ──

export type PendingDonation = {
  id: string;
  donor: string;
  amount: number;
  at: string;
  active: boolean; // 아직 채팅으로 고를 수 있는지 (10분 이내)
  remainingSec: number;
  options: { item: string; label: string; count: number }[];
};

export async function listPendingDonations(
  blob: Pick<BlobStore, "getJSON">,
  channel: string,
): Promise<PendingDonation[]> {
  const now = Date.now();
  return (await readDonationChoices(blob, channel)).map((c) => ({
    id: c.id,
    donor: c.donor,
    amount: c.amount,
    at: c.at,
    active: isChoiceActive(c, now),
    remainingSec: Math.max(
      0,
      Math.round((Date.parse(c.at) + DONATION_CHOICE_TTL_MS - now) / 1000),
    ),
    options: c.candidates.map((p) => ({
      item: p.item,
      label: label(p.item),
      count: p.count,
    })),
  })).reverse();
}

// item 을 주면 그 항목으로 적립하고, null 이면 적립 없이 목록에서만 지운다.
// 스스로 스택 잠금을 잡는다. piece 는 실제로 적립한 항목·수량 (적립 안 함이면 없음)
export async function resolvePendingDonation(
  blob: BlobStore,
  channel: string,
  id: string,
  item: string | null,
): Promise<
  { ok: boolean; message: string; piece?: { item: string; count: number } }
> {
  return await withStackGuard(blob, channel, async () => {
    const list = await readDonationChoices(blob, channel);
    const idx = list.findIndex((c) => c.id === id);
    if (idx < 0) {
      return { ok: false, message: "이미 처리됐거나 찾을 수 없는 후원입니다." };
    }
    const choice = list[idx];
    const piece = item ? choice.candidates.find((c) => c.item === item) : null;
    if (item && !piece) {
      return { ok: false, message: "선택할 수 없는 항목입니다." };
    }

    list.splice(idx, 1);
    await blob.setJSON(donationChoiceKey(channel), list);
    if (!piece) {
      return {
        ok: true,
        message: `${
          choice.donor || "후원자"
        }님 후원을 적립 없이 목록에서 지웠습니다.`,
      };
    }

    const changes = await applyDonationPiece(
      blob,
      channel,
      piece.item,
      piece.count,
      {
        source: "toonation",
        ...(choice.donor ? { actor: choice.donor } : {}),
      },
    );
    return {
      ok: true,
      message: formatDonationReply(choice.donor, changes) || "변동 없음",
      piece: { item: piece.item, count: piece.count },
    };
  });
}

// ── 관리자 화면: 처리가 중간에 멈춘 후원 (pending 표시가 남은 것) ──
// 적립 중 오류가 났거나 처리 도중 프로세스가 멈추면 같은 UID 가 다시 와도 적립하지 않고 보류한다.
// 사람이 확인한 뒤 "확인 완료"를 누르면 처리됨으로 표시하고 목록에서 뺀다. (스택은 바꾸지 않는다)

export type HeldDonation = {
  id: string; // pending 키 끝의 해시 (UID 원문 대신)
  donor: string;
  amount: number;
  at: string;
  error: string;
  changesText: string; // 멈추기 전까지 이미 반영된 변동
  // 오류 기록 없이 멈춤 (처리 도중 서버가 내려간 경우). 오류가 있는 것은 적립 실패 때 이미 텔레그램으로 알렸다.
  stuck: boolean;
  // 남은 몫. 있으면 텔레그램 알림에 [적립] 버튼을 단다.
  credit?: { item: string; count: number };
};

const HELD_ID_RE = /^[0-9a-f]{32}$/;

export async function listHeldDonations(
  blob: BlobStore,
  channel: string,
): Promise<HeldDonation[]> {
  const prefix = `donation_pending_${channel}_`;
  const now = Date.now();
  const out: HeldDonation[] = [];
  for (const { key } of await listBlobKeys(blob, prefix)) {
    const id = key.slice(prefix.length);
    // 이름이 이 채널로 시작하는 다른 채널(예: "a" 와 "a_b")의 키는 모양이 달라서 여기서 빠진다.
    if (!HELD_ID_RE.test(id)) continue;
    const p = await getJSONOr<DonationPending | null>(blob, key, null);
    if (!p || typeof p !== "object") continue;
    const started = Date.parse(String(p.startedAt ?? ""));
    if (
      !p.error && Number.isFinite(started) &&
      now - started < DONATION_INFLIGHT_GRACE_MS
    ) {
      continue; // 아직 처리 중
    }
    out.push({
      id,
      donor: String(p.donor ?? ""),
      amount: Number(p.amount) || 0,
      at: String(p.startedAt ?? ""),
      error: String(p.error ?? "처리 도중 멈췄어요. (오류 기록 없음)").slice(
        0,
        300,
      ),
      changesText: Array.isArray(p.changes) && p.changes.length
        ? formatDonationChanges(p.changes)
        : "",
      stuck: !p.error,
      ...(heldRemainder(p) ? { credit: heldRemainder(p)! } : {}),
    });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export async function resolveHeldDonation(
  blob: BlobStore,
  channel: string,
  id: string,
  admin: string,
): Promise<{ ok: boolean; message: string }> {
  if (!HELD_ID_RE.test(id)) {
    return { ok: false, message: "처리할 후원을 찾을 수 없습니다." };
  }
  return await withStackGuard(blob, channel, async () => {
    const pendingKey = `donation_pending_${channel}_${id}`;
    const p = await getJSONOr<DonationPending | null>(blob, pendingKey, null);
    if (!p) {
      return { ok: false, message: "이미 처리됐거나 찾을 수 없는 후원입니다." };
    }
    await markHeldDone(blob, channel, id, p, admin);
    const who = `${p.donor || "후원자"}님 ${
      (Number(p.amount) || 0).toLocaleString("ko-KR")
    }원`;
    return {
      ok: true,
      message:
        `${who} 후원을 확인 완료로 표시했어요. 같은 후원이 다시 와도 적립하지 않아요.`,
    };
  });
}

// 확인 완료 표시. 스택 잠금 안에서 부른다.
async function markHeldDone(
  blob: BlobStore,
  channel: string,
  id: string,
  p: DonationPending,
  admin: string,
): Promise<void> {
  // done 키는 pending 키와 같은 해시를 쓴다. (donationDoneKey 참고)
  await blob.setJSON(`donation_done_${channel}_${id}`, {
    at: new Date().toISOString(),
    resolvedBy: admin.slice(0, 100),
  });
  if (typeof p.uid === "string" && p.uid) {
    try {
      const latest = await readDonationIds(blob, channel);
      await blob.setJSON(
        `donation_ids_${channel}`,
        [...latest.filter((v) => v !== p.uid), p.uid].slice(-MAX_DONATION_IDS),
      );
    } catch {
      // done 키가 남았으므로 목록 갱신 실패는 치명적이지 않다.
    }
  }
  await blob.delete(`donation_pending_${channel}_${id}`);
}

// 적립 실패 후원의 남은 몫을 적립하고 확인 완료로 표시한다. (텔레그램 [적립] 버튼)
// 남은 몫을 확실히 알 수 없으면 적립하지 않는다. 또 실패하면 반영된 만큼을 pending 에 더해 두고 보류를 유지한다.
export async function creditHeldDonation(
  blob: BlobStore,
  channel: string,
  id: string,
  admin: string,
): Promise<
  { ok: boolean; message: string; piece?: { item: string; count: number } }
> {
  if (!HELD_ID_RE.test(id)) {
    return { ok: false, message: "처리할 후원을 찾을 수 없습니다." };
  }
  return await withStackGuard(blob, channel, async () => {
    const pendingKey = `donation_pending_${channel}_${id}`;
    const p = await getJSONOr<DonationPending | null>(blob, pendingKey, null);
    if (!p) {
      return { ok: false, message: "이미 처리됐거나 찾을 수 없는 후원입니다." };
    }
    const rest = heldRemainder(p);
    if (!rest) {
      return {
        ok: false,
        message:
          "남은 몫을 확실히 알 수 없어 적립하지 않았어요. 기록 탭에서 확인해 주세요.",
      };
    }
    try {
      await applyDonationPiece(blob, channel, rest.item, rest.count, {
        source: "toonation",
        ...(p.donor ? { actor: p.donor } : {}),
      });
    } catch (err) {
      const e = err instanceof DonationPieceError ? err : null;
      await blob.setJSON(
        pendingKey,
        {
          ...p,
          changes: [...(p.changes ?? []), ...(e?.changes ?? [])],
          error: err instanceof Error ? err.message : String(err),
          ...(e?.uncertain ? { uncertain: true } : {}),
        } satisfies DonationPending,
      ).catch(() => {});
      return {
        ok: false,
        message: `적립하지 못했어요: ${
          err instanceof Error ? err.message : String(err)
        }`,
      };
    }
    await markHeldDone(blob, channel, id, p, admin);
    return {
      ok: true,
      message: `${
        label(rest.item)
      } +${rest.count} 적립하고 확인 완료로 표시했어요.`,
      piece: rest,
    };
  });
}

type DonationOutcome = {
  status: number;
  body: Record<string, unknown>;
  reply?: string;
  // 채널 락을 푼 뒤에 보낼 텔레그램 알림
  after?: () => Promise<void>;
};

async function processDonation(
  blob: BlobStore,
  channel: string,
  amount: number,
  donationId: string,
  donor: string,
  donorMessage: string,
  roulette: string[],
): Promise<DonationOutcome> {
  const duplicate = async (reason: string): Promise<DonationOutcome> => ({
    status: 200,
    body: {
      ok: true,
      duplicated: true,
      reason,
      channel,
      amount,
      stack: await readStack(blob, channel),
      message: "이미 처리한 후원입니다.",
    },
  });

  const seen = donationId ? await readDonationIds(blob, channel) : [];
  const pendingKey = donationId
    ? await donationPendingKey(channel, donationId)
    : "";
  const doneKey = donationId ? await donationDoneKey(channel, donationId) : "";
  const fpKey = await donationFingerprintKey(
    channel,
    amount,
    donor,
    donorMessage,
  );

  // 1) 같은 UID 로 이미 끝난 후원
  if (
    donationId &&
    (seen.includes(donationId) ||
      (await getJSONOr<unknown>(blob, doneKey, null)) !== null)
  ) {
    return await duplicate("uid");
  }

  // 2) 같은 후원자·금액·메시지가 방금 들어옴
  //    UID 가 없으면 중복으로 막고, UID 가 다르면 적립하되 확인 알림을 보낸다.
  let suspect = false;
  const recent = await getJSONOr<DonationClaim | null>(blob, fpKey, null);
  if (isFreshClaim(recent)) {
    if (!donationId) return await duplicate("recent");
    if ((recent?.uid ?? "") !== donationId) suspect = true;
  }

  // 3) 같은 UID 가 이미 처리 중이거나, 이전 처리가 중간에 멈춰 관리자 확인 대기 중
  if (pendingKey) {
    const pending = await getJSONOr<DonationPending | null>(
      blob,
      pendingKey,
      null,
    );
    const startedMs = Date.parse(String(pending?.startedAt ?? ""));
    if (
      pending && !pending.error && Number.isFinite(startedMs) &&
      Date.now() - startedMs < DONATION_INFLIGHT_GRACE_MS
    ) {
      // 중계기가 응답을 못 받고 다시 보낸 경우. 먼저 온 요청이 적립한다.
      return await duplicate("inflight");
    }
    if (pending) {
      return {
        status: 200,
        body: {
          ok: true,
          matched: false,
          held: true,
          pending: true,
          channel,
          amount,
          changes: pending.changes || [],
          stack: await readStack(blob, channel),
          message:
            "같은 UID의 이전 후원 처리가 완전히 끝나지 않아 중복 적립 방지를 위해 보류했습니다. 관리자 확인이 필요합니다.",
        },
      };
    }
  }

  // 4) 선점 기록 → 대기 → 재확인. 동시에 들어온 중복 요청은 여기서 한쪽만 남는다.
  const token = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  await blob.setJSON(
    fpKey,
    {
      token,
      at: startedAt,
      ...(donationId ? { uid: donationId } : {}),
    } satisfies DonationClaim,
  );
  if (pendingKey) {
    await blob.setJSON(
      pendingKey,
      {
        uid: donationId,
        channel,
        amount,
        donor,
        startedAt,
        token,
      } satisfies DonationPending,
    );
  }
  await sleep(DONATION_CLAIM_SETTLE_MS);

  const fpCheck = await getJSONOr<DonationClaim | null>(blob, fpKey, null);
  const pendingCheck = pendingKey
    ? await getJSONOr<DonationPending | null>(blob, pendingKey, null)
    : null;
  // 소유 판정. 규칙은 하나다.
  //  - UID 가 있으면 pending 키가 잠금이다. (같은 UID 끼리만 겨룬다)
  //  - UID 가 없으면 내용(fp) 키가 잠금이다.
  //  UID 가 있는데 fp 키를 UID 가 다른 후원이 가져갔으면, 같은 내용이 동시에 두 건 온 것이다.
  //  둘 다 적립하고 확인 알림을 보낸다.
  const ownsFp = fpCheck?.token === token;
  const ownsPending = !!pendingKey && pendingCheck?.token === token;
  const proceed = donationId ? ownsPending : ownsFp;
  if (!proceed) return await duplicate("concurrent");
  if (donationId && !ownsFp && (fpCheck?.uid ?? "") !== donationId) {
    suspect = true;
  }

  // 처리가 끝난 뒤에만 "처리됨"으로 기록한다.
  const markSeen = async () => {
    if (!donationId) return;
    await blob.setJSON(doneKey, { at: new Date().toISOString() });
    try {
      // 대기하는 사이 목록이 바뀌었을 수 있어 다시 읽어서 덧붙인다.
      const latest = await readDonationIds(blob, channel);
      await blob.setJSON(
        `donation_ids_${channel}`,
        [...latest.filter((v) => v !== donationId), donationId].slice(
          -MAX_DONATION_IDS,
        ),
      );
    } catch {
      // done 키가 이미 남았으므로 목록 갱신 실패는 치명적이지 않다.
    }
    if (pendingKey) await blob.delete(pendingKey);
  };

  // 스택 잠금을 얻지 못해 아무것도 반영하지 않았을 때 (1.3.0 strict 잠금)
  // 선점 표시를 지우고 503 으로 답한다. 중계기가 30초 뒤 같은 ID 로 다시 보내면 처음부터 처리한다.
  const busyRetry = async (): Promise<DonationOutcome> => {
    if (pendingKey) await blob.delete(pendingKey).catch(() => {});
    const cur = await getJSONOr<DonationClaim | null>(blob, fpKey, null).catch(
      () => null,
    );
    if (cur?.token === token) await blob.delete(fpKey).catch(() => {});
    return {
      status: 503,
      body: {
        ok: false,
        retry: true,
        channel,
        amount,
        error:
          "다른 처리와 겹쳐서 아직 적립하지 않았어요. 잠시 뒤 다시 보내 주세요.",
      },
    };
  };

  // 처리 완료 시각을 남긴다. 이 시각부터 3초 동안 같은 내용의 후원을 막는다.
  const finishClaim = async () => {
    try {
      await blob.setJSON(
        fpKey,
        {
          token,
          at: startedAt,
          doneAt: new Date().toISOString(),
          ...(donationId ? { uid: donationId } : {}),
        } satisfies DonationClaim,
      );
    } catch {
      // 처리 결과는 이미 정해졌으므로 갱신 실패는 무시한다.
    }
  };

  // 룰렛 후원 + ROULETTE_LIVE=on 이면 룰렛 결과로만 적립한다. (금액 규칙은 건너뜀)
  // 1.4.3: 중계기가 대상 룰렛(짠풍·존나게큰짠풍)만 [룰렛 이름, 당첨 항목] 으로 보낸다.
  //  등록된 결과(ROULETTE_RESULTS)만 적립하고, 꽝·나가리 등은 금액 규칙으로 넘기지 않고 적립 없음.
  // 일반 후원은 금액 규칙: 공배수 금액은 기존 단가(흡연·금연) 우선, 그다음 후원 메시지로 고른다.
  // 적립 제외 금액(DONATION_EXCLUDED_AMOUNTS)은 후보가 없어서 아래에서 적립하지 않는다.
  const rouletteMode = roulette.length > 0 && rouletteLive();
  const candidates = rouletteMode
    ? rouletteCandidates(roulette)
    : donationCandidates(amount, donorMessage);

  if (!candidates.length) {
    await markSeen();
    await finishClaim();
    const excluded = DONATION_EXCLUDED_AMOUNTS.has(amount);
    return {
      status: 200,
      body: {
        ok: true,
        matched: false,
        ...(excluded ? { excluded: true } : {}),
        ...(rouletteMode ? { roulette } : {}),
        channel,
        amount,
        stack: await readStack(blob, channel),
        message: rouletteMode
          ? `룰렛 결과(${
            roulette.join(" - ")
          })에 적립할 항목이 없어 적립하지 않았습니다.`
          : excluded
          ? `${amount}원은 적립 제외 금액이라 적립하지 않았습니다.`
          : `${amount}원은 ${DONATION_UNITS_TEXT} 중 어느 단가의 배수도 아니라 적립하지 않았습니다.`,
      },
    };
  }

  // 해석이 여러 가지면 자동 적립하지 않고 선택 대기로 둔다.
  // (룰렛 모드는 후보가 0개 또는 1개라 여기에 오지 않는다)
  if (candidates.length > 1) {
    let choiceId = "";
    try {
      choiceId = await saveDonationChoice(
        blob,
        channel,
        donor,
        amount,
        candidates,
      );
    } catch (err) {
      // 스택 잠금을 못 얻어 저장하지 않았으면 아무것도 바뀌지 않았다. 표시를 지우고 다시 보내 달라고 한다.
      if (err instanceof LockBusyError) return await busyRetry();
      // 그 밖의 선택 대기 저장 실패는 관리자 수동 처리로 대체한다.
    }
    const saved = !!choiceId;
    // 텔레그램 알림: 선택이 필요한 후원. 락을 푼 뒤에 보낸다. (outcome.after)
    //   저장됨   : 🔵 소리 없이. 후원자가 10분 안에 채팅으로 고를 수 있어서. 안 고르면 ops.ts 가 소리 내서 답장
    //   저장 실패 : 🔴 버튼 없이. 관리자가 직접 더해야 한다
    const optionLines = candidates.map((split) => {
      return split.map((c) => `• **${label(c.item)} +${c.count}**`).join(
        "  또는  ",
      );
    });
    const commands = candidateItems(candidates).map((item) =>
      `\`!스택 선택 ${item}\``
    ).join(" · ");
    const after = () =>
      notifyTelegram(
        blob,
        `${saved ? "후원 스택 분류 필요" : "선택 대기 저장 실패"} · ${
          won(amount)
        }`,
        {
          facts: [
            donor ? `👤 후원자: ${donor}님` : "",
            channelTag(channel) ? `📺 채널: ${channel}` : "",
          ].filter(Boolean),
          lines: [
            "적용 가능한 스택 후보 목록입니다:",
            ...optionLines,
          ],
          hint: saved
            ? `시청자 채팅: 10분간 ${commands} 로 직접 선택 가능 / 관리자: 아래 버튼으로 즉시 확정`
            : "스택 탭에서 직접 더해 주세요.",
        },
        // 버튼: 후보 항목으로 바로 적립 / 보류 / 적립 안 함 (저장에 실패했으면 버튼 없음)
        saved
          ? choiceKeyboard(
            channel,
            choiceId,
            candidates.map((c) => c[0]).filter(Boolean),
          )
          : undefined,
        saved ? { silent: true } : { level: "critical" },
      );
    await markSeen();
    await finishClaim();
    return {
      status: 200,
      body: {
        ok: true,
        matched: false,
        held: true,
        channel,
        amount,
        candidates,
        stack: await readStack(blob, channel),
        message:
          `${amount}원은 해석이 여러 가지라 자동 적립하지 않았습니다. 관리자 화면에서 직접 처리해주세요.`,
      },
      // 공배수 금액은 채팅으로 선택을 요청한다.
      // 후원자가 "!스택 선택 금연" 처럼 고르면 chooseDonation() 이 적립한다.
      reply: formatDonationChoiceReply(donor, candidates),
      after,
    };
  }

  // 출처 칩이 이미 "투네이션"을 보여주므로 작성자에는 닉네임만 남긴다.
  const historyMeta: Pick<HistoryEntry, "source" | "actor"> = {
    source: "toonation",
    ...(donor ? { actor: donor } : {}),
  };

  const changes: DonationChange[] = [];
  try {
    for (const { item, count } of candidates[0]) {
      changes.push(
        ...(await applyDonationPiece(blob, channel, item, count, historyMeta)),
      );
    }
  } catch (err) {
    // 첫 조각부터 잠금을 못 얻었으면 아무것도 반영되지 않았다 → 다시 보내 달라고 한다.
    const busy = err instanceof LockBusyError;
    if (busy && !changes.length) return await busyRetry();
    // changes 에는 실패 전까지 이미 반영된 변동이 들어 있다. (실패한 조각 안에서 반영된 상쇄까지)
    // UID가 있으면 pending 마커를 유지하므로 자동 재시도 시 중복 적립하지 않는다.
    const detail = err instanceof Error ? err.message : String(err);
    const pieceErr = err instanceof DonationPieceError ? err : null;
    if (pieceErr) changes.push(...pieceErr.changes);
    const pending: DonationPending = {
      uid: donationId,
      amount,
      donor,
      startedAt,
      token,
      changes,
      error: detail,
      plan: candidates[0],
      // 조각 오류가 아니면(예상 밖 오류) 어디까지 반영됐는지 모른다.
      // 잠금을 못 얻은 조각은 실행하지 않았으므로 확실하다.
      ...(!busy && (!pieceErr || pieceErr.uncertain)
        ? { uncertain: true as const }
        : {}),
    };
    let saved = false;
    if (pendingKey) {
      try {
        await blob.setJSON(pendingKey, pending);
        saved = true;
      } catch {
        // 원래 오류를 가리지 않는다.
      }
    }
    await finishClaim();
    const heldId = pendingKey
      ? pendingKey.slice(`donation_pending_${channel}_`.length)
      : "";
    const rest = saved ? heldRemainder(pending) : null;
    const changesText = changes.length ? formatDonationChanges(changes) : "";
    // 텔레그램 "후원 적립 실패" (락을 푼 뒤에 보낸다)
    //   UID 있음 : [확인 완료] [적립] [보류]  (남은 몫을 확실히 알 때만 [적립])
    //   UID 없음 : [확인] [보류]  (멈춘 후원 목록에 남지 않는다)
    const after = () =>
      sendAlert(
        blob,
        `후원 적립 실패 · ${won(amount)}`,
        {
          facts: [
            donor ? `👤 후원자: ${donor}님` : "",
            channelTag(channel) ? `📺 채널: ${channel}` : "",
          ].filter(Boolean),
          lines: [
            changesText ? `반영 내역: ${changesText}` : "반영된 스택 없음",
            rest
              ? `미반영 잔여 몫: **${label(rest.item)} +${rest.count}**`
              : "",
            heldId
              ? "후원 누락 방지를 위해 안전하게 대기 상태로 보류되었습니다."
              : "⚠️ 후원 고유 ID(UID)가 없어 자동 중복 방지가 불가능합니다.",
          ].filter(Boolean),
          quote: detail,
          hint: !heldId
            ? "기록 탭에서 확인 후 누락된 만큼 수동 적립해 주세요."
            : rest
            ? "[적립] 버튼을 누르면 잔여 몫만 즉시 스택에 반영하고 완료 처리합니다."
            : "기록 탭에서 확인 후 처리하거나 [확인 완료]를 눌러 주세요.",
        },
        heldId && saved ? heldKeyboard(channel, heldId, !!rest) : undefined,
      );
    return {
      status: 500,
      body: {
        ok: false,
        channel,
        amount,
        changes,
        stack: await readStack(blob, channel),
        error: donationId
          ? "적립 중 오류가 발생해 같은 UID를 자동 재적립하지 않도록 보류했습니다. 관리자 확인이 필요합니다."
          : "적립 중 오류가 발생했습니다. UID가 없어 자동 중복 방지가 불가능합니다.",
        detail,
        // 멈춘 후원 id (pending 키 끝의 해시)
        ...(heldId ? { heldId } : {}),
      },
      after,
    };
  }

  await markSeen();
  await finishClaim();

  // 룰렛을 연속으로 돌리면 같은 결과가 몇 초 간격으로 오는 게 정상이라 중복 의심 알림을 보내지 않는다. (1.4.3)
  const after = suspect && !rouletteMode
    ? () =>
      sendAlert(
        blob,
        `중복 의심 후원 감지 · ${won(amount)}`,
        {
          facts: [
            donor ? `👤 후원자: ${donor}님` : "",
            channelTag(channel) ? `📺 채널: ${channel}` : "",
          ].filter(Boolean),
          lines: [
            `동일 금액과 메시지가 수 초 간격으로 연속 수신되어 둘 다 자동 적립되었습니다. (${
              formatDonationChanges(changes)
            })`,
          ],
          hint:
            "투네이션 후원 내역에서 1회만 결제된 경우 스택 탭에서 차감해 주세요.",
        },
        undefined,
        { level: "warning" },
      )
    : undefined;

  return {
    status: 200,
    body: {
      ok: true,
      matched: true,
      channel,
      amount,
      changes,
      stack: await readStack(blob, channel),
      message: formatDonationChanges(changes),
      ...(rouletteMode ? { roulette } : {}),
      ...(suspect && !rouletteMode ? { suspectDuplicate: true } : {}),
    },
    reply: formatDonationReply(donor, changes, rouletteMode),
    after,
  };
}

type DonationChatResult = {
  sent: boolean;
  message?: string;
  skipped?: "disabled" | "maintenance";
  error?: string;
};

async function replyDonationToChat(
  blob: BlobStore,
  url: URL,
  channel: string,
  donor: string,
  text: string,
): Promise<DonationChatResult> {
  if (!donationChatReplyOn()) return { sent: false, skipped: "disabled" };
  try {
    // 점검모드(전체 또는 이 채널)에서는 적립만 하고 채팅 응답은 보내지 않는다.
    if (await getMaintenanceMode(blob, channel)) {
      return { sent: false, skipped: "maintenance" };
    }
  } catch {
    // 점검모드 조회 실패는 응답 전송을 막지 않는다.
  }
  try {
    const message = await sendNightbotChat(blob, url, text, true);
    return { sent: true, message };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    // 전송 실패는 History 의 "공지✕" 필터에서 확인할 수 있게 남긴다.
    try {
      await appendHistory(blob, channel, {
        time: new Date().toISOString(),
        action: "공지실패",
        source: "toonation",
        ...(donor ? { actor: donor } : {}),
        note: text,
        error,
      });
    } catch {
      // 기록 실패는 무시한다.
    }
    return { sent: false, message: text, error };
  }
}

// 중복 방지용 키가 끝없이 쌓이지 않도록 오래된 것만 조금씩 지운다.
async function cleanupDonationKeys(
  blob: BlobStore,
  channel: string,
): Promise<void> {
  const now = Date.now();
  let budget = DONATION_CLEANUP_MAX_DELETE;
  // list가 lastModified를 안 줄 때 값에서 시각을 읽는 횟수 상한. (매 후원마다 돌므로 적게)
  let readBudget = 10;
  const targets: [string, number][] = [
    [`donation_fp_${channel}_`, DONATION_FP_TTL_MS],
    [`donation_done_${channel}_`, DONATION_DONE_TTL_MS],
  ];
  for (const [prefix, ttl] of targets) {
    for (const entry of await listBlobKeys(blob, prefix)) {
      if (budget <= 0) return;
      if (!entry?.key?.startsWith(prefix)) continue;
      const modified = Date.parse(String(entry.lastModified ?? ""));
      if (Number.isFinite(modified)) {
        if (now - modified < ttl) continue;
      } else {
        // list가 lastModified를 안 줄 때: 값 안의 시각으로 판단한다.
        // 매 후원마다 돌므로 값 읽기는 조금만 한다.
        if (readBudget <= 0) continue;
        readBudget--;
        const at = await donationKeyTime(blob, entry.key);
        if (at === null || now - at < ttl) continue;
      }
      await blob.delete(entry.key);
      budget--;
    }
  }
}

// done 키 { at } · fp 키 { at, doneAt } 에서 마지막 시각. 읽을 수 없으면 null (지우지 않는다).
async function donationKeyTime(
  blob: BlobStore,
  key: string,
): Promise<number | null> {
  try {
    const raw = await blob.getJSON(key) as
      | { at?: unknown; doneAt?: unknown }
      | null;
    const times = [raw?.at, raw?.doneAt]
      .map((v) => Date.parse(String(v ?? "")))
      .filter((t) => Number.isFinite(t));
    return times.length ? Math.max(...times) : null;
  } catch {
    return null;
  }
}

// 기존 후원 식별자만 읽는다. 저장소 오류나 불완전한 장부는 미처리로 판단하지 않는다.
export async function handleDonationReceipts(req: Request, blob: BlobStore): Promise<Response> {
  if (req.method !== "POST") return jsonResponse({ ok: false }, 405, { Allow: "POST" });
  if (!hasSecret("DONATION_API_SECRET")) return jsonResponse({ ok: false, code: "donation_key_unavailable" }, 503);
  if (!checkDonationApiKey(req, false)) return forbiddenResponse();
  const body = await readJsonBody(req);
  const channel = getValidatedChannel(body?.channel);
  const ids = body?.ids;
  if (!channel || !Array.isArray(ids) || ids.length > 50 ||
    ids.some(id => typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) ||
    new Set(ids).size !== ids.length) return jsonResponse({ ok: false }, 400);
  try {
    const recent = await blob.getJSON(`donation_ids_${channel}`);
    if (recent != null && (!Array.isArray(recent) || recent.some(id => typeof id !== "string"))) {
      throw new Error("Invalid donation ledger");
    }
    const seen = new Set<string>(Array.isArray(recent) ? recent : []);
    const states = await Promise.all(ids.map(async (id: string) => {
      if (seen.has(id)) return "processed";
      const [done, pending] = await Promise.all([
        blob.getJSON(await donationDoneKey(channel, id)),
        blob.getJSON(await donationPendingKey(channel, id)),
      ]);
      if (done != null) return "processed";
      return pending == null ? "unseen" : "held";
    }));
    return jsonResponse({ ok: true, states }, 200, { "cache-control": "no-store" });
  } catch {
    return jsonResponse({ ok: false }, 503);
  }
}

export async function handleDonationApi(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  // DONATION_API_SECRET 이 없으면 503. (1.3.0 부터 공용 STACK_API_SECRET 으로 대신하지 않는다)
  // 중계기는 인증 오류와 일시적 장애를 대기열에 보존한다.
  if (!hasSecret("DONATION_API_SECRET")) {
    await reportProblem(blob, "donation_secret", "후원 적립 멈춤 · 키 없음", {
      lines: [
        "Vercel 환경 변수에 DONATION_API_SECRET 이 없어서 후원을 받지 못하고 있어요.",
      ],
      hint:
        "중계기(toonation-listener)가 보내는 키와 같은 값을 DONATION_API_SECRET 에 넣어 주세요. 그동안의 후원은 중계기가 다시 보내요.",
    }).catch(() => {});
    return jsonResponse(
      {
        ok: false,
        retry: true,
        code: "donation_key_unavailable",
        error: "DONATION_API_SECRET 이 설정되지 않았습니다.",
      },
      503,
      { "retry-after": "30" },
    );
  }
  reportResolved(blob, "donation_secret").catch(() => {});
  if (!checkDonationApiKey(req)) return forbiddenResponse();

  // ── [기능 OFF] 투네이션 후원 자동 적립 전면 비활성화 (2.4.20) ──
  // 중계기가 503/403 재시도로 루프를 돌지 않도록 200 OK 로 정상 응답하되 적립 로직을 건너뜀
  // 2.4.24 시스템 복구: 투네이션 후원 자동 적립 활성화
  const DONATION_AUTO_ACCUMULATE_ENABLED = true;
  if (!DONATION_AUTO_ACCUMULATE_ENABLED) {
    return jsonResponse({
      ok: true,
      status: "disabled",
      message: "후원 자동 적립 기능이 현재 비활성화되어 있습니다.",
    }, 200);
  }

  // toonation-listener 같은 서버 간 중계는 x-donation-key 헤더 권장. ?key= 는 호환용.
  const queryKeyWarn: Record<string, string> =
    usedQueryKey(req, ["x-donation-key", "x-stack-key"])
      ? {
        Warning: '299 - "query ?key= is deprecated, use x-donation-key header"',
      }
      : {};

  const body = await readJsonBody(req);
  if (!body) {
    return jsonResponse({
      ok: false,
      error: "JSON body가 올바르지 않거나 너무 큽니다.",
    }, 400);
  }

  const channel = getValidatedChannel(body.channel);
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  const amount = Number(body.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100_000_000) {
    return jsonResponse(
      { ok: false, error: "후원 금액이 올바르지 않습니다." },
      400,
    );
  }

  // 점검모드(B): Nightbot 명령만 중단하고 실제 후원 적립은 계속 처리한다.
  // 후원 고유 ID. 운영 중인 toonation-listener 는 이 값을 uid 가 아니라 id 로 보낸다.
  // (중계기 1.5.0 부터 원본 메시지 + 받은 순번의 SHA-256 앞 32자) 둘 다 받는다.
  const donationId = toNfc(String(body.uid ?? body.id ?? "").trim()).slice(
    0,
    100,
  );
  const donor = cleanDonorName(body.name);
  const donorMessage = toNfc(String(body.message ?? body.comment ?? ""))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

  // 룰렛 결과 (중계기가 보냄, 1.4.0). 문자열 또는 문자열 배열. 없으면 일반 후원.
  const rouletteRaw: unknown[] = Array.isArray(body.roulette)
    ? body.roulette
    : body.roulette != null
    ? [body.roulette]
    : [];
  const roulette = rouletteRaw
    .map((v) => toNfc(String(v ?? "")).replace(/\s+/g, " ").trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 20);

  let outcome: DonationOutcome;
  try {
    outcome = await withLedgerGuard(blob, () =>
      withChannelLock(
        channel,
        () =>
          withBlobMark(
            blob,
            `donation_guard_${channel}`,
            () =>
              processDonation(
                blob,
                channel,
                amount,
                donationId,
                donor,
                donorMessage,
                roulette,
              ),
            // [동시성 보장 한계 및 2계층 안전망 설계]
            // Val Town의 분산 Blob 저장소는 원자적(atomic) 동시 쓰기를 완전히 보장하지 않으므로,
            // 인메모리 락(withChannelLock)과 분산 Blob 락(withBlobMark)의 이중 잠금(2-Layer Lock)을 적용합니다.
            // 만에 하나 극히 드문 race condition(두 분산 인스턴스가 동시에 mark를 작성하는 경우)이 발생하더라도,
            // processDonation 내부의 donation_ids_${channel} Set 기반 최종 고유 ID 검증 단계에서
            // 중복 후원 건을 원천 차단하여 스택의 이중 적립을 방지합니다.
            // 잠금을 얻지 못하면 적립을 강행하지 않고 중계기가 재시도하도록 503 retry-after를 반환합니다.
            { staleMs: 30_000, attempts: 40, settleMs: 200, strict: true },
          ),
      ));
  } catch (err) {
    if (!(err instanceof LockBusyError)) throw err;
    return jsonResponse(
      {
        ok: false,
        retry: true,
        error: "후원 중복 확인 잠금을 얻지 못했어요. 잠시 뒤 다시 보내 주세요.",
      },
      503,
      { ...queryKeyWarn, "retry-after": "30" },
    );
  }

  // 오늘 받은 후원 집계 (텔레그램 /today). 중복으로 걸러진 것은 세지 않는다.
  if (
    outcome.status < 400 && outcome.body.ok !== false &&
    !outcome.body.duplicated
  ) {
    const kind = outcome.body.matched === true
      ? "matched"
      : outcome.body.held
      ? "pending"
      : "ignored";
    await withStackGuard(blob, channel, () =>
      tallyToday(blob, channel, (t) => {
        t.count++;
        t.won += amount;
        t[kind]++;
      })).catch(() => {});
  }

  // 채널 락을 잡은 채로 Nightbot 전송(최대 약 5초 재시도)을 기다리지 않도록 락 밖에서 보낸다.
  const chat = outcome.reply
    ? await replyDonationToChat(blob, url, channel, donor, outcome.reply)
    : undefined;
  // 텔레그램 알림도 락 밖에서, 채팅 답장 뒤에 보낸다. (알림은 던지지 않는다)
  if (outcome.after) await outcome.after();

  // 룰렛 후원 결과 알림. ROULETTE_NOTIFY=on 일 때만 소리 없이 보낸다. (1.4.3)
  // 적립 실패는 위의 outcome.after(후원 적립 실패 알림)로 따로 온다.
  if (roulette.length && !outcome.body.duplicated && rouletteNotifyOn()) {
    await notifyTelegram(
      blob,
      `룰렛 후원 · ${won(amount)}`,
      {
        facts: [donor ? `${donor}님` : "", channelTag(channel)],
        lines: [
          `결과: ${roulette.join(" - ")}`,
          `처리: ${String(outcome.body.message ?? outcome.body.error ?? "")}`,
        ],
        hint: rouletteLive()
          ? "룰렛 결과로만 처리했어요. (금액 적립 없음)"
          : "ROULETTE_LIVE 꺼짐 · 예전처럼 금액 규칙으로 처리했어요.",
      },
      undefined,
      { silent: true },
    ).catch(() => {});
  }

  try {
    await cleanupDonationKeys(blob, channel);
  } catch {
    // 정리 실패는 후원 처리 결과와 무관하다.
  }

  return jsonResponse(
    { ...outcome.body, ...(chat ? { chat } : {}) },
    outcome.status,
    queryKeyWarn,
  );
}
