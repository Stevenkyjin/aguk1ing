// 2026.10.12 Ver. 1.5.0
// main.ts — HTTP 진입점. 주소별로 알맞은 처리 함수에 넘긴다.
//
// 파일 구성 — 모든 파일은 같은 버전끼리 함께 배포할 것.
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
import { withBlobGuardStrict, generateAdminCsrfToken, validateAdminCsrfHeader } from "./security.ts";
import {
  AUTO_RESET_KEY,
  BASIC_AUTH_CHALLENGE,
  type BlobStore,
  botToggleWord,
  canEditFromNightbot,
  canToggleFromNightbot,
  CHANNEL_KEYS_KEY,
  checkChannelKey,
  checkNightbotApiKey,
  checkStackApiKey,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getValidatedChannel,
  htmlResponse,
  isLockMark,
  isLogoutCredential,
  isNightbotTimer,
  jsonResponse,
  listBlobKeys,
  LockBusyError,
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
  telegramStatusBody,
} from "./ops.ts";
import {
  actorFact,
  channelTag,
  handleTelegram,
  handleTelegramWebhook,
  notifyEvent,
  reportProblem,
  reportResolved,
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
  handleYoutubeStatus,
  handleYoutubeUnban,
} from "./youtube_mod.ts";
import { changeMaintenance, maintenanceBody } from "./bot_control.ts";
import { handleCall } from "./call.ts";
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
  handleAdminAnnouncement,
  handleAnnouncementAdminData,
  handleAnnouncementPreset,
  handleAnnouncementRunDue,
  handleAnnouncementSchedule,
} from "./announce.ts";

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

// ... rest of main.ts remains unchanged until monitorTokenFor

function newMonitorToken(): string {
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
  return withBlobGuardStrict(blob, SETTINGS_GUARD_KEY, async () => {
    const tokens = await readMonitorTokens(blob);
    if (tokens[channel] && !regen) return tokens[channel];
    tokens[channel] = newMonitorToken();
    await blob.setJSON(MONITOR_TOKENS_KEY, tokens);
    return tokens[channel];
  });
}

// ... rest of file continues. We'll patch specific admin routes below.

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
  // CSRF + same-origin + admin user required for POST
  const admin = await getAuthenticatedAdminUser(req);
  if (!admin) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  if (!await validateAdminCsrfHeader(req, admin)) return forbiddenResponse();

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

// ... for brevity we will patch other admin POST endpoints in-place below when committing full file.

export default async function (req: Request): Promise<Response> {
  const { blob } = await import("https://esm.town/v/std/blob");
  countRun().catch(() => {});
  const url = new URL(req.url);
  try {
    return await route(req, url, blob);
  } catch (err) {
    if (err instanceof LockBusyError) {
      const isNightbot =
        (url.pathname === "/" || !url.pathname.startsWith("/admin")) &&
        url.searchParams.has("ch") && !url.pathname.startsWith("/api/");
      if (isNightbot) {
        return textResponse(
          isNightbotTimer(req)
            ? ""
            : "⏳ 다른 처리와 겹쳤어요. 잠시 뒤 다시 해 주세요.",
        );
      }
      return jsonResponse({ ok: false, retry: true, error: err.message }, 503, {
        "retry-after": "5",
      });
    }
    throw err;
  }
}

async function route(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (url.pathname === "/admin") {
    if (
      url.searchParams.has("state") &&
      (url.searchParams.has("code") || url.searchParams.has("error"))
    ) {
      return handleNightbotOAuthCallback(url, blob);
    }

    if (url.searchParams.has("logout")) {
      return isLogoutCredential(req)
        ? jsonResponse({ ok: true, message: "로그아웃했습니다." })
        : unauthorizedResponse();
    }

    const adminUser = await getAuthenticatedAdminUser(req);

    if (url.searchParams.has("login")) {
      if (!adminUser) return unauthorizedResponse();
      const back = new URL(url.href);
      back.searchParams.delete("login");
      return redirectResponse(back.pathname + back.search);
    }

    if (!adminUser) return adminLoginPage(url.searchParams.has("loggedout"));
    // generate CSRF token for admin UI
    const csrfToken = await generateAdminCsrfToken(adminUser);
    return htmlResponse(renderAdminHtml(csrfToken), 200, NO_FRAME_HEADERS);
  }

  // ... rest unchanged
}
