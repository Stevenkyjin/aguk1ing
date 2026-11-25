// 2026.11.21 Ver. 2.4.31
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// youtube_mod.ts — YouTube 생방송 채금/숨김 (liveChatBans) + OAuth 연결 관리.
// main.ts 가 80,000자 제한을 넘지 않도록 분리했다. 패턴은 nightbot_oauth.ts 와 같다.
//
//   - OAuth: Google OAuth2 (scope: youtube.force-ssl). 스패너(모더레이터) 계정으로 1회 로그인.
//     토큰은 blob youtube_oauth_tokens 에 저장 (백업 화이트리스트에 없으므로 자동 제외 = 재연결 필요).
//   - 차단(/ban): 숨김 + 영구 차단. liveChatMessages.list 로 해당 작성자의 최근 메시지를 찾아
//     delete (최대 10개)한 뒤 liveChatBans permanent 로 영구 차단한다.
//   - 채금(/tempchat): POST /youtube/v3/liveChat/bans (할당량 약 50). 채널 소유자/모더레이터 토큰만 가능.
//     type temporary(기본 300초, 타임아웃) · permanent(영구 채금)
//   - 닉네임 → 채널ID 변환: liveChatMessages.list 로 최근 채팅을 뒤져 찾는다 (방송 중일 때만).
//     채널ID(UC...)를 직접 주면 조회 없이 바로 차단 (오차단 없음, 권장).
//   - liveChatId: 현재 방송의 activeLiveChatId. announce.ts 와 같은 방식
//     (playlistItems → videos) 으로 찾는다. 방송이 없으면 실행 불가.
//
// 1.3.1: Google 이 refresh token 을 거부하면(invalid_grant) 기록에 revokedAt 을 남기고
//   더 이상 갱신을 시도하지 않는다. 텔레그램에는 상태형 문제(youtube_oauth)로 알리고,
//   다시 연결하면 "해결됨"으로 닫는다. 관리 화면 상태도 "연결됨" 대신 다시 연결 필요로 보인다.
//   7일마다 끊긴다면 GCP OAuth 동의 화면이 "테스트" 상태인 것 → "프로덕션"으로 게시.
// 1.3.2: /unban 을 채금할 때의 표시 이름으로도 할 수 있다. (전에는 이름을 banId 로 그대로 보내 400)
//   같은 사람의 기록이 여러 개면 가장 최근 것을 쓰고, 해제하거나 무효로 확인되면 기록을 지운다.
//   이미 시간이 지난 타임아웃은 API 를 부르지 않고 "이미 풀렸어요"로 답한다.
// 1.3.3: banUser 에 nameHint 를 받는다. /ban 은 채널ID로 부르기 때문에 전에는 기록의 이름이 비었다.
//   listSavedBans 추가 (텔레그램 /unban 을 대상 없이 쓰면 저장된 채금 목록).
//
// 환경 변수 (비밀값은 코드에 박지 않는다)
//   YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET — GCP OAuth 클라이언트 (웹 애플리케이션)
//   YOUTUBE_REDIRECT_URI — 기본 `${origin}/youtube/callback`
//   YOUTUBE_CHANNEL_ID — 대상 채널 (announce.ts 와 같은 기본값)
//   YOUTUBE_API_KEY — liveChatId 찾을 때 fallback용 (없어도 OAuth 토큰으로 조회 가능)
import {
  type BlobStore,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getJSONOr,
  jsonResponse,
  listBlobKeys,
  redirectResponse,
  sameOrigin,
  textResponse,
  unauthorizedResponse,
  withBlobGuard,
} from "./core.ts";
import {
  actorFact,
  clearProblem,
  notifyEvent,
  reportProblem,
  reportResolved,
} from "./notify.ts";
import { kstFullNow } from "./shared.ts";
import { countYouTube } from "./usage.ts";
import {
  addMessages,
  chatEnabled,
  finalizeBuckets,
  readChatState,
  YT_CHAT_STATE_KEY,
} from "./ytchat.ts";

const YT_TOKEN_KEY = "youtube_oauth_tokens";
const YT_STATE_PREFIX = "youtube_oauth_state_";
const YT_STATE_TTL_MS = 10 * 60 * 1000;
const YT_REFRESH_GUARD_KEY = "youtube_oauth_refresh_guard";
const YT_STATE_CLEANUP_MAX = 20;
const YT_FETCH_TIMEOUT_MS = 10_000;
export const YT_BAN_PREFIX = "youtube_ban_"; // banId 저장: youtube_ban_<videoId>_<targetChannelId> → { banId, ... } (해제용, 백업 제외)
const YT_BAN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const YT_PROBLEM_KEY = "youtube_oauth"; // notify.ts 상태형 문제 키
const timeout = () => AbortSignal.timeout(YT_FETCH_TIMEOUT_MS);

const YT_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
const YT_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const YT_TOKEN_URL = "https://oauth2.googleapis.com/token";
const YT_REVOKE_URL = "https://oauth2.googleapis.com/revoke";

const REVOKED_MSG =
  "YouTube 연결이 끊겼어요 (토큰 만료 또는 취소). 관리 화면에서 YouTube를 다시 연결해 주세요.";

// 다시 시도해도 낫지 않는 오류: 관리자가 다시 연결해야 한다
export class YoutubeRevokedError extends Error {}

type YtTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
};

type YtTokenRecord = {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  scope: string;
  expiresAt: number;
  updatedAt: string;
  email?: string;
  // 연결한 계정이 방송 채널(YOUTUBE_CHANNEL_ID) 소유 계정인지 (1.3.0. 경고 표시용)
  ownsTarget?: boolean;
  // Google 이 refresh token 을 거부한 시각 (invalid_grant, 1.3.1). 다시 연결하면 사라진다.
  revokedAt?: string;
};

// youtube.force-ssl 은 연결한 계정의 YouTube 전체(영상·댓글·채널 설정)를 다룰 수 있는 넓은 권한이고,
// 채금·메시지 삭제 API 에는 이보다 좁은 권한이 없다. 그래서 채널 소유 계정 대신
// 모더레이터 전용 계정을 연결하도록 연결할 때와 상태 화면에서 알린다.
const OWNER_WARNING =
  "방송 채널 소유 계정으로 연결했어요. 이 권한은 계정 전체를 다룰 수 있어서, 채팅 모더레이터 전용 계정으로 다시 연결하는 것을 권장해요.";

type YtState = { createdAt: number; by?: string };

function ytConfig(
  url: URL,
): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  channelId: string;
} {
  return {
    clientId: (Deno.env.get("YOUTUBE_CLIENT_ID") || "").trim(),
    clientSecret: (Deno.env.get("YOUTUBE_CLIENT_SECRET") || "").trim(),
    redirectUri:
      (Deno.env.get("YOUTUBE_REDIRECT_URI") || `${url.origin}/youtube/callback`)
        .trim(),
    channelId: (Deno.env.get("YOUTUBE_CHANNEL_ID") || "").trim() ||
      "UC1LiqB9tfyRge5fZ2-7BTVQ",
  };
}

async function readYtRecord(
  blob: Pick<BlobStore, "getJSON">,
): Promise<YtTokenRecord | null> {
  const raw = await getJSONOr<unknown>(blob, YT_TOKEN_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<YtTokenRecord>;
  if (!r.accessToken || typeof r.accessToken !== "string") return null;
  return {
    accessToken: r.accessToken,
    refreshToken: typeof r.refreshToken === "string" ? r.refreshToken : "",
    tokenType: typeof r.tokenType === "string" ? r.tokenType : "Bearer",
    scope: typeof r.scope === "string" ? r.scope : "",
    expiresAt: Number.isFinite(Number(r.expiresAt)) ? Number(r.expiresAt) : 0,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
    ...(typeof r.email === "string" ? { email: r.email } : {}),
    ...(r.ownsTarget === true ? { ownsTarget: true } : {}),
    ...(typeof r.revokedAt === "string" ? { revokedAt: r.revokedAt } : {}),
  };
}

// 텔레그램에 상태형 문제로 알린다. (같은 문제는 한 스레드, 20분→40분→… 재알림)
// 알림이 실패해도 원래 오류는 그대로 돌려준다.
async function reportRevoked(blob: BlobStore): Promise<YoutubeRevokedError> {
  await reportProblem(blob, YT_PROBLEM_KEY, "YouTube 연결이 끊겼어요", {
    lines: ["/ban · /tempchat · /unban 과 관리 화면 채금이 동작하지 않아요."],
    hint:
      "관리 화면에서 YouTube를 다시 연결해 주세요. 7일마다 끊긴다면 Google Cloud OAuth 동의 화면을 '프로덕션'으로 게시하세요.",
  }, { level: "warning" }).catch(() => {});
  return new YoutubeRevokedError(REVOKED_MSG);
}

async function requestYtToken(
  params: Record<string, string>,
): Promise<YtTokenResponse> {
  const res = await fetch(YT_TOKEN_URL, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams(params).toString(),
    signal: timeout(),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok || !data || typeof data !== "object") {
    // refresh token 이 만료·취소됨. 콜백(코드 교환)에서 나도 콜백이 모든 오류를 받아 youtube=error 로 돌린다.
    if (
      res.status === 400 &&
      (data as { error?: unknown } | null)?.error === "invalid_grant"
    ) {
      throw new YoutubeRevokedError(REVOKED_MSG);
    }
    throw new Error(`YouTube OAuth HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return data as YtTokenResponse;
}

async function saveYtTokens(
  blob: Pick<BlobStore, "setJSON">,
  token: YtTokenResponse,
  previous: YtTokenRecord | null,
): Promise<YtTokenRecord> {
  const accessToken = typeof token.access_token === "string"
    ? token.access_token
    : "";
  if (!accessToken) {
    throw new Error("Google에서 access token을 받지 못했습니다.");
  }
  // Google 은 갱신할 때 보통 새 refresh_token 을 주지 않는다 → 이전 것 유지
  const refreshToken = typeof token.refresh_token === "string"
    ? token.refresh_token
    : (previous?.refreshToken || "");
  const expiresIn = Number(token.expires_in);
  // revokedAt 은 일부러 옮기지 않는다 (새 토큰을 받았다 = 연결이 살아 있다)
  const record: YtTokenRecord = {
    accessToken,
    refreshToken,
    tokenType: typeof token.token_type === "string"
      ? token.token_type
      : "Bearer",
    scope: typeof token.scope === "string"
      ? token.scope
      : (previous?.scope || ""),
    expiresAt: Date.now() +
      (Number.isFinite(expiresIn) && expiresIn > 0
        ? expiresIn * 1000
        : 60 * 60 * 1000),
    updatedAt: new Date().toISOString(),
    ...(previous?.email ? { email: previous.email } : {}),
    ...(previous?.ownsTarget ? { ownsTarget: true } : {}),
  };
  await blob.setJSON(YT_TOKEN_KEY, record);
  return record;
}

async function refreshYtToken(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
  url: URL,
  record: YtTokenRecord,
): Promise<YtTokenRecord> {
  if (!record.refreshToken) {
    throw new Error(
      "YouTube refresh token이 없습니다. 관리 화면에서 다시 연결해주세요.",
    );
  }
  const cfg = ytConfig(url);
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error(
      "YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET 환경변수가 필요합니다.",
    );
  }
  const token = await requestYtToken({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: "refresh_token",
    refresh_token: record.refreshToken,
  });
  return await saveYtTokens(blob, token, record);
}

// 만료 10분 전이면 갱신
function needsRefresh(r: YtTokenRecord): boolean {
  return !r.expiresAt || r.expiresAt - Date.now() <= 10 * 60 * 1000;
}

export async function getYoutubeAccessToken(
  blob: BlobStore,
  url: URL,
  forceRefresh = false,
): Promise<string> {
  let record = await readYtRecord(blob);
  if (!record) {
    throw new Error(
      "YouTube가 연결되어 있지 않습니다. 관리자 화면에서 YouTube 연결을 먼저 해주세요.",
    );
  }
  // 이미 끊긴 걸 알면 Google 에 다시 묻지 않는다.
  if (record.revokedAt) throw await reportRevoked(blob);
  if (forceRefresh || needsRefresh(record)) {
    const stale = record.accessToken;
    try {
      record = await withBlobGuard(blob, YT_REFRESH_GUARD_KEY, async () => {
        const latest = await readYtRecord(blob);
        if (!latest) {
          throw new Error(
            "YouTube가 연결되어 있지 않습니다. 관리자 화면에서 YouTube 연결을 먼저 해주세요.",
          );
        }
        if (latest.revokedAt) throw new YoutubeRevokedError(REVOKED_MSG);
        if (
          latest.accessToken !== stale && !needsRefresh(latest) && !forceRefresh
        ) return latest;
        if (!forceRefresh && !needsRefresh(latest)) return latest;
        try {
          return await refreshYtToken(blob, url, latest);
        } catch (err) {
          if (err instanceof YoutubeRevokedError) {
            await blob.setJSON(YT_TOKEN_KEY, {
              ...latest,
              revokedAt: new Date().toISOString(),
            });
          }
          throw err;
        }
      }, { staleMs: 20_000, attempts: 40, settleMs: 250 });
    } catch (err) {
      // 알림은 잠금 밖에서 (notify.ts 원칙)
      if (err instanceof YoutubeRevokedError) throw await reportRevoked(blob);
      throw err;
    }
  }
  return record.accessToken;
}

async function cleanupStates(blob: BlobStore): Promise<void> {
  let budget = YT_STATE_CLEANUP_MAX;
  for (const entry of await listBlobKeys(blob, YT_STATE_PREFIX)) {
    if (budget <= 0) return;
    const raw = await blob.getJSON(entry.key).catch(() => null) as {
      createdAt?: unknown;
    } | null;
    const created = Number(raw?.createdAt);
    if (Number.isFinite(created) && Date.now() - created < YT_STATE_TTL_MS) {
      continue;
    }
    await blob.delete(entry.key);
    budget--;
  }
}

export async function handleYoutubeConnect(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  const cfg = ytConfig(url);
  if (!cfg.clientId || !cfg.clientSecret) {
    return textResponse(
      "Vercel 환경변수 YOUTUBE_CLIENT_ID 와 YOUTUBE_CLIENT_SECRET 을 먼저 설정해주세요.",
      500,
    );
  }
  const state = crypto.randomUUID().replace(/-/g, "");
  await blob.setJSON(
    YT_STATE_PREFIX + state,
    { createdAt: Date.now(), by: adminUser.slice(0, 100) } as YtState,
  );
  await cleanupStates(blob).catch(() => {});
  const auth = new URL(YT_AUTH_URL);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("client_id", cfg.clientId);
  auth.searchParams.set("redirect_uri", cfg.redirectUri);
  auth.searchParams.set("scope", YT_SCOPE);
  auth.searchParams.set("access_type", "offline");
  auth.searchParams.set("prompt", "consent"); // refresh_token 매번 받기
  auth.searchParams.set("state", state);
  return redirectResponse(auth.toString());
}

export async function handleYoutubeCallback(
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const state = (url.searchParams.get("state") || "").trim();
  const back = new URL("/admin", url.origin);
  if (!state || !/^[0-9a-f]{32}$/i.test(state)) {
    back.searchParams.set("youtube", "error");
    return redirectResponse(back.pathname + back.search);
  }
  const key = YT_STATE_PREFIX + state;
  const pending = await getJSONOr<YtState | null>(blob, key, null);
  await blob.delete(key);
  if (
    !pending || !Number.isFinite(pending.createdAt) ||
    Date.now() - pending.createdAt > YT_STATE_TTL_MS
  ) {
    back.searchParams.set("youtube", "error");
    return redirectResponse(back.pathname + back.search);
  }
  if (url.searchParams.get("error")) {
    back.searchParams.set(
      "youtube",
      url.searchParams.get("error") === "access_denied" ? "denied" : "error",
    );
    return redirectResponse(back.pathname + back.search);
  }
  const code = (url.searchParams.get("code") || "").trim();
  if (!code) {
    back.searchParams.set("youtube", "error");
    return redirectResponse(back.pathname + back.search);
  }
  try {
    const cfg = ytConfig(url);
    const token = await requestYtToken({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: "authorization_code",
      redirect_uri: cfg.redirectUri,
      code,
    });
    const rec = await saveYtTokens(blob, token, null);
    // 연결 계정 이메일 확인 (실패해도 연결은 유지)
    const extra: Partial<YtTokenRecord> = {};
    try {
      const me = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { authorization: `Bearer ${rec.accessToken}` },
        signal: timeout(),
      });
      if (me.ok) {
        const j = await me.json() as { email?: unknown };
        if (typeof j.email === "string") extra.email = j.email;
      }
    } catch { /* 무시 */ }
    // 방송 채널 소유 계정인지 (channels.list mine=true, 1단위)
    try {
      const mine = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?" +
          new URLSearchParams({ part: "id", mine: "true" }),
        {
          headers: { authorization: `Bearer ${rec.accessToken}` },
          signal: timeout(),
        },
      );
      countYouTube(1);
      if (mine.ok) {
        const j = await mine.json() as { items?: { id?: unknown }[] };
        extra.ownsTarget = (j.items ?? []).some((it) =>
          it.id === cfg.channelId
        );
      }
    } catch { /* 무시 */ }
    if (Object.keys(extra).length) {
      await blob.setJSON(YT_TOKEN_KEY, { ...rec, ...extra });
    }
    // 끊김 문제가 열려 있었다면 "해결됨"으로 닫는다 (없으면 아무 일도 안 함)
    await reportResolved(blob, YT_PROBLEM_KEY).catch(() => {});
    back.searchParams.set("youtube", "connected");
    await notifyEvent(blob, "admin", "YouTube 연결", {
      facts: [actorFact("admin", pending.by)],
      lines: [
        "채금/숨김 API를 쓸 수 있어요.",
        extra.ownsTarget ? `⚠️ ${OWNER_WARNING}` : "",
      ],
    });
  } catch {
    back.searchParams.set("youtube", "error");
  }
  return redirectResponse(back.pathname + back.search);
}

export async function handleYoutubeStatus(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  const cfg = ytConfig(url);
  const configured = !!(cfg.clientId && cfg.clientSecret);
  const record = await readYtRecord(blob);
  const revoked = !!record?.revokedAt;
  return jsonResponse({
    ok: true,
    configured,
    connected: !!record && !revoked,
    ...(revoked ? { needsReconnect: true, revokedAt: record?.revokedAt } : {}),
    email: record?.email || "",
    expiresAt: record?.expiresAt || null,
    warning: record?.ownsTarget ? OWNER_WARNING : "",
    redirectUri: cfg.redirectUri,
    message: !configured
      ? "YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET 환경변수를 설정해주세요."
      : !record
      ? "YouTube가 아직 연결되지 않았습니다."
      : revoked
      ? REVOKED_MSG
      : "YouTube OAuth 연결됨",
  });
}

export async function handleYoutubeDisconnect(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const record = await readYtRecord(blob);
  if (record) {
    try {
      await fetch(YT_REVOKE_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: record.refreshToken || record.accessToken,
        }).toString(),
        signal: timeout(),
      });
    } catch { /* 로컬 해제는 계속 */ }
    await blob.delete(YT_TOKEN_KEY);
    // 일부러 해제한 것이니 열려 있던 끊김 문제는 조용히 지운다
    await clearProblem(blob, YT_PROBLEM_KEY).catch(() => {});
    await notifyEvent(blob, "admin", "YouTube 연결 해제", {
      facts: [actorFact("admin", adminUser)],
      lines: [
        "채금/숨김 기능이 멈춰요. 다시 쓰려면 관리 화면에서 연결해 주세요.",
      ],
    });
  }
  return jsonResponse({ ok: true, message: "YouTube 연결을 해제했습니다." });
}

// ── liveChatId 찾기 ───────────────────────────────────────────
// announce.ts checkYouTube 와 같은 방식: 업로드 목록 → videos 에서 방송 중 영상 → activeLiveChatId.
export async function getLiveChatId(
  blob: BlobStore,
  url: URL,
): Promise<{ videoId: string; liveChatId: string; title?: string }> {
  const accessToken = await getYoutubeAccessToken(blob, url);
  const cfg = ytConfig(url);
  const uploads = "UU" + cfg.channelId.slice(2);
  const listRes = await fetch(
    "https://www.googleapis.com/youtube/v3/playlistItems?" +
      new URLSearchParams({
        part: "contentDetails",
        playlistId: uploads,
        maxResults: "5",
      }),
    { headers: { authorization: `Bearer ${accessToken}` }, signal: timeout() },
  );
  countYouTube(1);
  if (listRes.status === 401) {
    await getYoutubeAccessToken(blob, url, true);
    throw new Error("YouTube 토큰을 갱신했습니다. 다시 시도해주세요.");
  }
  if (!listRes.ok) throw new Error(`YouTube playlistItems ${listRes.status}`);
  const list = await listRes.json() as {
    items?: { contentDetails?: { videoId?: string } }[];
  };
  const ids = (list.items ?? []).map((it) => it.contentDetails?.videoId).filter(
    (id): id is string => typeof id === "string"
  );
  if (!ids.length) {
    throw new Error("방송 중인 영상을 찾지 못했어요. (업로드 목록 비어 있음)");
  }
  const vRes = await fetch(
    "https://www.googleapis.com/youtube/v3/videos?" + new URLSearchParams({
      part: "liveStreamingDetails,snippet",
      id: ids.join(","),
    }),
    { headers: { authorization: `Bearer ${accessToken}` }, signal: timeout() },
  );
  countYouTube(1);
  if (!vRes.ok) throw new Error(`YouTube videos ${vRes.status}`);
  const data = await vRes.json() as {
    items?: {
      id?: string;
      snippet?: { title?: string; liveBroadcastContent?: string };
      liveStreamingDetails?: {
        activeLiveChatId?: string;
        actualStartTime?: string;
        actualEndTime?: string;
      };
    }[];
  };
  for (const v of data.items ?? []) {
    const d = v.liveStreamingDetails;
    if (
      v.id && d?.activeLiveChatId && d?.actualStartTime && !d?.actualEndTime
    ) {
      return {
        videoId: v.id,
        liveChatId: d.activeLiveChatId,
        title: v.snippet?.title,
      };
    }
  }
  throw new Error(
    "지금 방송 중인 영상이 없어요. 방송 중에만 채금/숨김이 돼요.",
  );
}

// 닉네임 → 채널ID. UC... 로 시작하면 그대로 둔다.
// @핸들로 부르면 channels.list(forHandle)로 먼저 정확히 찾는다 (1단위, 방송 여부 무관).
// 표시 이름과 핸들이 다를 수 있어서 @가 붙으면 여기를 먼저 본다. 못 찾으면 채팅 스캔으로 계속.
export async function resolveTargetChannelId(
  blob: BlobStore,
  url: URL,
  liveChatId: string,
  target: string,
): Promise<{ channelId: string; displayName?: string }> {
  const t = target.trim();
  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(t)) return { channelId: t };
  const accessToken = await getYoutubeAccessToken(blob, url);
  if (t.startsWith("@") && t.length > 1) {
    const handle = t.slice(1);
    const cRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?" +
        new URLSearchParams({ part: "id,snippet", forHandle: handle }),
      {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: timeout(),
      },
    );
    countYouTube(1); // channels.list 는 1단위
    if (cRes.status === 401) {
      await getYoutubeAccessToken(blob, url, true);
      throw new Error("YouTube 토큰을 갱신했습니다. 다시 시도해주세요.");
    }
    if (cRes.ok) {
      const cData = await cRes.json() as {
        items?: { id?: string; snippet?: { title?: string } }[];
      };
      const found = (cData.items ?? []).find((it) =>
        typeof it.id === "string" && it.id
      );
      if (found?.id) {
        return {
          channelId: found.id,
          displayName: typeof found.snippet?.title === "string"
            ? found.snippet.title
            : undefined,
        };
      }
    }
    // 핸들로 못 찾으면 아래 채팅 스캔으로 계속 (에러는 마지막에 한 번만)
  }
  // 채팅 작성자 중 표시 이름이 "정확히" 같은 사람만 찾는다. (대소문자·앞의 @ 무시)
  // 1.2.3 까지는 정확히 같은 사람이 없으면 이름에 입력값이 "들어 있는" 사람이 1명일 때 그 사람을 골랐다.
  // 짧은 입력이나 오타면 무관한 시청자가 영구 차단될 수 있어서, 이제는 후보만 알려 주고 차단하지 않는다.
  // 같은 표시 이름을 쓰는 채널이 둘 이상이면 고르지 않는다. (채널 ID 로 다시 하도록)
  const want = t.replace(/^@/, "").toLowerCase();
  const exact = new Map<string, string>(); // channelId → 표시 이름
  const similar = new Map<string, string>();
  let page = "";
  for (let i = 0; i < 5; i++) {
    const u = new URL(
      "https://www.googleapis.com/youtube/v3/liveChat/messages",
    );
    u.searchParams.set("liveChatId", liveChatId);
    u.searchParams.set("part", "snippet,authorDetails");
    u.searchParams.set("maxResults", "500");
    if (page) u.searchParams.set("pageToken", page);
    const res = await fetch(u, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: timeout(),
    });
    countYouTube(5); // list 는 호출당 5단위
    if (!res.ok) throw new Error(`YouTube 채팅 조회 ${res.status}`);
    const data = await res.json() as {
      nextPageToken?: string;
      items?: {
        authorDetails?: { channelId?: string; displayName?: string };
      }[];
    };
    for (const it of data.items ?? []) {
      const name = it.authorDetails?.displayName || "";
      const cid = it.authorDetails?.channelId || "";
      if (!cid) continue;
      const plain = name.replace(/^@/, "").toLowerCase();
      if (plain === want) exact.set(cid, name);
      else if (want && plain.includes(want) && similar.size < 5) {
        similar.set(cid, name);
      }
    }
    // 이 페이지까지 정확히 같은 사람을 찾았으면 더 읽지 않는다.
    if (exact.size) break;
    page = data.nextPageToken || "";
    if (!page) break;
  }
  if (exact.size === 1) {
    const [[channelId, displayName]] = [...exact];
    return { channelId, displayName };
  }
  const list = (m: Map<string, string>) =>
    [...m].map(([cid, name]) => `${name}(${cid})`).join(", ");
  if (exact.size > 1) {
    throw new Error(
      `"${target}" 이름을 쓰는 사람이 ${exact.size}명이에요: ${
        list(exact)
      }. 채널ID(UC...)로 다시 해 주세요.`,
    );
  }
  throw new Error(
    `채팅에서 "${target}" 와 정확히 같은 이름을 찾지 못했어요.` +
      (similar.size
        ? ` 비슷한 이름: ${
          list(similar)
        }. 정확한 이름·@핸들·채널ID(UC...)로 다시 해 주세요.`
        : " 정확한 @핸들 또는 채널ID(UC...)로 시도해주세요."),
  );
}

export type BanKind = "timeout" | "permanent";

// 채금 실행. timeout = 일시 (banDurationSeconds, 기본 300초), permanent = 영구.
// nameHint: 채널ID로 부를 때 기록에 남길 표시 이름 (/ban 처럼 이미 이름을 아는 경우, 1.3.3)
export async function banUser(
  blob: BlobStore,
  url: URL,
  target: string,
  kind: BanKind = "timeout",
  seconds = 300,
  reason = "",
  nameHint = "",
): Promise<
  {
    ok: true;
    channelId: string;
    displayName?: string;
    banId: string;
    videoId: string;
  }
> {
  const { videoId, liveChatId } = await getLiveChatId(blob, url);
  const resolved = await resolveTargetChannelId(blob, url, liveChatId, target);
  const channelId = resolved.channelId;
  const displayName = resolved.displayName || nameHint.trim() || undefined;
  const accessToken = await getYoutubeAccessToken(blob, url);
  const body: Record<string, unknown> = {
    snippet: {
      liveChatId,
      type: kind === "permanent" ? "permanent" : "temporary",
      bannedUserDetails: { channelId },
      ...(kind === "permanent"
        ? {}
        : { banDurationSeconds: Math.min(Math.max(seconds || 300, 1), 86400) }),
    },
  };
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/liveChat/bans?part=snippet",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: timeout(),
    },
  );
  countYouTube(50); // bans.insert 는 약 50단위
  const text = await res.text();
  if (res.status === 401) {
    await getYoutubeAccessToken(blob, url, true);
    throw new Error("YouTube 토큰을 갱신했습니다. 다시 시도해주세요.");
  }
  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        `권한 없음 (403): 스패너 계정이 이 방송 모더레이터인지 확인해주세요. ${
          text.slice(0, 200)
        }`,
      );
    }
    if (res.status === 404) {
      throw new Error(
        `대상을 찾지 못함 (404): 이미 나갔거나 잘못된 ID. ${
          text.slice(0, 200)
        }`,
      );
    }
    throw new Error(
      `YouTube 채금 실패 ${res.status}: ${text.slice(0, 300)}${
        reason ? ` (${reason})` : ""
      }`,
    );
  }
  let banId = "";
  try {
    banId = (JSON.parse(text) as { id?: unknown }).id as string || "";
  } catch { /* 무시 */ }
  if (banId) {
    const banReason = reason || (kind === "permanent" ? "채널에서 사용자 영구 숨김 (/ban)" : "채팅 금지");
    await blob.setJSON(YT_BAN_PREFIX + videoId + "_" + channelId, {
      banId,
      kind,
      seconds,
      at: new Date().toISOString(),
      displayName: displayName || "",
      reason: banReason,
    }).catch(() => {});
    if (kind === "permanent") {
      await savePermanentBan(blob, {
        channelId,
        displayName: displayName || "",
        banId,
        videoId,
        at: new Date().toISOString(),
        timestamp: Date.now(),
        reason: banReason,
        source: reason.includes("telegram") ? "telegram" : reason.includes("도배") ? "spam" : "admin",
      }).catch(() => {});
    }
  }
  return { ok: true, channelId, displayName, banId, videoId };
}

export type SavedBan = {
  channelId: string;
  displayName: string;
  kind: string;
  seconds: number;
  at: number;
  reason?: string;
  expired: boolean;
};

// 봇에 저장된 채금 기록 (최근 순, 7일 이내). 텔레그램 /unban 목록용 (1.3.3)
export async function listSavedBans(blob: BlobStore): Promise<SavedBan[]> {
  const out: SavedBan[] = [];
  const now = Date.now();
  for (const { key } of await listBlobKeys(blob, YT_BAN_PREFIX)) {
    const m = key.match(/_(UC[A-Za-z0-9_-]{20,})$/);
    if (!m) continue;
    const rec = await blob.getJSON(key).catch(() => null) as {
      banId?: unknown;
      kind?: unknown;
      seconds?: unknown;
      at?: unknown;
      displayName?: unknown;
      reason?: unknown;
    } | null;
    const at = Date.parse(String(rec?.at || ""));
    if (
      typeof rec?.banId !== "string" || !rec.banId || !Number.isFinite(at) ||
      now - at > YT_BAN_TTL_MS
    ) continue;
    const kind = String(rec.kind || "");
    const seconds = Number(rec.seconds) || 0;
    const reason = typeof rec?.reason === "string" ? rec.reason : "";
    out.push({
      channelId: m[1],
      displayName: typeof rec.displayName === "string" ? rec.displayName : "",
      kind,
      seconds,
      at,
      reason,
      expired: kind === "timeout" && seconds > 0 && at + seconds * 1000 < now,
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

// ── C. 영구 숨김(Permanent Ban) 영구 보존 DB 및 대조 매칭 모델 ──────────────────
export const YT_PERM_BAN_PREFIX = "yt_perm_ban_";

export type PermanentBanRecord = {
  channelId: string;
  displayName: string;
  banId?: string;
  videoId?: string;
  at: string;
  timestamp: number;
  kstTime: string;
  reason: string;
  source?: string;
};

export type BanMatchStatus = "matched" | "studio_only" | "bot_only";

export type BanMatchItem = {
  status: BanMatchStatus;
  statusLabel: string;
  displayName: string;
  channelId: string;
  handle?: string;
  reason: string;
  bannedAt: string;
  timestamp: number;
  kind: "permanent" | "timeout" | "unknown";
  source?: string;
};

export type BanMatchResult = {
  ok: true;
  summary: {
    totalStudio: number;
    totalBot: number;
    matchedCount: number;
    studioOnlyCount: number;
    botOnlyCount: number;
    analyzedAt: string;
  };
  items: BanMatchItem[];
};

// 영구 숨김 사용자 저장 (7일 TTL과 무관하게 영구 보존)
export async function savePermanentBan(
  blob: BlobStore,
  rec: {
    channelId: string;
    displayName?: string;
    banId?: string;
    videoId?: string;
    at?: string;
    timestamp?: number;
    reason?: string;
    source?: string;
  },
): Promise<PermanentBanRecord> {
  const ts = rec.timestamp || (rec.at ? Date.parse(rec.at) : Date.now()) || Date.now();
  const atIso = rec.at || new Date(ts).toISOString();
  const kstTime = kstFullNow(ts);
  const data: PermanentBanRecord = {
    channelId: rec.channelId,
    displayName: (rec.displayName || "").trim(),
    banId: rec.banId,
    videoId: rec.videoId,
    at: atIso,
    timestamp: ts,
    kstTime,
    reason: (rec.reason || "채널에서 사용자 영구 숨김 (/ban)").trim(),
    source: rec.source || "system",
  };
  await blob.setJSON(YT_PERM_BAN_PREFIX + rec.channelId, data).catch(() => {});
  return data;
}

// 영구 숨김 사용자 삭제 (차단 해제 시)
export async function deletePermanentBan(
  blob: BlobStore,
  channelId: string,
): Promise<boolean> {
  try {
    await blob.delete(YT_PERM_BAN_PREFIX + channelId);
    return true;
  } catch {
    return false;
  }
}

// 영구 숨김 사용자 목록 조회 (영구 보존 DB + 과거 yt_ban_* 소급 병합 및 병렬 배치 조회)
export async function listPermanentBans(blob: BlobStore): Promise<PermanentBanRecord[]> {
  const map = new Map<string, PermanentBanRecord>();

  // 1. 전용 영구 보존 DB 병렬 조회 (yt_perm_ban_*)
  const permKeyEntries = await listBlobKeys(blob, YT_PERM_BAN_PREFIX);
  const permResults = await Promise.all(
    permKeyEntries.map(async ({ key }) => {
      const cid = key.slice(YT_PERM_BAN_PREFIX.length);
      if (!cid) return null;
      const rec = await blob.getJSON(key).catch(() => null) as Partial<PermanentBanRecord> | null;
      if (!rec) return null;
      const ts = rec.timestamp || (rec.at ? Date.parse(rec.at) : 0);
      const record: PermanentBanRecord = {
        channelId: cid,
        displayName: String(rec.displayName || ""),
        banId: typeof rec.banId === "string" ? rec.banId : undefined,
        videoId: typeof rec.videoId === "string" ? rec.videoId : undefined,
        at: String(rec.at || new Date(ts || Date.now()).toISOString()),
        timestamp: ts || Date.now(),
        kstTime: rec.kstTime || kstFullNow(ts || Date.now()),
        reason: String(rec.reason || "영구 숨김 (/ban)"),
        source: rec.source || "bot",
      };
      return { cid, record };
    })
  );

  for (const item of permResults) {
    if (item) map.set(item.cid, item.record);
  }

  // 2. 과거 YT_BAN_PREFIX (yt_ban_*) 중 아직 DB에 없는 항목만 필터링하여 병렬 소급 병합 및 마이그레이션
  const banKeyEntries = await listBlobKeys(blob, YT_BAN_PREFIX);
  const unmigratedKeys = banKeyEntries.filter(({ key }) => {
    const m = key.match(/_(UC[A-Za-z0-9_-]{20,})$/);
    return m && !map.has(m[1]);
  });

  if (unmigratedKeys.length > 0) {
    const legacyResults = await Promise.all(
      unmigratedKeys.map(async ({ key }) => {
        const m = key.match(/_(UC[A-Za-z0-9_-]{20,})$/);
        if (!m) return null;
        const cid = m[1];
        const rec = await blob.getJSON(key).catch(() => null) as {
          banId?: unknown;
          kind?: unknown;
          seconds?: unknown;
          at?: unknown;
          displayName?: unknown;
          reason?: unknown;
        } | null;
        if (rec && rec.kind === "permanent") {
          const ts = Date.parse(String(rec.at || "")) || Date.now();
          const permRec: PermanentBanRecord = {
            channelId: cid,
            displayName: typeof rec.displayName === "string" ? rec.displayName : "",
            banId: typeof rec.banId === "string" ? rec.banId : undefined,
            at: String(rec.at || new Date(ts).toISOString()),
            timestamp: ts,
            kstTime: kstFullNow(ts),
            reason: typeof rec.reason === "string" && rec.reason ? rec.reason : "기존 영구 숨김 기록",
            source: "legacy_migration",
          };
          return { key, cid, permRec };
        }
        return null;
      })
    );

    for (const item of legacyResults) {
      if (item) {
        map.set(item.cid, item.permRec);
        await blob.setJSON(YT_PERM_BAN_PREFIX + item.cid, item.permRec).catch(() => {});
        await blob.delete(item.key).catch(() => {});
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.timestamp - a.timestamp);
}

// YouTube 스튜디오의 숨겨진 사용자 복사 텍스트 파싱
export function parseStudioHiddenInput(raw: string): {
  raw: string;
  channelId?: string;
  handle?: string;
  displayName: string;
}[] {
  const lines = raw.split(/[\r\n,;]+/);
  const out: { raw: string; channelId?: string; handle?: string; displayName: string }[] = [];
  const seen = new Set<string>();

  for (let line of lines) {
    line = line.trim();
    if (!line) continue;
    if (/^[xX×]$/.test(line)) continue;

    let channelId: string | undefined;
    let handle: string | undefined;
    let displayName = line;

    // URL 형식 매칭: https://www.youtube.com/channel/UC... or https://www.youtube.com/@handle
    const urlCid = line.match(/(?:youtube\.com\/channel\/)(UC[A-Za-z0-9_-]{20,})/i);
    if (urlCid) {
      channelId = urlCid[1];
    }
    const urlHandle = line.match(/(?:youtube\.com\/)(@[A-Za-z0-9._-]+)/i);
    if (urlHandle) {
      handle = urlHandle[1];
    }

    // 직접 Channel ID 매칭 (UC...)
    const directCid = line.match(/\b(UC[A-Za-z0-9_-]{20,})\b/);
    if (directCid) {
      channelId = directCid[1];
    }

    // 직접 @핸들 매칭
    const directHandle = line.match(/(@[A-Za-z0-9._-]+)/);
    if (directHandle) {
      handle = directHandle[1];
    }

    // 이름 (괄호 안의 핸들) 형태: "홍길동 (@gildong)"
    const nameWithHandle = line.match(/^([^(]+)\s*\((@[A-Za-z0-9._-]+)\)$/);
    if (nameWithHandle) {
      displayName = nameWithHandle[1].trim();
      handle = nameWithHandle[2].trim();
    } else if (line.startsWith("https://")) {
      displayName = handle || channelId || line;
    }

    const dedupKey = (channelId || handle || displayName).toLowerCase().replace(/^@/, "");
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    out.push({
      raw: line,
      channelId,
      handle,
      displayName,
    });
  }

  return out;
}

// 유튜브 스튜디오 명단과 봇 DB 대조 매칭
export async function matchBansWithStudio(
  blob: BlobStore,
  studioInput: string,
): Promise<BanMatchResult> {
  const permBans = await listPermanentBans(blob);
  const savedBans = await listSavedBans(blob);
  const studioEntries = parseStudioHiddenInput(studioInput);

  const matchedCids = new Set<string>();
  const items: BanMatchItem[] = [];

  for (const s of studioEntries) {
    const sNameNorm = s.displayName.replace(/^@/, "").toLowerCase();
    const sHandleNorm = s.handle ? s.handle.replace(/^@/, "").toLowerCase() : "";

    // 1. 영구 숨김 DB에서 매칭
    const foundPerm = permBans.find((b) => {
      if (s.channelId && b.channelId === s.channelId) return true;
      const bNameNorm = b.displayName.replace(/^@/, "").toLowerCase();
      if (sHandleNorm && bNameNorm === sHandleNorm) return true;
      if (sNameNorm && bNameNorm === sNameNorm) return true;
      return false;
    });

    if (foundPerm) {
      matchedCids.add(foundPerm.channelId);
      items.push({
        status: "matched",
        statusLabel: "🟢 일치",
        displayName: foundPerm.displayName || s.displayName,
        channelId: foundPerm.channelId,
        handle: s.handle,
        reason: foundPerm.reason || "영구 숨김 (/ban)",
        bannedAt: foundPerm.kstTime || kstFullNow(foundPerm.timestamp),
        timestamp: foundPerm.timestamp,
        kind: "permanent",
        source: foundPerm.source,
      });
      continue;
    }

    // 2. 임시 채금 기록에서 매칭 (과거 타임아웃 이력 확인)
    const foundSaved = savedBans.find((b) => {
      if (s.channelId && b.channelId === s.channelId) return true;
      const bNameNorm = b.displayName.replace(/^@/, "").toLowerCase();
      if (sHandleNorm && bNameNorm === sHandleNorm) return true;
      if (sNameNorm && bNameNorm === sNameNorm) return true;
      return false;
    });

    if (foundSaved) {
      matchedCids.add(foundSaved.channelId);
      items.push({
        status: "matched",
        statusLabel: "🟢 일치 (임시채금 이력)",
        displayName: foundSaved.displayName || s.displayName,
        channelId: foundSaved.channelId,
        handle: s.handle,
        reason: foundSaved.reason || `${Math.round(foundSaved.seconds / 60)}분 채금`,
        bannedAt: kstFullNow(foundSaved.at),
        timestamp: foundSaved.at,
        kind: foundSaved.kind === "permanent" ? "permanent" : "timeout",
      });
      continue;
    }

    // 3. 봇 DB에 없는 유튜브 스튜디오 단독 등록자
    items.push({
      status: "studio_only",
      statusLabel: "🟡 유튜브 단독",
      displayName: s.displayName,
      channelId: s.channelId || "",
      handle: s.handle,
      reason: "유튜브 스튜디오 직접 등록 (봇 기록 없음 - 스트리머/매니저 수동 차단)",
      bannedAt: "-",
      timestamp: 0,
      kind: "permanent",
    });
  }

  // 4. 봇 영구 DB에는 있으나 유튜브 스튜디오 명단에 없는 사용자 (봇 단독)
  for (const b of permBans) {
    if (!matchedCids.has(b.channelId)) {
      items.push({
        status: "bot_only",
        statusLabel: "🔴 봇 기록 단독",
        displayName: b.displayName || b.channelId,
        channelId: b.channelId,
        reason: b.reason || "영구 숨김 (/ban)",
        bannedAt: b.kstTime || kstFullNow(b.timestamp),
        timestamp: b.timestamp,
        kind: "permanent",
        source: b.source,
      });
    }
  }

  const matchedCount = items.filter((x) => x.status === "matched").length;
  const studioOnlyCount = items.filter((x) => x.status === "studio_only").length;
  const botOnlyCount = items.filter((x) => x.status === "bot_only").length;

  return {
    ok: true,
    summary: {
      totalStudio: studioEntries.length,
      totalBot: permBans.length,
      matchedCount,
      studioOnlyCount,
      botOnlyCount,
      analyzedAt: kstFullNow(),
    },
    items,
  };
}

// 채금 해제. target = 채널ID(UC...) · 채금할 때의 표시 이름 · banId
// 저장된 기록 중 가장 최근 것을 쓰고, 해제하거나 무효로 확인되면 기록을 지운다. (1.3.2)
export async function unbanUser(
  blob: BlobStore,
  url: URL,
  target: string,
): Promise<{ ok: true; note?: string }> {
  const t = target.trim();
  if (!t) throw new Error("해제할 대상(채널ID·이름·banId)을 적어 주세요.");
  const want = t.replace(/^@/, "").toLowerCase();
  const now = Date.now();

  type BanRec = {
    banId?: unknown;
    kind?: unknown;
    seconds?: unknown;
    at?: unknown;
    displayName?: unknown;
  };
  let best: {
    key: string;
    banId: string;
    kind: string;
    seconds: number;
    at: number;
  } | null = null;
  for (const { key } of await listBlobKeys(blob, YT_BAN_PREFIX)) {
    const rec = await blob.getJSON(key).catch(() => null) as BanRec | null;
    const at = Date.parse(String(rec?.at || ""));
    if (typeof rec?.banId !== "string" || !rec.banId || !Number.isFinite(at)) {
      continue;
    }
    if (rec.kind !== "permanent" && now - at > YT_BAN_TTL_MS) {
      await blob.delete(key).catch(() => {});
      continue;
    }
    const byChannel = /^UC/.test(t) && key.endsWith("_" + t);
    const byName = typeof rec.displayName === "string" &&
      rec.displayName !== "" &&
      rec.displayName.replace(/^@/, "").toLowerCase() === want;
    const byBanId = rec.banId === t;
    if (!byChannel && !byName && !byBanId) continue;
    if (!best || at > best.at) {
      best = {
        key,
        banId: rec.banId,
        kind: String(rec.kind || ""),
        seconds: Number(rec.seconds) || 0,
        at,
      };
    }
  }

  if (!best) {
    const permBans = await listPermanentBans(blob);
    const foundPerm = permBans.find((p) => {
      const byChannel = /^UC/.test(t) && p.channelId === t;
      const byName = p.displayName && p.displayName.replace(/^@/, "").toLowerCase() === want;
      const byBanId = p.banId === t;
      return byChannel || byName || byBanId;
    });
    if (foundPerm) {
      best = {
        key: YT_PERM_BAN_PREFIX + foundPerm.channelId,
        banId: foundPerm.banId || "",
        kind: "permanent",
        seconds: 0,
        at: foundPerm.timestamp,
      };
    }
  }

  const cidMatch = best?.key.match(/_(UC[A-Za-z0-9_-]{20,})$/);
  const bestChannelId = cidMatch
    ? cidMatch[1]
    : (best?.key.startsWith(YT_PERM_BAN_PREFIX)
      ? best.key.slice(YT_PERM_BAN_PREFIX.length)
      : (/^UC/.test(t) ? t : ""));

  let banId = "";
  if (best) {
    // 시간이 지나 이미 풀린 타임아웃이면 API 를 부르지 않는다
    if (
      best.kind === "timeout" && best.seconds > 0 &&
      best.at + best.seconds * 1000 < now
    ) {
      await blob.delete(best.key).catch(() => {});
      if (bestChannelId) await deletePermanentBan(blob, bestChannelId).catch(() => {});
      return { ok: true, note: "이미 시간이 지나 풀린 타임아웃이에요." };
    }
    banId = best.banId;
  } else if (/^UC/.test(t)) {
    throw new Error(
      "저장된 채금 기록을 찾지 못했어요. YouTube 스튜디오 → 설정 → 커뮤니티 → 숨겨진 사용자에서 해제해 주세요.",
    );
  } else if (/^[A-Za-z0-9_-]{20,}$/.test(t)) {
    banId = t; // banId 를 직접 준 경우
  } else {
    throw new Error(
      `저장된 채금 기록에서 "${t}"를 찾지 못했어요. 채금할 때 표시된 이름이나 채널ID(UC...)로 다시 해 주세요. /unban 만 보내면 저장된 목록을 볼 수 있어요.`,
    );
  }

  // API banId가 없는 경우 (수동 등록 또는 임포트) DB 정리 후 완료
  if (!banId) {
    if (best) await blob.delete(best.key).catch(() => {});
    if (bestChannelId) await deletePermanentBan(blob, bestChannelId).catch(() => {});
    return { ok: true, note: "봇 DB에서 영구 숨김 기록을 해제했습니다." };
  }

  const send = async (token: string) =>
    await fetch(
      "https://www.googleapis.com/youtube/v3/liveChat/bans?" +
        new URLSearchParams({ id: banId }),
      {
        method: "DELETE",
        headers: { authorization: `Bearer ${token}` },
        signal: timeout(),
      },
    );
  let res = await send(await getYoutubeAccessToken(blob, url));
  countYouTube(50);
  if (res.status === 401) {
    res = await send(await getYoutubeAccessToken(blob, url, true));
    countYouTube(50);
  }
  if (res.ok || res.status === 204) {
    if (best) await blob.delete(best.key).catch(() => {});
    if (bestChannelId) await deletePermanentBan(blob, bestChannelId).catch(() => {});
    return { ok: true };
  }
  const text = await res.text().catch(() => "");
  if (res.status === 400 || res.status === 404) {
    // 이미 풀렸거나, 끝난 방송의 채금이거나, 스튜디오에서 직접 해제한 것 → 기록도 정리
    if (best) await blob.delete(best.key).catch(() => {});
    if (bestChannelId) await deletePermanentBan(blob, bestChannelId).catch(() => {});
    throw new Error(
      "YouTube가 이 채금을 찾지 못했어요. 이미 풀렸거나 끝난 방송의 채금일 수 있어요. " +
        "아직 채팅을 못 한다면 YouTube 스튜디오 → 설정 → 커뮤니티 → 숨겨진 사용자에서 해제해 주세요.",
    );
  }
  throw new Error(
    `YouTube 채금 해제 실패 ${res.status}: ${text.slice(0, 300)}`,
  );
}

// 특정 메시지 1개 삭제 (숨김). messageId = liveChatMessages.list authorDetails 아님, message id 필요.
export async function deleteChatMessage(
  blob: BlobStore,
  url: URL,
  messageId: string,
): Promise<{ ok: true }> {
  const accessToken = await getYoutubeAccessToken(blob, url);
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/liveChat/messages?" +
      new URLSearchParams({ id: messageId.trim() }),
    {
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
      signal: timeout(),
    },
  );
  countYouTube(50);
  if (!res.ok && res.status !== 204) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `YouTube 메시지 삭제 실패 ${res.status}: ${text.slice(0, 300)}`,
    );
  }
  return { ok: true };
}

// ── 관리자 API ────────────────────────────────────────────────
// POST /admin/youtube-ban { target, kind: "timeout"|"permanent", seconds? }
// POST /admin/youtube-unban { target }
export async function handleYoutubeBan(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  let body: { target?: unknown; kind?: unknown; seconds?: unknown } = {};
  try {
    body = await req.json() as typeof body;
  } catch {
    return jsonResponse({ ok: false, error: "JSON body 필요" }, 400);
  }
  const target = String(body.target || "").trim();
  if (!target) {
    return jsonResponse({
      ok: false,
      error: "target (닉네임 또는 채널ID) 필요",
    }, 400);
  }
  const kind: BanKind = body.kind === "permanent" ? "permanent" : "timeout";
  const seconds = Math.min(Math.max(Number(body.seconds) || 300, 1), 86400);
  try {
    const r = await banUser(
      blob,
      url,
      target,
      kind,
      seconds,
      `by ${adminUser}`,
    );
    await notifyEvent(
      blob,
      "admin",
      kind === "permanent" ? "YouTube 영구 채금" : "YouTube 타임아웃",
      {
        facts: [actorFact("admin", adminUser)],
        lines: [
          `${r.displayName || target} (${r.channelId})`,
          kind === "permanent" ? "영구" : `${seconds}초`,
        ],
      },
    );
    return jsonResponse({
      ok: true,
      channelId: r.channelId,
      displayName: r.displayName,
      banId: r.banId,
      videoId: r.videoId,
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 400);
  }
}

export async function handleYoutubeUnban(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  let body: { target?: unknown } = {};
  try {
    body = await req.json() as typeof body;
  } catch {
    return jsonResponse({ ok: false, error: "JSON body 필요" }, 400);
  }
  const target = String(body.target || "").trim();
  if (!target) {
    return jsonResponse(
      { ok: false, error: "target (채널ID·이름·banId) 필요" },
      400,
    );
  }
  try {
    const r = await unbanUser(blob, url, target);
    await notifyEvent(blob, "admin", "YouTube 채금 해제", {
      facts: [actorFact("admin", adminUser)],
      lines: [target, r.note || ""],
    });
    return jsonResponse({ ok: true, ...(r.note ? { note: r.note } : {}) });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 400);
  }
}

// GET /admin/youtube-permanent-bans
export async function handleYoutubePermanentBans(
  req: Request,
  _url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  try {
    const bans = await listPermanentBans(blob);
    return jsonResponse({ ok: true, bans, total: bans.length });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 500);
  }
}

// POST /admin/youtube-match-bans { input: string }
export async function handleYoutubeMatchBans(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  let body: { input?: unknown } = {};
  try {
    body = await req.json() as typeof body;
  } catch {
    return jsonResponse({ ok: false, error: "JSON body 필요" }, 400);
  }
  const input = String(body.input || "");
  try {
    const result = await matchBansWithStudio(blob, input);
    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 500);
  }
}

// POST /admin/youtube-permanent-ban-save { channelId, displayName?, reason? }
export async function handleYoutubePermanentBanSave(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  let body: { channelId?: unknown; displayName?: unknown; reason?: unknown } = {};
  try {
    body = await req.json() as typeof body;
  } catch {
    return jsonResponse({ ok: false, error: "JSON body 필요" }, 400);
  }
  const channelId = String(body.channelId || "").trim();
  if (!channelId) {
    return jsonResponse({ ok: false, error: "channelId 필요" }, 400);
  }
  const displayName = String(body.displayName || "").trim();
  const reason = String(body.reason || "유튜브 스튜디오 숨김 사용자 동기화").trim();
  try {
    const saved = await savePermanentBan(blob, {
      channelId,
      displayName,
      reason,
      source: `admin_${adminUser}`,
    });
    return jsonResponse({ ok: true, saved });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 500);
  }
}

// 숨김(/ban): 해당 작성자의 최근 메시지를 삭제한다 (최대 HIDE_DELETE_MAX개). 밴은 하지 않는다.
// liveChatMessages.list 1회당 5단위, 메시지 삭제 1개당 약 50단위.
const HIDE_DELETE_MAX = 10;
export async function hideUser(
  blob: BlobStore,
  url: URL,
  target: string,
): Promise<{ channelId: string; displayName?: string; deleted: number }> {
  const { liveChatId } = await getLiveChatId(blob, url);
  const { channelId, displayName } = await resolveTargetChannelId(
    blob,
    url,
    liveChatId,
    target,
  );
  const accessToken = await getYoutubeAccessToken(blob, url);
  const ids: string[] = [];
  let page = "";
  for (let i = 0; i < 5 && ids.length < HIDE_DELETE_MAX; i++) {
    const u = new URL(
      "https://www.googleapis.com/youtube/v3/liveChat/messages",
    );
    u.searchParams.set("liveChatId", liveChatId);
    u.searchParams.set("part", "snippet,authorDetails");
    u.searchParams.set("maxResults", "500");
    if (page) u.searchParams.set("pageToken", page);
    const res = await fetch(u, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: timeout(),
    });
    countYouTube(5);
    if (res.status === 401) {
      await getYoutubeAccessToken(blob, url, true);
      throw new Error("YouTube 토큰을 갱신했습니다. 다시 시도해주세요.");
    }
    if (!res.ok) throw new Error(`YouTube 채팅 조회 ${res.status}`);
    const data = await res.json() as {
      nextPageToken?: string;
      items?: { id?: string; authorDetails?: { channelId?: string } }[];
    };
    for (const it of data.items ?? []) {
      if (
        it.authorDetails?.channelId === channelId &&
        typeof it.id === "string" && it.id
      ) {
        ids.push(it.id);
        if (ids.length >= HIDE_DELETE_MAX) break;
      }
    }
    page = data.nextPageToken || "";
    if (!page) break;
  }
  let deleted = 0;
  for (const id of ids) {
    const res = await fetch(
      "https://www.googleapis.com/youtube/v3/liveChat/messages?" +
        new URLSearchParams({ id }),
      {
        method: "DELETE",
        headers: { authorization: `Bearer ${accessToken}` },
        signal: timeout(),
      },
    );
    countYouTube(50);
    if (res.ok || res.status === 204) deleted++;
  }
  return { channelId, displayName, deleted };
}

// ── 텔레그램 /tempchat /unban 파싱 ─────────────────────────────
//   /tempchat 닉네임 [초]   → 타임아웃 (기본 300초)
//   /tempchat 영구 닉네임   → 영구 채금
//   /tempchat UC... [초]    → 채널ID 직접 (권장, 오차단 없음)
//   /ban 닉네임             → 차단 (메시지 숨김 + 영구 차단)
//   /unban 이름 | UC... | banId → 해제 (이름은 채금할 때 표시된 이름)
//   /unban                  → 봇에 저장된 채금 목록
export function parseTimeoutArgs(
  args: string,
): { target: string; kind: BanKind; seconds: number } | { error: string } {
  const parts = args.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) {
    return {
      error:
        "사용법: /tempchat 닉네임 [초] · /tempchat 영구 닉네임 · /tempchat UC... [초]",
    };
  }
  let kind: BanKind = "timeout";
  let rest = parts;
  if (parts[0] === "영구" || parts[0].toLowerCase() === "permanent") {
    kind = "permanent";
    rest = parts.slice(1);
    if (!rest.length) return { error: "사용법: /tempchat 영구 닉네임" };
  }
  const target = rest[0];
  const seconds = rest[1] ? Number(rest[1]) : 300;
  if (rest[1] && (!Number.isFinite(seconds) || seconds < 1)) {
    return { error: "초는 1 이상 숫자로 적어주세요. 예) /tempchat 홍길동 600" };
  }
  return { target, kind, seconds: Math.min(seconds || 300, 86400) };
}
// ── 라이브 채팅 리더 (ytchat.ts 기반) ───────────────────────────
// run-due(1분) 안에서 방송 중일 때만 호출한다. 새 메시지를 1회 읽어 하이라이트 버킷을 갱신한다.
// stream 은 방송 상태(videoId·startedAt). 부르는 쪽이 넘긴다. (순환 import 방지)
export async function pollLiveChat(
  blob: BlobStore,
  url: URL,
  stream: { videoId?: string; startedAt?: string },
  now = Date.now(),
): Promise<
  {
    polled: boolean;
    added: number;
    messages: { publishedAt: string; text: string; authorId: string; author: string }[];
  }
> {
  if (!chatEnabled()) return { polled: false, added: 0, messages: [] };
  if (!stream?.videoId || !stream.startedAt) return { polled: false, added: 0, messages: [] };

  const state = await readChatState(blob);
  // 새 방송이면 상태(채팅방 ID·페이지 토큰·버킷·하이라이트)를 초기화한다.
  if (state.videoId !== stream.videoId) {
    state.videoId = stream.videoId;
    state.startedAt = stream.startedAt;
    delete state.liveChatId;
    delete state.pageToken;
    state.buckets = {};
    state.recent = [];
    state.highlights = [];
  }
  if (!state.startedAt) state.startedAt = stream.startedAt;

  const accessToken = await getYoutubeAccessToken(blob, url);
  if (!state.liveChatId) {
    const info = await getLiveChatId(blob, url); // 새 방송 때 1회만 (playlistItems+videos)
    state.liveChatId = info.liveChatId;
  }

  const params = new URLSearchParams({
    part: "snippet,authorDetails",
    liveChatId: state.liveChatId,
    maxResults: "2000",
  });
  if (state.pageToken) params.set("pageToken", state.pageToken);
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/liveChat/messages?" + params,
    { headers: { authorization: `Bearer ${accessToken}` }, signal: timeout() },
  );
  countYouTube(1);
  if (res.status === 401) {
    await res.body?.cancel?.().catch(() => {});
    await getYoutubeAccessToken(blob, url, true);
    throw new Error("YouTube 토큰을 갱신했습니다. 다음 폴링에서 재시도합니다.");
  }
  if (!res.ok) {
    await res.body?.cancel?.().catch(() => {});
    // 채팅방이 끝났으면(403/404) 다음 방송에서 다시 잡도록 채팅방 ID 를 비운다.
    if (res.status === 403 || res.status === 404) delete state.liveChatId;
    await blob.setJSON(YT_CHAT_STATE_KEY, state).catch(() => {});
    throw new Error(`liveChat/messages ${res.status}`);
  }
  const data = await res.json() as {
    nextPageToken?: string;
    items?: {
      snippet?: { publishedAt?: string; displayMessage?: string };
      authorDetails?: { channelId?: string; displayName?: string };
    }[];
  };
  const messages = (data.items ?? [])
    .map((it) => ({
      publishedAt: it.snippet?.publishedAt || "",
      text: it.snippet?.displayMessage || "",
      authorId: it.authorDetails?.channelId || "",
      author: it.authorDetails?.displayName || "",
    }))
    .filter((m) => m.publishedAt);
  addMessages(state, messages);
  finalizeBuckets(state, now);
  if (data.nextPageToken) state.pageToken = data.nextPageToken;
  state.updatedAt = new Date(now).toISOString();
  await blob.setJSON(YT_CHAT_STATE_KEY, state);
  return { polled: true, added: messages.length, messages };
}

// 방송 종료 후 VOD 에 하이라이트 타임라인을 댓글로 작성한다. (스패너=모더레이터 계정)
//  - commentThreads.insert 는 영상 주인이 아니어도 force-ssl 스코프면 쓸 수 있다.
//  - 댓글은 연결된 계정 이름으로 달린다. 영상에 댓글이 꺼져 있으면 403 이 난다. (쿼터 ~50단위)
export async function postVodComment(
  blob: BlobStore,
  url: URL,
  videoId: string,
  text: string,
): Promise<{ ok: true; commentId: string }> {
  const accessToken = await getYoutubeAccessToken(blob, url);
  const body = {
    snippet: {
      videoId,
      topLevelComment: { snippet: { textOriginal: text } },
    },
  };
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: timeout(),
    },
  );
  countYouTube(50); // commentThreads.insert 는 약 50단위
  const resText = await res.text();
  if (res.status === 401) {
    await getYoutubeAccessToken(blob, url, true);
    throw new Error("YouTube 토큰을 갱신했습니다. 다음에 다시 시도합니다.");
  }
  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        `댓글 권한 없음/댓글 꺼짐 (403): 영상에 댓글이 허용돼 있는지 확인해주세요. ${resText.slice(0, 200)}`,
      );
    }
    throw new Error(`VOD 댓글 작성 실패 ${res.status}: ${resText.slice(0, 300)}`);
  }
  let commentId = "";
  try {
    commentId = (JSON.parse(resText) as { id?: unknown }).id as string || "";
  } catch { /* 무시 */ }
  return { ok: true, commentId };
}
