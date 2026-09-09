// ver.3.4 FINAL SINGLE-FILE
import { blob } from "https://esm.town/v/std/blob";
const EMOJI_MAP: Record<string, string> = {
  "금연": "🚭",
  "흡연": "🚬",
  "먹어": "🍚",
  "먹지마": "🚫",
  "짠": "🍻",
  "오늘의 재미": "🤣",
  "무서움 지수": "👻",
  "문어": "🐙",
  "꽃게": "🦀",
  "소라": "🐚",
};

// 현재 사용하는 정식 채널명
const PRIMARY_CHANNEL = "암본이수혁aguking";

// 기존에 사용하던 채널명
const LEGACY_CHANNELS = [
  "암본이수혁 aguking",
];

// 채널 표시 이름
const CHANNEL_NAME_MAP: Record<string, string> = {
  [PRIMARY_CHANNEL]: PRIMARY_CHANNEL,
  "암본이수혁 aguking": PRIMARY_CHANNEL,
};

const AUTO_REFRESH_INTERVAL_MS = 15000;

// Monitor/Admin/History 세 페이지가 동일하게 쓰는 클라이언트 JS.
// (이전에는 세 <script> 블록에 똑같은 함수가 각각 복사돼 있었다.)
const CLIENT_COMMON_JS = `
function setStatus(msg, isErr) {
  statusEl.textContent = msg;
  statusEl.className = "status" + (isErr ? " err" : "");
}

function formatCount(raw) {
  if (raw === "" || raw === null || raw === undefined) return "";
  const n = Number(raw);
  if (!Number.isFinite(n)) return String(raw);
  return n.toLocaleString("en-US", { maximumFractionDigits: 6 });
}
`;

function label(item: string): string {
  const emoji = EMOJI_MAP[item];
  return emoji ? `${emoji} ${item}` : item;
}

function channelLabel(ch: string): string {
  return CHANNEL_NAME_MAP[ch] || ch;
}

// ─────────────────────────────────────────────
// Channel Validation Helpers (Patched)
// ─────────────────────────────────────────────

const MAX_CHANNEL_LENGTH = 100;
const MAX_ITEM_LENGTH = 100;

// ── NFC 정규화 헬퍼 (신규) ──
// Twitch/Nightbot 클라이언트에 따라 한글이 조합형(NFD)으로 전달되는 경우가 있어
// 문자열 비교(===)가 실패하는 문제를 방지하기 위해 항상 완성형(NFC)으로 통일한다.
function toNfc(value: string): string {
  try {
    return String(value ?? "").normalize("NFC");
  } catch {
    return String(value ?? "");
  }
}

function normalizeChannel(channel: string): string {
  const trimmed = toNfc(String(channel ?? "").trim());
  if (trimmed === "암본이수혁 aguking") return PRIMARY_CHANNEL;
  return trimmed || PRIMARY_CHANNEL;
}

function isSafeChannelName(channel: string): boolean {
  return (
    typeof channel === "string" &&
    channel.length > 0 &&
    channel.length <= MAX_CHANNEL_LENGTH &&
    !/[\x00-\x1F\x7F]/.test(channel)
  );
}

function isSafeItemName(item: string): boolean {
  return (
    typeof item === "string" &&
    item.length > 0 &&
    item.length <= MAX_ITEM_LENGTH &&
    !/[\x00-\x1F\x7F]/.test(item)
  );
}

// ─────────────────────────────────────────────
// Monitor HTML
// ─────────────────────────────────────────────

const MONITOR_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Stack Monitoring</title>

<style>
:root {
  --bg:#f5f8fc;
  --panel:#fff;
  --line:#dde6f0;
  --text:#1c2733;
  --dim:#7891a8;
  --accent:#3b82f6;
  --input-bg:#eef3f9;
  --danger:#e0455a;
}

* { box-sizing:border-box; }

body {
  margin:0;
  background:var(--bg);
  color:var(--text);
  font-family:"SF Mono","D2Coding",Consolas,monospace;
  padding:24px 16px 60px;
  min-height:100vh;
}

.wrap {
  max-width:560px;
  margin:0 auto;
}

.header {
  display:flex;
  align-items:center;
  justify-content:space-between;
  margin-bottom:20px;
  flex-wrap:wrap;
  gap:8px;
}

h1 {
  font-size:15px;
  font-weight:600;
  letter-spacing:.02em;
  color:var(--dim);
  margin:0;
}

h1 span {
  color:var(--accent);
}

.admin-link {
  font-size:12px;
  color:var(--dim);
  text-decoration:none;
  border:1px solid var(--line);
  border-radius:999px;
  padding:5px 12px;
  display:inline-flex;
  align-items:center;
  gap:4px;
  background:var(--panel);
}

.admin-link:hover {
  color:var(--text);
  border-color:var(--accent);
}

.panel {
  background:var(--panel);
  border:1px solid var(--line);
  border-radius:10px;
  padding:16px;
  margin-bottom:14px;
  box-shadow:0 1px 2px rgba(59,130,246,.06);
}

label {
  display:block;
  font-size:12px;
  color:var(--dim);
  margin-bottom:6px;
}

.row {
  display:flex;
  gap:8px;
  margin-bottom:10px;
  flex-wrap:wrap;
}

input[type="text"] {
  flex:1;
  min-width:0;
  background:var(--input-bg);
  border:1px solid var(--line);
  border-radius:6px;
  color:var(--text);
  padding:9px 10px;
  font-family:inherit;
  font-size:16px;
}

input[type="text"]:focus {
  outline:none;
  border-color:var(--accent);
}

button {
  background:var(--accent);
  color:#fff;
  border:none;
  border-radius:6px;
  padding:9px 14px;
  font-family:inherit;
  font-size:13px;
  font-weight:600;
  cursor:pointer;
  min-height:40px;
}

button:hover {
  filter:brightness(1.08);
}

button.ghost {
  background:transparent;
  color:var(--dim);
  border:1px solid var(--line);
  font-weight:500;
}

button.ghost:hover {
  color:var(--text);
  border-color:var(--accent);
}

.presets {
  display:flex;
  flex-wrap:wrap;
  gap:6px;
  margin-bottom:12px;
}

.preset {
  background:var(--panel);
  border:1px solid var(--line);
  color:var(--dim);
  padding:5px 10px;
  border-radius:999px;
  font-size:12px;
  font-weight:500;
  min-height:32px;
}

.preset:hover {
  color:var(--text);
  border-color:var(--accent);
}

.toolbar {
  display:flex;
  align-items:center;
  justify-content:space-between;
  margin-top:4px;
  flex-wrap:wrap;
  gap:8px;
}

.auto {
  display:flex;
  align-items:center;
  gap:6px;
  font-size:12px;
  color:var(--dim);
}

.auto input {
  accent-color:var(--accent);
}

.status {
  font-size:12px;
  color:var(--dim);
  margin:10px 0 4px;
  min-height:16px;
}

.status.err {
  color:var(--danger);
}

.items {
  display:flex;
  flex-direction:column;
  gap:8px;
}

.item {
  display:flex;
  align-items:baseline;
  justify-content:space-between;
  background:var(--input-bg);
  border:1px solid var(--line);
  border-radius:8px;
  padding:10px 12px;
  gap:8px;
}

.item .name {
  font-size:14px;
  word-break:break-word;
}

.item .count {
  font-size:14px;
  font-weight:700;
  color:var(--accent);
}

.empty {
  text-align:center;
  color:var(--dim);
  font-size:13px;
  padding:28px 0;
}

.updated {
  text-align:right;
  font-size:11px;
  color:var(--dim);
  margin-top:10px;
}

@media (max-width:380px) {
  body {
    padding:16px 12px 48px;
  }

  .row {
    flex-direction:column;
  }

  .row button {
    width:100%;
  }
}
</style>
</head>

<body>
<div class="wrap">

<div class="header">
  <h1>Stack Monitoring <span> · </span> aguking-stack</h1>

  <a class="admin-link" href="/history">
    🕒 History
  </a>

  <a class="admin-link" href="/admin">
    ⚙ Admin
  </a>
</div>

<div class="panel">

<label for="ch">채널</label>

<div class="row">
  <input
    id="ch"
    type="text"
    value="${PRIMARY_CHANNEL}"
    placeholder="ex) 런던보안관"
  >

  <button id="loadBtn">확인</button>
</div>

<div class="presets" id="presets"></div>

<div class="toolbar">
  <label class="auto">
    <input type="checkbox" id="autoRefresh">
    ${AUTO_REFRESH_INTERVAL_MS / 1000}초마다 자동 새로고침
  </label>
</div>

</div>

<div class="status" id="status">
  불러오는 중...
</div>

<div class="panel" id="resultPanel" style="display:none;">
  <div class="items" id="items"></div>
  <div class="updated" id="updated"></div>
</div>

</div>

<script>
const API = window.location.origin + "/";

const PRESETS = [
  {
    label: "${PRIMARY_CHANNEL}",
    value: "${PRIMARY_CHANNEL}"
  }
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

  b.type = "button";
  b.className = "preset";
  b.textContent = p.label;

  b.onclick = () => {
    chInput.value = p.value;
    load();
  };

  presetsEl.appendChild(b);
});

${CLIENT_COMMON_JS}

function parseStackText(text) {
  const t = text.trim();

  if (t === "🤖​ 현재 스택 없음.") {
    return [];
  }

  return t.split(",").map(chunk => {
    const c = chunk.trim();

    const m = c.match(/^(.*)\\s(-?\\d+(?:\\.\\d+)?)$/);

    if (!m) {
      return {
        name:c,
        count:""
      };
    }

    return {
      name:m[1].trim(),
      count:m[2]
    };
  });
}

async function requestText(path, options) {
  const res = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    ...(options || {})
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error("HTTP " + res.status + (text ? ": " + text : ""));
  }
  return text;
}

async function load() {
  const ch = chInput.value.trim();

  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }

  setStatus("불러오는 중...");

  try {
    const url = API + "?ch=" + encodeURIComponent(ch) + "&q=";
    const text = await requestText(url);
    const items = parseStackText(text);

    resultPanel.style.display = "block";
    itemsEl.replaceChildren();

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "🤖​ 현재 스택 없음.";
      itemsEl.appendChild(empty);

    } else {
      items.forEach(it => {
        const row = document.createElement("div");
        row.className = "item";

        const nameEl = document.createElement("span");
        nameEl.className = "name";
        nameEl.textContent = it.name;

        const countEl = document.createElement("span");
        countEl.className = "count";
        countEl.textContent = formatCount(it.count);

        row.appendChild(nameEl);
        row.appendChild(countEl);

        itemsEl.appendChild(row);
      });
    }

    updatedEl.textContent =
      "Latest update: " +
      new Date().toLocaleTimeString("ko-KR");

    setStatus("정상적으로 불러왔습니다.");

  } catch (e) {
    setStatus(
      "불러오지 못했습니다: " +
      (e && e.message ? e.message : "알 수 없는 오류"),
      true
    );
  }
}

document.getElementById("loadBtn").onclick = load;

document.getElementById("autoRefresh").onchange = e => {
  if (e.target.checked) {
    clearInterval(timer);

    timer = setInterval(
      load,
      ${AUTO_REFRESH_INTERVAL_MS}
    );

  } else {
    clearInterval(timer);
    timer = null;
  }
};

chInput.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    load();
  }
});

chInput.value = PRESETS[0].value;
load();
</script>

</body>
</html>`;

// ─────────────────────────────────────────────
// Admin HTML
// ─────────────────────────────────────────────

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Stack Admin</title>

<style>
:root {
  --bg:#f5f8fc;
  --panel:#fff;
  --line:#dde6f0;
  --text:#1c2733;
  --dim:#7891a8;
  --accent:#3b82f6;
  --input-bg:#eef3f9;
  --danger:#e0455a;
  --warn:#f0a02a;
}

* { box-sizing:border-box; }

body {
  margin:0;
  background:var(--bg);
  color:var(--text);
  font-family:"SF Mono","D2Coding",Consolas,monospace;
  padding:24px 16px 60px;
  min-height:100vh;
}

.wrap {
  max-width:560px;
  margin:0 auto;
}

h1 {
  font-size:15px;
  font-weight:600;
  color:var(--dim);
  margin:0 0 20px;
}

h1 span {
  color:var(--accent);
}

.panel {
  background:var(--panel);
  border:1px solid var(--line);
  border-radius:10px;
  padding:16px;
  margin-bottom:14px;
  box-shadow:0 1px 2px rgba(59,130,246,.06);
}

label {
  display:block;
  font-size:12px;
  color:var(--dim);
  margin-bottom:6px;
}

.row {
  display:flex;
  gap:8px;
  margin-bottom:10px;
  flex-wrap:wrap;
}

input[type="text"],
input[type="number"],
select {
  flex:1;
  min-width:0;
  background:var(--input-bg);
  border:1px solid var(--line);
  border-radius:6px;
  color:var(--text);
  padding:9px 10px;
  font-family:inherit;
  font-size:16px;
}

input:focus,
select:focus {
  outline:none;
  border-color:var(--accent);
}

button {
  background:var(--accent);
  color:#fff;
  border:none;
  border-radius:6px;
  padding:9px 14px;
  font-family:inherit;
  font-size:13px;
  font-weight:600;
  cursor:pointer;
  min-height:40px;
}

button:hover {
  filter:brightness(1.08);
}

button.ghost {
  background:transparent;
  color:var(--dim);
  border:1px solid var(--line);
  font-weight:500;
}

button.ghost:hover {
  color:var(--text);
  border-color:var(--accent);
}

button.danger {
  color:var(--danger);
}

button.small {
  padding:5px 9px;
  font-size:12px;
  min-height:32px;
}

.presets {
  display:flex;
  flex-wrap:wrap;
  gap:6px;
  margin-bottom:12px;
}

.preset {
  background:var(--panel);
  border:1px solid var(--line);
  color:var(--dim);
  padding:5px 10px;
  border-radius:999px;
  font-size:12px;
  font-weight:500;
  min-height:32px;
}

.preset.active {
  color:var(--accent);
  border-color:var(--accent);
}

.toolbar {
  display:flex;
  align-items:center;
  justify-content:space-between;
  margin-top:4px;
  flex-wrap:wrap;
  gap:8px;
}

.auto {
  display:flex;
  align-items:center;
  gap:6px;
  font-size:12px;
  color:var(--dim);
}

.auto input {
  accent-color:var(--accent);
}

.status {
  font-size:12px;
  color:var(--dim);
  margin:10px 0 4px;
  min-height:16px;
  white-space:pre-wrap;
  word-break:break-word;
}

.status.err {
  color:var(--danger);
}

.items {
  display:flex;
  flex-direction:column;
  gap:8px;
}

.item {
  display:flex;
  align-items:center;
  justify-content:space-between;
  background:var(--input-bg);
  border:1px solid var(--line);
  border-radius:8px;
  padding:10px 12px;
  gap:8px;
  flex-wrap:wrap;
}

.item .name {
  font-size:14px;
  flex:1;
  word-break:break-word;
  min-width:80px;
}

.item .count {
  font-size:14px;
  font-weight:700;
  color:var(--accent);
  min-width:28px;
  text-align:right;
}

.item .btns {
  display:flex;
  gap:4px;
  align-items:center;
}

.item .step {
  width:56px;
  text-align:center;
  padding:5px 4px;
  font-size:12px;
  min-width:0;
}

.empty {
  text-align:center;
  color:var(--dim);
  font-size:13px;
  padding:28px 0;
}

.addbar {
  display:flex;
  gap:6px;
}

.addbar input[type="text"] {
  flex:2;
}

.addbar input[type="number"] {
  flex:1;
  max-width:80px;
}

.footer-actions {
  display:flex;
  justify-content:flex-end;
  gap:8px;
  margin-top:4px;
  flex-wrap:wrap;
}

@media (max-width:380px) {
  body {
    padding:16px 12px 48px;
  }

  .row:not(.addbar) {
    flex-direction:column;
  }

  .row:not(.addbar) button {
    width:100%;
  }

  .footer-actions {
    flex-direction:column;
  }

  .footer-actions button {
    width:100%;
  }
}
</style>
</head>

<body>
<div class="wrap">

<h1>Stack Admin <span> · </span> aguking-stack</h1>

<div class="panel">

<label class="auto" style="margin-bottom:0;">
  <input type="checkbox" id="maintenanceToggle">
  Maintenance mode
</label>

<div class="status" id="maintenanceStatus">
  상태 확인 중...
</div>

</div>

<div class="panel">

<label for="ch">채널</label>

<div class="row">
  <input
    id="ch"
    type="text"
    value="${PRIMARY_CHANNEL}"
    placeholder="ex) 런던보안관"
  >

  <button id="loadBtn">불러오기</button>
</div>

<div class="presets" id="presets"></div>

<div class="toolbar">

<label class="auto">
  <input type="checkbox" id="autoRefresh">
  ${AUTO_REFRESH_INTERVAL_MS / 1000}초마다 자동 새로고침
</label>

</div>

</div>

<div class="status" id="status">
  불러오는 중...
</div>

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

<input
  id="newItemCustom"
  type="text"
  placeholder="입력"
  style="display:none;"
>

<input
  id="newAmount"
  type="number"
  value="1"
  step="any"
  min="0.01"
  inputmode="decimal"
>

<button class="ghost" id="subBtn">
  차감
</button>

<button id="addBtn">
  추가
</button>

</div>

<div class="footer-actions">

<button class="ghost danger" id="resetBtn">
  Channel Reset
</button>

<button class="ghost danger" id="resetHistoryBtn">
  History Reset
</button>

</div>

</div>

</div>

<script>
const API = window.location.origin + "/";

const PRESETS = [
  {
    label:"${PRIMARY_CHANNEL}",
    value:"${PRIMARY_CHANNEL}"
  }
];

const chInput = document.getElementById("ch");
const statusEl = document.getElementById("status");
const resultPanel = document.getElementById("resultPanel");
const itemsEl = document.getElementById("items");
const presetsEl = document.getElementById("presets");
const newItemSelect = document.getElementById("newItem");
const newItemCustom = document.getElementById("newItemCustom");
const maintenanceToggle = document.getElementById("maintenanceToggle");
const maintenanceStatusEl = document.getElementById("maintenanceStatus");

let timer = null;

${CLIENT_COMMON_JS}

function renderMaintenanceStatus(on) {
  maintenanceStatusEl.textContent =
    on
      ? "🔧 ON - 나이트봇 요청에는 점검 안내 문구만 응답합니다."
      : "정상 작동 중입니다.";
}

async function fetchAdmin(path, options) {
  const res = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    ...(options || {})
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      "HTTP " + res.status + (text ? ": " + text : "")
    );
  }

  return res;
}

async function loadMaintenanceStatus() {
  try {
    const res = await fetchAdmin(
      window.location.origin + "/admin/maintenance-status"
    );
    const data = await res.json();
    maintenanceToggle.checked = !!data.on;
    renderMaintenanceStatus(!!data.on);
  } catch (e) {
    maintenanceStatusEl.textContent =
      "점검 모드 상태 오류: " +
      (e && e.message ? e.message : "알 수 없는 오류");
  }
}

maintenanceToggle.addEventListener(
  "change",
  async e => {
    const on = e.target.checked;
    maintenanceStatusEl.textContent = "변경 중...";

    try {
      const res = await fetchAdmin(
        window.location.origin + "/admin/maintenance",
        {
          method:"POST",
          headers:{
            "content-type": "application/json"
          },
          body:JSON.stringify({ on })
        }
      );
      const data = await res.json();
      maintenanceToggle.checked = !!data.on;
      renderMaintenanceStatus(!!data.on);
    } catch (err) {
      maintenanceStatusEl.textContent =
        "변경 실패: " +
        (err && err.message ? err.message : "알 수 없는 오류");
      maintenanceToggle.checked = !on;
    }
  }
);

loadMaintenanceStatus();

PRESETS.forEach(p => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "preset";
  b.textContent = p.label;

  b.onclick = () => {
    chInput.value = p.value;
    highlightPreset(p.value);
    load();
  };

  presetsEl.appendChild(b);
});

function highlightPreset(value) {
  [...presetsEl.children].forEach((b, i) => {
    b.classList.toggle(
      "active",
      PRESETS[i].value === value
    );
  });
}

function parseStackText(text) {
  const t = text.trim();
  if (t === "🤖​ 현재 스택 없음.") {
    return [];
  }

  return t.split(",").map(chunk => {
    const c = chunk.trim();
    const m = c.match(/^(.*)\\s(-?\\d+(?:\\.\\d+)?)$/);

    if (!m) {
      return {
        name:c,
        rawName:c,
        count:""
      };
    }

    const displayName = m[1].trim();
    return {
      name:displayName,
      rawName:stripEmoji(displayName),
      count:m[2]
    };
  });
}

// 서버의 EMOJI_MAP을 그대로 내려받아 사용한다.
// (이전 버전은 "이모지+공백으로 시작하면 서버가 붙인 라벨"이라고 추측해서
//  잘라냈는데, EMOJI_MAP에 없는 항목을 이모지+공백으로 직접 추가하면
//  그 이모지까지 실제 항목 이름의 일부인데도 잘못 잘려나가는 버그가 있었다.
//  이제는 EMOJI_MAP과 정확히 일치할 때만 벗겨낸다.)
const EMOJI_MAP = ${JSON.stringify(EMOJI_MAP)};
const EMOJI_VALUES = new Set(Object.values(EMOJI_MAP));

function stripEmoji(name) {
  const m = name.match(/^(\\S+)\\s+(.*)$/u);
  if (!m) return name;

  const emoji = m[1];
  const rest = m[2];

  // "이모지처럼 생긴 문자로 시작하는가"가 아니라,
  // "이 이모지가 실제로 EMOJI_MAP에 등록된 값이고, 뗀 나머지가
  //  그 이모지에 대응하는 항목 이름과 정확히 일치하는가"를 확인한다.
  // → EMOJI_MAP에 없는 항목을 유저가 이모지+공백으로 직접 만든 경우
  //   (예: "🎉 파티")에는 절대 잘라내지 않는다.
  if (EMOJI_VALUES.has(emoji) && EMOJI_MAP[rest] === emoji) {
    return rest;
  }
  return name;
}

function looksLikeNameWithNumber(name) {
  return /(^|\\s)-?\\d+(?:\\.\\d+)?$/.test(name.trim());
}

async function callApi(ch, q) {
  const url = API + "?ch=" + encodeURIComponent(ch) + "&q=" + encodeURIComponent(q);
  const res = await fetchAdmin(url);
  return await res.text();
}

async function load() {
  const ch = chInput.value.trim();

  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }

  setStatus("불러오는 중...");

  try {
    const text = await callApi(ch, "");
    render(parseStackText(text));
    setStatus("정상적으로 불러왔습니다.");
  } catch (e) {
    setStatus(
      "불러오기 실패: " +
      (e && e.message ? e.message : "알 수 없는 오류"),
      true
    );
  }
}

function parseStrictPositiveNumber(raw) {
  const s = String(raw).trim();
  if (!/^\\d+(?:\\.\\d+)?$/.test(s)) return null;

  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;

  return n;
}

function render(items) {
  resultPanel.style.display = "block";
  itemsEl.replaceChildren();

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "🤖​ 현재 스택 없음.";
    itemsEl.appendChild(empty);
    return;
  }

  items.forEach(it => {
    const row = document.createElement("div");
    row.className = "item";

    const nameEl = document.createElement("span");
    nameEl.className = "name";
    nameEl.textContent = it.name;

    const countEl = document.createElement("span");
    countEl.className = "count";
    countEl.textContent = formatCount(it.count);

    const btns = document.createElement("span");
    btns.className = "btns";

    const stepInput = document.createElement("input");
    stepInput.type = "number";
    stepInput.className = "step";
    stepInput.value = "1";
    stepInput.step = "any";
    stepInput.min = "0.01";
    stepInput.inputMode = "decimal";

    const minusBtn = document.createElement("button");
    minusBtn.className = "ghost small";
    minusBtn.textContent = "차감";

    const plusBtn = document.createElement("button");
    plusBtn.className = "small";
    plusBtn.textContent = "추가";

    const delBtn = document.createElement("button");
    delBtn.className = "ghost danger small";
    delBtn.textContent = "삭제";

    btns.appendChild(stepInput);
    btns.appendChild(minusBtn);
    btns.appendChild(plusBtn);
    btns.appendChild(delBtn);

    row.appendChild(nameEl);
    row.appendChild(countEl);
    row.appendChild(btns);

    const getStep = () => parseStrictPositiveNumber(stepInput.value);

    plusBtn.onclick = () => {
      const n = getStep();
      if (n === null) {
        setStatus("수량은 0 보다 큰 숫자만 입력할 수 있습니다.", true);
        return;
      }
      if (looksLikeNameWithNumber(it.rawName)) {
        if (!confirm(
          "이 항목의 실제 이름이 \\"" + it.rawName + "\\" 입니다. " +
          "이름 끝에 숫자가 포함되어 있는데, 이 이름 그대로 계속 추가할까요?\\n" +
          "(잘못 생성된 항목이면 취소를 누르고 먼저 삭제 후 새로 추가하세요.)"
        )) {
          return;
        }
      }
      runCommand("추가 " + it.rawName + " " + n);
    };

    minusBtn.onclick = () => {
      const n = getStep();
      if (n === null) {
        setStatus("수량은 0 보다 큰 숫자만 입력할 수 있습니다.", true);
        return;
      }
      runCommand("차감 " + it.rawName + " " + n);
    };

    delBtn.onclick = () => {
      if (confirm(it.name + " 항목을 완전히 삭제할까요?")) {
        runCommand("삭제 " + it.rawName);
      }
    };

    itemsEl.appendChild(row);
  });
}

async function runCommand(q) {
  const ch = chInput.value.trim();

  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }

  setStatus("처리 중...");

  try {
    const result = await callApi(ch, q);
    await load();
    setStatus("처리 완료 : " + result);
  } catch (e) {
    setStatus(
      "처리 실패: " +
      (e && e.message ? e.message : "알 수 없는 오류"),
      true
    );
  }
}

document.getElementById("loadBtn").onclick = load;

document.getElementById("autoRefresh").onchange = e => {
  if (e.target.checked) {
    clearInterval(timer);
    timer = setInterval(load, ${AUTO_REFRESH_INTERVAL_MS});
  } else {
    clearInterval(timer);
    timer = null;
  }
};

newItemSelect.onchange = () => {
  const isCustom = newItemSelect.value === "__custom__";
  newItemCustom.style.display = isCustom ? "" : "none";
  if (isCustom) {
    newItemCustom.focus();
  }
};

newItemCustom.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    document.getElementById("addBtn").click();
  }
});

function validateNewItemName(name) {
  if (!name) {
    setStatus("항목 이름을 입력해주세요.", true);
    return false;
  }
  if (looksLikeNameWithNumber(name)) {
    setStatus(
      "항목 이름(\\"" + name + "\\") 끝에 숫자가 포함되어 있습니다. " +
      "이름과 수량은 반드시 분리된 칸에 각각 입력해주세요.",
      true
    );
    return false;
  }
  return true;
}

function getNewItemName() {
  const isCustom = newItemSelect.value === "__custom__";
  return isCustom ? newItemCustom.value.trim() : newItemSelect.value;
}

function getNewAmount() {
  const raw = document.getElementById("newAmount").value;
  const n = parseStrictPositiveNumber(raw);

  if (n === null) {
    setStatus(
      "수량은 0 보다 큰 숫자만 입력할 수 있습니다. (입력값: \\"" + raw + "\\")",
      true
    );
    return null;
  }
  return n;
}

document.getElementById("addBtn").onclick = () => {
  const name = getNewItemName();
  if (!validateNewItemName(name)) return;

  const amount = getNewAmount();
  if (amount === null) return;

  runCommand("추가 " + name + " " + amount);

  if (newItemSelect.value === "__custom__") {
    newItemCustom.value = "";
  }
};

document.getElementById("subBtn").onclick = () => {
  const name = getNewItemName();
  if (!validateNewItemName(name)) return;

  const amount = getNewAmount();
  if (amount === null) return;

  runCommand("차감 " + name + " " + amount);

  if (newItemSelect.value === "__custom__") {
    newItemCustom.value = "";
  }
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
  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }

  if (confirm(ch + " 채널의 기록 (History) 을 모두 삭제할까요? 되돌릴 수 없습니다.")) {
    runCommand("기록초기화");
  }
};

chInput.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    load();
  }
});

chInput.value = PRESETS[0].value;
highlightPreset(chInput.value);
load();
</script>

</body>
</html>`;

// ─────────────────────────────────────────────
// History HTML
// ─────────────────────────────────────────────

const HISTORY_HTML = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Stack History</title>

<style>
:root {
  --bg:#f5f8fc;
  --panel:#fff;
  --line:#dde6f0;
  --text:#1c2733;
  --dim:#7891a8;
  --accent:#3b82f6;
  --input-bg:#eef3f9;
  --warn:#f0a02a;
  --danger:#e0455a;
}

* { box-sizing:border-box; }

body {
  margin:0;
  background:var(--bg);
  color:var(--text);
  font-family:"SF Mono","D2Coding",Consolas,monospace;
  padding:24px 16px 60px;
  min-height:100vh;
}

.wrap {
  max-width:640px;
  margin:0 auto;
}

.header {
  display:flex;
  align-items:center;
  justify-content:space-between;
  margin-bottom:20px;
  flex-wrap:wrap;
  gap:8px;
}

h1 {
  font-size:15px;
  font-weight:600;
  letter-spacing:.02em;
  color:var(--dim);
  margin:0;
}

h1 span {
  color:var(--accent);
}

.admin-link {
  font-size:12px;
  color:var(--dim);
  text-decoration:none;
  border:1px solid var(--line);
  border-radius:999px;
  padding:5px 12px;
  display:inline-flex;
  align-items:center;
  gap:4px;
  background:var(--panel);
}

.admin-link:hover {
  color:var(--text);
  border-color:var(--accent);
}

.panel {
  background:var(--panel);
  border:1px solid var(--line);
  border-radius:10px;
  padding:16px;
  margin-bottom:14px;
  box-shadow:0 1px 2px rgba(59,130,246,.06);
}

label {
  display:block;
  font-size:12px;
  color:var(--dim);
  margin-bottom:6px;
}

.row {
  display:flex;
  gap:8px;
  margin-bottom:10px;
  flex-wrap:wrap;
}

input[type="text"] {
  flex:1;
  min-width:0;
  background:var(--input-bg);
  border:1px solid var(--line);
  border-radius:6px;
  color:var(--text);
  padding:9px 10px;
  font-family:inherit;
  font-size:16px;
}

input[type="text"]:focus {
  outline:none;
  border-color:var(--accent);
}

button {
  background:var(--accent);
  color:#fff;
  border:none;
  border-radius:6px;
  padding:9px 14px;
  font-family:inherit;
  font-size:13px;
  font-weight:600;
  cursor:pointer;
  min-height:40px;
}

button:hover {
  filter:brightness(1.08);
}

button.ghost {
  background:transparent;
  color:var(--dim);
  border:1px solid var(--line);
  font-weight:500;
}

.presets {
  display:flex;
  flex-wrap:wrap;
  gap:6px;
  margin-bottom:12px;
}

.preset {
  background:var(--panel);
  border:1px solid var(--line);
  color:var(--dim);
  padding:5px 10px;
  border-radius:999px;
  font-size:12px;
  font-weight:500;
  min-height:32px;
}

.toolbar {
  display:flex;
  align-items:center;
  justify-content:space-between;
  margin-top:4px;
  flex-wrap:wrap;
  gap:8px;
}

.auto {
  display:flex;
  align-items:center;
  gap:6px;
  font-size:12px;
  color:var(--dim);
}

.auto input {
  accent-color:var(--accent);
}

.status {
  font-size:12px;
  color:var(--dim);
  margin:10px 0 4px;
  min-height:16px;
  white-space:pre-wrap;
  word-break:break-word;
}

.status.err {
  color:var(--danger);
}

.log {
  display:flex;
  flex-direction:column;
  gap:6px;
}

.entry {
  display:flex;
  align-items:baseline;
  justify-content:space-between;
  background:var(--input-bg);
  border:1px solid var(--line);
  border-radius:8px;
  padding:10px 12px;
  gap:10px;
  flex-wrap:wrap;
}

.entry .when {
  font-size:11px;
  color:var(--dim);
  white-space:nowrap;
}

.entry .what {
  font-size:13px;
  flex:1;
  min-width:140px;
}

.entry .action {
  font-weight:700;
}

.entry .source {
  font-size:11px;
  color:var(--dim);
}

.entry .action.add {
  color:var(--accent);
}

.entry .action.sub {
  color:var(--warn);
}

.entry .action.del,
.entry .action.reset {
  color:var(--danger);
}

.entry .count {
  font-size:12px;
  color:var(--dim);
  white-space:nowrap;
}

.empty {
  text-align:center;
  color:var(--dim);
  font-size:13px;
  padding:28px 0;
}

@media (max-width:380px) {
  body {
    padding:16px 12px 48px;
  }

  .row {
    flex-direction:column;
  }

  .row button {
    width:100%;
  }

  .entry {
    flex-direction:column;
    align-items:flex-start;
  }
}
</style>
</head>

<body>
<div class="wrap">

<div class="header">

<h1>
Stack History
<span> · </span>
aguking-stack
</h1>

<a class="admin-link" href="/monitor">
📊 Monitor
</a>

</div>

<div class="panel">

<label for="ch">채널</label>

<div class="row">

<input
  id="ch"
  type="text"
  value="${PRIMARY_CHANNEL}"
  placeholder="ex) 런던보안관"
>

<button id="loadBtn">
확인
</button>

</div>

<div class="presets" id="presets"></div>

<div class="toolbar">

<label class="auto">
<input
  type="checkbox"
  id="autoRefresh"
>
${AUTO_REFRESH_INTERVAL_MS / 1000}초마다 자동 새로고침
</label>

</div>

</div>

<div class="status" id="status">
기록을 불러오는 중...
</div>

<div
  class="panel"
  id="resultPanel"
  style="display:none;"
>

<div class="log" id="log"></div>

</div>

</div>

<script>
const API = window.location.origin + "/";

const PRESETS = [
  {
    label:"${PRIMARY_CHANNEL}",
    value:"${PRIMARY_CHANNEL}"
  }
];

const ACTION_LABEL = {
  "추가":{ text:"추가", cls:"add" },
  "차감":{ text:"차감", cls:"sub" },
  "삭제":{ text:"삭제", cls:"del" },
  "초기화":{ text:"초기화", cls:"reset" }
};

function historySourceLabel(e) {
  if (e.source === "youtube-auto") return "자동초기화";
  if (e.source === "admin") return "admin";
  if (e.source === "api") return "API";
  if (e.source === "nightbot") return "nightbot";
  return "기존 기록";
}

const chInput = document.getElementById("ch");
const statusEl = document.getElementById("status");
const resultPanel = document.getElementById("resultPanel");
const logEl = document.getElementById("log");
const presetsEl = document.getElementById("presets");

let timer = null;

${CLIENT_COMMON_JS}

PRESETS.forEach(p => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "preset";
  b.textContent = p.label;

  b.onclick = () => {
    chInput.value = p.value;
    load();
  };

  presetsEl.appendChild(b);
});

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleString("ko-KR", { timeZone:"Asia/Seoul", hour12:false }) + " (KST)";
  } catch {
    return iso;
  }
}

async function load() {
  const ch = chInput.value.trim();

  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }

  setStatus("불러오는 중...");

  try {
    const url = API + "api/history?ch=" + encodeURIComponent(ch);
    const res = await fetch(url, { cache:"no-store" });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error("HTTP " + res.status + ": " + (errorText || "요청 실패"));
    }

    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.error || "요청 실패");
    }
    const entries = data.history || [];
    resultPanel.style.display = "block";
    logEl.replaceChildren();

    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "기록이 없습니다.";
      logEl.appendChild(empty);

    } else {
      entries.slice().reverse().forEach(e => {
        const meta = ACTION_LABEL[e.action] || { text:String(e.action || ""), cls:"" };

        const row = document.createElement("div");
        row.className = "entry";

        const when = document.createElement("span");
        when.className = "when";
        when.textContent = formatTime(e.time);

        const what = document.createElement("span");
        what.className = "what";

        const action = document.createElement("span");
        action.className = "action " + meta.cls;
        action.textContent = meta.text;
        what.appendChild(action);

        const source = document.createElement("span");
        source.className = "source";
        // 실제 로그인 아이디(e.actor) 원문은 표시하지 않는다 — 오탈자가 섞인
        // 값("Adm1n" 등)이 그대로 노출되는 걸 막기 위해 고정 라벨만 사용.
        source.textContent = " · " + historySourceLabel(e);
        what.appendChild(source);

        if (e.item) {
          what.appendChild(document.createTextNode(" · " + String(e.item)));
          if (typeof e.amount === "number") {
            const sign = meta.cls === "sub" ? "-" : "+";
            what.appendChild(document.createTextNode(" " + sign + formatCount(e.amount)));
          }
        }

        const count = document.createElement("span");
        count.className = "count";
        if (typeof e.count === "number") {
          count.textContent = "현재: " + formatCount(e.count);
        } else {
          count.textContent = "";
        }

        row.appendChild(when);
        row.appendChild(what);
        row.appendChild(count);
        logEl.appendChild(row);
      });
    }

    setStatus("정상적으로 불러왔습니다.");

  } catch (e) {
    setStatus(
      "History 불러오기 실패: " +
      (e && e.message ? e.message : "알 수 없는 오류"),
      true
    );
  }
}

document.getElementById("loadBtn").onclick = load;

document.getElementById("autoRefresh").onchange = e => {
  if (e.target.checked) {
    clearInterval(timer);
    timer = setInterval(load, ${AUTO_REFRESH_INTERVAL_MS});
  } else {
    clearInterval(timer);
    timer = null;
  }
};

chInput.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    load();
  }
});

chInput.value = PRESETS[0].value;
load();
</script>

</body>
</html>`;

// ─────────────────────────────────────────────
// ─────────────────────────────────────────────
// ver. 3 core: security + concurrency + JSON API + dedupe
// ─────────────────────────────────────────────

type AdminAccount = {
  username: string;
  password: string;
};

function getAdminAccounts(): Map<string, string> {
  const rawAccounts = Deno.env.get("ADMIN_ACCOUNTS") || "";
  const accounts = new Map<string, string>();

  for (const entry of rawAccounts.split(",")) {
    const separatorIndex = entry.indexOf(":");
    if (separatorIndex <= 0) continue;

    const username = toNfc(entry.slice(0, separatorIndex).trim());
    const password = entry.slice(separatorIndex + 1).trim();
    if (username && password) accounts.set(username, password);
  }

  return accounts;
}

function timingSafeEqualText(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);

  for (let i = 0; i < length; i++) {
    diff |= (left[i] || 0) ^ (right[i] || 0);
  }

  return diff === 0;
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function getAuthenticatedAdminUser(req: Request): Promise<string | null> {
  const accounts = getAdminAccounts();
  if (!accounts.size) return null;

  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Basic ")) return null;

  try {
    const decoded = atob(authHeader.slice("Basic ".length));
    const separatorIndex = decoded.indexOf(":");
    if (separatorIndex < 0) return null;

    const inputUser = toNfc(decoded.slice(0, separatorIndex).trim());
    const inputPassword = decoded.slice(separatorIndex + 1);
    const stored = accounts.get(inputUser);
    if (!stored) return null;

    const valid = stored.startsWith("sha256$")
      ? timingSafeEqualText(
        await sha256Hex(inputPassword),
        stored.slice("sha256$".length),
      )
      : timingSafeEqualText(inputPassword, stored);

    return valid ? inputUser : null;
  } catch {
    return null;
  }
}

async function checkAuth(req: Request): Promise<boolean> {
  return (await getAuthenticatedAdminUser(req)) !== null;
}

const STACK_API_SECRET = Deno.env.get("STACK_API_SECRET") || "";

function checkStackApiKey(req: Request): boolean {
  if (!STACK_API_SECRET) return false;

  const headerKey = req.headers.get("x-stack-key") || "";
  if (headerKey && timingSafeEqualText(headerKey, STACK_API_SECRET)) {
    return true;
  }

  // Nightbot의 $(urlfetch ...) 커스텀 명령은 커스텀 헤더를 붙일 수 없어
  // URL 쿼리 파라미터로만 인증할 수 있다. 로그/리퍼러 노출 위험은 있지만
  // Nightbot 연동을 위해 계속 지원한다. 가능하면 헤더 방식(x-stack-key)을
  // 우선 사용하고, 이 경로는 Nightbot 전용으로만 쓰는 걸 권장.
  const url = new URL(req.url);
  const queryKey = url.searchParams.get("key") || "";
  return !!queryKey && timingSafeEqualText(queryKey, STACK_API_SECRET);
}

async function checkStackCommandAuth(req: Request): Promise<boolean> {
  if (await checkAuth(req)) return true;
  return checkStackApiKey(req);
}

function unauthorizedResponse(): Response {
  return jsonResponse({ ok: false, error: "인증이 필요합니다." }, 401, {
    "WWW-Authenticate": 'Basic realm="Admin Area", charset="UTF-8"',
  });
}

function forbiddenResponse(): Response {
  return jsonResponse({ ok: false, error: "권한이 없습니다." }, 403);
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });
}

function textResponse(
  body: string,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });
}

function htmlResponse(html: string): Response {
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

// ─────────────────────────────────────────────
// Maintenance
// ─────────────────────────────────────────────

const MAINTENANCE_KEY = "system_maintenance";
const MAINTENANCE_MESSAGE = "🚧 스택봇 점검중입니다.";

// blob.getJSON을 감싸는 공통 헬퍼. 파싱/네트워크 오류 시 fallback을 반환한다.
// (같은 try/catch 패턴이 여러 함수에 중복되어 있던 것을 하나로 통합.)
async function safeGetJSON<T>(
  blobStore: { getJSON: (k: string) => Promise<unknown> },
  key: string,
  fallback: T,
): Promise<T> {
  try {
    return ((await blobStore.getJSON(key)) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

async function getMaintenanceMode(
  blob: { getJSON: (k: string) => Promise<unknown> },
): Promise<boolean> {
  const value = await safeGetJSON<{ on?: boolean } | null>(
    blob,
    MAINTENANCE_KEY,
    null,
  );
  return value?.on === true;
}

async function setMaintenanceMode(
  blob: { setJSON: (k: string, v: unknown) => Promise<void> },
  on: boolean,
): Promise<void> {
  await blob.setJSON(MAINTENANCE_KEY, { on: !!on });
}

// ─────────────────────────────────────────────
// Validation / parsing
// ─────────────────────────────────────────────

function roundAmount(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function parsePositiveAmount(value: unknown): number | null {
  const s = String(value ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;

  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000_000) return null;
  return roundAmount(n);
}

type ParsedCommandAmount = {
  item: string;
  amount: number;
  valid: boolean;
  debug: {
    tokens: string[];
    lastToken: string | null;
    treatedLastAsAmount: boolean;
  };
};

function endsWithBareNumber(item: string): boolean {
  return /(^|\s)-?\d+(?:\.\d+)?$/.test(item.trim());
}

function splitItemAndAmount(rest: string[]): ParsedCommandAmount {
  const tokens = rest.map((token) => toNfc(token.trim())).filter(Boolean);
  if (!tokens.length) {
    return {
      item: "",
      amount: 1,
      valid: true,
      debug: { tokens, lastToken: null, treatedLastAsAmount: false },
    };
  }
  if (tokens.length === 1) {
    return {
      item: tokens[0],
      amount: 1,
      valid: true,
      debug: { tokens, lastToken: tokens[0], treatedLastAsAmount: false },
    };
  }

  const last = tokens[tokens.length - 1];
  if (!/^-?(?:\d+(?:\.\d+)?)$/.test(last)) {
    return {
      item: tokens.join(" "),
      amount: 1,
      valid: true,
      debug: { tokens, lastToken: last, treatedLastAsAmount: false },
    };
  }

  const amount = parsePositiveAmount(last);
  if (amount === null) {
    return {
      item: tokens.slice(0, -1).join(" "),
      amount: 0,
      valid: false,
      debug: { tokens, lastToken: last, treatedLastAsAmount: true },
    };
  }
  return {
    item: tokens.slice(0, -1).join(" "),
    amount,
    valid: true,
    debug: { tokens, lastToken: last, treatedLastAsAmount: true },
  };
}

function validateChannel(raw: unknown): string | null {
  const value = normalizeChannel(String(raw ?? ""));
  return isSafeChannelName(value) ? value : null;
}

function normalizeItem(raw: unknown): string {
  return toNfc(String(raw ?? "").trim());
}

function sanitizeStack(input: unknown): Record<string, number> {
  const out: Record<string, number> = Object.create(null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;

  for (
    const [rawItem, rawValue] of Object.entries(
      input as Record<string, unknown>,
    )
  ) {
    const item = normalizeItem(rawItem);
    const value = Number(rawValue);
    if (!isSafeItemName(item) || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    out[item] = roundAmount((out[item] || 0) + value);
  }
  return out;
}

// ─────────────────────────────────────────────
// History: bounded + normalized + exact-duplicate removal
// ─────────────────────────────────────────────

const MAX_HISTORY_ENTRIES = 200;
const MIGRATION_DONE_KEY = "migration_v3_done";

interface HistoryEntry {
  id?: string;
  time: string;
  action: "추가" | "차감" | "삭제" | "초기화";
  item?: string;
  source?: "nightbot" | "admin" | "api" | "youtube-auto";
  actor?: string;
  amount?: number;
  count?: number;
}

function historyFingerprint(entry: HistoryEntry): string {
  return JSON.stringify([
    entry.time,
    entry.action,
    entry.source || "",
    entry.actor || "",
    entry.item || "",
    entry.amount ?? null,
    entry.count ?? null,
  ]);
}

function sanitizeHistory(input: unknown): HistoryEntry[] {
  if (!Array.isArray(input)) return [];

  const seen = new Set<string>();
  const out: HistoryEntry[] = [];

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Partial<HistoryEntry>;
    if (typeof e.time !== "string") continue;
    if (!["추가", "차감", "삭제", "초기화"].includes(e.action || "")) continue;

    const item = e.item === undefined ? undefined : normalizeItem(e.item);
    if (item !== undefined && !isSafeItemName(item)) continue;

    const amount = e.amount === undefined ? undefined : Number(e.amount);
    const count = e.count === undefined ? undefined : Number(e.count);
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) {
      continue;
    }
    if (count !== undefined && (!Number.isFinite(count) || count < 0)) continue;

    const clean: HistoryEntry = {
      id: typeof e.id === "string" ? e.id : undefined,
      time: e.time,
      action: e.action as HistoryEntry["action"],
      ...(typeof e.source === "string"
        ? { source: e.source as HistoryEntry["source"] }
        : {}),
      ...(typeof e.actor === "string" ? { actor: e.actor.slice(0, 100) } : {}),
      ...(item === undefined ? {} : { item }),
      ...(amount === undefined ? {} : { amount: roundAmount(amount) }),
      ...(count === undefined ? {} : { count: roundAmount(count) }),
    };

    const fp = historyFingerprint(clean);
    if (seen.has(fp)) continue;
    seen.add(fp);
    out.push(clean);
  }

  return out
    .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime())
    .slice(-MAX_HISTORY_ENTRIES);
}

async function readHistory(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel: string,
): Promise<HistoryEntry[]> {
  return sanitizeHistory(await safeGetJSON(blob, `history_${channel}`, null));
}

// UTC ISO 문자열을 "YYYY-MM-DD HH:mm:ss" 형태의 KST(한국시간) 문자열로 변환.
const KST_TIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function toKstString(iso: string): string {
  try {
    const parts = Object.fromEntries(
      KST_TIME_FORMATTER.formatToParts(new Date(iso)).map((
        p,
      ) => [p.type, p.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} (KST)`;
  } catch {
    return iso;
  }
}

// 사람이 읽기 좋은 "누가 초기화했는지" 라벨.
// History에 실제로 기록된 source를 그대로 재사용하므로,
// nightbot/admin/자동초기화(YouTube) 어떤 경로로 초기화되었든 정확하게 반영된다.
// 실제 로그인 아이디(예: 오탈자가 섞인 "Adm1n" 같은 값)는 절대 노출하지 않고,
// 항상 고정된 표기(admin / nightbot)만 보여준다.
function historyActorLabel(entry: HistoryEntry): string {
  if (entry.source === "youtube-auto") return "자동초기화 (YouTube)";
  if (entry.source === "admin") return "admin";
  if (entry.source === "nightbot") return "nightbot";
  if (entry.source === "api") {
    return entry.actor ? `API (${entry.actor})` : "API";
  }
  return "알 수 없음";
}

// 채널의 History에서 가장 최근 "초기화" 기록을 찾아 시각/주체를 반환한다.
async function getLastResetInfo(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel: string,
): Promise<{ time: string; by: string } | null> {
  const history = await readHistory(blob, channel);
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].action === "초기화") {
      return { time: history[i].time, by: historyActorLabel(history[i]) };
    }
  }
  return null;
}

async function appendHistory(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
    setJSON: (k: string, v: unknown) => Promise<void>;
  },
  channel: string,
  entry: HistoryEntry,
): Promise<void> {
  const history = await readHistory(blob, channel);
  const clean: HistoryEntry = {
    ...entry,
    source: entry.source,
    actor: entry.actor,
    item: entry.item === undefined ? undefined : normalizeItem(entry.item),
    amount: entry.amount === undefined ? undefined : roundAmount(entry.amount),
    count: entry.count === undefined ? undefined : roundAmount(entry.count),
  };

  const fp = historyFingerprint(clean);
  if (!history.some((e) => historyFingerprint(e) === fp)) {
    history.push(clean);
  }

  await blob.setJSON(`history_${channel}`, sanitizeHistory(history));
}

function formatStack(stack: Record<string, number>): string {
  const keys = Object.keys(stack);
  if (!keys.length) return "🤖​ 현재 스택 없음.";
  return keys.map((k) => `${label(k)} ${roundAmount(stack[k])}`).join(", ");
}

// ─────────────────────────────────────────────
// Legacy data migration / dedupe
// ─────────────────────────────────────────────

async function migrateLegacyChannelData(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
    setJSON: (k: string, v: unknown) => Promise<void>;
    delete: (k: string) => Promise<void>;
  },
): Promise<void> {
  const newStackKey = `stack_${PRIMARY_CHANNEL}`;
  const newHistoryKey = `history_${PRIMARY_CHANNEL}`;
  let newStack = sanitizeStack(
    await blob.getJSON(newStackKey).catch(() => null),
  );
  let newHistory = sanitizeHistory(
    await blob.getJSON(newHistoryKey).catch(() => null),
  );

  for (const legacyChannel of LEGACY_CHANNELS) {
    const legacyStackKey = `stack_${legacyChannel}`;
    const legacyHistoryKey = `history_${legacyChannel}`;
    const legacyStack = sanitizeStack(
      await blob.getJSON(legacyStackKey).catch(() => null),
    );
    const legacyHistory = sanitizeHistory(
      await blob.getJSON(legacyHistoryKey).catch(() => null),
    );

    for (const [item, value] of Object.entries(legacyStack)) {
      newStack[item] = roundAmount((newStack[item] || 0) + value);
    }
    newHistory = sanitizeHistory(newHistory.concat(legacyHistory));

    await blob.delete(legacyStackKey).catch(() => {});
    await blob.delete(legacyHistoryKey).catch(() => {});
  }

  await blob.setJSON(newStackKey, sanitizeStack(newStack));
  await blob.setJSON(newHistoryKey, sanitizeHistory(newHistory));
}

// ─────────────────────────────────────────────
// Unified stack action engine (single source of truth)
// ─────────────────────────────────────────────

type StackAction = "추가" | "차감" | "삭제" | "초기화";

type ActionResult = {
  ok: boolean;
  action?: StackAction;
  channel: string;
  item?: string;
  amount?: number;
  count?: number;
  stack: Record<string, number>;
  message: string;
  error?: string;
};

async function readStack(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel: string,
): Promise<Record<string, number>> {
  return sanitizeStack(await safeGetJSON(blob, `stack_${channel}`, null));
}

async function writeStack(
  blob: { setJSON: (k: string, v: unknown) => Promise<void> },
  channel: string,
  stack: Record<string, number>,
): Promise<void> {
  await blob.setJSON(`stack_${channel}`, sanitizeStack(stack));
}

async function applyStackAction(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
    setJSON: (k: string, v: unknown) => Promise<void>;
    delete: (k: string) => Promise<void>;
  },
  channel: string,
  action: StackAction,
  rawItem?: unknown,
  rawAmount?: unknown,
  historyMeta: Pick<HistoryEntry, "source" | "actor"> = {},
): Promise<ActionResult> {
  const item = normalizeItem(rawItem);
  const amount = rawAmount === undefined ? 1 : parsePositiveAmount(rawAmount);
  const stack = await readStack(blob, channel);

  if (action === "초기화") {
    await blob.delete(`stack_${channel}`);
    await appendHistory(blob, channel, {
      time: new Date().toISOString(),
      action: "초기화",
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      stack: Object.create(null),
      message: "스택을 초기화했습니다.",
    };
  }

  if (!item) {
    return {
      ok: false,
      channel,
      stack,
      message: "항목을 입력해주세요.",
      error: "INVALID_ITEM",
    };
  }
  if (!isSafeItemName(item)) {
    return {
      ok: false,
      channel,
      stack,
      message: "항목 이름은 1~100 자로 입력해주세요.",
      error: "INVALID_ITEM",
    };
  }
  if (amount === null) {
    return {
      ok: false,
      channel,
      item,
      stack,
      message: "수량은 0 보다 큰 숫자만 입력할 수 있습니다.",
      error: "INVALID_AMOUNT",
    };
  }

  if (action === "추가") {
    const next = roundAmount((stack[item] || 0) + amount);
    stack[item] = next;
    await writeStack(blob, channel, stack);
    await appendHistory(blob, channel, {
      time: new Date().toISOString(),
      action,
      item,
      amount,
      count: next,
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      item,
      amount,
      count: next,
      stack,
      message: `${label(item)} ${next}`,
    };
  }

  if (action === "차감") {
    if (!(item in stack)) {
      return {
        ok: false,
        action,
        channel,
        item,
        amount,
        stack,
        message: `${label(item)} 항목이 없습니다.`,
        error: "NOT_FOUND",
      };
    }
    const next = roundAmount(stack[item] - amount);
    if (next <= 0) {
      delete stack[item];
      await writeStack(blob, channel, stack);
      await appendHistory(blob, channel, {
        time: new Date().toISOString(),
        action,
        item,
        amount,
        count: 0,
        ...historyMeta,
      });
      return {
        ok: true,
        action,
        channel,
        item,
        amount,
        count: 0,
        stack,
        message: `${label(item)} 0 이하가 되어 삭제했습니다.`,
      };
    }
    stack[item] = next;
    await writeStack(blob, channel, stack);
    await appendHistory(blob, channel, {
      time: new Date().toISOString(),
      action,
      item,
      amount,
      count: next,
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      item,
      amount,
      count: next,
      stack,
      message: `${label(item)} ${next}`,
    };
  }

  if (!(item in stack)) {
    return {
      ok: false,
      action,
      channel,
      item,
      stack,
      message: `${label(item)} 항목이 없습니다.`,
      error: "NOT_FOUND",
    };
  }
  delete stack[item];
  await writeStack(blob, channel, stack);
  await appendHistory(blob, channel, {
    time: new Date().toISOString(),
    action,
    item,
    ...historyMeta,
  });
  return {
    ok: true,
    action,
    channel,
    item,
    stack,
    message: `${label(item)} 삭제했습니다.`,
  };
}

// ─────────────────────────────────────────────
// Concurrency: serialize every mutation by normalized channel.
// NOTE: this protects concurrent requests handled by the same runtime.
// A distributed blob backend would need native CAS/transaction support for
// cross-instance atomicity; this version never pretends the in-memory lock is distributed.
// ─────────────────────────────────────────────

const channelLocks = new Map<string, Promise<void>>();

async function withChannelLock<T>(
  channel: string,
  task: () => Promise<T>,
): Promise<T> {
  const previous = channelLocks.get(channel) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  channelLocks.set(channel, current);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (channelLocks.get(channel) === current) channelLocks.delete(channel);
  }
}

// ─────────────────────────────────────────────
// JSON API helpers
// ─────────────────────────────────────────────

const MAX_JSON_BODY_BYTES = 16 * 1024;

async function readJsonBody(
  req: Request,
): Promise<Record<string, unknown> | null> {
  const contentLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    return null;
  }
  try {
    const text = await req.text();
    if (new TextEncoder().encode(text).byteLength > MAX_JSON_BODY_BYTES) {
      return null;
    }
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function sameOrigin(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const valid = (value: string | null) => {
    if (!value) return false;
    try {
      return new URL(value).origin === url.origin;
    } catch {
      return false;
    }
  };
  return valid(origin) || valid(referer);
}

function getValidatedChannel(raw: unknown): string | null {
  const value = toNfc(String(raw ?? "").trim());
  // normalizeChannel() intentionally falls back to PRIMARY_CHANNEL for UI defaults,
  // but an API request must explicitly provide a channel.
  if (!value || !isSafeChannelName(value)) return null;
  return normalizeChannel(value);
}

async function handleStackJsonApi(req: Request, url: URL, blob: {
  getJSON: (k: string) => Promise<unknown>;
  setJSON: (k: string, v: unknown) => Promise<void>;
  delete: (k: string) => Promise<void>;
}): Promise<Response> {
  if (req.method === "GET") {
    const channel = getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return jsonResponse(
        { ok: false, error: "유효하지 않은 채널명입니다." },
        400,
      );
    }
    return await withChannelLock(channel, async () => {
      const stack = await readStack(blob, channel);
      return jsonResponse({
        ok: true,
        channel,
        stack,
        items: Object.entries(stack).map(([item, count]) => ({ item, count })),
      });
    });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "GET, POST",
    });
  }

  if (!(await checkStackCommandAuth(req))) return forbiddenResponse();
  if (!sameOrigin(req, url) && !checkStackApiKey(req)) {
    return forbiddenResponse();
  }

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

  const action = toNfc(String(body.action ?? "")) as StackAction;
  if (!["추가", "차감", "삭제", "초기화"].includes(action)) {
    return jsonResponse(
      { ok: false, error: "지원하지 않는 action입니다." },
      400,
    );
  }

  const adminUser = await getAuthenticatedAdminUser(req);
  const historyMeta: Pick<HistoryEntry, "source" | "actor"> = adminUser
    ? { source: "admin", actor: adminUser }
    : { source: "api", actor: "API Key" };

  return await withChannelLock(channel, async () => {
    const result = await applyStackAction(
      blob,
      channel,
      action,
      body.item,
      body.amount,
      historyMeta,
    );
    return jsonResponse(result, result.ok ? 200 : 400);
  });
}

async function handleHistoryJsonApi(
  req: Request,
  url: URL,
  blob: { getJSON: (k: string) => Promise<unknown> },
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
  const history = await readHistory(blob, channel);
  return jsonResponse({ ok: true, channel, history });
}

// ─────────────────────────────────────────────
// YouTube Live 자동 초기화 (매일 06:00 KST 기준)
// ─────────────────────────────────────────────

const YOUTUBE_CHANNEL_ID = "UC1LiqB9tfyRge5fZ2-7BTVQ";
const YOUTUBE_STACK_CHANNEL = PRIMARY_CHANNEL;
const YOUTUBE_API_KEY = Deno.env.get("YOUTUBE_API_KEY") || "";
const YOUTUBE_AUTO_RESET_KEY = "youtube_live_auto_reset";

type YouTubeLiveState = {
  videoId?: string;
  wasLive?: boolean;
  lastResetDate?: string;
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const YOUTUBE_RESET_HOUR_KST = 6;
const YOUTUBE_RESET_MINUTE_KST = 0;

function isYouTubeResetTimeReachedKst(nowMs = Date.now()): boolean {
  const kst = new Date(nowMs + KST_OFFSET_MS);
  const hour = kst.getUTCHours();
  const minute = kst.getUTCMinutes();

  return (
    hour > YOUTUBE_RESET_HOUR_KST ||
    (hour === YOUTUBE_RESET_HOUR_KST &&
      minute >= YOUTUBE_RESET_MINUTE_KST)
  );
}

function getYouTubeResetDateKey(nowMs = Date.now()): string {
  const kst = new Date(nowMs + KST_OFFSET_MS);

  if (!isYouTubeResetTimeReachedKst(nowMs)) {
    kst.setUTCDate(kst.getUTCDate() - 1);
  }

  return kst.toISOString().slice(0, 10);
}

async function getYouTubeLiveStatus(): Promise<
  { videoId: string | null; apiError: boolean }
> {
  if (!YOUTUBE_API_KEY) return { videoId: null, apiError: true };

  const youtubeUrl = new URL(
    "https://www.googleapis.com/youtube/v3/search",
  );

  youtubeUrl.searchParams.set("part", "id");
  youtubeUrl.searchParams.set("channelId", YOUTUBE_CHANNEL_ID);
  youtubeUrl.searchParams.set("eventType", "live");
  youtubeUrl.searchParams.set("type", "video");
  youtubeUrl.searchParams.set("maxResults", "1");
  youtubeUrl.searchParams.set("key", YOUTUBE_API_KEY);

  try {
    const response = await fetch(youtubeUrl);

    if (!response.ok) {
      // 쿼터 초과/5xx 등 API 오류 — "방송 종료"로 오판하지 않도록 구분해서 알린다.
      return { videoId: null, apiError: true };
    }

    const data = await response.json() as {
      items?: Array<{ id?: { videoId?: string } }>;
    };

    return { videoId: data.items?.[0]?.id?.videoId || null, apiError: false };
  } catch {
    // 네트워크 오류 등 — 위와 동일하게 "일시 오류"로 취급한다.
    return { videoId: null, apiError: true };
  }
}

async function getYouTubeLiveState(
  blobStore: { getJSON: (key: string) => Promise<unknown> },
): Promise<YouTubeLiveState> {
  return (await safeGetJSON<YouTubeLiveState | null>(
    blobStore,
    YOUTUBE_AUTO_RESET_KEY,
    null,
  )) || {};
}

async function setYouTubeLiveState(
  blobStore: {
    setJSON: (key: string, value: unknown) => Promise<void>;
  },
  state: YouTubeLiveState,
): Promise<void> {
  await blobStore.setJSON(YOUTUBE_AUTO_RESET_KEY, state);
}

/**
 * YouTube 자동 초기화의 단일 실행 엔진.
 *
 * Cron으로 실행할 때도, /youtube-check를 수동 호출할 때도
 * 반드시 이 함수 하나만 사용한다 (로직 완전 동일).
 *
 * 규칙:
 *  - 06:00 KST를 "하루"의 기준으로 사용한다 (getYouTubeResetDateKey).
 *  - 06:00에 도달했다는 사실만으로는 절대 초기화하지 않는다.
 *    예) 05:00에 시작한 방송이 06:00을 통과해도 초기화 ❌
 *        같은 방송이 계속 유지돼도 초기화 ❌
 *        같은 방송 ID로 재연결(끊김→재접속)돼도 초기화 ❌
 *  - "방송 ID가 이전과 다른 새 방송"이 06:00 이후 시작된 경우에만,
 *    해당 업무 날짜에 최초 1회 초기화한다.
 *  - 같은 날짜에 새 방송이 여러 번 시작돼도 그날 이미 초기화했다면
 *    추가로 초기화하지 않는다.
 *  - YouTube API 호출이 일시적으로 실패한 경우, 방송이 실제로
 *    끝난 것인지 알 수 없으므로 저장된 상태(wasLive/videoId 등)를
 *    건드리지 않고 그대로 둔다.
 *  - /history에는 실행자/출처(source: "youtube-auto")를 명시한다.
 */
async function runYouTubeAutoReset(
  blobStore: {
    getJSON: (key: string) => Promise<unknown>;
    setJSON: (key: string, value: unknown) => Promise<void>;
    delete: (key: string) => Promise<void>;
  },
): Promise<{
  ok: boolean;
  live: boolean;
  reset: boolean;
  resetTimeReached: boolean;
  videoId: string | null;
  resetDate: string | null;
  channel: string;
  reason?: string;
}> {
  if (!YOUTUBE_API_KEY) {
    return {
      ok: false,
      live: false,
      reset: false,
      resetTimeReached: isYouTubeResetTimeReachedKst(),
      videoId: null,
      resetDate: null,
      channel: YOUTUBE_STACK_CHANNEL,
      reason: "YOUTUBE_API_KEY 환경변수가 설정되지 않았습니다.",
    };
  }

  return await withChannelLock(YOUTUBE_STACK_CHANNEL, async () => {
    const { videoId: liveVideoId, apiError } = await getYouTubeLiveStatus();
    const previous = await getYouTubeLiveState(blobStore);
    const todayKst = getYouTubeResetDateKey();
    const resetTimeReached = isYouTubeResetTimeReachedKst();

    // API 오류: 실제 방송 상태를 알 수 없으므로 상태를 그대로 보존한다.
    if (apiError) {
      return {
        ok: false,
        live: previous.wasLive ?? false,
        reset: false,
        resetTimeReached,
        videoId: previous.videoId || null,
        resetDate: previous.lastResetDate || null,
        channel: YOUTUBE_STACK_CHANNEL,
        reason:
          "YouTube API 호출에 일시적으로 실패했습니다. 이전 상태를 유지합니다.",
      };
    }

    if (!liveVideoId) {
      // 방송 종료(또는 미방송). videoId는 그대로 남겨서, 같은 방송이
      // 재연결됐을 때 "새 방송"으로 오인하지 않도록 한다.
      await setYouTubeLiveState(blobStore, {
        ...previous,
        wasLive: false,
      });

      return {
        ok: true,
        live: false,
        reset: false,
        resetTimeReached,
        videoId: null,
        resetDate: previous.lastResetDate || null,
        channel: YOUTUBE_STACK_CHANNEL,
        reason: "현재 YouTube Live가 아닙니다.",
      };
    }

    const isNewBroadcast = previous.videoId !== liveVideoId;
    const alreadyResetToday = previous.lastResetDate === todayKst;

    if (!resetTimeReached) {
      await setYouTubeLiveState(blobStore, {
        ...previous,
        videoId: liveVideoId,
        wasLive: true,
      });

      return {
        ok: true,
        live: true,
        reset: false,
        resetTimeReached: false,
        videoId: liveVideoId,
        resetDate: previous.lastResetDate || null,
        channel: YOUTUBE_STACK_CHANNEL,
        reason: "06:00 KST 이전이므로 초기화하지 않았습니다.",
      };
    }

    if (!isNewBroadcast) {
      // 같은 방송 ID가 계속되거나(06:00을 그대로 통과) 재연결된 경우.
      await setYouTubeLiveState(blobStore, {
        ...previous,
        videoId: liveVideoId,
        wasLive: true,
      });

      return {
        ok: true,
        live: true,
        reset: false,
        resetTimeReached: true,
        videoId: liveVideoId,
        resetDate: previous.lastResetDate || null,
        channel: YOUTUBE_STACK_CHANNEL,
        reason:
          "동일한 방송(재연결 포함)이 이어지고 있어 초기화하지 않았습니다.",
      };
    }

    if (alreadyResetToday) {
      // 새 방송이 시작됐지만, 오늘 이미 자동 초기화가 1회 발생함.
      await setYouTubeLiveState(blobStore, {
        ...previous,
        videoId: liveVideoId,
        wasLive: true,
      });

      return {
        ok: true,
        live: true,
        reset: false,
        resetTimeReached: true,
        videoId: liveVideoId,
        resetDate: todayKst,
        channel: YOUTUBE_STACK_CHANNEL,
        reason:
          "새 방송이 시작됐지만 금일 자동 초기화가 이미 실행되어 추가 초기화하지 않습니다.",
      };
    }

    // 06:00 이후 + 방송 ID가 바뀐 새 방송 + 오늘 아직 미실행 → 초기화 실행.
    await blobStore.delete(`stack_${YOUTUBE_STACK_CHANNEL}`);

    await appendHistory(blobStore, YOUTUBE_STACK_CHANNEL, {
      time: new Date().toISOString(),
      action: "초기화",
      source: "youtube-auto",
      actor: "YouTube 자동 초기화",
    });

    await setYouTubeLiveState(blobStore, {
      videoId: liveVideoId,
      wasLive: true,
      lastResetDate: todayKst,
    });

    return {
      ok: true,
      live: true,
      reset: true,
      resetTimeReached: true,
      videoId: liveVideoId,
      resetDate: todayKst,
      channel: YOUTUBE_STACK_CHANNEL,
      reason: "새 방송 감지 — 금일 최초 1회 초기화를 실행했습니다.",
    };
  });
}

// ─────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────

type HttpOrCronInput =
  | Request
  | {
    lastRunAt?: Date;
  };

function isRequestInput(value: HttpOrCronInput): value is Request {
  return value instanceof Request;
}

export default async function (
  input: HttpOrCronInput,
): Promise<Response | string> {
  const { blob } = await import("https://esm.town/v/std/blob");

  // ───────────────────────────────────────────
  // Cron entry
  //
  // 같은 Stack_Admin_ver3.3.ts 파일에 CRON Trigger를 붙이면
  // 별도 YouTube Cron 파일 없이 이 파일 자체가 자동 감시기가 된다.
  // Val Town Cron은 Interval 객체를 넘기므로 Request가 아니면 Cron으로 판정한다.
  // ───────────────────────────────────────────
  if (!isRequestInput(input)) {
    const result = await runYouTubeAutoReset(blob);
    const lastReset = await getLastResetInfo(blob, YOUTUBE_STACK_CHANNEL);
    const payload = {
      ...result,
      lastResetTime: lastReset ? toKstString(lastReset.time) : null,
      lastResetBy: lastReset?.by || null,
    };
    console.log(
      JSON.stringify({
        type: "youtube-auto-reset",
        ...payload,
      }),
    );
    return JSON.stringify(payload);
  }

  const req = input;
  const url = new URL(req.url);

  // One-time migration is itself serialized so two cold-start requests cannot
  // intentionally run the migration in parallel inside this runtime.
  await withChannelLock("__migration__", async () => {
    let migrationDone = false;
    try {
      const state = await blob.getJSON(MIGRATION_DONE_KEY);
      migrationDone = state === true ||
        (state as { done?: boolean } | null)?.done === true;
    } catch {}
    if (!migrationDone) {
      await migrateLegacyChannelData(blob);
      await blob.setJSON(MIGRATION_DONE_KEY, { done: true, version: 3 });
    }
  });

  if (url.pathname === "/admin") {
    if (!(await checkAuth(req))) return unauthorizedResponse();
    return htmlResponse(ADMIN_HTML);
  }
  if (url.pathname === "/monitor") return htmlResponse(MONITOR_HTML);
  if (url.pathname === "/history") return htmlResponse(HISTORY_HTML);

  if (url.pathname === "/api/stack") {
    if (await getMaintenanceMode(blob) && req.method !== "GET") {
      return jsonResponse({ ok: false, error: MAINTENANCE_MESSAGE }, 503);
    }
    return handleStackJsonApi(req, url, blob);
  }

  if (url.pathname === "/api/history") {
    return handleHistoryJsonApi(req, url, blob);
  }

  if (url.pathname === "/admin/maintenance-status") {
    if (!(await checkAuth(req))) return unauthorizedResponse();
    return jsonResponse({ ok: true, on: await getMaintenanceMode(blob) });
  }

  if (url.pathname === "/admin/maintenance" && req.method === "POST") {
    if (!(await checkAuth(req))) return unauthorizedResponse();
    if (!sameOrigin(req, url)) return forbiddenResponse();
    const body = await readJsonBody(req);
    if (!body || typeof body.on !== "boolean") {
      return jsonResponse(
        { ok: false, error: "on(boolean)이 필요합니다." },
        400,
      );
    }
    await setMaintenanceMode(blob, body.on);
    return jsonResponse({ ok: true, on: body.on });
  }

  if (url.pathname === "/youtube-check") {
    const checkSecret = Deno.env.get("YOUTUBE_CHECK_SECRET") || "";
    if (!checkSecret) {
      return jsonResponse({
        ok: false,
        error: "YOUTUBE_CHECK_SECRET 환경변수가 설정되지 않았습니다.",
      }, 500);
    }

    const supplied = req.headers.get("x-youtube-check-secret") ||
      url.searchParams.get("secret") ||
      "";

    if (!timingSafeEqualText(supplied, checkSecret)) {
      return forbiddenResponse();
    }

    const result = await runYouTubeAutoReset(blob);
    const lastReset = await getLastResetInfo(blob, YOUTUBE_STACK_CHANNEL);

    return jsonResponse({
      ...result,
      lastResetTime: lastReset ? toKstString(lastReset.time) : null,
      lastResetBy: lastReset?.by || null,
    });
  }

  // Legacy Nightbot/text API. Kept only for compatibility; all state mutation
  // goes through the same applyStackAction() engine as the JSON API.
  const requestedQuery = toNfc((url.searchParams.get("q") || "").trim());
  const rawChannel = toNfc((url.searchParams.get("ch") || "").trim());
  const channel = getValidatedChannel(rawChannel);

  // 나이트봇의 $(urlfetch ...)는 2xx가 아닌 응답의 본문을 표시하지 않으므로
  // 아래 레거시 텍스트 API의 모든 응답은 상태 코드 200으로 통일한다.
  if (!channel) return textResponse("채널명을 입력해주세요.", 200);
  if (requestedQuery && !(await checkStackCommandAuth(req))) {
    return forbiddenResponse();
  }
  if (await getMaintenanceMode(blob)) {
    // Nightbot의 $(urlfetch ...)는 응답이 2xx가 아니면 본문을 표시하지 않고
    // "Remote Server Returned Code ###" 형태의 자체 오류 메시지를 출력한다.
    // 점검 문구가 채팅창에 보이도록 상태 코드는 200으로 반환한다.
    return textResponse(MAINTENANCE_MESSAGE, 200);
  }

  const adminUser = requestedQuery
    ? await getAuthenticatedAdminUser(req)
    : null;
  const historyMeta: Pick<HistoryEntry, "source" | "actor"> = adminUser
    ? { source: "admin", actor: adminUser }
    : { source: "nightbot", actor: "nightbot" };

  return await withChannelLock(channel, async () => {
    if (!requestedQuery) {
      return textResponse(formatStack(await readStack(blob, channel)));
    }

    const parts = requestedQuery.split(/\s+/);
    const command = parts[0];

    if (command === "기록초기화") {
      if (!(await checkStackCommandAuth(req))) return forbiddenResponse();
      await blob.delete(`history_${channel}`);
      return textResponse("기록 (History) 을 초기화했습니다.");
    }

    if (command === "추가" || command === "차감" || command === "빼기") {
      const parsed = splitItemAndAmount(parts.slice(1));
      if (!parsed.item) {
        return textResponse(
          command === "추가"
            ? "사용법 : !스택 추가 [항목] [숫자 (생략가능, 소수 가능)]"
            : "사용법 : !스택 차감 (빼기) [항목] [숫자 (생략가능, 소수 가능)]",
        );
      }
      if (!parsed.valid) {
        return textResponse(
          `수량은 0 보다 큰 숫자만 입력할 수 있습니다. (인식된 수량 토큰: "${
            parsed.debug.lastToken ?? ""
          }")`,
        );
      }
      if (command === "추가" && endsWithBareNumber(parsed.item)) {
        return textResponse(
          `항목 이름("${parsed.item}") 끝에 숫자가 포함되어 있어 추가하지 않았습니다.`,
        );
      }

      const result = await applyStackAction(
        blob,
        channel,
        command === "추가" ? "추가" : "차감",
        parsed.item,
        parsed.amount,
        historyMeta,
      );
      return textResponse(result.message, 200);
    }

    if (command === "삭제") {
      const item = parts.slice(1).join(" ");
      const result = await applyStackAction(
        blob,
        channel,
        "삭제",
        item,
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

    return textResponse(
      "알 수 없는 명령입니다. (추가/차감/삭제/초기화/기록초기화 지원)",
      200,
    );
  });
}