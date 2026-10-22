/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.22 Ver. 1.9.10
// excel_ui.ts — 게스트 후원 엑셀 관리 화면. (excel.ts 가 80,000자 제한을 넘지 않도록 분리)
//
// 스택 관리 화면과 같은 디자인(./theme.ts)과 같은 틀을 쓴다.
//   폰 : 아래 탭 바 (현재 / 게스트별 / 일자별 / 기록 / 스택으로)
//   PC : 왼쪽 메뉴 (위 네 개 + 스택 관리 · 방송 화면 바로가기)
// 화면은 비어 있는 틀만 서버에서 그리고, 데이터는 /admin/api/stats 등에서 받아 브라우저가 채운다.
// 확인·입력은 브라우저 기본 창 대신 아래에서 올라오는 시트(uiSheet)로 받는다.
import { icon, THEME_CSS, THEME_JS, themeHead } from "./theme.ts";

// 스택 관리 화면 주소. 엑셀은 다른 주소(aguking-excel)에서 돌아서 절대 주소로 링크한다.
const STACK_ORIGIN = "https://aguking-stack.val.run";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// <script> 안에 넣을 JSON. </script> 로 끊기지 않게 < 를 이스케이프한다.
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

const EXCEL_CSS = `
.topbar { display:flex; align-items:center; gap:6px; min-height:60px; }
.ch-form { flex:1; min-width:0; display:flex; }
.ch-input {
  flex:1; min-width:0; height:42px; padding:0 16px; border:0; border-radius:99px;
  background:var(--c-card); color:var(--c-text); font-size:15px; font-weight:700;
}
.ch-input:focus { outline:2px solid var(--c-accent); }
.auto-chip { position:relative; flex:none; cursor:pointer; }
.auto-chip input { position:absolute; opacity:0; width:1px; height:1px; }
.auto-chip span { display:inline-flex; align-items:center; gap:5px; height:42px; padding:0 13px; border-radius:99px; background:var(--c-card); color:var(--c-text-3); font-size:13px; font-weight:700; }
.auto-chip input:checked + span { background:var(--c-accent-soft); color:var(--c-accent); }
.auto-chip input:focus-visible + span { outline:2px solid var(--c-accent); outline-offset:2px; }
.page-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:10px 4px 12px; }
.page-title { margin:0; font-size:27px; line-height:1.25; font-weight:800; letter-spacing:-.03em; }
.periods { display:flex; gap:6px; overflow-x:auto; padding:2px 0; scrollbar-width:none; }
.periods::-webkit-scrollbar { display:none; }
.range { margin:8px 4px 12px; font-size:13px; color:var(--c-text-2); }
.range strong { color:var(--c-text); }
.metrics { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; margin-bottom:12px; }
.metric { padding:14px 16px; border-radius:16px; background:var(--c-card); }
.metric .k { font-size:13px; font-weight:600; color:var(--c-text-2); }
.metric .v { margin:2px 0 1px; font-size:22px; font-weight:800; letter-spacing:-.02em; }
.metric .c { font-size:12px; color:var(--c-text-3); }
.plus { color:var(--c-go); } .minus { color:var(--c-danger); }
[data-theme="light"] .plus { color:var(--h4); }
.action-bar { display:flex; align-items:center; min-height:56px; margin-bottom:12px; border-radius:16px; background:var(--c-accent); color:var(--c-on-accent); overflow:hidden; }
.action-bar button { flex:1; align-self:stretch; display:flex; align-items:center; justify-content:center; gap:8px; border:0; background:transparent; color:inherit; font-size:15px; font-weight:800; }
.action-bar button:hover { background:rgba(255,255,255,.12); }
.avatar {
  width:38px; height:38px; flex:none; display:grid; place-items:center; border:0; border-radius:12px;
  background:var(--c-btn); font-size:19px; line-height:1;
}
button.avatar:hover { background:var(--c-btn-hover); }
.row-name { flex:1; min-width:0; padding:0; border:0; background:none; color:var(--c-text); font-size:16px; font-weight:700; text-align:left; overflow-wrap:anywhere; }
.row-name:hover { text-decoration:underline; text-underline-offset:4px; }
.row-sub { margin-top:2px; font-size:12px; color:var(--c-text-2); }
.grow { flex:1; min-width:0; }
.amount { flex:none; min-height:40px; padding:0 8px; border:0; border-radius:10px; background:transparent; color:var(--c-text); font-size:18px; font-weight:800; }
button.amount:hover { background:var(--c-btn); }
.rank { width:22px; flex:none; text-align:center; font-size:14px; font-weight:800; color:var(--c-text-3); }
.rank.top { color:var(--c-accent); }
.bar { height:6px; margin-top:6px; border-radius:99px; background:var(--c-btn); overflow:hidden; }
.bar i { display:block; height:100%; border-radius:99px; background:var(--c-accent); }
.card-foot { display:flex; justify-content:flex-end; margin-top:6px; }
.card-foot.split { justify-content:space-between; align-items:center; gap:10px; }
.auto-reset { display:flex; align-items:center; gap:8px; font-size:14px; color:var(--c-text-2); cursor:pointer; }
.current-note { margin:-2px 0 8px; font-size:13px; color:var(--c-text-3); }
.day-row { width:100%; border:0; background:none; color:inherit; font:inherit; text-align:left; cursor:pointer; }
.list-row.day-row + .list-row.day-row { border-top:1px solid var(--c-line); }
.day-row:hover .day-name { text-decoration:underline; text-underline-offset:4px; }
.day-name { font-size:15px; font-weight:700; }
.empty-note { margin:6px 0; font-size:14px; color:var(--c-text-2); }
.chart { display:flex; align-items:flex-end; gap:3px; height:170px; padding:6px 14px 0; overflow-x:auto; scrollbar-width:thin; }
.col { flex:1 1 0; min-width:7px; height:100%; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; gap:4px; padding:0; border:0; background:none; cursor:pointer; }
.col i { display:block; width:100%; min-height:0; border-radius:6px 6px 3px 3px; background:var(--c-btn); }
.col.has i { background:color-mix(in srgb, var(--c-accent) 70%, var(--c-card)); }
.col[aria-pressed="true"] i, .col.has:hover i { background:var(--c-accent); }
.col em { min-height:14px; font-size:11px; font-style:normal; color:var(--c-text-3); white-space:nowrap; }
.chart-foot { display:flex; justify-content:space-between; gap:8px; margin-top:10px; font-size:12px; color:var(--c-text-2); }
.log-row { align-items:flex-start; }
.log-row .tile { margin-top:2px; }
.log-what { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; font-size:15px; font-weight:700; }
.log-memo { margin-top:3px; font-size:12px; color:var(--c-text-3); overflow-wrap:anywhere; }
.log-row.undone .log-what { color:var(--c-text-3); text-decoration:line-through; }
.log-side { flex:none; display:flex; flex-direction:column; align-items:flex-end; gap:4px; }
.log-tag { font-size:12px; color:var(--c-text-3); }
.search-row { display:flex; gap:8px; margin-bottom:6px; }
.search-row .field { flex:1; }
.mini { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px; margin-bottom:12px; }
.mini div { padding:10px; border-radius:12px; background:var(--c-field); }
.mini span { display:block; font-size:11px; color:var(--c-text-2); }
.mini b { font-size:16px; font-weight:800; }
.sheet-list .list-row { min-height:48px; }
.form-grid { display:grid; gap:12px; }
.form-grid .field-label { margin-bottom:6px; }
.date-row { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.emoji-preview { display:flex; align-items:center; gap:12px; margin-bottom:12px; }
.emoji-preview .avatar { width:52px; height:52px; font-size:28px; }
.toast .toast-title:empty { display:none; }
@media (min-width:640px) { .metrics { grid-template-columns:repeat(4, minmax(0, 1fr)); } }
@media (max-width:360px) { .metric .v { font-size:19px; } }
`;

const SCRIPT = String.raw`
(function () {
  const CFG = JSON.parse(document.getElementById("cfg").textContent);
  const CH = CFG.channel, EMOJIS = CFG.emojis;
  const API = "/admin/api/";
  const PERIODS = [["오늘","오늘"],["어제","어제"],["이번주","이번 주"],["지난주","지난주"],["이번달","이번 달"],["지난달","지난달"],["정산이후","정산 이후"],["전체","전체"]];
  const KIND = {
    "추가": { hue: 4, icon: "plus" }, "차감": { hue: 2, icon: "minus" }, "삭제": { hue: 2, icon: "trash" },
    "초기화": { hue: 2, icon: "refresh" }, "이전누적": { hue: -1, icon: "history" }, "이름변경": { hue: -1, icon: "pencil" }
  };
  const SOURCE_LABEL = { nightbot: "Nightbot", admin: "관리자", migration: "이전 합계", auto: "자동" };

  const $ = id => document.getElementById(id);
  const esc = escHtml; // theme.ts THEME_JS
  const fmt = n => (Math.round((Number(n) || 0) * 1e6) / 1e6).toLocaleString("ko-KR", { maximumFractionDigits: 6 });
  const signed = n => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n));
  const shortDay = d => d ? d.slice(5).replace("-", ".") : "";
  function kst(iso) {
    const t = Date.parse(iso);
    if (!isFinite(t)) return "";
    const s = new Date(t + 9 * 3600000).toISOString();
    return s.slice(5, 10).replace("-", ".") + " " + s.slice(11, 19); // 24시간, 초까지
  }
  function addDays(day, n) {
    const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  // 관리 화면에서 지정한 이모지가 있으면 그것, 없으면 이름으로 계산한 고정 이모지 (채팅과 같음)
  function emoji(name) {
    const em = state.data && state.data.emojis;
    const custom = em && Object.prototype.hasOwnProperty.call(em, name) ? em[name] : "";
    if (custom) return custom;
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return EMOJIS[h % EMOJIS.length];
  }
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem("excel_" + key + "_" + CH);
      localStorage.setItem("excel_" + key + "_" + CH, value);
    } catch (e) { return null; }
  }
  let toastTimer = null;
  function toast(title, body) {
    const t = $("toast");
    $("toastTitle").textContent = title || "";
    $("toastBody").textContent = body || "";
    t.hidden = false;
    t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
  }
  $("toast").onclick = () => { $("toast").hidden = true; };
  async function getJSON(url) {
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }
  async function post(url) {
    const r = await fetch(url, { method: "POST", credentials: "same-origin" });
    const text = await r.text();
    return { ok: r.ok, text };
  }

  const state = {
    period: store("period") || "이번달",
    from: "", to: "",
    tab: store("tab") || "current",
    data: null, logs: [], logsMore: false
  };
  function rangeQuery() {
    const p = "ch=" + encodeURIComponent(CH);
    if (state.from && state.to) return p + "&from=" + state.from + "&to=" + state.to;
    return p + "&period=" + encodeURIComponent(state.period);
  }

  // ── 기간 ──
  function renderPeriods() {
    $("periods").innerHTML = PERIODS.map(p => {
      const on = !state.from && state.period === p[0];
      return '<button type="button" class="chip-btn" data-period="' + p[0] + '" aria-pressed="' + on + '">' + p[1] + "</button>";
    }).join("") +
      '<button type="button" class="chip-btn" data-custom="1" aria-pressed="' + !!state.from + '">' + svgIcon("calendar") +
      (state.from ? " " + shortDay(state.from) + (state.to !== state.from ? " ~ " + shortDay(state.to) : "") : " 날짜 고르기") + "</button>";
    const on = $("periods").querySelector('[aria-pressed="true"]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  $("periods").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.custom) { openRangeSheet(); return; }
    state.period = b.dataset.period; state.from = state.to = "";
    store("period", state.period); load();
  });
  async function openRangeSheet() {
    const wrap = document.createElement("div");
    wrap.className = "date-row";
    wrap.innerHTML = '<label><span class="field-label">시작일</span><input class="field" type="date" id="rangeFrom"></label>' +
      '<label><span class="field-label">종료일</span><input class="field" type="date" id="rangeTo"></label>';
    const box = document.createElement("div");
    const err = document.createElement("p");
    err.className = "field-error";
    box.append(wrap, err);
    const from = wrap.querySelector("#rangeFrom"), to = wrap.querySelector("#rangeTo");
    const d = state.data && state.data.range;
    from.value = state.from || (d && d.from) || "";
    to.value = state.to || (d && d.to) || "";
    const check = () => {
      if (!from.value) { err.textContent = "시작일을 고르세요."; return false; }
      if (to.value && to.value < from.value) { err.textContent = "종료일이 시작일보다 빨라요."; return false; }
      return true;
    };
    const r = await uiSheet({
      title: "날짜 고르기", text: "방송일은 한국시간 06시에 바뀌어요.", content: box,
      actions: [{ id: "no", label: "취소" }, { id: "ok", label: "보기", kind: "primary", validate: check }]
    });
    if (r !== "ok") return;
    state.from = from.value; state.to = to.value || from.value; load();
  }

  // ── 탭 ──
  function setTab(tab) {
    if (!["current", "guests", "days", "logs"].includes(tab)) tab = "current";
    state.tab = tab; store("tab", tab);
    document.querySelectorAll("[data-tab]").forEach(t => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
    document.querySelectorAll(".panel").forEach(p => { p.hidden = p.id !== "panel-" + tab; });
    updateCsv();
    if (tab === "logs") loadLogs(true);
    // 숨겨져 있던 차트는 폭이 0이라 보이게 된 뒤에 최근 날짜 쪽으로 맞춘다.
    const chart = document.querySelector("#daysBody .chart");
    if (tab === "days" && chart) requestAnimationFrame(() => { chart.scrollLeft = chart.scrollWidth; });
  }
  document.querySelectorAll("[data-tab]").forEach(t => t.addEventListener("click", () => setTab(t.dataset.tab)));
  function updateCsv() {
    const type = { current: "current", guests: "guests", days: "days", logs: "logs" }[state.tab];
    const name = $("logName").value.trim();
    const extra = state.tab === "logs" && name ? "&name=" + encodeURIComponent(name) : "";
    $("csvLink").href = API + "csv?" + rangeQuery() + "&type=" + type + extra;
  }

  // ── 불러오기 ──
  let loadSeq = 0;
  async function load() {
    renderPeriods();
    const my = ++loadSeq;
    try {
      const d = await getJSON(API + "stats?" + rangeQuery());
      if (my !== loadSeq) return;
      state.data = d;
      $("rangeLabel").innerHTML = "<strong>" + esc(d.range.label) + "</strong> 방송일은 한국시간 06시에 바뀌어요." +
        (d.range.from ? "" : " 전체에는 기록 시작 전 합계가 포함돼요.");
      renderSummary(d.summary);
      paintAutoReset(d.autoReset !== false);
      renderCurrent(d.items);
      renderGuests(d);
      renderDays(d);
      if (state.tab === "logs") loadLogs(true);
      updateCsv();
    } catch (e) {
      toast("불러오지 못했어요", e.message);
    }
  }

  function compare(label, now, prev) {
    let text = label + " " + fmt(prev);
    if (prev > 0) {
      const pct = Math.round((now - prev) / prev * 100);
      text += ' <span class="' + (pct >= 0 ? "plus" : "minus") + '">' + (pct > 0 ? "+" : "") + pct + "%</span>";
    }
    return text;
  }
  function renderSummary(s) {
    const cells = [
      ["오늘", s.today, compare("어제", s.today, s.prevDay)],
      ["이번 주", s.week, compare("지난주", s.week, s.prevWeek)],
      ["이번 달", s.month, compare("지난달", s.month, s.prevMonth)],
      ["전체 누적", s.all, "기록 전 합계 포함"]
    ];
    $("metrics").innerHTML = cells.map(c =>
      '<div class="metric"><div class="k">' + c[0] + '</div><div class="v num">' + fmt(c[1]) + '</div><div class="c">' + c[2] + "</div></div>"
    ).join("");
  }
  function avatar(name, asButton) {
    return asButton
      ? '<button type="button" class="avatar" data-emoji="' + esc(name) + '" aria-label="' + esc(name) + ' 이모지 바꾸기" title="이모지 바꾸기">' + esc(emoji(name)) + "</button>"
      : '<span class="avatar" aria-hidden="true">' + esc(emoji(name)) + "</span>";
  }

  // ── 현재 표 ──
  // 현재 표는 위의 기간 버튼과 관계없다. 자동 비우기가 켜져 있으면 "오늘" 게스트별 합계와 같다.
  function paintAutoReset(on) {
    $("autoResetToggle").checked = on;
    $("currentNote").textContent = on
      ? "매일 06시에 비워져서 오늘 게스트별 합계와 같아요. 위의 기간 버튼과는 관계없어요."
      : "위의 기간 버튼과 관계없이, 마지막으로 비운 뒤 남은 금액이에요.";
  }
  $("autoResetToggle").addEventListener("change", async e => {
    const on = e.target.checked;
    const r = await post(API + "settings?ch=" + encodeURIComponent(CH) + "&auto_reset=" + (on ? "1" : "0"));
    if (!r.ok) { paintAutoReset(!on); toast("바꾸지 못했어요", r.text); return; }
    paintAutoReset(on);
    toast(on ? "매일 06시에 비워요" : "자동으로 비우지 않아요", r.text);
  });
  function renderCurrent(items) {
    const total = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
    $("currentHint").textContent = items.length ? items.length + "명, 합계 " + fmt(total) : "";
    if (!items.length) {
      $("currentBody").innerHTML = '<p class="empty-note">아직 비어 있어요. 기록 추가를 누르거나 채팅에서 !엑셀 추가 이름 금액 으로 넣으세요.</p>';
      $("resetBtn").hidden = true;
      return;
    }
    $("resetBtn").hidden = false;
    $("currentBody").innerHTML = items.map(it => {
      const n = esc(it.name);
      return '<div class="list-row">' + avatar(it.name, true) +
        '<button type="button" class="row-name" data-guest="' + n + '">' + n + "</button>" +
        '<button type="button" class="amount num" data-menu="' + n + '" data-qty="' + it.qty + '" aria-label="' + n + " " + fmt(it.qty) + ', 눌러서 관리">' + fmt(it.qty) + "</button>" +
        '<button type="button" class="icon-btn" data-menu="' + n + '" data-qty="' + it.qty + '" aria-label="' + n + ' 관리">' + svgIcon("dots") + "</button></div>";
    }).join("");
  }

  // ── 게스트별 ──
  function renderGuests(d) {
    const names = d.names;
    $("guestsHint").textContent = names.length ? names.length + "명, 합계 " + fmt(d.total) : "";
    if (!names.length) {
      $("guestsBody").innerHTML = '<p class="empty-note">이 기간에는 기록이 없어요. 위에서 기간을 바꿔 보세요.</p>';
      return;
    }
    const max = Math.max.apply(null, names.map(n => Math.abs(n.total))) || 1;
    $("guestsBody").innerHTML = names.map((n, i) => {
      const w = Math.max(2, Math.round(Math.abs(n.total) / max * 100));
      return '<div class="list-row"><span class="rank' + (i === 0 ? " top" : "") + '">' + (i + 1) + "</span>" + avatar(n.name, false) +
        '<div class="grow"><button type="button" class="row-name" data-guest="' + esc(n.name) + '">' + esc(n.name) + "</button>" +
        '<div class="bar"><i style="width:' + w + '%"></i></div>' +
        '<div class="row-sub">' + n.count + "회, " + n.days + "일 참여, " + (n.last ? "마지막 " + kst(n.last) : "이전 합계") + "</div></div>" +
        '<span class="amount num">' + fmt(n.total) + "</span></div>";
    }).join("");
  }

  async function openGuest(name) {
    let d;
    try {
      d = await getJSON(API + "stats?" + rangeQuery() + "&name=" + encodeURIComponent(name));
    } catch (e) { toast("불러오지 못했어요", e.message); return; }
    const s = d.summary, stat = d.names[0];
    const box = document.createElement("div");
    box.innerHTML =
      '<div class="mini">' +
      [["현재", d.current || 0], ["오늘", s.today], ["이번 주", s.week], ["이번 달", s.month], ["전체", s.all]]
        // 고른 기간이 위 칸과 같은 말이면 따로 보여주지 않는다.
        .concat(["오늘", "이번 주", "이번 달", "전체"].includes(d.range.label) ? [] : [[d.range.label, stat ? stat.total : 0]])
        .map(c => "<div><span>" + esc(c[0]) + '</span><b class="num">' + fmt(c[1]) + "</b></div>").join("") + "</div>" +
      (d.days.length
        ? '<div class="sheet-list">' + d.days.slice().reverse().map(x =>
          '<div class="list-row"><div class="grow">' + esc(x.day) + ' 방송<div class="row-sub">' + x.count + '회</div></div><span class="amount num">' + fmt(x.total) + "</span></div>"
        ).join("") + "</div>"
        : '<p class="empty-note">이 기간에는 날짜별 기록이 없어요.</p>');
    const r = await uiSheet({
      title: emoji(name) + " " + name,
      text: stat && stat.first ? "첫 기록 " + kst(stat.first) : "",
      content: box,
      actions: [{ id: "emoji", label: "이모지" }, { id: "rename", label: "이름 바꾸기" }, { id: "close", label: "닫기", kind: "primary" }]
    });
    if (r === "emoji") changeEmoji(name);
    if (r === "rename") renameGuest(name);
  }

  // ── 일자별 ──
  function fillDays(d) {
    const map = {}; d.days.forEach(x => { map[x.day] = x; });
    let from = d.range.from, to = d.range.to;
    if (!from && d.days.length) { from = d.days[0].day; to = d.days[d.days.length - 1].day; }
    if (!from) return [];
    const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    if (span > 120) return d.days;
    const out = [];
    for (let day = from; day <= to; day = addDays(day, 1)) out.push(map[day] || { day, total: 0, count: 0 });
    return out;
  }
  function renderDays(d) {
    const days = fillDays(d);
    const withData = d.days.length;
    if (!days.length || !withData) {
      $("daysBody").innerHTML = '<p class="empty-note">이 기간에는 날짜별 기록이 없어요.</p>';
      return;
    }
    const max = Math.max.apply(null, days.map(x => Math.abs(x.total))) || 1;
    const every = Math.ceil(days.length / 8);
    const cols = days.map((x, i) => {
      const h = x.total ? Math.max(3, Math.round(Math.abs(x.total) / max * 100)) : 0;
      // 마지막 날 라벨과 겹치지 않게, 끝에 너무 가까운 중간 라벨은 뺀다.
      const last = days.length - 1;
      const lbl = i === last || (i % every === 0 && last - i >= Math.ceil(every / 2)) ? shortDay(x.day) : "";
      return '<button type="button" class="col' + (x.total ? " has" : "") + '" data-day="' + x.day + '" aria-pressed="false"' +
        ' title="' + x.day + " " + fmt(x.total) + '" aria-label="' + x.day + " 합계 " + fmt(x.total) + '">' +
        '<i style="height:calc((100% - 22px) * ' + (h / 100) + ')"></i><em>' + lbl + "</em></button>";
    }).join("");
    const best = d.days.slice().sort((a, b) => b.total - a.total)[0];
    $("daysBody").innerHTML = '<div class="chart">' + cols + "</div>" +
      '<div class="chart-foot"><span>' + withData + "일 기록, 하루 평균 " + fmt(Math.round(d.total / withData)) + "</span><span>최고 " + shortDay(best.day) + " " + fmt(best.total) + "</span></div>";
    $("dayList").innerHTML = d.days.slice().reverse().map(x =>
      '<button type="button" class="list-row day-row" data-day="' + x.day + '">' +
      '<div class="grow"><div class="day-name">' + x.day + ' 방송</div><div class="row-sub">' + x.count + "회</div></div>" +
      '<span class="amount num">' + fmt(x.total) + "</span></button>"
    ).join("");
    const chart = $("daysBody").querySelector(".chart");
    if (chart) chart.scrollLeft = chart.scrollWidth;
  }
  async function openDay(day) {
    document.querySelectorAll(".col").forEach(c => c.setAttribute("aria-pressed", String(c.dataset.day === day)));
    let d;
    try {
      d = await getJSON(API + "stats?ch=" + encodeURIComponent(CH) + "&from=" + day + "&to=" + day);
    } catch (e) { toast("불러오지 못했어요", e.message); return; }
    const box = document.createElement("div");
    box.className = "sheet-list";
    box.innerHTML = d.names.length
      ? d.names.map(n => '<div class="list-row">' + avatar(n.name, false) + '<div class="grow"><div style="font-weight:700">' + esc(n.name) + '</div><div class="row-sub">' + n.count + '회</div></div><span class="amount num">' + fmt(n.total) + "</span></div>").join("")
      : '<p class="empty-note">이날은 기록이 없어요.</p>';
    await uiSheet({ title: day + " 방송", text: "합계 " + fmt(d.total) + ", " + d.names.length + "명", content: box, actions: [{ id: "close", label: "닫기", kind: "primary" }] });
    document.querySelectorAll(".col").forEach(c => c.setAttribute("aria-pressed", "false"));
  }

  // ── 기록 ──
  async function loadLogs(reset) {
    if (reset) { state.logs = []; state.logsMore = false; }
    const before = state.logs.length ? state.logs[state.logs.length - 1].id : "";
    const name = $("logName").value.trim();
    try {
      const d = await getJSON(API + "logs?" + rangeQuery() + "&limit=50" + (before ? "&before=" + before : "") + (name ? "&name=" + encodeURIComponent(name) : ""));
      state.logs = state.logs.concat(d.logs); state.logsMore = d.more;
      renderLogs();
    } catch (e) { $("logsBody").innerHTML = '<p class="empty-note">불러오지 못했어요: ' + esc(e.message) + "</p>"; }
  }
  function renderLogs() {
    if (!state.logs.length) {
      $("logsBody").innerHTML = '<p class="empty-note">이 기간에는 기록이 없어요.</p>';
      $("moreLogs").hidden = true;
      return;
    }
    $("logsBody").innerHTML = state.logs.map(l => {
      const k = KIND[l.kind] || { hue: -1, icon: "history" };
      const canUndo = !l.undone && l.kind !== "이전누적" && l.kind !== "이름변경";
      const amount = l.kind === "이름변경" ? "" : '<span class="' + (l.delta > 0 ? "plus" : l.delta < 0 ? "minus" : "") + '">' + signed(l.delta) + "</span>";
      const after = l.after === null ? "" : '<span class="log-tag">→ ' + fmt(l.after) + "</span>";
      const who = [SOURCE_LABEL[l.source] || l.source, l.actor].filter(Boolean).join(" ");
      const label = l.name + " " + l.kind + (l.kind === "이름변경" ? "" : " " + signed(l.delta));
      return '<div class="list-row log-row' + (l.undone ? " undone" : "") + '">' +
        '<span class="tile' + (k.hue >= 0 ? " h" + k.hue : "") + '"' + (k.hue < 0 ? ' style="--hue:var(--c-text-3)"' : "") + ">" + svgIcon(k.icon) + "</span>" +
        '<div class="grow"><div class="log-what">' + esc(l.name) + ' <span class="log-tag">' + esc(l.kind) + "</span>" + amount + after + "</div>" +
        '<div class="row-sub">' + kst(l.at) + ", 방송일 " + shortDay(l.day) + (who ? ", " + esc(who) : "") + "</div>" +
        (l.memo ? '<div class="log-memo">' + esc(l.memo) + "</div>" : "") + "</div>" +
        '<div class="log-side">' + (l.undone ? '<span class="log-tag">되돌림</span>'
          : canUndo ? '<button type="button" class="btn btn-sm" data-undo="' + l.id + '" data-label="' + esc(label) + '">되돌리기</button>' : "") +
        "</div></div>";
    }).join("");
    $("moreLogs").hidden = !state.logsMore;
  }

  // ── 바꾸기: 명령 · 금액 · 이름 · 이모지 ──
  async function act(q, doneTitle) {
    const r = await post("/admin?ch=" + encodeURIComponent(CH) + "&q=" + encodeURIComponent(q));
    if (!r.ok) { toast("처리하지 못했어요", r.text); return; }
    toast(doneTitle || "처리했어요", r.text);
    load();
  }
  function field(label, attrs) {
    const wrap = document.createElement("label");
    wrap.innerHTML = '<span class="field-label">' + label + "</span>";
    const input = document.createElement("input");
    input.className = "field";
    Object.keys(attrs || {}).forEach(k => { input[k] = attrs[k]; });
    wrap.appendChild(input);
    return { wrap, input };
  }
  const validAmount = v => /^\d+(\.\d{1,6})?$/.test(String(v).trim()) && Number(v) > 0;

  // 기록 추가: 이름 · 금액 · 메모
  async function openAddSheet(presetName) {
    const box = document.createElement("div");
    box.className = "form-grid";
    const nameF = field("이름", { autocomplete: "off", placeholder: "홍길동", value: presetName || "" });
    const amtF = field("금액", { inputMode: "decimal", autocomplete: "off", placeholder: "12000", value: "" });
    const memoF = field("메모 (선택)", { autocomplete: "off", placeholder: "합방 벌금", maxLength: 100 });
    const err = document.createElement("p");
    err.className = "field-error";
    box.append(nameF.wrap, amtF.wrap, memoF.wrap, err);
    [nameF, amtF, memoF].forEach(f => f.input.addEventListener("input", () => { err.textContent = ""; }));
    const check = () => {
      const name = nameF.input.value.trim();
      if (!name) { err.textContent = "이름을 입력하세요."; return false; }
      if (/\s/.test(name)) { err.textContent = "이름은 띄어쓰기 없이 입력하세요."; return false; }
      if (!validAmount(amtF.input.value)) { err.textContent = "금액은 0보다 큰 숫자로 입력하세요."; return false; }
      return true;
    };
    const r = await uiSheet({
      title: "기록 추가", content: box,
      actions: [{ id: "sub", label: "차감", validate: check }, { id: "add", label: "추가", kind: "primary", validate: check }]
    });
    if (r !== "add" && r !== "sub") return;
    const memo = memoF.input.value.trim();
    act((r === "add" ? "추가 " : "차감 ") + nameF.input.value.trim() + " " + amtF.input.value.trim() + (memo ? " " + memo : ""));
  }

  async function amountSheet(title, text, okLabel, danger) {
    const box = document.createElement("div");
    const f = field("금액", { inputMode: "decimal", autocomplete: "off", placeholder: "12000" });
    const err = document.createElement("p");
    err.className = "field-error";
    box.append(f.wrap, err);
    f.input.addEventListener("input", () => { err.textContent = ""; });
    const r = await uiSheet({
      title, text, content: box,
      actions: [{ id: "no", label: "취소" }, { id: "ok", label: okLabel, kind: danger ? "danger" : "primary",
        validate: () => validAmount(f.input.value) || (err.textContent = "0보다 큰 숫자를 입력하세요.", false) }]
    });
    return r === "ok" ? f.input.value.trim() : null;
  }

  // 현재 표 한 줄의 관리 메뉴
  async function openRowMenu(name, qty) {
    const r = await uiSheet({
      title: emoji(name) + " " + name, text: "지금 " + fmt(qty), stack: true,
      actions: [
        { id: "add", label: "금액 더하기" }, { id: "sub", label: "금액 빼기" },
        { id: "rename", label: "이름 바꾸기·합치기" }, { id: "emoji", label: "이모지 바꾸기" },
        { id: "del", label: "현재 표에서 지우기", kind: "danger-text" }, { id: "close", label: "닫기", kind: "primary" }
      ]
    });
    if (r === "add") { const v = await amountSheet(name + "에 더하기", "", "더하기"); if (v) act("추가 " + name + " " + v); }
    if (r === "sub") { const v = await amountSheet(name + "에서 빼기", "0 아래로는 내려가지 않아요.", "빼기"); if (v) act("차감 " + name + " " + v); }
    if (r === "rename") renameGuest(name);
    if (r === "emoji") changeEmoji(name);
    if (r === "del" && await uiConfirm(name + "을(를) 현재 표에서 지울까요?", "기록은 남아서 기간 조회와 되돌리기는 그대로 돼요.", "지우기", true)) act("삭제 " + name);
  }

  function knownNames() {
    const d = state.data || { items: [], names: [] };
    return d.items.map(i => i.name).concat(d.names.map(n => n.name));
  }
  async function renameGuest(from) {
    const box = document.createElement("div");
    const f = field("새 이름", { autocomplete: "off", value: from });
    const err = document.createElement("p");
    err.className = "field-error";
    box.append(f.wrap, err);
    f.input.addEventListener("input", () => { err.textContent = ""; });
    const check = () => {
      const to = f.input.value.trim();
      if (!to) { err.textContent = "새 이름을 입력하세요."; return false; }
      if (/\s/.test(to)) { err.textContent = "이름은 띄어쓰기 없이 입력하세요."; return false; }
      if (to === from) { err.textContent = "지금 이름과 같아요."; return false; }
      return true;
    };
    const r = await uiSheet({
      title: from + " 이름 바꾸기", text: "이미 있는 이름을 쓰면 그 이름에 합쳐져요.", content: box,
      actions: [{ id: "no", label: "취소" }, { id: "ok", label: "다음", kind: "primary", validate: check }]
    });
    if (r !== "ok") return;
    const to = f.input.value.trim();
    const merge = knownNames().indexOf(to) >= 0;
    const ok = merge
      ? await uiConfirm(from + "을(를) " + to + "에 합칠까요?", "지금 금액과 모든 기록이 " + to + "(으)로 옮겨지고, 되돌릴 수 없어요.", "합치기", true)
      : await uiConfirm(from + " → " + to, "모든 기록의 이름도 함께 바뀌어요.", "이름 바꾸기");
    if (!ok) return;
    const res = await post(API + "rename?ch=" + encodeURIComponent(CH) + "&from=" + encodeURIComponent(from) + "&to=" + encodeURIComponent(to));
    if (!res.ok) { toast("이름을 바꾸지 못했어요", res.text); return; }
    toast(merge ? "합쳤어요" : "이름을 바꿨어요", res.text);
    load();
  }

  async function changeEmoji(name) {
    const box = document.createElement("div");
    box.innerHTML = '<div class="emoji-preview"><span class="avatar" id="emojiPreview">' + esc(emoji(name)) + '</span><span class="row-sub">채팅과 이 화면에서 이 이모지로 보여요.</span></div>';
    const f = field("이모지", { autocomplete: "off", value: emoji(name), maxLength: 16 });
    const err = document.createElement("p");
    err.className = "field-error";
    box.append(f.wrap, err);
    f.input.addEventListener("input", () => { err.textContent = ""; box.querySelector("#emojiPreview").textContent = f.input.value.trim() || "?"; });
    const check = () => {
      const v = f.input.value.trim();
      if (!v) { err.textContent = "이모지를 넣거나, 자동으로를 누르세요."; return false; }
      if (/[\s<>&"'\\]/.test(v)) { err.textContent = "띄어쓰기와 특수기호는 쓸 수 없어요."; return false; }
      return true;
    };
    const r = await uiSheet({
      title: name + " 이모지", content: box,
      actions: [{ id: "auto", label: "자동으로" }, { id: "no", label: "취소" }, { id: "ok", label: "저장", kind: "primary", validate: check }]
    });
    if (r !== "ok" && r !== "auto") return;
    const value = r === "auto" ? "" : f.input.value.trim();
    const res = await post(API + "emoji?ch=" + encodeURIComponent(CH) + "&name=" + encodeURIComponent(name) + "&emoji=" + encodeURIComponent(value));
    if (!res.ok) { toast("이모지를 바꾸지 못했어요", res.text); return; }
    toast("이모지를 바꿨어요", res.text);
    load();
  }

  document.addEventListener("click", e => {
    const t = e.target;
    const g = t.closest("[data-guest]"); if (g) { openGuest(g.dataset.guest); return; }
    const m = t.closest("[data-menu]"); if (m) { openRowMenu(m.dataset.menu, Number(m.dataset.qty)); return; }
    const em = t.closest("[data-emoji]"); if (em) { changeEmoji(em.dataset.emoji); return; }
    const day = t.closest("[data-day]"); if (day) { openDay(day.dataset.day); return; }
  });
  $("openAddBtn").onclick = () => openAddSheet("");
  $("resetBtn").onclick = async () => {
    if (await uiConfirm("현재 표를 모두 비울까요?", "기록은 남아서 기간 조회와 되돌리기는 그대로 돼요.", "모두 비우기", true)) act("초기화", "현재 표를 비웠어요");
  };
  $("logFilter").addEventListener("submit", e => { e.preventDefault(); updateCsv(); loadLogs(true); });
  $("moreLogs").addEventListener("click", () => loadLogs(false));
  $("logsBody").addEventListener("click", async e => {
    const b = e.target.closest("[data-undo]"); if (!b) return;
    if (!(await uiConfirm(b.dataset.label + " 기록을 되돌릴까요?", "현재 표의 금액도 함께 바뀌어요.", "되돌리기", true))) return;
    const r = await post(API + "undo?ch=" + encodeURIComponent(CH) + "&id=" + b.dataset.undo);
    if (!r.ok) { toast("되돌리지 못했어요", r.text); return; }
    toast("되돌렸어요", r.text); load();
  });

  // ── 자동 새로고침 (30초) ──
  let autoTimer = null;
  const autoToggle = $("autoToggle");
  autoToggle.checked = store("auto") === "1";
  function syncAuto() {
    clearInterval(autoTimer);
    if (autoToggle.checked) autoTimer = setInterval(() => { if (!document.hidden) load(); }, 30000);
  }
  autoToggle.addEventListener("change", () => { store("auto", autoToggle.checked ? "1" : "0"); syncAuto(); });
  $("refreshBtn").addEventListener("click", load);
  syncAuto();

  setTab(state.tab);
  load();
})();
`;

// 엑셀 화면은 관리자만 볼 수 있다. (excel.ts 에서 로그인 확인 후 호출)
export function renderExcelPage(
  channel: string,
  emojis: string[],
): string {
  const ch = escapeHtml(channel);
  const q = encodeURIComponent(channel);
  const cfg = scriptJson({ channel, emojis });
  const tab = (id: string, ico: string, label: string) =>
    `<button class="tab" type="button" role="tab" data-tab="${id}" aria-selected="false">${icon(ico)}<span>${label}</span></button>`;

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
${themeHead()}
<title>게스트 엑셀 - ${ch}</title>
<style>${THEME_CSS}${EXCEL_CSS}</style>
</head>
<body>
<nav class="tabbar" role="tablist" aria-label="엑셀 메뉴">
  <div class="rail-brand">aguking</div>
  ${tab("current", "table", "현재")}
  ${tab("guests", "users", "게스트별")}
  ${tab("days", "chart-bar", "일자별")}
  ${tab("logs", "history", "기록")}
  <div class="rail-sep"></div>
  <a class="tab" href="${STACK_ORIGIN}/admin?ch=${q}">${icon("list-numbers")}<span>스택</span></a>
  <a class="tab rail-only" href="${STACK_ORIGIN}/monitor?from=${q}">${icon("device-tv")}<span>방송 화면</span></a>
</nav>
<main class="app">
  <header class="topbar">
    <form class="ch-form" method="get" action="/admin">
      <input class="ch-input" name="ch" value="${ch}" aria-label="채널" autocomplete="off">
    </form>
    <button class="icon-btn" id="refreshBtn" type="button" aria-label="다시 불러오기" title="다시 불러오기">${icon("refresh")}</button>
    <label class="auto-chip" title="30초마다 자동으로 새로 불러오기"><input id="autoToggle" type="checkbox"><span>${icon("clock")}30초</span></label>
  </header>

  <div class="page-head">
    <h1 class="page-title">게스트 엑셀</h1>
    <a class="icon-btn" id="csvLink" href="#" download aria-label="지금 보이는 내용을 CSV로 저장" title="CSV 저장">${icon("download")}</a>
  </div>
  <div class="periods" id="periods" role="group" aria-label="기간"></div>
  <p class="range" id="rangeLabel">불러오는 중이에요</p>
  <div class="metrics" id="metrics" aria-live="polite"></div>

  <section class="panel" id="panel-current" role="tabpanel">
    <div class="action-bar"><button type="button" id="openAddBtn">${icon("plus")}<span>기록 추가</span></button></div>
    <div class="card">
      <p class="card-title">현재 표 <span class="card-hint" id="currentHint"></span></p>
      <p class="current-note" id="currentNote"></p>
      <div id="currentBody"><p class="empty-note">불러오는 중이에요</p></div>
      <div class="card-foot split">
        <label class="auto-reset"><input class="switch" type="checkbox" id="autoResetToggle"><span>매일 06시 비우기</span></label>
        <button type="button" class="btn btn-sm btn-danger" id="resetBtn" hidden>현재 표 비우기</button>
      </div>
    </div>
  </section>

  <section class="panel" id="panel-guests" role="tabpanel" hidden>
    <div class="card">
      <p class="card-title">게스트별 합계 <span class="card-hint" id="guestsHint"></span></p>
      <div id="guestsBody"><p class="empty-note">불러오는 중이에요</p></div>
    </div>
  </section>

  <section class="panel" id="panel-days" role="tabpanel" hidden>
    <div class="card">
      <p class="card-title">일자별 합계 <span class="card-hint">막대를 누르면 그날 게스트가 보여요</span></p>
      <div id="daysBody"><p class="empty-note">불러오는 중이에요</p></div>
    </div>
    <div class="card"><div id="dayList"></div></div>
  </section>

  <section class="panel" id="panel-logs" role="tabpanel" hidden>
    <div class="card">
      <form class="search-row" id="logFilter">
        <input class="field" id="logName" type="search" placeholder="이름으로 찾기" autocomplete="off" aria-label="이름으로 찾기">
        <button class="btn" type="submit">${icon("search")} 찾기</button>
      </form>
      <div id="logsBody"><p class="empty-note">불러오는 중이에요</p></div>
      <button type="button" class="btn btn-block" id="moreLogs" hidden>더 보기</button>
    </div>
  </section>
</main>
<div class="toast" id="toast" role="status" aria-live="polite" hidden><div class="toast-title" id="toastTitle"></div><div class="toast-body" id="toastBody"></div></div>
<script type="application/json" id="cfg">${cfg}</script>
<script>${THEME_JS}${SCRIPT}</script>
</body>
</html>`;
}
