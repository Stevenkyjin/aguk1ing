// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 TheNoir Inc. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 TheNoir Inc.의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// stack.ts — 스택 장부 엔진 (읽기·쓰기·추가/차감/삭제/초기화), History, 점검 모드, Nightbot 채팅 전송.
// main.ts · donation.ts · announce.ts 가 모두 여기서 바로 가져다 쓴다.
//
// 스택과 기록(History)을 바꾸는 코드는 반드시 withStackGuard() 안에서 실행된다.
// applyStackAction · appendHistory · clearHistory 는 스스로 잡으므로 밖에서 따로 잡지 않아도 되고,
// 여러 단계를 한 번에 처리해야 할 때(후원 상쇄 등)는 바깥에서 한 번 더 감싸면 된다. (다시 잡아도 안전)
import { EMOJI_MAP, isSafeItemName, label, toNfc } from "./shared.ts";
import {
  type BlobMarkOptions,
  type BlobStore,
  getJSONOr,
  getValidatedChannel,
  sleep,
  withBlobGuard,
  withBlobMark,
  withChannelLock,
  withLedgerGuard,
} from "./core.ts";
import { getNightbotAccessToken } from "./nightbot_oauth.ts";
import { reportProblem, reportResolved } from "./notify.ts";

export { EMOJI_MAP };

// ── 점검 모드 ──────────────────────────────────────────────
// 상태·읽기·쓰기는 core.ts 로 옮겼다. (별도 val 인 excel.ts 도 읽어야 해서. 2026.09.30)
// 예전처럼 stack.ts 에서 가져다 쓸 수 있게 그대로 내보낸다.
export {
  getMaintenanceMode,
  getMaintenanceState,
  isExcelOff,
  MAINTENANCE_KEY,
  type MaintenanceScope,
  type MaintenanceState,
  setMaintenance,
  setMaintenanceMode,
} from "./core.ts";
export const MAINTENANCE_MESSAGE = "🚧 스택봇 점검중입니다.";

// ── 수량 · 항목 ──────────────────────────────────────────────

export function roundAmount(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

export function parsePositiveAmount(value: unknown): number | null {
  const s = String(value ?? "").trim();
  // 저장 정밀도와 동일하게 소수점은 최대 6자리만 허용한다.
  if (!/^\d+(?:\.\d{1,6})?$/.test(s)) return null;

  const n = Number(s);
  if (!Number.isFinite(n) || n > 1_000_000_000) return null;
  const rounded = roundAmount(n);
  if (rounded <= 0) return null;
  return rounded;
}

export function normalizeItem(raw: unknown): string {
  return toNfc(String(raw ?? "").trim());
}

export function sanitizeStack(input: unknown): Record<string, number> {
  const out: Record<string, number> = Object.create(null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;

  for (
    const [rawItem, rawValue] of Object.entries(
      input as Record<string, unknown>,
    )
  ) {
    const item = normalizeItem(rawItem);
    const value = Number(rawValue);
    if (!isSafeItemName(item) || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    out[item] = roundAmount((out[item] || 0) + value);
  }
  return out;
}

// ── History: 개수·기간 제한 + 정리 + 완전히 같은 기록 제거 ────

export const MAX_HISTORY_ENTRIES = 1000;
// 이 기간이 지난 기록은 자동으로 삭제한다. (1000건 제한과 함께 적용)
// 조회할 때 바로 빠지고, 다음에 기록이 추가될 때 저장소에서도 지워진다.
export const HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface HistoryEntry {
  time: string;
  action: "추가" | "차감" | "삭제" | "초기화" | "공지성공" | "공지실패";
  item?: string;
  source?:
    | "nightbot"
    | "admin"
    | "api"
    | "youtube-auto"
    | "cron"
    | "toonation";
  actor?: string;
  amount?: number;
  count?: number;
  note?: string;
  error?: string;
}

function historyFingerprint(entry: HistoryEntry): string {
  return JSON.stringify([
    entry.time,
    entry.action,
    entry.source || "",
    entry.actor || "",
    entry.item || "",
    entry.amount ?? null,
    entry.count ?? null,
    entry.note || "",
    entry.error || "",
  ]);
}

function sanitizeHistory(input: unknown): HistoryEntry[] {
  if (!Array.isArray(input)) return [];

  const seen = new Set<string>();
  const out: HistoryEntry[] = [];
  const cutoff = Date.now() - HISTORY_RETENTION_MS;

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Partial<HistoryEntry>;
    if (typeof e.time !== "string") continue;
    // 30일 지난 기록은 버린다. (시간을 읽을 수 없는 기록은 지우지 않는다)
    if (Date.parse(e.time) < cutoff) continue;
    if (
      !["추가", "차감", "삭제", "초기화", "공지성공", "공지실패"].includes(
        e.action || "",
      )
    ) continue;

    const item = e.item === undefined ? undefined : normalizeItem(e.item);
    if (item !== undefined && !isSafeItemName(item)) continue;

    const amount = e.amount === undefined ? undefined : Number(e.amount);
    const count = e.count === undefined ? undefined : Number(e.count);
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) {
      continue;
    }
    if (count !== undefined && (!Number.isFinite(count) || count < 0)) continue;

    const clean: HistoryEntry = {
      time: e.time,
      action: e.action as HistoryEntry["action"],
      ...(typeof e.source === "string"
        ? { source: e.source as HistoryEntry["source"] }
        : {}),
      ...(typeof e.actor === "string" ? { actor: e.actor.slice(0, 100) } : {}),
      ...(item === undefined ? {} : { item }),
      ...(amount === undefined ? {} : { amount: roundAmount(amount) }),
      ...(count === undefined ? {} : { count: roundAmount(count) }),
      ...(typeof e.note === "string"
        ? { note: toNfc(e.note).slice(0, 500) }
        : {}),
      ...(typeof e.error === "string"
        ? { error: toNfc(e.error).slice(0, 500) }
        : {}),
    };

    const fp = historyFingerprint(clean);
    if (seen.has(fp)) continue;
    seen.add(fp);
    out.push(clean);
  }

  return out
    .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime())
    .slice(-MAX_HISTORY_ENTRIES);
}

export async function readHistory(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel: string,
): Promise<HistoryEntry[]> {
  return sanitizeHistory(await getJSONOr(blob, `history_${channel}`, null));
}

// 기록 추가도 스택 변경과 같은 잠금 안에서 한다. (공지·후원 응답 기록이 스택 기록을 덮어쓰지 않게)
export function appendHistory(
  blob: BlobStore,
  channel: string,
  entry: HistoryEntry,
): Promise<void> {
  return withStackGuard(
    blob,
    channel,
    () => appendHistoryInner(blob, channel, entry),
  );
}

export function clearHistory(blob: BlobStore, channel: string): Promise<void> {
  return withStackGuard(blob, channel, () => blob.delete(`history_${channel}`));
}

async function appendHistoryInner(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
  channel: string,
  entry: HistoryEntry,
): Promise<void> {
  const history = await readHistory(blob, channel);
  const clean: HistoryEntry = {
    ...entry,
    item: entry.item === undefined ? undefined : normalizeItem(entry.item),
    amount: entry.amount === undefined ? undefined : roundAmount(entry.amount),
    count: entry.count === undefined ? undefined : roundAmount(entry.count),
    note: entry.note === undefined
      ? undefined
      : toNfc(entry.note).slice(0, 500),
    error: entry.error === undefined
      ? undefined
      : toNfc(entry.error).slice(0, 500),
  };

  const fp = historyFingerprint(clean);
  if (!history.some((e) => historyFingerprint(e) === fp)) {
    history.push(clean);
  }

  await blob.setJSON(`history_${channel}`, sanitizeHistory(history));
}

export function formatStack(stack: Record<string, number>): string {
  const keys = Object.keys(stack);
  if (!keys.length) return "🤖​ 현재 스택 없음.";
  return keys.map((k) => `${label(k)} ${roundAmount(stack[k])}`).join(", ");
}

// 채팅용 스택 문구. !스택 / 스택 타이머 / 관리자 "현재스택(전송)" 이 모두 이 형식을 쓴다.
//   📢 현재 스택 : 🚬 흡연 3, 🚭 금연 1
//   📢 현재 스택 : 없음.
// 이모지는 ui.ts 의 EMOJI_MAP 에서 가져온다. (목록에 없는 항목은 이름만)
// 길이 제한을 넘으면 들어가는 만큼만 담고 "외 N개"를 붙인다.
const STACK_CHAT_PREFIX = "📢 현재 스택 : ";
const STACK_CHAT_SEPARATOR = ", ";
// Nightbot urlfetch 응답은 400자 미만이어야 한다.
export const NIGHTBOT_REPLY_MAX = 399;

export function buildStackChatText(
  stack: Record<string, number>,
  max: number,
): { text: string; omitted: number } {
  const parts = Object.keys(stack).map((k) =>
    `${label(k)} ${roundAmount(stack[k])}`
  );
  if (!parts.length) return { text: `${STACK_CHAT_PREFIX}없음.`, omitted: 0 };

  const full = STACK_CHAT_PREFIX + parts.join(STACK_CHAT_SEPARATOR);
  if (full.length <= max) return { text: full, omitted: 0 };

  const kept: string[] = [];
  for (const part of parts) {
    const rest = parts.length - kept.length - 1;
    const candidate = STACK_CHAT_PREFIX +
      [...kept, part].join(STACK_CHAT_SEPARATOR) +
      (rest > 0 ? ` 외 ${rest}개` : "");
    if (candidate.length > max) break;
    kept.push(part);
  }
  const omitted = parts.length - kept.length;
  if (!kept.length) {
    return {
      text: `${STACK_CHAT_PREFIX}항목이 너무 많아 보낼 수 없습니다.`,
      omitted,
    };
  }
  return {
    text: STACK_CHAT_PREFIX + kept.join(STACK_CHAT_SEPARATOR) +
      ` 외 ${omitted}개`,
    omitted,
  };
}

export function formatStackForChat(stack: Record<string, number>): string {
  return buildStackChatText(stack, NIGHTBOT_REPLY_MAX).text;
}

// ── 스택 엔진 (유일한 변경 경로) ─────────────────────────────

export type StackAction = "추가" | "차감" | "삭제" | "초기화";

const STACK_ACTIONS: readonly string[] = ["추가", "차감", "삭제", "초기화"];

export function isStackAction(value: string): value is StackAction {
  return STACK_ACTIONS.includes(value);
}

export type ActionResult = {
  ok: boolean;
  action?: StackAction;
  channel: string;
  item?: string;
  amount?: number;
  count?: number;
  stack: Record<string, number>;
  message: string;
  error?: string;
  milestone?: number; // 이번 추가로 넘어선 마일스톤 (예: 10, 20 …). 없으면 생략.
};

// 마일스톤 간격. STACK_MILESTONE_STEP(기본 10). 0 또는 음수면 축하 끔.
function milestoneStep(): number {
  const raw =
    (typeof Deno !== "undefined" ? Deno.env.get("STACK_MILESTONE_STEP") : "") ??
      "";
  if (raw.trim() === "") return 10;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 ? v : 10;
}

// prev → next 로 늘어나면서 새로 넘어선 가장 큰 마일스톤(step 의 배수)을 돌려준다. 없으면 null.
export function milestoneReached(
  prev: number,
  next: number,
  step: number,
): number | null {
  if (step <= 0 || next <= prev) return null;
  const m = Math.floor(next / step) * step;
  return m > prev && m >= step ? m : null;
}

export async function readStack(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel: string,
): Promise<Record<string, number>> {
  return sanitizeStack(await getJSONOr(blob, `stack_${channel}`, null));
}

export async function writeStack(
  blob: { setJSON: (k: string, v: unknown) => Promise<void> },
  channel: string,
  stack: Record<string, number>,
): Promise<void> {
  await blob.setJSON(`stack_${channel}`, sanitizeStack(stack));
}
// 채널 하나의 스택·기록 변경을 줄 세운다. (같은 프로세스 + 다른 프로세스)
// 같은 요청 흐름 안에서 다시 불러도 안전하다. 여러 단계를 한 덩어리로 처리할 때 바깥에서 감싼다.
//
// 잠금 키는 스택 키(stack_<채널>)와 다른 이름공간에 둔다.
// 예전 이름 stack_guard_<채널> 은 채널 "guard_x" 의 스택 키와 채널 "x" 의 잠금 키가 같아지는 문제가 있었다.
export const STACK_GUARD_KEY_PREFIX = "lock_stack_";
// 예전 버전이 남긴 잠금 키 (백업·채널 목록에서 잠금 모양인 것만 거른다. core.ts isLockMark)
export const LEGACY_STACK_GUARD_PREFIX = "stack_guard_";

// 다른 프로세스가 잡고 있으면 최대 약 10초까지 기다린다. (기본값은 약 1초라 스택 변경이 겹칠 수 있었다)
// 스택 잠금 안에서는 blob 읽기·쓰기만 하므로 보통 1~2초 안에 풀린다.
// 처리 중 멈춘 요청의 표시는 15초가 지나면 무시한다.
// strict: 잠금을 얻지 못하면 실행하지 않고 LockBusyError 를 던진다. (1.3.0. 예전에는 겹친 채로 실행해서 한쪽 변경이 사라질 수 있었다)
export const STACK_GUARD_OPTS: BlobMarkOptions = {
  staleMs: 15_000,
  attempts: 40,
  strict: true,
};

export function withStackGuard<T>(
  blob: BlobStore,
  channel: string,
  task: () => Promise<T>,
): Promise<T> {
  return withLedgerGuard(blob, () =>
    withChannelLock(
      channel,
      () =>
        withBlobMark(
          blob,
          STACK_GUARD_KEY_PREFIX + channel,
          task,
          STACK_GUARD_OPTS,
        ),
    ));
}

export function applyStackAction(
  blob: BlobStore,
  channel: string,
  action: StackAction,
  rawItem?: unknown,
  rawAmount?: unknown,
  historyMeta: Pick<HistoryEntry, "source" | "actor"> = {},
): Promise<ActionResult> {
  return withStackGuard(
    blob,
    channel,
    () =>
      applyStackActionInner(
        blob,
        channel,
        action,
        rawItem,
        rawAmount,
        historyMeta,
      ),
  );
}

async function applyStackActionInner(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
    setJSON: (k: string, v: unknown) => Promise<void>;
    delete: (k: string) => Promise<void>;
  },
  channel: string,
  action: StackAction,
  rawItem?: unknown,
  rawAmount?: unknown,
  historyMeta: Pick<HistoryEntry, "source" | "actor"> = {},
): Promise<ActionResult> {
  const item = normalizeItem(rawItem);
  const amount = rawAmount === undefined ? 1 : parsePositiveAmount(rawAmount);
  const stack = await readStack(blob, channel);

  if (action === "초기화") {
    await blob.delete(`stack_${channel}`);
    await appendHistoryInner(blob, channel, {
      time: new Date().toISOString(),
      action: "초기화",
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      stack: Object.create(null),
      message: "스택을 초기화했습니다.",
    };
  }

  if (!item) {
    return {
      ok: false,
      channel,
      stack,
      message: "항목을 입력해주세요.",
      error: "INVALID_ITEM",
    };
  }
  if (!isSafeItemName(item)) {
    return {
      ok: false,
      channel,
      stack,
      message: "항목 이름은 1~100 자로 입력해주세요.",
      error: "INVALID_ITEM",
    };
  }
  if (amount === null) {
    return {
      ok: false,
      channel,
      item,
      stack,
      message: "수량은 0 보다 큰 숫자만 입력할 수 있습니다.",
      error: "INVALID_AMOUNT",
    };
  }

  if (action === "추가") {
    const prev = stack[item] || 0;
    const next = roundAmount(prev + amount);
    stack[item] = next;
    await writeStack(blob, channel, stack);
    await appendHistoryInner(blob, channel, {
      time: new Date().toISOString(),
      action,
      item,
      amount,
      count: next,
      ...historyMeta,
    });
    const milestone = milestoneReached(prev, next, milestoneStep());
    return {
      ok: true,
      action,
      channel,
      item,
      amount,
      count: next,
      stack,
      ...(milestone ? { milestone } : {}),
      message: milestone
        ? `🎉 ${label(item)} ${milestone} 달성! (현재 ${next})`
        : `${label(item)} ${next}`,
    };
  }

  if (action === "차감") {
    if (!(item in stack)) {
      return {
        ok: false,
        action,
        channel,
        item,
        amount,
        stack,
        message: `${label(item)} 항목이 없습니다.`,
        error: "NOT_FOUND",
      };
    }
    const next = roundAmount(stack[item] - amount);
    if (next <= 0) {
      delete stack[item];
      await writeStack(blob, channel, stack);
      await appendHistoryInner(blob, channel, {
        time: new Date().toISOString(),
        action,
        item,
        amount,
        count: 0,
        ...historyMeta,
      });
      return {
        ok: true,
        action,
        channel,
        item,
        amount,
        count: 0,
        stack,
        message: `${label(item)} 0`,
      };
    }
    stack[item] = next;
    await writeStack(blob, channel, stack);
    await appendHistoryInner(blob, channel, {
      time: new Date().toISOString(),
      action,
      item,
      amount,
      count: next,
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      item,
      amount,
      count: next,
      stack,
      message: `${label(item)} ${next}`,
    };
  }

  if (!(item in stack)) {
    return {
      ok: false,
      action,
      channel,
      item,
      stack,
      message: `${label(item)} 항목이 없습니다.`,
      error: "NOT_FOUND",
    };
  }
  delete stack[item];
  await writeStack(blob, channel, stack);
  await appendHistoryInner(blob, channel, {
    time: new Date().toISOString(),
    action,
    item,
    ...historyMeta,
  });
  return {
    ok: true,
    action,
    channel,
    item,
    stack,
    message: `${label(item)} 삭제했습니다.`,
  };
}

// ── Nightbot 채팅 전송 ───────────────────────────────────────

export const NIGHTBOT_MESSAGE_MAX = 400;
const NIGHTBOT_RATE_LIMIT_MS = 5000;
const NIGHTBOT_SEND_TIMEOUT_MS = 10_000;
// Nightbot 채팅 전송 공통부. 공지와 후원 응답이 함께 쓴다.
// 채팅 보내기 (공지·후원 응답·현재스택 전송). 연결 문제로 실패하면 텔레그램으로 알리고,
// 다시 되면 "해결됐어요"를 보낸다. 전송 제한(5초당 1회)은 잠깐 기다리면 되는 일이라 알리지 않는다.
export async function sendNightbotChat(
  blob: BlobStore,
  url: URL,
  finalMessage: string,
  retryOnRateLimit = false,
): Promise<string> {
  if (!finalMessage.trim()) throw new Error("보낼 메시지가 비어 있습니다.");
  if (finalMessage.length > NIGHTBOT_MESSAGE_MAX) {
    throw new Error(
      `메시지가 너무 깁니다. 최종 메시지는 ${NIGHTBOT_MESSAGE_MAX}자 이하여야 합니다.`,
    );
  }
  try {
    const sent = await sendNightbotChatInner(
      blob,
      url,
      finalMessage,
      retryOnRateLimit,
    );
    await reportResolved(blob, "nightbot_send");
    return sent;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes("전송 제한")) {
      await reportProblem(blob, "nightbot_send", "Nightbot 채팅 전송 실패", {
        quote: message,
        hint:
          "관리 화면 봇 탭에서 Nightbot 연결을 확인하고, 안 되면 다시 연결해 주세요.",
      });
    }
    throw err;
  }
}

async function sendNightbotChatInner(
  blob: BlobStore,
  url: URL,
  finalMessage: string,
  retryOnRateLimit: boolean,
): Promise<string> {
  let auth = await getNightbotAccessToken(blob, url);
  const doSend = async (accessToken: string) => {
    try {
      return await fetch("https://api.nightbot.tv/1/channel/send", {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({ message: finalMessage }),
        signal: AbortSignal.timeout(NIGHTBOT_SEND_TIMEOUT_MS),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new Error(
          `Nightbot이 ${
            NIGHTBOT_SEND_TIMEOUT_MS / 1000
          }초 안에 응답하지 않았습니다.`,
        );
      }
      throw new Error(`Nightbot에 연결하지 못했습니다: ${String(err)}`);
    }
  };

  let res = await doSend(auth.accessToken);
  if (res.status === 401 && auth.managed && auth.record?.refreshToken) {
    await res.body?.cancel();
    auth = await getNightbotAccessToken(blob, url, true);
    res = await doSend(auth.accessToken);
  }
  // 후원 응답은 Nightbot 전송 제한(5초당 1회)에 걸리면 한 번만 기다렸다 다시 보낸다.
  if (res.status === 429 && retryOnRateLimit) {
    await res.body?.cancel();
    await sleep(NIGHTBOT_RATE_LIMIT_MS + 300);
    res = await doSend(auth.accessToken);
  }

  const textBody = await res.text();
  let data: unknown = null;
  try {
    data = textBody ? JSON.parse(textBody) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const detail = data && typeof data === "object" && "message" in data
      ? String((data as { message?: unknown }).message || "")
      : textBody;
    if (res.status === 429) {
      throw new Error(
        "Nightbot 전송 제한(5초당 1회)에 걸렸습니다. 잠시 후 다시 보내주세요.",
      );
    }
    if (res.status === 401) {
      throw new Error(
        "Nightbot 인증이 만료되었습니다. 관리자 화면에서 Nightbot을 다시 연결해주세요.",
      );
    }
    throw new Error(detail || `Nightbot HTTP ${res.status}`);
  }
  return finalMessage;
}
