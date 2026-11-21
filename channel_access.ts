// 2026.11.21 Ver. 2.4.31
import {
  type BlobStore,
  CHANNEL_ACCESS_KEY,
  type ChannelAccess,
  checkChannelKey,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getValidatedChannel,
  jsonResponse,
  readChannelAccess,
  readChannelKeys,
  readJsonBody,
  sameOrigin,
  SETTINGS_GUARD_KEY,
  unauthorizedResponse,
  withBlobGuard,
} from "./core.ts";
import { ownValue } from "./shared.ts";

export async function authorizeChannelAccess(
  req: Request,
  blob: Pick<BlobStore, "getJSON">,
): Promise<{ authorized: boolean; reason?: string }> {
  const channel = getValidatedChannel(new URL(req.url).searchParams.get("ch"));
  if (channel && await checkChannelKey(req, channel, blob, ["x-nightbot-key", "x-excel-key"])) {
    return { authorized: true };
  }
  return { authorized: false, reason: "채널 전용 키가 없거나 올바르지 않거나 차단되어 사용 권한이 없습니다." };
}

export async function handleChannelAccess(req: Request, url: URL, blob: BlobStore): Promise<Response> {
  if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
  if (req.method === "GET") {
    const [keys, access] = await Promise.all([readChannelKeys(blob), readChannelAccess(blob)]);
    const channels = Object.entries(keys).map(([channel, key]) => ({
      channel, key,
      user: ownValue(access, channel)?.user ?? "",
      status: ownValue(access, channel)?.status ?? "active",
    }));
    return jsonResponse({ channels }, 200, { "cache-control": "no-store" });
  }
  if (req.method !== "POST") return jsonResponse({ error: "GET 또는 POST 요청을 사용하세요." }, 405, { allow: "GET, POST" });
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  const channel = getValidatedChannel(body?.channel);
  const user = typeof body?.user === "string" ? body.user.normalize("NFC").trim() : null;
  const status = body?.status;
  if (!channel || user === null || user.length > 80 || (status !== "active" && status !== "blocked")) {
    return jsonResponse({ error: "채널, 사용자 이름(80자 이하), 사용 허용·차단 상태를 확인하세요." }, 400);
  }
  return withBlobGuard(blob, SETTINGS_GUARD_KEY, async () => {
    const keys = await readChannelKeys(blob);
    if (!ownValue(keys, channel)) return jsonResponse({ error: "채널 설정에서 전용 키를 먼저 만드세요." }, 404);
    const access = await readChannelAccess(blob);
    const entry: ChannelAccess = { user, status };
    await blob.setJSON(CHANNEL_ACCESS_KEY, { ...access, [channel]: entry });
    return jsonResponse({ channel, ...entry });
  }, { strict: true });
}
