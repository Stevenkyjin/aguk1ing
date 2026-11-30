// 2026.11.21 Ver. 2.4.31
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// shared.ts — 서버 파일 모두가 같이 쓰는 상수와 입력 검사. (화면 코드 없음)
// core.ts 가 화면 파일(ui.ts)을 불러오지 않도록 ui.ts 에서 떼어 냈다.
// ui.ts 는 예전 import 가 깨지지 않게 여기 것을 그대로 다시 내보낸다.
// 이 파일은 다른 서버 파일을 import 하지 않는다.

export type BlobListEntry = { key: string; lastModified?: string };

export type BlobStore = {
  getJSON: (key: string) => Promise<unknown>;
  setJSON: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<void>;
  list?: (prefix?: string) => Promise<BlobListEntry[]>;
};

export function nightbotRequestKind(req: Request): "command" | "timer" | "direct" {
  if (req.headers.get("nightbot-user")) return "command";
  return req.headers.get("nightbot-channel") ? "timer" : "direct";
}

export const EXCEL_TABLES = [
  "excel_items",
  "excel_logs",
  "excel_emojis",
  "excel_settings",
] as const;

export const EMOJI_MAP: Record<string, string> = {
  "금연": "🚭",
  "흡연": "🚬",
  "먹어": "🍚",
  "먹지마": "🚫",
  "짠": "🍻",
  "오늘의 재미": "🤣",
  "무서움 지수": "👻",
  "문어": "🐙",
  "꽃게": "🦀",
  "소라": "🐚",
};

// 기본 채널. PRIMARY_CHANNEL 환경 변수로 바꿀 수 있다. (없으면 기존 값)
// 저장된 장부·주소의 채널 이름과 맞아야 하므로, 바꾸면 기존 데이터와는 다른 채널이 된다.
// 기본값은 여기 한 곳에만 둔다. (ui.ts · announce.ts · excel.ts 가 모두 이 값을 쓴다)
export const PRIMARY_CHANNEL =
  (Deno.env.get("PRIMARY_CHANNEL") || "").trim() || "암본이수혁aguking";

// 스택(메인) · 엑셀 서버 주소. Nightbot 타이머 메시지가 어느 봇을 부르는지 가릴 때 쓴다. (timers.ts)
export const STACK_ORIGIN = originOf(Deno.env.get("STACK_URL"), "https://agu.thenoir.dev");
export const EXCEL_ORIGIN = originOf(Deno.env.get("EXCEL_URL"), "https://agu.thenoir.dev");
// 통합 배포(STACK_URL 과 같은 오리진)에서는 /excel 하위 경로를 엑셀 기본 경로로 사용한다.
export const EXCEL_BASE_URL = excelBaseOf(Deno.env.get("EXCEL_URL"), STACK_ORIGIN);

// Object.prototype 에 있는 이름 (constructor · toString · __proto__ …).
// 일반 객체에서 이 이름으로 꺼내면 저장한 적 없는 함수·객체가 나온다.
// 1.2.3 까지는 채널 이름이 "constructor" 이면 채널 key 검사가 그 함수를 key 로 착각해서 통과했다.
// 그래서 채널·항목 이름으로 쓰지 못하게 막고, 사용자 값으로 객체를 꺼낼 때는 ownValue() 를 쓴다.
const RESERVED_NAMES: ReadonlySet<string> = new Set([
  ...Object.getOwnPropertyNames(Object.prototype),
  "prototype",
]);

export function isReservedName(name: string): boolean {
  return RESERVED_NAMES.has(name);
}

// 객체에 "직접" 들어 있는 값만 꺼낸다. (프로토타입에서 물려받은 함수·객체는 undefined)
export function ownValue<T>(
  obj: Record<string, T> | null | undefined,
  key: string,
): T | undefined {
  return obj && Object.hasOwn(obj, key) ? obj[key] : undefined;
}

// 기본 이모지가 있는 항목인지 ("toString" 같은 이름에 속지 않게 hasOwn 으로)
export function hasEmoji(item: string): boolean {
  return Object.hasOwn(EMOJI_MAP, item);
}

export function label(item: string): string {
  const emoji = ownValue(EMOJI_MAP, item);
  return emoji ? `${emoji} ${item}` : item;
}

const MAX_CHANNEL_LENGTH = 100;
const MAX_ITEM_LENGTH = 100;

export function toNfc(value: string): string {
  try {
    return String(value ?? "").normalize("NFC");
  } catch {
    return String(value ?? "");
  }
}

export function normalizeChannel(channel: string): string {
  const trimmed = toNfc(String(channel ?? "").trim());
  return trimmed === "암본이수혁 aguking" ? PRIMARY_CHANNEL : trimmed;
}

export function isSafeChannelName(channel: string): boolean {
  return (
    typeof channel === "string" &&
    channel.length > 0 &&
    channel.length <= MAX_CHANNEL_LENGTH &&
    // deno-lint-ignore no-control-regex
    !/[\x00-\x1F\x7F]/.test(channel) &&
    !isReservedName(channel)
  );
}

export function isSafeItemName(item: string): boolean {
  return (
    typeof item === "string" &&
    item.length > 0 &&
    item.length <= MAX_ITEM_LENGTH &&
    // deno-lint-ignore no-control-regex
    !/[\x00-\x1F\x7F]/.test(item) &&
    !isReservedName(item)
  );
}

function originOf(raw: string | undefined, fallback: string): string {
  try {
    return new URL((raw || "").trim() || fallback).origin;
  } catch {
    return fallback;
  }
}

function excelBaseOf(raw: string | undefined, stackOrigin: string): string {
  const input = (raw || "").trim();
  if (!input) return `${stackOrigin}/excel`;
  try {
    const u = new URL(input);
    const path = u.pathname.replace(/\/+$/, "");
    if (u.origin === stackOrigin) {
      return `${u.origin}${!path || path === "/" ? "/excel" : path}`;
    }
    return `${u.origin}${path === "/" ? "" : path}`;
  } catch {
    return `${stackOrigin}/excel`;
  }
}

export function extractReportTarget(content: string): { target: string; reason: string; hasAt: boolean } {
  const trimmed = toNfc(String(content || "")).replace(/\s+/g, " ").trim();
  const match = trimmed.match(/^[@＠]+([^\s,]+)(?:\s+(.*))?$/);
  if (!match) {
    const fallbackMatch = trimmed.match(/^([^\s,]+)(?:\s+(.*))?$/);
    if (!fallbackMatch) return { target: "신고대상", reason: trimmed, hasAt: false };
    const target = fallbackMatch[1].replace(/^[@＠]+/, "").trim();
    const reason = (fallbackMatch[2] ?? "").trim();
    return { target: target || "신고대상", reason, hasAt: false };
  }
  const target = match[1].replace(/^[@＠]+/, "").trim();
  const reason = (match[2] ?? "").trim();
  return { target: target || "신고대상", reason, hasAt: true };
}

export function cleanReporterDisplayName(name: string): string {
  return toNfc(String(name || ""))
    .trim()
    .replace(/^[@＠]+/, "");
}

export function normalizeReporterName(name: string): string {
  return cleanReporterDisplayName(name).toLowerCase();
}

/**
 * 대상별 신고자 목록(reporters)에서 동일인 중복을 제거한다.
 * 동일 사용자(대소문자/골뱅이 유무 무관)는 1회만 인정하며, @가 붙은 표기명을 우선 유지한다.
 */
export function deduplicateReporters(
  reporters: Record<string, string> | undefined | null,
): { reporters: Record<string, string>; changed: boolean } {
  if (!reporters || typeof reporters !== "object") {
    return { reporters: {}, changed: false };
  }
  const byIdentity = new Map<string, { key: string; val: string }>();
  let hasDuplicate = false;

  for (const [key, rawVal] of Object.entries(reporters)) {
    const val = String(rawVal ?? "").trim();
    if (!val && !key) {
      hasDuplicate = true;
      continue;
    }
    const normVal = normalizeReporterName(val);
    const normKey = normalizeReporterName(key);
    const identity = normVal || normKey;
    if (!identity) {
      hasDuplicate = true;
      continue;
    }
    if (byIdentity.has(identity)) {
      hasDuplicate = true;
      const prev = byIdentity.get(identity)!;
      const prevVal = prev.val;
      const newVal = val || key;
      // @가 붙은 표기명이 있다면 우선 보존
      if (!prevVal.startsWith("@") && newVal.startsWith("@")) {
        byIdentity.set(identity, { key: prev.key, val: newVal });
      }
    } else {
      byIdentity.set(identity, { key, val: val || key });
    }
  }

  const cleaned: Record<string, string> = {};
  for (const { key, val } of byIdentity.values()) {
    cleaned[key] = val;
  }

  const changed = hasDuplicate || Object.keys(cleaned).length !== Object.keys(reporters).length;
  return { reporters: cleaned, changed };
}

/**
 * HTML 특수문자 5종(&, <, >, ", ')을 안전하게 이스케이프한다.
 */
export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * <script> 태그 내부에 안전하게 인라인 삽입하기 위해 < 문자를 \u003c 로 치환한 JSON 문자열을 생성한다.
 */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

// ── KST(한국 표준시, UTC+9) 공통 시간 유틸리티 ──────────────────
export const KST_OFFSET_HOURS = 9;
export const KST_OFFSET_MS = 9 * 3_600_000;

/**
 * 주어진 시각(ms, ISO 문자열, Date)을 KST(+09:00) 기준 Date 객체로 변환한다.
 */
export function toKstDate(msOrIsoOrDate: number | string | Date = Date.now()): Date {
  const t = typeof msOrIsoOrDate === "number"
    ? msOrIsoOrDate
    : typeof msOrIsoOrDate === "string"
    ? Date.parse(msOrIsoOrDate)
    : msOrIsoOrDate.getTime();
  return new Date(t + KST_OFFSET_MS);
}

/**
 * KST 기준 ISO 형태의 날짜-시간 문자열("YYYY-MM-DDTHH:mm:ss.sssZ")을 반환한다.
 */
export function toKstIso(msOrIsoOrDate: number | string | Date = Date.now()): string {
  const d = toKstDate(msOrIsoOrDate);
  return Number.isFinite(d.getTime()) ? d.toISOString() : "";
}

/**
 * KST 기준 시:분 ("HH:mm KST") 반환
 */
export function kstClockNow(ms = Date.now()): string {
  const d = toKstDate(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mi} KST`;
}

/**
 * KST 기준 월.일 시:분 ("MM.DD HH:mm KST") 반환
 */
export function kstDateNow(ms = Date.now()): string {
  const d = toKstDate(ms);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mm}.${dd} ${hh}:${mi} KST`;
}

/**
 * KST 기준 전체 일시 ("YYYY-MM-DD HH:mm:ss KST") 반환
 */
export function kstFullNow(ms = Date.now()): string {
  const d = toKstDate(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} KST`;
}

/**
 * ISO 또는 밀리초 시각을 KST 시:분 ("HH:mm") 으로 포맷팅한다.
 */
export function formatKstClock(msOrIso: number | string): string {
  const iso = toKstIso(msOrIso);
  return iso ? iso.slice(11, 16) : "";
}

/**
 * ISO 또는 밀리초 시각을 KST "MM.DD HH:mm" 으로 포맷팅한다.
 */
export function formatKstStamp(msOrIso: number | string): string {
  const iso = toKstIso(msOrIso);
  if (!iso) return String(msOrIso).slice(0, 16);
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)} ${iso.slice(11, 16)}`;
}

/**
 * ISO 또는 밀리초 시각을 KST "YYYY-MM-DD HH:mm:ss" 으로 포맷팅한다.
 */
export function formatKstTime(msOrIso: number | string): string {
  const iso = toKstIso(msOrIso);
  return iso ? iso.slice(0, 19).replace("T", " ") : "";
}

/**
 * 엑셀·구글 시트가 =, +, -, @, \t, \r 로 시작하는 칸을 수식(Formula Injection)으로 실행하지 않게 방어한다.
 */
export function csvCell(value: unknown): string {
  let s = String(value ?? "");
  if (
    typeof value === "string" && /^[=+\-@\t\r]/.test(s) &&
    !/^[+-]?\d+(?:\.\d+)?$/.test(s)
  ) {
    s = "'" + s;
  }
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}


