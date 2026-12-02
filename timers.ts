// 2026.12.03 Ver. 2.4.34
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// timers.ts — 관리자 화면에서 Nightbot 타이머·명령어 관리 (켜기/끄기, 추가·수정·삭제).
// main.ts 가 80,000자 제한을 넘지 않도록 분리했다.
//
//   GET  /admin/nightbot-timers                    → 타이머 목록
//   POST /admin/nightbot-timers { id, enabled }       → 켜기/끄기
//   POST /admin/nightbot-timers { action: "save", id?, name, message, interval, lines } → 추가/수정
//   POST /admin/nightbot-timers { action: "delete", id } → 삭제
//   GET  /admin/nightbot-commands                  → 사용자 명령어 목록
//   POST /admin/nightbot-commands { action: "save", id?, name, message, userLevel, coolDown }
//   POST /admin/nightbot-commands { action: "delete", id }
//   GET  /admin/nightbot-regulars                  → 레귤러 목록 (100명씩 이어 받아 최대 1,000명)
//   POST /admin/nightbot-regulars { action: "add", name }  → 레귤러 추가 (YouTube 는 채널 주소)
//   POST /admin/nightbot-regulars { action: "delete", id } → 레귤러 삭제
//
// Nightbot API 의 timers·commands·regulars 권한(scope)이 필요하다. 예전 권한으로 연결했다면
// 🤖 Nightbot 탭에서 Nightbot 연결을 해제한 뒤 다시 연결해야 한다.
// 공통 도구는 core.ts, Nightbot 토큰은 nightbot_oauth.ts 에서 바로 가져온다.
//
// 엑셀 자동 타이머: 관리자가 고른 타이머 하나를 "오늘(06시 기준 방송일) 엑셀 기록이 있으면 켜고,
// 없으면 끈다". 기록이 있어도 마지막 기록(추가·차감) 뒤로 1시간 동안 새 기록이 없으면 끄고,
// 새 기록이 생기면 다시 켠다. 예약 공지용 Cloudflare 크론(1분마다 run-due)이 syncExcelTimer() 를 부른다.
// 관리자가 그 타이머를 직접 켜거나 끄면 그날 하루는 자동으로 바꾸지 않는다. (06시에 다시 자동)
// 저장해 둔 상태만 믿지 않고 10분마다 Nightbot 의 실제 켜짐/꺼짐을 확인한다.
//   꺼야 하는데 켜져 있음 → 바로 끈다. (Nightbot 화면에서 켰거나, 끄는 요청이 실패한 경우)
//   켜야 하는데 꺼져 있음 → 누가 일부러 끈 것으로 보고, 관리자 화면에서 끈 것처럼 그날은 꺼 둔다.
// 관리자 스위치와 자동 확인이 동시에 돌면 "직접 설정"이 덮어써질 수 있어서, 둘은 잠금으로 줄을 세운다.
// 기록이 있어도 오늘 합계가 모두 0 이면(추가 뒤 같은 만큼 차감 등) 끈다.
// 타이머 문구는 "!엑셀"과 같은 현재 표라서(Ver. 0.4.4, 예전에는 !엑셀 오늘), 오늘 삭제·초기화로 현재 표에
// 보여 줄 금액이 없으면 "아직 비어 있어요"를 되풀이하지 않게 끈다.
//   POST /admin/nightbot-timers { action: "auto", timerId: "…" | null, channel }
//
// 텔레그램 "관리 변경" 알림 (Ver. 0.4.5): 관리 화면에서 명령어·타이머를 추가·수정·삭제하면 알린다.
// (켜기/끄기와 엑셀 자동 타이머의 자동 켜고 끄기는 알리지 않는다. 자주 바뀌어서)
//
// 점검 중인 봇의 타이머 끄기 (Ver. 0.4.6, syncBotTimers)
//   스택봇·엑셀봇이 꺼져 있으면(core.ts 점검 모드: 모든 기능 · 모든 채널 · 채널별 · !스택 오프 · !엑셀 오프)
//   그 봇을 부르는 Nightbot 타이머를 끈다. 다시 켜지면 "그때 끈 타이머만" 다시 켠다. (원래 꺼져 있던 것은 그대로)
//   어느 봇 타이머인지는 메시지 안의 urlfetch 주소로 가린다: 스택 서버(STACK_URL) · 엑셀 서버 + ?ch=채널
//   엑셀 자동 타이머는 syncExcelTimer 가 맡는다. (엑셀봇이 꺼져 있으면 기록이 있어도 끈다)
//   점검 상태가 바뀔 때만 Nightbot 을 부른다. (1분 크론은 상태가 그대로면 저장소만 한 번 읽는다)
//   관리 화면 점검 스위치와 채팅 !스택 온/오프는 바로, 채팅 !엑셀 온/오프는 1분 크론이 맞춘다.
//   (엑셀은 별도 val 이라 Nightbot 을 직접 부르지 않는다. 그동안 엑셀 타이머는 빈 답이라 채팅에 안 나온다)

import {
  type BlobStore,
  broadcastDay,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getMaintenanceState,
  getValidatedChannel,
  isExcelOff,
  jsonResponse,
  type MaintenanceState,
  readJsonBody,
  sameOrigin,
  unauthorizedResponse,
  withBlobGuard,
} from "./core.ts";
import { getNightbotAccessToken } from "./nightbot_oauth.ts";
import { EXCEL_ORIGIN, PRIMARY_CHANNEL, STACK_ORIGIN } from "./shared.ts";
import { getSqliteClient } from "./storage.ts";
import { actorFact, notifyEvent, reportProblem, reportResolved } from "./notify.ts";

type NightbotTimer = {
  id: string;
  name: string;
  message: string;
  rawMessage: string;
  interval: string;
  intervalLabel: string;
  lines: number;
  enabled: boolean;
  nextRunAt: string | null;
};

const NIGHTBOT_API = "https://api.nightbot.tv/1";
const EXCEL_TIMER_KEY = "excel_timer_auto"; // { timerId, channel }
const EXCEL_TIMER_STATE_KEY = "excel_timer_state"; // { day, applied, override, hasData, lastAt, checkedAt, error }
// 마지막 엑셀 기록 뒤로 이 시간 동안 새 기록이 없으면 자동 타이머를 끈다.
const EXCEL_TIMER_IDLE_MS = 60 * 60_000;
// Nightbot 의 실제 타이머 상태를 이 간격마다 한 번 확인한다. (1분마다 부르면 API 호출이 너무 많다)
const EXCEL_TIMER_VERIFY_MS = 10 * 60_000;
// 관리자 스위치와 자동 확인을 한 줄로 세우는 잠금. (Nightbot 요청이 몇 초 걸릴 수 있어 넉넉히 기다린다)
const EXCEL_TIMER_GUARD_KEY = "excel_timer_guard";
const EXCEL_TIMER_GUARD_OPTS = { settleMs: 250, staleMs: 25_000, attempts: 40 };

type ExcelTimerConfig = { timerId: string; channel: string };
type ExcelTimerState = {
  day: string;
  applied: boolean | null; // 오늘 자동으로 맞춘 상태
  override: boolean | null; // 오늘 관리자가 직접 바꾼 상태
  overrideSource?: "admin" | "nightbot" | null; // 직접 설정을 어디서 했는지
  hasData?: boolean; // 오늘 추가·차감 기록이 있는지
  lastAt?: string | null; // 오늘 마지막 추가·차감 기록 시각 (ISO)
  checkedAt?: string | null; // 마지막으로 Nightbot 에 켜짐/꺼짐을 맞추거나 확인한 시각 (ISO)
  error?: string | null; // 마지막 자동 처리 오류 (성공하면 지운다)
};

type ExcelActivity = { hasData: boolean; lastAt: string | null };

async function readConfig(blob: BlobStore): Promise<ExcelTimerConfig | null> {
  const raw = await blob.getJSON(EXCEL_TIMER_KEY).catch(() => null) as
    | Partial<ExcelTimerConfig>
    | null;
  return raw && typeof raw.timerId === "string" && raw.timerId &&
      typeof raw.channel === "string" && raw.channel
    ? { timerId: raw.timerId, channel: raw.channel }
    : null;
}

async function readState(blob: BlobStore, day: string): Promise<ExcelTimerState> {
  const raw = await blob.getJSON(EXCEL_TIMER_STATE_KEY).catch(() => null) as
    | ExcelTimerState
    | null;
  return raw && raw.day === day
    ? raw
    : { day, applied: null, override: null };
}

// 오늘 엑셀에 기록이 있는지, 마지막 기록은 언제인지 (엑셀 표가 아직 없으면 기록 없음)
// 데이터베이스 오류는 "기록 없음"으로 바꾸지 않고 그대로 던진다.
// (예전에는 오류 = 기록 없음이라, DB 가 잠깐 불안정하면 방송 중에 타이머가 꺼졌다)
// "기록 있음" 은 두 가지를 모두 봐야 한다.
//   1) 오늘 기록: 되돌린 기록은 빼고, 이름별 오늘 합계가 0 이 아닌 사람이 한 명이라도 있어야 한다.
//   2) 타이머 문구(= "!엑셀", 현재 표)에 0 이 아닌 금액이 하나라도 있어야 한다.
// at 은 toISOString() 형식이라 글자 순서가 곧 시간 순서다.
async function excelActivity(channel: string, day: string): Promise<ExcelActivity> {
  const sqlite = await getSqliteClient();
  try {
    // ? 는 SQL 에 나오는 순서대로 채워진다: 현재 표(channel) → 오늘 기록(channel, day)
    const result = await sqlite.execute({
      sql: `SELECT MAX(last_at) AS last_at,
              SUM(CASE WHEN total <> 0 THEN 1 ELSE 0 END) AS names,
              (SELECT COUNT(*) FROM excel_items
                WHERE channel = ? AND ROUND(qty, 6) <> 0) AS shown
            FROM (
              SELECT ROUND(SUM(delta), 6) AS total, MAX(at) AS last_at
              FROM excel_logs
              WHERE channel = ? AND day = ? AND undone = 0 AND kind IN ('추가','차감')
              GROUP BY name
            )`,
      args: [channel, channel, day],
    }) as { rows?: unknown[] };
    // std/sqlite 는 행을 배열로 줄 때도, 객체로 줄 때도 있어서 둘 다 받는다.
    const row = result.rows?.[0] as unknown[] | Record<string, unknown> | undefined;
    const rawAt = Array.isArray(row) ? row[0] : row?.last_at;
    const rawNames = Array.isArray(row) ? row[1] : row?.names;
    const rawShown = Array.isArray(row) ? row[2] : row?.shown;
    const lastAt = rawAt ? String(rawAt) : null;
    return {
      hasData: !!lastAt && Number(rawNames) > 0 && Number(rawShown) > 0,
      lastAt,
    };
  } catch (err) {
    // 엑셀 화면을 한 번도 열지 않아 표가 아직 없으면 정말로 기록이 없는 것이다.
    if (/no such table/i.test(String(err))) return { hasData: false, lastAt: null };
    throw err;
  }
}

// 자동 타이머가 지금 켜져 있어야 하는지: 오늘 기록이 있고, 마지막 기록이 1시간 안.
// 시각을 읽을 수 없는 기록(옛 백업 등)은 예전처럼 "기록 있음"만으로 판단한다.
function shouldBeOn(act: ExcelActivity, now = Date.now()): boolean {
  if (!act.hasData) return false;
  const last = Date.parse(act.lastAt ?? "");
  if (!Number.isFinite(last)) return true;
  return now - last < EXCEL_TIMER_IDLE_MS;
}

// 마지막 기록 + 1시간 = 새 기록이 없으면 꺼지는 시각
function idleOffAt(act: ExcelActivity): string | null {
  const last = Date.parse(act.lastAt ?? "");
  return Number.isFinite(last) ? new Date(last + EXCEL_TIMER_IDLE_MS).toISOString() : null;
}
const SCOPE_HELP =
  "Nightbot 권한(타이머·명령어·레귤러)이 없습니다. 🤖 Nightbot 탭에서 Nightbot 연결을 해제한 뒤 다시 연결해주세요.";
const USER_LEVELS = [
  "everyone",
  "subscriber",
  "regular",
  "twitch_vip",
  "moderator",
  "owner",
];

// "*/15 * * * *" → "15분마다", "0 */2 * * *" → "2시간마다". 그 밖의 형식은 그대로 보여준다.
function intervalLabel(cron: string): string {
  const parts = cron.trim().split(/\s+/);
  if (parts.length === 5 && parts.slice(2).every((p) => p === "*")) {
    const [min, hour] = parts;
    let m = min.match(/^\*\/(\d+)$/);
    if (m && hour === "*") return `${Number(m[1])}분마다`;
    m = hour.match(/^\*\/(\d+)$/);
    if (m && /^\d+$/.test(min)) return `${Number(m[1])}시간마다`;
    if (/^\d+$/.test(min) && hour === "*") return "1시간마다";
  }
  return cron;
}

// 관리자 화면에 보여줄 때 key 값은 가린다.
function maskMessage(message: string): string {
  return message.replace(/([?&]key=)[^&)\s]+/gi, "$1•••");
}

function toTimer(raw: Record<string, unknown>): NightbotTimer {
  const interval = String(raw.interval ?? "");
  return {
    id: String(raw._id ?? ""),
    name: String(raw.name ?? ""),
    message: maskMessage(String(raw.message ?? "")),
    rawMessage: String(raw.message ?? ""),
    interval,
    intervalLabel: intervalLabel(interval),
    lines: Number(raw.lines) || 0,
    enabled: raw.enabled === true,
    nextRunAt: raw.nextRunAt ? String(raw.nextRunAt) : null,
  };
}

// Nightbot API 오류. status 로 "타이머가 없음(404)" 같은 경우를 가려낸다.
class NightbotApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function nightbotApi(
  blob: BlobStore,
  url: URL,
  method: "GET" | "PUT" | "POST" | "DELETE",
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  let auth = await getNightbotAccessToken(blob, url);
  const call = (token: string) =>
    fetch(NIGHTBOT_API + path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });

  let res = await call(auth.accessToken);
  if (res.status === 401 && auth.managed) {
    await res.body?.cancel();
    auth = await getNightbotAccessToken(blob, url, true);
    res = await call(auth.accessToken);
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new NightbotApiError(SCOPE_HELP, res.status);
    }
    const detail = typeof data.message === "string" ? data.message : text.slice(0, 200);
    throw new NightbotApiError(
      `Nightbot 요청 실패 (${res.status}) ${detail}`.trim(),
      res.status,
    );
  }
  return data;
}

// ── 입력 검사 ──
const isNightbotId = (v: unknown) => /^[0-9a-f]{24}$/i.test(String(v ?? ""));

function cleanText(v: unknown, max: number): string {
  return String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max + 1);
}

function timerInput(body: Record<string, unknown>) {
  const name = cleanText(body.name, 100);
  const message = cleanText(body.message, 400);
  const interval = cleanText(body.interval, 60);
  const lines = Number(body.lines);
  if (!name) return { error: "타이머 이름을 입력해주세요." };
  if (!message) return { error: "타이머 메시지를 입력해주세요." };
  if (message.length > 400) return { error: "메시지는 400자까지 쓸 수 있습니다." };
  if (!/^[\d*/,-]+( [\d*/,-]+){4}$/.test(interval)) {
    return { error: "간격 형식이 올바르지 않습니다." };
  }
  if (!Number.isInteger(lines) || lines < 0 || lines > 1000) {
    return { error: "채팅 줄 수는 0 이상의 정수로 입력해주세요." };
  }
  return { data: { name, message, interval, lines } };
}

function commandInput(body: Record<string, unknown>) {
  const name = cleanText(body.name, 100);
  const message = cleanText(body.message, 400);
  const userLevel = String(body.userLevel ?? "");
  const coolDown = Number(body.coolDown);
  if (!name || /\s/.test(name)) return { error: "명령어 이름을 띄어쓰기 없이 입력해주세요. (예: !스택)" };
  if (!message) return { error: "명령어 응답을 입력해주세요." };
  if (message.length > 400) return { error: "응답은 400자까지 쓸 수 있습니다." };
  if (!USER_LEVELS.includes(userLevel)) return { error: "권한을 골라주세요." };
  if (!Number.isInteger(coolDown) || coolDown < 5 || coolDown > 86400) {
    return { error: "쿨다운은 5초 이상의 정수로 입력해주세요." };
  }
  return { data: { name, message, userLevel, coolDown } };
}

type NightbotCommand = {
  id: string;
  name: string;
  message: string;
  rawMessage: string;
  userLevel: string;
  coolDown: number;
  count: number;
};

function toCommand(raw: Record<string, unknown>): NightbotCommand {
  const message = String(raw.message ?? "");
  return {
    id: String(raw._id ?? ""),
    name: String(raw.name ?? ""),
    message: maskMessage(message),
    rawMessage: message,
    userLevel: String(raw.userLevel ?? "everyone"),
    coolDown: Number(raw.coolDown) || 0,
    count: Number(raw.count) || 0,
  };
}

// 지우기 전에 이름을 읽어 둔다. (알림에 이름을 적으려고. 못 읽어도 지우기는 한다)
async function nightbotName(blob: BlobStore, url: URL, path: string, key: string): Promise<string> {
  try {
    const data = await nightbotApi(blob, url, "GET", path);
    const raw = (data[key] || data) as Record<string, unknown>;
    return String(raw.name ?? "") || "(이름 없음)";
  } catch {
    return "(이름 확인 못 함)";
  }
}

export async function handleNightbotCommands(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const admin = await getAuthenticatedAdminUser(req);
  if (!admin) {
    return unauthorizedResponse();
  }
  try {
    if (req.method === "POST") {
      if (!sameOrigin(req, url)) return forbiddenResponse();
      const body = await readJsonBody(req) || {};
      const id = String(body.id ?? "").trim();
      if (body.action === "delete") {
        if (!isNightbotId(id)) return jsonResponse({ ok: false, error: "명령어 id 가 필요합니다." }, 400);
        const name = await nightbotName(blob, url, `/commands/${id}`, "command");
        await nightbotApi(blob, url, "DELETE", `/commands/${id}`);
        await notifyEvent(blob, "admin", "Nightbot 명령어 삭제", { facts: [actorFact("admin", admin)] }, {
          suffix: name,
        });
        return jsonResponse({ ok: true, deleted: id });
      }
      if (body.action === "save") {
        const input = commandInput(body);
        if (input.error) return jsonResponse({ ok: false, error: input.error }, 400);
        if (id && !isNightbotId(id)) return jsonResponse({ ok: false, error: "명령어 id 가 올바르지 않습니다." }, 400);
        const data = await nightbotApi(
          blob,
          url,
          id ? "PUT" : "POST",
          id ? `/commands/${id}` : "/commands",
          input.data,
        );
        const raw = (data.command || data) as Record<string, unknown>;
        await notifyEvent(blob, "admin", `Nightbot 명령어 ${id ? "수정" : "추가"}`, {
          facts: [actorFact("admin", admin)],
          lines: [`응답: ${maskMessage(input.data?.message ?? "")}`],
        }, { suffix: input.data?.name });
        return jsonResponse({ ok: true, command: toCommand(raw) });
      }
      return jsonResponse({ ok: false, error: "알 수 없는 요청입니다." }, 400);
    }
    if (req.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405);
    }
    const data = await nightbotApi(blob, url, "GET", "/commands");
    const commands = Array.isArray(data.commands)
      ? (data.commands as Record<string, unknown>[]).map(toCommand)
        .sort((a, b) => a.name.localeCompare(b.name, "ko"))
      : [];
    return jsonResponse({ ok: true, commands });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      200,
    );
  }
}

// Nightbot 타이머 하나를 읽는다.
async function readTimer(
  blob: BlobStore,
  url: URL,
  id: string,
): Promise<Record<string, unknown>> {
  const data = await nightbotApi(blob, url, "GET", `/timers/${id}`);
  return (data.timer || data) as Record<string, unknown>;
}

// 타이머 켜기/끄기. Nightbot 은 { enabled } 만 보내면 "Invalid interval"(400)로 거절하므로
// (문서에는 일부만 보내도 된다고 되어 있지만 실제로는 안 됨) 현재 타이머를 읽어서
// 이름·메시지·간격·줄 수를 그대로 함께 보낸다. current 가 있으면 다시 읽지 않는다.
async function setTimerEnabled(
  blob: BlobStore,
  url: URL,
  id: string,
  enabled: boolean,
  current?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const t = current ?? await readTimer(blob, url, id);
  return await nightbotApi(blob, url, "PUT", `/timers/${id}`, {
    name: String(t.name ?? ""),
    message: String(t.message ?? ""),
    interval: String(t.interval ?? ""),
    lines: Number(t.lines) || 0,
    enabled,
  });
}

// 오류를 관리자 화면에 보여줄 짧은 문장으로 바꾼다.
function syncErrorText(err: unknown): string {
  if (err instanceof NightbotApiError && err.status === 404) {
    return "자동으로 켜고 끌 타이머가 Nightbot에 없어요. 봇 탭에서 타이머를 다시 골라주세요.";
  }
  return (err instanceof Error ? err.message : String(err)).slice(0, 200);
}

type SyncResult = { changed: boolean; enabled?: boolean; reason: string };

// 1분마다 호출된다. Nightbot API 는 바꿀 필요가 있을 때와 10분마다 확인할 때만 부른다.
export function syncExcelTimer(
  blob: BlobStore,
  url: URL,
  force = false,
): Promise<SyncResult> {
  return withBlobGuard(
    blob,
    EXCEL_TIMER_GUARD_KEY,
    async () => {
      // 실패하면 텔레그램으로 한 번 알리고, 다시 되면 "해결됐어요"를 보낸다.
      try {
        const result = await syncExcelTimerLocked(blob, url, force);
        if (result.reason !== "자동 타이머 없음") await reportResolved(blob, "excel_timer");
        return result;
      } catch (err) {
        await reportProblem(blob, "excel_timer", "엑셀 자동 타이머 오류", {
          quote: err instanceof Error ? err.message : String(err),
          hint: "관리 화면 봇 탭에서 Nightbot 연결과 자동 타이머 설정을 확인해 주세요.",
        }, { level: "warning" });
        throw err;
      }
    },
    EXCEL_TIMER_GUARD_OPTS,
  );
}

async function syncExcelTimerLocked(
  blob: BlobStore,
  url: URL,
  force: boolean,
): Promise<SyncResult> {
  const cfg = await readConfig(blob);
  if (!cfg) return { changed: false, reason: "자동 타이머 없음" };
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const day = broadcastDay(now);
  const state = await readState(blob, day);
  let act: ExcelActivity;
  try {
    act = await excelActivity(cfg.channel, day);
  } catch (err) {
    // 기록을 읽지 못하면 타이머를 건드리지 않는다. (오류만 남기고 다음 1분에 다시 본다)
    const error = `엑셀 기록을 읽지 못해 타이머를 그대로 뒀어요: ${
      err instanceof Error ? err.message : String(err)
    }`.slice(0, 200);
    if (state.error !== error) {
      await blob.setJSON(EXCEL_TIMER_STATE_KEY, { ...state, error }).catch(() => {});
    }
    throw new Error(error);
  }
  // 엑셀봇이 꺼져 있으면(!엑셀 오프 · 모든 기능 점검) 기록이 있어도 끈다. 관리자가 직접 켠 날이라도 끈다.
  const excelDown = isExcelOff(await getMaintenanceState(blob), cfg.channel);
  const on = !excelDown && shouldBeOn(act, now);
  // 기록 상태가 바뀌었을 때만 저장한다. (상태 점검 화면이 이 값을 읽는다)
  const activityChanged = state.hasData !== act.hasData ||
    (state.lastAt ?? null) !== act.lastAt;
  if (state.override !== null && !force && !(excelDown && state.override)) {
    if (activityChanged) {
      await blob.setJSON(EXCEL_TIMER_STATE_KEY, { ...state, ...act });
    }
    return { changed: false, reason: "오늘은 관리자가 직접 설정함" };
  }

  const checked = Date.parse(state.checkedAt ?? "");
  const verifyDue = !Number.isFinite(checked) || now - checked >= EXCEL_TIMER_VERIFY_MS;
  // 관리자가 오늘 직접 켠 타이머도 엑셀봇이 꺼지면 끈다. (저장된 applied 는 믿지 않고 실제 상태를 본다)
  const mustApply = excelDown && state.override === true;
  if (state.applied === on && !force && !verifyDue && !mustApply) {
    if (activityChanged) {
      await blob.setJSON(EXCEL_TIMER_STATE_KEY, { ...state, ...act });
    }
    return { changed: false, enabled: on, reason: "이미 맞음" };
  }

  try {
    // 저장된 상태로는 맞는데 확인할 때가 됐으면 실제 상태를 본다.
    let drift = false;
    let current: Record<string, unknown> | undefined;
    if (state.applied === on && !force) {
      current = await readTimer(blob, url, cfg.timerId);
      const real = current.enabled === true;
      if (real === on) {
        await blob.setJSON(EXCEL_TIMER_STATE_KEY, {
          ...state,
          ...act,
          checkedAt: nowIso,
          error: null,
        });
        return { changed: false, enabled: on, reason: "이미 맞음 (Nightbot 확인)" };
      }
      if (on) {
        // 켜 둔 타이머가 꺼져 있다 = 누가 Nightbot 에서 끈 것. 다시 켜지 않고 그날은 꺼 둔다.
        await blob.setJSON(EXCEL_TIMER_STATE_KEY, {
          ...state,
          ...act,
          override: false,
          overrideSource: "nightbot",
          checkedAt: nowIso,
          error: null,
        });
        console.log(`엑셀 자동 타이머: Nightbot 에서 직접 끈 것을 확인, 오늘은 꺼 둠 (${cfg.channel}, ${day})`);
        return { changed: false, enabled: false, reason: "Nightbot에서 직접 끔, 오늘은 꺼 둠" };
      }
      drift = true; // 꺼야 하는데 켜져 있다 → 아래에서 끈다.
    }
    await setTimerEnabled(blob, url, cfg.timerId, on, current);
    await blob.setJSON(EXCEL_TIMER_STATE_KEY, {
      day,
      applied: on,
      override: null,
      overrideSource: null,
      ...act,
      checkedAt: nowIso,
      error: null,
    });
    const reason = (on
      ? "오늘 기록 있음"
      : excelDown
      ? "엑셀봇 점검 중"
      : act.hasData
      ? "1시간 동안 기록 없음"
      : "오늘 기록 없음") + (drift ? " (Nightbot 상태가 달라서 바로잡음)" : "");
    console.log(`엑셀 자동 타이머 ${on ? "켬" : "끔"} (${cfg.channel}, ${day}, ${reason})`);
    return { changed: true, enabled: on, reason };
  } catch (err) {
    // 오류를 상태에 남겨 상태 점검·봇 탭에서 보이게 한다. (같은 오류면 다시 쓰지 않음)
    const error = syncErrorText(err);
    if (state.error !== error || activityChanged) {
      await blob.setJSON(EXCEL_TIMER_STATE_KEY, { ...state, ...act, error })
        .catch(() => {});
    }
    throw new Error(error);
  }
}

// ── 레귤러 (Nightbot 대시보드 Regulars 와 같은 목록) ──

type NightbotRegular = { id: string; name: string; displayName: string; provider: string; createdAt: string | null };
const REGULARS_MAX = 1000;

function toRegular(raw: Record<string, unknown>): NightbotRegular {
  const name = String(raw.name ?? "");
  return {
    id: String(raw._id ?? ""),
    name,
    displayName: String(raw.displayName ?? "") || name,
    provider: String(raw.provider ?? ""),
    createdAt: raw.createdAt ? String(raw.createdAt) : null,
  };
}

export async function handleNightbotRegulars(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const admin = await getAuthenticatedAdminUser(req);
  if (!admin) return unauthorizedResponse();
  try {
    if (req.method === "POST") {
      if (!sameOrigin(req, url)) return forbiddenResponse();
      const body = await readJsonBody(req) || {};
      if (body.action === "add") {
        const name = cleanText(body.name, 200);
        if (!name || name.length > 200) {
          return jsonResponse({ ok: false, error: "추가할 사람을 입력해주세요. (YouTube 는 채널 주소)" }, 400);
        }
        const data = await nightbotApi(blob, url, "POST", "/regulars", { name });
        const regular = toRegular((data.regular || data) as Record<string, unknown>);
        await notifyEvent(blob, "admin", "Nightbot 레귤러 추가", { facts: [actorFact("admin", admin)] }, {
          suffix: regular.displayName || name,
        });
        return jsonResponse({ ok: true, regular });
      }
      if (body.action === "delete") {
        const id = String(body.id ?? "").trim();
        if (!isNightbotId(id)) return jsonResponse({ ok: false, error: "레귤러 id 가 필요합니다." }, 400);
        let who = "(이름 확인 못 함)";
        try {
          const data = await nightbotApi(blob, url, "GET", `/regulars/${id}`);
          who = toRegular((data.regular || data) as Record<string, unknown>).displayName || who;
        } catch {
          // 이름을 못 읽어도 지우기는 한다.
        }
        await nightbotApi(blob, url, "DELETE", `/regulars/${id}`);
        await notifyEvent(blob, "admin", "Nightbot 레귤러 삭제", { facts: [actorFact("admin", admin)] }, {
          suffix: who,
        });
        return jsonResponse({ ok: true, deleted: id });
      }
      return jsonResponse({ ok: false, error: "알 수 없는 요청입니다." }, 400);
    }
    if (req.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405);
    }
    // Nightbot 은 한 번에 100명까지 준다. 전체 수(_total)만큼 이어서 받는다.
    // (같은 사람이 두 번 오거나 새로 받은 사람이 없으면 멈춘다. offset 을 무시하는 경우에도 끝없이 돌지 않게)
    const byId = new Map<string, NightbotRegular>();
    let total = 0;
    while (byId.size < REGULARS_MAX) {
      const data = await nightbotApi(blob, url, "GET", `/regulars?limit=100&offset=${byId.size}`);
      const page = (Array.isArray(data.regulars) ? data.regulars as Record<string, unknown>[] : []).map(toRegular);
      const before = byId.size;
      for (const r of page) if (r.id) byId.set(r.id, r);
      total = Math.max(Number(data._total) || 0, byId.size);
      if (byId.size === before || byId.size >= total) break;
    }
    const regulars = [...byId.values()];
    regulars.sort((a, b) => a.displayName.localeCompare(b.displayName, "ko"));
    return jsonResponse({ ok: true, regulars, total });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      200,
    );
  }
}

// ── 점검 중인 봇의 타이머 끄기 (syncBotTimers) ──

const BOT_TIMERS_KEY = "bot_timers_off"; // { sig, off: { [타이머 id]: { bot, channel, at } } }
const BOT_TIMERS_GUARD_KEY = "bot_timers_guard";
type BotName = "stack" | "excel";
type BotTimersMemo = { sig: string; off: Record<string, { bot: BotName; channel: string; at: string }> };
export type BotTimersResult = { off: number; on: number; skipped?: string };

// 타이머 메시지 안의 주소로 어느 봇·어느 채널 타이머인지 가린다. (아니면 null)
export function timerBot(message: string, stackOrigins: string[]): { bot: BotName; channel: string } | null {
  for (const m of message.matchAll(/https?:\/\/[^\s)"']+/g)) {
    let u: URL;
    try {
      u = new URL(m[0]);
    } catch {
      continue;
    }
    const pathIsExcel = u.pathname === "/excel" ||
      u.pathname.startsWith("/excel/") ||
      u.pathname.startsWith("/api/excel");
    const separateExcelOrigin = EXCEL_ORIGIN !== STACK_ORIGIN &&
      !stackOrigins.includes(EXCEL_ORIGIN) &&
      EXCEL_ORIGIN !== "https://agu.thenoir.dev";
    const isExcel = pathIsExcel ||
      u.origin === "https://aguking-excel.val.run" ||
      (separateExcelOrigin && u.origin === EXCEL_ORIGIN);
    const bot: BotName | null = isExcel
      ? "excel"
      : (stackOrigins.includes(u.origin) || u.origin === STACK_ORIGIN || u.origin === "https://agu.thenoir.dev")
      ? "stack"
      : null;
    if (!bot) continue;
    const raw = u.searchParams.get("ch");
    const channel = getValidatedChannel(raw || (bot === "excel" ? PRIMARY_CHANNEL : ""));
    if (channel) return { bot, channel };
  }
  return null;
}

export function botDown(state: MaintenanceState, bot: BotName, channel: string): boolean {
  if (bot === "excel") return isExcelOff(state, channel);
  return state.full || state.all || state.channels.includes(channel);
}

// 점검 상태에 맞춰 타이머를 끄고 켠다. force: 상태가 그대로여도 Nightbot 을 확인한다.
// Nightbot 이 연결되어 있지 않으면 할 일이 없으므로 건너뛴다. (오류로 치지 않음)
export async function syncBotTimers(blob: BlobStore, url: URL, force = false): Promise<BotTimersResult> {
  // 1분 크론에서는 대부분 바뀐 것이 없다. 잠금(저장소 쓰기)을 잡기 전에 먼저 본다.
  if (!force) {
    const [st, memo] = await Promise.all([
      getMaintenanceState(blob),
      blob.getJSON(BOT_TIMERS_KEY).catch(() => null) as Promise<Partial<BotTimersMemo> | null>,
    ]);
    if (memo?.sig === JSON.stringify(st)) return { off: 0, on: 0 };
  }
  return await withBlobGuard(blob, BOT_TIMERS_GUARD_KEY, async () => {
    const state = await getMaintenanceState(blob);
    const raw = await blob.getJSON(BOT_TIMERS_KEY).catch(() => null) as Partial<BotTimersMemo> | null;
    const memo: BotTimersMemo = { sig: String(raw?.sig ?? ""), off: { ...(raw?.off ?? {}) } };
    const sig = JSON.stringify(state);
    if (!force && memo.sig === sig) return { off: 0, on: 0 };
    const anyDown = state.full || state.all || state.channels.length > 0 || state.excel.length > 0;
    if (!anyDown && !Object.keys(memo.off).length) {
      await blob.setJSON(BOT_TIMERS_KEY, { sig, off: {} });
      return { off: 0, on: 0 };
    }

    let list: Record<string, unknown>[];
    try {
      const data = await nightbotApi(blob, url, "GET", "/timers");
      list = Array.isArray(data.timers) ? data.timers as Record<string, unknown>[] : [];
    } catch (err) {
      if (/연결되어 있지 않습니다/.test(String(err))) {
        await blob.setJSON(BOT_TIMERS_KEY, { sig, off: memo.off });
        return { off: 0, on: 0, skipped: "Nightbot 연결 없음" };
      }
      throw err;
    }

    const auto = (await readConfig(blob))?.timerId; // 엑셀 자동 타이머는 syncExcelTimer 가 맡는다
    const origins = [...new Set([STACK_ORIGIN, url.origin])];
    const result: BotTimersResult = { off: 0, on: 0 };
    let done = false;
    try {
      for (const t of list) {
        const id = String(t._id ?? "");
        if (!id || id === auto) continue;
        const who = timerBot(String(t.message ?? ""), origins);
        if (!who) continue;
        const down = botDown(state, who.bot, who.channel);
        if (down && t.enabled === true) {
          await setTimerEnabled(blob, url, id, false, t);
          memo.off[id] = { ...who, at: new Date().toISOString() };
          result.off++;
        } else if (!down && memo.off[id]) {
          if (t.enabled !== true) {
            await setTimerEnabled(blob, url, id, true, t);
            result.on++;
          }
          delete memo.off[id];
        }
      }
      // 기억해 둔 타이머가 Nightbot 에서 지워졌으면 잊는다.
      for (const id of Object.keys(memo.off)) {
        if (!list.some((t) => String(t._id ?? "") === id)) delete memo.off[id];
      }
      done = true;
    } finally {
      // 중간에 실패해도 그때까지 끈 타이머는 기억해 둔다. (다시 켤 수 있게) 상태 표시는 끝났을 때만 적는다.
      await blob.setJSON(BOT_TIMERS_KEY, { sig: done ? sig : memo.sig, off: memo.off });
    }
    return result;
  });
}

async function autoSummary(blob: BlobStore) {
  const cfg = await readConfig(blob);
  if (!cfg) return null;
  const day = broadcastDay();
  const state = await readState(blob, day);
  // 봇 탭 전체가 오류로 안 뜨지 않도록, 여기서는 읽기 실패를 오류 문구로만 보여 준다.
  let act: ExcelActivity = { hasData: false, lastAt: null };
  let readError: string | null = null;
  try {
    act = await excelActivity(cfg.channel, day);
  } catch (err) {
    readError = `엑셀 기록을 읽지 못했어요: ${
      err instanceof Error ? err.message : String(err)
    }`.slice(0, 200);
  }
  return {
    timerId: cfg.timerId,
    channel: cfg.channel,
    day,
    hasData: act.hasData,
    lastAt: act.lastAt,
    active: shouldBeOn(act), // 자동 기준으로 지금 켜져 있어야 하는지
    offAt: act.hasData ? idleOffAt(act) : null, // 새 기록이 없으면 꺼지는 시각
    idleMinutes: EXCEL_TIMER_IDLE_MS / 60_000,
    override: state.override,
    overrideSource: state.overrideSource ?? null,
    error: readError ?? state.error ?? null,
  };
}

export async function handleNightbotTimers(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const admin = await getAuthenticatedAdminUser(req);
  if (!admin) {
    return unauthorizedResponse();
  }

  try {
    if (req.method === "POST") {
      if (!sameOrigin(req, url)) return forbiddenResponse();
      const body = await readJsonBody(req);

      // 엑셀 자동 타이머 지정/해제
      if (body?.action === "auto") {
        const timerId = String(body.timerId ?? "").trim();
        const channel = String(body.channel ?? "").trim().slice(0, 100);
        if (!timerId) {
          await blob.delete(EXCEL_TIMER_KEY);
          await blob.delete(EXCEL_TIMER_STATE_KEY);
          return jsonResponse({ ok: true, auto: null });
        }
        if (!/^[0-9a-f]{24}$/i.test(timerId) || !channel) {
          return jsonResponse(
            { ok: false, error: "타이머와 채널을 확인해주세요." },
            400,
          );
        }
        await blob.setJSON(EXCEL_TIMER_KEY, { timerId, channel });
        await blob.delete(EXCEL_TIMER_STATE_KEY);
        const sync = await syncExcelTimer(blob, url, true);
        return jsonResponse({ ok: true, sync, auto: await autoSummary(blob) });
      }

      const id = String(body?.id ?? "").trim();

      if (body?.action === "delete") {
        if (!isNightbotId(id)) return jsonResponse({ ok: false, error: "타이머 id 가 필요합니다." }, 400);
        const name = await nightbotName(blob, url, `/timers/${id}`, "timer");
        await nightbotApi(blob, url, "DELETE", `/timers/${id}`);
        await notifyEvent(blob, "admin", "Nightbot 타이머 삭제", { facts: [actorFact("admin", admin)] }, {
          suffix: name,
        });
        const cfg = await readConfig(blob);
        if (cfg?.timerId === id) {
          await blob.delete(EXCEL_TIMER_KEY);
          await blob.delete(EXCEL_TIMER_STATE_KEY);
        }
        return jsonResponse({ ok: true, deleted: id });
      }
      if (body?.action === "save") {
        const input = timerInput(body);
        if (input.error) return jsonResponse({ ok: false, error: input.error }, 400);
        if (id && !isNightbotId(id)) return jsonResponse({ ok: false, error: "타이머 id 가 올바르지 않습니다." }, 400);
        const payload = id ? input.data : { ...input.data, enabled: body.enabled !== false };
        const data = await nightbotApi(
          blob,
          url,
          id ? "PUT" : "POST",
          id ? `/timers/${id}` : "/timers",
          payload,
        );
        // 새 타이머 추가 응답은 문서상 "command" 키로 온다.
        const raw = (data.timer || data.command || data) as Record<string, unknown>;
        await notifyEvent(blob, "admin", `Nightbot 타이머 ${id ? "수정" : "추가"}`, {
          facts: [actorFact("admin", admin), intervalLabel(input.data?.interval ?? "")],
          lines: [`메시지: ${maskMessage(input.data?.message ?? "")}`],
        }, { suffix: input.data?.name });
        return jsonResponse({ ok: true, timer: toTimer(raw) });
      }

      if (!/^[0-9a-f]{24}$/i.test(id) || typeof body?.enabled !== "boolean") {
        return jsonResponse(
          { ok: false, error: "타이머 id 와 enabled(true/false) 가 필요합니다." },
          400,
        );
      }
      const enabled: boolean = body.enabled;
      const put = () => setTimerEnabled(blob, url, id, enabled);
      // 자동 타이머를 직접 바꾸면 오늘 하루는 그 설정을 유지한다.
      // 자동 확인과 겹치지 않도록 같은 잠금 안에서 바꾸고 기록한다.
      const cfg = await readConfig(blob);
      const data = cfg?.timerId === id
        ? await withBlobGuard(blob, EXCEL_TIMER_GUARD_KEY, async () => {
          const result = await put();
          const state = await readState(blob, broadcastDay());
          await blob.setJSON(EXCEL_TIMER_STATE_KEY, {
            ...state,
            override: enabled,
            overrideSource: "admin",
            error: null,
          });
          return result;
        }, EXCEL_TIMER_GUARD_OPTS)
        : await put();
      const timer = data.timer && typeof data.timer === "object"
        ? toTimer(data.timer as Record<string, unknown>)
        : null;
      return jsonResponse({ ok: true, timer });
    }

    if (req.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405);
    }
    const data = await nightbotApi(blob, url, "GET", "/timers");
    const timers = Array.isArray(data.timers)
      ? (data.timers as Record<string, unknown>[]).map(toTimer)
      : [];
    const auto = await autoSummary(blob);
    // 자동 타이머로 고른 타이머를 Nightbot 에서 지웠으면 알려준다.
    const autoOut = auto
      ? { ...auto, missing: !timers.some((t) => t.id === auto.timerId) }
      : null;
    return jsonResponse({ ok: true, timers, auto: autoOut });
  } catch (err) {
    // 502 로 보내면 val.run 앞단(Cloudflare)이 자기 오류 페이지로 바꿔버려서
    // 실제 이유가 안 보인다. 그래서 200 + ok:false 로 돌려준다.
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      200,
    );
  }
}
