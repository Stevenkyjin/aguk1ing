// 2026.12.03 Ver. 2.4.34
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// excel.ts — 게스트 후원 엑셀 (SQLite 저장, 별도 HTTP 엔드포인트).
//
// 저장 구조
//   excel_items : 채널·이름별 현재 합계 (기존 표, 그대로 유지)
//   excel_logs  : 모든 변동 기록 (추가/차감/삭제/초기화/이전누적). 일자·기간 조회의 기준.
//
// 방송일은 한국시간 06:00 에 바뀐다. (새벽 방송이 두 날짜로 쪼개지지 않게)
// 기간 합계는 추가·차감만 센다. 삭제·초기화는 "정산"이라 기간 합계에서 빼지 않는다.
// 기록을 쌓기 전의 합계는 처음 한 번 "이전누적"으로 옮겨지고, "전체" 기간에만 포함된다.
// "정산 이후" 기간은 마지막 초기화(되돌리지 않은 것) 뒤의 기록만 센다.
// 채팅·화면의 이모지는 이름으로 계산해 고정한다. (같은 이름 = 항상 같은 이모지)
// 관리 화면에서 게스트별로 직접 지정할 수 있다. (excel_emojis 표, 지정이 우선)
//
// 매일 06시 자동 비우기 (Ver. 0.7.0, excel_settings 표)
//   현재 표를 방송일이 바뀔 때(한국시간 06:00) 비운다. 그래서 현재 표 = "오늘" 게스트별 합계가 된다.
//   (예전에는 직접 비우기 전까지 전날 금액이 남아서 두 표가 달랐다)
//   크론 없이, 06시가 지난 뒤 첫 요청(Nightbot 명령·화면·타이머)이 비운다. 기록에는 06:00 "초기화"(자동)로 남고,
//   다른 초기화처럼 되돌릴 수 있다. 여러 요청이 동시에 와도 DB 가 한 요청에만 맡긴다. (reset_batch)
//   처음 보는 채널과 스위치를 켠 날은 비우지 않는다. (올리자마자 방송 중에 지워지지 않게) 채널마다 끌 수 있다.
//
// 채팅 목록 (Ver. 0.7.1)
//   이름마다 이모지가 앞에 붙어 구분이 되므로 쉼표 없이 띄어쓰기로만 잇는다.
//   "🍒 수혁 162.9 🐻 행배 29.5 🥕 국고 10" (이름에는 띄어쓰기가 없어서 헷갈리지 않는다)
//   엑셀 타이머도 "!엑셀"과 같은 주소(q= 빈 값)를 불러서 문구가 똑같다. (예전에는 q=오늘 이라 달랐다)
//   Ver. 0.7.2: 예전 타이머 주소(q=오늘)로 와도 타이머면 "!엑셀"과 같게 답한다. (Nightbot 에 다시 적용하지 않아도 됨)
//   채팅에서 사람이 친 "!엑셀 오늘"은 그대로 오늘 합계(머리말 포함)다. 타이머 판별은 core.ts isNightbotTimer.
//
// Ver. 0.7.4
//   !엑셀 (= 엑셀 타이머) 끝에 합계: "🍒 수혁 162.9 🐻 행배 29.5 🥕 국고 10 · 합계 202.4" (국고 포함)
//     길면 뒤쪽 이름부터 줄이고 "외 N명"을 붙인다. 합계는 늘 남긴다.
//   !엑셀 추가·차감 답: "🍒 수혁 +12 (현재 174.9)" / "🍒 수혁 -3 (현재 171.9)"
//   !엑셀 오프 / !엑셀 온 : 이 채널 엑셀봇 점검모드 ON / OFF (방장·모더레이터·레귤러). core.ts 점검 상태의 excel 목록.
//     답: "🚧 엑셀봇 점검모드 ON (!엑셀 온 으로 해제)" / "✅ 엑셀봇 점검모드 OFF" (Ver. 0.7.5)
//     꺼져 있으면 Nightbot 명령에 "🚧 엑셀봇 점검중입니다." 로만 답하고, 엑셀 타이머는 빈 답(채팅에 안 나옴).
//     Nightbot 의 엑셀 타이머는 메인 val 의 1분 크론(timers.ts)이 끈다. 모든 기능 점검 때도 같다.
//     관리 화면(엑셀 /admin)에서 보낸 명령은 꺼져 있어도 그대로 된다.
//
// 텔레그램 "관리 변경" 알림 (Ver. 0.7.3, notify.ts notifyEvent)
//   엑셀 전체 초기화(채팅·관리 화면, 06시 자동 비우기는 빼고) · 되돌리기 · 이름 변경을 누가 했는지 알린다.
//   초기화는 지우기 전 목록을 함께 적는다. 텔레그램 토큰이 없으면 저장소도 부르지 않는다. (테스트는 메모리 DB 그대로)
//
// 되돌리기 (Ver. 0.7.0)
//   되돌릴 기록 뒤에 같은 이름의 삭제·초기화(되돌리지 않은 것)가 있으면, 현재 표는 그대로 두고 기록만 되돌린다.
//   (예전에는 초기화 뒤 새로 쌓인 금액에서 빼서, 어제 기록을 되돌리면 오늘 금액이 깎였다)
//
// 공개 명령과 타이머는 선택한 채널의 전용 키와 사용 허용 상태를 먼저 확인한다.
// 관리자 화면의 명령은 로그인과 별도의 관리자 요청 검사를 거친다.
import { getBlobStore, getSqliteClient } from "./storage.ts";
import { authorizeChannelAccess } from "./channel_access.ts";
import { COPYRIGHT_NOTICE } from "./integrity.ts";
import { renderExcelPage } from "./excel_ui.ts";
import { countRun } from "./usage.ts";
import {
  actorFact,
  briefly,
  channelTag,
  notifyEvent,
  recordSecurityIncident,
  telegramReady,
  type TgBody,
} from "./notify.ts";
import {
  csvCell,
  EXCEL_TABLES,
  formatKstClock,
  formatKstTime,
  isSafeChannelName,
  isSafeItemName,
  nightbotRequestKind,
  normalizeChannel,
  ownValue,
  PRIMARY_CHANNEL,
  toNfc,
} from "./shared.ts";
import {
  type BlobStore,
  botToggleWord,
  broadcastDay,
  canEditFromNightbot,
  canToggleFromNightbot,
  checkChannelKey,
  checkExcelApiKey,
  getAuthenticatedAdminUser,
  getMaintenanceState,
  getValidatedChannel,
  isExcelOff,
  isNightbotTimer,
  jsonResponse,
  lastResetBoundary,
  LockBusyError,
  maskSensitive,
  nightbotUserName,
  NO_FRAME_HEADERS,
  sameOrigin,
  setMaintenance,
  textResponse,
  withLedgerGuard,
} from "./core.ts";

// 데이터베이스. 테스트에서만 메모리 DB 로 바꾼다. (useExcelDbForTest)
// deno-lint-ignore no-explicit-any
let testSqlite: any = null;
let testBlob: BlobStore | null = null;
// deno-lint-ignore no-explicit-any
export function useExcelDbForTest(db: any, blob: BlobStore): void {
  testSqlite = db;
  testBlob = blob;
  tablesReady = null;
  aliasChannels.clear();
  dailyChecked.clear();
  migratedChannels.clear();
}

// deno-lint-ignore no-explicit-any
async function excelSqlite(): Promise<any> {
  if (testSqlite) return testSqlite;
  return await getSqliteClient();
}

const [TABLE, LOG_TABLE, EMOJI_TABLE, SETTINGS_TABLE] = EXCEL_TABLES; // 채널별 설정 (매일 06시 자동 비우기)
// 기본 채널 (shared.ts 한 곳에서 정한다. PRIMARY_CHANNEL 환경 변수가 있으면 그 값)
const DEFAULT_CHANNEL = PRIMARY_CHANNEL;
const DECIMAL_PLACES = 6;
const SCALE = 1_000_000;
const NIGHTBOT_MAX = 390;

const EMOJIS = [
  "🍎",
  "🍏",
  "🍓",
  "🍒",
  "🍋",
  "🧅",
  "🥔",
  "🧄",
  "🌽",
  "🥕",
  "👑",
  "💎",
  "⚔️",
  "🐉",
  "🔥",
  "🦁",
  "🐯",
  "🐺",
  "🦊",
  "🐻",
  "🎲",
  "⭐",
  "✨",
  "💫",
  "🌈",
  "🎯",
  "🏆",
  "🎮",
  "🎁",
  "🚀",
  "📦",
  "🔹",
  "🎉",
  "✅",
];

type Item = { name: string; qty: number };

type Command =
  | {
    command: "추가" | "차감";
    name?: string;
    amount: number;
    memo: string;
    badAmount?: string;
    badName?: string;
  }
  | { command: "삭제"; name?: string }
  | { command: "초기화" }
  | { command: "unknown" };

type Source = "nightbot" | "admin" | "migration" | "auto";

function round6(value: number): number {
  return Math.round((value + Number.EPSILON) * SCALE) / SCALE;
}

function formatQty(value: number): string {
  const safe = Number.isFinite(value) ? round6(value) : 0;
  return safe.toFixed(DECIMAL_PLACES).replace(/\.?0+$/, "") || "0";
}

// 한 번에 넣을 수 있는 최대 금액. (소수 6자리까지 정확히 담을 수 있는 범위)
const MAX_AMOUNT = 1_000_000_000;

// 올바른 금액이면 숫자, 아니면 null. (0, 너무 작은 소수, 너무 큰 값은 null)
// Number("0x10")·Number("1e3")처럼 10진수가 아닌 표기도 숫자로 읽으므로,
// stack.ts 와 같은 10진수 모양인지 먼저 확인한다.
export function parseAmount(raw: string | undefined): number | null {
  const text = String(raw ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const value = round6(Number(text));
  return Number.isFinite(value) && value > 0 && value <= MAX_AMOUNT
    ? value
    : null;
}

// 이름 → 고정 이모지. excel_ui.ts 의 emoji() 와 같은 계산이라 화면과 채팅이 같다.
function nameEmoji(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return EMOJIS[h % EMOJIS.length];
}

type EmojiMap = Record<string, string>;

async function getEmojiMap(channel: string): Promise<EmojiMap> {
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT name, emoji FROM ${EMOJI_TABLE} WHERE channel = ?`,
    args: [channel],
  });
  // 프로토타입 없는 객체: 게스트 이름이 "constructor" 여도 함수가 나오지 않게 (1.3.0)
  const map: EmojiMap = Object.create(null);
  for (const r of readRows(result)) {
    if (r.name && r.emoji) map[String(r.name)] = String(r.emoji);
  }
  return map;
}

function emojiOf(map: EmojiMap, name: string): string {
  return ownValue(map, name) || nameEmoji(name);
}

// 빈 값이면 지정을 지우고 자동 이모지로 돌아간다.
async function setGuestEmoji(
  channel: string,
  rawName: unknown,
  rawEmoji: unknown,
): Promise<{ ok: boolean; message: string }> {
  const name = toNfc(String(rawName ?? "").trim());
  const emoji = toNfc(String(rawEmoji ?? "").trim());
  if (!name) return { ok: false, message: "이름이 필요합니다." };
  const sqlite = await excelSqlite();
  if (!emoji) {
    await sqlite.execute({
      sql: `DELETE FROM ${EMOJI_TABLE} WHERE channel = ? AND name = ?`,
      args: [channel, name],
    });
    return {
      ok: true,
      message: `${name} 이모지를 자동(${nameEmoji(name)})으로 되돌렸습니다.`,
    };
  }
  if (/\s|[<>&"'\\]/.test(emoji) || [...emoji].length > 8) {
    return {
      ok: false,
      message: "이모지는 띄어쓰기 없이 짧게(8자 이내) 입력해주세요.",
    };
  }
  await sqlite.execute({
    sql: `INSERT INTO ${EMOJI_TABLE} (channel, name, emoji) VALUES (?, ?, ?)
          ON CONFLICT(channel, name) DO UPDATE SET emoji = excluded.emoji`,
    args: [channel, name, emoji],
  });
  return { ok: true, message: `${name} 이모지를 ${emoji}(으)로 바꿨습니다.` };
}

function readResultValue(result: any, row: any, column: string): unknown {
  if (row && typeof row === "object" && !Array.isArray(row) && column in row) {
    return row[column];
  }

  const columns = Array.isArray(result.columns) ? result.columns : [];
  const index = columns.findIndex(
    (item: unknown) => String(item).toLowerCase() === column.toLowerCase(),
  );

  return index >= 0 && row ? row[index] : undefined;
}

// 결과 행을 { 컬럼: 값 } 객체 배열로 바꾼다.
function readRows(result: any): Record<string, unknown>[] {
  const columns: string[] = Array.isArray(result?.columns)
    ? result.columns.map(String)
    : [];
  return (result?.rows || []).map((row: any) => {
    if (row && typeof row === "object" && !Array.isArray(row)) return row;
    const out: Record<string, unknown> = {};
    columns.forEach((c, i) => (out[c] = row?.[i]));
    return out;
  });
}

const num = (v: unknown) => round6(Number(v) || 0);

// ── 방송일 / 기간 ────────────────────────────────────────────

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function addDays(day: string, n: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekStart(day: string): string {
  const dow = new Date(day + "T00:00:00Z").getUTCDay(); // 0=일
  return addDays(day, -((dow + 6) % 7)); // 월요일 시작
}

function monthStart(day: string): string {
  return day.slice(0, 8) + "01";
}

function shortDay(day: string): string {
  return day.slice(5).replace("-", ".");
}

// afterId 가 있으면 날짜 대신 "그 기록 번호 뒤" 로 거른다. (정산 이후)
type Range = {
  from: string | null;
  to: string | null;
  label: string;
  afterId?: number | null;
};

const PERIOD_NAMES = [
  "오늘",
  "어제",
  "이번주",
  "지난주",
  "이번달",
  "지난달",
  "정산이후",
  "전체",
] as const;
type PeriodName = typeof PERIOD_NAMES[number];

function isPeriodName(value: string): value is PeriodName {
  return (PERIOD_NAMES as readonly string[]).includes(value);
}

function periodRange(
  period: Exclude<PeriodName, "정산이후">,
  today = broadcastDay(),
): Range {
  switch (period) {
    case "오늘":
      return { from: today, to: today, label: `오늘(${shortDay(today)})` };
    case "어제": {
      const d = addDays(today, -1);
      return { from: d, to: d, label: `어제(${shortDay(d)})` };
    }
    case "이번주": {
      const from = weekStart(today);
      return {
        from,
        to: today,
        label: `이번 주(${shortDay(from)}~${shortDay(today)})`,
      };
    }
    case "지난주": {
      const to = addDays(weekStart(today), -1);
      const from = addDays(to, -6);
      return { from, to, label: `지난주(${shortDay(from)}~${shortDay(to)})` };
    }
    case "이번달": {
      const from = monthStart(today);
      return {
        from,
        to: today,
        label: `이번 달(${shortDay(from)}~${shortDay(today)})`,
      };
    }
    case "지난달": {
      const to = addDays(monthStart(today), -1);
      const from = monthStart(to);
      return { from, to, label: `지난달(${shortDay(from)}~${shortDay(to)})` };
    }
    default:
      return { from: null, to: null, label: "전체" };
  }
}

// 마지막 정산(초기화) 뒤 기록. 정산한 적이 없으면 전체와 같다.
async function settlementRange(
  channel: string,
  today = broadcastDay(),
): Promise<Range> {
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT MAX(id) AS id, MAX(day) AS day, MAX(at) AS at
          FROM ${LOG_TABLE}
          WHERE channel = ? AND kind = '초기화' AND undone = 0`,
    args: [channel],
  });
  const r = readRows(result)[0] || {};
  const id = Number(r.id) || 0;
  if (!id) {
    return {
      ...periodRange("전체", today),
      label: "정산 이후(정산 기록 없음 · 전체)",
    };
  }
  const day = String(r.day);
  return {
    from: day,
    to: today,
    afterId: id,
    label: `정산 이후(${shortDay(day)} ${kstClock(String(r.at))}~)`,
  };
}

async function resolvePeriod(
  channel: string,
  period: PeriodName,
  today = broadcastDay(),
): Promise<Range> {
  return period === "정산이후"
    ? await settlementRange(channel, today)
    : periodRange(period, today);
}

const kstClock = formatKstClock;

function customRange(from: string, to: string): Range {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return {
    from: a,
    to: b,
    label: a === b ? shortDay(a) : `${shortDay(a)}~${shortDay(b)}`,
  };
}

// "2026-09-26", "2026.9.26", "09-26", "9/26", "9.26" → YYYY-MM-DD
function parseDayText(text: string, today = broadcastDay()): string | null {
  const m = text.trim().match(
    /^(?:(\d{4})[-./])?(\d{1,2})[-./](\d{1,2})$/,
  );
  if (!m) return null;
  const year = m[1] || today.slice(0, 4);
  const day = `${year}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return isDay(day) ? day : null;
}

// ── 테이블 ───────────────────────────────────────────────────

let tablesReady: Promise<void> | null = null;

// ops.ts(백업 복원)도 이 함수로 엑셀 표를 준비한다.
export function ensureExcelTables(): Promise<void> {
  return ensureTable();
}

function ensureTable(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      const sqlite = await excelSqlite();
      await sqlite.execute(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (
          channel TEXT NOT NULL,
          name TEXT NOT NULL,
          qty REAL NOT NULL DEFAULT 0,
          PRIMARY KEY (channel, name)
        )`,
      );
      await sqlite.execute(
        `CREATE TABLE IF NOT EXISTS ${LOG_TABLE} (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel TEXT NOT NULL,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          delta REAL NOT NULL,
          after REAL,
          day TEXT NOT NULL,
          at TEXT NOT NULL,
          source TEXT,
          batch TEXT,
          undone INTEGER NOT NULL DEFAULT 0,
          actor TEXT,
          memo TEXT
        )`,
      );
      // 0.1.0 에서 만든 표에는 actor·memo 칸이 없어서 추가한다. (이미 있으면 무시)
      for (const col of ["actor", "memo"]) {
        try {
          await sqlite.execute(
            `ALTER TABLE ${LOG_TABLE} ADD COLUMN ${col} TEXT`,
          );
        } catch {
          // duplicate column
        }
      }
      await sqlite.execute(
        `CREATE TABLE IF NOT EXISTS ${EMOJI_TABLE} (
          channel TEXT NOT NULL,
          name TEXT NOT NULL,
          emoji TEXT NOT NULL,
          PRIMARY KEY (channel, name)
        )`,
      );
      await sqlite.execute(
        `CREATE INDEX IF NOT EXISTS ${LOG_TABLE}_channel_day
          ON ${LOG_TABLE} (channel, day)`,
      );
      // auto_reset: 매일 06시 비우기 (1 = 켬). last_reset_day: 마지막으로 비운(또는 비우지 않기로 한) 방송일
      // reset_batch: 그날 비우기를 맡은 요청의 표시 (동시에 온 요청 중 하나만 비운다)
      await sqlite.execute(
        `CREATE TABLE IF NOT EXISTS ${SETTINGS_TABLE} (
          channel TEXT PRIMARY KEY,
          auto_reset INTEGER NOT NULL DEFAULT 1,
          last_reset_day TEXT,
          reset_batch TEXT
        )`,
      );
    })().catch((error) => {
      tablesReady = null;
      throw error;
    });
  }
  return tablesReady;
}

async function getItems(channel: string): Promise<Item[]> {
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT name, qty
          FROM ${TABLE}
          WHERE channel = ?
          ORDER BY CASE WHEN name = '국고' THEN 1 ELSE 0 END ASC,
                   rowid ASC`,
    args: [channel],
  });

  return (result.rows || [])
    .map((row: any) => ({
      name: String(readResultValue(result, row, "name") ?? "").trim(),
      qty: round6(Number(readResultValue(result, row, "qty")) || 0),
    }))
    .filter((item: Item) => item.name !== "");
}

async function getQty(channel: string, name: string): Promise<number | null> {
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT qty FROM ${TABLE} WHERE channel = ? AND name = ?`,
    args: [channel, name],
  });
  return result.rows?.length
    ? round6(Number(readResultValue(result, result.rows[0], "qty")) || 0)
    : null;
}

// 채널의 여러 이름 수량을 한 번에 읽는다. (되돌리기 안내 문구용)
async function qtyMap(
  channel: string,
  names: string[],
): Promise<[string, number][]> {
  const uniq = [...new Set(names.filter((n) => n))];
  if (!uniq.length) return [];
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT name, qty FROM ${TABLE} WHERE channel = ? AND name IN (${
      uniq.map(() => "?").join(",")
    })`,
    args: [channel, ...uniq],
  });
  return readRows(result).map((
    r,
  ) => [String(r.name), round6(Number(r.qty) || 0)]);
}

// ── 변경 (항상 트랜잭션 하나로) ────────────────────────────────
//
// 합계를 바꾸는 문장과 기록을 남기는 문장을 sqlite.batch(…, "write") 한 번에 보낸다.
// 그래서 중간에 실패하면 둘 다 취소되고(합계와 기록이 어긋나지 않음),
// 동시에 들어온 명령도 데이터베이스가 한 줄로 세워서 처리한다. (읽고-계산하고-쓰는 사이에 끼어들 수 없음)
// 합계 계산은 JavaScript 가 아니라 SQL 안에서 한다. (qty = qty + ?)
//
// 국고는 목록 맨 뒤에 보여야 하는데, getItems 가 ORDER BY 로 이미 맨 뒤에 둔다.

type Stmt = { sql: string; args: unknown[] };
type Kind = "추가" | "차감" | "삭제" | "초기화" | "이전누적" | "이름변경";
type Actor = { source: Source; actor?: string | null; memo?: string | null };

async function runWrite(stmts: Stmt[]): Promise<any[]> {
  const sqlite = await excelSqlite();
  // deno-lint-ignore no-explicit-any
  return await withLedgerGuard(
    await excelBlob(),
    () => sqlite.batch(stmts, "write"),
  );
}

function stamp(now = Date.now()) {
  return { day: broadcastDay(now), at: new Date(now).toISOString() };
}

function clip100(value: string | null | undefined): string | null {
  return value ? value.slice(0, 100) : null;
}

// 기록 한 줄 넣기. deltaSql / afterSql 은 excel_items 한 줄(현재 값)을 기준으로 계산하는 SQL 식이다.
// fromItem=true 이면 그 항목이 있을 때만 기록한다. (없는 항목을 차감·삭제하면 기록도 없음)
function logFromItem(
  channel: string,
  name: string,
  kind: Kind,
  deltaSql: string,
  afterSql: string,
  who: Actor,
  deltaArgs: unknown[] = [],
  afterArgs: unknown[] = [],
  extraWhere = "",
  extraArgs: unknown[] = [],
): Stmt {
  const { day, at } = stamp();
  return {
    sql: `INSERT INTO ${LOG_TABLE}
            (channel, name, kind, delta, after, day, at, source, batch, actor, memo)
          SELECT channel, name, ?, ROUND(${deltaSql}, 6), ${afterSql}, ?, ?, ?, NULL, ?, ?
          FROM ${TABLE} WHERE channel = ? AND name = ?${extraWhere}`,
    args: [
      kind,
      ...deltaArgs,
      ...afterArgs,
      day,
      at,
      who.source,
      clip100(who.actor),
      clip100(who.memo),
      channel,
      name,
      ...extraArgs,
    ],
  };
}

function selectQty(channel: string, name: string): Stmt {
  return {
    sql: `SELECT qty FROM ${TABLE} WHERE channel = ? AND name = ?`,
    args: [channel, name],
  };
}

function qtyFrom(result: any): number | null {
  return result?.rows?.length
    ? round6(Number(readResultValue(result, result.rows[0], "qty")) || 0)
    : null;
}

// 없는 이름이면 새로 만들고, 있으면 더한다. 두 문장 중 하나만 실제로 바뀐다.
function addStmts(
  channel: string,
  name: string,
  amount: number,
  guard = "",
  guardArgs: unknown[] = [],
): Stmt[] {
  return [
    {
      sql: `UPDATE ${TABLE} SET qty = ROUND(qty + ?, 6)
            WHERE channel = ? AND name = ?${guard}`,
      args: [amount, channel, name, ...guardArgs],
    },
    {
      sql: `INSERT INTO ${TABLE} (channel, name, qty)
            SELECT ?, ?, ROUND(?, 6)
            WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} WHERE channel = ? AND name = ?)${guard}`,
      args: [channel, name, amount, channel, name, ...guardArgs],
    },
  ];
}

// 추가: 합계를 더하고 "추가" 기록. 반환값은 더한 뒤 합계.
async function addWithLog(
  channel: string,
  name: string,
  amount: number,
  who: Actor,
): Promise<number> {
  const results = await runWrite([
    ...addStmts(channel, name, amount),
    logFromItem(channel, name, "추가", "?", "qty", who, [amount]),
    selectQty(channel, name),
  ]);
  return qtyFrom(results[results.length - 1]) ?? round6(amount);
}

// 차감: 0 아래로는 내려가지 않는다. 실제로 바뀐 만큼만 기록한다.
// 반환값은 차감한 뒤 합계. 항목이 없으면 null.
async function subtractWithLog(
  channel: string,
  name: string,
  amount: number,
  who: Actor,
): Promise<number | null> {
  const next = "MAX(0, ROUND(qty - ?, 6))";
  const results = await runWrite([
    // 바꾸기 전에 기록한다. (qty 가 아직 이전 값일 때 변동량을 계산해야 해서)
    logFromItem(
      channel,
      name,
      "차감",
      `${next} - qty`,
      next,
      who,
      [amount],
      [amount],
      ` AND ${next} <> qty`,
      [amount],
    ),
    {
      sql: `UPDATE ${TABLE} SET qty = ${next} WHERE channel = ? AND name = ?`,
      args: [amount, channel, name],
    },
    selectQty(channel, name),
  ]);
  return qtyFrom(results[results.length - 1]);
}

// 삭제: 현재 표에서 지운다. (기록은 남으므로 기간 조회는 그대로)
// 반환값: 지운 항목이 있었는지
async function deleteWithLog(
  channel: string,
  name: string,
  who: Actor,
): Promise<boolean> {
  const results = await runWrite([
    selectQty(channel, name),
    logFromItem(channel, name, "삭제", "-qty", "NULL", { ...who, memo: null }),
    {
      sql: `DELETE FROM ${TABLE} WHERE channel = ? AND name = ?`,
      args: [channel, name],
    },
  ]);
  return qtyFrom(results[0]) !== null;
}

// 초기화: 현재 표를 모두 비운다. 같은 batch 값으로 묶어서 한 번에 되돌릴 수 있게 한다.
async function resetWithLog(channel: string, who: Actor): Promise<void> {
  const { day, at } = stamp();
  await runWrite([
    {
      sql: `INSERT INTO ${LOG_TABLE}
              (channel, name, kind, delta, after, day, at, source, batch, actor, memo)
            SELECT channel, name, '초기화', ROUND(-qty, 6), NULL, ?, ?, ?, ?, ?, NULL
            FROM ${TABLE}
            WHERE channel = ? AND TRIM(name) <> ''
            ORDER BY CASE WHEN name = '국고' THEN 1 ELSE 0 END ASC, rowid ASC`,
      args: [
        day,
        at,
        who.source,
        crypto.randomUUID(),
        clip100(who.actor),
        channel,
      ],
    },
    { sql: `DELETE FROM ${TABLE} WHERE channel = ?`, args: [channel] },
  ]);
}

// ── 매일 06시 자동 비우기 ──────────────────────────────────────
// 같은 프로세스에서 같은 방송일에 다시 확인하지 않는다. (요청마다 DB 쓰기를 하지 않게)
const dailyChecked = new Map<string, string>();

// 방송일이 바뀌었으면 현재 표를 비운다. 한 트랜잭션:
//   1) 처음 보는 채널은 "오늘은 비운 것"으로 만든다 (올린 직후 방송 중에 지워지지 않게)
//   2) 켜져 있고 오늘 아직 안 비웠으면 이 요청이 맡는다 (reset_batch = 이 요청의 표시)
//   3) 맡은 요청만 기록을 남기고 비운다. 기록 시각은 그날 06:00, 출처는 자동.
export async function dailyResetExcel(
  channel: string,
  now = Date.now(),
): Promise<void> {
  const today = broadcastDay(now);
  if (dailyChecked.get(channel) === today) return;
  const batch = crypto.randomUUID();
  const at = new Date(lastResetBoundary(now)).toISOString();
  const mine =
    `EXISTS (SELECT 1 FROM ${SETTINGS_TABLE} WHERE channel = ? AND reset_batch = ?)`;
  await runWrite([
    {
      sql:
        `INSERT OR IGNORE INTO ${SETTINGS_TABLE} (channel, auto_reset, last_reset_day) VALUES (?, 1, ?)`,
      args: [channel, today],
    },
    {
      sql: `UPDATE ${SETTINGS_TABLE} SET last_reset_day = ?, reset_batch = ?
            WHERE channel = ? AND auto_reset = 1 AND COALESCE(last_reset_day, '') < ?`,
      args: [today, batch, channel, today],
    },
    {
      sql: `INSERT INTO ${LOG_TABLE}
              (channel, name, kind, delta, after, day, at, source, batch, actor, memo)
            SELECT channel, name, '초기화', ROUND(-qty, 6), NULL, ?, ?, 'auto', ?, '06시', NULL
            FROM ${TABLE}
            WHERE channel = ? AND TRIM(name) <> '' AND ${mine}
            ORDER BY CASE WHEN name = '국고' THEN 1 ELSE 0 END ASC, rowid ASC`,
      args: [today, at, batch, channel, channel, batch],
    },
    {
      sql: `DELETE FROM ${TABLE} WHERE channel = ? AND ${mine}`,
      args: [channel, channel, batch],
    },
  ]);
  dailyChecked.set(channel, today);
}

async function getAutoReset(channel: string): Promise<boolean> {
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT auto_reset FROM ${SETTINGS_TABLE} WHERE channel = ?`,
    args: [channel],
  });
  const row = readRows(result)[0];
  return row ? Number(row.auto_reset) === 1 : true;
}

// 켜는 날은 비우지 않는다. (다음 06시부터) 오늘 것을 비우려면 "현재 표 비우기"
export async function setExcelAutoReset(
  channel: string,
  on: boolean,
): Promise<void> {
  await runWrite([
    {
      sql:
        `INSERT INTO ${SETTINGS_TABLE} (channel, auto_reset, last_reset_day) VALUES (?, ?, ?)
            ON CONFLICT(channel) DO UPDATE SET
              auto_reset = excluded.auto_reset,
              last_reset_day = CASE WHEN excluded.auto_reset = 1
                THEN excluded.last_reset_day ELSE ${SETTINGS_TABLE}.last_reset_day END`,
      args: [channel, on ? 1 : 0, broadcastDay()],
    },
  ]);
}

// 기록을 쌓기 전 합계를 "이전누적"으로 한 번 옮긴다. (전체 기간에만 포함)
// "이 채널 기록이 하나도 없을 때만" 조건을 같은 문장 안에서 확인하므로
// 첫 요청 두 개가 동시에 와도 두 번 옮겨지지 않는다.
const migratedChannels = new Set<string>();

async function ensureMigrated(channel: string): Promise<void> {
  if (migratedChannels.has(channel)) return;
  const { day, at } = stamp();
  await runWrite([
    {
      sql: `INSERT INTO ${LOG_TABLE}
              (channel, name, kind, delta, after, day, at, source, batch, actor, memo)
            SELECT channel, name, '이전누적', ROUND(qty, 6), ROUND(qty, 6), ?, ?, 'migration', NULL, NULL, NULL
            FROM ${TABLE}
            WHERE channel = ? AND qty > 0 AND TRIM(name) <> ''
              AND NOT EXISTS (SELECT 1 FROM ${LOG_TABLE} WHERE channel = ?)
            ORDER BY rowid ASC`,
      args: [day, at, channel, channel],
    },
  ]);
  migratedChannels.add(channel);
}

// ── 통계 ──────────────────────────────────────────────────────

type Filter = { range: Range; name?: string | null };

// 기간 합계에 들어가는 기록 조건. 전체 기간이면 이전누적도 포함한다.
function periodWhere(channel: string, f: Filter) {
  const args: unknown[] = [channel];
  let sql = `channel = ? AND undone = 0 AND `;
  if (f.range.afterId) {
    sql += `kind IN ('추가','차감') AND id > ?`;
    args.push(f.range.afterId);
  } else if (f.range.from && f.range.to) {
    sql += `kind IN ('추가','차감') AND day BETWEEN ? AND ?`;
    args.push(f.range.from, f.range.to);
  } else {
    sql += `kind IN ('추가','차감','이전누적')`;
  }
  if (f.name) {
    sql += ` AND name = ?`;
    args.push(f.name);
  }
  return { sql, args };
}

type NameStat = {
  name: string;
  total: number;
  count: number;
  days: number;
  first: string | null;
  last: string | null;
};
type DayStat = { day: string; total: number; count: number };

async function getNameStats(channel: string, f: Filter): Promise<NameStat[]> {
  const sqlite = await excelSqlite();
  const w = periodWhere(channel, f);
  const result: any = await sqlite.execute({
    sql: `SELECT name,
            ROUND(SUM(delta), 6) AS total,
            SUM(CASE WHEN kind = '추가' THEN 1 ELSE 0 END) AS cnt,
            COUNT(DISTINCT CASE WHEN kind != '이전누적' THEN day END) AS days,
            MIN(CASE WHEN kind != '이전누적' THEN at END) AS first_at,
            MAX(CASE WHEN kind != '이전누적' THEN at END) AS last_at
          FROM ${LOG_TABLE}
          WHERE ${w.sql}
          GROUP BY name
          ORDER BY total DESC, name ASC`,
    args: w.args,
  });
  return readRows(result).map((r) => ({
    name: String(r.name ?? ""),
    total: num(r.total),
    count: Number(r.cnt) || 0,
    days: Number(r.days) || 0,
    first: r.first_at ? String(r.first_at) : null,
    last: r.last_at ? String(r.last_at) : null,
  }));
}

async function getDayStats(channel: string, f: Filter): Promise<DayStat[]> {
  const sqlite = await excelSqlite();
  const w = periodWhere(channel, f);
  const result: any = await sqlite.execute({
    sql: `SELECT day,
            ROUND(SUM(delta), 6) AS total,
            SUM(CASE WHEN kind = '추가' THEN 1 ELSE 0 END) AS cnt
          FROM ${LOG_TABLE}
          WHERE ${w.sql} AND kind != '이전누적'
          GROUP BY day
          ORDER BY day ASC`,
    args: w.args,
  });
  return readRows(result).map((r) => ({
    day: String(r.day ?? ""),
    total: num(r.total),
    count: Number(r.cnt) || 0,
  }));
}

type Summary = {
  today: number;
  week: number;
  month: number;
  all: number;
  // 비교용: 어제 / 지난주 같은 기간 / 지난달 같은 기간
  prevDay: number;
  prevWeek: number;
  prevMonth: number;
};

function lastMonthSameSpan(today: string): [string, string] {
  const lastEnd = addDays(monthStart(today), -1);
  const lastStart = monthStart(lastEnd);
  const sameDay = addDays(lastStart, Number(today.slice(8)) - 1);
  return [lastStart, sameDay < lastEnd ? sameDay : lastEnd];
}

async function getSummary(
  channel: string,
  name?: string | null,
  today = broadcastDay(),
): Promise<Summary> {
  const [pmFrom, pmTo] = lastMonthSameSpan(today);
  const spans: [string, string][] = [
    [today, today],
    [weekStart(today), today],
    [monthStart(today), today],
    [addDays(today, -1), addDays(today, -1)],
    [addDays(weekStart(today), -7), addDays(today, -7)],
    [pmFrom, pmTo],
  ];
  const cols = [
    "today",
    "week",
    "month",
    "prev_day",
    "prev_week",
    "prev_month",
  ];
  const args: unknown[] = spans.flat();
  args.push(channel);
  let nameSql = "";
  if (name) {
    nameSql = " AND name = ?";
    args.push(name);
  }
  const sums = cols.map((c) =>
    `ROUND(SUM(CASE WHEN kind != '이전누적' AND day BETWEEN ? AND ? THEN delta ELSE 0 END), 6) AS ${c}`
  ).join(",\n            ");
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT
            ${sums},
            ROUND(SUM(delta), 6) AS total
          FROM ${LOG_TABLE}
          WHERE channel = ? AND undone = 0
            AND kind IN ('추가','차감','이전누적')${nameSql}`,
    args,
  });
  const r = readRows(result)[0] || {};
  return {
    today: num(r.today),
    week: num(r.week),
    month: num(r.month),
    all: num(r.total),
    prevDay: num(r.prev_day),
    prevWeek: num(r.prev_week),
    prevMonth: num(r.prev_month),
  };
}

// 이름이 현재 표나 기록에 있는지
async function knownName(channel: string, name: string): Promise<boolean> {
  if ((await getQty(channel, name)) !== null) return true;
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql:
      `SELECT 1 AS one FROM ${LOG_TABLE} WHERE channel = ? AND name = ? LIMIT 1`,
    args: [channel, name],
  });
  return !!result.rows?.length;
}

// ── 명령 처리 ─────────────────────────────────────────────────

// "추가 홍길동 12000 합방벌금" → 이름 홍길동, 금액 12000, 메모 "합방벌금"
// 금액을 생략하면 1, 금액 자리에 숫자 같지만 잘못된 값(1,000 / -5)이 오면 오류.
export function parseCommand(q: string): Command {
  const parts = q.trim().split(/\s+/);
  const command = parts[0] || "";

  if (command === "추가" || command === "차감") {
    const name = parts[1];
    // 스택 항목과 같은 기준 (100자 · 제어문자 · constructor 같은 예약어). 맞지 않으면 저장하지 않고 오류로 알린다.
    if (name && !isSafeItemName(toNfc(name))) {
      return { command, name, amount: 0, memo: "", badName: name };
    }
    const rest = parts.slice(2);
    if (rest[0] && /^\d+(?:\.\d+)?$/.test(rest[0])) {
      // "추가 홍길동 0" 처럼 숫자지만 쓸 수 없는 금액은 1로 바꾸지 않고 오류로 알린다.
      const amount = parseAmount(rest[0]);
      if (amount === null) {
        return {
          command,
          name: parts[1],
          amount: 0,
          memo: "",
          badAmount: rest[0],
        };
      }
      return {
        command,
        name: parts[1],
        amount,
        memo: rest.slice(1).join(" "),
      };
    }
    if (rest[0] && /^[+-]?[\d][\d,._+-]*$/.test(rest[0])) {
      return {
        command,
        name: parts[1],
        amount: 0,
        memo: "",
        badAmount: rest[0],
      };
    }
    return { command, name: parts[1], amount: 1, memo: rest.join(" ") };
  }

  if (command === "삭제") {
    return {
      command,
      name: parts[1],
    };
  }

  if (command === "초기화") {
    return { command };
  }

  return { command: "unknown" };
}

function clip(text: string): string {
  return text.length > NIGHTBOT_MAX
    ? text.slice(0, NIGHTBOT_MAX - 1) + "…"
    : text;
}

// 채팅용 목록: "🍒 수혁 162.9 🐻 행배 29.5". 이모지가 이름마다 앞에 붙어 구분되므로 쉼표는 쓰지 않는다.
function chatList(emojis: EmojiMap, rows: [string, number][]): string {
  return rows
    .map(([name, qty]) => `${emojiOf(emojis, name)} ${name} ${formatQty(qty)}`)
    .join(" ");
}

// "!엑셀" (= 엑셀 타이머): 현재 표 + 합계. 길면 뒤쪽 이름부터 빼고 "외 N명", 합계는 늘 남긴다.
async function listItemsText(channel: string): Promise<string> {
  const [items, emojis] = await Promise.all([
    getItems(channel),
    getEmojiMap(channel),
  ]);
  if (!items.length) return "✨ 아직 비어 있어요. 항목을 추가해 주세요!";
  const total = round6(items.reduce((sum, item) => sum + item.qty, 0));
  const tail = ` · 합계 ${formatQty(total)}`;
  const parts = items.map((item) => chatList(emojis, [[item.name, item.qty]]));
  let kept = parts.length;
  const text = (n: number) =>
    parts.slice(0, n).join(" ") +
    (n < parts.length ? ` 외 ${parts.length - n}명` : "") + tail;
  while (kept > 1 && text(kept).length > NIGHTBOT_MAX) kept--;
  return clip(text(kept));
}

// "!엑셀 이번달" → 📅 이번 달(09.01~09.26) 합계 25 · 🍎 홍길동 12 🍋 김철수 8
async function periodText(channel: string, range: Range): Promise<string> {
  const [stats, emojis] = await Promise.all([
    getNameStats(channel, { range }),
    getEmojiMap(channel),
  ]);
  const names = stats.filter((n) => n.total !== 0);
  if (!names.length) return `📅 ${range.label} 기록 없음`;
  const total = round6(names.reduce((s, n) => s + n.total, 0));
  const list = chatList(
    emojis,
    names.map((n): [string, number] => [n.name, n.total]),
  );
  return clip(`📅 ${range.label} 합계 ${formatQty(total)} · ${list}`);
}

// "!엑셀 홍길동" → 🍎 홍길동 · 현재 3 · 오늘 1 · 이번 주 2 · 이번 달 5 · 전체 12
async function nameText(
  channel: string,
  name: string,
  range?: Range,
): Promise<string> {
  const emoji = emojiOf(await getEmojiMap(channel), name);
  if (range) {
    const [stat] = await getNameStats(channel, { range, name });
    return stat
      ? `${emoji} ${name} · ${range.label} ${
        formatQty(stat.total)
      } (${stat.count}회)`
      : `${emoji} ${name} · ${range.label} 기록 없음`;
  }
  const [current, s] = await Promise.all([
    getQty(channel, name),
    getSummary(channel, name),
  ]);
  return clip(
    `${emoji} ${name} · 현재 ${formatQty(current ?? 0)} · 오늘 ${
      formatQty(s.today)
    }` +
      ` · 이번 주 ${formatQty(s.week)} · 이번 달 ${formatQty(s.month)} · 전체 ${
        formatQty(s.all)
      }`,
  );
}

// 타이머가 보낸 "오늘"은 "!엑셀"(빈 명령)로 바꾼다. 예전 엑셀 타이머 주소(q=오늘) 호환.
// 사람이 채팅에 친 "!엑셀 오늘"(Nightbot-User 헤더 있음)과 key 로 직접 부른 요청은 그대로 둔다.
export function timerQuery(req: Request, q: string): string {
  return isNightbotTimer(req) && q.replace(/\s+/g, "") === "오늘" ? "" : q;
}

// ── 엑셀봇 끄고 켜기 (!엑셀 오프 / !엑셀 온) ──
const EXCEL_MAINTENANCE_MESSAGE = "🚧 엑셀봇 점검중입니다.";

async function excelBlob() {
  if (testBlob) return testBlob;
  return await getBlobStore();
}

async function toggleExcelBot(
  channel: string,
  on: boolean,
  who: string | null,
): Promise<string> {
  const blob = await excelBlob();
  const ch = getValidatedChannel(channel) || channel;
  const st = await getMaintenanceState(blob);
  if (st.full) {
    return on
      ? "🚧 모든 기능 점검이 ON이라 관리 화면에서만 OFF 할 수 있어요."
      : "🚧 모든 기능 점검이 이미 ON이에요.";
  }
  if (st.excel.includes(ch) === !on) {
    return on
      ? "✅ 엑셀봇 점검모드가 이미 OFF예요."
      : "🚧 엑셀봇 점검모드가 이미 ON이에요.";
  }
  await setMaintenance(blob, "excel", !on, ch);
  await excelNotice(`엑셀봇 점검모드 ${on ? "OFF" : "ON"}`, {
    facts: [actorFact("chat", who), `채널 ${ch}`],
    lines: [
      on
        ? "!엑셀 이 다시 답해요."
        : "!엑셀 은 점검 안내만 답하고, 엑셀 타이머는 1분 안에 꺼져요.",
    ],
  });
  return on
    ? "✅ 엑셀봇 점검모드 OFF"
    : "🚧 엑셀봇 점검모드 ON (!엑셀 온 으로 해제)";
}

// 텔레그램 /excel · /today (tg_commands.ts, 메인 val 에서 불러 쓴다). 읽기만 한다.
//   list  = "!엑셀" 과 같은 문구 (현재 표 + 합계), today = "!엑셀 오늘" 과 같은 문구
// Nightbot 요청처럼 06시가 지났으면 먼저 비운다. (그래야 아침에 본 표가 어제 것이 아니다)
export async function excelChatText(
  channel: string,
  which: "list" | "today",
): Promise<string> {
  return withLedgerGuard(
    await excelBlob(),
    () => excelChatTextInner(channel, which),
  );
}

async function excelChatTextInner(
  channel: string,
  which: "list" | "today",
): Promise<string> {
  await ensureTable();
  await ensureMigrated(channel);
  await dailyResetExcel(channel).catch((err) =>
    console.error("엑셀 06시 비우기 실패:", maskSensitive(String(err)))
  );
  return which === "list"
    ? await listItemsText(channel)
    : await periodText(channel, await resolvePeriod(channel, "오늘"));
}

// 텔레그램 "관리 변경" 알림. 채팅 답장이 늦지 않게 최대 1.5초만 기다린다.
async function excelNotice(
  title: string,
  detail: TgBody,
  suffix?: string,
): Promise<void> {
  if (!telegramReady()) return;
  const blob = await excelBlob();
  await briefly(notifyEvent(blob, "admin", title, detail, { suffix }));
}

function excelWho(source: Source, actor: string | null): string {
  return source === "admin"
    ? actorFact("admin", actor)
    : actorFact("chat", actor);
}

const HELP_TEXT =
  "알 수 없는 명령어입니다. (추가/차감/삭제/초기화 · 오늘/어제/이번주/지난주/이번달/지난달/정산이후/전체 · 날짜 · 이름)";

async function handleCommand(
  channel: string,
  q: string,
  source: Source,
  actor: string | null = null,
): Promise<string> {
  if (!q.trim()) {
    return await listItemsText(channel);
  }

  await ensureMigrated(channel);
  const parsed = parseCommand(q);

  switch (parsed.command) {
    case "추가": {
      if (!parsed.name) return "사용법: 추가 이름(띄어쓰기 없이) 금액 [메모]";
      if (parsed.badName) {
        return "이름은 띄어쓰기 없이 100자 이내로 입력해주세요.";
      }
      if (parsed.badAmount) {
        return `금액은 0보다 큰 숫자로 입력해주세요. (예: 추가 ${parsed.name} 12000)`;
      }

      const qty = await addWithLog(channel, parsed.name, parsed.amount, {
        source,
        actor,
        memo: parsed.memo,
      });
      const emoji = emojiOf(await getEmojiMap(channel), parsed.name);
      return `${emoji} ${parsed.name} +${formatQty(parsed.amount)} (현재 ${
        formatQty(qty)
      })`;
    }

    case "차감": {
      if (!parsed.name) return "사용법: 차감 이름(띄어쓰기 없이) 금액 [메모]";
      if (parsed.badName) {
        return "이름은 띄어쓰기 없이 100자 이내로 입력해주세요.";
      }
      if (parsed.badAmount) {
        return `금액은 0보다 큰 숫자로 입력해주세요. (예: 차감 ${parsed.name} 12000)`;
      }

      const after = await subtractWithLog(channel, parsed.name, parsed.amount, {
        source,
        actor,
        memo: parsed.memo,
      });
      if (after === null) return `${parsed.name} 항목이 없습니다.`;
      const emoji = emojiOf(await getEmojiMap(channel), parsed.name);
      return `${emoji} ${parsed.name} -${formatQty(parsed.amount)} (현재 ${
        formatQty(after)
      })`;
    }

    case "삭제": {
      if (!parsed.name) return "사용법: 삭제 이름(띄어쓰기 없이)";
      const existed = await deleteWithLog(channel, parsed.name, {
        source,
        actor,
      });
      return existed
        ? `${parsed.name} 삭제됨`
        : `${parsed.name} 항목이 없습니다.`;
    }

    case "초기화": {
      // 알림에 적을 지우기 전 목록 (텔레그램이 켜져 있을 때만 읽는다)
      const before = telegramReady() ? await listItemsText(channel) : "";
      await resetWithLog(channel, { source, actor });
      await excelNotice("엑셀 전체 초기화", {
        facts: [excelWho(source, actor), channelTag(channel)],
        lines: [
          `지우기 전: ${before}`,
          "기록은 남아 있어서 관리 화면에서 되돌릴 수 있어요.",
        ],
      });
      return "전체 초기화 완료 (기록은 남아 있어 기간 조회는 그대로 됩니다)";
    }
  }

  // 조회 명령: 기간 / 날짜 / 이름 / 이름 + 기간
  const compact = q.replace(/\s+/g, "");
  if (isPeriodName(compact)) {
    return await periodText(channel, await resolvePeriod(channel, compact));
  }
  const day = parseDayText(q);
  if (day) return await periodText(channel, customRange(day, day));

  const parts = q.trim().split(/\s+/);
  const name = parts[0];
  const rest = parts.slice(1).join("");
  if (name && (await knownName(channel, name))) {
    if (!rest) return await nameText(channel, name);
    if (isPeriodName(rest)) {
      return await nameText(channel, name, await resolvePeriod(channel, rest));
    }
    const d = parseDayText(parts.slice(1).join(" "));
    if (d) return await nameText(channel, name, customRange(d, d));
  }

  return HELP_TEXT;
}

// ── 되돌리기 ──────────────────────────────────────────────────

async function undoLog(channel: string, id: number): Promise<string> {
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT * FROM ${LOG_TABLE} WHERE channel = ? AND id = ?`,
    args: [channel, id],
  });
  const log = readRows(result)[0];
  if (!log) return "기록을 찾을 수 없습니다.";
  if (Number(log.undone)) return "이미 되돌린 기록입니다.";
  if (log.kind === "이전누적") return "이전누적 기록은 되돌릴 수 없습니다.";
  if (log.kind === "이름변경") {
    return "이름 변경은 되돌리기 대신 이름을 다시 바꿔주세요.";
  }

  // 초기화는 같은 묶음 전체를 되돌린다.
  let targets = [log];
  if (log.kind === "초기화" && log.batch) {
    const batch: any = await sqlite.execute({
      sql: `SELECT * FROM ${LOG_TABLE}
            WHERE channel = ? AND batch = ? AND undone = 0`,
      args: [channel, log.batch],
    });
    targets = readRows(batch);
  }

  // 수량 되돌리기와 "되돌림" 표시를 트랜잭션 하나로 묶는다.
  // 각 문장은 "그 기록이 아직 되돌려지지 않았을 때만" 실행되므로,
  // 되돌리기를 두 번 눌러도(또는 두 관리자가 동시에 눌러도) 한 번만 적용된다.
  //
  // 안내 문구용으로 되돌리기 전 수량을 한 번에 읽는다. (항목마다 읽기 대신 한 번)
  // 본 쓰기와 따로 읽으므로 "수량 변경 없이/일부만" 판단은 아래 쓰기 결과를 우선한다.
  const plusTargets = targets.filter((t) => num(t.delta) > 0);
  const beforeQty = new Map(
    await qtyMap(channel, plusTargets.map((t) => String(t.name))),
  );
  // 되돌릴 기록 뒤에 같은 이름의 삭제·초기화가 있으면 그 금액은 이미 현재 표에서 빠졌다.
  // 이때는 현재 표를 건드리지 않고 기록만 되돌린다. (아래 SQL 조건이 기준, 이 목록은 안내 문구용)
  const clearedAfter = await lastClearIds(
    channel,
    targets.map((t) => String(t.name)),
  );
  const clearedIdx = new Set<number>();
  targets.forEach((t, i) => {
    if ((clearedAfter.get(String(t.name)) ?? 0) > Number(t.id)) {
      clearedIdx.add(i);
    }
  });
  const stmts: Stmt[] = [];
  const markIndexes: number[] = [];
  const undoIndexes: (number | null)[] = [];
  for (const t of targets) {
    const name = String(t.name);
    const delta = num(t.delta);
    const id = Number(t.id);
    const guard =
      ` AND EXISTS (SELECT 1 FROM ${LOG_TABLE} WHERE id = ? AND undone = 0)` +
      ` AND NOT EXISTS (SELECT 1 FROM ${LOG_TABLE} WHERE channel = ? AND name = ? AND id > ?` +
      ` AND kind IN ('삭제','초기화') AND undone = 0)`;
    const guardArgs = [id, channel, name, id];
    if (delta < 0) {
      // 차감·삭제·초기화 → 다시 더함 (지워진 항목이면 새로 만든다)
      stmts.push(...addStmts(channel, name, -delta, guard, guardArgs));
      undoIndexes.push(null);
    } else if (delta > 0) {
      // 추가 → 뺌 (0 아래로는 내려가지 않음)
      undoIndexes.push(stmts.length);
      stmts.push({
        sql: `UPDATE ${TABLE} SET qty = MAX(0, ROUND(qty - ?, 6))
              WHERE channel = ? AND name = ?${guard}`,
        args: [delta, channel, name, ...guardArgs],
      });
    } else {
      undoIndexes.push(null);
    }
    markIndexes.push(stmts.length);
    stmts.push({
      sql: `UPDATE ${LOG_TABLE} SET undone = 1 WHERE id = ? AND undone = 0`,
      args: [id],
    });
  }
  const results = await runWrite(stmts);
  const affected = markIndexes
    .map((i) => results[i]?.rowsAffected)
    .filter((n): n is number => typeof n === "number");
  if (affected.length && affected.every((n) => n === 0)) {
    return "이미 되돌린 기록입니다.";
  }

  // "수량 변경 없이 기록만" 판단은 본 쓰기 결과를 우선한다. (읽고-쓰는 사이에 바뀔 수 있어서)
  // rowsAffected를 알 수 없을 때만 미리 읽은 값으로 판단한다.
  const missingIdx = new Set<number>();
  targets.forEach((t, i) => {
    if (num(t.delta) <= 0 || clearedIdx.has(i)) return;
    const ui = undoIndexes[i];
    if (ui == null) return;
    const changed = results[ui]?.rowsAffected;
    if (typeof changed === "number") {
      if (changed === 0) missingIdx.add(i);
    } else if (!beforeQty.has(String(t.name))) {
      missingIdx.add(i);
    }
  });

  // 중간에 변동이 있어 덜 되돌려졌는지 확인한다.
  let partial = false;
  if (plusTargets.length) {
    const afterQty = new Map(
      await qtyMap(channel, plusTargets.map((t) => String(t.name))),
    );
    for (let i = 0; i < targets.length; i++) {
      if (missingIdx.has(i) || clearedIdx.has(i)) continue;
      const t = targets[i];
      if (num(t.delta) <= 0) continue;
      const before = beforeQty.get(String(t.name));
      const after = afterQty.get(String(t.name));
      if (before === undefined || after === undefined) continue;
      if (after > round6(before - num(t.delta)) + 1e-9) partial = true;
    }
  }

  const what = log.kind === "초기화"
    ? `초기화(${targets.length}개 항목)`
    : `${log.name} ${log.kind}`;
  if (clearedIdx.size) {
    return clearedIdx.size === targets.length
      ? `${what} 되돌림 (그 뒤에 비운 적이 있어 현재 표는 그대로 두고 기록만 되돌렸습니다)`
      : `${what} 되돌림 (그 뒤에 비운 항목은 현재 표는 그대로 두고 기록만 되돌렸습니다)`;
  }
  if (missingIdx.size) {
    return `${what} 되돌림 (항목이 이미 없어 수량 변경 없이 기록만 되돌린 것이 있습니다)`;
  }
  if (partial) {
    return `${what} 되돌림 (중간에 변동이 있어 일부만 되돌려졌습니다)`;
  }
  return `${what} 되돌림`;
}

// 이름별 마지막 삭제·초기화 기록 번호 (되돌리지 않은 것)
async function lastClearIds(
  channel: string,
  names: string[],
): Promise<Map<string, number>> {
  const uniq = [...new Set(names.filter((n) => n))];
  if (!uniq.length) return new Map();
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({
    sql: `SELECT name, MAX(id) AS id FROM ${LOG_TABLE}
          WHERE channel = ? AND kind IN ('삭제','초기화') AND undone = 0
            AND name IN (${uniq.map(() => "?").join(",")})
          GROUP BY name`,
    args: [channel, ...uniq],
  });
  return new Map(
    readRows(result).map((r) => [String(r.name), Number(r.id) || 0]),
  );
}

async function listLogs(
  channel: string,
  f: Filter,
  before: number | null,
  limit: number,
) {
  const args: unknown[] = [channel];
  let sql =
    `SELECT id, name, kind, delta, after, day, at, source, undone, actor, memo
             FROM ${LOG_TABLE} WHERE channel = ?`;
  if (f.range.afterId) {
    sql += ` AND id > ?`;
    args.push(f.range.afterId);
  } else if (f.range.from && f.range.to) {
    sql += ` AND day BETWEEN ? AND ?`;
    args.push(f.range.from, f.range.to);
  }
  if (f.name) {
    sql += ` AND name = ?`;
    args.push(f.name);
  }
  if (before) {
    sql += ` AND id < ?`;
    args.push(before);
  }
  sql += ` ORDER BY id DESC LIMIT ?`;
  args.push(limit);
  const sqlite = await excelSqlite();
  const result: any = await sqlite.execute({ sql, args });
  return readRows(result).map((r) => ({
    id: Number(r.id),
    name: String(r.name ?? ""),
    kind: String(r.kind ?? ""),
    delta: num(r.delta),
    after: r.after === null || r.after === undefined ? null : num(r.after),
    day: String(r.day ?? ""),
    at: String(r.at ?? ""),
    source: String(r.source ?? ""),
    undone: !!Number(r.undone),
    actor: r.actor ? String(r.actor) : "",
    memo: r.memo ? String(r.memo) : "",
  }));
}

// ── 이름 바꾸기 / 합치기 ─────────────────────────────────────

// from → to. to 가 이미 있으면 현재 금액과 기록을 모두 합친다.
async function renameGuest(
  channel: string,
  rawFrom: unknown,
  rawTo: unknown,
  actor: string | null,
): Promise<{ ok: boolean; message: string }> {
  const from = toNfc(String(rawFrom ?? "").trim());
  const to = toNfc(String(rawTo ?? "").trim());
  if (!from || !to) {
    return { ok: false, message: "바꿀 이름과 새 이름을 입력해주세요." };
  }
  if (/\s/.test(to) || !isSafeItemName(to)) {
    return {
      ok: false,
      message:
        "새 이름은 띄어쓰기 없이 100자 이내로 입력해주세요. (constructor 같은 예약어는 쓸 수 없어요)",
    };
  }
  if (from === to) return { ok: false, message: "같은 이름입니다." };
  if (!(await knownName(channel, from))) {
    return { ok: false, message: `${from} 이름을 찾을 수 없습니다.` };
  }

  // 미리 읽은 값은 참고용이다. 합침 여부는 아래 쓰기 결과로 다시 판단한다.
  const mergeHint = await knownName(channel, to);
  const { day, at } = stamp();
  // 합계·기록·이모지를 한 트랜잭션으로 옮긴다. (중간에 실패해도 반쯤 바뀐 상태가 남지 않게)
  const mergeResults = await runWrite([
    // 1) 새 이름이 이미 있으면 합계를 합친다.
    {
      sql: `UPDATE ${TABLE}
            SET qty = ROUND(qty + COALESCE((SELECT qty FROM ${TABLE} WHERE channel = ? AND name = ?), 0), 6)
            WHERE channel = ? AND name = ?`,
      args: [channel, from, channel, to],
    },
    // 2) 새 이름이 없으면 자리(순서)를 유지한 채 이름만 바꾼다.
    {
      sql: `UPDATE ${TABLE} SET name = ?
            WHERE channel = ? AND name = ?
              AND NOT EXISTS (SELECT 1 FROM ${TABLE} WHERE channel = ? AND name = ?)`,
      args: [to, channel, from, channel, to],
    },
    // 3) 합친 경우 옛 이름 줄을 지운다. (이름을 바꾼 경우에는 이미 없음)
    {
      sql: `DELETE FROM ${TABLE} WHERE channel = ? AND name = ?`,
      args: [channel, from],
    },
    {
      sql: `UPDATE ${LOG_TABLE} SET name = ? WHERE channel = ? AND name = ?`,
      args: [to, channel, from],
    },
    // 지정 이모지: 새 이름에 지정이 없으면 옮기고, 있으면 새 이름 것을 유지한다.
    {
      sql:
        `UPDATE OR IGNORE ${EMOJI_TABLE} SET name = ? WHERE channel = ? AND name = ?`,
      args: [to, channel, from],
    },
    {
      sql: `DELETE FROM ${EMOJI_TABLE} WHERE channel = ? AND name = ?`,
      args: [channel, from],
    },
    {
      sql: `INSERT INTO ${LOG_TABLE}
              (channel, name, kind, delta, after, day, at, source, batch, actor, memo)
            VALUES (?, ?, '이름변경', 0, (SELECT qty FROM ${TABLE} WHERE channel = ? AND name = ?), ?, ?, 'admin', NULL, ?, ?)`,
      args: [
        channel,
        to,
        channel,
        to,
        day,
        at,
        clip100(actor),
        clip100(`${from} → ${to}${mergeHint ? " (합침)" : ""}`),
      ],
    },
  ]);
  // 합침 여부는 본 쓰기 결과를 우선한다. (읽고-쓰는 사이에 새 이름이 생길 수 있어서)
  // 1번 문장(합계 합치기)이 1줄을 바꿨으면 합침이다. 결과를 알 수 없으면 미리 읽은 값으로 판단한다.
  const mergedRows = mergeResults[0]?.rowsAffected;
  const merged = typeof mergedRows === "number" ? mergedRows === 1 : mergeHint;
  return {
    ok: true,
    message: merged
      ? `${from}을(를) ${to}에 합쳤습니다.`
      : `${from} → ${to} 이름을 바꿨습니다.`,
  };
}

// ── CSV ───────────────────────────────────────────────────────

export { csvCell };

const kstTime = formatKstTime;

function csvLine(row: unknown[]): string {
  return row.map(csvCell).join(",");
}

function csvResponse(filename: string, rows: unknown[][]): Response {
  return csvDownload(filename, "\uFEFF" + rows.map(csvLine).join("\r\n"));
}

function csvDownload(filename: string, body: BodyInit): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename*=UTF-8''${
        encodeURIComponent(filename)
      }`,
      "cache-control": "no-store",
    },
  });
}

async function logCsv(channel: string, filter: Filter, filename: string): Promise<Response> {
  const pageSize = 500;
  const heading = ["번호", "방송일", "시간(KST)", "이름", "구분", "변동", "변동 후", "경로", "입력자", "메모", "되돌림"];
  // Resolve the first query before sending download headers. Later inserts have
  // larger IDs and cannot move the cursor or duplicate rows in the download.
  const firstPage = await listLogs(channel, filter, null, pageSize);
  const encoder = new TextEncoder();
  let before: number | null = null;
  let cancelled = false;
  return csvDownload(filename, new ReadableStream<Uint8Array>({
    async pull(controller) {
      const rows = before === null ? firstPage : await listLogs(channel, filter, before, pageSize);
      if (cancelled) return;
      const parts = before === null ? ["\uFEFF" + csvLine(heading)] : [];
      for (const row of rows) {
        parts.push("\r\n" + csvLine([
          row.id, row.day, kstTime(row.at), row.name, row.kind, formatQty(row.delta),
          row.after === null ? "" : formatQty(row.after), row.source, row.actor, row.memo, row.undone ? "Y" : "",
        ]));
      }
      if (parts.length) controller.enqueue(encoder.encode(parts.join("")));
      if (rows.length < pageSize) controller.close();
      else before = rows[rows.length - 1].id;
    },
    cancel() { cancelled = true; },
  }));
}

// Nightbot 권한: 조회는 누구나, 변경(추가/차감/삭제/초기화)은 방장·모더레이터·레귤러만.
// 권한 없는 사람의 변경 명령은 채팅에 아무것도 보내지 않는다. (빈 응답 = Nightbot 무응답)
const EXCEL_EDIT_COMMANDS = new Set(["추가", "차감", "삭제", "초기화"]);

// 채널 전용 key (스택 관리자 화면에서 만든 것). 그 채널에만 통한다.
// 전용 key 는 스택 쪽과 같은 이름으로 저장되므로 기본 채널 별칭을 맞춰서 찾는다.
// 요청의 채널 이름 → 실제로 쓸 채널 이름.
// 스택 서버(main.ts)처럼 정규화한다. (NFC · 별칭 "암본이수혁 aguking" → 기본 채널)
// 1.2.3 까지는 key 는 정규화한 이름으로 검사하고 저장은 원래 이름으로 해서,
// 기본 채널 key 로 별칭 주소를 부르면 기본 채널이 아닌 별도 엑셀 채널이 생겼다.
// 다만 예전 주소로 이미 쌓인 기록이 있으면 그 기록을 잃지 않도록 원래 이름을 계속 쓴다.
const aliasChannels = new Map<string, string>();
async function resolveExcelChannel(raw: string): Promise<string> {
  const normalized = normalizeChannel(toNfc(raw));
  if (normalized === raw) return raw;
  const known = aliasChannels.get(raw);
  if (known) return known;
  await ensureTable();
  const sqlite = await excelSqlite();
  const r: any = await sqlite.execute({
    sql: `SELECT 1 AS one FROM ${LOG_TABLE} WHERE channel = ?
          UNION ALL SELECT 1 AS one FROM ${TABLE} WHERE channel = ? LIMIT 1`,
    args: [raw, raw],
  });
  const resolved = readRows(r).length ? raw : normalized;
  if (aliasChannels.size >= 100) aliasChannels.clear();
  aliasChannels.set(raw, resolved);
  return resolved;
}

async function checkExcelChannelKey(
  req: Request,
  channel: string,
): Promise<boolean> {
  try {
    const blob = await excelBlob();
    return await checkChannelKey(req, normalizeChannel(toNfc(channel)), blob, [
      "x-excel-key",
    ]);
  } catch {
    return false;
  }
}

// ?period=이번달 또는 ?from=YYYY-MM-DD&to=YYYY-MM-DD → 기간
async function rangeFromUrl(
  url: URL,
  channel: string,
  today: string,
): Promise<Range> {
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  if (isDay(from) && isDay(to)) return customRange(from, to);
  if (isDay(from)) return customRange(from, from);
  const period = (url.searchParams.get("period") || "").replace(/\s+/g, "");
  return await resolvePeriod(
    channel,
    isPeriodName(period) ? period : "이번달",
    today,
  );
}

async function handleStats(url: URL, channel: string): Promise<Response> {
  await ensureMigrated(channel);
  const today = broadcastDay();
  const range = await rangeFromUrl(url, channel, today);
  const name = url.searchParams.get("name")?.trim() || null;
  const f = { range, name };
  const [items, summary, names, days, emojis, autoReset] = await Promise.all([
    name ? Promise.resolve([] as Item[]) : getItems(channel),
    getSummary(channel, name, today),
    getNameStats(channel, f),
    getDayStats(channel, f),
    getEmojiMap(channel),
    getAutoReset(channel),
  ]);
  const current = name ? await getQty(channel, name) : null;
  return jsonResponse({
    ok: true,
    channel,
    today,
    range,
    name,
    current: name ? current : undefined,
    items,
    summary,
    total: round6(names.reduce((s, n) => s + n.total, 0)),
    names,
    days,
    emojis,
    autoReset,
  });
}

async function handleCsv(url: URL, channel: string): Promise<Response> {
  await ensureMigrated(channel);
  const range = await rangeFromUrl(url, channel, broadcastDay());
  const name = url.searchParams.get("name")?.trim() || null;
  const type = url.searchParams.get("type") || "guests";
  const tag = range.afterId
    ? `정산이후_${range.from}`
    : range.from
    ? `${range.from}_${range.to}`
    : "전체";

  if (type === "current") {
    const items = await getItems(channel);
    return csvResponse(`엑셀_현재_${broadcastDay()}.csv`, [
      ["이름", "금액"],
      ...items.map((i) => [i.name, formatQty(i.qty)]),
    ]);
  }

  if (type === "days") {
    const days = await getDayStats(channel, { range, name });
    return csvResponse(`엑셀_일자별_${tag}.csv`, [
      ["방송일", "합계", "추가 횟수"],
      ...days.map((d) => [d.day, formatQty(d.total), d.count]),
    ]);
  }

  if (type === "logs") {
    return logCsv(channel, { range, name }, `엑셀_기록_${tag}.csv`);
  }

  const names = await getNameStats(channel, { range, name });
  return csvResponse(`엑셀_게스트별_${tag}.csv`, [
    [
      "순위",
      "이름",
      "합계",
      "추가 횟수",
      "참여 일수",
      "첫 기록(KST)",
      "마지막 기록(KST)",
    ],
    ...names.map((n, i) => [
      i + 1,
      n.name,
      formatQty(n.total),
      n.count,
      n.days,
      n.first ? kstTime(n.first) : "",
      n.last ? kstTime(n.last) : "",
    ]),
  ]);
}

export default async function (
  req: Request,
  options: { waitUntil?: (task: Promise<unknown>) => void; basePath?: string } = {},
): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const basePath = (options.basePath || "").replace(/\/+$/, "");
  const legacyTimer = (path === "/" || path === "/api/excel") && isNightbotTimer(req);
  const q = url.searchParams.get("q") ?? (legacyTimer ? "" : null);
  if (q !== null && path !== "/admin" && !path.startsWith("/admin/")) {
    const blob = await excelBlob();
    const access = await authorizeChannelAccess(req, blob);
    if (!access.authorized) {
      await recordSecurityIncident(blob, url, req, access.reason || "엑셀 비인가 접근 차단", {
        // Vercel supplies waitUntil; the standalone Deno server keeps running.
        deferAlert: options.waitUntil ?? ((task) => { void task; }),
      }).catch(() => {});
      return textResponse(`⛔ ${access.reason}\n${COPYRIGHT_NOTICE}`);
    }
  }
  try {
    return await withLedgerGuard(
      await excelBlob(),
      () => handleExcelRequest(req, q, basePath),
    );
  } catch (err) {
    if (!(err instanceof LockBusyError)) throw err;
    return jsonResponse(
      {
        ok: false,
        retry: true,
        error: "복원·장부 변경 처리 중입니다. 잠시 뒤 다시 시도해 주세요.",
      },
      503,
      {
        "retry-after": "5",
      },
    );
  }
}

async function handleExcelRequest(req: Request, q: string | null, basePath = ""): Promise<Response> {
  countRun().catch(() => {}); // Val Town 하루 실행 한도 확인용 (기다리지 않음)
  const url = new URL(req.url);
  const rawChannel = url.searchParams.get("ch")?.trim() || DEFAULT_CHANNEL;
  if (!isSafeChannelName(rawChannel)) {
    return textResponse("채널명이 올바르지 않습니다.", 400);
  }
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const isAdminPath = path === "/admin" || path.startsWith("/admin/");
  const unauthorized = () =>
    new Response("관리자 인증이 필요합니다.", {
      status: 401,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "www-authenticate": 'Basic realm="Excel Admin", charset="UTF-8"',
      },
    });

  const adminUser = await getAuthenticatedAdminUser(req);
  const admin = !!adminUser;
  if (isAdminPath && !admin) return unauthorized();
  const keyed = !admin &&
    ((!isAdminPath && q !== null) || checkExcelApiKey(req) || await checkExcelChannelKey(req, rawChannel));
  // 채널 이름은 key 검사(normalizeChannel)와 저장에 같은 값을 쓴다. (1.3.0)
  // 예전 주소의 별칭("암본이수혁 aguking")으로 쌓인 기록이 이미 있으면 그 이름을 그대로 쓴다. (resolveExcelChannel)
  // 인증되지 않은 요청은 어차피 401 이라 데이터베이스를 보지 않는다.
  let channel = rawChannel;
  if (admin || keyed) {
    try {
      channel = await resolveExcelChannel(rawChannel);
    } catch {
      // 데이터베이스 오류는 아래 try 에서 다시 만나 알림까지 처리된다
    }
  }

  try {
    // 표 준비도 이 안에서 한다. 데이터베이스가 안 될 때도 아래 catch 가 잡아서
    // 알아볼 수 있는 안내를 보여주고 텔레그램으로 알린다. (밖에 두면 그냥 500 이 나가고 알림도 없음)
    await ensureTable();
    // 매일 06시 자동 비우기: 06시가 지난 뒤 첫 요청이 맡는다. (인증된 요청만)
    // 실패해도 요청은 계속 처리한다. (비우기는 한 트랜잭션이라 반쯤 비워지지 않고, 다음 요청이 다시 한다)
    if (admin || keyed) {
      await ensureMigrated(channel);
      await dailyResetExcel(channel).catch((err) =>
        console.error("엑셀 06시 비우기 실패:", maskSensitive(String(err)))
      );
    }
    // 조회 API 는 관리자만. (예전 공개 주소 /api/stats 는 로그인 필요)
    if (path === "/api/stats" || path === "/admin/api/stats") {
      if (!admin) return unauthorized();
      return await handleStats(url, channel);
    }
    // CSV 는 관리 화면에서만 받는다.
    if (path === "/admin/api/csv") return await handleCsv(url, channel);

    // 관리자 API
    if (path === "/admin/api/logs") {
      await ensureMigrated(channel);
      const range =
        url.searchParams.get("period") || url.searchParams.get("from")
          ? await rangeFromUrl(url, channel, broadcastDay())
          : periodRange("전체");
      const before = Number(url.searchParams.get("before")) || null;
      const limit = Math.min(
        200,
        Math.max(1, Number(url.searchParams.get("limit")) || 50),
      );
      const logs = await listLogs(
        channel,
        { range, name: url.searchParams.get("name")?.trim() || null },
        before,
        limit,
      );
      return jsonResponse({ ok: true, logs, more: logs.length === limit });
    }
    if (path === "/admin/api/settings") {
      if (req.method !== "POST" || !sameOrigin(req, url)) {
        return textResponse("관리자 화면에서만 바꿀 수 있습니다.", 403);
      }
      const on = url.searchParams.get("auto_reset") === "1";
      await setExcelAutoReset(channel, on);
      return textResponse(
        on
          ? "내일 06시부터 매일 현재 표를 비워요. 기록은 남아서 기간 조회·되돌리기는 그대로예요."
          : "현재 표를 자동으로 비우지 않아요. 직접 비우기 전까지 금액이 쌓여요.",
      );
    }
    if (path === "/admin/api/emoji") {
      if (req.method !== "POST" || !sameOrigin(req, url)) {
        return textResponse("관리자 화면에서만 바꿀 수 있습니다.", 403);
      }
      const r = await setGuestEmoji(
        channel,
        url.searchParams.get("name"),
        url.searchParams.get("emoji"),
      );
      return textResponse(r.message, r.ok ? 200 : 400);
    }
    if (path === "/admin/api/rename") {
      if (req.method !== "POST" || !sameOrigin(req, url)) {
        return textResponse("관리자 화면에서만 이름을 바꿀 수 있습니다.", 403);
      }
      await ensureMigrated(channel);
      const r = await renameGuest(
        channel,
        url.searchParams.get("from"),
        url.searchParams.get("to"),
        adminUser,
      );
      if (r.ok) {
        await excelNotice("엑셀 이름 변경", {
          facts: [actorFact("admin", adminUser), channelTag(channel)],
          lines: [r.message],
        });
      }
      return textResponse(r.message, r.ok ? 200 : 400);
    }
    if (path === "/admin/api/undo") {
      if (req.method !== "POST" || !sameOrigin(req, url)) {
        return textResponse("관리자 화면에서만 되돌릴 수 있습니다.", 403);
      }
      const id = Number(url.searchParams.get("id"));
      if (!Number.isInteger(id) || id <= 0) {
        return textResponse("id 가 필요합니다.", 400);
      }
      const undone = await undoLog(channel, id);
      if (undone.includes("되돌림")) {
        await excelNotice("엑셀 되돌리기", {
          facts: [actorFact("admin", adminUser), channelTag(channel)],
          lines: [undone],
        });
      }
      return textResponse(undone);
    }

    if (q !== null) {
      const kind = nightbotRequestKind(req);
      if (!isAdminPath && kind === "direct") {
        return textResponse("");
      }

      const byKey = !isAdminPath || checkExcelApiKey(req) || await checkExcelChannelKey(req, channel);
      const byAdmin = admin && isAdminPath && req.method === "POST" &&
        sameOrigin(req, url);
      if (!byKey && !byAdmin) {
        return admin
          ? textResponse(
            "명령은 관리자 화면에서만 실행할 수 있습니다. (외부 연동은 key 필요)",
            403,
          )
          : unauthorized();
      }
      if (!byAdmin) {
        // !엑셀 온 / !엑셀 오프 (꺼져 있어도 켤 수 있게 점검 확인보다 먼저)
        const toggle = botToggleWord(q);
        if (toggle !== null) {
          if (!canToggleFromNightbot(req)) return textResponse("");
          return textResponse(
            await toggleExcelBot(channel, toggle, nightbotUserName(req)),
          );
        }
        // 엑셀봇이 꺼져 있으면 점검 안내만. 타이머는 빈 답 (채팅에 안 나옴)
        if (isExcelOff(await getMaintenanceState(await excelBlob()), channel)) {
          return textResponse(
            kind === "timer" ? "" : EXCEL_MAINTENANCE_MESSAGE,
          );
        }
      }
      if (
        !byAdmin && EXCEL_EDIT_COMMANDS.has(q.trim().split(/\s+/)[0] || "") &&
        !canEditFromNightbot(req)
      ) {
        return textResponse("");
      }
      return textResponse(
        await handleCommand(
          channel,
          timerQuery(req, q),
          byAdmin ? "admin" : "nightbot",
          byAdmin ? adminUser : nightbotUserName(req),
        ),
      );
    }

    if (path !== "/" && path !== "/admin") {
      return textResponse("페이지를 찾을 수 없습니다.", 404);
    }
    // 화면은 관리자만 볼 수 있다. 예전 조회 주소(/)는 관리 화면으로 보낸다.
    // (Nightbot 명령·타이머는 ?q= 로 오므로 위에서 이미 처리됨)
    if (path === "/") {
      return new Response(null, {
        status: 302,
        headers: { location: `${basePath}/admin?ch=${encodeURIComponent(channel)}` },
      });
    }

    return new Response(renderExcelPage(channel, EMOJIS, basePath), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        ...NO_FRAME_HEADERS, // 클릭재킹 방지 (1.3.0)
      },
    });
  } catch (error) {
    const message = maskSensitive(String(error));
    console.error("excel error", message);
    // 텔레그램으로 알린다. (같은 오류는 한 번. 계속되면 20분·40분·80분… 간격으로 답장. notify.ts)
    try {
      const blob = await getBlobStore();
      const { reportProblem } = await import("./notify.ts");
      await reportProblem(blob, "excel_http", "엑셀 페이지 오류", {
        quote: message,
        hint: "새로 고침해도 계속되면 서버 로그를 확인해 주세요.",
      }, { level: "warning" });
    } catch {
      // 알림 실패는 무시한다.
    }
    return textResponse(
      "일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      500,
    );
  }
}

// 테스트용 (excel_test.ts). 화면·명령에서는 쓰지 않는다.
export const excelTestApi = {
  handleCommand,
  undoLog,
  getItems,
  ensureTable,
  csvCell,
  resolveExcelChannel,
};
