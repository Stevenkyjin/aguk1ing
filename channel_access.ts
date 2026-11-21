// 2026.11.21 Ver. 2.4.30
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

export const CHANNEL_ACCESS_HTML = `<section class="card" data-tab="settings" id="channelAccess" aria-labelledby="channelAccessTitle">
  <p class="card-title" id="channelAccessTitle">채널 키 관리</p>
  <p class="card-note">위 채널 전용 키 하나로 사용해요. 사용자 이름은 관리용이며 별도 키를 발급하지 않아요. 차단하면 다음 요청부터 저작권 안내를 반환해요.</p>
  <p class="card-note" id="channelAccessNotice" role="status" aria-live="polite"></p>
  <div id="channelAccessList" class="channel-key-list" aria-label="채널 키 목록"></div>
  <details class="access-help"><summary>키 사용 방법</summary>
    <p class="card-note">위 채널 설정에서 전용 키를 만들고 Nightbot에 적용하세요. 수동으로 설정할 때는 명령어 URL의 key= 뒤에 채널 키를 넣어요. 메인과 엑셀에서 같은 키를 사용하며, 다른 채널에서는 사용할 수 없어요.</p>
    <code class="access-example">$(urlfetch https://agu.thenoir.dev/?ch=채널명&amp;q=$(querystring)&amp;key=채널전용키)</code>
    <p class="card-note">과거 사용자 키는 사용할 수 없어요. 채팅 명령어가 꺼져 있으면 사용 허용 상태여도 응답하지 않아요.</p>
  </details>
</section>`;

export const CHANNEL_ACCESS_JS = `
async function loadChannelAccess() {
  const list = document.getElementById('channelAccessList');
  const notice = document.getElementById('channelAccessNotice');
  try {
    const data = await fetchJson(API + 'admin/channel-access');
    list.replaceChildren();
    if (!data.channels.length) {
      const empty = document.createElement('p');
      empty.className = 'card-note';
      empty.textContent = '위 채널 설정에서 전용 키를 먼저 만드세요.';
      list.append(empty);
    }
    for (const entry of data.channels) {
      const item = document.createElement('article');
      item.className = 'channel-key-item';
      const heading = document.createElement('div');
      heading.className = 'channel-key-head';
      const channel = document.createElement('strong');
      channel.textContent = entry.channel;
      const state = document.createElement('span');
      state.className = 'channel-key-state' + (entry.status === 'blocked' ? ' blocked' : '');
      state.textContent = entry.status === 'active' ? '사용 허용' : '차단됨';
      heading.append(channel, state);
      const label = document.createElement('label');
      label.className = 'field-label';
      label.textContent = '사용자 이름';
      const user = document.createElement('input');
      user.className = 'field'; user.maxLength = 80; user.value = entry.user;
      user.placeholder = '관리용 사용자 이름';
      user.setAttribute('aria-label', entry.channel + ' 사용자 이름');
      label.append(user);
      const keyBox = document.createElement('div');
      keyBox.className = 'key-box';
      const key = document.createElement('code');
      key.textContent = entry.key;
      keyBox.append(key);
      const actions = document.createElement('div');
      actions.className = 'btn-row';
      const copy = document.createElement('button');
      copy.type = 'button'; copy.className = 'btn btn-sm'; copy.textContent = '키 복사';
      copy.setAttribute('aria-label', entry.channel + ' 키 복사');
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(entry.key); notice.textContent = '키를 복사했습니다.'; }
        catch { notice.textContent = '키를 선택해 직접 복사하세요.'; }
      });
      const save = document.createElement('button');
      save.type = 'button'; save.className = 'btn btn-sm'; save.textContent = '이름 저장';
      save.setAttribute('aria-label', entry.channel + ' 이름 저장');
      const toggle = document.createElement('button');
      toggle.type = 'button'; toggle.className = 'btn btn-sm' + (entry.status === 'active' ? ' btn-danger' : ' btn-primary');
      toggle.textContent = entry.status === 'active' ? '차단' : '차단 해제';
      toggle.setAttribute('aria-label', entry.channel + ' ' + toggle.textContent);
      async function update(status) {
        save.disabled = true; toggle.disabled = true;
        try {
          await fetchJson(API + 'admin/channel-access', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel: entry.channel, user: user.value, status }) });
          await loadChannelAccess();
          notice.textContent = entry.channel + ' 설정을 저장했습니다.';
        } catch (error) { notice.textContent = errorMessage(error); save.disabled = false; toggle.disabled = false; }
      }
      save.addEventListener('click', () => update(entry.status));
      toggle.addEventListener('click', () => update(entry.status === 'active' ? 'blocked' : 'active'));
      actions.append(copy, save, toggle);
      item.append(heading, label, keyBox, actions);
      list.append(item);
    }
  } catch (error) { notice.textContent = errorMessage(error); }
}
loadChannelAccess();`;
