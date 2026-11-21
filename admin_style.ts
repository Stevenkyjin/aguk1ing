// 2026.11.21 Ver. 2.4.30
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */


export const ADMIN_CSS = `
.channel-key-list { display:grid; gap:12px; margin:16px 0; }
.channel-key-item { min-width:0; padding:16px; border:1px solid var(--c-line); border-radius:16px; }
.channel-key-item .field-label { margin-top:12px; }
.channel-key-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.channel-key-head strong { min-width:0; overflow-wrap:anywhere; }
.channel-key-state { flex:none; font-size:12px; font-weight:700; color:var(--c-go); }
.channel-key-state.blocked { color:var(--c-text-3); }
.channel-key-item .key-box code, .access-example { min-width:0; white-space:normal; overflow-wrap:anywhere; }
.access-help { border-top:1px solid var(--c-line); padding-top:16px; }
.access-help summary { cursor:pointer; font-size:13px; font-weight:700; }
.access-example { display:block; padding:12px; border-radius:12px; background:var(--c-field); font-size:12px; line-height:1.7; }

/* ── 틀 ── */

.topbar { position:relative; z-index:20; display:flex; align-items:center; gap:6px; min-height:60px; }
.ch-combo { position:relative; flex:1; min-width:0; display:flex; }
.ch-input {
  flex:1; min-width:0; height:42px; padding:0 40px 0 16px; border:0; border-radius:99px;
  background:var(--c-card); color:var(--c-text); font-size:15px; font-weight:700;
}
.ch-input:focus { outline:2px solid var(--c-accent); outline-offset:0; }
.ch-drop {
  position:absolute; right:3px; top:3px; width:36px; height:36px; display:grid; place-items:center;
  border:0; border-radius:99px; background:transparent; color:var(--c-text-2);
}
.ch-drop:hover { color:var(--c-text); background:var(--c-btn); }
.ch-menu {
  position:absolute; left:0; right:0; top:calc(100% + 6px); z-index:50; max-height:340px; overflow:auto;
  margin:0; padding:6px; list-style:none; background:var(--c-raise); border:1px solid var(--c-line); border-radius:16px;
}
.ch-menu li { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:11px 12px; border-radius:10px; font-size:14px; font-weight:600; cursor:pointer; }
.ch-menu li[aria-selected="true"], .ch-menu li[role="option"]:hover { background:var(--c-btn); }
.ch-menu li.group { padding:10px 12px 4px; font-size:12px; font-weight:600; color:var(--c-text-3); cursor:default; }
.ch-menu li.empty { color:var(--c-text-2); font-size:13px; font-weight:500; cursor:default; }
.ch-menu .tags { color:var(--c-text-3); font-size:12px; font-weight:500; white-space:nowrap; }
.auto-chip { position:relative; flex:none; cursor:pointer; }
.auto-chip input { position:absolute; opacity:0; width:1px; height:1px; }
.auto-chip span {
  display:inline-flex; align-items:center; gap:5px; height:42px; padding:0 13px; border-radius:99px;
  background:var(--c-card); color:var(--c-text-3); font-size:13px; font-weight:700;
}
.auto-chip input:checked + span { background:var(--c-accent-soft); color:var(--c-accent); }
.auto-chip input:focus-visible + span { outline:2px solid var(--c-accent); outline-offset:2px; }
#status { margin:0 4px 10px; min-height:18px; font-size:12px; color:var(--c-text-3); white-space:pre-wrap; }
#status.err { color:var(--c-danger); }


.main-grid { display:block; }
.side { display:flex; flex-direction:column; gap:12px; }
.tab-off { display:none !important; }

/* ── 공통 조각 ── */
.page-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:8px 4px 12px; }
.page-title { margin:8px 4px 4px; font-size:27px; line-height:1.25; font-weight:800; letter-spacing:-.03em; }
.page-head .page-title { margin:0; }
.page-sub { margin-left:8px; font-size:13px; font-weight:600; color:var(--c-text-3); letter-spacing:0; }
.card-title .icon-btn, .card-title .btn { flex:none; }
.head-btns { display:inline-flex; align-items:center; gap:4px; }
/* API 탭: 서비스별 하루 한도 */
.api-list { display:grid; gap:10px; margin-top:12px; }
.api-item { padding:14px; border-radius:14px; background:var(--c-field); --api:var(--c-go); }
.api-item.warn { --api:var(--c-warn); }
.api-item.danger { --api:var(--c-danger); }
.api-item.off { opacity:.55; }
.api-head { display:flex; align-items:center; gap:8px; }
.api-name { font-weight:700; }
.api-badge { font-size:11.5px; font-weight:700; padding:2px 7px; border-radius:999px; color:var(--c-text-2); background:var(--c-btn); }
.api-badge.real { color:var(--c-go); }
.api-pct { margin-left:auto; font-size:26px; font-weight:800; color:var(--api); font-variant-numeric:tabular-nums; }
.api-bar { height:8px; margin:8px 0 6px; border-radius:999px; background:var(--c-btn); overflow:hidden; }
.api-bar i { display:block; height:100%; border-radius:inherit; background:var(--api); transition:width .4s; }
.api-meta { font-size:13px; color:var(--c-text-2); font-variant-numeric:tabular-nums; }
.api-note { margin:6px 0 0; font-size:12.5px; line-height:1.5; color:var(--c-text-3); }
.api-note.err { color:var(--c-warn); }
.card-note, .status { margin:10px 0 0; font-size:13px; line-height:1.55; color:var(--c-text-2); white-space:pre-line; }
.card-note:empty, .status:empty { display:none; }
.status.err, .card-note.err, .err { color:var(--c-danger); }
.grow { flex:1; min-width:0; }
.row-title { font-size:15px; font-weight:700; overflow-wrap:anywhere; }
.row-sub { margin-top:2px; font-size:12px; color:var(--c-text-2); }
.row-msg { margin-top:3px; font-size:12px; color:var(--c-text-3); overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow-wrap:anywhere; }
.btn-row { display:flex; gap:8px; margin-top:12px; }
.btn-row .btn { flex:1; }
.badge { display:inline-flex; align-items:center; height:20px; margin-left:6px; padding:0 8px; border-radius:99px; border:1px solid var(--c-accent); color:var(--c-accent); font-size:11px; font-weight:700; vertical-align:2px; }
.set-rows { margin:4px 0 0; }
.set-row { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:58px; margin:0; font-size:15px; font-weight:600; color:var(--c-text); cursor:pointer; }
.set-row + .set-row { border-top:1px solid var(--c-line); }
.set-row small { display:block; margin-top:2px; font-size:12px; font-weight:500; color:var(--c-text-2); }
.set-row.off { opacity:.55; }
.set-row b { color:var(--c-accent); font-weight:700; }
.sub-title { margin:16px 0 6px; font-size:13px; font-weight:700; color:var(--c-text-2); }
.card.danger { background:transparent; border:1px solid var(--c-danger-line); }
.card.danger .card-title { color:var(--c-danger); }
select.field { appearance:none; -webkit-appearance:none; padding-right:40px; background-image:none; }
.select-wrap { position:relative; }
.select-wrap::after { content:""; position:absolute; right:16px; top:50%; width:8px; height:8px; margin-top:-6px; border-right:2px solid var(--c-text-2); border-bottom:2px solid var(--c-text-2); transform:rotate(45deg); pointer-events:none; }
code, .mono { font-family:var(--font-mono); }

/* 스택 탭 */
.stack-home { display:flex; flex-direction:column; gap:12px; }
.stack-home .card + .card { margin-top:0; }
.headline { margin:8px 4px 6px; font-size:27px; line-height:1.3; font-weight:800; letter-spacing:-.03em; }
.headline .hl { color:var(--c-accent); }
.action-bar { display:flex; align-items:center; min-height:58px; border-radius:16px; background:var(--c-accent); color:var(--c-on-accent); overflow:hidden; }
.action-bar button {
  flex:1; align-self:stretch; display:flex; align-items:center; justify-content:center; gap:8px;
  border:0; background:transparent; color:inherit; font-size:15px; font-weight:800;
}
.action-bar button:hover { background:rgba(255,255,255,.12); }
.action-bar button:disabled { opacity:.45; cursor:default; background:transparent; }
.action-sep { width:1px; height:22px; background:currentColor; opacity:.28; flex:none; }
.stack-row .stack-name {
  flex:1; min-width:0; padding:6px 0; border:0; background:none; text-align:left;
  font-size:16px; font-weight:700; color:var(--c-text); overflow-wrap:anywhere;
}
.stack-row .stack-name:hover { text-decoration:underline; text-underline-offset:4px; }
.stack-empty { margin:8px 0 4px; font-size:14px; color:var(--c-text-2); }
.pend-row + .pend-row { border-top:1px solid var(--c-line); }
.pend-main { flex:1; min-width:0; }
.pend-name { font-size:15px; font-weight:700; }
.pend-actions { display:flex; flex-wrap:wrap; gap:6px; padding:0 0 10px 48px; }
#pendStatus { margin:6px 0 0; }
.link-row {
  display:flex; align-items:center; gap:12px; min-height:56px; padding:0 18px; border-radius:16px;
  background:var(--c-card); color:var(--c-text); text-decoration:none; font-size:15px; font-weight:700;
}
.link-row span { flex:1; }
.link-row .ico:first-child { color:var(--c-accent); }
.link-row .ico:last-child { color:var(--c-text-3); }
.link-row:hover { background:var(--c-btn); }
.quick-items { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 14px; }
.quick-items .chip-btn { background:var(--c-btn); padding-left:6px; }
.quick-items .chip-btn[aria-pressed="true"] { background:var(--c-accent); color:var(--c-on-accent); }
.add-sheet .field-label { margin-top:4px; }
.add-sheet .field + div { margin-top:14px; }
@media (min-width:900px) {
  .headline { font-size:30px; margin-top:18px; }
  .topbar { min-height:72px; }
}

/* ── 기록 ── */
.history { display:flex; flex-direction:column; gap:12px; margin-bottom:12px; }
.history .page-head { margin-bottom:0; }
.calendar { padding:10px 12px; }
.cal-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.cal-nav, .cal-actions { display:flex; align-items:center; gap:4px; }
.cal-month { display:inline-flex; align-items:baseline; gap:6px; margin-left:4px; font-size:16px; font-weight:800; }
.cal-month small { font-size:12px; font-weight:600; color:var(--c-text-3); }
.cal-arrow:disabled { opacity:.3; cursor:default; background:transparent; }
.calendar.collapsed .cal-arrow { display:none; }
.cal-toggle .ico { transition:transform .15s; }
.cal-toggle[aria-expanded="true"] .ico { transform:rotate(180deg); }
.cal-all[aria-pressed="true"] { background:var(--c-accent-soft); color:var(--c-accent); }
.cal-grid { display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:4px; margin-top:10px; }
.cal-wd { padding:4px 0; text-align:center; font-size:12px; font-weight:600; color:var(--c-text-3); }
.cal-wd.sun { color:var(--c-danger); } .cal-wd.sat { color:var(--h5); }
.cal-day {
  min-height:48px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px;
  border:0; border-radius:12px; background:transparent; color:var(--c-text);
}
.cal-day .d { font-size:14px; font-weight:700; }
.cal-day .c { min-height:14px; font-size:11px; font-weight:700; color:var(--c-accent); }
.cal-day.has { background:var(--c-field); }
.cal-day:disabled { color:var(--c-text-3); opacity:.5; cursor:default; background:transparent; }
.cal-day:not(:disabled):hover { background:var(--c-btn); }
.cal-day.today .d { color:var(--c-accent); }
.cal-day.on { background:var(--c-accent); color:var(--c-on-accent); }
.cal-day.on .c { color:var(--c-on-accent); }
.filters { display:grid; grid-template-columns:minmax(0, 1fr); gap:8px; }
.search { position:relative; display:flex; gap:8px; }
.search .field { flex:1; }
.chips { display:flex; gap:6px; overflow-x:auto; padding:2px 0; scrollbar-width:none; }
.chips::-webkit-scrollbar { display:none; }
.chip {
  flex:none; display:inline-flex; align-items:center; gap:6px; min-height:36px; padding:0 14px;
  border:0; border-radius:99px; background:var(--c-card); color:var(--c-text); font-size:13px; font-weight:700;
}
.chip .num { color:var(--c-text-3); font-weight:700; }
.chip.on, .chip[aria-pressed="true"] { background:var(--c-accent); color:var(--c-on-accent); }
.chip.on .num { color:var(--c-on-accent); opacity:.75; }
.day { display:flex; flex-direction:column; gap:8px; margin-top:6px; }
.day-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; padding:0 6px; }
.day-title { font-size:14px; font-weight:800; color:var(--c-text-2); }
.day-badge { margin-left:6px; font-size:12px; font-weight:700; color:var(--c-accent); }
.day-count { font-size:12px; color:var(--c-text-3); }
.tallies { display:flex; gap:6px; overflow-x:auto; padding:0 2px; scrollbar-width:none; }
.tallies::-webkit-scrollbar { display:none; }
.tally {
  flex:none; display:inline-flex; align-items:center; gap:6px; min-height:34px; padding:0 12px 0 6px;
  border:0; border-radius:99px; background:var(--c-card); color:var(--c-text); font-size:13px; font-weight:600;
}
.tally .p { color:var(--c-go); font-weight:800; }
.tally .m { color:var(--c-danger); font-weight:800; }
[data-theme="light"] .tally .p { color:var(--h4); }
.tally.more { padding:0 12px; color:var(--c-text-3); }
.entries { padding:2px 16px; }
.entry { align-items:flex-start; padding:12px 0; }
.entry .tile { margin-top:2px; }
.entry-what { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; font-size:15px; font-weight:700; }
.entry-name { padding:0; border:0; background:none; color:var(--c-text); font-weight:800; text-align:left; }
.entry-name:hover { text-decoration:underline; text-underline-offset:3px; }
.amt { font-weight:800; }
.amt.plus { color:var(--c-go); } .amt.minus { color:var(--c-danger); }
[data-theme="light"] .amt.plus { color:var(--h4); }
.entry-tag { font-size:13px; font-weight:700; color:var(--c-text-2); }
.entry-text { font-weight:600; overflow-wrap:anywhere; }
.entry.announce-fail .entry-tag, .entry.announce-fail .entry-text { color:var(--c-danger); }
.entry-meta { margin-top:3px; font-size:12px; color:var(--c-text-2); }
.new-tag { margin-left:6px; padding:1px 7px; border-radius:99px; background:var(--c-accent-soft); color:var(--c-accent); font-size:11px; font-weight:800; }
.entry-note { margin-top:4px; font-size:12px; color:var(--c-text-3); overflow-wrap:anywhere; }
.entry-error { margin-top:4px; font-size:12px; color:var(--c-danger); overflow-wrap:anywhere; }
.entry-side { flex:none; display:flex; flex-direction:column; align-items:flex-end; gap:2px; padding-top:2px; }
.entry-time { font-size:12px; color:var(--c-text-3); font-variant-numeric:tabular-nums; }
.entry-count { font-size:13px; font-weight:700; color:var(--c-text-2); }
.entry.fresh { animation:fresh-in 1.4s ease-out; }
@keyframes fresh-in { from { background:var(--c-accent-soft); } to { background:transparent; } }
.empty { padding:28px 16px; text-align:center; color:var(--c-text-2); font-size:14px; }
.empty .btn { margin-top:12px; }
.footnote { margin:4px 4px 0; font-size:12px; color:var(--c-text-3); text-align:center; }

/* ── 공지 ── */
#announceMessage { display:block; }
.field-foot { display:flex; justify-content:space-between; gap:8px; margin-top:6px; font-size:12px; color:var(--c-text-3); }
.preset-list { display:flex; flex-wrap:wrap; gap:6px; }
.preset { display:inline-flex; align-items:center; max-width:100%; border-radius:99px; background:var(--c-btn); }
.preset-use { min-height:38px; max-width:260px; padding:0 4px 0 14px; border:0; background:transparent; color:var(--c-text); font-size:13px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.preset-del { width:34px; height:38px; display:grid; place-items:center; border:0; border-radius:99px; background:transparent; color:var(--c-text-3); }
.preset-del:hover { color:var(--c-danger); }
.schedule-form { display:flex; gap:8px; margin:4px 0 6px; }
.schedule-form .field { flex:1; min-width:0; }
.log-text { font-size:14px; font-weight:600; overflow-wrap:anywhere; }
.log-err { margin-top:3px; font-size:12px; color:var(--c-danger); overflow-wrap:anywhere; }

/* ── 봇 (Nightbot) ── */
.nb-row { align-items:center; }
.nb-row.off .row-title { color:var(--c-text-2); }
.nb-edit { margin:8px 0 12px; padding:14px; border-radius:14px; background:var(--c-field); border:1px solid var(--c-accent); }
.nb-edit-title { margin:0 0 10px; font-size:15px; font-weight:800; }
.nb-field { display:block; margin:0 0 12px; }
.nb-field .field-label b { margin-left:6px; font-weight:600; color:var(--c-text-3); }
textarea.field.mono { font-size:13px; line-height:1.5; }
.nb-row2 { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.nb-actions { display:flex; gap:8px; }
.nb-actions .btn { flex:1; }
.nb-auto { margin-top:14px; padding-top:14px; border-top:1px solid var(--c-line); }

/* ── 설정 ── */
.key-box { display:flex; align-items:center; gap:4px; margin:10px 0 8px; padding:4px 4px 4px 14px; border-radius:12px; background:var(--c-field); }
.key-box code { flex:1; min-width:0; font-size:14px; letter-spacing:.04em; overflow-wrap:anywhere; color:var(--c-text); }
.key-box code.masked { letter-spacing:.18em; white-space:nowrap; overflow:hidden; color:var(--c-text-2); }
.cmd { padding:8px 0; }
.cmd + .cmd { border-top:1px solid var(--c-line); }
.cmd-head { display:flex; align-items:center; gap:6px; }
.cmd-toggle { flex:1; min-width:0; display:flex; align-items:center; gap:6px; min-height:40px; padding:0; border:0; background:none; color:var(--c-text); font-size:14px; font-weight:700; text-align:left; }
.cmd-toggle .ico { color:var(--c-text-3); transition:transform .15s; }
.cmd-toggle[aria-expanded="true"] .ico { transform:rotate(90deg); }
/* 봇 탭 타이머·명령어 카드 제목 = 접기/펼치기 버튼 (카드 제목 글자 크기 그대로) */
.card-title .cmd-toggle.fold-title { min-height:32px; font-size:inherit; font-weight:inherit; }
.cmd-btns { display:inline-flex; gap:4px; flex:none; }
.cmd code { display:block; margin-top:6px; padding:10px 12px; border-radius:10px; background:var(--c-field); font-size:12px; line-height:1.5; overflow-wrap:anywhere; color:var(--c-text-2); }
.cmd-note { font-size:12px; color:var(--c-text-2); }
.ops-row { display:flex; align-items:center; gap:10px; min-height:48px; font-size:14px; }
.ops-row + .ops-row { border-top:1px solid var(--c-line); }
.ops-dot { width:10px; height:10px; flex:none; border-radius:50%; background:var(--c-go); }
[data-theme="light"] .ops-dot { background:var(--h4); }
.ops-row.bad .ops-dot { background:var(--c-danger); }
.ops-row b { flex:1; min-width:0; font-weight:700; }
.ops-row span { font-size:12px; color:var(--c-text-2); text-align:right; }
.ops-row.bad span { color:var(--c-danger); }
/* ── 폴리스 ── */
.police-chip { display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; background:var(--c-field); font-size:13px; font-weight:600; color:var(--c-text); border:1px solid var(--c-line); }
.police-chip.env { border-color:var(--c-warn); color:var(--c-warn); }
.police-chip button { display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; border:0; background:none; color:var(--c-text-3); cursor:pointer; padding:0; border-radius:50%; font-size:14px; line-height:1; }
.police-chip button:hover { background:var(--c-danger); color:#fff; }
.police-target-badge { display:inline-flex; align-items:center; min-height:22px; padding:2px 8px; border-radius:999px; border:1px solid var(--c-danger); color:var(--c-danger); background:rgba(239,68,68,0.08); font-size:12px; font-weight:700; white-space:nowrap; }
.police-table { width:100%; border-collapse:collapse; font-size:13px; text-align:left; min-width:760px; }
.police-table th { padding:10px 12px; border-bottom:1px solid var(--c-line); color:var(--c-text-3); font-size:12px; font-weight:700; white-space:nowrap; }
.police-table td { padding:10px 12px; border-bottom:1px solid var(--c-line); vertical-align:middle; }
.police-table tr:hover td { background:rgba(127,127,127,0.04); }
.police-act-btns { display:inline-flex; gap:5px; flex-wrap:nowrap; white-space:nowrap; align-items:center; }
.police-act-btns .btn { min-height:28px; height:28px; padding:0 8px; font-size:12px; font-weight:600; border-radius:6px; background:var(--c-field); border:1px solid var(--c-line); color:var(--c-text); white-space:nowrap; }
.police-act-btns .btn:hover { background:var(--c-btn); color:var(--c-text); }
.police-act-btns .btn-del-log:hover { background:rgba(239,68,68,0.15); color:var(--c-danger); border-color:var(--c-danger); }
.police-target-item { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 0; border-bottom:1px solid var(--c-line); }
.police-target-item:last-child { border-bottom:0; }
@media (max-width:420px) {
  .page-title, .headline { font-size:25px; }
  .nb-row2 { grid-template-columns:1fr; }
  .cmd-head { flex-wrap:wrap; }
}
`;
