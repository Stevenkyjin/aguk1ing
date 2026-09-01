//Update. 2026-09-01. ver. 0.0.6.
/**
 * 사용법 (배포 후 나이트봇 명령어):
 * !스택 $(urlfetch https://aguking-stack.val.run/?ch=$(eval encodeURIComponent("$(channel)"))&q=$(querystring))
 * Timmer $(urlfetch https://aguking-stack.val.run/?ch=$(eval encodeURIComponent("$(channel)"))&q=)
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
 * 채널(ch)별로 따로 저장되므로 여러 방송 채널에서 같이 써도 데이터가 섞이지 않습니다.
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

// 채널 표시 이름 매핑: 왼쪽(ch 파라미터로 들어오는 실제 값) -> 오른쪽(화면에 보여줄 이름)
// 새 채널을 추가하고 싶으면 이 객체에 한 줄씩 추가하면 됩니다.
const CHANNEL_NAME_MAP: Record<string, string> = {
  "암본이수혁": "암본이수혁aguking",
};

// 자동 새로고침 주기(ms) - 공통 상수.
// 이 값 하나만 바꾸면 Monitor(/monitor), Admin(/admin), History(/history) 페이지의
// 자동 새로고침 주기와 체크박스 라벨 문구("N초마다 자동 새로고침")가 전부 함께 바뀝니다.
// 예) 60초로 바꾸려면 아래 값을 60000 으로 수정하세요.
const AUTO_REFRESH_INTERVAL_MS = 60000;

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

  .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; flex-wrap: wrap; gap: 8px; }
  h1 { font-size: 15px; font-weight: 600; letter-spacing: 0.02em; color: var(--dim); margin: 0; }
  h1 span { color: var(--accent); }
  .admin-link {
    font-size: 12px; color: var(--dim); text-decoration: none;
    border: 1px solid var(--line); border-radius: 999px; padding: 5px 12px;
    display: inline-flex; align-items: center; gap: 4px;
  }
  .admin-link:hover { color: var(--text); border-color: var(--accent); }

  .panel {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 16px;
    margin-bottom: 14px;
  }

  label { display: block; font-size: 12px; color: var(--dim); margin-bottom: 6px; }

  .row { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  input[type="text"] {
    flex: 1;
    min-width: 0;
    background: #0b0f0d;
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
    color: #08130d;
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
    background: transparent;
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
    <h1>Stack Monitoring <span>·</span> aguking-stack</h1>
    <a class="admin-link" href="/history">🕒 History</a>
    <a class="admin-link" href="/admin">⚙ Admin</a>
  </div>

  <div class="panel">
    <label for="ch">채널</label>
    <div class="row">
      <input id="ch" type="text" placeholder="ex)런던보안관">
      <button id="loadBtn">확인</button>
    </div>
    <div class="presets" id="presets"></div>

    <div class="toolbar">
      <label class="auto"><input type="checkbox" id="autoRefresh"> ${AUTO_REFRESH_INTERVAL_MS / 1000}초마다 자동 새로고침</label>
      <button class="ghost" id="refreshBtn">새로고침(수동)</button>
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
  .row { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  input[type="text"], input[type="number"], select {
    flex: 1; min-width: 0; background: #0b0f0d; border: 1px solid var(--line); border-radius: 6px;
    color: var(--text); padding: 9px 10px; font-family: inherit; font-size: 16px;
  }
  input:focus, select:focus { outline: none; border-color: var(--accent); }
  button {
    background: var(--accent); color: #08130d; border: n