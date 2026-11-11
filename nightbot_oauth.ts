// 2026.11.11 Ver. 2.4.23
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// nightbot_oauth.ts — Nightbot OAuth 연결(연결·콜백·상태·해제)과 access token 관리.
// main.ts 가 80,000자 제한을 넘지 않도록 분리했다. 공통 도구는 core.ts 에서 바로 가져온다.
//
// 토큰 갱신은 한 번에 하나만 한다. (NIGHTBOT_REFRESH_GUARD_KEY)
// 여러 요청이 동시에 갱신하면 먼저 갱신한 쪽 때문에 나머지의 refresh token 이 무효가 되고,
// 늦게 끝난 쪽이 옛 토큰으로 저장소를 덮어쓰면 연결이 끊어질 수 있기 때문이다.
import {
  type BlobStore,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getJSONOr,
  getValidatedChannel,
  jsonResponse,
  listBlobKeys,
  redirectResponse,
  sameOrigin,
  textResponse,
  unauthorizedResponse,
  withBlobGuard,
} from "./core.ts";
import { actorFact, notifyEvent } from "./notify.ts";

const NIGHTBOT_OAUTH_TOKEN_KEY = "nightbot_oauth_tokens";
const NIGHTBOT_OAUTH_STATE_PREFIX = "nightbot_oauth_state_";
const NIGHTBOT_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const NIGHTBOT_REFRESH_EARLY_MS = 7 * 24 * 60 * 60 * 1000;
// 백업에서 빠지도록 nightbot_oauth_ 로 시작한다.
const NIGHTBOT_REFRESH_GUARD_KEY = "nightbot_oauth_refresh_guard";
const NIGHTBOT_STATE_CLEANUP_MAX = 20;
// Nightbot 이 응답하지 않을 때 무한정 기다리지 않는다. (토큰 갱신은 잠금 안에서 돌기 때문에 특히 중요)
const NIGHTBOT_FETCH_TIMEOUT_MS = 10_000;
const timeout = () => AbortSignal.timeout(NIGHTBOT_FETCH_TIMEOUT_MS);


type NightbotOAuthTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
};

type NightbotOAuthRecord = {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  scope: string;
  expiresAt: number;
  updatedAt: string;
  user?: {
    name?: string;
    displayName?: string;
    provider?: string;
    providerId?: string;
  };
};

type NightbotOAuthState = {
  createdAt: number;
  channel?: string;
  by?: string; // 연결을 시작한 관리자 (텔레그램 "관리 변경" 알림용)
};

function nightbotOAuthConfig(url: URL): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  return {
    clientId: (Deno.env.get("NIGHTBOT_CLIENT_ID") || "").trim(),
    clientSecret: (Deno.env.get("NIGHTBOT_CLIENT_SECRET") || "").trim(),
    redirectUri:
      (Deno.env.get("NIGHTBOT_REDIRECT_URI") || `${url.origin}/admin`).trim(),
  };
}

async function readNightbotOAuthRecord(
  blob: Pick<BlobStore, "getJSON">,
): Promise<NightbotOAuthRecord | null> {
  const raw = await getJSONOr<unknown>(blob, NIGHTBOT_OAUTH_TOKEN_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<NightbotOAuthRecord>;
  if (!r.accessToken || typeof r.accessToken !== "string") return null;
  return {
    accessToken: r.accessToken,
    refreshToken: typeof r.refreshToken === "string" ? r.refreshToken : "",
    tokenType: typeof r.tokenType === "string" ? r.tokenType : "bearer",
    scope: typeof r.scope === "string" ? r.scope : "",
    expiresAt: Number.isFinite(Number(r.expiresAt)) ? Number(r.expiresAt) : 0,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
    ...(r.user && typeof r.user === "object" ? { user: r.user } : {}),
  };
}

async function requestNightbotOAuthToken(
  params: Record<string, string>,
): Promise<NightbotOAuthTokenResponse> {
  const res = await fetch("https://api.nightbot.tv/oauth2/token", {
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
    const detail = data && typeof data === "object" && "message" in data
      ? String((data as { message?: unknown }).message || "")
      : text;
    throw new Error(detail || `Nightbot OAuth HTTP ${res.status}`);
  }
  return data as NightbotOAuthTokenResponse;
}

async function fetchNightbotMe(accessToken: string): Promise<{
  user?: NightbotOAuthRecord["user"];
  scopes: string[];
}> {
  const res = await fetch("https://api.nightbot.tv/1/me", {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: "application/json",
    },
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
    const detail = data && typeof data === "object" && "message" in data
      ? String((data as { message?: unknown }).message || "")
      : text;
    const err = new Error(detail || `Nightbot HTTP ${res.status}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  const obj = data as {
    user?: {
      name?: unknown;
      displayName?: unknown;
      provider?: unknown;
      providerId?: unknown;
    };
    authorization?: { scopes?: unknown };
  };
  const user = obj.user && typeof obj.user === "object"
    ? {
      name: typeof obj.user.name === "string" ? obj.user.name : undefined,
      displayName: typeof obj.user.displayName === "string"
        ? obj.user.displayName
        : undefined,
      provider: typeof obj.user.provider === "string"
        ? obj.user.provider
        : undefined,
      providerId: typeof obj.user.providerId === "string"
        ? obj.user.providerId
        : undefined,
    }
    : undefined;
  const scopes = Array.isArray(obj.authorization?.scopes)
    ? obj.authorization!.scopes!.filter((v): v is string =>
      typeof v === "string"
    )
    : [];
  return { user, scopes };
}

async function saveNightbotOAuthTokens(
  blob: Pick<BlobStore, "setJSON">,
  token: NightbotOAuthTokenResponse,
  previous: NightbotOAuthRecord | null,
  user?: NightbotOAuthRecord["user"],
): Promise<NightbotOAuthRecord> {
  const accessToken = typeof token.access_token === "string"
    ? token.access_token
    : "";
  if (!accessToken) {
    throw new Error("Nightbot에서 access token을 받지 못했습니다.");
  }
  const refreshToken = typeof token.refresh_token === "string"
    ? token.refresh_token
    : (previous?.refreshToken || "");
  const expiresIn = Number(token.expires_in);
  const record: NightbotOAuthRecord = {
    accessToken,
    refreshToken,
    tokenType: typeof token.token_type === "string"
      ? token.token_type
      : "bearer",
    scope: typeof token.scope === "string"
      ? token.scope
      : (previous?.scope || ""),
    expiresAt: Date.now() +
      (Number.isFinite(expiresIn) && expiresIn > 0
        ? expiresIn * 1000
        : 30 * 24 * 60 * 60 * 1000),
    updatedAt: new Date().toISOString(),
    ...(user || previous?.user ? { user: user || previous?.user } : {}),
  };
  await blob.setJSON(NIGHTBOT_OAUTH_TOKEN_KEY, record);
  return record;
}

// 사용자 정보만 고친다. 그 사이 다른 요청이 토큰을 갱신했어도 새 토큰을 덮어쓰지 않게
// 저장소에서 최신 기록을 다시 읽어 user 칸만 바꾼다.
async function saveNightbotUser(
  blob: BlobStore,
  user: NightbotOAuthRecord["user"] | undefined,
): Promise<NightbotOAuthRecord | null> {
  if (!user) return await readNightbotOAuthRecord(blob);
  return await withBlobGuard(blob, NIGHTBOT_REFRESH_GUARD_KEY, async () => {
    const latest = await readNightbotOAuthRecord(blob);
    if (!latest) return null;
    // GET 상태 조회에서도 부르므로, 사용자 정보가 그대로면 저장소에 쓰지 않는다.
    if (JSON.stringify(latest.user ?? null) === JSON.stringify(user ?? null)) {
      return latest;
    }
    const next = { ...latest, user };
    await blob.setJSON(NIGHTBOT_OAUTH_TOKEN_KEY, next);
    return next;
  });
}

async function refreshNightbotOAuthToken(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
  url: URL,
  record: NightbotOAuthRecord,
): Promise<NightbotOAuthRecord> {
  if (!record.refreshToken) {
    throw new Error(
      "Nightbot refresh token이 없습니다. 관리자 화면에서 다시 연결해주세요.",
    );
  }
  const cfg = nightbotOAuthConfig(url);
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error(
      "NIGHTBOT_CLIENT_ID / NIGHTBOT_CLIENT_SECRET 환경변수가 필요합니다.",
    );
  }
  const token = await requestNightbotOAuthToken({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: "refresh_token",
    redirect_uri: cfg.redirectUri,
    refresh_token: record.refreshToken,
  });
  return await saveNightbotOAuthTokens(blob, token, record);
}

function needsRefresh(record: NightbotOAuthRecord): boolean {
  return !record.expiresAt ||
    record.expiresAt - Date.now() <= NIGHTBOT_REFRESH_EARLY_MS;
}

export async function getNightbotAccessToken(
  blob: BlobStore,
  url: URL,
  forceRefresh = false,
): Promise<
  { accessToken: string; managed: boolean; record: NightbotOAuthRecord | null }
> {
  let record = await readNightbotOAuthRecord(blob);
  if (record) {
    if (forceRefresh || needsRefresh(record)) {
      const staleToken = record.accessToken;
      // 갱신은 한 번에 하나만. 기다리는 동안 다른 요청이 이미 갱신했으면 그 결과를 쓴다.
      record = await withBlobGuard(
        blob,
        NIGHTBOT_REFRESH_GUARD_KEY,
        async () => {
          const latest = await readNightbotOAuthRecord(blob);
          if (!latest) {
            throw new Error(
              "Nightbot이 연결되어 있지 않습니다. 관리자 화면에서 Nightbot 연결을 먼저 해주세요.",
            );
          }
          const refreshedByOther = latest.accessToken !== staleToken;
          if (refreshedByOther && !needsRefresh(latest)) return latest;
          if (!forceRefresh && !needsRefresh(latest)) return latest;
          return await refreshNightbotOAuthToken(blob, url, latest);
        },
        { staleMs: 20_000, attempts: 40, settleMs: 250 },
      );
    }
    return { accessToken: record.accessToken, managed: true, record };
  }

  throw new Error(
    "Nightbot이 연결되어 있지 않습니다. 관리자 화면에서 Nightbot 연결을 먼저 해주세요.",
  );
}

async function verifyNightbotConnection(
  blob: BlobStore,
  url: URL,
): Promise<{
  accessToken: string;
  managed: boolean;
  record: NightbotOAuthRecord | null;
  user?: NightbotOAuthRecord["user"];
  scopes: string[];
}> {
  let auth = await getNightbotAccessToken(blob, url);
  try {
    const me = await fetchNightbotMe(auth.accessToken);
    const saved = await saveNightbotUser(blob, me.user);
    if (saved) auth = { ...auth, record: saved };
    return { ...auth, user: me.user || auth.record?.user, scopes: me.scopes };
  } catch (err) {
    const status = (err as Error & { status?: number }).status;
    if (status !== 401 || !auth.managed || !auth.record?.refreshToken) {
      throw err;
    }
    auth = await getNightbotAccessToken(blob, url, true);
    const me = await fetchNightbotMe(auth.accessToken);
    const saved = await saveNightbotUser(blob, me.user);
    if (saved) auth = { ...auth, record: saved };
    return { ...auth, user: me.user || auth.record?.user, scopes: me.scopes };
  }
}

// 연결 창을 열고 끝까지 진행하지 않으면 state 가 남는다. 오래된 것만 조금씩 지운다.
async function cleanupOAuthStates(blob: BlobStore): Promise<void> {
  let budget = NIGHTBOT_STATE_CLEANUP_MAX;
  for (const entry of await listBlobKeys(blob, NIGHTBOT_OAUTH_STATE_PREFIX)) {
    if (budget <= 0) return;
    const modified = Date.parse(String(entry.lastModified ?? ""));
    if (Number.isFinite(modified)) {
      if (Date.now() - modified < NIGHTBOT_OAUTH_STATE_TTL_MS) continue;
    } else {
      // list가 lastModified를 안 줄 때: 값 안의 createdAt(기록 시각, epoch ms)으로 판단한다.
      const raw = await blob.getJSON(entry.key).catch(() => null) as
        | { createdAt?: unknown }
        | null;
      const created = Number(raw?.createdAt);
      if (!Number.isFinite(created) || Date.now() - created < NIGHTBOT_OAUTH_STATE_TTL_MS) {
        continue;
      }
    }
    await blob.delete(entry.key);
    budget--;
  }
}

export async function handleNightbotOAuthConnect(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();

  const cfg = nightbotOAuthConfig(url);
  if (!cfg.clientId || !cfg.clientSecret) {
    return textResponse(
      "Val Town 환경변수 NIGHTBOT_CLIENT_ID 와 NIGHTBOT_CLIENT_SECRET 을 먼저 설정해주세요.",
      500,
    );
  }

  const state = crypto.randomUUID().replace(/-/g, "");
  const channel = getValidatedChannel(url.searchParams.get("ch")) || undefined;
  const stateData: NightbotOAuthState = {
    createdAt: Date.now(),
    ...(channel ? { channel } : {}),
    by: adminUser.slice(0, 100),
  };
  await blob.setJSON(NIGHTBOT_OAUTH_STATE_PREFIX + state, stateData);
  await cleanupOAuthStates(blob).catch(() => {});

  const authorize = new URL("https://api.nightbot.tv/oauth2/authorize");
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", cfg.clientId);
  authorize.searchParams.set("redirect_uri", cfg.redirectUri);
  // channel_send: 공지·후원 응답, timers·commands·regulars: 관리자 화면에서 타이머·명령어·레귤러 관리
  // (regulars 는 2026.09.30 추가. 그 전에 연결했다면 해제 후 다시 연결해야 레귤러 관리가 된다)
  authorize.searchParams.set("scope", "channel_send timers commands regulars");
  authorize.searchParams.set("state", state);
  return redirectResponse(authorize.toString());
}

export async function handleNightbotOAuthCallback(
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const state = (url.searchParams.get("state") || "").trim();
  if (!state || !/^[0-9a-f]{32}$/i.test(state)) {
    return textResponse(
      "Nightbot OAuth state가 올바르지 않습니다. 관리자 화면에서 다시 연결해주세요.",
      400,
    );
  }
  const stateKey = NIGHTBOT_OAUTH_STATE_PREFIX + state;
  const pending = await getJSONOr<NightbotOAuthState | null>(
    blob,
    stateKey,
    null,
  );
  await blob.delete(stateKey);
  if (
    !pending || !Number.isFinite(pending.createdAt) ||
    Date.now() - pending.createdAt > NIGHTBOT_OAUTH_STATE_TTL_MS
  ) {
    return textResponse(
      "Nightbot 연결 요청이 만료되었거나 유효하지 않습니다. 관리자 화면에서 다시 연결해주세요.",
      400,
    );
  }

  const back = new URL("/admin", url.origin);
  if (pending.channel) back.searchParams.set("ch", pending.channel);
  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    back.searchParams.set(
      "nightbot",
      oauthError === "access_denied" ? "denied" : "error",
    );
    return redirectResponse(back.pathname + back.search);
  }

  const code = (url.searchParams.get("code") || "").trim();
  if (!code) {
    back.searchParams.set("nightbot", "error");
    return redirectResponse(back.pathname + back.search);
  }

  try {
    const cfg = nightbotOAuthConfig(url);
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new Error("Nightbot OAuth 환경변수가 설정되지 않았습니다.");
    }
    const token = await requestNightbotOAuthToken({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: "authorization_code",
      redirect_uri: cfg.redirectUri,
      code,
    });
    const accessToken = typeof token.access_token === "string"
      ? token.access_token
      : "";
    let user: NightbotOAuthRecord["user"] | undefined;
    if (accessToken) {
      try {
        user = (await fetchNightbotMe(accessToken)).user;
      } catch {
        // 사용자 정보 확인 실패만으로 연결 자체를 실패시키지는 않는다.
      }
    }
    await saveNightbotOAuthTokens(blob, token, null, user);
    back.searchParams.set("nightbot", "connected");
    await notifyEvent(blob, "admin", "Nightbot 연결", {
      facts: [actorFact("admin", pending.by)],
      lines: [`Nightbot 계정: ${user?.displayName || user?.name || "확인 못 함"}`],
    });
  } catch {
    back.searchParams.set("nightbot", "error");
  }
  return redirectResponse(back.pathname + back.search);
}

export async function handleNightbotStatus(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  const cfg = nightbotOAuthConfig(url);
  const configured = !!(cfg.clientId && cfg.clientSecret);
  const record = await readNightbotOAuthRecord(blob);
  if (!record) {
    return jsonResponse({
      ok: true,
      configured,
      connected: false,
      managed: false,
      redirectUri: cfg.redirectUri,
      message: configured
        ? "Nightbot이 아직 연결되지 않았습니다."
        : "NIGHTBOT_CLIENT_ID / NIGHTBOT_CLIENT_SECRET 환경변수를 설정해주세요.",
    });
  }

  try {
    const verified = await verifyNightbotConnection(blob, url);
    return jsonResponse({
      ok: true,
      configured,
      connected: true,
      managed: verified.managed,
      displayName: verified.user?.displayName || verified.user?.name ||
        "Nightbot 계정",
      provider: verified.user?.provider || "",
      scopes: verified.scopes,
      expiresAt: verified.record?.expiresAt || null,
      redirectUri: cfg.redirectUri,
      message: "Nightbot OAuth 연결됨",
    });
  } catch (err) {
    return jsonResponse({
      ok: true,
      configured,
      connected: false,
      managed: !!record,
      needsReconnect: true,
      redirectUri: cfg.redirectUri,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function handleNightbotDisconnect(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const record = await readNightbotOAuthRecord(blob);
  if (record) {
    const token = record.refreshToken || record.accessToken;
    if (token) {
      try {
        await fetch("https://api.nightbot.tv/oauth2/token/revoke", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token }).toString(),
          signal: timeout(),
        });
      } catch {
        // 로컬 연결 해제는 계속 진행한다.
      }
    }
    await blob.delete(NIGHTBOT_OAUTH_TOKEN_KEY);
    await notifyEvent(blob, "admin", "Nightbot 연결 해제", {
      facts: [actorFact("admin", adminUser)],
      lines: ["공지·후원 답장·타이머 관리가 멈춰요. 다시 연결하려면 관리 화면 봇 탭에서 연결해 주세요."],
    });
  }
  return jsonResponse({
    ok: true,
    message: "Nightbot 연결을 해제했습니다.",
  });
}


