// 2026.11.04 Ver. 2.4.17
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// main.ts — HTTP 진입점. 주소별로 알맞은 처리 함수에 넘긴다.
//
// 파일 구성 — 모든 파일은 같은 버전끼리 함께 배포할 것.
//   shared.ts         : 기본 채널 · 이모지 · 채널/항목 이름 검사 (화면 코드 없는 공통 상수)
//   core.ts           : 관리자 인증 · API key · 응답 · 입력 검사 · 잠금 (모든 서버 파일이 공유)
//   stack.ts          : 스택 장부 엔진 · History · 점검 모드 · Nightbot 채팅 전송
//   ui.ts             : 공통 상수·검증, Monitor 화면
//   monitor_drag.ts   : 방송 화면 배지 끌어 옮기기 · 옮긴 자리 저장 (ui.ts 는 그대로 두고 덧붙임)
//   admin_ui.ts       : /admin 화면 (탭: 스택 / 기록 / 공지 / Nightbot / 설정)
//   admin_parts.ts    : 관리자 전용 탭·패널 조각
//   announce.ts       : 공지 전송·프리셋·예약·전송 로그·방송 시간 알림
//   donation.ts       : 투네이션 후원 적립 API (/api/donation)
//   call.ts           : 채팅 !호출 → 텔레그램으로 사람 부르기 (1.5.0)
//   nightbot_oauth.ts : Nightbot OAuth 연결과 access token 관리
//   youtube_mod.ts    : YouTube OAuth + 생방송 채금/숨김 (liveChatBans)
//   timers.ts         : Nightbot 타이머·명령어 관리, 엑셀 자동 타이머
//   ops.ts            : 백업·복원, 상태 점검, 선택 대기 후원, 텔레그램 상태 알림(checkHealth)
//   bot_control.ts    : 점검 모드 바꾸기 (관리 화면 · 채팅 !스택 온/오프 · 텔레그램 명령 공용)
//   tg_commands.ts    : 텔레그램 봇 명령 (/today /stack /excel /stream /pending /maint /stackoff … /say)
//   notify.ts         : 텔레그램 알림 (오류는 한 스레드 · 해결되면 답장, 선택이 필요한 후원) + 알림 버튼·/status 웹훅
//   usage.ts          : 하루 한도 사용량 (Val Town · Cloudflare · YouTube) → 관리 화면 API 탭 · 한도 경고
//   excel.ts / excel_ui.ts : 게스트 후원 엑셀 (별도 HTTP 엔드포인트)
//   cron.ts           : 매일 06:00(KST) 스택 초기화 (Val Town Cron)
// 예약 공지는 Val Town 크론을 하나밖에 못 써서 Cloudflare Workers(cf-worker.js)가
// 1분마다 /admin/announcement-run-due 를 호출하는 방식으로 보낸다.
// Val Town 파일 크기 제한(80,000자) 때문에 기능별로 파일을 나눠 두었다.
import { hasEmoji } from "./shared.ts";
import {
  label,
  MONITOR_LOOK_KEY_PREFIX,
  PRIMARY_CHANNEL,
  renderMonitorHtml,
  sanitizeMonitorLook,
  toNfc,
} from "./ui.ts";
import { renderAdminHtml } from "./admin_ui.ts";
import {
  handleMonitorPos,
  withMonitorDrag,
  withMonitorPos,
} from "./monitor_drag.ts";
import {
  applyGlobalSecurityHeaders,
  AUTO_RESET_KEY,
  BASIC_AUTH_CHALLENGE,
  type BlobStore,
  botToggleWord,
  canEditFromNightbot,
  canToggleFromNightbot,
  CHANNEL_KEYS_KEY,
  checkAnnouncementCronKey,
  checkChannelKey,
  checkCommandRateLimit,
  checkNightbotApiKey,
  checkRateLimit,
  checkStackApiKey,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getValidatedChannel,
  htmlResponse,
  isKst06Hour,
  isLockMark,
  isLogoutCredential,
  isNightbotTimer,
  jsonResponse,
  lastResetBoundary,
  listBlobKeys,
  LockBusyError,
  maskSensitive,
  newChannelKey,
  nightbotUserName,
  NO_FRAME_HEADERS,
  randomIndex,
  readAutoResetChannels,
  readChannelKeys,
  readJsonBody,
  redirectResponse,
  sameOrigin,
  sha256Hex,
  textResponse,
  unauthorizedResponse,
  usedQueryKey,
  withBlobGuard,
} from "./core.ts";
import {
  appendHistory,
  applyStackAction,
  buildStackChatText,
  clearHistory,
  formatStackForChat,
  getMaintenanceMode,
  getMaintenanceState,
  type HistoryEntry,
  isStackAction,
  LEGACY_STACK_GUARD_PREFIX,
  MAINTENANCE_MESSAGE,
  type MaintenanceScope,
  NIGHTBOT_MESSAGE_MAX,
  normalizeItem,
  parsePositiveAmount,
  readHistory,
  readStack,
  roundAmount,
  sendNightbotChat,
  withStackGuard,
} from "./stack.ts";
import {
  checkHealth,
  handleOps,
  recordDailyReset,
  recordDonation,
  recordRunDue,
  resolveTelegramButton,
  runFullDiagnostics,
  telegramStatusBody,
} from "./ops.ts";
import {
  actorFact,
  channelTag,
  clearLegacySecurityAlerts,
  handleTelegram,
  handleTelegramWebhook,
  notifyEvent,
  readSecurityAuditLogs,
  reportProblem,
  reportResolved,
  reportSecurityIncident,
  TELEGRAM_WEBHOOK_PATH,
} from "./notify.ts";
import { countRun, countWorker, handleApiUsage } from "./usage.ts";
import {
  handleNightbotDisconnect,
  handleNightbotOAuthCallback,
  handleNightbotOAuthConnect,
  handleNightbotStatus,
} from "./nightbot_oauth.ts";
import {
  handleYoutubeBan,
  handleYoutubeCallback,
  handleYoutubeConnect,
  handleYoutubeDisconnect,
  handleYoutubeMatchBans,
  handleYoutubePermanentBans,
  handleYoutubePermanentBanSave,
  handleYoutubeStatus,
  handleYoutubeUnban,
  listPermanentBans,
  listSavedBans,
} from "./youtube_mod.ts";
import { changeMaintenance, maintenanceBody } from "./bot_control.ts";
import { handleCall } from "./call.ts";
import {
  blockReporter,
  clearReportLogs,
  deleteReportLog,
  getPoliceData,
  handleReport,
  protectTarget,
  setReportEnabled,
  unblockReporter,
  unprotectTarget,
} from "./report.ts";
import { clearReports } from "./ytchat.ts";
import { telegramCommands } from "./tg_commands.ts";
import {
  handleNightbotCommands,
  handleNightbotRegulars,
  handleNightbotTimers,
  syncBotTimers,
  syncExcelTimer,
} from "./timers.ts";
import {
  addWithOffset,
  chooseDonation,
  displayToonationActor,
  handleDonationApi,
} from "./donation.ts";
import {
  appendAnnouncementLog,
  applyRetroactiveSpamTimeouts,
  handleAdminAnnouncement,
  handleAnnouncementAdminData,
  handleAnnouncementPreset,
  handleAnnouncementRunDue,
  handleAnnouncementSchedule,
  processStreamReminders,
  streamStatus,
} from "./announce.ts";
import { verifyDeploymentAuthorization } from "./integrity.ts";
import {
  goalSnapshot,
  readGoalTarget,
  renderGoalAdmin,
  renderGoalOverlay,
  sanitizeTarget,
  writeGoalTarget,
} from "./goal.ts";
import {
  addDrawEntry,
  checkAndClaimQuiz,
  findChatterRecord,
  formatDurationKst,
  formatSumamWatchRanking,
  formatUserWatchRecord,
  getChatterDurationMs,
  getTopChatters,
  getTopWatchers,
  isNightbotUser,
  RANK_MEDALS,
  readAttendanceState,
  readChatActivityState,
  readDrawState,
  recordAttendance,
  renderDrawOverlay,
} from "./engagement.ts";
import { generateStreamSummary, lastGeminiError } from "./summary.ts";

// 채널 key · 매일 초기화 목록을 바꿀 때 쓰는 잠금 (두 관리자가 동시에 바꿔도 덮어쓰지 않게)
const SETTINGS_GUARD_KEY = "settings_guard";

function adminLoginPage(loggedOut: boolean): Response {
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>관리자 로그인</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#faf9f5;color:#1c1917}
@media(prefers-color-scheme:dark){body{background:#161619;color:#f2f1ef}}
div{text-align:center;padding:24px}a{display:inline-block;margin-top:14px;padding:10px 18px;border-radius:999px;background:#1c1917;color:#faf9f5;text-decoration:none;font-weight:700}
@media(prefers-color-scheme:dark){a{background:#ff7a45;color:#201007}}</style></head>
<body><div><p>${
    loggedOut ? "로그아웃했습니다." : "관리자만 볼 수 있는 화면입니다."
  }</p>
<a href="/admin?login=1">🔐 관리자 로그인</a></div></body></html>`;
  return htmlResponse(
    html,
    loggedOut ? 200 : 401,
    loggedOut
      ? NO_FRAME_HEADERS
      : { ...NO_FRAME_HEADERS, "WWW-Authenticate": BASIC_AUTH_CHALLENGE },
  );
}

const SERVICE_WORKER_JS =
  `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", (e) => {
  const target = (e.notification.data && e.notification.data.url) || "/admin";
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.indexOf("/admin") !== -1) {
        await w.focus();
        if ("navigate" in w) return w.navigate(target);
        return w;
      }
    }
    return self.clients.openWindow(target);
  })());
});
`;

// ── Nightbot 명령 해석 ──────────────────────────────────────

type ParsedCommandAmount = {
  item: string;
  amount: number;
  valid: boolean;
  // 수량으로 인식하려던 마지막 토큰 (오류 안내 문구용)
  lastToken: string | null;
};

function endsWithBareNumber(item: string): boolean {
  return /(^|\s)-?\d+(?:\.\d+)?$/.test(item.trim());
}

function looksLikeMalformedAmountToken(token: string): boolean {
  // 쉼표/부호/점 때문에 숫자처럼 보이지만 수량 규칙에 맞지 않는 마지막 토큰을
  // 항목명으로 잘못 저장하지 않고 명시적인 수량 오류로 돌려보낸다.
  return /^[+-]?[0-9][0-9,._+-]*$/.test(token);
}

function splitItemAndAmount(rest: string[]): ParsedCommandAmount {
  const tokens = rest.map((token) => toNfc(token.trim())).filter(Boolean);
  if (!tokens.length) {
    return { item: "", amount: 1, valid: true, lastToken: null };
  }

  const last = tokens[tokens.length - 1];
  if (
    tokens.length > 1 && looksLikeMalformedAmountToken(last) &&
    !/^\d+(?:\.\d{1,6})?$/.test(last)
  ) {
    return {
      item: tokens.slice(0, -1).join(" "),
      amount: 0,
      valid: false,
      lastToken: last,
    };
  }
  if (tokens.length === 1 || !/^-?(?:\d+(?:\.\d+)?)$/.test(last)) {
    return { item: tokens.join(" "), amount: 1, valid: true, lastToken: last };
  }

  const item = tokens.slice(0, -1).join(" ");
  const amount = parsePositiveAmount(last);
  return amount === null
    ? { item, amount: 0, valid: false, lastToken: last }
    : { item, amount, valid: true, lastToken: last };
}

// "먹어3" 처럼 띄어쓰기를 빼먹은 경우: 앞부분이 이미 있는 항목(또는 기본 항목)이면
// "먹어 3" 으로 알아듣는다. 수량을 따로 적었거나 모르는 이름이면 그대로 둔다.
function fixGluedAmount(
  parsed: ParsedCommandAmount,
  stack: Record<string, number>,
): ParsedCommandAmount {
  if (!parsed.valid || parsed.lastToken !== parsed.item) return parsed;
  const m = parsed.item.match(/^(.*\D)(\d+(?:\.\d{1,6})?)$/);
  if (!m) return parsed;
  const base = m[1].trim();
  if (!base || !(Object.hasOwn(stack, base) || hasEmoji(base))) return parsed;
  const amount = parsePositiveAmount(m[2]);
  return amount === null
    ? parsed
    : { item: base, amount, valid: true, lastToken: m[2] };
}

// 스택을 바꾸는 명령(추가/차감/빼기/삭제/초기화)은 방장·모더레이터·Nightbot 레귤러만 쓸 수 있다.
// 그 외 등급이 치면 채팅에 아무것도 보내지 않는다. (빈 응답 = Nightbot 무응답)
const STACK_EDIT_COMMANDS = new Set([
  "추가",
  "차감",
  "빼기",
  "삭제",
  "초기화",
  "기록초기화",
]);

// 매일 06:00 크론(cron.ts)이 보내는 초기화 요청 표시
const DAILY_RESET_TRIGGER = "daily-reset";
// 크론 재시도 등으로 같은 초기화가 두 번 기록되지 않도록 이 시간 안의 중복 요청은 건너뛴다.
const DAILY_RESET_DEDUPE_MS = 60 * 60 * 1000;

// ── 방송 화면 짧은 주소 (/m/<무작위 글자>) ──
// 채널 이름이 주소에 드러나지 않고, 새로 만들면 예전 주소는 바로 안 보이게 된다. (투네이션 위젯 주소처럼)
// 예전 긴 주소(/monitor?ch=채널)도 계속 동작한다.
const MONITOR_TOKENS_KEY = "monitor_tokens"; // { 채널: 토큰 }
// 헷갈리는 글자(0 O 1 l I)는 뺐다.
const TOKEN_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const TOKEN_RE = /^[A-Za-z0-9]{10}$/;

function newMonitorToken(): string {
  // 글자마다 치우침 없이 고른다. (b % 57 은 앞쪽 글자가 조금 더 자주 나왔다)
  return Array.from(
    { length: 10 },
    () => TOKEN_CHARS[randomIndex(TOKEN_CHARS.length)],
  ).join("");
}

async function readMonitorTokens(
  blob: BlobStore,
): Promise<Record<string, string>> {
  const raw = await blob.getJSON(MONITOR_TOKENS_KEY);
  return raw && typeof raw === "object" ? raw as Record<string, string> : {};
}

async function channelOfMonitorToken(
  blob: BlobStore,
  token: string,
): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  const tokens = await readMonitorTokens(blob);
  const hit = Object.entries(tokens).find(([, t]) => t === token);
  return hit ? hit[0] : null;
}

// 채널의 토큰을 돌려준다. 없거나 regen 이면 새로 만든다. (두 관리자가 동시에 눌러도 덮어쓰지 않게 잠금)
function monitorTokenFor(
  blob: BlobStore,
  channel: string,
  regen: boolean,
): Promise<string> {
  return withBlobGuard(blob, SETTINGS_GUARD_KEY, async () => {
    const tokens = await readMonitorTokens(blob);
    if (tokens[channel] && !regen) return tokens[channel];
    tokens[channel] = newMonitorToken();
    await blob.setJSON(MONITOR_TOKENS_KEY, tokens);
    return tokens[channel];
  });
}

// GET  /admin/monitor-token?ch=     → { token } (없으면 만든다)
// POST /admin/monitor-token { channel } → 새 토큰 (예전 주소는 바로 안 보이게 됨)
// 로그인하지 않았으면 로그인 창을 띄우지 않고 needLogin 으로 알린다. (설정 화면이 열리자마자 부르므로)
// &login=1 이면 브라우저 로그인 창을 띄운다. (설정 화면의 "로그인하고 짧은 주소 보기" 버튼)
async function handleMonitorToken(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (!(await getAuthenticatedAdminUser(req))) {
    if (url.searchParams.get("login") === "1") return unauthorizedResponse();
    return jsonResponse({
      ok: false,
      needLogin: true,
      error: "관리자 로그인이 필요합니다.",
    });
  }
  if (req.method === "GET") {
    const channel = getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return jsonResponse(
        { ok: false, error: "유효하지 않은 채널명입니다." },
        400,
      );
    }
    return jsonResponse({
      ok: true,
      channel,
      token: await monitorTokenFor(blob, channel, false),
    });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "GET, POST",
    });
  }
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  const channel = getValidatedChannel(body?.channel);
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }
  return jsonResponse({
    ok: true,
    channel,
    token: await monitorTokenFor(blob, channel, true),
  });
}

// 방송 화면 모양 (채널별 저장, 방송 화면 주소는 그대로)
//   GET  /api/monitor-look?ch=                  → 공개 조회 (방송 화면이 20초마다 읽는다)
//   POST /admin/monitor-look { channel, look }  → 관리자만 저장 (/monitor 설정 화면)
async function readMonitorLook(blob: BlobStore, channel: string) {
  const raw = await blob.getJSON(MONITOR_LOOK_KEY_PREFIX + channel);
  return raw ? sanitizeMonitorLook(raw) : null;
}

async function handleMonitorLook(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (url.pathname === "/api/monitor-look") {
    if (req.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
        Allow: "GET",
      });
    }
    const channel = getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return jsonResponse(
        { ok: false, error: "유효하지 않은 채널명입니다." },
        400,
      );
    }
    return jsonResponse({
      ok: true,
      channel,
      look: await readMonitorLook(blob, channel),
    });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  const channel = getValidatedChannel(body?.channel);
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }
  const look = sanitizeMonitorLook(body?.look);
  await blob.setJSON(MONITOR_LOOK_KEY_PREFIX + channel, {
    ...look,
    updatedAt: new Date().toISOString(),
  });
  return jsonResponse({ ok: true, channel, look });
}

// JSON API: GET /api/stack?ch=  (공개 조회, &look=1 이면 방송 화면 모양도 같이 준다)
//           POST /api/stack     (관리자 화면 또는 API Key)
async function handleStackJsonApi(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method === "GET") {
    // 짧은 주소의 방송 화면은 채널 이름 대신 토큰(m=)으로 부른다.
    const token = url.searchParams.get("m");
    const channel = token !== null
      ? await channelOfMonitorToken(blob, token)
      : getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return token !== null
        ? jsonResponse(
          { ok: false, error: "방송 화면 주소가 바뀌었습니다." },
          404,
        )
        : jsonResponse(
          { ok: false, error: "유효하지 않은 채널명입니다." },
          400,
        );
    }
    // blob 읽기 한 번은 그 자체로 온전하므로 잠금 없이 읽는다.
    // 방송 화면은 &look=1 로 숫자와 모양을 한 번에 받아 간다. (요청 수를 줄이고 모양도 빨리 바뀌게)
    const withLook = url.searchParams.get("look") === "1";
    const [stack, look] = await Promise.all([
      readStack(blob, channel),
      withLook ? readMonitorLook(blob, channel).catch(() => null) : null,
    ]);
    return jsonResponse({
      ok: true,
      channel,
      stack,
      items: Object.entries(stack).map(([item, count]) => ({
        item,
        label: label(item),
        count,
      })),
      ...(withLook ? { look } : {}),
    });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "GET, POST",
    });
  }

  // 관리자(Basic 인증)는 같은 출처(관리자 화면)에서 온 요청만 허용한다.
  // API Key 요청은 서버 간 호출이므로 출처 검사를 하지 않는다.
  const adminUser = await getAuthenticatedAdminUser(req);
  const apiKey = checkStackApiKey(req);
  if (!adminUser && !apiKey) return forbiddenResponse();
  if (!apiKey && !sameOrigin(req, url)) return forbiddenResponse();

  // 서버 간 호출이 ?key= 로 오면 Warning으로 헤더 전환을 알린다 (차단하지 않음).
  // Nightbot 경로(handleNightbotRequest)는 urlfetch라 ?key= 가 정상이므로 경고하지 않는다.
  const queryKeyWarn: Record<string, string> =
    apiKey && usedQueryKey(req, ["x-stack-key"])
      ? { Warning: '299 - "query ?key= is deprecated, use x-stack-key header"' }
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

  const action = toNfc(String(body.action ?? ""));

  // 기록초기화는 되돌릴 수 없으므로 관리자만 실행할 수 있다.
  if (action === "기록초기화") {
    if (!adminUser) return forbiddenResponse();
    await clearHistory(blob, channel);
    await notifyEvent(blob, "admin", "기록 모두 지움", {
      facts: [actorFact("admin", adminUser), channelTag(channel)],
      lines: ["스택 기록(History)을 모두 지웠어요. 되돌릴 수 없어요."],
    });
    return jsonResponse(
      {
        ok: true,
        action,
        channel,
        message: "기록 (History) 을 초기화했습니다.",
      },
      200,
      queryKeyWarn,
    );
  }

  if (!isStackAction(action)) {
    return jsonResponse(
      { ok: false, error: "지원하지 않는 action입니다." },
      400,
      queryKeyWarn,
    );
  }

  const isDailyReset = !adminUser && apiKey && action === "초기화" &&
    body.trigger === DAILY_RESET_TRIGGER;
  const historyMeta: Pick<HistoryEntry, "source" | "actor"> = adminUser
    ? { source: "admin", actor: adminUser }
    : isDailyReset
    ? { source: "cron", actor: "매일 06:00 초기화" }
    : { source: "api", actor: "API Key" };

  // 중복 확인과 초기화를 한 덩어리로 처리해야 크론 재시도가 겹쳐도 두 번 초기화되지 않는다.
  return await withStackGuard(blob, channel, async () => {
    if (isDailyReset) {
      const now = Date.now();

      // 1. 현재 시각이 KST 06시대(06:00:00 ~ 06:59:59)가 아니면 거부 (비인가 시간대 자동 초기화 차단)
      if (!isKst06Hour(now)) {
        const kstH = new Date(now + 9 * 3_600_000).getUTCHours();
        return jsonResponse(
          {
            ok: true,
            action,
            channel,
            skipped: true,
            stack: await readStack(blob, channel),
            message:
              `현재 시각(${kstH}시 KST)은 06시가 아니므로 매일 06시 초기화를 건너뜁니다.`,
          },
          200,
          queryKeyWarn,
        );
      }

      // 2. 오늘 방송일(lastResetBoundary 기준)에 이미 초기화되었는지 검사 (하루 단 1회 보장)
      const boundary = lastResetBoundary(now);
      const history = await readHistory(blob, channel);
      const alreadyDone = history.some((e) =>
        e.action === "초기화" &&
        e.source === "cron" &&
        Date.parse(e.time) >= boundary - 5 * 60_000
      );
      if (alreadyDone) {
        return jsonResponse(
          {
            ok: true,
            action,
            channel,
            skipped: true,
            stack: await readStack(blob, channel),
            message:
              "오늘 방송일의 06시 자동 초기화가 이미 완료되어 건너뜁니다.",
          },
          200,
          queryKeyWarn,
        );
      }
    }

    const result = await applyStackAction(
      blob,
      channel,
      action,
      body.item,
      body.amount,
      historyMeta,
    );
    // 상태 점검 카드용: 06시 초기화가 실제로 돌았는지 남긴다.
    if (isDailyReset) {
      await recordDailyReset(blob, channel, result.ok, result.message)
        .catch(() => {});
    }
    return jsonResponse(result, result.ok ? 200 : 400, queryKeyWarn);
  });
}

async function handleHistoryJsonApi(
  req: Request,
  url: URL,
  blob: Pick<BlobStore, "getJSON">,
): Promise<Response> {
  if (req.method !== "GET") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "GET",
    });
  }
  const channel = getValidatedChannel(url.searchParams.get("ch"));
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  // 기록은 관리자만 볼 수 있다. 투네이션 기록의 작성자는 닉네임만 보여준다.
  // (출처 칩에 이미 "투네이션"이 보이므로. 예전 기록 "투네이션 독허니)" 도 "독허니"로 바꿔 내보낸다)
  if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
  const history = (await readHistory(blob, channel)).map((entry) =>
    entry.source === "toonation"
      ? { ...entry, actor: displayToonationActor(entry.actor) }
      : entry
  );

  const payload = { ok: true, channel, history };

  // 기록이 바뀌지 않았으면 본문 없이 304로 응답한다.
  // (History 페이지를 자동 새로고침으로 오래 켜 둬도 같은 데이터를 매번 다시 받지 않게)
  const etag = `"${(await sha256Hex(JSON.stringify(payload))).slice(0, 32)}"`;
  const ifNoneMatch = (req.headers.get("if-none-match") || "").replace(
    /^W\//,
    "",
  );
  if (ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        vary: "Authorization",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    });
  }
  return jsonResponse(payload, 200, { etag, vary: "Authorization" });
}

// 관리자 화면 "📚 현재스택(전송)": 현재 스택을 Nightbot 채팅으로 바로 보낸다.
// 내용은 채팅의 !스택 응답과 같고, 결과는 History(공지✓/✕)와 전송 내역에 남는다.
// 관리자 "현재스택(전송)" 도 !스택 과 같은 문구를 보낸다. (Nightbot 채팅 전송은 400자까지)
function buildStackChatMessage(
  stack: Record<string, number>,
): { text: string; omitted: number } {
  return buildStackChatText(stack, NIGHTBOT_MESSAGE_MAX);
}

async function handleAdminSendStack(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  const channel = getValidatedChannel(body?.channel);
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  const stack = await readStack(blob, channel);
  const { text, omitted } = buildStackChatMessage(stack);
  let error = "";
  try {
    await sendNightbotChat(blob, url, text);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const time = new Date().toISOString();
  const status = error ? "failure" : "success";
  let logWarning = "";
  try {
    await appendAnnouncementLog(blob, {
      id: crypto.randomUUID(),
      time,
      status,
      mode: "manual",
      channel,
      actor: adminUser.slice(0, 100),
      message: text.slice(0, 400),
      ...(error ? { error: error.slice(0, 500) } : {}),
    });
    await appendHistory(blob, channel, {
      time,
      action: error ? "공지실패" : "공지성공",
      source: "admin",
      actor: adminUser.slice(0, 100),
      note: text,
      ...(error ? { error } : {}),
    });
  } catch (logErr) {
    logWarning = logErr instanceof Error ? logErr.message : String(logErr);
  }

  // 502 는 val.run 앞단(Cloudflare)이 오류 페이지로 바꿔버리므로 200 + ok:false 로 보낸다.
  if (error) return jsonResponse({ ok: false, error }, 200);
  return jsonResponse({
    ok: true,
    message: omitted
      ? `현재 스택을 채팅으로 전송했습니다. (길이 제한으로 ${omitted}개는 생략)`
      : "현재 스택을 채팅으로 전송했습니다.",
    sent: text,
    ...(omitted ? { omitted } : {}),
    actor: adminUser,
    ...(logWarning
      ? {
        logWarning: `전송은 성공했지만 기록 저장에 실패했습니다: ${logWarning}`,
      }
      : {}),
  });
}

// 점검 모드 바꾸기(changeMaintenance)는 bot_control.ts 로 옮겼다. (텔레그램 명령도 같이 쓴다)

// 나이트봇 텍스트 API: /?ch=채널&q=명령&key=NIGHTBOT_API_SECRET
// - q가 없으면 현재 스택을 보여준다. (인증 불필요)
// - 명령은 API Key로만 실행한다. 관리자 화면은 /api/stack(POST)을 쓴다.
// - Nightbot urlfetch는 헤더를 못 보내므로 이 경로의 ?key= 는 정상이다.
//   서버 간 POST /api/stack·/api/donation·run-due는 헤더 권장 (?key= 사용 시 Warning).
async function handleNightbotRequest(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const rawQ = (url.searchParams.get("q") || "").trim();
  const requestedQuery = toNfc(rawQ.replace(/^!\s*/, ""));
  const channel = getValidatedChannel(url.searchParams.get("ch"));

  if (!channel) return textResponse("채널명을 입력해주세요.", 200);
  // 시청자 조회 및 참여용 공개 쿼리는 API Key 없이도 안전하게 허용:
  // 1) 순위/기록 조회: 수맘, 수맘시청, 내시청, 내기록, 요약, 출석명단
  // 2) 현재 스택 단순 조회: '스택', '현재스택', '스택조회', '스택 조회/현황'
  // 3) 시청자 참여 기능: 출석, 출첵, 참여, 호출, 신고
  const isReadOnlyViewerQuery =
    /^(수맘|수맘시청|내시청|내기록|요약|출석명단|출석\s+명단|출석|출첵|참여|호출|신고)(\s|$)/.test(
      requestedQuery,
    ) || /^(스택(\s+(조회|현황))?|현재스택|스택조회)$/.test(requestedQuery);
  if (
    requestedQuery && !isReadOnlyViewerQuery && !checkNightbotApiKey(req) &&
    !(await checkChannelKey(req, channel, blob))
  ) return forbiddenResponse();

  // !호출 진 : 텔레그램으로 사람 부르기 (call.ts, 1.5.0)
  // Nightbot 명령어 !호출 이 q=호출%20$(querystring) 으로 부른다.
  // 스택봇 점검과 상관없이 동작한다. 모든 기능 점검 중에만 멈춘다. 타이머 요청은 무시한다.
  if (/^호출(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    if ((await getMaintenanceState(blob)).full) {
      return textResponse(MAINTENANCE_MESSAGE);
    }
    return textResponse(
      await handleCall(
        blob,
        channel,
        nightbotUserName(req) ?? "",
        requestedQuery.replace(/^호출\s*/, ""),
      ),
    );
  }

  // !신고 : 시청자 신고 접수 및 텔레그램 긴급 알림 (report.ts, 2.0.0)
  // Nightbot 명령어 !신고 가 q=신고%20$(querystring) 으로 부른다.
  if (/^신고(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    if ((await getMaintenanceState(blob)).full) {
      return textResponse(MAINTENANCE_MESSAGE);
    }
    return textResponse(
      await handleReport(
        blob,
        channel,
        nightbotUserName(req) ?? "",
        requestedQuery.replace(/^신고\s*/, ""),
      ),
    );
  }

  // !출석명단 : 오늘 출석 명단 조회
  if (/^(출석명단|출석\s+명단)(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    const st = await readAttendanceState(blob);
    const list = Object.values(st.entries).sort((a, b) => a.seq - b.seq);
    if (!list.length) {
      return textResponse(
        "📌 오늘 아직 출석한 시청자가 없어요. (!출석 으로 1등을 노려보세요!)",
      );
    }
    const top = list.slice(0, 10).map((e) => `${e.seq}등.${e.author}`).join(
      " ",
    );
    return textResponse(
      `📋 오늘 출석 명단 (총 ${st.total}명): ${top}${
        st.total > 10 ? ` 외 ${st.total - 10}명` : ""
      }`,
    );
  }

  // !출석 / !출첵 : 오늘 출석체크 (engagement.ts)
  if (/^(출석|출첵)(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    const user = nightbotUserName(req) || url.searchParams.get("user") ||
      url.searchParams.get("name") || "시청자";
    const res = await recordAttendance(blob, user, user);
    if (res.isFirst) {
      return textResponse(
        `🎉 ${res.entry.author}님, 오늘 ${res.entry.seq}번째 출석 완료! (총 ${res.total}명)`,
      );
    }
    return textResponse(
      `📌 ${res.entry.author}님은 이미 오늘 ${res.entry.seq}번째로 출석하셨어요!`,
    );
  }

  // !참여 / !응모 : 시청자 추첨 응모 (engagement.ts)
  if (/^(참여|응모)(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    const user = nightbotUserName(req) || url.searchParams.get("user") ||
      url.searchParams.get("name") || "시청자";
    const text = requestedQuery.replace(/^(참여|응모)\s*/, "");
    const res = await addDrawEntry(blob, user, user, text);
    if (!res.success) {
      return textResponse("진행 중인 시청자 추첨이 없어요.");
    }
    return textResponse(
      `🎟️ ${user}님 응모 완료! (현재 총 ${res.total}명 참여 중)`,
    );
  }

  // !정답 : 스피드 퀴즈 정답 제출 (engagement.ts)
  if (/^정답(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    const user = nightbotUserName(req) || url.searchParams.get("user") ||
      url.searchParams.get("name") || "시청자";
    const text = requestedQuery.replace(/^정답\s*/, "");
    const win = await checkAndClaimQuiz(blob, user, user, text);
    if (win) {
      return textResponse(
        `🎉 정답! ${win.author}님이 가장 먼저 맞히셨습니다! (${win.elapsedSec}초 컷)`,
      );
    }
    return textResponse("");
  }

  // !수맘 : 오늘의 수맘 TOP 10 — 실시간 채팅 순위 (engagement.ts, 나이트봇 제외)
  if (/^수맘(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    const chatAct = await readChatActivityState(blob).catch(() => ({
      authors: {},
    }));
    const top = getTopChatters(chatAct, 10);
    if (!top.length) return textResponse("🏆 아직 집계된 채팅 내역이 없어요.");
    const validAuthors = Object.entries(chatAct.authors)
      .filter(([id, a]) => !isNightbotUser(a.author, id))
      .map(([_, a]) => a);
    const total = validAuthors.reduce((s, a) => s + a.count, 0);
    const lines = top.slice(0, 5).map((c, i) => {
      const pct = total > 0 ? ((c.count / total) * 100).toFixed(1) : "0.0";
      const medal = RANK_MEDALS[i] ?? `${i + 1}위`;
      return `${medal}${c.author}(${c.count}회,${pct}%)`;
    });
    return textResponse(`🏆 수맘 TOP 5: ${lines.join(" ")}`);
  }

  // !수맘시청 : 오늘의 수맘 체류 시간 TOP 5 또는 시청자별 시청기록 조회 (engagement.ts, 2.4.14)
  if (/^수맘시청(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    const chatAct = await readChatActivityState(blob).catch(() => ({
      authors: {},
    }));
    const rawArg = requestedQuery.replace(/^수맘시청\s*/, "").trim();
    const callerUser = (url.searchParams.get("user") ?? "").trim();

    let target = "";
    if (rawArg && rawArg !== "$(query)" && rawArg !== "$(querystring)" && rawArg !== "null") {
      if (rawArg === "내기록" || rawArg === "내" || rawArg === "나") {
        target = callerUser;
      } else {
        target = rawArg;
      }
    }

    if (target) {
      return textResponse(formatUserWatchRecord(chatAct, target));
    }
    return textResponse(formatSumamWatchRanking(chatAct, 5));
  }

  // !내시청 / !내기록 : 본인 시청 기록 직통 조회 (engagement.ts, 2.4.14)
  if (/^(내시청|내기록)(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    const chatAct = await readChatActivityState(blob).catch(() => ({
      authors: {},
    }));
    const rawArg = requestedQuery.replace(/^(내시청|내기록)\s*/, "").trim();
    const callerUser = (url.searchParams.get("user") ?? "").trim();
    const target = (rawArg && rawArg !== "$(query)" && rawArg !== "$(querystring)") ? rawArg : callerUser;
    if (!target || target === "$(user)") {
      return textResponse("⏱️ 시청자 이름을 확인할 수 없어요. '!수맘시청 닉네임' 형태로 입력해보세요.");
    }
    return textResponse(formatUserWatchRecord(chatAct, target));
  }

  // !요약 : Gemini AI 방송 요약 — 방송시작~현재 요약본 (summary.ts, 쿨다운 10분)
  if (/^요약(\s|$)/.test(requestedQuery)) {
    if (isNightbotTimer(req)) return textResponse("");
    try {
      const result = await generateStreamSummary(blob);
      return textResponse(result);
    } catch (err) {
      console.error("!요약 오류:", String(err));
      return textResponse(
        "⚠️ 요약을 생성하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      );
    }
  }

  // !스택 오프 / !스택 온 : 이 채널 스택봇 점검모드 ON / OFF (관리 화면 "이 채널 스택봇 점검"과 같음)
  // 점검 중에도 켤 수 있어야 하므로 점검 확인보다 먼저 처리한다. 방장·모더레이터·레귤러만. (시청자는 무응답)
  const toggle = botToggleWord(requestedQuery);
  if (toggle !== null) {
    if (!canToggleFromNightbot(req)) return textResponse("");
    const st = await getMaintenanceState(blob);
    if (st.full || st.all) {
      return textResponse(
        toggle
          ? `🚧 ${
            st.full ? "모든 기능" : "모든 채널"
          } 점검이 ON이라 관리 화면에서만 OFF 할 수 있어요.`
          : `🚧 ${st.full ? "모든 기능" : "모든 채널"} 점검이 이미 ON이에요.`,
      );
    }
    const off = !toggle;
    if (st.channels.includes(channel) === off) {
      return textResponse(
        off
          ? "🚧 스택봇 점검모드가 이미 ON이에요."
          : "✅ 스택봇 점검모드가 이미 OFF예요.",
      );
    }
    await changeMaintenance(
      blob,
      url,
      "channel",
      off,
      channel,
      actorFact("chat", nightbotUserName(req)),
      3000,
    );
    return textResponse(
      off
        ? "🚧 스택봇 점검모드 ON (!스택 온 으로 해제)"
        : "✅ 스택봇 점검모드 OFF",
    );
  }

  // 점검 중: 명령어(!스택 …)는 점검 안내로 답하고, 스택 타이머는 아무 말도 하지 않는다.
  // (타이머는 syncBotTimers 가 Nightbot 에서 끄지만, 끄기 전이나 끄지 못했을 때를 위해 빈 응답도 둔다)
  if (await getMaintenanceMode(blob, channel)) {
    return textResponse(isNightbotTimer(req) ? "" : MAINTENANCE_MESSAGE, 200);
  }

  // 기록에는 명령어를 친 사람 닉네임을 남긴다. (Nightbot-User 헤더. 없으면 "nightbot")
  // 주소의 &u= 는 부르는 쪽이 바꿀 수 있어서 기록·알림의 이름으로 쓰지 않는다. (1.3.0)
  const chatUser = nightbotUserName(req);
  const historyMeta: { source: "nightbot"; actor: string } = {
    source: "nightbot",
    actor: chatUser || "nightbot",
  };

  // 조회는 blob 읽기 한 번이라 잠금 없이 처리하고, 바꾸는 명령만 스택 잠금 안에서 처리한다.
  if (!requestedQuery || requestedQuery === "스택") {
    return textResponse(formatStackForChat(await readStack(blob, channel)));
  }
  {
    const parts = requestedQuery.split(/\s+/);
    const command = parts[0];

    // 권한 없는 사람의 변경 명령은 조용히 무시한다.
    if (STACK_EDIT_COMMANDS.has(command) && !canEditFromNightbot(req)) {
      return textResponse("");
    }

    // 공배수 후원 선택: "!스택 선택 흡연" (후원자 본인만)
    // 고른 사람은 Nightbot-User 헤더로 확인한다. 헤더가 먼저다. (1.2.3 까지는 주소의 &u= 가 먼저라 바꿔 넣을 수 있었다)
    // &u= 는 헤더가 없는 직접 호출(key 를 가진 쪽)에서만 쓴다.
    if (command === "선택") {
      return textResponse(
        await chooseDonation(
          blob,
          channel,
          chatUser || url.searchParams.get("u"),
          parts.slice(1).join(" "),
        ),
      );
    }

    if (command === "기록초기화") {
      return textResponse("기록초기화는 관리자 화면에서만 할 수 있습니다.");
    }

    // 수량 해석("먹어3")에 쓰는 현재 스택 읽기부터 적립까지 한 덩어리로 처리한다.
    if (command === "추가" || command === "차감" || command === "빼기") {
      return await withStackGuard(blob, channel, async () => {
        const action = command === "추가" ? "추가" : "차감";
        const stack = await readStack(blob, channel);
        const parsed = fixGluedAmount(
          splitItemAndAmount(parts.slice(1)),
          stack,
        );
        if (!parsed.item) {
          return textResponse(
            command === "추가"
              ? "사용법 : !스택 추가 [항목] [숫자 (생략가능, 소수 가능)]"
              : "사용법 : !스택 차감 (빼기) [항목] [숫자 (생략가능, 소수 가능)]",
          );
        }
        if (!parsed.valid) {
          return textResponse(
            `수량은 0보다 큰 숫자로 입력해주세요. (예: !스택 ${command} ${parsed.item} 2)`,
          );
        }
        if (action === "추가" && endsWithBareNumber(parsed.item)) {
          return textResponse(
            `항목 이름(\"${parsed.item}\") 끝에 숫자가 포함되어 있어 추가하지 않았습니다.`,
          );
        }

        // 흡연/금연, 먹어/먹지마는 후원과 같은 상쇄 규칙으로 추가한다.
        if (action === "추가") {
          const offsetReply = await addWithOffset(
            blob,
            channel,
            parsed.item,
            parsed.amount,
            historyMeta,
          );
          if (offsetReply !== null) return textResponse(offsetReply);
        }

        const result = await applyStackAction(
          blob,
          channel,
          action,
          parsed.item,
          parsed.amount,
          historyMeta,
        );
        return textResponse(result.message, 200);
      });
    }

    if (command === "삭제") {
      const result = await applyStackAction(
        blob,
        channel,
        "삭제",
        parts.slice(1).join(" "),
        undefined,
        historyMeta,
      );
      return textResponse(result.message, 200);
    }

    if (command === "초기화") {
      const result = await applyStackAction(
        blob,
        channel,
        "초기화",
        undefined,
        undefined,
        historyMeta,
      );
      return textResponse(result.message, 200);
    }

    // 항목 하나만 조회: "!스택 흡연" → "🚬 흡연 3"
    const stack = await readStack(blob, channel);
    const asked = normalizeItem(requestedQuery);
    if (Object.hasOwn(stack, asked) || hasEmoji(asked)) {
      return textResponse(`${label(asked)} ${roundAmount(stack[asked] || 0)}`);
    }

    return textResponse(
      "알 수 없는 명령입니다. (추가/차감/삭제/초기화, 또는 항목 이름)",
      200,
    );
  }
}

// Main (HTTP)

export default async function (req: Request): Promise<Response> {
  const { blob } = await import("https://esm.town/v/std/blob");
  countRun().catch(() => {}); // Val Town 하루 실행 한도 확인용 (기다리지 않음)
  return handleRequest(req, blob);
}

export async function handleRequest(
  req: Request,
  blob: BlobStore,
): Promise<Response> {
  const url = new URL(req.url);

  // 불법 복제 및 타 채널 도용 방지 (Domain Lock, Secret Guard & Channel Lock)
  const authCheck = verifyDeploymentAuthorization(url, req);
  if (!authCheck.authorized) {
    reportSecurityIncident(
      blob,
      url,
      req,
      authCheck.reason || "비인가 접근 차단",
    ).catch(() => {});
    const isNightbot =
      (url.pathname === "/" || !url.pathname.startsWith("/admin")) &&
      url.searchParams.has("ch") && !url.pathname.startsWith("/api/");
    if (isNightbot) {
      return applyGlobalSecurityHeaders(
        textResponse(`⛔ ${authCheck.reason}`),
        url,
      );
    }
    return applyGlobalSecurityHeaders(
      jsonResponse({
        ok: false,
        error: authCheck.reason,
        copyright: "Copyright (c) 2026 Stevenkyjin. All rights reserved.",
      }, 403),
      url,
    );
  }

  // 모니터링/크론/시스템 경로가 아닌 공개 엔드포인트에 대한 고속 플러딩(DDoS) 방어
  // Nightbot 명령(ch 파라미터)은 모든 시청자가 Nightbot 서버의 한 IP 로 들어오므로
  // IP 가 아니라 채널+유저로 제한한다. (안 그러면 붐비는 방송에서 전체 명령이 막힌다)
  const isNightbotCmd =
    (url.pathname === "/" || !url.pathname.startsWith("/admin")) &&
    url.searchParams.has("ch") && !url.pathname.startsWith("/api/");
  const isExempt = url.pathname === "/health" ||
    url.pathname === "/ping" ||
    url.pathname === "/sw.js" ||
    url.pathname === TELEGRAM_WEBHOOK_PATH ||
    url.pathname === "/admin/announcement-run-due" ||
    url.pathname === "/api/donation"; // 투네이션 중계(DONATION_API_SECRET 인증)는 한 IP 로 몰리므로 면제

  if (!isExempt) {
    const rateCheck = isNightbotCmd
      ? checkCommandRateLimit(req)
      : checkRateLimit(req);
    if (rateCheck.limited) {
      reportSecurityIncident(
        blob,
        url,
        req,
        `고속 플러딩 감지 (초당 요청 한도 초과, 차단 대기 ${
          rateCheck.retryAfter ?? 10
        }초)`,
      ).catch(() => {});
      return applyGlobalSecurityHeaders(
        textResponse(
          "⏳ 요청이 너무 빠릅니다. 잠시 뒤 다시 시도해 주세요.",
          429,
          {
            "retry-after": String(rateCheck.retryAfter ?? 10),
          },
        ),
        url,
      );
    }
  }

  try {
    const res = await route(req, url, blob);
    return applyGlobalSecurityHeaders(res, url);
  } catch (err) {
    // 스택 잠금을 얻지 못해 실행하지 않은 경우 (core.ts LockBusyError, 1.3.0)
    // 아무것도 바뀌지 않았으므로 다시 하면 된다. Nightbot 명령은 채팅 안내, 그 밖에는 503.
    // (503 이면 후원 중계기·06시 크론이 다시 보낸다)
    if (err instanceof LockBusyError) {
      const isNightbot =
        (url.pathname === "/" || !url.pathname.startsWith("/admin")) &&
        url.searchParams.has("ch") && !url.pathname.startsWith("/api/");
      if (isNightbot) {
        return applyGlobalSecurityHeaders(
          textResponse(
            isNightbotTimer(req)
              ? ""
              : "⏳ 다른 처리와 겹쳤어요. 잠시 뒤 다시 해 주세요.",
          ),
          url,
        );
      }
      return applyGlobalSecurityHeaders(
        jsonResponse({ ok: false, retry: true, error: err.message }, 503, {
          "retry-after": "5",
        }),
        url,
      );
    }
    console.error("서버 내부 오류:", maskSensitive(String(err)));
    const isNightbot =
      (url.pathname === "/" || !url.pathname.startsWith("/admin")) &&
      url.searchParams.has("ch") && !url.pathname.startsWith("/api/");
    if (isNightbot) {
      return applyGlobalSecurityHeaders(
        textResponse(
          isNightbotTimer(req)
            ? ""
            : "⚠️ 일시적인 서버 오류가 발생했어요. 잠시 뒤 다시 시도해 주세요.",
        ),
        url,
      );
    }
    return applyGlobalSecurityHeaders(
      jsonResponse({ ok: false, error: "서버 내부 오류가 발생했습니다." }, 500),
      url,
    );
  }
}

async function route(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  // /admin 은 로그인한 관리자만 볼 수 있다. (기록 조회 포함)
  if (url.pathname === "/admin") {
    // Nightbot OAuth 의 기본 Redirect URI 도 /admin 이다.
    // 브라우저 JS가 query string 을 정리하기 전에 서버에서 code/state 를 먼저 처리한다.
    if (
      url.searchParams.has("state") &&
      (url.searchParams.has("code") || url.searchParams.has("error"))
    ) {
      return handleNightbotOAuthCallback(url, blob);
    }

    // ?logout=1 : 관리자 화면의 로그아웃 버튼이 가짜 계정으로 요청한다.
    // 처음에는 401 로 인증을 요구하고, 가짜 계정으로 다시 오면 성공시킨다.
    if (url.searchParams.has("logout")) {
      return isLogoutCredential(req)
        ? jsonResponse({ ok: true, message: "로그아웃했습니다." })
        : unauthorizedResponse();
    }

    const adminUser = await getAuthenticatedAdminUser(req);

    // ?login=1 은 브라우저 로그인 창을 띄우기 위한 주소다.
    // 로그인 창을 같은 경로(/admin)에서 띄워야 이후 요청에도 인증 정보가 함께 간다.
    if (url.searchParams.has("login")) {
      if (!adminUser) return unauthorizedResponse();
      const back = new URL(url.href);
      back.searchParams.delete("login");
      return redirectResponse(back.pathname + back.search);
    }

    // 관리자 화면은 로그인한 사람만 볼 수 있다.
    // 로그인 창을 닫거나 로그아웃한 뒤에는 JSON 대신 안내 화면을 보여준다.
    if (!adminUser) return adminLoginPage(url.searchParams.has("loggedout"));
    return htmlResponse(renderAdminHtml(), 200, NO_FRAME_HEADERS);
  }
  if (url.pathname === "/monitor") {
    // 방송 화면은 저장된 모양과 지금 숫자를 페이지에 같이 넣어 보낸다.
    // 그래서 주소를 넣자마자(숫자를 따로 받아 오기 전에) 바로 그려진다.
    if (url.searchParams.get("ch")?.trim()) {
      const channel = getValidatedChannel(url.searchParams.get("ch"));
      const [look, stack] = channel
        ? await Promise.all([
          readMonitorLook(blob, channel).catch(() => null),
          readStack(blob, channel).catch(() => null),
        ])
        : [null, null];
      const items = stack
        ? Object.entries(stack).map(([item, count]) => ({ item, count }))
        : null;
      // 배지 끌어 옮기기 스크립트와 저장된 자리를 같이 넣는다. (monitor_drag.ts)
      return htmlResponse(
        await withMonitorDrag(
          renderMonitorHtml(true, look, items),
          blob,
          channel,
        ),
      );
    }
    // 방송 화면 설정 화면은 관리자 저장 버튼이 있어서 iframe 에 넣지 못하게 한다. (방송 화면 자체는 그대로)
    return htmlResponse(renderMonitorHtml(false), 200, NO_FRAME_HEADERS);
  }

  // ── 후원 목표 바 (goal.ts) ──────────────────────────────────
  // /goal?ch= : OBS 방송 화면용 투명 오버레이 (공개). 채널이 없거나 잘못되면 빈 페이지.
  if (url.pathname === "/goal") {
    const channel = getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return htmlResponse("<!doctype html><title>후원 목표</title>", 200);
    }
    return htmlResponse(renderGoalOverlay(channel));
  }
  // /api/goal?ch= : 방송 화면이 10초마다 읽는 현재 모금액/목표 (공개, 읽기 전용)
  if (url.pathname === "/api/goal") {
    if (req.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
        Allow: "GET",
      });
    }
    const channel = getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return jsonResponse(
        { ok: false, error: "유효하지 않은 채널명입니다." },
        400,
      );
    }
    return jsonResponse({
      ok: true,
      channel,
      ...(await goalSnapshot(blob, channel)),
    });
  }
  // /admin/goal : 목표 금액 설정 (관리자). GET=폼, POST=저장.
  if (url.pathname === "/admin/goal") {
    if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
    if (req.method === "GET") {
      const channel = getValidatedChannel(url.searchParams.get("ch")) ||
        PRIMARY_CHANNEL;
      const target = await readGoalTarget(blob, channel);
      return htmlResponse(
        renderGoalAdmin(channel, target),
        200,
        NO_FRAME_HEADERS,
      );
    }
    if (req.method !== "POST") {
      return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
        Allow: "GET, POST",
      });
    }
    if (!sameOrigin(req, url)) return forbiddenResponse();
    const body = await readJsonBody(req);
    const channel = getValidatedChannel(
      (body as { channel?: unknown })?.channel,
    );
    if (!channel) {
      return jsonResponse(
        { ok: false, error: "유효하지 않은 채널명입니다." },
        400,
      );
    }
    const target = sanitizeTarget((body as { target?: unknown })?.target);
    await writeGoalTarget(blob, channel, target);
    return jsonResponse({ ok: true, channel, target });
  }

  // ── 시청자 참여: 즉석 추첨기 오버레이 & API (engagement.ts) ────────
  if (url.pathname === "/draw" || url.pathname === "/overlay/draw") {
    return htmlResponse(renderDrawOverlay());
  }
  if (url.pathname === "/api/draw") {
    return jsonResponse({ ok: true, ...(await readDrawState(blob)) });
  }

  // ── 시청자 참여: 채팅 활력왕 중간집계 API (GET /api/chat-activity) ────────
  if (url.pathname === "/api/chat-activity") {
    const chatAct = await readChatActivityState(blob).catch(() => ({
      videoId: undefined,
      authors: {},
    }));
    const topChatters = getTopChatters(chatAct, 20).map((c) => ({
      ...c,
      durationMs: getChatterDurationMs(c),
      durationText: formatDurationKst(getChatterDurationMs(c)),
    }));
    const topWatchers = getTopWatchers(chatAct, 20).map((w) => ({
      author: w.author,
      count: w.count,
      durationMs: w.durationMs,
      durationText: formatDurationKst(w.durationMs),
      firstAt: w.firstAt,
      lastAt: w.lastAt,
    }));
    const validAuthors = Object.entries(chatAct.authors)
      .filter(([id, a]) => !isNightbotUser(a.author, id))
      .map(([_, a]) => a);
    const totalCount = validAuthors.reduce((sum, a) => sum + a.count, 0);
    return jsonResponse({
      ok: true,
      videoId: chatAct.videoId,
      totalChatters: validAuthors.length,
      totalMessages: totalCount,
      topChatters,
      topWatchers,
    });
  }

  // ── 방송 실시간 요약 API (GET /api/summary) ────────────────────────
  if (url.pathname === "/api/summary") {
    const force = url.searchParams.get("force") === "1";
    if (force) {
      const adminUser = await getAuthenticatedAdminUser(req);
      const cronKey = checkAnnouncementCronKey(req);
      const stackKey = checkStackApiKey(req);
      if (!adminUser && !cronKey && !stackKey) {
        return forbiddenResponse();
      }
    }
    const text = await generateStreamSummary(blob, force);
    return jsonResponse({
      ok: true,
      summary: text,
      geminiConfigured:
        !!(typeof Deno !== "undefined" ? Deno.env.get("GEMINI_API_KEY") : "")
          ?.trim(),
      geminiError: lastGeminiError || undefined,
    });
  }

  // ── 시청자 참여: 출석체크 현황 API (GET /api/attendance) ──────────────
  if (url.pathname === "/api/attendance") {
    const st = await readAttendanceState(blob);
    const list = Object.values(st.entries).sort((a, b) => a.seq - b.seq);
    return jsonResponse({
      ok: true,
      dayKey: st.dayKey,
      total: st.total,
      entries: list,
    });
  }

  // ── 도배 채금 60분 상향 소급 적용 API (GET /api/retroactive-spam-timeout) ──
  if (url.pathname === "/api/retroactive-spam-timeout") {
    const adminUser = await getAuthenticatedAdminUser(req);
    if (!adminUser) return unauthorizedResponse();
    const res = await applyRetroactiveSpamTimeouts(blob, url, 3600);
    return jsonResponse({
      ok: true,
      message: `${res.updated.length}명에게 60분 채금을 소급 적용했습니다.`,
      updated: res.updated,
    });
  }

  // ── 시청자 참여: 출석체크 직통 경로 (GET /attendance?ch=...&user=...) ──
  if (url.pathname === "/attendance") {
    const rawUser =
      (url.searchParams.get("user") || url.searchParams.get("name") ||
        nightbotUserName(req) || "").trim();
    if (!rawUser) {
      const st = await readAttendanceState(blob);
      const list = Object.values(st.entries).sort((a, b) => a.seq - b.seq);
      if (!list.length) {
        return textResponse(
          "📌 오늘 아직 출석한 시청자가 없어요. (!출석 으로 1등을 노려보세요!)",
        );
      }
      const top10 = list.slice(0, 10).map((e) => `${e.seq}등.${e.author}`).join(
        " ",
      );
      return textResponse(
        `📋 오늘 출석 명단 (총 ${st.total}명): ${top10}${
          st.total > 10 ? ` 외 ${st.total - 10}명` : ""
        }`,
      );
    }
    const channel = getValidatedChannel(url.searchParams.get("ch")) ||
      PRIMARY_CHANNEL;
    if (
      !checkNightbotApiKey(req) && !(await checkChannelKey(req, channel, blob))
    ) {
      return forbiddenResponse();
    }
    const res = await recordAttendance(blob, rawUser, rawUser);
    if (res.isFirst) {
      return textResponse(
        `🎉 ${res.entry.author}님, 오늘 ${res.entry.seq}번째 출석 완료! (총 ${res.total}명)`,
      );
    }
    return textResponse(
      `📌 ${res.entry.author}님은 이미 오늘 ${res.entry.seq}번째로 출석하셨어요!`,
    );
  }
  // 짧은 주소 /m/<토큰>: 긴 주소와 같은 방송 화면. 페이지 안에도 채널 이름은 넣지 않는다.
  // 없는(바뀐) 토큰이면 방송에 아무것도 안 보이도록 빈 투명 페이지를 준다.
  const shortMatch = url.pathname.match(/^\/m\/([^/]+)\/?$/);
  if (shortMatch) {
    const token = shortMatch[1];
    const channel = await channelOfMonitorToken(blob, token);
    if (!channel) {
      return htmlResponse(
        `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>방송 화면 주소가 바뀌었어요</title>` +
          `<style>html,body{margin:0;background:transparent;color-scheme:normal}</style></head><body></body></html>`,
        404,
      );
    }
    const [look, stack] = await Promise.all([
      readMonitorLook(blob, channel).catch(() => null),
      readStack(blob, channel).catch(() => null),
    ]);
    const items = stack
      ? Object.entries(stack).map(([item, count]) => ({ item, count }))
      : null;
    // 배지 끌어 옮기기 스크립트와 저장된 자리를 같이 넣는다. 채널 이름 대신 토큰만 넣는다. (monitor_drag.ts)
    return htmlResponse(
      await withMonitorDrag(
        renderMonitorHtml(true, look, items, token),
        blob,
        channel,
        token,
      ),
    );
  }
  if (url.pathname === "/admin/api-usage") {
    return handleApiUsage(req, blob);
  }
  if (url.pathname === "/admin/telegram") {
    return handleTelegram(req, url, blob);
  }
  // 텔레그램 알림 버튼 · /status. 텔레그램 서버가 부르고, 봇 토큰에서 만든 비밀값 헤더로 확인한다. (관리자 로그인 없음)
  if (url.pathname === TELEGRAM_WEBHOOK_PATH) {
    return handleTelegramWebhook(req, blob, {
      resolve: (action, verb, who) =>
        resolveTelegramButton(blob, action, verb, who),
      status: () => telegramStatusBody(blob),
      command: telegramCommands(blob, url), // /today · /stack · /pending · /stackoff · /say … (tg_commands.ts)
    });
  }
  if (url.pathname === "/admin/monitor-token") {
    return handleMonitorToken(req, url, blob);
  }
  if (
    url.pathname === "/api/monitor-look" ||
    url.pathname === "/admin/monitor-look"
  ) {
    return handleMonitorLook(req, url, blob);
  }
  // 방송 화면에서 끌어 옮긴 배지 자리 저장 (monitor_drag.ts)
  if (url.pathname === "/api/monitor-pos") {
    return handleMonitorPos(req, url, blob);
  }

  // 알림용 서비스워커. 반드시 최상위 경로(/sw.js)에서 내려줘야 사이트 전체를 담당한다.
  if (url.pathname === "/sw.js") {
    return new Response(SERVICE_WORKER_JS, {
      headers: {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-cache",
        "service-worker-allowed": "/",
        "x-content-type-options": "nosniff",
      },
    });
  }

  // 직접 헬스체크 (Nightbot 명령이나 채팅을 거치지 않는 무해한 상태 확인 전용 엔드포인트)
  if (url.pathname === "/health" || url.pathname === "/ping") {
    const start = Date.now();
    try {
      await blob.getJSON("health_ping").catch(() => null);
      const kstIso = new Date(Date.now() + 9 * 3_600_000).toISOString().replace(
        "Z",
        "+09:00",
      );
      return jsonResponse({
        ok: true,
        service: "aguking-stack",
        version: "2.4.17",
        latencyMs: Date.now() - start,
        timestamp: kstIso,
      });
    } catch (err) {
      return jsonResponse({
        ok: false,
        error: String(err),
      }, 503);
    }
  }

  // 예전 주소로 들어오거나 이미 공유된 링크를 눌러도 통합된 화면으로 보낸다.
  if (url.pathname === "/history") {
    return redirectResponse("/admin" + url.search);
  }

  if (url.pathname === "/api/stack") {
    // 방송 화면이 계속 부르는 곳이라, 크론이 멈춰도 여기서 상태를 확인한다. (3분에 한 번, 기다리지 않음)
    if (req.method === "GET") checkHealth(blob).catch(() => {});
    // 방송 화면(&look=1) 응답에는 끌어 옮긴 배지 자리(pos)도 실어 보낸다. (monitor_drag.ts)
    return withMonitorPos(
      req,
      url,
      blob,
      await handleStackJsonApi(req, url, blob),
    );
  }
  if (url.pathname === "/api/donation") {
    const res = await handleDonationApi(req, url, blob);
    // 상태 점검 카드용: 마지막 후원 수신 (인증 실패는 기록하지 않음)
    if (req.method === "POST" && res.status !== 401 && res.status !== 403) {
      const body = await res.clone().json().catch(() => null);
      await recordDonation(blob, res.status, body).catch(() => {});
      // 적립 실패 알림은 donation.ts 가 채널 락을 푼 뒤 보낸다. ([확인 완료] [적립] [보류])
    }
    if (res.status === 401 || res.status === 403) {
      reportSecurityIncident(
        blob,
        url,
        req,
        "후원 중계 API 비밀키 불일치 (비인가 요청 차단)",
      ).catch(() => {});
    }
    return res;
  }
  if (url.pathname === "/api/history") {
    return handleHistoryJsonApi(req, url, blob);
  }

  if (url.pathname === "/admin/nightbot-connect") {
    return handleNightbotOAuthConnect(req, url, blob);
  }
  // NIGHTBOT_REDIRECT_URI 를 /nightbot/callback 으로 지정한 경우에도 동작한다.
  if (url.pathname === "/nightbot/callback") {
    return handleNightbotOAuthCallback(url, blob);
  }
  // 백업·복원, 상태 점검, 선택 대기 후원
  const opsRes = await handleOps(req, url, blob);
  if (opsRes) return opsRes;

  if (url.pathname === "/admin/nightbot-regulars") {
    return handleNightbotRegulars(req, url, blob);
  }
  if (
    url.pathname === "/admin/nightbot-timers" ||
    url.pathname === "/admin/nightbot-commands"
  ) {
    const handler = url.pathname.endsWith("commands")
      ? handleNightbotCommands
      : handleNightbotTimers;
    return handler(req, url, blob);
  }
  if (url.pathname === "/admin/nightbot-status") {
    return handleNightbotStatus(req, url, blob);
  }
  if (url.pathname === "/admin/nightbot-disconnect" && req.method === "POST") {
    return handleNightbotDisconnect(req, url, blob);
  }
  if (url.pathname === "/privacy" || url.pathname === "/terms") {
    return new Response(
      `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>개인정보처리방침 - aguk1ing</title></head><body style="font-family:sans-serif;padding:2rem;line-height:1.6"><h1>개인정보처리방침 (Privacy Policy)</h1><p>aguk1ing은 YouTube 라이브 채팅 관리 및 모더레이션 기능을 위해 필요한 최소한의 OAuth 토큰만을 사용하며, 사용자 개인정보를 외부에 제공하거나 판매하지 않습니다.</p></body></html>`,
      { headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
  if (url.pathname === "/admin/youtube-connect") {
    return handleYoutubeConnect(req, url, blob);
  }
  if (url.pathname === "/youtube/callback") {
    return handleYoutubeCallback(url, blob);
  }
  if (url.pathname === "/admin/youtube-status") {
    return handleYoutubeStatus(req, url, blob);
  }
  if (url.pathname === "/admin/youtube-disconnect" && req.method === "POST") {
    return handleYoutubeDisconnect(req, url, blob);
  }
  if (url.pathname === "/admin/youtube-ban" && req.method === "POST") {
    return handleYoutubeBan(req, url, blob);
  }
  if (url.pathname === "/admin/youtube-unban" && req.method === "POST") {
    return handleYoutubeUnban(req, url, blob);
  }
  if (
    url.pathname === "/admin/youtube-permanent-bans" ||
    url.pathname === "/api/bans/permanent"
  ) {
    return handleYoutubePermanentBans(req, url, blob);
  }
  if (
    (url.pathname === "/admin/youtube-match-bans" ||
      url.pathname === "/api/bans/match") &&
    req.method === "POST"
  ) {
    return handleYoutubeMatchBans(req, url, blob);
  }
  if (
    (url.pathname === "/admin/youtube-permanent-ban-save" ||
      url.pathname === "/api/bans/permanent/save") &&
    req.method === "POST"
  ) {
    return handleYoutubePermanentBanSave(req, url, blob);
  }
  if (url.pathname === "/admin/announce") {
    return handleAdminAnnouncement(req, url, blob);
  }
  if (url.pathname === "/admin/send-stack") {
    return handleAdminSendStack(req, url, blob);
  }
  if (url.pathname === "/admin/announcement-data") {
    return handleAnnouncementAdminData(req, url, blob);
  }
  if (url.pathname === "/admin/announcement-preset") {
    return handleAnnouncementPreset(req, url, blob);
  }
  if (url.pathname === "/admin/announcement-schedule") {
    return handleAnnouncementSchedule(req, url, blob);
  }
  if (url.pathname === "/admin/announcement-run-due") {
    const res = await handleAnnouncementRunDue(req, url, blob);
    if (res.status === 401 || res.status === 403) {
      reportSecurityIncident(
        blob,
        url,
        req,
        "크론 송출 API 비밀키 불일치 (비인가 요청 차단)",
      ).catch(() => {});
    }
    // 같은 1분 크론으로 엑셀 자동 타이머도 맞춘다. (인증된 호출일 때만)
    // 예약 공지 처리가 실패(500)해도 타이머는 따로 맞춘다. 403·405 는 인증 실패라 건너뛴다.
    if (res.ok) await recordRunDue(blob).catch(() => {});
    if (res.ok || res.status >= 500) {
      // Cloudflare Workers 요청 수 추정용 (1분 크론 한 번 = 요청 한 번). 인증된 호출만 센다.
      countWorker();
      await syncExcelTimer(blob, url)
        .catch((err) => console.error("엑셀 자동 타이머 오류:", String(err)));
      // 점검 중인 봇의 타이머 끄기/다시 켜기 (점검 상태가 바뀌었을 때만 Nightbot 을 부른다. !엑셀 온/오프도 여기서)
      await syncBotTimers(blob, url)
        .then(() => reportResolved(blob, "bot_timers"))
        .catch((err) =>
          reportProblem(blob, "bot_timers", "점검 타이머 끄기·켜기 오류", {
            quote: String(err),
            hint:
              "관리 화면 봇 탭에서 Nightbot 연결을 확인해 주세요. 1분마다 다시 시도해요.",
          }, { level: "warning" })
        );
      // 상태 점검이 실패해도 이미 끝난 예약 공지 결과를 500 으로 바꾸지 않는다.
      await checkHealth(blob)
        .catch((err) => console.error("상태 점검 오류:", String(err)));
    }
    return res;
  }

  // GET /api/diag → 종합 점검 실행 및 보안 감사 결과 반환 (인증 필요)
  if (url.pathname === "/api/diag" || url.pathname === "/admin/diag") {
    const adminUser = await getAuthenticatedAdminUser(req);
    const cronKey = checkAnnouncementCronKey(req);
    const stackKey = checkStackApiKey(req);
    if (!adminUser && !cronKey && !stackKey) return unauthorizedResponse();
    await clearLegacySecurityAlerts(blob).catch(() => {});
    const diag = await runFullDiagnostics(blob);
    // 보안 감사: 저장소 내 활성 채널 및 설정 점검
    const stackKeys = await listBlobKeys(blob, "stack_");
    const channels = stackKeys.map((k) => k.key.replace(/^stack_/, ""));
    const autoReset =
      await blob.getJSON("auto_reset_channels").catch(() => ({})) || {};
    const alerts = await blob.getJSON("telegram_alerts").catch(() => ({})) ||
      {};
    const activeAlertKeys = Object.keys(alerts).filter((k) =>
      !k.startsWith("sec_intrusion_")
    );
    const monitorTokens =
      await blob.getJSON("monitor_tokens").catch(() => ({})) || {};
    const securityLogs = await readSecurityAuditLogs(blob).catch(() => []);
    const savedBans = await listSavedBans(blob).catch(() => []);
    const chatAct = await readChatActivityState(blob).catch(() => ({
      authors: {},
    }));
    const topChatters = getTopChatters(chatAct, 10);
    return jsonResponse({
      ok: true,
      diag,
      audit: {
        activeChannels: channels,
        autoResetChannels: autoReset,
        monitorTokensCount: Object.keys(monitorTokens).length,
        activeAlerts: activeAlertKeys,
        recentIncidents: securityLogs.slice(0, 10),
        recentBans: savedBans.slice(0, 10),
        topChatters,
      },
    });
  }

  // GET /admin/security-logs | /api/security-logs → 최근 보안 차단 감사 로그 전체 반환 (인증 필요)
  if (
    url.pathname === "/admin/security-logs" ||
    url.pathname === "/api/security-logs"
  ) {
    const isAdmin = await getAuthenticatedAdminUser(req);
    const cronKey = checkAnnouncementCronKey(req);
    const stackKey = checkStackApiKey(req);
    if (!isAdmin && !cronKey && !stackKey) return unauthorizedResponse();
    const logs = await readSecurityAuditLogs(blob).catch(() => []);
    return jsonResponse({
      ok: true,
      count: logs.length,
      logs,
    });
  }

  // GET/POST /api/stream/check | /admin/stream-check → 실시간 방송 상태 확인 및 즉시 갱신 (0초 트리거)
  // 관리자 로그인, x-announcement-key, x-stack-key 인증 시 YouTube 즉시 실시간 조회를 실행합니다.
  if (
    url.pathname === "/api/stream/check" ||
    url.pathname === "/admin/stream-check"
  ) {
    const adminUser = await getAuthenticatedAdminUser(req);
    const cronKey = checkAnnouncementCronKey(req);
    const stackKey = checkStackApiKey(req);
    const canForce = !!(adminUser || cronKey || stackKey);
    const force = url.searchParams.get("force") === "1" ||
      req.method === "POST" || canForce;
    if (force && canForce) {
      await processStreamReminders(blob, url, true).catch((err) =>
        console.error("실시간 방송 점검 오류:", String(err))
      );
    }
    const status = await streamStatus(blob);
    return jsonResponse({
      ok: true,
      live: status.live,
      title: status.title,
      suffix: status.suffix,
      lines: status.lines,
      forced: force && canForce,
    });
  }

  // GET /admin/channels → 채널 입력칸 드롭다운용 목록 (스택·기록·key·초기화·점검 설정이 있는 채널)
  if (url.pathname === "/admin/channels") {
    if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
    const names = new Set<string>([PRIMARY_CHANNEL]);
    const add = (raw: unknown) => {
      const ch = getValidatedChannel(raw);
      if (ch) names.add(ch);
    };
    for (const prefix of ["stack_", "history_"]) {
      try {
        for (const { key } of await listBlobKeys(blob, prefix)) {
          // 예전 버전이 남긴 잠금 키(stack_guard_<채널>)는 채널이 아니다. 잠금 모양이면 치운다.
          // (이름만 보고 빼면 "guard_" 로 시작하는 진짜 채널이 목록에서 사라진다)
          if (
            prefix === "stack_" && key.startsWith(LEGACY_STACK_GUARD_PREFIX)
          ) {
            const value = await blob.getJSON(key).catch(() => null);
            if (isLockMark(value)) {
              await blob.delete(key).catch(() => {});
              continue;
            }
          }
          add(key.slice(prefix.length));
        }
      } catch {
        // 목록을 못 읽어도 나머지 출처로 채운다.
      }
    }
    const [keys, autoReset, maint] = await Promise.all([
      readChannelKeys(blob),
      readAutoResetChannels(blob),
      getMaintenanceState(blob),
    ]);
    Object.keys(keys).forEach(add);
    autoReset.forEach(add);
    maint.channels.forEach(add);
    const channels = [...names].sort((a, b) =>
      a === PRIMARY_CHANNEL
        ? -1
        : b === PRIMARY_CHANNEL
        ? 1
        : a.localeCompare(b, "ko")
    ).map((name) => ({
      name,
      primary: name === PRIMARY_CHANNEL,
      key: !!keys[name],
      autoReset: autoReset.includes(name),
      maintenance: maint.full || maint.all || maint.channels.includes(name) ||
        maint.excel.includes(name),
    }));
    return jsonResponse({ ok: true, channels });
  }

  // GET  /admin/channel-settings?ch=  → 채널별 key·매일 초기화 상태
  // POST /admin/channel-settings { channel, action: "regen-key" | "delete-key" | "auto-reset", on? }
  if (url.pathname === "/admin/channel-settings") {
    const settingsAdmin = await getAuthenticatedAdminUser(req);
    if (!settingsAdmin) return unauthorizedResponse();
    let ch: string | null;
    if (req.method === "POST") {
      if (!sameOrigin(req, url)) return forbiddenResponse();
      const body = await readJsonBody(req);
      ch = getValidatedChannel(body?.channel);
      if (!ch) {
        return jsonResponse(
          { ok: false, error: "채널명이 올바르지 않습니다." },
          400,
        );
      }
      const target = ch;
      const action = body?.action;
      const on = body?.on;
      if (
        action !== "regen-key" && action !== "delete-key" &&
        !(action === "auto-reset" && typeof on === "boolean")
      ) {
        return jsonResponse(
          { ok: false, error: "알 수 없는 요청입니다." },
          400,
        );
      }
      // 읽고-바꾸고-쓰는 사이에 다른 관리자의 변경을 덮어쓰지 않게 잠금 안에서 처리한다.
      // 반환값 = 텔레그램 "관리 변경" 알림 제목 (바뀐 것이 없으면 빈 값)
      const changed = await withBlobGuard(
        blob,
        SETTINGS_GUARD_KEY,
        async () => {
          if (action === "regen-key" || action === "delete-key") {
            const keys = await readChannelKeys(blob);
            const had = !!keys[target];
            if (action === "regen-key") keys[target] = newChannelKey();
            else delete keys[target];
            await blob.setJSON(CHANNEL_KEYS_KEY, keys);
            return action === "regen-key"
              ? (had ? "채널 key 다시 만듦" : "채널 key 만듦")
              : (had ? "채널 key 삭제" : "");
          }
          const list = new Set(await readAutoResetChannels(blob));
          const was = list.has(target);
          if (on) list.add(target);
          else list.delete(target);
          await blob.setJSON(AUTO_RESET_KEY, [...list]);
          return was === on ? "" : `06시 자동 초기화 ${on ? "켬" : "끔"}`;
        },
      );
      if (changed) {
        await notifyEvent(blob, "admin", changed, {
          facts: [actorFact("admin", settingsAdmin), `채널 ${target}`],
          lines: action === "regen-key"
            ? [
              "예전 key 는 바로 막혀요. Nightbot 명령어·타이머가 새 key 로 바뀌었는지 확인해 주세요.",
            ]
            : [],
        });
      }
    } else {
      ch = getValidatedChannel(url.searchParams.get("ch"));
      if (!ch) {
        return jsonResponse(
          { ok: false, error: "채널명이 올바르지 않습니다." },
          400,
        );
      }
    }
    const [keys, autoReset] = await Promise.all([
      readChannelKeys(blob),
      readAutoResetChannels(blob),
    ]);
    return jsonResponse({
      ok: true,
      channel: ch,
      key: keys[ch] || null,
      autoReset: autoReset.includes(ch),
      autoResetChannels: autoReset,
    });
  }

  // GET /admin/maintenance-status?ch=  → 전체/채널별 점검 상태
  if (url.pathname === "/admin/maintenance-status") {
    if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
    const state = await getMaintenanceState(blob);
    const ch = getValidatedChannel(url.searchParams.get("ch"));
    return jsonResponse(maintenanceBody(state, ch));
  }

  // POST /admin/maintenance  { on, scope: "full" | "all" | "channel" | "excel", channel? }
  //   full: 모든 기능 점검 · all: 모든 채널 점검 · channel: 이 채널 스택봇 · excel: 이 채널 엑셀봇
  // scope 가 없으면 예전처럼 모든 채널 점검으로 처리한다.
  if (url.pathname === "/admin/maintenance" && req.method === "POST") {
    const maintAdmin = await getAuthenticatedAdminUser(req);
    if (!maintAdmin) return unauthorizedResponse();
    if (!sameOrigin(req, url)) return forbiddenResponse();
    const body = await readJsonBody(req);
    if (!body || typeof body.on !== "boolean") {
      return jsonResponse(
        { ok: false, error: "on(boolean)이 필요합니다." },
        400,
      );
    }
    const scope: MaintenanceScope =
      body.scope === "full" || body.scope === "channel" ||
        body.scope === "excel"
        ? body.scope
        : "all";
    let target: string | null = null;
    if (scope === "channel" || scope === "excel") {
      target = getValidatedChannel(body.channel);
      if (!target) {
        return jsonResponse(
          { ok: false, error: "채널명이 올바르지 않습니다." },
          400,
        );
      }
    }
    const r = await changeMaintenance(
      blob,
      url,
      scope,
      body.on,
      target,
      actorFact("admin", maintAdmin),
    );
    const shown = target ?? getValidatedChannel(body.channel);
    return jsonResponse({
      ...maintenanceBody(r.state, shown),
      timers: r.timers,
      timerError: r.timerError,
    });
  }

  // GET /admin/police-data?ch= | /api/police/data?ch= → 폴리스 대시보드 데이터 조회
  if (
    url.pathname === "/admin/police-data" || url.pathname === "/api/police/data"
  ) {
    const adminUser = await getAuthenticatedAdminUser(req);
    if (!adminUser) return unauthorizedResponse();
    const ch = getValidatedChannel(url.searchParams.get("ch")) ||
      PRIMARY_CHANNEL;
    const data = await getPoliceData(blob, ch);
    return jsonResponse(data);
  }

  // POST /admin/police-action | /api/police/action → 폴리스 대시보드 관리 작업
  if (
    (url.pathname === "/admin/police-action" ||
      url.pathname === "/api/police/action") &&
    req.method === "POST"
  ) {
    const adminUser = await getAuthenticatedAdminUser(req);
    if (!adminUser) return unauthorizedResponse();
    if (!sameOrigin(req, url)) return forbiddenResponse();
    const body = await readJsonBody(req);
    if (!body || typeof body.action !== "string") {
      return jsonResponse({ ok: false, error: "action이 필요합니다." }, 400);
    }
    const ch = getValidatedChannel(body.channel) || PRIMARY_CHANNEL;
    const action = body.action;

    if (action === "toggle") {
      const enabled = Boolean(body.enabled);
      await setReportEnabled(blob, ch, enabled);
      return jsonResponse({
        ok: true,
        message: `신고 기능이 ${
          enabled ? "켜졌습니다 (ON)" : "꺼졌습니다 (OFF)"
        }.`,
      });
    }

    if (action === "block") {
      const caller = String(body.caller || "").trim();
      if (!caller) {
        return jsonResponse({
          ok: false,
          error: "차단할 닉네임을 입력해주세요.",
        }, 400);
      }
      const res = await blockReporter(blob, ch, caller);
      return jsonResponse({
        ok: true,
        message: `${caller} 사용자가 블랙리스트에 추가되었습니다.`,
        list: res.list,
      });
    }

    if (action === "unblock") {
      const caller = String(body.caller || "").trim();
      if (!caller) {
        return jsonResponse({
          ok: false,
          error: "해제할 닉네임을 입력해주세요.",
        }, 400);
      }
      const res = await unblockReporter(blob, ch, caller);
      return jsonResponse({
        ok: true,
        message: `${caller} 사용자의 차단이 해제되었습니다.`,
        list: res.list,
      });
    }

    if (action === "protect") {
      const target = String(body.target || "").trim();
      if (!target) {
        return jsonResponse({
          ok: false,
          error: "보호할 닉네임을 입력해주세요.",
        }, 400);
      }
      const res = await protectTarget(blob, ch, target);
      return jsonResponse({
        ok: true,
        message:
          `${target} 님이 피신고자 보호 대상(화이트리스트)으로 등록되었습니다.`,
        list: res.list,
      });
    }

    if (action === "unprotect") {
      const target = String(body.target || "").trim();
      if (!target) {
        return jsonResponse({
          ok: false,
          error: "해제할 닉네임을 입력해주세요.",
        }, 400);
      }
      const res = await unprotectTarget(blob, ch, target);
      return jsonResponse({
        ok: true,
        message: `${target} 님의 피신고자 보호 대상 등록이 해제되었습니다.`,
        list: res.list,
      });
    }

    if (action === "resetAll") {
      await clearReports(blob);
      await clearReportLogs(blob, ch);
      return jsonResponse({
        ok: true,
        message: "모든 신고 기록(집계 및 상세 로그)이 초기화되었습니다.",
      });
    }

    if (action === "resetTarget") {
      const target = String(body.target || "").trim();
      if (!target) {
        return jsonResponse({
          ok: false,
          error: "초기화할 대상을 지정해주세요.",
        }, 400);
      }
      await clearReports(blob, target);
      await clearReportLogs(blob, ch, target);
      return jsonResponse({
        ok: true,
        message: `${target} 대상의 신고 기록이 초기화되었습니다.`,
      });
    }

    if (action === "deleteLog") {
      const logId = String(body.logId || "").trim();
      if (!logId) {
        return jsonResponse({
          ok: false,
          error: "삭제할 로그 ID가 필요합니다.",
        }, 400);
      }
      await deleteReportLog(blob, ch, logId);
      return jsonResponse({
        ok: true,
        message: "선택한 신고 로그가 삭제되었습니다.",
      });
    }

    return jsonResponse({ ok: false, error: "알 수 없는 작업입니다." }, 400);
  }

  // 시간 기준 운영에서는 YouTube 연동을 쓰지 않는다.
  // 남아 있는 워커나 Push 알림이 들어오면 로그에서 바로 보이도록 410으로 응답한다.
  if (
    url.pathname === "/youtube-check" ||
    url.pathname.startsWith("/youtube-webhook")
  ) {
    return jsonResponse({
      ok: false,
      error:
        "YouTube 자동 초기화는 사용하지 않습니다. (매일 06:00 초기화로 운영)",
    }, 410);
  }

  // 여기까지 오지 않은 주소 중 Nightbot 요청이 아닌 것은 404.
  // Nightbot 명령·타이머 주소는 / 이고 항상 ?ch= 가 붙는다. 예전에 다른 경로로 만든 명령어도
  // ?ch= 가 있으면 그대로 동작하게 둔다. (/favicon.ico 같은 요청이 상태 점검을 부르지 않게)
  if (
    url.pathname.startsWith("/admin") ||
    (url.pathname !== "/" && !url.searchParams.has("ch"))
  ) {
    return textResponse("페이지를 찾을 수 없습니다.", 404);
  }

  // Nightbot 명령어·타이머 요청도 방송 중에 계속 오므로 상태를 확인한다. (3분에 한 번, 기다리지 않음)
  checkHealth(blob).catch(() => {});
  return handleNightbotRequest(req, url, blob);
}
