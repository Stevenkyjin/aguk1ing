//Update. 2026-09-03. ver. 0.0.5. (YouTube Live 자동 초기화 추가)
/**
 * 이번 업데이트: !스택 추가/차감/Admin 페이지에서 소수점 숫자 (예: 0.5, 1.5) 를
 * 사용할 수 있도록 변경했습니다. (정수만 쓰던 기존 채널도 그대로 호환됩니다)
 *
 * 사용법 (배포 후 나이트봇 명령어):
 * !스택 $(urlfetch https://aguking-stack.val.run/?ch=$(eval encodeURIComponent("$(channel)"))&q=$(querystring))
 * Timer $(urlfetch https://aguking-stack.val.run/?ch=$(eval encodeURIComponent("$(channel)"))&q=)
 *
 * 동작:
 *   !스택                  -> 저장된 항목 전체 조회 (예: "금연 1, 먹지마 1")
 *   !스택 추가 금연          -> "금연" 항목 1 증가 (숫자 생략 시 기본 1)
 *   !스택 추가 금연 3        -> "금연" 항목 3 증가
 *   !스택 차감 금연          -> "금연" 항목 1 감소 (숫자 생략 시 기본 1)
 *   !스택 차감 금연 3        -> "금연" 항목 3 감소
 *   !스택 삭제 금연          -> "금연" 삭제
 *   !스택 초기화             -> 해당 채널의 스택 초기화
 *
 * 채널 (ch) 별로 따로 저장되므로 여러 방송 채널에서 같이 써도 데이터가 섞이지 않습니다.
 *
 * ── 이번 업데이트 ──────────────────────────────────────────
 * 디자인을 다크 그린 톤에서 화이트/블루 톤 라이트 테마로 변경했습니다.
 * (Monitor / Admin / History 3 개 페이지 모두 동일하게 적용)
 * 로직/기능은 변경 사항 없음 (색상 관련 CSS 만 수정).
 *
 * ── ver. 0.0.2 ──────────────────────────────────────────
 * YouTube Live 방송 시작 시 자동 초기화 기능 추가.
 * 외부 Cron 이 1분마다 /youtube-check?secret=값 호출 필요.
 */

const EMOJI_MAP: Record<string, string> = {
  "금연": "🚭",
  "흡연": "🚬",
  "먹어": "🍚",
  "먹지마": "🚫",
  "짠": "🍻",
  "오늘의 재미": "🤣",
  "무서움 지수": "👻",
};

// 채널 표시 이름 매핑: 왼쪽 (ch 파라미터로 들어오는 실제 값) -> 오른쪽 (화면에 보여줄 이름)
// 새 채널을 추가하고 싶으면 이 객체에 한 줄씩 추가하면 됩니다.
const CHANNEL_NAME_MAP: Record<string, string> = {
  "암본이수혁aguking": "암본이수혁aguking",
};

// 자동 새로고침 주기 (ms) - 공통 상수.
// 이 값 하나만 바꾸면 Monitor(/monitor), Admin(/admin), History(/history) 페이지의
// 자동 새로고침 주기와 체크박스 라벨 문구 ("N 초마다 자동 새로고침") 가 전부 함께 바뀝니다.
// 예) 60 초로 바꾸려면 아래 값을 60000 으로 수정하세요.
const AUTO_REFRESH_INTERVAL_MS = 15000;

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
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Stack Monitoring</title>
<style>
  :root {
    --bg: #f5f8fc;
    --panel: #ffffff;
    --line: #dde6f0;
    --text: #1c2733;
    --dim: #7891a8;
    --accent: #3b82f6;
    --input-bg: #eef3f9;
    --warn: #f0a02a;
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

  .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; flex-wrap: wrap; gap: 8px; }
  h1 { font-size: 15px; font-weight: 600; letter-spacing: 0.02em; color: var(--dim); margin: 0; }
  h1 span { color: var(--accent); }
  .admin-link {
    font-size: 12px; color: var(--dim); text-decoration: none;
    border: 1px solid var(--line); border-radius: 999px; padding: 5px 12px;
    display: inline-flex; align-items: center; gap: 4px;
    background: var(--panel);
  }
  .admin-link:hover { color: var(--text); border-color: var(--accent); }

  .panel {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 16px;
    margin-bottom: 14px;
    box-shadow: 0 1px 2px rgba(59, 130, 246, 0.06);
  }

  label { display: block; font-size: 12px; color: var(--dim); margin-bottom: 6px; }

  .row { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  input[type="text"] {
    flex: 1;
    min-width: 0;
    background: var(--input-bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    color: var(--text);
    padding: 9px 10px;
    font-family: inherit;
    font-size: 16px;
  }
  input[type="text"]:focus { outline: none; border-color: var(--accent); }

  button {
    background: var(--accent);
    color: #ffffff;
    border: none;
    border-radius: 6px;
    padding: 9px 14px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    min-height: 40px;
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
    background: var(--panel);
    border: 1px solid var(--line);
    color: var(--dim);
    padding: 5px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    min-height: 32px;
  }
  .preset:hover { color: var(--text); border-color: var(--accent); }

  .toolbar { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; flex-wrap: wrap; gap: 8px; }
  .auto { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dim); }
  .auto input { accent-color: var(--accent); }

  .status { font-size: 12px; color: var(--dim); margin: 10px 0 4px; min-height: 16px; }
  .status.err { color: #e0455a; }

  .items { display: flex; flex-direction: column; gap: 8px; }
  .item {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    background: var(--input-bg);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 10px 12px;
    gap: 8px;
  }
  .item .name { font-size: 14px; word-break: break-word; }
  .item .count { font-size: 14px; font-weight: 700; color: var(--accent); }

  .empty {
    text-align: center;
    color: var(--dim);
    font-size: 13px;
    padding: 28px 0;
  }
  .updated { text-align: right; font-size: 11px; color: var(--dim); margin-top: 10px; }

  @media (max-width: 380px) {
    body { padding: 16px 12px 48px; }
    .row { flex-direction: column; }
    .row button { width: 100%; }
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <h1>Stack Monitoring <span> · </span> aguking-stack</h1>
    <a class="admin-link" href="/history">🕒 History</a>
    <a class="admin-link" href="/admin">⚙ Admin</a>
  </div>

  <div class="panel">
    <label for="ch">채널</label>
    <div class="row">
      <input id="ch" type="text" placeholder="ex) 런던보안관">
      <button id="loadBtn">확인</button>
    </div>
    <div class="presets" id="presets"></div>

    <div class="toolbar">
      <label class="auto"><input type="checkbox" id="autoRefresh"> ${
  AUTO_REFRESH_INTERVAL_MS / 15000
}초마다 자동 새로고침</label>
      <button class="ghost" id="refreshBtn">새로고침 (수동)</button>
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
    updatedEl.textContent = "Latest update: " + new Date().toLocaleTimeString("ko-KR");
    setStatus("정상적으로 불러왔습니다.");
  } catch (e) {
    setStatus("불러오지 못했습니다.", true);
  }
}

document.getElementById("loadBtn").onclick = load;
document.getElementById("refreshBtn").onclick = load;
document.getElementById("autoRefresh").onchange = (e) => {
  if (e.target.checked) {
    timer = setInterval(load, ${AUTO_REFRESH_INTERVAL_MS});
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
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Stack Admin</title>
<style>
  :root {
    --bg: #f5f8fc;
    --panel: #ffffff;
    --line: #dde6f0;
    --text: #1c2733;
    --dim: #7891a8;
    --accent: #3b82f6;
    --input-bg: #eef3f9;
    --danger: #e0455a;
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
  .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 16px; margin-bottom: 14px; box-shadow: 0 1px 2px rgba(59, 130, 246, 0.06); }
  label { display: block; font-size: 12px; color: var(--dim); margin-bottom: 6px; }
  .row { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  input[type="text"], input[type="number"], select {
    flex: 1; min-width: 0; background: var(--input-bg); border: 1px solid var(--line); border-radius: 6px;
    color: var(--text); padding: 9px 10px; font-family: inherit; font-size: 16px;
  }
  input:focus, select:focus { outline: none; border-color: var(--accent); }
  button {
    background: var(--accent); color: #ffffff; border: none; border-radius: 6px;
    padding: 9px 14px; font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
    min-height: 40px;
  }
  button:hover { filter: brightness(1.08); }
  button.ghost { background: transparent; color: var(--dim); border: 1px solid var(--line); font-weight: 500; }
  button.ghost:hover { color: var(--text); border-color: var(--accent); }
  button.danger { background: var(--danger); color: #ffffff; }
  button.small { padding: 5px 9px; font-size: 12px; min-height: 32px; }
  .presets { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .preset { background: var(--panel); border: 1px solid var(--line); color: var(--dim); padding: 5px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; min-height: 32px; }
  .preset:hover { color: var(--text); border-color: var(--accent); }
  .preset.active { color: var(--accent); border-color: var(--accent); }
  .toolbar { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; flex-wrap: wrap; gap: 8px; }
  .auto { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dim); }
  .auto input { accent-color: var(--accent); }
  .status { font-size: 12px; color: var(--dim); margin: 10px 0 4px; min-height: 16px; }
  .status.err { color: var(--danger); }
  .items { display: flex; flex-direction: column; gap: 8px; }
  .item { display: flex; align-items: center; justify-content: space-between; background: var(--input-bg); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; gap: 8px; flex-wrap: wrap; }
  .item .name { font-size: 14px; flex: 1; word-break: break-word; min-width: 80px; }
  .item .count { font-size: 14px; font-weight: 700; color: var(--accent); min-width: 28px; text-align: right; }
  .item .btns { display: flex; gap: 4px; align-items: center; }
  .item .step { width: 48px; text-align: center; padding: 5px 4px; font-size: 12px; min-width: 0; }
  .empty { text-align: center; color: var(--dim); font-size: 13px; padding: 28px 0; }
  .addbar { display: flex; gap: 6px; }
  .addbar input[type="text"] { flex: 2; }
  .addbar input[type="number"] { flex: 1; max-width: 70px; }
  .footer-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; flex-wrap: wrap; }

  @media (max-width: 380px) {
    body { padding: 16px 12px 48px; }
    .row:not(.addbar) { flex-direction: column; }
    .row:not(.addbar) button { width: 100%; }
    .footer-actions { flex-direction: column; }
    .footer-actions button { width: 100%; }
  }
</style>
</head>
<body>
<div class="wrap">
  <h1>Stack Admin <span> · </span> aguking-stack</h1>

  <div class="panel">
    <label class="auto" style="margin-bottom:0;">
      <input type="checkbox" id="maintenanceToggle"> Maintenance mode
    </label>
    <div class="status" id="maintenanceStatus">상태 확인 중...</div>
  </div>

  <div class="panel">
    <label for="ch">채널</label>
    <div class="row">
      <input id="ch" type="text" placeholder="ex) 런던보안관">
      <button id="loadBtn">불러오기</button>
    </div>
    <div class="presets" id="presets"></div>

    <div class="toolbar">
      <label class="auto"><input type="checkbox" id="autoRefresh"> ${
  AUTO_REFRESH_INTERVAL_MS / 15000
}초마다 자동 새로고침</label>
      <button class="ghost" id="refreshBtn">새로고침 (수동)</button>
    </div>
  </div>

  <div class="status" id="status">채널을 선택하거나 입력한 뒤 불러오기를 눌러주세요.</div>

  <div class="panel" id="resultPanel" style="display:none;">
    <div class="items" id="items"></div>

    <div class="row addbar" style="margin-top:12px;">
      <select id="newItem">
        <option value="흡연">흡연</option>
        <option value="금연">금연</option>
        <option value="먹어">먹어</option>
        <option value="먹지마">먹지마</option>
        <option value="짠">짠</option>
        <option value="__custom__">직접입력</option>
      </select>
      <input id="newItemCustom" type="text" placeholder="입력" style="display:none;">
      <input id="newAmount" type="number" value="1" step="any" min="0.01" inputmode="decimal">
      <button class="ghost" id="subBtn">차감</button>
      <button id="addBtn">추가</button>
    </div>

    <div class="footer-actions">
      <button class="ghost danger" id="resetBtn">Channel Reset</button>
      <button class="ghost danger" id="resetHistoryBtn">History Reset</button>
    </div>
  </div>
</div>

<script>
const API = "/";
const PRESETS = [
  { label: "암본이수혁aguking", value: "암본이수혁aguking" },
];

const chInput = document.getElementById("ch");
const statusEl = document.getElementById("status");
const resultPanel = document.getElementById("resultPanel");
const itemsEl = document.getElementById("items");
const presetsEl = document.getElementById("presets");
const newItemSelect = document.getElementById("newItem");
const newItemCustom = document.getElementById("newItemCustom");
let timer = null;

const maintenanceToggle = document.getElementById("maintenanceToggle");
const maintenanceStatusEl = document.getElementById("maintenanceStatus");

function renderMaintenanceStatus(on) {
  maintenanceStatusEl.textContent = on
    ? "🔧 ON - 나이트봇 요청에는 점검 안내 문구만 응답합니다."
    : "정상 작동 중입니다.";
}

async function loadMaintenanceStatus() {
  try {
    const res = await fetch("/admin/maintenance-status", { cache: "no-store" });
    if (!res.ok) throw new Error("unauthorized");
    const data = await res.json();
    maintenanceToggle.checked = !!data.on;
    renderMaintenanceStatus(!!data.on);
  } catch (e) {
    maintenanceStatusEl.textContent = "점검 모드 상태를 불러오지 못했습니다.";
  }
}

maintenanceToggle.addEventListener("change", async (e) => {
  const on = e.target.checked;
  maintenanceStatusEl.textContent = "변경 중...";
  try {
    const res = await fetch("/admin/maintenance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ on }),
    });
    if (!res.ok) throw new Error("failed");
    renderMaintenanceStatus(on);
  } catch (err) {
    maintenanceStatusEl.textContent = "변경하지 못했습니다.";
    maintenanceToggle.checked = !on;
  }
});

loadMaintenanceStatus();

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
    const m = c.match(/^(.*)\\s(-?\\d+(?:\\.\\d+)?)$/);
    if (!m) return { name: c, rawName: c, count: "" };
    const displayName = m[1].trim();
    return { name: displayName, rawName: stripEmoji(displayName), count: m[2] };
  });
}

function stripEmoji(name) {
  const m = name.match(/^\\p{Extended_Pictographic}\\uFE0F?\\s+(.*)$/u);
  return m ? m[1] : name;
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

// 양수 (정수 또는 소수) 문자열인지 검사합니다. ("1", "1.5", "0.25" 등 허용 / 음수, 지수표기, 빈 문자열 등은 거부)
function parseStrictPositiveInt(raw) {
  const s = String(raw).trim();
  if (!/^\\d+(\\.\\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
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
        '<input type="number" class="step" value="1" step="any" min="0.01" inputmode="decimal">' +
        '<button class="ghost small" data-act="minus">차감</button>' +
        '<button class="small" data-act="plus">추가</button>' +
        '<button class="ghost danger small" data-act="del">삭제</button>' +
      '</span>';
    const stepInput = row.querySelector(".step");
    const getStep = () => parseStrictPositiveInt(stepInput.value);
    row.querySelector('[data-act="plus"]').onclick = () => {
      const n = getStep();
      if (n === null) { setStatus("숫자는 0 보다 큰 값 (소수 가능) 만 입력할 수 있습니다.", true); return; }
      runCommand("추가 " + it.rawName + " " + n);
    };
    row.querySelector('[data-act="minus"]').onclick = () => {
      const n = getStep();
      if (n === null) { setStatus("숫자는 0 보다 큰 값 (소수 가능) 만 입력할 수 있습니다.", true); return; }
      runCommand("차감 " + it.rawName + " " + n);
    };
    row.querySelector('[data-act="del"]').onclick = () => {
      if (confirm(it.name + " 항목을 완전히 삭제할까요?")) runCommand("삭제 " + it.rawName);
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
document.getElementById("refreshBtn").onclick = load;
document.getElementById("autoRefresh").onchange = (e) => {
  if (e.target.checked) {
    timer = setInterval(load, ${AUTO_REFRESH_INTERVAL_MS});
  } else {
    clearInterval(timer);
  }
};
newItemSelect.onchange = () => {
  const isCustom = newItemSelect.value === "__custom__";
  newItemCustom.style.display = isCustom ? "" : "none";
  if (isCustom) newItemCustom.focus();
};
newItemCustom.addEventListener("keydown", (e) => { if (e.key === "Enter") document.getElementById("addBtn").click(); });
function getNewItemName() {
  const isCustom = newItemSelect.value === "__custom__";
  return isCustom ? newItemCustom.value.trim() : newItemSelect.value;
}
function getNewAmount() {
  const raw = document.getElementById("newAmount").value;
  const n = parseStrictPositiveInt(raw);
  if (n === null) {
    setStatus("숫자는 0 보다 큰 값 (소수 가능) 만 입력할 수 있습니다.", true);
    return null;
  }
  return n;
}
document.getElementById("addBtn").onclick = () => {
  const isCustom = newItemSelect.value === "__custom__";
  const name = getNewItemName();
  if (!name) { setStatus("항목 이름을 입력해주세요.", true); return; }
  const amount = getNewAmount();
  if (amount === null) return;
  runCommand("추가 " + name + " " + amount);
  if (isCustom) newItemCustom.value = "";
};
document.getElementById("subBtn").onclick = () => {
  const isCustom = newItemSelect.value === "__custom__";
  const name = getNewItemName();
  if (!name) { setStatus("항목 이름을 입력해주세요.", true); return; }
  const amount = getNewAmount();
  if (amount === null) return;
  runCommand("차감 " + name + " " + amount);
  if (isCustom) newItemCustom.value = "";
};
document.getElementById("resetBtn").onclick = () => {
  const ch = chInput.value.trim();
  if (!ch) return;
  if (confirm(ch + " 채널의 모든 항목을 초기화할까요? 되돌릴 수 없습니다.")) {
    runCommand("초기화");
  }
};
document.getElementById("resetHistoryBtn").onclick = () => {
  const ch = chInput.value.trim();
  if (!ch) { setStatus("채널을 입력해주세요.", true); return; }
  if (confirm(ch + " 채널의 기록 (History) 을 모두 삭제할까요? 되돌릴 수 없습니다.")) {
    runCommand("기록초기화");
  }
};
chInput.addEventListener("keydown", (e) => { if (e.key === "Enter") load(); });
</script>
</body>
</html>`;

const HISTORY_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Stack History</title>
<style>
  :root {
    --bg: #f5f8fc;
    --panel: #ffffff;
    --line: #dde6f0;
    --text: #1c2733;
    --dim: #7891a8;
    --accent: #3b82f6;
    --input-bg: #eef3f9;
    --warn: #f0a02a;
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
  .wrap { max-width: 640px; margin: 0 auto; }

  .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; flex-wrap: wrap; gap: 8px; }
  h1 { font-size: 15px; font-weight: 600; letter-spacing: 0.02em; color: var(--dim); margin: 0; }
  h1 span { color: var(--accent); }
  .admin-link {
    font-size: 12px; color: var(--dim); text-decoration: none;
    border: 1px solid var(--line); border-radius: 999px; padding: 5px 12px;
    display: inline-flex; align-items: center; gap: 4px;
    background: var(--panel);
  }
  .admin-link:hover { color: var(--text); border-color: var(--accent); }

  .panel {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 16px;
    margin-bottom: 14px;
    box-shadow: 0 1px 2px rgba(59, 130, 246, 0.06);
  }

  label { display: block; font-size: 12px; color: var(--dim); margin-bottom: 6px; }

  .row { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  input[type="text"] {
    flex: 1;
    min-width: 0;
    background: var(--input-bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    color: var(--text);
    padding: 9px 10px;
    font-family: inherit;
    font-size: 16px;
  }
  input[type="text"]:focus { outline: none; border-color: var(--accent); }

  button {
    background: var(--accent);
    color: #ffffff;
    border: none;
    border-radius: 6px;
    padding: 9px 14px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    min-height: 40px;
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
    background: var(--panel);
    border: 1px solid var(--line);
    color: var(--dim);
    padding: 5px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    min-height: 32px;
  }
  .preset:hover { color: var(--text); border-color: var(--accent); }

  .toolbar { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; flex-wrap: wrap; gap: 8px; }
  .auto { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dim); }
  .auto input { accent-color: var(--accent); }

  .status { font-size: 12px; color: var(--dim); margin: 10px 0 4px; min-height: 16px; }
  .status.err { color: #e0455a; }

  .log { display: flex; flex-direction: column; gap: 6px; }
  .entry {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    background: var(--input-bg);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 10px 12px;
    gap: 10px;
    flex-wrap: wrap;
  }
  .entry .when { font-size: 11px; color: var(--dim); white-space: nowrap; }
  .entry .what { font-size: 13px; flex: 1; min-width: 140px; }
  .entry .action { font-weight: 700; }
  .entry .action.add { color: var(--accent); }
  .entry .action.sub { color: var(--warn); }
  .entry .action.del { color: #e0455a; }
  .entry .action.reset { color: #e0455a; }
  .entry .count { font-size: 12px; color: var(--dim); white-space: nowrap; }

  .empty {
    text-align: center;
    color: var(--dim);
    font-size: 13px;
    padding: 28px 0;
  }

  @media (max-width: 380px) {
    body { padding: 16px 12px 48px; }
    .row { flex-direction: column; }
    .row button { width: 100%; }
    .entry { flex-direction: column; align-items: flex-start; }
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <h1>Stack History <span> · </span> aguking-stack</h1>
    <a class="admin-link" href="/monitor">📊 Monitor</a>
  </div>

  <div class="panel">
    <label for="ch">채널</label>
    <div class="row">
      <input id="ch" type="text" placeholder="ex) 런던보안관">
      <button id="loadBtn">확인</button>
    </div>
    <div class="presets" id="presets"></div>

    <div class="toolbar">
      <label class="auto"><input type="checkbox" id="autoRefresh"> ${
  AUTO_REFRESH_INTERVAL_MS / 15000
}초마다 자동 새로고침</label>
      <button class="ghost" id="refreshBtn">새로고침 (수동)</button>
    </div>
  </div>

  <div class="status" id="status">채널을 선택하거나 입력한 뒤 확인을 눌러주세요.</div>

  <div class="panel" id="resultPanel" style="display:none;">
    <div class="log" id="log"></div>
  </div>
</div>

<script>
const API = "/";
const PRESETS = [
  { label: "암본이수혁aguking", value: "암본이수혁aguking" },
];

const ACTION_LABEL = {
  "추가": { text: "추가", cls: "add" },
  "차감": { text: "차감", cls: "sub" },
  "삭제": { text: "삭제", cls: "del" },
  "초기화": { text: "초기화", cls: "reset" },
};

const chInput = document.getElementById("ch");
const statusEl = document.getElementById("status");
const resultPanel = document.getElementById("resultPanel");
const logEl = document.getElementById("log");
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

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleString("ko-KR", { hour12: false });
  } catch {
    return iso;
  }
}

async function load() {
  const ch = chInput.value.trim();
  if (!ch) { setStatus("채널을 입력해주세요.", true); return; }
  setStatus("불러오는 중...");
  try {
    const url = API + "?ch=" + encodeURIComponent(ch) + "&history=1";
    const res = await fetch(url, { cache: "no-store" });
    const entries = await res.json();
    resultPanel.style.display = "block";
    logEl.innerHTML = "";
    if (!entries.length) {
      logEl.innerHTML = '<div class="empty">기록이 없습니다.</div>';
    } else {
      entries.slice().reverse().forEach(e => {
        const meta = ACTION_LABEL[e.action] || { text: e.action, cls: "" };
        const row = document.createElement("div");
        row.className = "entry";
        const itemPart = e.item ? (e.item + (typeof e.amount === "number" ? " " + (meta.cls === "sub" ? "-" : "+") + e.amount : "")) : "";
        const countPart = (typeof e.count === "number") ? ("현재: " + e.count) : "";
        row.innerHTML =
          '<span class="when">' + formatTime(e.time) + '</span>' +
          '<span class="what"><span class="action ' + meta.cls + '">' + meta.text + '</span>' + (itemPart ? " · " + itemPart : "") + '</span>' +
          '<span class="count">' + countPart + '</span>';
        logEl.appendChild(row);
      });
    }
    setStatus("정상적으로 불러왔습니다.");
  } catch (e) {
    setStatus("불러오지 못했습니다.", true);
  }
}

document.getElementById("loadBtn").onclick = load;
document.getElementById("refreshBtn").onclick = load;
document.getElementById("autoRefresh").onchange = (e) => {
  if (e.target.checked) {
    timer = setInterval(load, ${AUTO_REFRESH_INTERVAL_MS});
  } else {
    clearInterval(timer);
  }
};
chInput.addEventListener("keydown", (e) => { if (e.key === "Enter") load(); });
</script>
</body>
</html>`;

// 관리자 인증: 계정별 비밀번호 지원
//
// Val Town → Env vars 에 아래처럼 한 개만 추가합니다.
//
// Name:  ADMIN_ACCOUNTS
// Value: admin1: 비밀번호 1,manager1: 비밀번호 2,mod_kim: 비밀번호 3
//
// 주의:
// - 계정과 비밀번호 사이는 콜론 (:) 으로 구분합니다.
// - 계정 묶음 사이는 쉼표 (,) 로 구분합니다.
// - 아이디/비밀번호에는 쉼표 (,) 와 콜론 (:) 을 사용하지 마세요.
function checkAuth(req: Request): boolean {
  const rawAccounts = Deno.env.get("ADMIN_ACCOUNTS") || "";

  // "아이디:비밀번호,아이디:비밀번호" 를 Map 으로 변환
  const accounts = new Map<string, string>();

  for (const entry of rawAccounts.split(",")) {
    const separatorIndex = entry.indexOf(":");

    // 아이디:비밀번호 형식이 아닐 경우 무시
    if (separatorIndex <= 0) {
      continue;
    }

    const username = entry.slice(0, separatorIndex).trim();
    const password = entry.slice(separatorIndex + 1).trim();

    if (username && password) {
      accounts.set(username, password);
    }
  }

  // 등록된 관리자가 없으면 항상 차단
  if (accounts.size === 0) {
    return false;
  }

  const authHeader = req.headers.get("authorization") || "";

  if (!authHeader.startsWith("Basic ")) {
    return false;
  }

  try {
    // Basic Auth 헤더의 Base64("아이디:비밀번호") 해석
    const decoded = atob(authHeader.slice("Basic ".length));
    const separatorIndex = decoded.indexOf(":");

    if (separatorIndex < 0) {
      return false;
    }

    const inputUser = decoded.slice(0, separatorIndex).trim();
    const inputPassword = decoded.slice(separatorIndex + 1);

    // 입력한 아이디에 해당하는 비밀번호가 맞는지 확인
    return accounts.get(inputUser) === inputPassword;
  } catch {
    return false;
  }
}

// 점검 모드: 켜져 있으면 나이트봇이 호출하는 메인 API 가 실제 스택 데이터 대신
// 고정된 점검 안내 문구만 응답합니다. (Admin/Monitor/History 페이지는 그대로 동작)
const MAINTENANCE_KEY = "system_maintenance";
const MAINTENANCE_MESSAGE = "⚙ 스택명령어 점검중입니다.";

async function getMaintenanceMode(
  blob: { getJSON: (k: string) => Promise<unknown> },
): Promise<boolean> {
  try {
    const v = await blob.getJSON(MAINTENANCE_KEY) as { on?: boolean } | null;
    return !!v?.on;
  } catch {
    return false;
  }
}

async function setMaintenanceMode(
  blob: { setJSON: (k: string, v: unknown) => Promise<void> },
  on: boolean,
): Promise<void> {
  await blob.setJSON(MAINTENANCE_KEY, { on });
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

// 소수점 오차 (예: 0.1 + 0.2 = 0.30000000000000004) 를 방지하기 위해
// 계산 후 소수점 6 자리로 반올림합니다.
function roundAmount(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

// "추가 오늘의 재미 1" 처럼 항목 이름에 공백이 들어가도 되도록,
// 맨 뒤 토큰이 숫자 (정수 또는 소수) 면 수량으로, 나머지는 전부 항목 이름으로 합칩니다.
function splitItemAndAmount(rest: string[]): { item: string; amount: number } {
  if (rest.length > 1 && /^-?\\d+(\\.\\d+)?$/.test(rest[rest.length - 1])) {
    return {
      item: rest.slice(0, -1).join(" "),
      amount: roundAmount(parseFloat(rest[rest.length - 1])),
    };
  }
  return { item: rest.join(" "), amount: 1 };
}

// 기록 (히스토리) 항목 최대 보관 개수 (채널당)
const MAX_HISTORY_ENTRIES = 200;

interface HistoryEntry {
  time: string; // ISO timestamp
  action: "추가" | "차감" | "삭제" | "초기화";
  item?: string;
  amount?: number;
  count?: number;
}

async function appendHistory(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
    setJSON: (k: string, v: unknown) => Promise<void>;
  },
  channel: string,
  entry: HistoryEntry,
): Promise<void> {
  const key = `history_${channel}`;
  let history: HistoryEntry[] = [];
  try {
    const existing = await blob.getJSON(key);
    if (Array.isArray(existing)) history = existing as HistoryEntry[];
  } catch {
    history = [];
  }
  history.push(entry);
  if (history.length > MAX_HISTORY_ENTRIES) {
    history = history.slice(history.length - MAX_HISTORY_ENTRIES);
  }
  await blob.setJSON(key, history);
}

function formatStack(stack: Record<string, number>): string {
  const keys = Object.keys(stack);
  if (keys.length === 0) return "저장된 항목이 없습니다.";
  return keys.map((k) => `${label(k)} ${stack[k]}`).join(", ");
}

// ── YouTube Live 자동 초기화 설정 ──────────────────────────────
const YOUTUBE_CHANNEL_ID = "UC1LiqB9tfyRge5fZ2-7BTVQ";
const YOUTUBE_STACK_CHANNEL = "암본이수혁aguking";
const YOUTUBE_API_KEY = Deno.env.get("YOUTUBE_API_KEY") || "";
const YOUTUBE_AUTO_RESET_KEY = "youtube_live_auto_reset";

type YouTubeLiveState = {
  videoId?: string;
  wasLive?: boolean;
};

async function getYouTubeLiveVideoId(): Promise<string | null> {
  if (!YOUTUBE_API_KEY) return null;

  const youtubeUrl = new URL("https://www.googleapis.com/youtube/v3/search");
  youtubeUrl.searchParams.set("part", "id");
  youtubeUrl.searchParams.set("channelId", YOUTUBE_CHANNEL_ID);
  youtubeUrl.searchParams.set("eventType", "live");
  youtubeUrl.searchParams.set("type", "video");
  youtubeUrl.searchParams.set("maxResults", "1");
  youtubeUrl.searchParams.set("key", YOUTUBE_API_KEY);

  try {
    const response = await fetch(youtubeUrl);
    if (!response.ok) return null;

    const data = await response.json() as {
      items?: Array<{ id?: { videoId?: string } }>;
    };
    return data.items?.[0]?.id?.videoId || null;
  } catch {
    return null;
  }
}

async function getYouTubeLiveState(
  blob: { getJSON: (key: string) => Promise<unknown> },
): Promise<YouTubeLiveState> {
  try {
    return ((await blob.getJSON(YOUTUBE_AUTO_RESET_KEY)) as YouTubeLiveState) ||
      {};
  } catch {
    return {};
  }
}

async function setYouTubeLiveState(
  blob: { setJSON: (key: string, value: unknown) => Promise<void> },
  state: YouTubeLiveState,
): Promise<void> {
  await blob.setJSON(YOUTUBE_AUTO_RESET_KEY, state);
}

export default async function (req: Request): Promise<Response> {
  const { blob } = await import("https://esm.town/v/std/blob");
  const url = new URL(req.url);

  // ── 관리자 페이지 (버튼으로 추가/차감/삭제) - 인증 필요 ──────────────────────────────
  if (url.pathname === "/admin") {
    if (!checkAuth(req)) return unauthorizedResponse();
    return new Response(ADMIN_HTML, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  // ── 모니터링 페이지 (프리셋 버튼 + 직접 입력형 디자인) ──────────────────────────────
  if (url.pathname === "/monitor") {
    return new Response(MONITOR_HTML, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  // ── 기록 (히스토리) 페이지: 언제 무엇이 추가/차감/삭제됐는지 로그 ──────────────────
  if (url.pathname === "/history") {
    return new Response(HISTORY_HTML, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  // ── YouTube Live 상태 확인 및 자동 초기화 API ──────────────────
  // 외부 Cron 이 1 분마다 호출:
  // https://aguking-stack.val.run/youtube-check?secret=설정한값
  if (url.pathname === "/youtube-check") {
    const checkSecret = Deno.env.get("YOUTUBE_CHECK_SECRET") || "";

    // YOUTUBE_CHECK_SECRET 이 설정된 경우에만 secret 검증
    if (checkSecret && url.searchParams.get("secret") !== checkSecret) {
      return new Response("권한이 없습니다.", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    if (!YOUTUBE_API_KEY) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "YOUTUBE_API_KEY 환경변수가 설정되지 않았습니다.",
        }),
        {
          status: 500,
          headers: { "content-type": "application/json; charset=utf-8" },
        },
      );
    }

    const liveVideoId = await getYouTubeLiveVideoId();
    const previous = await getYouTubeLiveState(blob);

    // 라이브가 아닌 경우: 다음 라이브 시작 때 초기화할 수 있도록 상태 변경
    if (!liveVideoId) {
      await setYouTubeLiveState(blob, { wasLive: false });

      return new Response(
        JSON.stringify({
          ok: true,
          live: false,
          reset: false,
          channel: YOUTUBE_STACK_CHANNEL,
        }),
        {
          headers: { "content-type": "application/json; charset=utf-8" },
        },
      );
    }

    // 오프라인 → 라이브 전환 또는 새 라이브 영상일 때 한 번만 초기화
    const shouldReset = !previous.wasLive || previous.videoId !== liveVideoId;

    if (shouldReset) {
      await blob.delete(`stack_${YOUTUBE_STACK_CHANNEL}`);

      await appendHistory(blob, YOUTUBE_STACK_CHANNEL, {
        time: new Date().toISOString(),
        action: "초기화",
      });
    }

    // 같은 라이브에서 반복 초기화되지 않도록 방송 ID 저장
    await setYouTubeLiveState(blob, {
      videoId: liveVideoId,
      wasLive: true,
    });

    return new Response(
      JSON.stringify({
        ok: true,
        live: true,
        reset: shouldReset,
        videoId: liveVideoId,
        channel: YOUTUBE_STACK_CHANNEL,
      }),
      {
        headers: { "content-type": "application/json; charset=utf-8" },
      },
    );
  }

  // ── 점검 모드 상태 조회 API (관리자 전용) ──────────────────
  if (url.pathname === "/admin/maintenance-status") {
    if (!checkAuth(req)) return unauthorizedResponse();
    const on = await getMaintenanceMode(blob);
    return new Response(JSON.stringify({ on }), {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  // ── 점검 모드 켜기/끄기 API (관리자 전용) ──────────────────
  if (url.pathname === "/admin/maintenance" && req.method === "POST") {
    if (!checkAuth(req)) return unauthorizedResponse();
    let body: { on?: boolean } = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }
    const on = body.on === true;
    await setMaintenanceMode(blob, on);
    return new Response(JSON.stringify({ on }), {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  // ── 기록 (히스토리) 조회 API: ?ch=채널&history=1 → JSON 배열 ──────────────────
  if (url.searchParams.get("history") === "1") {
    const historyChannel = (url.searchParams.get("ch") || "default").trim();
    let history: HistoryEntry[] = [];
    try {
      const existing = await blob.getJSON(`history_${historyChannel}`);
      if (Array.isArray(existing)) history = existing as HistoryEntry[];
    } catch {
      history = [];
    }
    return new Response(JSON.stringify(history), {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  // ── 점검 모드일 때는 나이트봇으로 나가는 응답을 안내 문구로 대체하고,
  //    스택 조회/수정을 하지 않습니다. ──────────────────────────────
  if (await getMaintenanceMode(blob)) {
    return new Response(MAINTENANCE_MESSAGE, {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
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
    const parts = query.split(/\\s+/);
    const command = parts[0];
    if (command === "추가") {
      const { item, amount } = splitItemAndAmount(parts.slice(1));
      if (!item) {
        responseText =
          "사용법 : !스택 추가 [항목] [숫자 (생략가능, 소수 가능)]";
      } else {
        stack[item] = roundAmount((stack[item] || 0) + amount);
        await blob.setJSON(key, stack);
        await appendHistory(blob, channel, {
          time: new Date().toISOString(),
          action: "추가",
          item,
          amount,
          count: stack[item],
        });
        responseText = `${label(item)} ${stack[item]}`;
      }
    } else if (command === "차감" || command === "빼기") {
      const { item, amount } = splitItemAndAmount(parts.slice(1));
      if (!item) {
        responseText =
          "사용법 : !스택 차감 (빼기) [항목] [숫자 (생략가능, 소수 가능)]";
      } else if (!(item in stack)) {
        responseText = `${label(item)} 항목이 없습니다.`;
      } else {
        stack[item] = roundAmount(stack[item] - amount);
        if (stack[item] <= 0) {
          delete stack[item];
          await blob.setJSON(key, stack);
          await appendHistory(blob, channel, {
            time: new Date().toISOString(),
            action: "차감",
            item,
            amount,
            count: 0,
          });
          responseText = `${label(item)} 0 이하가 되어 삭제했습니다.`;
        } else {
          await blob.setJSON(key, stack);
          await appendHistory(blob, channel, {
            time: new Date().toISOString(),
            action: "차감",
            item,
            amount,
            count: stack[item],
          });
          responseText = `${label(item)} ${stack[item]}`;
        }
      }
    } else if (command === "삭제") {
      const item = parts.slice(1).join(" ");
      if (!item) {
        responseText = "사용법 : !스택 삭제 [항목]";
      } else if (!(item in stack)) {
        responseText = `${label(item)} 항목이 없습니다.`;
      } else {
        delete stack[item];
        await blob.setJSON(key, stack);
        await appendHistory(blob, channel, {
          time: new Date().toISOString(),
          action: "삭제",
          item,
        });
        responseText = `${label(item)} 삭제했습니다.`;
      }
    } else if (command === "초기화") {
      await blob.delete(key);
      await appendHistory(blob, channel, {
        time: new Date().toISOString(),
        action: "초기화",
      });
      responseText = "스택을 초기화했습니다.";
    } else if (command === "기록초기화") {
      // 스택 (항목/수량) 자체는 건드리지 않고, 히스토리 로그만 비웁니다.
      await blob.delete(`history_${channel}`);
      responseText = "기록 (History) 을 초기화했습니다.";
    } else {
      responseText =
        "알 수 없는 명령입니다. (추가/차감/삭제/초기화/기록초기화 지원)";
    }
  }
  return new Response(responseText, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}