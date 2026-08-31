const EMOJI_MAP: Record<string, string> = {
  "금연": "🚭",
  "흡연": "🚬",
  "먹어": "🍚",
  "먹지마": "🚫",
};

// 채널 표시 이름 매핑: 왼쪽(ch 파라미터로 들어오는 실제 값) -> 오른쪽(화면에 보여줄 이름)
// 새 채널을 추가하고 싶으면 이 객체에 한 줄씩 추가하면 됩니다.
const CHANNEL_NAME_MAP: Record<string, string> = {
  "런던보안관": "어니언맨",
  "암본이수혁aguking": "암본이수혁aguking",
};

function label(item: string): string {
  const emoji = EMOJI_MAP[item];
  return emoji ? `${emoji} ${item}` : item;
}

function channelLabel(ch: string): string {
  return CHANNEL_NAME_MAP[ch] || ch;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const MONITOR_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>스택 모니터링</title>
<style>
  :root {
    --bg: #0e1210;
    --panel: #161c19;
    --line: #2a332e;
    --text: #e7ede9;
    --dim: #7d8e85;
    --accent: #5fd38d;
    --warn: #e0a94f;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: "SF Mono", "D2Coding", Consolas, monospace;
    padding: 24px 16px 60px;
    min-height: 100vh;
  }
  .wrap { max-width: 560px; margin: 0 auto; }

  h1 {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--dim);
    margin: 0 0 20px;
  }
  h1 span { color: var(--accent); }

  .panel {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 16px;
    margin-bottom: 14px;
  }

  label { display: block; font-size: 12px; color: var(--dim); margin-bottom: 6px; }

  .row { display: flex; gap: 8px; margin-bottom: 10px; }
  input[type="text"] {
    flex: 1;
    background: #0b0f0d;
    border: 1px solid var(--line);
    border-radius: 6px;
    color: var(--text);
    padding: 9px 10px;
    font-family: inherit;
    font-size: 13px;
  }
  input[type="text"]:focus { outline: none; border-color: var(--accent); }

  button {
    background: var(--accent);
    color: #08130d;
    border: none;
    border-radius: 6px;
    padding: 9px 14px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  button:hover { filter: brightness(1.08); }
  button.ghost {
    background: transparent;
    color: var(--dim);
    border: 1px solid var(--line);
    font-weight: 500;
  }
  button.ghost:hover { color: var(--text); border-color: var(--accent); }

  .presets { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .preset {
    background: transparent;
    border: 1px solid var(--line);
    color: var(--dim);
    padding: 5px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
  }
  .preset:hover { color: var(--text); border-color: var(--accent); }

  .toolbar { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; }
  .auto { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dim); }
  .auto input { accent-color: var(--accent); }

  .status { font-size: 12px; color: var(--dim); margin: 10px 0 4px; min-height: 16px; }
  .status.err { color: #e07d6f; }

  .items { display: flex; flex-direction: column; gap: 8px; }
  .item {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    background: #0b0f0d;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 10px 12px;
  }
  .item .name { font-size: 14px; }
  .item .count { font-size: 14px; font-weight: 700; color: var(--accent); }

  .empty {
    text-align: center;
    color: var(--dim);
    font-size: 13px;
    padding: 28px 0;
  }

  .updated { text-align: right; font-size: 11px; color: var(--dim); margin-top: 10px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>스택 모니터링 <span>·</span> aguk1ing-stack</h1>

  <div class="panel">
    <label for="ch">채널 (ch 값)</label>
    <div class="row">
      <input id="ch" type="text" placeholder="예: 런던보안관">
      <button id="loadBtn">확인</button>
    </div>
    <div class="presets" id="presets"></div>

    <div class="toolbar">
      <label class="auto"><input type="checkbox" id="autoRefresh"> 5초마다 자동 새로고침</label>
      <button class="ghost" id="refreshBtn">새로고침</button>
    </div>
  </div>

  <div class="status" id="status">채널을 선택하거나 입력한 뒤 확인을 눌러주세요.</div>

  <div class="panel" id="resultPanel" style="display:none;">
    <div class="items" id="items"></div>
    <div class="updated" id="updated"></div>
  </div>
</div>

<script>
const API = "/";
const PRESETS = [
  { label: "어니언맨", value: "런던보안관" },
  { label: "암본이수혁aguking", value: "암본이수혁aguking" },
];

const chInput = document.getElementById("ch");
const statusEl = document.getElementById("status");
const resultPanel = document.getElementById("resultPanel");
const itemsEl = document.getElementById("items");
const updatedEl = document.getElementById("updated");
const presetsEl = document.getElementById("presets");
let timer = null;

PRESETS.forEach(p => {
  const b = document.createElement("button");
  b.className = "preset";
  b.textContent = p.label;
  b.onclick = () => { chInput.value = p.value; load(); };
  presetsEl.appendChild(b);
});

function setStatus(msg, isErr) {
  statusEl.textContent = msg;
  statusEl.className = "status" + (isErr ? " err" : "");
}

function parseStackText(text) {
  const t = text.trim();
  if (t === "저장된 항목이 없습니다.") return [];
  return t.split(",").map(chunk => {
    const c = chunk.trim();
    const m = c.match(/^(.*)\\s(-?\\d+)$/);
    if (!m) return { name: c, count: "" };
    return { name: m[1].trim(), count: m[2] };
  });
}

async function load() {
  const ch = chInput.value.trim();
  if (!ch) { setStatus("채널을 입력해주세요.", true); return; }
  setStatus("불러오는 중...");
  try {
    const url = API + "?ch=" + encodeURIComponent(ch) + "&q=";
    const res = await fetch(url, { cache: "no-store" });
    const text = await res.text();
    const items = parseStackText(text);
    resultPanel.style.display = "block";
    itemsEl.innerHTML = "";
    if (items.length === 0) {
      itemsEl.innerHTML = '<div class="empty">저장된 항목이 없습니다.</div>';
    } else {
      items.forEach(it => {
        const row = document.createElement("div");
        row.className = "item";
        row.innerHTML = '<span class="name">' + it.name + '</span><span class="count">' + it.count + '</span>';
        itemsEl.appendChild(row);
      });
    }
    updatedEl.textContent = "마지막 갱신: " + new Date().toLocaleTimeString("ko-KR");
    setStatus("정상적으로 불러왔습니다.");
  } catch (e) {
    setStatus("불러오지 못했습니다.", true);
  }
}

document.getElementById("loadBtn").onclick = load;
document.getElementById("refreshBtn").onclick = load;
document.getElementById("autoRefresh").onchange = (e) => {
  if (e.target.checked) {
    timer = setInterval(load, 5000);
  } else {
    clearInterval(timer);
  }
};
chInput.addEventListener("keydown", (e) => { if (e.key === "Enter") load(); });
</script>
</body>
</html>`;

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>스택 관리자</title>
<style>
  :root {
    --bg: #0e1210;
    --panel: #161c19;
    --line: #2a332e;
    --text: #e7ede9;
    --dim: #7d8e85;
    --accent: #5fd38d;
    --danger: #e0736a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: "SF Mono", "D2Coding", Consolas, monospace;
    padding: 24px 16px 60px;
    min-height: 100vh;
  }
  .wrap { max-width: 560px; margin: 0 auto; }
  h1 { font-size: 15px; font-weight: 600; color: var(--dim); margin: 0 0 20px; }
  h1 span { color: var(--accent); }
  .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 16px; margin-bottom: 14px; }
  label { display: block; font-size: 12px; color: var(--dim); margin-bottom: 6px; }
  .row { display: flex; gap: 8px; margin-bottom: 10px; }
  input[type="text"], input[type="number"], select {
    flex: 1; background: #0b0f0d; border: 1px solid var(--line); border-radius: 6px;
    color: var(--text); padding: 9px 10px; font-family: inherit; font-size: 13px;
  }
  input:focus, select:focus { outline: none; border-color: var(--accent); }
  button {
    background: var(--accent); color: #08130d; border: none; border-radius: 6px;
    padding: 9px 14px; font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  button:hover { filter: brightness(1.08); }
  button.ghost { background: transparent; color: var(--dim); border: 1px solid var(--line); font-weight: 500; }
  button.ghost:hover { color: var(--text); border-color: var(--accent); }
  button.danger { background: var(--danger); color: #1a0805; }
  button.small { padding: 5px 9px; font-size: 12px; }
  .presets { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .preset { background: transparent; border: 1px solid var(--line); color: var(--dim); padding: 5px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; }
  .preset:hover { color: var(--text); border-color: var(--accent); }
  .preset.active { color: var(--accent); border-color: var(--accent); }
  .status { font-size: 12px; color: var(--dim); margin: 10px 0 4px; min-height: 16px; }
  .status.err { color: var(--danger); }
  .items { display: flex; flex-direction: column; gap: 8px; }
  .item { display: flex; align-items: center; justify-content: space-between; background: #0b0f0d; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; gap: 8px; }
  .item .name { font-size: 14px; flex: 1; }
  .item .count { font-size: 14px; font-weight: 700; color: var(--accent); min-width: 28px; text-align: right; }
  .item .btns { display: flex; gap: 4px; }
  .empty { text-align: center; color: var(--dim); font-size: 13px; padding: 28px 0; }
  .addbar { display: flex; gap: 6px; }
  .addbar input[type="text"] { flex: 2; }
  .addbar input[type="number"] { flex: 1; max-width: 70px; }
  .footer-actions { display: flex; justify-content: flex-end; margin-top: 4px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>스택 관리자 <span>·</span> aguk1ing-stack</h1>

  <div class="panel">
    <label for="ch">채널</label>
    <div class="row">
      <input id="ch" type="text" placeholder="예: 런던보안관">
      <button id="loadBtn">불러오기</button>
    </div>
    <div class="presets" id="presets"></div>
  </div>

  <div class="status" id="status">채널을 선택하거나 입력한 뒤 불러오기를 눌러주세요.</div>

  <div class="panel" id="resultPanel" style="display:none;">
    <div class="items" id="items"></div>

    <div class="row addbar" style="margin-top:12px;">
      <input id="newItem" type="text" placeholder="새 항목 이름">
      <input id="newAmount" type="number" value="1">
      <button id="addBtn">추가</button>
    </div>

    <div class="footer-actions">
      <button class="ghost danger" id="resetBtn">채널 초기화</button>
    </div>
  </div>
</div>

<script>
const API = "/";
const PRESETS = [
  { label: "어니언맨", value: "런던보안관" },
  { label: "암본이수혁aguking", value: "암본이수혁aguking" },
];

const chInput = document.getElementById("ch");
const statusEl = document.getElementById("status");
const resultPanel = document.getElementById("resultPanel");
const itemsEl = document.getElementById("items");
const presetsEl = document.getElementById("presets");

PRESETS.forEach(p => {
  const b = document.createElement("button");
  b.className = "preset";
  b.textContent = p.label;
  b.onclick = () => { chInput.value = p.value; highlightPreset(p.value); load(); };
  presetsEl.appendChild(b);
});

function highlightPreset(value) {
  [...presetsEl.children].forEach((b, i) => {
    b.classList.toggle("active", PRESETS[i].value === value);
  });
}

function setStatus(msg, isErr) {
  statusEl.textContent = msg;
  statusEl.className = "status" + (isErr ? " err" : "");
}

function parseStackText(text) {
  const t = text.trim();
  if (t === "저장된 항목이 없습니다.") return [];
  return t.split(",").map(chunk => {
    const c = chunk.trim();
    const m = c.match(/^(.*)\\s(-?\\d+)$/);
    if (!m) return { name: c, count: "" };
    return { name: m[1].trim(), count: m[2] };
  });
}

async function callApi(ch, q) {
  const url = API + "?ch=" + encodeURIComponent(ch) + "&q=" + encodeURIComponent(q);
  const res = await fetch(url, { cache: "no-store" });
  return await res.text();
}

async function load() {
  const ch = chInput.value.trim();
  if (!ch) { setStatus("채널을 입력해주세요.", true); return; }
  setStatus("불러오는 중...");
  try {
    const text = await callApi(ch, "");
    render(parseStackText(text));
    setStatus("정상적으로 불러왔습니다.");
  } catch (e) {
    setStatus("불러오지 못했습니다.", true);
  }
}

function render(items) {
  resultPanel.style.display = "block";
  itemsEl.innerHTML = "";
  if (items.length === 0) {
    itemsEl.innerHTML = '<div class="empty">저장된 항목이 없습니다.</div>';
    return;
  }
  items.forEach(it => {
    const row = document.createElement("div");
    row.className = "item";
    row.innerHTML =
      '<span class="name">' + it.name + '</span>' +
      '<span class="count">' + it.count + '</span>' +
      '<span class="btns">' +
        '<button class="ghost small" data-act="minus">-1</button>' +
        '<button class="small" data-act="plus">+1</button>' +
        '<button class="ghost danger small" data-act="del">삭제</button>' +
      '</span>';
    row.querySelector('[data-act="plus"]').onclick = () => runCommand("추가 " + it.name + " 1");
    row.querySelector('[data-act="minus"]').onclick = () => runCommand("차감 " + it.name + " 1");
    row.querySelector('[data-act="del"]').onclick = () => {
      if (confirm(it.name + " 항목을 완전히 삭제할까요?")) runCommand("삭제 " + it.name);
    };
    itemsEl.appendChild(row);
  });
}

async function runCommand(q) {
  const ch = chInput.value.trim();
  if (!ch) { setStatus("채널을 입력해주세요.", true); return; }
  setStatus("처리 중...");
  try {
    await callApi(ch, q);
    await load();
  } catch (e) {
    setStatus("처리하지 못했습니다.", true);
  }
}

document.getElementById("loadBtn").onclick = load;
document.getElementById("addBtn").onclick = () => {
  const name = document.getElementById("newItem").value.trim();
  const amount = document.getElementById("newAmount").value.trim() || "1";
  if (!name) { setStatus("항목 이름을 입력해주세요.", true); return; }
  runCommand("추가 " + name + " " + amount);
  document.getElementById("newItem").value = "";
};
document.getElementById("resetBtn").onclick = () => {
  const ch = chInput.value.trim();
  if (!ch) return;
  if (confirm(ch + " 채널의 모든 항목을 초기화할까요? 되돌릴 수 없습니다.")) {
    runCommand("초기화");
  }
};
chInput.addEventListener("keydown", (e) => { if (e.key === "Enter") load(); });
</script>
</body>
</html>`;

// 관리자 인증: val.town 프로젝트의 Environment Variables에 아래 두 값을 등록하세요.
// ADMIN_USER=admin (원하는 아이디)
// ADMIN_PASSWORD=원하는비밀번호
function checkAuth(req: Request): boolean {
  const expectedUser = Deno.env.get("ADMIN_USER") || "admin";
  const expectedPass = Deno.env.get("ADMIN_PASSWORD");
  if (!expectedPass) {
    // 비밀번호가 설정되어 있지 않으면 안전을 위해 항상 인증 실패 처리
    return false;
  }
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Basic ")) return false;
  try {
    const decoded = atob(authHeader.slice("Basic ".length));
    const sepIndex = decoded.indexOf(":");
    const user = decoded.slice(0, sepIndex);
    const pass = decoded.slice(sepIndex + 1);
    return user === expectedUser && pass === expectedPass;
  } catch {
    return false;
  }
}

function unauthorizedResponse(): Response {
  return new Response("인증이 필요합니다.", {
    status: 401,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "WWW-Authenticate": 'Basic realm="Admin Area", charset="UTF-8"',
    },
  });
}

export default async function (req: Request): Promise<Response> {
  const { blob } = await import("https://esm.town/v/std/blob");
  const url = new URL(req.url);

  // ── 관리자 페이지 (버튼으로 추가/차감/삭제) - 인증 필요 ──────────────────────────────
  if (url.pathname === "/admin") {
    if (!checkAuth(req)) return unauthorizedResponse();
    return new Response(ADMIN_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  // ── 모니터링 페이지 (프리셋 버튼 + 직접 입력형 디자인) ──────────────────────────────
  if (url.pathname === "/monitor") {
    return new Response(MONITOR_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  // ── 기존 스택 추가/차감/삭제/초기화 API ──────────────────────────────
  const channel = (url.searchParams.get("ch") || "default").trim();
  const query = (url.searchParams.get("q") || "").trim();
  const key = `stack_${channel}`;
  let stack: Record<string, number> = {};
  try {
    const existing = await blob.getJSON(key);
    if (existing) stack = existing as Record<string, number>;
  } catch {
    stack = {};
  }
  let responseText: string;
  if (query === "") {
    responseText = formatStack(stack);
  } else {
    const parts = query.split(/\s+/);
    const command = parts[0];
    if (command === "추가") {
      const item = parts[1];
      const amount = parseInt(parts[2], 10) || 1;
      if (!item) {
        responseText = "사용법: !스택 추가 [항목] [숫자(생략가능)]";
      } else {
        stack[item] = (stack[item] || 0) + amount;
        await blob.setJSON(key, stack);
        responseText = `${label(item)} ${stack[item]}`;
      }
    } else if (command === "차감" || command === "빼기") {
      const item = parts[1];
      const amount = parseInt(parts[2], 10) || 1;
      if (!item) {
        responseText = "사용법: !스택 차감(빼기) [항목] [숫자(생략가능)]";
      } else if (!(item in stack)) {
        responseText = `${label(item)} 항목이 없습니다.`;
      } else {
        stack[item] -= amount;
        if (stack[item] <= 0) {
          delete stack[item];
          await blob.setJSON(key, stack);
          responseText = `${label(item)} 0 이하가 되어 삭제했습니다.`;
        } else {
          await blob.setJSON(key, stack);
          responseText = `${label(item)} ${stack[item]}`;
        }
      }
    } else if (command === "삭제") {
      const item = parts[1];
      if (!item) {
        responseText = "사용법: !스택 삭제 [항목]";
      } else if (!(item in stack)) {
        responseText = `${label(item)} 항목이 없습니다.`;
      } else {
        delete stack[item];
        await blob.setJSON(key, stack);
        responseText = `${label(item)} 삭제했습니다.`;
      }
    } else if (command === "초기화") {
      await blob.delete(key);
      responseText = "스택을 초기화했습니다.";
    } else {
      responseText = "알 수 없는 명령입니다. (추가/차감/삭제/초기화 지원)";
    }
  }
  return new Response(responseText, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function formatStack(stack: Record<string, number>): string {
  const keys = Object.keys(stack);
  if (keys.length === 0) return "저장된 항목이 없습니다.";
  return keys.map((k) => `${label(k)} ${stack[k]}`).join(", ");
}
