// 2026.11.20 Ver. 2.4.28
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// admin_ui.ts — /admin 화면 렌더러 (관리자 전용: 스택 / 기록 / 공지 / Nightbot / 설정 탭, 로그아웃 버튼).
// 관리자 전용 조각은 ./admin_parts.ts 에 있다. 모든 파일은 같은 버전끼리 배포할 것.
import {
  AUTO_REFRESH_INTERVAL_MS,
  CLIENT_COMMON_JS,
  EMOJI_MAP,
  PRIMARY_CHANNEL,
} from "./ui.ts";
import { ADMIN_SIDE_JS, ADMIN_TABS_HTML } from "./admin_parts.ts";
import { ADMIN_POLICE_JS } from "./admin_police.ts";
import {
  ADMIN_API_JS,
  ADMIN_FOLD_JS,
  ADMIN_MAINTENANCE_JS,
  ADMIN_REGULARS_JS,
  ADMIN_SIDE_HTML,
  ADMIN_TELEGRAM_JS,
} from "./admin_panels.ts";
import { icon, THEME_CSS, THEME_JS, themeHead } from "./theme.ts";
import { ADMIN_CSS } from "./admin_style.ts";

// 로그인한 관리자에게만 내려준다. (로그인 확인은 main.ts)
// 관리 화면 틀(위쪽 채널 칸)과 스택 탭. 나머지 탭은 3단계에서 옮긴다.

export function renderAdminHtml(): string {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
${themeHead()}
<title>스택 관리</title>
<style>
${THEME_CSS}
${ADMIN_CSS}

</style>
</head>
<body>
${ADMIN_TABS_HTML}
<main class="app with-admin">
<header class="topbar">
  <div class="ch-combo">
    <input
      id="ch"
      class="ch-input"
      type="text"
      value="${PRIMARY_CHANNEL}"
      placeholder="채널 이름"
      autocomplete="off"
      role="combobox"
      aria-label="채널"
      aria-autocomplete="list"
      aria-expanded="false"
      aria-controls="chMenu"
    >
    <button id="chDropBtn" class="ch-drop" type="button" aria-label="채널 목록 열기" tabindex="-1">${icon("chevron-down")}</button>
    <ul id="chMenu" class="ch-menu" role="listbox" hidden></ul>
  </div>
  <button id="loadBtn" class="icon-btn" type="button" aria-label="다시 불러오기" title="다시 불러오기">${icon("refresh")}</button>
  <label class="auto-chip" title="${AUTO_REFRESH_INTERVAL_MS / 1000}초마다 자동으로 새로 불러오기">
    <input type="checkbox" id="autoRefresh"><span>${icon("clock")}${AUTO_REFRESH_INTERVAL_MS / 1000}초</span>
  </label>
</header>
<nav aria-label="관리자 도구"><a href="/admin/users">사용자 키 관리</a></nav>
<p class="status" id="status" role="status">불러오는 중...</p>

<div class="main-grid">
<section class="history" id="resultPanel" data-tab="history" hidden>
  <div class="page-head">
    <h1 class="page-title">기록</h1>
    <div class="head-btns">
      <button class="icon-btn" id="copyLinkBtn" type="button" aria-label="이 채널 기록 링크 복사" title="링크 복사">${icon("link")}</button>
      <button class="icon-btn" id="csvBtn" type="button" aria-label="지금 보이는 기록을 CSV로 저장" title="CSV 저장">${icon("download")}</button>
    </div>
  </div>
  <div class="card calendar collapsed" id="calendar">
    <div class="cal-head">
      <div class="cal-nav">
        <button class="icon-btn cal-arrow" id="calPrev" type="button" aria-label="이전 달">${icon("chevron-left")}</button>
        <span class="cal-month"><span id="calMonthLabel"></span><small id="calMonthTotal"></small></span>
        <button class="icon-btn cal-arrow" id="calNext" type="button" aria-label="다음 달">${icon("chevron-right")}</button>
      </div>
      <div class="cal-actions">
        <button class="btn btn-sm btn-quiet cal-all" id="calAll" type="button">모든 날</button>
        <button class="icon-btn cal-toggle" id="calToggle" type="button" aria-controls="calGrid" aria-expanded="false" aria-label="달력 펼치기" title="달력 펼치기">${icon("chevron-down")}</button>
      </div>
    </div>
    <div class="cal-grid" id="calGrid" hidden></div>
  </div>
  <div class="filters">
    <div class="select-wrap">
      <select id="source" class="field" aria-label="출처">
        <option value="all">모든 출처</option>
        <option value="nightbot">Nightbot</option>
        <option value="admin">관리자</option>
        <option value="api">API</option>
        <option value="toonation">투네이션</option>
        <option value="cron">매일 06시 초기화</option>
        <option value="youtube-auto">방송 시작 초기화</option>
        <option value="legacy">예전 기록</option>
      </select>
    </div>
    <div class="search">
      <input id="search" class="field" type="search" placeholder="항목 이름으로 찾기" autocomplete="off" aria-label="항목 이름으로 찾기">
      <button class="btn btn-quiet" id="clearFilters" type="button" hidden>필터 해제</button>
    </div>
  </div>
  <div class="chips" id="chips" role="group" aria-label="종류"></div>
  <div id="timeline"></div>
  <button class="btn btn-block" id="moreBtn" type="button" hidden>더 보기</button>
  <p class="footnote" id="footnote"></p>
</section>
${ADMIN_SIDE_HTML}
</div>
</main>

<footer style="text-align:center;padding:24px 12px;font-size:12px;opacity:0.65;border-top:1px solid rgba(127,127,127,0.15);margin-top:40px;">
  <p style="margin:0 0 4px 0;font-weight:600;">Copyright &copy; 2026 Stevenkyjin. All rights reserved.</p>
  <p style="margin:0;font-size:11px;">본 시스템 및 소스코드는 Stevenkyjin의 독점 자산으로 무단 복제&middot;수정&middot;배포가 엄격히 금지됩니다.</p>
</footer>

<div class="toast" id="toast" role="status" aria-live="polite" hidden>
  <div class="toast-title" id="toastTitle"></div>
  <div class="toast-body" id="toastBody"></div>
</div>

<script>
${THEME_JS}
const API = window.location.origin + "/";
const EMOJI = ${JSON.stringify(EMOJI_MAP)};
const PAGE_SIZE = 100;
const MAX_TALLIES = 8;
const HOUR_MS = 60 * 60 * 1000;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const ACTIONS = {
  "추가": { cls: "add", sign: "+" },
  "차감": { cls: "sub", sign: "−" },
  "삭제": { cls: "del", sign: "" },
  "초기화": { cls: "reset", sign: "" },
  "공지성공": { cls: "announce-ok", sign: "" },
  "공지실패": { cls: "announce-fail", sign: "" }
};
const SOURCES = {
  nightbot: { text: "Nightbot" },
  admin: { text: "관리자" },
  api: { text: "API" },
  toonation: { text: "투네이션" },
  cron: { text: "매일 06시 초기화" },
  "youtube-auto": { text: "방송 시작 초기화" },
  legacy: { text: "예전 기록" }
};
const FILTER_CHIPS = [
  { key: "all", name: "전체", cls: "all" },
  { key: "추가", name: "추가", cls: "add" },
  { key: "차감", name: "차감", cls: "sub" },
  { key: "삭제", name: "삭제", cls: "del" },
  { key: "초기화", name: "초기화", cls: "reset" },
  { key: "공지성공", name: "공지 성공", cls: "announce-ok" },
  { key: "공지실패", name: "공지 실패", cls: "announce-fail" }
];

const chInput = document.getElementById("ch");
const statusEl = document.getElementById("status");
${CLIENT_COMMON_JS}
const resultPanel = document.getElementById("resultPanel");
const calGrid = document.getElementById("calGrid");
const calMonthLabel = document.getElementById("calMonthLabel");
const calMonthTotal = document.getElementById("calMonthTotal");
const calPrev = document.getElementById("calPrev");
const calNext = document.getElementById("calNext");
const calAll = document.getElementById("calAll");
const sourceSel = document.getElementById("source");
const searchInput = document.getElementById("search");
const clearBtn = document.getElementById("clearFilters");
const chipsEl = document.getElementById("chips");
const timelineEl = document.getElementById("timeline");
const moreBtn = document.getElementById("moreBtn");
const footnoteEl = document.getElementById("footnote");
const calendarEl = document.getElementById("calendar");
const calToggle = document.getElementById("calToggle");
const autoRefreshEl = document.getElementById("autoRefresh");
const notifyToggle = document.getElementById("notifyToggle");
const soundToggle = document.getElementById("soundToggle");
const soundLabel = document.getElementById("soundLabel");
const toastEl = document.getElementById("toast");
const toastTitle = document.getElementById("toastTitle");
const toastBody = document.getElementById("toastBody");

function readPref(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

const state = {
  channel: "",
  entries: [],
  list: [],
  action: "all",
  period: "all",
  viewMonth: "",
  source: "all",
  query: "",
  limit: PAGE_SIZE,
  seen: null,
  fresh: new Set(),
  animateFresh: false,
  calendarCollapsed: readPref("stack-calendar") !== "open",
  etag: "",
  etagFor: ""
};

const notify = {
  enabled: false,
  sound: true,
  audio: null,
  unseen: 0,
  baseTitle: document.title,
  systemBlocked: false,
  swReg: null
};

function hasKey(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}
function kstDate(ms) {
  return new Date(ms + 9 * HOUR_MS);
}
function clockKST(ms) {
  if (!Number.isFinite(ms)) return "--:--:--";
  const d = kstDate(ms);
  return pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + ":" + pad2(d.getUTCSeconds());
}
function fullKST(ms) {
  if (!Number.isFinite(ms)) return "";
  const d = kstDate(ms);
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + " " + clockKST(ms);
}
function relTime(ms) {
  if (!Number.isFinite(ms)) return "";
  const min = Math.floor(Math.max(0, Date.now() - ms) / 60000);
  if (min < 1) return "방금";
  if (min < 60) return min + "분 전";
  const hour = Math.floor(min / 60);
  if (hour < 24) return hour + "시간 전";
  return Math.floor(hour / 24) + "일 전";
}
function dayKeyOf(ms) {
  return Number.isFinite(ms) ? new Date(ms + 3 * HOUR_MS).toISOString().slice(0, 10) : "unknown";
}
function dayName(key) {
  if (key === "unknown") return "날짜 없음";
  const d = new Date(key + "T00:00:00Z");
  return (d.getUTCMonth() + 1) + "월 " + d.getUTCDate() + "일 (" + WEEKDAYS[d.getUTCDay()] + ")";
}
function dayBadge(key) {
  if (key === dayKeyOf(Date.now())) return "오늘";
  if (key === dayKeyOf(Date.now() - 24 * HOUR_MS)) return "어제";
  return "";
}

function sourceKey(e) {
  return hasKey(SOURCES, e.source) ? e.source : "legacy";
}
function sourceLabel(e) {
  return SOURCES[sourceKey(e)].text;
}
function itemEmoji(item) {
  return hasKey(EMOJI, item) ? EMOJI[item] : "";
}
function itemLabel(item) {
  const emoji = itemEmoji(item);
  return emoji ? emoji + " " + item : item;
}
function entryKey(e) {
  return JSON.stringify([e.time, e.action, e.source || "", e.item || "", e.amount ?? null, e.count ?? null, e.note || "", e.error || ""]);
}
function normalizeQuery(value) {
  return String(value || "").normalize("NFC").trim().toLowerCase();
}
function prepare(raw) {
  return raw
    .filter(e => e && typeof e === "object")
    .map(e => {
      const ms = Date.parse(e.time);
      return Object.assign({}, e, { _ms: ms, _day: dayKeyOf(ms), _key: entryKey(e) });
    })
    .reverse()
    .sort((a, b) => (Number.isFinite(b._ms) ? b._ms : 0) - (Number.isFinite(a._ms) ? a._ms : 0));
}
function matchesSourceQuery(e) {
  if (state.source !== "all" && sourceKey(e) !== state.source) return false;
  if (state.query) {
    const text = normalizeQuery((e.item || "") + " " + (e.note || "") + " " + (e.error || "") + " " + e.action + " " + SOURCES[sourceKey(e)].text);
    if (!text.includes(state.query)) return false;
  }
  return true;
}
function filtersActive() {
  return state.action !== "all" || state.period !== "all" || state.source !== "all" || !!state.query;
}

function render() {
  const pool = state.entries.filter(matchesSourceQuery);

  const dayCounts = new Map();
  pool.forEach(e => {
    if (state.action !== "all" && e.action !== state.action) return;
    dayCounts.set(e._day, (dayCounts.get(e._day) || 0) + 1);
  });

  const base = state.period === "all" ? pool : pool.filter(e => e._day === state.period);
  const counts = { all: base.length, "추가": 0, "차감": 0, "삭제": 0, "초기화": 0, "공지성공": 0, "공지실패": 0 };
  base.forEach(e => {
    if (e.action !== "all" && hasKey(counts, e.action)) counts[e.action]++;
  });
  const list = state.action === "all" ? base : base.filter(e => e.action === state.action);
  state.list = list;

  renderCalendar(dayCounts);
  renderChips(counts);
  renderTimeline(list);
  clearBtn.hidden = !filtersActive();
  footnoteEl.textContent = list.length === state.entries.length
    ? "전체 " + state.entries.length + "건"
    : "전체 " + state.entries.length + "건 중 " + list.length + "건";
}

function renderChips(counts) {
  const focused = document.activeElement && document.activeElement.dataset
    ? document.activeElement.dataset.chip
    : null;
  chipsEl.replaceChildren();
  FILTER_CHIPS.forEach(chip => {
    const on = state.action === chip.key;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip " + chip.cls + (on ? " on" : "");
    btn.dataset.chip = chip.key;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = chip.name;
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = counts[chip.key].toLocaleString("ko-KR");
    btn.append(name, num);
    btn.onclick = () => {
      state.action = on && chip.key !== "all" ? "all" : chip.key;
      state.limit = PAGE_SIZE;
      render();
    };
    chipsEl.appendChild(btn);
    if (focused === chip.key) btn.focus();
  });
}

function renderTimeline(list) {
  timelineEl.replaceChildren();
  if (!list.length) {
    moreBtn.hidden = true;
    timelineEl.appendChild(buildEmpty());
    return;
  }

  const byDay = new Map();
  list.forEach(e => {
    if (!byDay.has(e._day)) byDay.set(e._day, []);
    byDay.get(e._day).push(e);
  });

  const shown = list.slice(0, state.limit);
  let currentDay = null;
  let entriesEl = null;
  shown.forEach(e => {
    if (e._day !== currentDay) {
      currentDay = e._day;
      const dayEntries = byDay.get(e._day);
      const dayEl = document.createElement("section");
      dayEl.className = "day";

      const head = document.createElement("div");
      head.className = "day-head";
      const title = document.createElement("span");
      title.className = "day-title";
      title.textContent = dayName(e._day);
      const badge = dayBadge(e._day);
      if (badge) {
        const b = document.createElement("span");
        b.className = "day-badge";
        b.textContent = badge;
        title.appendChild(b);
      }
      const count = document.createElement("span");
      count.className = "day-count";
      count.textContent = dayEntries.length + "건";
      head.append(title, count);
      dayEl.appendChild(head);

      renderTallies(dayEl, dayEntries);

      entriesEl = document.createElement("div");
      entriesEl.className = "card entries";
      dayEl.appendChild(entriesEl);
      timelineEl.appendChild(dayEl);
    }
    entriesEl.appendChild(buildEntry(e));
  });

  const rest = list.length - shown.length;
  moreBtn.hidden = rest <= 0;
  moreBtn.textContent = "더 보기 (" + rest + "건 남음)";
}

function renderTallies(container, entries) {
  const map = new Map();
  entries.forEach(e => {
    if (!e.item || typeof e.amount !== "number") return;
    if (e.action !== "추가" && e.action !== "차감") return;
    const t = map.get(e.item) || { item: e.item, add: 0, sub: 0 };
    if (e.action === "추가") t.add += e.amount;
    else t.sub += e.amount;
    map.set(e.item, t);
  });
  const tallies = Array.from(map.values()).sort((a, b) => (b.add + b.sub) - (a.add + a.sub));
  if (!tallies.length) return;

  const wrap = document.createElement("div");
  wrap.className = "tallies";
  tallies.slice(0, MAX_TALLIES).forEach(t => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "tally";
    chip.title = t.item + " 기록만 보기";
    const tile = itemTile(t.item);
    tile.classList.add("tile-sm");
    const name = document.createElement("span");
    name.textContent = t.item;
    chip.append(tile, name);
    if (t.add > 0) {
      const p = document.createElement("span");
      p.className = "p";
      p.textContent = "+" + formatCount(t.add);
      chip.appendChild(p);
    }
    if (t.sub > 0) {
      const m = document.createElement("span");
      m.className = "m";
      m.textContent = "−" + formatCount(t.sub);
      chip.appendChild(m);
    }
    chip.onclick = () => focusItem(t.item);
    wrap.appendChild(chip);
  });
  if (tallies.length > MAX_TALLIES) {
    const more = document.createElement("span");
    more.className = "tally more";
    more.textContent = "외 " + (tallies.length - MAX_TALLIES) + "개";
    wrap.appendChild(more);
  }
  container.appendChild(wrap);
}

// 기록 한 줄: [타일] 무엇이 얼마나 바뀌었는지 / 누가·언제 · 오른쪽에 시각과 바뀐 뒤 숫자
// 채팅에 실제로 나간 공지 문구 앞의 "📢 [공지] " 는 목록에서 빼고 보여준다. (타일로 이미 공지임을 표시)
const ANNOUNCE_PREFIX = "📢 [공지] ";
function stripAnnouncePrefix(text) {
  const t = String(text || "");
  return t.startsWith(ANNOUNCE_PREFIX) ? t.slice(ANNOUNCE_PREFIX.length) : t;
}
function entryTile(e) {
  if (e.item) return itemTile(e.item);
  const tile = document.createElement("span");
  const fail = e.action === "공지실패";
  tile.className = "tile" + (fail ? " h2" : "");
  if (!fail) tile.style.setProperty("--hue", "var(--c-text-3)");
  const name = fail ? "alert-triangle" : e.action === "초기화" ? "refresh" : "speakerphone";
  tile.innerHTML = svgIcon(name);
  return tile;
}
function buildEntry(e) {
  const meta = ACTIONS[e.action] || { cls: "", sign: "" };
  const isFresh = state.fresh.has(e._key);
  const row = document.createElement("div");
  row.className = "list-row entry " + meta.cls + (isFresh && state.animateFresh ? " fresh" : "");

  const main = document.createElement("div");
  main.className = "grow";
  const what = document.createElement("div");
  what.className = "entry-what";
  if (e.item) {
    const itemBtn = document.createElement("button");
    itemBtn.type = "button";
    itemBtn.className = "entry-name";
    itemBtn.title = "이 항목 기록만 보기";
    itemBtn.textContent = String(e.item);
    itemBtn.onclick = () => focusItem(String(e.item));
    what.appendChild(itemBtn);
    if (typeof e.amount === "number" && meta.sign) {
      const amt = document.createElement("span");
      amt.className = "amt " + (e.action === "추가" ? "plus" : "minus");
      amt.textContent = meta.sign + formatCount(e.amount);
      what.appendChild(amt);
    } else {
      const tag = document.createElement("span");
      tag.className = "entry-tag";
      tag.textContent = String(e.action || "");
      what.appendChild(tag);
    }
  } else if (e.action === "초기화") {
    const tag = document.createElement("span");
    tag.className = "entry-text";
    tag.textContent = "스택을 모두 비웠어요";
    what.appendChild(tag);
  } else {
    const tag = document.createElement("span");
    tag.className = "entry-tag";
    tag.textContent = e.action === "공지실패" ? "공지 실패" : e.action === "공지성공" ? "공지" : String(e.action || "");
    what.appendChild(tag);
    if (e.note) {
      const text = document.createElement("span");
      text.className = "entry-text";
      text.textContent = stripAnnouncePrefix(e.note);
      what.appendChild(text);
    }
  }

  const metaLine = document.createElement("div");
  metaLine.className = "entry-meta";
  // 자동 초기화는 작성자 이름이 출처와 같은 말이라 한 번만 쓴다.
  const actor = e.actor && sourceKey(e) !== "cron" ? String(e.actor) : "";
  metaLine.textContent = [sourceLabel(e), actor, relTime(e._ms)].filter(Boolean).join(" · ");
  if (isFresh) {
    const tag = document.createElement("span");
    tag.className = "new-tag";
    tag.textContent = "새 기록";
    metaLine.appendChild(tag);
  }
  main.append(what, metaLine);
  if (e.note && e.item) {
    const noteLine = document.createElement("div");
    noteLine.className = "entry-note";
    noteLine.textContent = String(e.note);
    main.appendChild(noteLine);
  }
  if (e.error) {
    const errorLine = document.createElement("div");
    errorLine.className = "entry-error";
    errorLine.textContent = String(e.error);
    main.appendChild(errorLine);
  }

  const side = document.createElement("div");
  side.className = "entry-side";
  const when = document.createElement("time");
  when.className = "entry-time";
  when.textContent = clockKST(e._ms);
  if (Number.isFinite(e._ms)) {
    when.dateTime = new Date(e._ms).toISOString();
    when.title = fullKST(e._ms) + " KST";
  }
  side.appendChild(when);
  if (typeof e.count === "number") {
    const after = document.createElement("span");
    after.className = "entry-count";
    after.textContent = "→ " + formatCount(e.count);
    after.title = "바뀐 뒤 숫자";
    side.appendChild(after);
  }

  row.append(entryTile(e), main, side);
  return row;
}

function buildEmpty() {
  const box = document.createElement("div");
  box.className = "empty";
  const msg = document.createElement("div");
  if (!state.entries.length) {
    msg.textContent = "아직 기록이 없어요. 스택이 바뀌면 여기에 쌓여요.";
    box.appendChild(msg);
  } else {
    msg.textContent = "조건에 맞는 기록이 없어요.";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-sm";
    btn.textContent = "필터 해제";
    btn.onclick = resetFilters;
    box.append(msg, btn);
  }
  return box;
}

function monthOf(dayKey) {
  return dayKey.slice(0, 7);
}
function shiftMonth(ym, delta) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}
function latestMonth() {
  const latest = state.entries.find(e => e._day !== "unknown");
  return monthOf(latest ? latest._day : dayKeyOf(Date.now()));
}
function monthRange() {
  let min = monthOf(dayKeyOf(Date.now()));
  let max = min;
  state.entries.forEach(e => {
    if (e._day === "unknown") return;
    const ym = monthOf(e._day);
    if (ym < min) min = ym;
    if (ym > max) max = ym;
  });
  return { min, max };
}

function renderCalendar(dayCounts) {
  const range = monthRange();
  if (!state.viewMonth || state.viewMonth > range.max) state.viewMonth = range.max;
  if (state.viewMonth < range.min) state.viewMonth = range.min;

  const ym = state.viewMonth;
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const todayKey = dayKeyOf(Date.now());

  let monthTotal = 0;
  dayCounts.forEach((n, key) => {
    if (monthOf(key) === ym) monthTotal += n;
  });
  const collapsed = state.calendarCollapsed;
  if (collapsed && state.period !== "all") {
    const badge = dayBadge(state.period);
    calMonthLabel.textContent = dayName(state.period) + (badge ? " " + badge : "");
    calMonthTotal.textContent = (dayCounts.get(state.period) || 0) + "건";
  } else {
    calMonthLabel.textContent = y + "년 " + m + "월";
    calMonthTotal.textContent = monthTotal + "건";
  }
  calPrev.disabled = ym <= range.min;
  calNext.disabled = ym >= range.max;
  calAll.classList.toggle("on", state.period === "all");
  calAll.setAttribute("aria-pressed", state.period === "all" ? "true" : "false");

  calendarEl.classList.toggle("collapsed", collapsed);
  calGrid.hidden = collapsed;
  calToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
  calToggle.setAttribute("aria-label", collapsed ? "달력 펼치기" : "달력 접기");
  calToggle.title = collapsed ? "달력 펼치기" : "달력 접기";
  if (collapsed) {
    calGrid.replaceChildren();
    return;
  }

  const focusedDay = document.activeElement && document.activeElement.dataset
    ? document.activeElement.dataset.day
    : null;
  calGrid.replaceChildren();

  WEEKDAYS.forEach((w, i) => {
    const el = document.createElement("span");
    el.className = "cal-wd" + (i === 0 ? " sun" : i === 6 ? " sat" : "");
    el.textContent = w;
    calGrid.appendChild(el);
  });
  for (let i = 0; i < firstWeekday; i++) {
    const blank = document.createElement("span");
    blank.setAttribute("aria-hidden", "true");
    calGrid.appendChild(blank);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const key = ym + "-" + pad2(d);
    const n = dayCounts.get(key) || 0;
    const selected = state.period === key;
    const isToday = key === todayKey;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cal-day" + (n ? " has" : "") + (isToday ? " today" : "") + (selected ? " on" : "");
    btn.dataset.day = key;
    btn.disabled = !n && !selected;
    btn.setAttribute("aria-pressed", selected ? "true" : "false");
    btn.setAttribute(
      "aria-label",
      m + "월 " + d + "일 " + WEEKDAYS[(firstWeekday + d - 1) % 7] + "요일, 기록 " + n + "건" + (isToday ? ", 오늘" : "")
    );

    const num = document.createElement("span");
    num.className = "d";
    num.textContent = String(d);
    const cnt = document.createElement("span");
    cnt.className = "c";
    cnt.textContent = n ? String(n) : "";
    btn.append(num, cnt);

    btn.onclick = () => {
      state.period = selected ? "all" : key;
      state.limit = PAGE_SIZE;
      render();
    };
    calGrid.appendChild(btn);
    if (focusedDay === key && !btn.disabled) btn.focus();
  }
}

function focusItem(item) {
  searchInput.value = item;
  state.query = normalizeQuery(item);
  state.limit = PAGE_SIZE;
  render();
  if (typeof resultPanel.scrollIntoView === "function" && resultPanel.getBoundingClientRect().top < 0) {
    resultPanel.scrollIntoView({ block: "start" });
  }
}

function resetFilters() {
  state.action = "all";
  state.period = "all";
  state.source = "all";
  state.query = "";
  state.limit = PAGE_SIZE;
  sourceSel.value = "all";
  searchInput.value = "";
  render();
}

let loadAdmin = null;
let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  const ch = chInput.value.trim();
  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }
  chRemember(ch);
  await loadHistory(ch, seq);
  if (seq !== loadSeq || ch !== chInput.value.trim()) return;
  if (loadAdmin) await loadAdmin(ch, seq);
}
async function loadHistory(ch, seq) {
  setStatus("불러오는 중...");
  try {
    const data = await fetchHistory(ch);
    if (seq !== loadSeq || ch !== chInput.value.trim()) return;
    if (data === null) {
      state.fresh = new Set();
      render();
      setStatus("정상적으로 불러왔습니다. (" + clockKST(Date.now()) + " 기준, 새 기록 없음)");
      return;
    }
    const channel = String(data.channel || ch);
    const entries = prepare(Array.isArray(data.history) ? data.history : []);

    state.fresh = new Set();
    const isNewChannel = channel !== state.channel || !state.seen;
    if (!isNewChannel) {
      entries.forEach(e => {
        if (!state.seen.has(e._key)) state.fresh.add(e._key);
      });
    } else {
      state.period = "all";
      state.limit = PAGE_SIZE;
    }
    state.seen = new Set(entries.map(e => e._key));
    state.channel = channel;
    state.entries = entries;
    if (state.period !== "all" && !entries.some(e => e._day === state.period)) {
      state.period = "all";
    }
    if (isNewChannel) state.viewMonth = latestMonth();

    syncUrl(ch);
    resultPanel.hidden = false;
    state.animateFresh = true;
    render();
    state.animateFresh = false;
    if (state.fresh.size) {
      notifyNewEntries(entries.filter(e => state.fresh.has(e._key)));
    }

    setStatus(
      "정상적으로 불러왔습니다. (" + clockKST(Date.now()) + " 기준" +
      (state.fresh.size ? ", 새 기록 " + state.fresh.size + "건" : "") + ")"
    );
  } catch (e) {
    if (seq !== loadSeq) return;
    setStatus("History 불러오기 실패: " + errorMessage(e), true);
  }
}

async function fetchHistory(ch) {
  const headers = {};
  if (state.etag && state.etagFor === ch) headers["If-None-Match"] = state.etag;
  const res = await fetch(API + "api/history?ch=" + encodeURIComponent(ch), {
    cache: "no-store",
    credentials: "same-origin",
    headers
  });
  if (res.status === 304 && state.seen) return null;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok || !data || data.ok === false) {
    const detail = data && (data.message || data.error);
    throw new Error(detail || ("HTTP " + res.status));
  }
  state.etag = res.headers.get("etag") || "";
  state.etagFor = ch;
  return data;
}

function syncUrl(ch) {
  try {
    window.history.replaceState(null, "", "/admin?ch=" + encodeURIComponent(ch));
  } catch {}
}

async function copyLink() {
  const ch = chInput.value.trim();
  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }
  const link = window.location.origin + "/admin?ch=" + encodeURIComponent(ch);
  try {
    await navigator.clipboard.writeText(link);
    setStatus("링크를 복사했습니다.\\n" + link);
  } catch {
    uiSheet({ title: "링크를 복사하지 못했어요", text: "아래 주소를 길게 눌러 복사하세요.\\n" + link });
  }
}

function csvCell(value) {
  let s = value === undefined || value === null ? "" : String(value);
  // 수식으로 실행되지 않게. 탭·CR 도 포함하고, 숫자(-3 등)는 그대로 둔다. (1.3.0)
  if (typeof value === "string" && /^[=+\\-@\\t\\r]/.test(s) && !/^[+-]?\\d+(?:\\.\\d+)?$/.test(s)) s = "'" + s;
  return /[",\\r\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function downloadCsv() {
  const list = state.list;
  if (!list.length) {
    setStatus("저장할 기록이 없습니다.", true);
    return;
  }
  const rows = [["시간(KST)", "날짜(06시 기준)", "동작", "출처", "작성자", "항목", "수량", "누적", "메모", "오류"]];
  list.forEach(e => {
    rows.push([
      fullKST(e._ms) || e.time,
      e._day,
      e.action,
      SOURCES[sourceKey(e)].text,
      e.actor,
      e.item,
      e.amount,
      e.count,
      e.note,
      e.error
    ]);
  });
  const csv = "\\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\\r\\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "stack-history_" + state.channel.replace(/[^0-9A-Za-z가-힣_-]/g, "_") + "_" + dayKeyOf(Date.now()) + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus("CSV로 " + list.length + "건을 저장했습니다.");
}

function unlockAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return Promise.resolve();
    if (!notify.audio) notify.audio = new AudioCtx();
    if (notify.audio.state === "suspended") return notify.audio.resume().catch(() => {});
  } catch {}
  return Promise.resolve();
}

function playChime() {
  const ctx = notify.audio;
  if (!ctx || ctx.state !== "running") return;
  const t0 = ctx.currentTime;
  [880, 1318.5].forEach((freq, i) => {
    const start = t0 + i * 0.13;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.35);
  });
}

let toastTimer = null;
function showToast(title, lines) {
  toastTitle.textContent = title;
  toastBody.textContent = lines.join("\\n");
  toastEl.hidden = false;
  toastEl.classList.remove("show");
  void toastEl.offsetWidth;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 6000);
}
function hideToast() {
  toastEl.hidden = true;
  toastEl.classList.remove("show");
}

function describeEntry(e) {
  const meta = ACTIONS[e.action] || { sign: "" };
  if ((e.action === "공지성공" || e.action === "공지실패") && e.note) {
    return e.action + ": " + String(e.note);
  }
  if (!e.item) return e.action === "초기화" ? "초기화: 모든 스택을 비웠습니다" : String(e.action || "");
  let text = e.action + " " + itemLabel(String(e.item));
  if (typeof e.amount === "number" && meta.sign) text += " " + meta.sign + formatCount(e.amount);
  if (typeof e.count === "number") text += " (누적 " + formatCount(e.count) + ")";
  return text;
}

async function ensureServiceWorker() {
  if (notify.swReg || !("serviceWorker" in navigator)) return notify.swReg;
  try {
    notify.swReg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    notify.swReg = null;
  }
  return notify.swReg;
}

function sendSystemNotification(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options = { body, tag: "stack-history", renotify: true, data: { url: "/admin?ch=" + encodeURIComponent(state.channel) } };

  if (notify.swReg) {
    notify.swReg.showNotification(title, options).catch(() => {
      notify.swReg = null;
    });
    return;
  }
  if (notify.systemBlocked) return;
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    notify.systemBlocked = true;
  }
}

function notifyNewEntries(newEntries) {
  if (!newEntries.length) return;

  if (document.hidden) {
    notify.unseen += newEntries.length;
    document.title = "(" + notify.unseen + ") " + notify.baseTitle;
  }
  if (!notify.enabled) return;

  const title = "🔔 새 기록 " + newEntries.length + "건";
  const lines = newEntries.slice(0, 3).map(describeEntry);
  if (newEntries.length > 3) lines.push("외 " + (newEntries.length - 3) + "건");

  showToast(title, lines);
  if (notify.sound) playChime();
  if (document.hidden) {
    sendSystemNotification(title + " (" + state.channel + ")", lines.join("\\n"));
  } else if (navigator.vibrate) {
    try {
      navigator.vibrate(80);
    } catch {}
  }
}

async function setNotifyEnabled(on, fromUser) {
  notify.enabled = on;
  notifyToggle.checked = on;
  soundToggle.disabled = !on;
  soundLabel.classList.toggle("off", !on);
  if (fromUser) writePref("stack-notify", on ? "on" : "off");

  if (!on) {
    if (fromUser) setStatus("새 기록 알림을 껐습니다.");
    return;
  }

  const turnedOnRefresh = !autoRefreshEl.checked;
  if (turnedOnRefresh) {
    autoRefreshEl.checked = true;
    autoRefreshEl.dispatchEvent(new Event("change"));
  }
  if ("Notification" in window && Notification.permission === "granted") {
    await ensureServiceWorker();
  }
  if (!fromUser) return;

  const audioReady = unlockAudio();
  const lines = ["새 기록 알림을 켰습니다." + (turnedOnRefresh ? " 자동 새로고침도 함께 켰어요." : "")];
  if (!("Notification" in window)) {
    lines.push("이 브라우저는 시스템 알림을 지원하지 않아서 화면 알림과 소리로 알려드려요.");
  } else {
    if (Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {}
    }
    if (Notification.permission === "granted") await ensureServiceWorker();
    lines.push(
      Notification.permission === "granted"
        ? "다른 탭을 보고 있을 때는 브라우저 알림으로도 알려드려요."
        : "브라우저 알림이 허용되지 않아서 화면 알림과 소리로 알려드려요."
    );
  }
  setStatus(lines.join("\\n"));
  showToast("🔔 알림을 켰어요", ["새 기록이 들어오면 여기에 표시돼요."]);
  await Promise.race([audioReady, new Promise(r => setTimeout(r, 400))]);
  if (notify.sound) playChime();
}

function restoreNotifySettings() {
  notify.sound = readPref("stack-sound") !== "off";
  soundToggle.checked = notify.sound;
  setNotifyEnabled(readPref("stack-notify") === "on", false);
}

calPrev.onclick = () => {
  state.viewMonth = shiftMonth(state.viewMonth, -1);
  render();
};
calNext.onclick = () => {
  state.viewMonth = shiftMonth(state.viewMonth, 1);
  render();
};
calToggle.onclick = () => {
  state.calendarCollapsed = !state.calendarCollapsed;
  writePref("stack-calendar", state.calendarCollapsed ? "closed" : "open");
  render();
};
notifyToggle.onchange = () => setNotifyEnabled(notifyToggle.checked, true);
soundToggle.onchange = () => {
  notify.sound = soundToggle.checked;
  writePref("stack-sound", notify.sound ? "on" : "off");
  if (notify.sound) unlockAudio().then(playChime);
};
autoRefreshEl.addEventListener("change", () => {
  if (!autoRefreshEl.checked && notify.enabled) {
    setStatus("자동 새로고침이 꺼져 있으면 새 기록 알림도 오지 않아요.");
  }
});
toastEl.onclick = hideToast;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && notify.unseen) {
    notify.unseen = 0;
    document.title = notify.baseTitle;
  }
});
["pointerdown", "keydown"].forEach(type => {
  document.addEventListener(type, () => {
    if (notify.enabled && notify.sound) unlockAudio();
  }, { passive: true });
});
calAll.onclick = () => {
  if (state.period === "all") return;
  state.period = "all";
  state.limit = PAGE_SIZE;
  render();
};
sourceSel.onchange = () => {
  state.source = sourceSel.value;
  state.limit = PAGE_SIZE;
  render();
};
searchInput.addEventListener("input", () => {
  state.query = normalizeQuery(searchInput.value);
  state.limit = PAGE_SIZE;
  render();
});
clearBtn.onclick = resetFilters;
moreBtn.onclick = () => {
  state.limit += PAGE_SIZE;
  render();
};
document.getElementById("copyLinkBtn").onclick = copyLink;
document.getElementById("csvBtn").onclick = downloadCsv;

// ── 채널 입력칸: 직접 입력 + 드롭다운 ──
// 최근 조회한 채널(이 브라우저)과, 관리자라면 서버에 설정·기록이 있는 채널을 보여준다.
const chMenu = document.getElementById("chMenu");
const chDropBtn = document.getElementById("chDropBtn");
const CH_RECENT_KEY = "stack-recent-channels";
let chServerList = [];
let chOptions = [];
let chActive = -1;
let chShowAll = false;

function chEsc(v) { return escHtml(v); }
function chRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(CH_RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter(x => typeof x === "string" && x).slice(0, 8) : [];
  } catch (e) { return []; }
}
function chRemember(name) {
  try {
    const list = [name].concat(chRecent().filter(x => x !== name)).slice(0, 8);
    localStorage.setItem(CH_RECENT_KEY, JSON.stringify(list));
  } catch (e) {}
}
async function loadChannelOptions() {
  try {
    const r = await fetch(API + "admin/channels", { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    chServerList = Array.isArray(d.channels) ? d.channels : [];
    if (!chMenu.hidden) chRender();
  } catch (e) {}
}
function chTags(c) {
  if (!c) return "";
  const t = [];
  if (c.primary) t.push("기본");
  if (c.key) t.push("🔑");
  if (c.autoReset) t.push("⏰");
  if (c.maintenance) t.push("🔧");
  return t.join(" ");
}
function chBuild() {
  const q = chShowAll ? "" : chInput.value.trim().toLowerCase();
  const seen = new Set();
  const items = [];
  const push = (name, group) => {
    if (seen.has(name) || (q && name.toLowerCase().indexOf(q) < 0)) return;
    seen.add(name);
    items.push({ name, group, tags: chTags(chServerList.find(c => c.name === name)) });
  };
  chRecent().forEach(n => push(n, "최근 조회"));
  chServerList.forEach(c => push(c.name, "등록된 채널"));
  return items;
}
function chRender() {
  chOptions = chBuild();
  if (!chOptions.length) {
    chMenu.innerHTML = '<li class="empty">' + (chInput.value.trim() && !chShowAll
      ? "목록에 없는 채널입니다. 확인을 누르면 이 이름으로 조회합니다."
      : "아직 조회한 채널이 없습니다.") + "</li>";
    return;
  }
  let html = "";
  let group = "";
  chOptions.forEach((o, i) => {
    if (o.group !== group) {
      group = o.group;
      html += '<li class="group" aria-hidden="true">' + group + "</li>";
    }
    html += '<li role="option" data-i="' + i + '" aria-selected="' + (i === chActive) + '">' +
      "<span>" + chEsc(o.name) + '</span><span class="tags">' + o.tags + "</span></li>";
  });
  chMenu.innerHTML = html;
  const active = chMenu.querySelector('[aria-selected="true"]');
  if (active) active.scrollIntoView({ block: "nearest" });
}
function chOpen(all) {
  chShowAll = !!all;
  chActive = -1;
  chRender();
  chMenu.hidden = false;
  chInput.setAttribute("aria-expanded", "true");
  loadChannelOptions();
}
function chClose() {
  if (!chMenu) return;
  chMenu.hidden = true;
  chInput.setAttribute("aria-expanded", "false");
  chActive = -1;
}
function chPick(i) {
  const o = chOptions[i];
  if (!o) return;
  chInput.value = o.name;
  chClose();
  load();
}
chInput.addEventListener("focus", () => chOpen(true));
chInput.addEventListener("click", () => { if (chMenu.hidden) chOpen(true); });
chInput.addEventListener("input", () => {
  chShowAll = false;
  chActive = -1;
  chRender();
  chMenu.hidden = false;
  chInput.setAttribute("aria-expanded", "true");
});
chInput.addEventListener("blur", () => setTimeout(chClose, 120));
chInput.addEventListener("keydown", e => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (chMenu.hidden) { chOpen(true); return; }
    if (!chOptions.length) return;
    chActive = e.key === "ArrowDown"
      ? (chActive + 1) % chOptions.length
      : (chActive <= 0 ? chOptions.length - 1 : chActive - 1);
    chRender();
  } else if (e.key === "Enter" && !chMenu.hidden && chActive >= 0) {
    // 목록에서 고른 채널로 조회한다. (아래 기본 Enter 조회는 막는다)
    e.preventDefault();
    e.stopImmediatePropagation();
    chPick(chActive);
  } else if (e.key === "Enter" || e.key === "Escape") {
    chClose();
  }
});
chDropBtn.addEventListener("mousedown", e => e.preventDefault());
chDropBtn.addEventListener("click", () => {
  if (!chMenu.hidden) { chClose(); return; }
  chInput.focus();
  chOpen(true);
});
chMenu.addEventListener("mousedown", e => e.preventDefault());
chMenu.addEventListener("click", e => {
  const li = e.target.closest("[data-i]");
  if (li) chPick(Number(li.dataset.i));
});

const initialChannel = new URLSearchParams(window.location.search).get("ch");
if (initialChannel) chInput.value = initialChannel;
if (new URLSearchParams(window.location.search).has("loggedout")) {
  // 이 화면은 로그인한 관리자에게만 내려오므로, 여기서 ?loggedout 이 보이면 로그아웃이 안 된 것이다.
  showToast("⚠️ 로그아웃되지 않았습니다", [
    "이 브라우저는 로그인 정보를 지우지 못했습니다.",
    "브라우저 창을 모두 닫았다가 다시 열어주세요."
  ]);
}

${ADMIN_MAINTENANCE_JS}
${ADMIN_REGULARS_JS}
${ADMIN_FOLD_JS}
${ADMIN_POLICE_JS}
${ADMIN_SIDE_JS}
${ADMIN_TELEGRAM_JS}
${ADMIN_API_JS}
bindCommonControls(load);
restoreNotifySettings();
load();
</script>
</body>
</html>`;
}
