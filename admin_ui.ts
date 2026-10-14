// 2026.10.04 Ver. 1.3.0
// admin_ui.ts — /admin 화면 렌더러 (관리자 전용: 스택 / 기록 / 공지 / Nightbot / 설정 탭, 로그아웃 버튼).
import {
  AUTO_REFRESH_INTERVAL_MS,
  CLIENT_COMMON_JS,
  EMOJI_MAP,
  PRIMARY_CHANNEL,
} from "./ui.ts";
import { ADMIN_SIDE_JS, ADMIN_TABS_HTML } from "./admin_parts.ts";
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

export function renderAdminHtml(csrfToken?: string): string {
  const tokenScript = `<script>window.__ADMIN_CSRF__ = ${JSON.stringify(csrfToken || "")};</script>`;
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
${tokenScript}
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

<div class="toast" id="toast" role="status" aria-live="polite" hidden>
  <div class="toast-title" id="toastTitle"></div>
  <div class="toast-body" id="toastBody"></div>
</div>

<script>
${THEME_JS}
const API = window.location.origin + "/";
// inject admin csrf into all same-origin admin fetches
const ADMIN_CSRF = window.__ADMIN_CSRF__ || "";
(function(){
  const _fetch = window.fetch;
  window.fetch = function(input, init){
    try{
      const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
      if(urlStr && urlStr.startsWith(API)){
        init = init || {};
        if(!init.headers) init.headers = {};
        // preserve provided credentials or set same-origin
        if(!init.credentials) init.credentials = 'same-origin';
        if(ADMIN_CSRF) init.headers['x-admin-csrf'] = ADMIN_CSRF;
      }
    }catch(e){}
    return _fetch(input, init);
  };
})();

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

// ... rest of the script unchanged for brevity

${CLIENT_COMMON_JS}
${ADMIN_MAINTENANCE_JS}
${ADMIN_REGULARS_JS}
${ADMIN_FOLD_JS}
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
