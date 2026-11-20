// 2026.11.20 Ver. 2.4.28
import {
  type BlobStore,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  htmlResponse,
  jsonResponse,
  NO_FRAME_HEADERS,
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
    return htmlResponse(renderAccessUsers(), 200, { ...NO_FRAME_HEADERS, "cache-control": "no-store" });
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

function renderAccessUsers(): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>사용자 키 관리</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f7f9;color:#18212e;font-family:system-ui,sans-serif}main{max-width:1120px;margin:auto;padding:32px 20px}a{color:#4055ac}h1{margin:24px 0 8px;font-size:28px}p{color:#596675;line-height:1.6}.card{background:white;border:1px solid #dce1e8;border-radius:16px;padding:24px;margin-top:24px;box-shadow:0 4px 18px #19233205}form{display:flex;gap:12px;align-items:end}label{display:grid;gap:8px;flex:1;font-size:14px}input,button{font:inherit;border-radius:9px;border:1px solid #c9d1dd;padding:11px 14px}input{min-width:0}button{cursor:pointer;background:#fff;color:#18212e}button.primary{background:#354caf;border-color:#354caf;color:white}button:disabled{opacity:.5;cursor:default}#notice{min-height:24px;margin:16px 0 0}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;padding:16px 10px;border-bottom:1px solid #e7ebf0;font-size:14px}th{color:#586575;font-weight:600}th:first-child{width:18%}th:nth-child(2){width:46%}th:nth-child(3){width:18%}th:last-child{width:18%}code{display:block;overflow-wrap:anywhere;font-size:12px;line-height:1.7;color:#35415a}.copy{font-size:12px;padding:5px 9px;margin-top:8px}.state{display:inline-block;border-radius:20px;padding:5px 9px;background:#e6f5ec;color:#176139;white-space:nowrap}.blocked{background:#edf0f4;color:#687384}.empty{padding:32px;text-align:center}td:first-child{overflow-wrap:anywhere}@media(max-width:600px){main{padding:20px 12px}.card{padding:16px 8px}form{padding:0 8px;flex-direction:column;align-items:stretch}th,td{padding:12px 5px;font-size:12px}td button{padding:7px;font-size:12px}.state{padding:4px 6px}}
</style></head><body><main><a href="/admin">← 관리자 화면</a><h1>사용자 키 관리</h1><p>사용자별 이용 키를 발급하고 작동 상태를 관리하세요.</p>
<section class="card"><form id="issue"><label for="user">사용자 이름<input id="user" name="user" maxlength="80" placeholder="키를 받을 사용자 이름" required autocomplete="off"></label><button class="primary" id="issueButton" type="submit">무작위 키 발급</button></form><p id="notice" role="status" aria-live="polite"></p></section>
<section class="card" aria-label="사용자 목록"><table><thead><tr><th>사용자</th><th>이용 키</th><th>상태</th><th>관리</th></tr></thead><tbody id="users"></tbody></table></section></main>
<script>
const list=document.getElementById('users');
const notice=document.getElementById('notice');
async function api(body){
 const response=await fetch('/admin/access-users',body?{method:'POST',headers:{'content-type':'application/json','x-requested-with':'aguking-admin'},body:JSON.stringify(body)}:{cache:'no-store'});
 const data=await response.json();
 if(!response.ok)throw new Error(data.error||'요청에 실패했습니다. 다시 시도하세요.');
 return data;
}
async function load(){
 const data=await api();list.replaceChildren();
 if(!data.users.length){const row=list.insertRow();const cell=row.insertCell();cell.colSpan=4;cell.className='empty';cell.textContent='아직 발급한 사용자가 없습니다.';return;}
 for(const user of data.users){
  const row=list.insertRow();row.insertCell().textContent=user.user;
  const keyCell=row.insertCell();const key=document.createElement('code');key.textContent=user.key;keyCell.append(key);
  const copy=document.createElement('button');copy.type='button';copy.className='copy';copy.textContent='키 복사';copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(user.key);notice.textContent='키를 복사했습니다.';}catch{notice.textContent='키를 선택해 직접 복사하세요.';}});keyCell.append(copy);
  const state=document.createElement('span');state.className='state'+(user.status==='blocked'?' blocked':'');state.textContent=user.status==='active'?'작동 중':'차단됨';row.insertCell().append(state);
  const block=document.createElement('button');block.type='button';block.textContent=user.status==='active'?'차단':'차단됨';block.disabled=user.status==='blocked';block.setAttribute('aria-label',user.user+' 차단');
  block.addEventListener('click',async()=>{block.disabled=true;try{await api({action:'block',id:user.id});await load();notice.textContent=user.user+' 사용자를 차단했습니다.';}catch(error){notice.textContent=error.message;block.disabled=false;}});row.insertCell().append(block);
 }
}
document.getElementById('issue').addEventListener('submit',async event=>{event.preventDefault();const button=document.getElementById('issueButton');button.disabled=true;notice.textContent='발급 중...';try{await api({action:'issue',user:document.getElementById('user').value});document.getElementById('user').value='';await load();notice.textContent='새 이용 키를 발급했습니다.';}catch(error){notice.textContent=error.message;}finally{button.disabled=false;}});
load().catch(error=>{notice.textContent=error.message;});
</script></body></html>`;
}
