// Update. 2026-09-05. ver. 1.
//
// 변경사항
// 1. "암본이수혁 aguking" → "암본이수혁aguking" 통일
// 2. 기존 데이터 자동 마이그레이션
// 3. Admin 403 문제 수정
// 4. Admin API 오류 표시 개선
// 5. 음수/0 수량 입력 방지
// 6. Monitor / History / Admin / YouTube 자동 초기화 유지
//
// 보안
// - STACK_API_SECRET 인증
// - Admin Basic 인증
// - YouTube check secret fail-closed
// - Admin maintenance Origin / Referer 검증
// - DOM textContent 기반 렌더링
//
// Nightbot
// !스택 $(urlfetch https://aguking-stack.val.run/?ch=$(eval encodeURIComponent("$(channel)"))&q=$(querystring)&key=$(STACK_API_SECRET))
//
// Timer
// $(urlfetch https://aguking-stack.val.run/?ch=$(eval encodeURIComponent("$(channel)"))&q=&key=$(STACK_API_SECRET))

const EMOJI_MAP: Record<string, string> = {
  "금연": "🚭",
  "흡연": "🚬",
  "먹어": "🍚",
  "먹지마": "🚫",
  "짠": "🍻",
  "오늘의 재미": "🤣",
  "무서움 지수": "👻",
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

function label(item: string): string {
  const emoji = EMOJI_MAP[item];
  return emoji ? `${emoji} ${item}` : item;
}

function channelLabel(ch: string): string {
  return CHANNEL_NAME_MAP[ch] || ch;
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

  <button class="ghost" id="refreshBtn">
    새로고침 (수동)
  </button>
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
const API = "/";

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

function setStatus(msg, isErr) {
  statusEl.textContent = msg;
  statusEl.className =
    "status" + (isErr ? " err" : "");
}

function parseStackText(text) {
  const t = text.trim();

  if (t === "저장된 항목이 없습니다.") {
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

async function load() {
  const ch = chInput.value.trim();

  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }

  setStatus("불러오는 중...");

  try {
    const url =
      API +
      "?ch=" +
      encodeURIComponent(ch) +
      "&q=";

    const res = await fetch(url, {
      cache:"no-store"
    });

    const text = await res.text();

    if (!res.ok) {
      throw new Error(text || "HTTP " + res.status);
    }

    const items = parseStackText(text);

    resultPanel.style.display = "block";
    itemsEl.replaceChildren();

    if (items.length === 0) {
      const empty = document.createElement("div");

      empty.className = "empty";
      empty.textContent = "저장된 항목이 없습니다.";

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
        countEl.textContent = it.count;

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
document.getElementById("refreshBtn").onclick = load;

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

<button class="ghost" id="refreshBtn">
  새로고침 (수동)
</button>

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
const API = "/";

const PRESETS = [
  {
    label:"${PRIMARY_CHANNEL}",
    value:"${PRIMARY_CHANNEL}"
  }
];

const chInput =
  document.getElementById("ch");

const statusEl =
  document.getElementById("status");

const resultPanel =
  document.getElementById("resultPanel");

const itemsEl =
  document.getElementById("items");

const presetsEl =
  document.getElementById("presets");

const newItemSelect =
  document.getElementById("newItem");

const newItemCustom =
  document.getElementById("newItemCustom");

const maintenanceToggle =
  document.getElementById("maintenanceToggle");

const maintenanceStatusEl =
  document.getElementById("maintenanceStatus");

let timer = null;

function setStatus(msg, isErr) {
  statusEl.textContent = msg;

  statusEl.className =
    "status" +
    (isErr ? " err" : "");
}

function renderMaintenanceStatus(on) {
  maintenanceStatusEl.textContent =
    on
      ? "🔧 ON - 나이트봇 요청에는 점검 안내 문구만 응답합니다."
      : "정상 작동 중입니다.";
}

async function readError(res) {
  const text = await res.text();

  if (text) {
    return "HTTP " + res.status + ": " + text;
  }

  return "HTTP " + res.status;
}

async function loadMaintenanceStatus() {
  try {
    const res = await fetch(
      "/admin/maintenance-status",
      {
        cache:"no-store"
      }
    );

    if (!res.ok) {
      throw new Error(
        await readError(res)
      );
    }

    const data = await res.json();

    maintenanceToggle.checked =
      !!data.on;

    renderMaintenanceStatus(
      !!data.on
    );

  } catch (e) {
    maintenanceStatusEl.textContent =
      "점검 모드 상태 오류: " +
      (e && e.message
        ? e.message
        : "알 수 없는 오류");
  }
}

maintenanceToggle.addEventListener(
  "change",
  async e => {

    const on = e.target.checked;

    maintenanceStatusEl.textContent =
      "변경 중...";

    try {
      const res = await fetch(
        "/admin/maintenance",
        {
          method:"POST",
          headers:{
            "content-type":
              "application/json"
          },
          body:JSON.stringify({ on })
        }
      );

      if (!res.ok) {
        throw new Error(
          await readError(res)
        );
      }

      renderMaintenanceStatus(on);

    } catch (err) {

      maintenanceStatusEl.textContent =
        "변경 실패: " +
        (err && err.message
          ? err.message
          : "알 수 없는 오류");

      maintenanceToggle.checked =
        !on;
    }
  }
);

loadMaintenanceStatus();

PRESETS.forEach(p => {

  const b =
    document.createElement("button");

  b.type = "button";
  b.className = "preset";
  b.textContent = p.label;

  b.onclick = () => {
    chInput.value = p.value;

    highlightPreset(
      p.value
    );

    load();
  };

  presetsEl.appendChild(b);
});

function highlightPreset(value) {

  [...presetsEl.children]
    .forEach((b, i) => {

      b.classList.toggle(
        "active",
        PRESETS[i].value === value
      );
    });
}

function parseStackText(text) {

  const t = text.trim();

  if (
    t === "저장된 항목이 없습니다."
  ) {
    return [];
  }

  return t.split(",").map(chunk => {

    const c = chunk.trim();

    const m =
      c.match(
        /^(.*)\\s(-?\\d+(?:\\.\\d+)?)$/
      );

    if (!m) {
      return {
        name:c,
        rawName:c,
        count:""
      };
    }

    const displayName =
      m[1].trim();

    return {
      name:displayName,
      rawName:stripEmoji(displayName),
      count:m[2]
    };
  });
}

function stripEmoji(name) {

  const m =
    name.match(
      /^\\p{Extended_Pictographic}\\uFE0F?\\s+(.*)$/u
    );

  return m
    ? m[1]
    : name;
}

async function callApi(ch, q) {

  const url =
    API +
    "?ch=" +
    encodeURIComponent(ch) +
    "&q=" +
    encodeURIComponent(q);

  const res =
    await fetch(url, {
      cache:"no-store"
    });

  if (!res.ok) {
    throw new Error(
      await readError(res)
    );
  }

  return await res.text();
}

async function load() {

  const ch =
    chInput.value.trim();

  if (!ch) {
    setStatus(
      "채널을 입력해주세요.",
      true
    );
    return;
  }

  setStatus(
    "불러오는 중..."
  );

  try {

    const text =
      await callApi(ch, "");

    render(
      parseStackText(text)
    );

    setStatus(
      "정상적으로 불러왔습니다."
    );

  } catch (e) {

    setStatus(
      "불러오기 실패: " +
      (
        e && e.message
          ? e.message
          : "알 수 없는 오류"
      ),
      true
    );
  }
}

function parseStrictPositiveNumber(raw) {

  const s =
    String(raw ?? "").trim();

  // 관리자 화면에서 수량을 비워두면 기본값 1로 처리
  if (!s) {
    return 1;
  }

  const n = Number(s);

  if (
    !Number.isFinite(n) ||
    n <= 0
  ) {
    return null;
  }

  return n;
}

function render(items) {

  resultPanel.style.display =
    "block";

  itemsEl.replaceChildren();

  if (!items.length) {

    const empty =
      document.createElement("div");

    empty.className = "empty";

    empty.textContent =
      "저장된 항목이 없습니다.";

    itemsEl.appendChild(empty);

    return;
  }

  items.forEach(it => {

    const row =
      document.createElement("div");

    row.className = "item";

    const nameEl =
      document.createElement("span");

    nameEl.className = "name";
    nameEl.textContent = it.name;

    const countEl =
      document.createElement("span");

    countEl.className = "count";
    countEl.textContent = it.count;

    const btns =
      document.createElement("span");

    btns.className = "btns";

    const stepInput =
      document.createElement("input");

    stepInput.type = "number";
    stepInput.className = "step";
    stepInput.value = "1";
    stepInput.step = "any";
    stepInput.min = "0.01";
    stepInput.inputMode = "decimal";

    const minusBtn =
      document.createElement("button");

    minusBtn.className =
      "ghost small";

    minusBtn.textContent =
      "차감";

    const plusBtn =
      document.createElement("button");

    plusBtn.className =
      "small";

    plusBtn.textContent =
      "추가";

    const delBtn =
      document.createElement("button");

    delBtn.className =
      "ghost danger small";

    delBtn.textContent =
      "삭제";

    btns.appendChild(stepInput);
    btns.appendChild(minusBtn);
    btns.appendChild(plusBtn);
    btns.appendChild(delBtn);

    row.appendChild(nameEl);
    row.appendChild(countEl);
    row.appendChild(btns);

    const getStep = () =>
      parseStrictPositiveNumber(
        stepInput.value
      );

    plusBtn.onclick = () => {

      const n = getStep();

      if (n === null) {
        setStatus(
          "수량은 0보다 큰 숫자만 입력할 수 있습니다.",
          true
        );
        return;
      }

      runCommand(
        "추가 " +
        it.rawName +
        " " +
        n
      );
    };

    minusBtn.onclick = () => {

      const n = getStep();

      if (n === null) {
        setStatus(
          "수량은 0보다 큰 숫자만 입력할 수 있습니다.",
          true
        );
        return;
      }

      runCommand(
        "차감 " +
        it.rawName +
        " " +
        n
      );
    };

    delBtn.onclick = () => {

      if (
        confirm(
          it.name +
          " 항목을 완전히 삭제할까요?"
        )
      ) {
        runCommand(
          "삭제 " +
          it.rawName
        );
      }
    };

    itemsEl.appendChild(row);
  });
}

async function runCommand(q) {

  const ch =
    chInput.value.trim();

  if (!ch) {
    setStatus(
      "채널을 입력해주세요.",
      true
    );
    return;
  }

  setStatus(
    "처리 중..."
  );

  try {

    const result =
      await callApi(ch, q);

    await load();

    setStatus(
      "처리 완료: " +
      result
    );

  } catch (e) {

    setStatus(
      "처리 실패: " +
      (
        e && e.message
          ? e.message
          : "알 수 없는 오류"
      ),
      true
    );
  }
}

document.getElementById(
  "loadBtn"
).onclick = load;

document.getElementById(
  "refreshBtn"
).onclick = load;

document.getElementById(
  "autoRefresh"
).onchange = e => {

  if (e.target.checked) {

    clearInterval(timer);

    timer =
      setInterval(
        load,
        ${AUTO_REFRESH_INTERVAL_MS}
      );

  } else {

    clearInterval(timer);
    timer = null;
  }
};

newItemSelect.onchange = () => {

  const isCustom =
    newItemSelect.value ===
    "__custom__";

  newItemCustom.style.display =
    isCustom ? "" : "none";

  if (isCustom) {
    newItemCustom.focus();
  }
};

newItemCustom.addEventListener(
  "keydown",
  e => {

    if (e.key === "Enter") {
      document
        .getElementById("addBtn")
        .click();
    }
  }
);

function getNewItemName() {

  const isCustom =
    newItemSelect.value ===
    "__custom__";

  return isCustom
    ? newItemCustom.value.trim()
    : newItemSelect.value;
}

function getNewAmount() {

  const raw =
    document.getElementById(
      "newAmount"
    ).value;

  const n =
    parseStrictPositiveNumber(raw);

  if (n === null) {

    setStatus(
      "수량은 0보다 큰 숫자만 입력할 수 있습니다.",
      true
    );

    return null;
  }

  return n;
}

document.getElementById(
  "addBtn"
).onclick = () => {

  const name =
    getNewItemName();

  if (!name) {
    setStatus(
      "항목 이름을 입력해주세요.",
      true
    );
    return;
  }

  const amount =
    getNewAmount();

  if (amount === null) {
    return;
  }

  runCommand(
    "추가 " +
    name +
    " " +
    amount
  );

  if (
    newItemSelect.value ===
    "__custom__"
  ) {
    newItemCustom.value = "";
  }
};

document.getElementById(
  "subBtn"
).onclick = () => {

  const name =
    getNewItemName();

  if (!name) {
    setStatus(
      "항목 이름을 입력해주세요.",
      true
    );
    return;
  }

  const amount =
    getNewAmount();

  if (amount === null) {
    return;
  }

  runCommand(
    "차감 " +
    name +
    " " +
    amount
  );

  if (
    newItemSelect.value ===
    "__custom__"
  ) {
    newItemCustom.value = "";
  }
};

document.getElementById(
  "resetBtn"
).onclick = () => {

  const ch =
    chInput.value.trim();

  if (!ch) return;

  if (
    confirm(
      ch +
      " 채널의 모든 항목을 초기화할까요? 되돌릴 수 없습니다."
    )
  ) {
    runCommand("초기화");
  }
};

document.getElementById(
  "resetHistoryBtn"
).onclick = () => {

  const ch =
    chInput.value.trim();

  if (!ch) {
    setStatus(
      "채널을 입력해주세요.",
      true
    );
    return;
  }

  if (
    confirm(
      ch +
      " 채널의 기록(History)을 모두 삭제할까요? 되돌릴 수 없습니다."
    )
  ) {
    runCommand(
      "기록초기화"
    );
  }
};

chInput.addEventListener(
  "keydown",
  e => {
    if (e.key === "Enter") {
      load();
    }
  }
);

chInput.value =
  PRESETS[0].value;

highlightPreset(
  chInput.value
);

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

<button
  class="ghost"
  id="refreshBtn"
>
새로고침 (수동)
</button>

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
const PRESETS = [
  {
    label:"${PRIMARY_CHANNEL}",
    value:"${PRIMARY_CHANNEL}"
  }
];

const ACTION_LABEL = {
  "추가":{
    text:"추가",
    cls:"add"
  },

  "차감":{
    text:"차감",
    cls:"sub"
  },

  "삭제":{
    text:"삭제",
    cls:"del"
  },

  "초기화":{
    text:"초기화",
    cls:"reset"
  }
};

const chInput =
  document.getElementById("ch");

const statusEl =
  document.getElementById("status");

const resultPanel =
  document.getElementById("resultPanel");

const logEl =
  document.getElementById("log");

const presetsEl =
  document.getElementById("presets");

let timer = null;

PRESETS.forEach(p => {

  const b =
    document.createElement("button");

  b.type = "button";
  b.className = "preset";
  b.textContent = p.label;

  b.onclick = () => {
    chInput.value = p.value;
    load();
  };

  presetsEl.appendChild(b);
});

function setStatus(msg, isErr) {

  statusEl.textContent = msg;

  statusEl.className =
    "status" +
    (isErr ? " err" : "");
}

function formatTime(iso) {

  try {

    return new Date(iso)
      .toLocaleString(
        "ko-KR",
        {
          hour12:false
        }
      );

  } catch {
    return iso;
  }
}

async function load() {

  const ch =
    chInput.value.trim();

  if (!ch) {
    setStatus(
      "채널을 입력해주세요.",
      true
    );
    return;
  }

  setStatus(
    "불러오는 중..."
  );

  try {

    const url =
      "/?ch=" +
      encodeURIComponent(ch) +
      "&history=1";

    const res =
      await fetch(
        url,
        {
          cache:"no-store"
        }
      );

    if (!res.ok) {

      const errorText =
        await res.text();

      throw new Error(
        "HTTP " +
        res.status +
        ": " +
        (
          errorText ||
          "요청 실패"
        )
      );
    }

    const entries =
      await res.json();

    resultPanel.style.display =
      "block";

    logEl.replaceChildren();

    if (!entries.length) {

      const empty =
        document.createElement("div");

      empty.className =
        "empty";

      empty.textContent =
        "기록이 없습니다.";

      logEl.appendChild(
        empty
      );

    } else {

      entries
        .slice()
        .reverse()
        .forEach(e => {

          const meta =
            ACTION_LABEL[e.action] ||
            {
              text:String(
                e.action || ""
              ),
              cls:""
            };

          const row =
            document.createElement(
              "div"
            );

          row.className =
            "entry";

          const when =
            document.createElement(
              "span"
            );

          when.className =
            "when";

          when.textContent =
            formatTime(e.time);

          const what =
            document.createElement(
              "span"
            );

          what.className =
            "what";

          const action =
            document.createElement(
              "span"
            );

          action.className =
            "action " +
            meta.cls;

          action.textContent =
            meta.text;

          what.appendChild(
            action
          );

          if (e.item) {

            what.appendChild(
              document.createTextNode(
                " · " +
                String(e.item)
              )
            );

            if (
              typeof e.amount ===
              "number"
            ) {

              const sign =
                meta.cls === "sub"
                  ? "-"
                  : "+";

              what.appendChild(
                document.createTextNode(
                  " " +
                  sign +
                  String(e.amount)
                )
              );
            }
          }

          const count =
            document.createElement(
              "span"
            );

          count.className =
            "count";

          if (
            typeof e.count ===
            "number"
          ) {

            count.textContent =
              "현재: " +
              String(e.count);

          } else {
            count.textContent = "";
          }

          row.appendChild(
            when
          );

          row.appendChild(
            what
          );

          row.appendChild(
            count
          );

          logEl.appendChild(
            row
          );
        });
    }

    setStatus(
      "정상적으로 불러왔습니다."
    );

  } catch (e) {

    setStatus(
      "History 불러오기 실패: " +
      (
        e && e.message
          ? e.message
          : "알 수 없는 오류"
      ),
      true
    );
  }
}

document.getElementById(
  "loadBtn"
).onclick = load;

document.getElementById(
  "refreshBtn"
).onclick = load;

document.getElementById(
  "autoRefresh"
).onchange = e => {

  if (e.target.checked) {

    clearInterval(timer);

    timer =
      setInterval(
        load,
        ${AUTO_REFRESH_INTERVAL_MS}
      );

  } else {

    clearInterval(timer);
    timer = null;
  }
};

chInput.addEventListener(
  "keydown",
  e => {

    if (e.key === "Enter") {
      load();
    }
  }
);

chInput.value =
  PRESETS[0].value;

load();
</script>

</body>
</html>`;

// ─────────────────────────────────────────────
// 관리자 인증
// ─────────────────────────────────────────────

function checkAuth(req: Request): boolean {
  const rawAccounts = Deno.env.get("ADMIN_ACCOUNTS") ||
    "";

  const accounts = new Map<string, string>();

  for (
    const entry of rawAccounts.split(",")
  ) {
    const separatorIndex = entry.indexOf(":");

    if (separatorIndex <= 0) {
      continue;
    }

    const username = entry
      .slice(0, separatorIndex)
      .trim();

    const password = entry
      .slice(separatorIndex + 1)
      .trim();

    if (username && password) {
      accounts.set(
        username,
        password,
      );
    }
  }

  if (!accounts.size) {
    return false;
  }

  const authHeader = req.headers.get(
    "authorization",
  ) || "";

  if (
    !authHeader.startsWith(
      "Basic ",
    )
  ) {
    return false;
  }

  try {
    const decoded = atob(
      authHeader.slice(
        "Basic ".length,
      ),
    );

    const separatorIndex = decoded.indexOf(":");

    if (separatorIndex < 0) {
      return false;
    }

    const inputUser = decoded
      .slice(0, separatorIndex)
      .trim();

    const inputPassword = decoded.slice(
      separatorIndex + 1,
    );

    return (
      accounts.get(inputUser) ===
        inputPassword
    );
  } catch {
    return false;
  }
}

// ─────────────────────────────────────────────
// Stack API 인증
// ─────────────────────────────────────────────

const STACK_API_SECRET = Deno.env.get(
  "STACK_API_SECRET",
) || "";

function checkStackApiKey(
  req: Request,
): boolean {
  if (!STACK_API_SECRET) {
    return false;
  }

  const url = new URL(req.url);

  const queryKey = url.searchParams.get("key");

  const headerKey = req.headers.get(
    "x-stack-key",
  );

  return (
    queryKey === STACK_API_SECRET ||
    headerKey === STACK_API_SECRET
  );
}

function checkStackCommandAuth(
  req: Request,
): boolean {
  // Nightbot / Timer
  if (checkStackApiKey(req)) {
    return true;
  }

  // Admin 화면
  if (checkAuth(req)) {
    return true;
  }

  return false;
}

function forbiddenResponse(): Response {
  return new Response(
    "권한이 없습니다.",
    {
      status: 403,
      headers: {
        "content-type": "text/plain; charset=utf-8",
      },
    },
  );
}

function unauthorizedResponse(): Response {
  return new Response(
    "인증이 필요합니다.",
    {
      status: 401,
      headers: {
        "content-type": "text/plain; charset=utf-8",

        "WWW-Authenticate": 'Basic realm="Admin Area", charset="UTF-8"',
      },
    },
  );
}

// ─────────────────────────────────────────────
// Maintenance
// ─────────────────────────────────────────────

const MAINTENANCE_KEY = "system_maintenance";

const MAINTENANCE_MESSAGE = "⚙ 스택명령어 점검중입니다.";

async function getMaintenanceMode(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
  },
): Promise<boolean> {
  try {
    const v = await blob.getJSON(
      MAINTENANCE_KEY,
    ) as {
      on?: boolean;
    } | null;

    return !!v?.on;
  } catch {
    return false;
  }
}

async function setMaintenanceMode(
  blob: {
    setJSON: (
      k: string,
      v: unknown,
    ) => Promise<void>;
  },
  on: boolean,
): Promise<void> {
  await blob.setJSON(
    MAINTENANCE_KEY,
    { on },
  );
}

// ─────────────────────────────────────────────
// 수량
// ─────────────────────────────────────────────

function roundAmount(
  n: number,
): number {
  return Math.round(
    n * 1e6,
  ) / 1e6;
}

function parsePositiveAmount(
  value: string,
): number | null {
  const s = String(value).trim();

  if (
    !/^\\d+(?:\\.\\d+)?$/.test(s)
  ) {
    return null;
  }

  const n = Number(s);

  if (
    !Number.isFinite(n) ||
    n <= 0
  ) {
    return null;
  }

  return roundAmount(n);
}

type ParsedCommandAmount = {
  item: string;
  amount: number;
  valid: boolean;
};

function splitItemAndAmount(
  rest: string[],
): ParsedCommandAmount {
  const tokens = rest
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return {
      item: "",
      amount: 1,
      valid: true,
    };
  }

  if (tokens.length === 1) {
    return {
      item: tokens[0],
      amount: 1,
      valid: true,
    };
  }

  const last = tokens[tokens.length - 1];

  if (!/^-?(?:\d+(?:\.\d+)?)$/.test(last)) {
    return {
      item: tokens.join(" "),
      amount: 1,
      valid: true,
    };
  }

  const amount = parsePositiveAmount(last);

  if (amount === null) {
    return {
      item: tokens
        .slice(0, -1)
        .join(" "),
      amount: 0,
      valid: false,
    };
  }

  return {
    item: tokens
      .slice(0, -1)
      .join(" "),
    amount,
    valid: true,
  };
}

// ─────────────────────────────────────────────
// History
// ─────────────────────────────────────────────

const MAX_HISTORY_ENTRIES = 200;

interface HistoryEntry {
  time: string;

  action:
    | "추가"
    | "차감"
    | "삭제"
    | "초기화";

  item?: string;
  amount?: number;
  count?: number;
}

async function appendHistory(
  blob: {
    getJSON: (
      k: string,
    ) => Promise<unknown>;

    setJSON: (
      k: string,
      v: unknown,
    ) => Promise<void>;
  },
  channel: string,
  entry: HistoryEntry,
): Promise<void> {
  const key = `history_${channel}`;

  let history: HistoryEntry[] = [];

  try {
    const existing = await blob.getJSON(key);

    if (
      Array.isArray(existing)
    ) {
      history = existing as HistoryEntry[];
    }
  } catch {
    history = [];
  }

  history.push(entry);

  if (
    history.length >
      MAX_HISTORY_ENTRIES
  ) {
    history = history.slice(
      history.length -
        MAX_HISTORY_ENTRIES,
    );
  }

  await blob.setJSON(
    key,
    history,
  );
}

function formatStack(
  stack: Record<string, number>,
): string {
  const keys = Object.keys(stack);

  if (!keys.length) {
    return "저장된 항목이 없습니다.";
  }

  return keys
    .map(
      (k) => `${label(k)} ${roundAmount(stack[k])}`,
    )
    .join(", ");
}

// ─────────────────────────────────────────────
// 채널명 정규화
// ─────────────────────────────────────────────

function normalizeChannel(
  channel: string,
): string {
  const trimmed = channel.trim();

  if (
    trimmed ===
      "암본이수혁 aguking"
  ) {
    return PRIMARY_CHANNEL;
  }

  return trimmed || "default";
}

// ─────────────────────────────────────────────
// 기존 데이터 자동 마이그레이션
// ─────────────────────────────────────────────
//
// 기존:
// stack_암본이수혁 aguking
// history_암본이수혁 aguking
//
// ↓
//
// 신규:
// stack_암본이수혁aguking
// history_암본이수혁aguking
//
// 이미 신규 데이터가 존재하면 두 데이터를 합친다.
// History는 시간순으로 합치고 최대 200개를 유지한다.

async function migrateLegacyChannelData(
  blob: {
    getJSON: (
      k: string,
    ) => Promise<unknown>;

    setJSON: (
      k: string,
      v: unknown,
    ) => Promise<void>;

    delete: (
      k: string,
    ) => Promise<void>;
  },
): Promise<void> {
  const newStackKey = `stack_${PRIMARY_CHANNEL}`;

  const newHistoryKey = `history_${PRIMARY_CHANNEL}`;

  let newStack: Record<string, number> = {};

  let newHistory: HistoryEntry[] = [];

  try {
    const existing = await blob.getJSON(
      newStackKey,
    );

    if (
      existing &&
      typeof existing === "object" &&
      !Array.isArray(existing)
    ) {
      newStack = existing as Record<
        string,
        number
      >;
    }
  } catch {}

  try {
    const existing = await blob.getJSON(
      newHistoryKey,
    );

    if (
      Array.isArray(existing)
    ) {
      newHistory = existing as HistoryEntry[];
    }
  } catch {}

  let stackChanged = false;
  let historyChanged = false;

  for (
    const legacyChannel of LEGACY_CHANNELS
  ) {
    const legacyStackKey = `stack_${legacyChannel}`;

    const legacyHistoryKey = `history_${legacyChannel}`;

    let legacyStack: Record<string, number> | null = null;

    let legacyHistory: HistoryEntry[] | null = null;

    try {
      const existing = await blob.getJSON(
        legacyStackKey,
      );

      if (
        existing &&
        typeof existing === "object" &&
        !Array.isArray(existing)
      ) {
        legacyStack = existing as Record<
          string,
          number
        >;
      }
    } catch {}

    try {
      const existing = await blob.getJSON(
        legacyHistoryKey,
      );

      if (
        Array.isArray(existing)
      ) {
        legacyHistory = existing as HistoryEntry[];
      }
    } catch {}

    if (legacyStack) {
      for (
        const [item, value] of Object.entries(
          legacyStack,
        )
      ) {
        const n = Number(value);

        if (
          Number.isFinite(n) &&
          n > 0
        ) {
          newStack[item] = roundAmount(
            (newStack[item] || 0) +
              n,
          );

          stackChanged = true;
        }
      }

      await blob.delete(
        legacyStackKey,
      );
    }

    if (legacyHistory) {
      newHistory = newHistory.concat(
        legacyHistory,
      );

      historyChanged = true;

      await blob.delete(
        legacyHistoryKey,
      );
    }
  }

  if (stackChanged) {
    await blob.setJSON(
      newStackKey,
      newStack,
    );
  }

  if (historyChanged) {
    newHistory = newHistory
      .filter(
        (e) =>
          e &&
          typeof e.time === "string",
      )
      .sort(
        (a, b) =>
          new Date(a.time).getTime() -
          new Date(b.time).getTime(),
      )
      .slice(
        -MAX_HISTORY_ENTRIES,
      );

    await blob.setJSON(
      newHistoryKey,
      newHistory,
    );
  }
}

// ─────────────────────────────────────────────
// YouTube Live 자동 초기화
// ─────────────────────────────────────────────

const YOUTUBE_CHANNEL_ID = "UC1LiqB9tfyRge5fZ2-7BTVQ";

const YOUTUBE_STACK_CHANNEL = PRIMARY_CHANNEL;

const YOUTUBE_API_KEY = Deno.env.get(
  "YOUTUBE_API_KEY",
) || "";

const YOUTUBE_AUTO_RESET_KEY = "youtube_live_auto_reset";

type YouTubeLiveState = {
  videoId?: string;
  wasLive?: boolean;
  lastResetDate?: string;
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function getKstDateKey(): string {
  const kst = new Date(
    Date.now() +
      KST_OFFSET_MS,
  );

  return kst
    .toISOString()
    .slice(0, 10);
}

async function getYouTubeLiveVideoId(): Promise<string | null> {
  if (!YOUTUBE_API_KEY) {
    return null;
  }

  const youtubeUrl = new URL(
    "https://www.googleapis.com/youtube/v3/search",
  );

  youtubeUrl.searchParams.set(
    "part",
    "id",
  );

  youtubeUrl.searchParams.set(
    "channelId",
    YOUTUBE_CHANNEL_ID,
  );

  youtubeUrl.searchParams.set(
    "eventType",
    "live",
  );

  youtubeUrl.searchParams.set(
    "type",
    "video",
  );

  youtubeUrl.searchParams.set(
    "maxResults",
    "1",
  );

  youtubeUrl.searchParams.set(
    "key",
    YOUTUBE_API_KEY,
  );

  try {
    const response = await fetch(
      youtubeUrl,
    );

    if (!response.ok) {
      return null;
    }

    const data = await response.json() as {
      items?: Array<{
        id?: {
          videoId?: string;
        };
      }>;
    };

    return (
      data.items?.[0]?.id?.videoId ||
      null
    );
  } catch {
    return null;
  }
}

async function getYouTubeLiveState(
  blob: {
    getJSON: (
      key: string,
    ) => Promise<unknown>;
  },
): Promise<YouTubeLiveState> {
  try {
    return (
      (
        await blob.getJSON(
          YOUTUBE_AUTO_RESET_KEY,
        )
      ) as YouTubeLiveState
    ) || {};
  } catch {
    return {};
  }
}

async function setYouTubeLiveState(
  blob: {
    setJSON: (
      key: string,
      value: unknown,
    ) => Promise<void>;
  },
  state: YouTubeLiveState,
): Promise<void> {
  await blob.setJSON(
    YOUTUBE_AUTO_RESET_KEY,
    state,
  );
}

// ─────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────

export default async function (
  req: Request,
): Promise<Response> {
  const { blob } = await import(
    "https://esm.town/v/std/blob"
  );

  const url = new URL(req.url);

  // 최초 요청 때 기존 채널명 데이터 자동 이전
  await migrateLegacyChannelData(
    blob,
  );

  // ─────────────────────────────────────────
  // Admin
  // ─────────────────────────────────────────

  if (
    url.pathname === "/admin"
  ) {
    if (!checkAuth(req)) {
      return unauthorizedResponse();
    }

    return new Response(
      ADMIN_HTML,
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // Monitor
  // ─────────────────────────────────────────

  if (
    url.pathname === "/monitor"
  ) {
    return new Response(
      MONITOR_HTML,
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // History
  // ─────────────────────────────────────────

  if (
    url.pathname === "/history"
  ) {
    return new Response(
      HISTORY_HTML,
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // YouTube Live 자동 초기화
  // KST 하루 첫 방송
  // ─────────────────────────────────────────

  if (
    url.pathname ===
      "/youtube-check"
  ) {
    const checkSecret = Deno.env.get(
      "YOUTUBE_CHECK_SECRET",
    ) || "";

    if (!checkSecret) {
      return new Response(
        "YouTube check is disabled: missing YOUTUBE_CHECK_SECRET",
        {
          status: 500,
          headers: {
            "content-type": "text/plain; charset=utf-8",
          },
        },
      );
    }

    if (
      url.searchParams.get(
        "secret",
      ) !== checkSecret
    ) {
      return new Response(
        "권한이 없습니다.",
        {
          status: 403,
          headers: {
            "content-type": "text/plain; charset=utf-8",
          },
        },
      );
    }

    if (!YOUTUBE_API_KEY) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "YOUTUBE_API_KEY 환경변수가 설정되지 않았습니다.",
        }),
        {
          status: 500,
          headers: {
            "content-type": "application/json; charset=utf-8",
          },
        },
      );
    }

    const liveVideoId = await getYouTubeLiveVideoId();

    const previous = await getYouTubeLiveState(
      blob,
    );

    const todayKst = getKstDateKey();

    if (!liveVideoId) {
      await setYouTubeLiveState(
        blob,
        {
          ...previous,
          wasLive: false,
        },
      );

      return new Response(
        JSON.stringify({
          ok: true,
          live: false,
          reset: false,
          resetDate: previous.lastResetDate ||
            null,
          channel: YOUTUBE_STACK_CHANNEL,
        }),
        {
          headers: {
            "content-type": "application/json; charset=utf-8",
          },
        },
      );
    }

    const shouldReset = previous.lastResetDate !==
      todayKst;

    if (shouldReset) {
      await blob.delete(
        `stack_${YOUTUBE_STACK_CHANNEL}`,
      );

      await appendHistory(
        blob,
        YOUTUBE_STACK_CHANNEL,
        {
          time: new Date().toISOString(),

          action: "초기화",
        },
      );
    }

    await setYouTubeLiveState(
      blob,
      {
        videoId: liveVideoId,

        wasLive: true,

        lastResetDate: shouldReset ? todayKst : previous.lastResetDate,
      },
    );

    return new Response(
      JSON.stringify({
        ok: true,
        live: true,
        reset: shouldReset,
        videoId: liveVideoId,

        resetDate: shouldReset ? todayKst : previous.lastResetDate,

        channel: YOUTUBE_STACK_CHANNEL,
      }),
      {
        headers: {
          "content-type": "application/json; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // Maintenance 상태
  // ─────────────────────────────────────────

  if (
    url.pathname ===
      "/admin/maintenance-status"
  ) {
    if (!checkAuth(req)) {
      return unauthorizedResponse();
    }

    const on = await getMaintenanceMode(
      blob,
    );

    return new Response(
      JSON.stringify({ on }),
      {
        headers: {
          "content-type": "application/json; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // Maintenance ON/OFF
  // ─────────────────────────────────────────

  if (
    url.pathname ===
      "/admin/maintenance" &&
    req.method === "POST"
  ) {
    if (!checkAuth(req)) {
      return unauthorizedResponse();
    }

    const origin = req.headers.get("origin");

    const referer = req.headers.get("referer");

    const isSameOrigin = (
      value: string | null,
    ): boolean => {
      if (!value) {
        return false;
      }

      try {
        return (
          new URL(value).origin ===
            url.origin
        );
      } catch {
        return false;
      }
    };

    if (
      !isSameOrigin(origin) &&
      !isSameOrigin(referer)
    ) {
      return new Response(
        "Forbidden: cross-origin request",
        {
          status: 403,
        },
      );
    }

    let body: {
      on?: boolean;
    } = {};

    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const on = body.on === true;

    await setMaintenanceMode(
      blob,
      on,
    );

    return new Response(
      JSON.stringify({ on }),
      {
        headers: {
          "content-type": "application/json; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // History API
  // ?ch=채널&history=1
  // ─────────────────────────────────────────

  if (
    url.searchParams.get(
      "history",
    ) === "1"
  ) {
    const historyChannel = normalizeChannel(
      url.searchParams.get("ch") ||
        "default",
    );

    let history: HistoryEntry[] = [];

    try {
      const existing = await blob.getJSON(
        `history_${historyChannel}`,
      );

      if (
        Array.isArray(existing)
      ) {
        history = existing as HistoryEntry[];
      }
    } catch {
      history = [];
    }

    return new Response(
      JSON.stringify(history),
      {
        headers: {
          "content-type": "application/json; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // Maintenance mode
  // ─────────────────────────────────────────

  if (
    await getMaintenanceMode(blob)
  ) {
    return new Response(
      MAINTENANCE_MESSAGE,
      {
        headers: {
          "content-type": "text/plain; charset=utf-8",
        },
      },
    );
  }

  // ─────────────────────────────────────────
  // 기존 Stack API
  // ─────────────────────────────────────────

  const requestedQuery = (
    url.searchParams.get("q") ||
    ""
  ).trim();

  // 명령어 변경 요청은
  // STACK_API_SECRET 또는 Admin Basic 인증 필요
  if (
    requestedQuery &&
    !checkStackCommandAuth(req)
  ) {
    return forbiddenResponse();
  }

  const rawChannel = (
    url.searchParams.get("ch") ||
    "default"
  ).trim();

  const channel = normalizeChannel(
    rawChannel,
  );

  const query = requestedQuery;

  const key = `stack_${channel}`;

  let stack: Record<string, number> = {};

  try {
    const existing = await blob.getJSON(key);

    if (
      existing &&
      typeof existing === "object" &&
      !Array.isArray(existing)
    ) {
      stack = existing as Record<
        string,
        number
      >;
    }
  } catch {
    stack = {};
  }

  // 기존 데이터에 혹시 음수/NaN 등이
  // 남아있다면 조회/명령 시 정리
  let stackSanitized = false;

  for (
    const item of Object.keys(stack)
  ) {
    const n = Number(stack[item]);

    if (
      !Number.isFinite(n) ||
      n <= 0
    ) {
      delete stack[item];
      stackSanitized = true;
    } else {
      const rounded = roundAmount(n);

      if (
        rounded !== stack[item]
      ) {
        stack[item] = rounded;
        stackSanitized = true;
      }
    }
  }

  if (stackSanitized) {
    await blob.setJSON(
      key,
      stack,
    );
  }

  let responseText: string;

  // ─────────────────────────────────────────
  // 조회
  // ─────────────────────────────────────────

  if (query === "") {
    responseText = formatStack(stack);
  } else {
    const parts = query.split(/\s+/);

    const command = parts[0];

    // ───────────────────────────────────────
    // 추가
    // ───────────────────────────────────────

    if (
      command === "추가"
    ) {
      const parsed = splitItemAndAmount(
        parts.slice(1),
      );

      if (!parsed.item) {
        responseText =
          "사용법 : !스택 추가 [항목] [숫자 (생략가능, 소수 가능)]";
      } else if (!parsed.valid) {
        responseText = "수량은 0보다 큰 숫자만 입력할 수 있습니다.";
      } else {
        const current = Number(
          stack[parsed.item] || 0,
        );

        stack[parsed.item] = roundAmount(
          Math.max(
            0,
            current +
              parsed.amount,
          ),
        );

        await blob.setJSON(
          key,
          stack,
        );

        await appendHistory(
          blob,
          channel,
          {
            time: new Date().toISOString(),

            action: "추가",

            item: parsed.item,

            amount: parsed.amount,

            count: stack[parsed.item],
          },
        );

        responseText = `${label(parsed.item)} ${stack[parsed.item]}`;
      }

      // ───────────────────────────────────────
      // 차감 / 빼기
      // ───────────────────────────────────────
    } else if (
      command === "차감" ||
      command === "빼기"
    ) {
      const parsed = splitItemAndAmount(
        parts.slice(1),
      );

      if (!parsed.item) {
        responseText =
          "사용법 : !스택 차감 (빼기) [항목] [숫자 (생략가능, 소수 가능)]";
      } else if (!parsed.valid) {
        responseText = "수량은 0보다 큰 숫자만 입력할 수 있습니다.";
      } else if (
        !(parsed.item in stack)
      ) {
        responseText = `${label(parsed.item)} 항목이 없습니다.`;
      } else {
        const current = Number(
          stack[parsed.item],
        );

        const next = roundAmount(
          current -
            parsed.amount,
        );

        if (next <= 0) {
          delete stack[parsed.item];

          await blob.setJSON(
            key,
            stack,
          );

          await appendHistory(
            blob,
            channel,
            {
              time: new Date().toISOString(),

              action: "차감",

              item: parsed.item,

              amount: parsed.amount,

              count: 0,
            },
          );

          responseText = `${label(parsed.item)} 0 이하가 되어 삭제했습니다.`;
        } else {
          stack[parsed.item] = next;

          await blob.setJSON(
            key,
            stack,
          );

          await appendHistory(
            blob,
            channel,
            {
              time: new Date().toISOString(),

              action: "차감",

              item: parsed.item,

              amount: parsed.amount,

              count: next,
            },
          );

          responseText = `${label(parsed.item)} ${next}`;
        }
      }

      // ───────────────────────────────────────
      // 삭제
      // ───────────────────────────────────────
    } else if (
      command === "삭제"
    ) {
      const item = parts
        .slice(1)
        .join(" ");

      if (!item) {
        responseText = "사용법 : !스택 삭제 [항목]";
      } else if (
        !(item in stack)
      ) {
        responseText = `${label(item)} 항목이 없습니다.`;
      } else {
        delete stack[item];

        await blob.setJSON(
          key,
          stack,
        );

        await appendHistory(
          blob,
          channel,
          {
            time: new Date().toISOString(),

            action: "삭제",

            item,
          },
        );

        responseText = `${label(item)} 삭제했습니다.`;
      }

      // ───────────────────────────────────────
      // 초기화
      // ───────────────────────────────────────
    } else if (
      command === "초기화"
    ) {
      await blob.delete(
        key,
      );

      await appendHistory(
        blob,
        channel,
        {
          time: new Date().toISOString(),

          action: "초기화",
        },
      );

      responseText = "스택을 초기화했습니다.";

      // ───────────────────────────────────────
      // History 초기화
      // ───────────────────────────────────────
    } else if (
      command === "기록초기화"
    ) {
      await blob.delete(
        `history_${channel}`,
      );

      responseText = "기록 (History) 을 초기화했습니다.";

      // ───────────────────────────────────────
      // 알 수 없는 명령
      // ───────────────────────────────────────
    } else {
      responseText =
        "알 수 없는 명령입니다. (추가/차감/삭제/초기화/기록초기화 지원)";
    }
  }

  return new Response(
    responseText,
    {
      headers: {
        "content-type": "text/plain; charset=utf-8",
      },
    },
  );
}