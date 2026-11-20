// 2026.11.20 Ver. 2.4.29
import {
  type BlobStore,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  jsonResponse,
  readJsonBody,
  sameOrigin,
  timingSafeEqualText,
  unauthorizedResponse,
  withBlobGuard,
} from "./core.ts";

export type AccessUser = {
  id: string;
  user: string;
  key: string;
  status: "active" | "blocked";
  createdAt: string;
};

const ACCESS_USERS_KEY = "access_users";

async function readUsers(blob: Pick<BlobStore, "getJSON">): Promise<AccessUser[]> {
  return (await blob.getJSON(ACCESS_USERS_KEY) ?? []) as AccessUser[];
}

export async function authorizeAccessUser(
  req: Request,
  blob: Pick<BlobStore, "getJSON">,
): Promise<{ authorized: boolean; reason?: string }> {
  const supplied = [req.headers.get("x-nightbot-key"), req.headers.get("x-excel-key"), new URL(req.url).searchParams.get("key")]
    .filter((value): value is string => !!value);
  if (supplied.length) {
    const users = await readUsers(blob);
    if (users.some(user => user.status === "active" && supplied.some(key => timingSafeEqualText(key, user.key)))) {
      return { authorized: true };
    }
  }
  return { authorized: false, reason: "유효한 사용자 키가 없거나 차단되어 사용 권한이 없습니다." };
}

export async function handleAccessUsers(req: Request, url: URL, blob: BlobStore): Promise<Response> {
  if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
  if (url.pathname === "/admin/users") {
    if (req.method !== "GET") return jsonResponse({ error: "GET 요청만 허용합니다." }, 405, { allow: "GET" });
    return new Response(null, { status: 303, headers: { location: "/admin?tab=settings#accessUsers", "cache-control": "no-store" } });
  }
  if (req.method === "GET") {
    return jsonResponse({ users: await readUsers(blob) }, 200, { "cache-control": "no-store" });
  }
  if (req.method !== "POST") return jsonResponse({ error: "GET 또는 POST 요청을 사용하세요." }, 405, { allow: "GET, POST" });
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  if (body?.action === "issue") {
    const user = typeof body.user === "string" ? body.user.normalize("NFC").trim() : "";
    if (!user || user.length > 80) return jsonResponse({ error: "사용자 이름을 1~80자로 입력하세요." }, 400);
    return withBlobGuard(blob, "access_users_guard", async () => {
      const users = await readUsers(blob);
      if (users.some(item => item.user.toLowerCase() === user.toLowerCase())) {
        return jsonResponse({ error: "이미 등록된 사용자입니다. 다른 이름을 입력하세요." }, 409);
      }
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const record: AccessUser = {
        id: crypto.randomUUID(), user,
        key: "ak_" + Array.from(bytes, value => value.toString(16).padStart(2, "0")).join(""),
        status: "active", createdAt: new Date().toISOString(),
      };
      await blob.setJSON(ACCESS_USERS_KEY, [...users, record]);
      return jsonResponse({ user: record }, 201, { "cache-control": "no-store" });
    }, { strict: true });
  }
  if (body?.action === "block" && typeof body.id === "string") {
    const id = body.id;
    return withBlobGuard(blob, "access_users_guard", async () => {
      const users = await readUsers(blob);
      const index = users.findIndex(user => user.id === id);
      if (index === -1) return jsonResponse({ error: "사용자를 찾을 수 없습니다. 목록을 새로고침하세요." }, 404);
      const user: AccessUser = { ...users[index], status: "blocked" };
      await blob.setJSON(ACCESS_USERS_KEY, users.map((item, position) => position === index ? user : item));
      return jsonResponse({ user }, 200, { "cache-control": "no-store" });
    }, { strict: true });
  }
  return jsonResponse({ error: "사용자 발급 또는 차단 요청을 확인하세요." }, 400);
}

export const ACCESS_USERS_HTML = `<section class="card" data-tab="settings" id="accessUsers" aria-labelledby="accessUsersTitle">
  <p class="card-title" id="accessUsersTitle">사용자 키 관리</p>
  <p class="card-note">사용자마다 다른 이용 키를 발급해요. 차단하면 다음 요청부터 이용할 수 없어요.</p>
  <form id="accessIssue">
    <label class="field-label" for="accessUserName">사용자 이름</label>
    <input class="field" id="accessUserName" name="user" maxlength="80" placeholder="키를 받을 사용자 이름" required autocomplete="off">
    <div class="btn-row"><button class="btn btn-primary" id="accessIssueButton" type="submit">무작위 키 발급</button></div>
  </form>
  <p class="card-note" id="accessNotice" role="status" aria-live="polite"></p>
  <div id="accessUserList" class="access-user-list" aria-label="사용자 목록"></div>
  <details class="access-help"><summary>키 사용 방법</summary>
    <p class="card-note">키 복사를 누르고 Nightbot 명령어 응답 주소의 <code>key=</code> 뒤에 붙여 넣으세요. 기존 key가 있으면 값만 바꿔요. 엑셀 명령어도 같은 사용자 키를 사용해요.</p>
    <code class="access-example">$(urlfetch https://agu.thenoir.dev/?ch=채널명&amp;q=$(querystring)&amp;key=발급받은키)</code>
    <p class="card-note">채널명은 실제 채널명으로 바꾸세요. 위 채널 전용 key와는 별개이며, 관리자 비밀번호나 환경 변수에 넣지 않아요. 타인에게 공개하지 마세요. 정상 키여도 채팅 명령어가 꺼져 있으면 응답하지 않아요.</p>
  </details>
</section>`;

export const ACCESS_USERS_JS = `
(() => {
const list = document.getElementById('accessUserList');
const notice = document.getElementById('accessNotice');
async function api(body) {
  const response = await fetch('/admin/access-users', body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'aguking-admin' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청에 실패했습니다. 다시 시도하세요.');
  return data;
}
async function load() {
  const data = await api();
  list.replaceChildren();
  if (!data.users.length) {
    const empty = document.createElement('p');
    empty.className = 'card-note';
    empty.textContent = '아직 발급한 사용자가 없습니다.';
    list.append(empty);
  }
  for (const user of data.users) {
    const item = document.createElement('article');
    item.className = 'access-user';
    const heading = document.createElement('div');
    heading.className = 'access-user-head';
    const name = document.createElement('strong');
    name.textContent = user.user;
    const state = document.createElement('span');
    state.className = 'access-state' + (user.status === 'blocked' ? ' blocked' : '');
    state.textContent = user.status === 'active' ? '작동 중' : '차단됨';
    heading.append(name, state);
    const keyBox = document.createElement('div');
    keyBox.className = 'key-box';
    const key = document.createElement('code');
    key.textContent = user.key;
    keyBox.append(key);
    const actions = document.createElement('div');
    actions.className = 'btn-row';
    const copy = document.createElement('button');
    copy.type = 'button'; copy.className = 'btn btn-sm'; copy.textContent = '키 복사';
    copy.setAttribute('aria-label', user.user + ' 키 복사');
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(user.key); notice.textContent = '키를 복사했습니다.'; }
      catch { notice.textContent = '키를 선택해 직접 복사하세요.'; }
    });
    const block = document.createElement('button');
    block.type = 'button'; block.className = 'btn btn-sm btn-danger';
    block.textContent = user.status === 'active' ? '차단' : '차단됨';
    block.disabled = user.status === 'blocked';
    block.setAttribute('aria-label', user.user + ' 차단');
    block.addEventListener('click', async () => {
      block.disabled = true;
      try { await api({ action: 'block', id: user.id }); await load(); notice.textContent = user.user + ' 사용자를 차단했습니다.'; }
      catch (error) { notice.textContent = error.message; block.disabled = false; }
    });
    actions.append(copy, block);
    item.append(heading, keyBox, actions);
    list.append(item);
  }
}
document.getElementById('accessIssue').addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.getElementById('accessIssueButton');
  const name = document.getElementById('accessUserName');
  button.disabled = true; notice.textContent = '발급 중...';
  try { await api({ action: 'issue', user: name.value }); name.value = ''; await load(); notice.textContent = '새 이용 키를 발급했습니다.'; }
  catch (error) { notice.textContent = error.message; }
  finally { button.disabled = false; }
});
load().catch(error => { notice.textContent = error.message; });
})();`;
