// 2026.11.04 Ver. 2.4.17
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// admin_parts.ts — 관리자 전용 탭·패널 HTML/JS 조각.
// 탭: 스택 / 기록 / 공지 / 봇(Nightbot) / 설정. 폰은 아래 탭 바, PC 는 왼쪽 메뉴.
// 색·부품·확인 시트(uiSheet, uiConfirm)는 ./theme.ts 에 있다. 모든 파일은 같은 버전끼리 배포할 것.
import { icon } from "./theme.ts";
import { PRIMARY_CHANNEL } from "./ui.ts";

export const EXCEL_ADMIN_URL = "https://aguking-excel.val.run/admin";

// 탭 목록. 각 패널은 data-tab 속성으로 어느 탭에 보일지 정한다.
export const ADMIN_TABS_HTML =
  `<nav class="tabbar" role="tablist" aria-label="관리 메뉴">
  <div class="rail-brand">aguking</div>
  <button class="tab" type="button" role="tab" data-tab-btn="stack">${
    icon("list-numbers")
  }<span>스택</span></button>
  <button class="tab" type="button" role="tab" data-tab-btn="history">${
    icon("history")
  }<span>기록</span></button>
  <button class="tab" type="button" role="tab" data-tab-btn="announce">${
    icon("speakerphone")
  }<span>공지</span></button>
  <button class="tab" type="button" role="tab" data-tab-btn="nightbot">${
    icon("robot")
  }<span>봇</span></button>
  <button class="tab" type="button" role="tab" data-tab-btn="police">${
    icon("shield")
  }<span>폴리스</span></button>
  <button class="tab" type="button" role="tab" data-tab-btn="api">${
    icon("chart-bar")
  }<span>API</span></button>
  <button class="tab" type="button" role="tab" data-tab-btn="settings">${
    icon("settings")
  }<span>설정</span></button>
  <div class="rail-sep"></div>
  <a class="tab rail-only" id="railExcel" href="${EXCEL_ADMIN_URL}">${
    icon("table")
  }<span>게스트 엑셀</span></a>
  <a class="tab rail-only" id="railMonitor" href="/monitor">${
    icon("device-tv")
  }<span>방송 화면</span></a>
</nav>`;

export const ADMIN_SIDE_JS = `
const ADMIN_TABS = ["stack", "history", "announce", "nightbot", "police", "api", "settings"];
const adminSideEl = document.getElementById("adminSide");
function showAdminTab(name) {
  if (!ADMIN_TABS.includes(name)) name = "stack";
  document.querySelectorAll("[data-tab-btn]").forEach(btn => {
    btn.setAttribute("aria-selected", btn.dataset.tabBtn === name ? "true" : "false");
  });
  document.querySelectorAll("[data-tab]").forEach(el => {
    el.classList.toggle("tab-off", el.dataset.tab !== name);
  });
  // 기록 탭에서는 오른쪽 패널 묶음이 비므로 자리도 차지하지 않게 숨긴다.
  adminSideEl.classList.toggle("tab-off", name === "history");
  if (name === "police" && typeof loadPoliceData === "function") {
    loadPoliceData(chInput.value.trim());
  }
  writePref("stack-admin-tab", name);
}
document.querySelectorAll("[data-tab-btn]").forEach(btn => {
  btn.onclick = () => showAdminTab(btn.dataset.tabBtn);
});
// Nightbot 연결 직후에는 Nightbot 탭을, 그 외에는 마지막으로 보던 탭을 연다.
showAdminTab(
  new URLSearchParams(window.location.search).has("nightbot")
    ? "nightbot"
    : readPref("stack-admin-tab") || "stack"
);

// Basic 인증은 브라우저가 로그인 정보를 기억하므로,
// 가짜 계정으로 한 번 인증시켜 저장된 정보를 덮어쓰는 방식으로 로그아웃한다.
const logoutBtn = document.getElementById("logoutBtn");
logoutBtn.onclick = async () => {
  if (!(await uiConfirm("로그아웃할까요?", "이 브라우저에 저장된 관리자 로그인 정보를 지워요.", "로그아웃"))) return;
  logoutBtn.disabled = true;
  const ch = chInput.value.trim();
  const next = "/admin?loggedout=1" + (ch ? "&ch=" + encodeURIComponent(ch) : "");
  const xhr = new XMLHttpRequest();
  xhr.open("GET", "/admin?logout=1", true, "__logout__", "logout");
  xhr.onloadend = () => window.location.replace(next);
  xhr.send();
};

const themeSeg = document.getElementById("themeSeg");
function paintThemeSeg() {
  const pref = getThemePref();
  themeSeg.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === pref)));
}
themeSeg.onclick = e => {
  const b = e.target.closest("button");
  if (!b) return;
  setThemePref(b.dataset.v);
  paintThemeSeg();
};
paintThemeSeg();

const stackItemsEl = document.getElementById("stackItems");
const stackHeadlineEl = document.getElementById("stackHeadline");
const sendStackBtn = document.getElementById("sendStackBtn");
const openAddBtn = document.getElementById("openAddBtn");
const announceMessageEl = document.getElementById("announceMessage");
const announceBtn = document.getElementById("announceBtn");
const announceCountEl = document.getElementById("announceCount");
const announceStatusEl = document.getElementById("announceStatus");
const announceAdminNameEl = document.getElementById("announceAdminName");
const announcePresetsEl = document.getElementById("announcePresets");
const presetSaveBtn = document.getElementById("presetSaveBtn");
const announceScheduleAtEl = document.getElementById("announceScheduleAt");
const announceScheduleBtn = document.getElementById("announceScheduleBtn");
const announceSchedulesEl = document.getElementById("announceSchedules");
const announceLogsEl = document.getElementById("announceLogs");
const announceRefreshBtn = document.getElementById("announceRefreshBtn");
const nightbotStatusEl = document.getElementById("nightbotStatus");
const nightbotDetailEl = document.getElementById("nightbotDetail");
const nightbotConnectBtn = document.getElementById("nightbotConnectBtn");
const nightbotDisconnectBtn = document.getElementById("nightbotDisconnectBtn");
let nightbotConnected = false;
let nightbotAccountName = "";
const youtubeStatusEl = document.getElementById("youtubeStatus");
const youtubeDetailEl = document.getElementById("youtubeDetail");
const youtubeTileEl = document.getElementById("youtubeTile");
const youtubeConnectBtn = document.getElementById("youtubeConnectBtn");
const youtubeDisconnectBtn = document.getElementById("youtubeDisconnectBtn");
const ytBanTargetEl = document.getElementById("ytBanTarget");
const ytBanKindEl = document.getElementById("ytBanKind");
const ytBanSecondsEl = document.getElementById("ytBanSeconds");
const ytBanBtn = document.getElementById("ytBanBtn");
const ytUnbanTargetEl = document.getElementById("ytUnbanTarget");
const ytUnbanBtn = document.getElementById("ytUnbanBtn");
const ytBanStatusEl = document.getElementById("ytBanStatus");
let announceCooldown = false;
let announceAdminDataTimer = null;
let announceDueTimer = null;

// 점검 모드 카드 스크립트는 admin_panels.ts ADMIN_MAINTENANCE_JS 로 옮겼다. (2026.09.30, 이 파일 80,000자 제한)

// ── 채널 설정: 매일 초기화 · 전용 key · Nightbot 명령어 ──
const chSetNameEl = document.getElementById("chSetName");
const autoResetToggle = document.getElementById("autoResetToggle");
const chKeyValueEl = document.getElementById("chKeyValue");
const chKeyRegenBtn = document.getElementById("chKeyRegenBtn");
const chKeyDeleteBtn = document.getElementById("chKeyDeleteBtn");
const chCmdListEl = document.getElementById("chCmdList");
const chSetStatusEl = document.getElementById("chSetStatus");
const EXCEL_ORIGIN = "https://aguking-excel.val.run";
let chSetChannel = "";
let chSetKey = null;

function escText(v) { return escHtml(v); } // theme.ts THEME_JS
// 채널별 Nightbot 설정 목록. 제목을 누르면 내용이 펼쳐지고(기본은 닫힘),
// 복사하거나 연결된 Nightbot 계정에 바로 등록·수정할 수 있다.
let chCmds = [];
function buildChannelCommands() {
  const enc = encodeURIComponent(chSetChannel);
  const validKey = (chSetKey && chSetKey !== "공용key") ? chSetKey : "";
  const keyParam = validKey ? "&key=" + validKey : "";
  const origin = location.origin;
  // Nightbot $(urlfetch ...)는 커스텀 헤더를 보낼 수 없어 ?key= 방식이 필수다.
  // 서버 간 호출(cron·toonation 중계·CF 워커)은 헤더(x-stack-key 등)를 쓸 것 (?key= 사용 시 Warning).
  // 채널 전용 key는 그 채널에만 통해서 노출 범위가 제한된다. 의심되면 위에서 다시 만들기.
  return [
    { label: "!스택 명령어", kind: "command", name: "!스택", needsKey: false,
      // 명령을 친 사람은 Nightbot 이 Nightbot-User 헤더로 알려 준다. 예전의 &u=$(eval …"$(user)"…) 는
      // 닉네임을 JS 문자열 안에 그대로 넣어서 따옴표가 든 닉네임이면 깨질 수 있어 뺐다. (1.3.0)
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=$(querystring)" + keyParam + ")" },
    { label: "스택 타이머", kind: "timer", name: "스택 타이머", needsKey: false,
      interval: "*/15 * * * *", enabled: true,
      text: "$(urlfetch " + origin + "/?ch=" + enc + ")" },
    { label: "!엑셀 명령어", kind: "command", name: "!엑셀", needsKey: true,
      text: "$(urlfetch " + EXCEL_ORIGIN + "/?ch=" + enc + "&q=$(querystring)" + (validKey ? "&key=" + validKey : "&key=채널key필요") + ")" },
    // 엑셀 타이머는 "!엑셀"(아무것도 안 붙인 것)과 같은 주소라 문구가 똑같다. (q= 빈 값)
    // 예전 타이머 주소(q=오늘)로 와도 excel.ts 가 타이머면 "!엑셀"과 같게 답하므로 다시 적용하지 않아도 된다.
    { label: "엑셀 타이머", kind: "timer", name: "엑셀 타이머", needsKey: true,
      interval: "*/30 * * * *", enabled: false, auto: true,
      text: "$(urlfetch " + EXCEL_ORIGIN + "/?ch=" + enc + "&q=" + (validKey ? "&key=" + validKey : "&key=채널key필요") + ")" },
    // !호출 진 → 텔레그램 알림 (call.ts, 1.5.0). 서버에도 같은 대상 5분 쿨타임이 있다.
    { label: "!호출 명령어", kind: "command", name: "!호출", needsKey: false, coolDown: 10,
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=호출%20$(querystring)" + keyParam + ")" },
    // !신고 → 텔레그램 긴급 알림 (report.ts, 2.0.0). 시청자 채팅 신고 접수.
    { label: "!신고 명령어", kind: "command", name: "!신고", needsKey: false, coolDown: 5,
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=신고%20$(querystring)" + keyParam + ")" },
    // !출석 → 시청자 출석체크 (engagement.ts, 2.2.0)
    { label: "!출석 명령어", kind: "command", name: "!출석", needsKey: false, coolDown: 5,
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=출석%20$(querystring)&user=$(user)" + keyParam + ")" },
    // !참여 → 시청자 즉석 추첨/룰렛 응모 (engagement.ts, 2.2.0)
    { label: "!참여 명령어", kind: "command", name: "!참여", needsKey: false, coolDown: 3,
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=참여%20$(querystring)&user=$(user)" + keyParam + ")" },
    // !수맘 → 오늘의 수맘 TOP 10 실시간 채팅 순위 (engagement.ts, 2.2.0)
    { label: "!수맘 명령어", kind: "command", name: "!수맘", needsKey: false, coolDown: 5,
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=수맘" + keyParam + ")" },
    // !수맘시청 → 오늘의 수맘 체류시간 순위 및 개인 시청기록 조회 (engagement.ts, 2.4.14)
    { label: "!수맘시청 명령어", kind: "command", name: "!수맘시청", needsKey: false, coolDown: 5,
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=수맘시청%20$(querystring)&user=$(user)" + keyParam + ")" },
    // !요약 → 실시간 방송 상황 AI/데이터 요약 (summary.ts, 2.2.0)
    { label: "!요약 명령어", kind: "command", name: "!요약", needsKey: false, coolDown: 5,
      text: "$(urlfetch " + origin + "/?ch=" + enc + "&q=요약" + keyParam + ")" }
  ];
}
function renderChannelCommands() {
  if (!chSetChannel) { chCmdListEl.innerHTML = ""; return; }
  chCmds = buildChannelCommands();
  chCmdListEl.innerHTML = chCmds.map((c, i) =>
    '<div class="cmd"><div class="cmd-head">' +
    '<button class="cmd-toggle" type="button" data-cmd-toggle="' + i + '" aria-expanded="false">' + svgIcon("chevron-right") + "<span>" + escText(c.label) + "</span></button>" +
    '<span class="cmd-btns">' +
    '<button class="icon-btn" type="button" data-copy-cmd="' + i + '" aria-label="' + escText(c.name) + ' 복사" title="복사">' + svgIcon("copy") + "</button>" +
    '<button class="btn btn-sm" type="button" data-apply-cmd="' + i + '">Nightbot에 적용</button>' +
    "</span></div>" +
    '<code id="chCmdText' + i + '" hidden>' + escText(c.text) + "</code></div>"
  ).join("") +
    (chSetKey ? "" : '<p class="cmd-note">전용 key가 없어서 key 자리에 "공용key"라고 적어 두었어요. 공용 key를 직접 넣거나 전용 key를 새로 만드세요. Nightbot에 적용하려면 전용 key가 있어야 해요.</p>');
  chCmdListEl.querySelectorAll("[data-cmd-toggle]").forEach(btn => {
    btn.onclick = () => {
      const i = Number(btn.dataset.cmdToggle);
      const code = document.getElementById("chCmdText" + i);
      code.hidden = !code.hidden;
      btn.setAttribute("aria-expanded", String(!code.hidden));
    };
  });
  chCmdListEl.querySelectorAll("[data-copy-cmd]").forEach(btn => {
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(chCmds[Number(btn.dataset.copyCmd)].text);
        showToast("복사했어요", ["Nightbot 명령어 응답 칸에 붙여넣으세요."]);
      } catch (e) {
        chSetStatusEl.textContent = "복사하지 못했어요. 제목을 눌러 펼친 뒤 직접 골라서 복사하세요.";
      }
    };
  });
  chCmdListEl.querySelectorAll("[data-apply-cmd]").forEach(btn => {
    btn.onclick = () => applyChannelCommand(chCmds[Number(btn.dataset.applyCmd)], btn);
  });
}
// 연결된 Nightbot 계정에 같은 이름의 명령어·타이머가 있으면 내용을 바꾸고, 없으면 새로 만든다.
// lists: 여러 개를 연달아 적용할 때 Nightbot 목록을 한 번만 받도록 같이 쓰는 저장 칸
// (이미 있는 타이머의 켜짐/꺼짐은 서버가 건드리지 않는다. 새로 만들 때만 c.enabled 를 쓴다)
async function upsertChannelItem(c, lists) {
  if (c.kind === "command") {
    if (!lists.commands) lists.commands = (await fetchJson(API + "admin/nightbot-commands")).commands || [];
    const found = lists.commands.find(x => x.name === c.name);
    await nbPost("admin/nightbot-commands", {
      action: "save",
      id: found ? found.id : "",
      name: c.name,
      message: c.text,
      // 이미 있는 명령어는 권한·쿨다운을 그대로 두고 내용(주소와 key)만 바꾼다.
      // 새로 만들 때는 항목에 적힌 쿨다운(없으면 5초)을 쓴다.
      userLevel: found && found.userLevel ? found.userLevel : "everyone",
      coolDown: found ? Math.max(5, found.coolDown) : (c.coolDown || 5)
    });
    return c.name + (found ? " 명령어를 고쳤어요" : " 명령어를 만들었어요");
  }
  if (!lists.timers) lists.timers = await fetchJson(API + "admin/nightbot-timers");
  const found = (lists.timers.timers || []).find(x => x.name === c.name);
  const saved = await nbPost("admin/nightbot-timers", {
    action: "save",
    id: found ? found.id : "",
    name: c.name,
    message: c.text,
    interval: found ? found.interval : c.interval,
    lines: found ? found.lines : 2,
    enabled: c.enabled
  });
  let msg = c.name + (found ? "를 고쳤어요" : "를 만들었어요" + (c.enabled ? "" : " (꺼진 상태)"));
  // 엑셀 타이머는 자동 켜기가 아직 없거나, 자동으로 고른 타이머가 Nightbot에서 지워졌으면 이 타이머로 지정한다.
  const autoGone = !lists.timers.auto || lists.timers.auto.missing;
  if (c.auto && autoGone && saved.timer && saved.timer.id) {
    await nbPost("admin/nightbot-timers", { action: "auto", timerId: saved.timer.id, channel: chSetChannel });
    lists.timers.auto = { timerId: saved.timer.id };
    msg += ", 엑셀 기록이 있는 날만 자동으로 켜지고 1시간 동안 기록이 없으면 꺼져요";
  }
  return msg;
}
async function applyChannelCommand(c, btn) {
  if (!nightbotConnected) {
    chSetStatusEl.textContent = "봇 탭에서 Nightbot을 먼저 연결하세요.";
    return;
  }
  if (c.needsKey && !chSetKey) {
    chSetStatusEl.textContent = "전용 key가 없어서 적용할 수 없어요. 위에서 전용 key를 먼저 만드세요.";
    return;
  }
  const account = nightbotAccountName || "연결된 계정";
  if (!(await uiConfirm(
    c.name + "을(를) Nightbot에 등록할까요?",
    "연결된 계정: " + account + "\\n같은 이름이 이미 있으면 " + chSetChannel + " 채널 기준으로 내용이 바뀌어요.",
    "등록"
  ))) return;
  btn.disabled = true;
  chSetStatusEl.textContent = c.name + " 적용하는 중이에요";
  try {
    chSetStatusEl.textContent = await upsertChannelItem(c, {});
  } catch (e) {
    chSetStatusEl.textContent = c.name + " 적용 실패: " + errorMessage(e);
  } finally {
    btn.disabled = false;
    loadNightbotCommands();
    loadNightbotTimers();
  }
}
// 전용 key 를 만들거나 다시 만든 직후: 명령어·타이머 6개(!호출·!신고 포함)를 한 번에 Nightbot 에 등록한다.
async function applyAllChannelItems() {
  const lists = {};
  const done = [], failed = [];
  chSetStatusEl.textContent = "Nightbot에 적용하는 중이에요";
  for (const c of buildChannelCommands()) {
    try {
      done.push(await upsertChannelItem(c, lists));
    } catch (e) {
      failed.push(c.name + " 실패: " + errorMessage(e));
    }
  }
  loadNightbotCommands();
  loadNightbotTimers();
  chSetStatusEl.textContent = failed.length
    ? "일부를 적용하지 못했어요. 아래 목록에서 해당 항목의 Nightbot에 적용을 다시 눌러 주세요."
    : "새 key로 Nightbot 명령어·타이머를 모두 바꿨어요.";
  showToast(failed.length ? "Nightbot에 일부만 적용했어요" : "Nightbot에 바로 적용했어요", done.concat(failed));
}
// 이 채널이 연결된 Nightbot 계정의 채널로 보이는지. (다른 채널용 key 를 만들 때 실수로 덮어쓰지 않게)
function looksLikeNightbotChannel(channel) {
  const account = String(nightbotAccountName || "").trim().toLowerCase();
  const ch = String(channel || "").toLowerCase();
  return channel === "${PRIMARY_CHANNEL}" || (!!account && ch.indexOf(account) >= 0);
}
let chKeyShown = false;
const chKeyShowBtn = document.getElementById("chKeyShowBtn");
const chKeyCopyBtn = document.getElementById("chKeyCopyBtn");
// 방송 중 화면 공유로 새지 않게 key 는 기본으로 가려 둔다.
function paintChannelKey() {
  const masked = !!chSetKey && !chKeyShown;
  chKeyValueEl.textContent = !chSetKey ? "없음 (공용 key 사용)" : masked ? "••••••••••••" : chSetKey;
  chKeyValueEl.classList.toggle("masked", masked);
  chKeyShowBtn.hidden = !chSetKey;
  chKeyCopyBtn.hidden = !chSetKey;
  chKeyShowBtn.innerHTML = svgIcon(chKeyShown ? "eye-off" : "eye");
  chKeyShowBtn.setAttribute("aria-label", chKeyShown ? "key 가리기" : "key 보기");
  chKeyShowBtn.setAttribute("aria-pressed", String(chKeyShown));
}
chKeyShowBtn.onclick = () => { chKeyShown = !chKeyShown; paintChannelKey(); };
chKeyCopyBtn.onclick = async () => {
  try {
    await navigator.clipboard.writeText(chSetKey || "");
    showToast("key를 복사했어요", ["붙여넣을 곳 말고는 보이지 않게 조심하세요."]);
  } catch (e) {
    chKeyShown = true;
    paintChannelKey();
    chSetStatusEl.textContent = "복사하지 못했어요. key를 보이게 해 두었으니 직접 골라서 복사하세요.";
  }
};
function renderChannelSettings(data) {
  if ((data.channel || "") !== chSetChannel) chKeyShown = false;
  chSetChannel = data.channel || "";
  chSetKey = data.key || null;
  chSetNameEl.textContent = data.channel || "";
  autoResetToggle.checked = !!data.autoReset;
  autoResetToggle.disabled = !chSetChannel;
  paintChannelKey();
  chKeyRegenBtn.textContent = chSetKey ? "다시 만들기" : "새로 만들기";
  chKeyDeleteBtn.hidden = !chSetKey;
  const list = Array.isArray(data.autoResetChannels) ? data.autoResetChannels : [];
  chSetStatusEl.textContent = "매일 06시에 비우는 채널: " + (list.length ? list.join(", ") : "없음");
  renderChannelCommands();
}
async function loadChannelSettings(ch) {
  const name = typeof ch === "string" ? ch.trim() : chSetChannel;
  if (!name) { renderChannelSettings({ channel: "" }); return; }
  try {
    renderChannelSettings(await fetchJson(API + "admin/channel-settings?ch=" + encodeURIComponent(name)));
  } catch (e) {
    chSetStatusEl.textContent = "채널 설정 오류: " + errorMessage(e);
  }
}
async function channelSettingsAction(body) {
  if (!chSetChannel) { chSetStatusEl.textContent = "위에서 채널을 먼저 고르세요."; return false; }
  chSetStatusEl.textContent = "바꾸는 중이에요";
  try {
    renderChannelSettings(await fetchJson(API + "admin/channel-settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({ channel: chSetChannel }, body))
    }));
    return true;
  } catch (e) {
    chSetStatusEl.textContent = "변경 실패: " + errorMessage(e);
    return false;
  }
}
autoResetToggle.addEventListener("change", async e => {
  const on = e.target.checked;
  if (!(await channelSettingsAction({ action: "auto-reset", on }))) e.target.checked = !on;
});
chKeyRegenBtn.onclick = async () => {
  if (!chSetChannel) { chSetStatusEl.textContent = "위에서 채널을 먼저 고르세요."; return; }
  const again = !!chSetKey;
  const box = document.createElement("div");
  let applySwitch = null;
  if (nightbotConnected) {
    const account = nightbotAccountName || "연결된 계정";
    box.innerHTML = '<label class="set-row"><span>Nightbot에도 바로 적용' +
      "<small>" + escText(account) + " 계정의 !스택·!엑셀·!호출·!신고 명령어와 스택·엑셀 타이머를 새 key로 등록해요. " +
      "다른 채널용 key라면 끄세요.</small></span>" +
      '<input class="switch" type="checkbox"></label>';
    applySwitch = box.querySelector("input");
    applySwitch.checked = looksLikeNightbotChannel(chSetChannel);
  } else {
    box.innerHTML = '<p class="card-note" style="margin:0">Nightbot이 연결되어 있지 않아서 key만 만들어요. 봇 탭에서 연결한 뒤 아래 목록의 Nightbot에 적용을 누르세요.</p>';
  }
  const r = await uiSheet({
    title: again ? "전용 key를 다시 만들까요?" : chSetChannel + " 전용 key를 만들까요?",
    text: again
      ? "지금 key는 바로 막혀요. 이 key를 쓰는 명령어는 새 key로 바꿔야 해요."
      : "이 key로는 이 채널의 스택과 엑셀만 바꿀 수 있어요.",
    content: box,
    actions: [{ id: "no", label: "취소" }, { id: "ok", label: again ? "다시 만들기" : "만들기", kind: again ? "danger" : "primary" }]
  });
  if (r !== "ok") return;
  const autoApply = !!(applySwitch && applySwitch.checked);
  if (!(await channelSettingsAction({ action: "regen-key" }))) return;
  if (autoApply) {
    await applyAllChannelItems();
  } else if (nightbotConnected) {
    chSetStatusEl.textContent = "key를 만들었어요. Nightbot에 넣으려면 아래 목록에서 Nightbot에 적용을 누르세요.";
  }
};
chKeyDeleteBtn.onclick = async () => {
  if (await uiConfirm("전용 key를 삭제할까요?", "이 key를 쓰는 Nightbot 명령어는 바로 막혀요.", "삭제", true)) {
    await channelSettingsAction({ action: "delete-key" });
  }
};

function setAnnounceAvailability() {
  const hasMessage = !!announceMessageEl.value.trim();
  announceMessageEl.disabled = !nightbotConnected;
  announceBtn.disabled = !nightbotConnected || announceCooldown || !hasMessage;
  presetSaveBtn.disabled = !hasMessage;
  announceScheduleBtn.disabled = !nightbotConnected || !hasMessage || !announceScheduleAtEl.value;
  sendStackBtn.disabled = !nightbotConnected || announceCooldown;
  sendStackBtn.title = nightbotConnected ? "현재 스택을 채팅으로 보냅니다." : "Nightbot을 먼저 연결해주세요.";
}
function formatNightbotExpiry(raw) {
  const ms = Number(raw);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return localDateText(ms, { year: true });
}
function paintNightbotTile(state) {
  const tile = document.getElementById("nightbotTile");
  tile.className = "tile" + (state === "ok" ? " h4" : state === "bad" ? " h2" : "");
  if (!state) tile.style.setProperty("--hue", "var(--c-text-3)");
  else tile.style.removeProperty("--hue");
}
async function loadNightbotStatus() {
  nightbotStatusEl.textContent = "연결 상태를 확인하는 중이에요";
  paintNightbotTile("");
  nightbotDetailEl.textContent = "";
  nightbotDetailEl.hidden = true;
  try {
    const data = await fetchJson(API + "admin/nightbot-status");
    nightbotConnected = !!data.connected;
    nightbotAccountName = data.displayName || "";
    if (nightbotConnected) {
      nightbotStatusEl.textContent = "연결됨";
      paintNightbotTile("ok");
      nightbotDetailEl.textContent = data.displayName ? data.displayName + (data.provider ? " (" + data.provider + ")" : "") : "";
      nightbotDetailEl.hidden = !data.displayName;
      nightbotConnectBtn.hidden = true;
      nightbotDisconnectBtn.hidden = !data.managed;
      announceStatusEl.textContent = "";
      announceStatusEl.className = "card-note";
    } else {
      nightbotStatusEl.textContent = data.configured ? "연결되지 않았어요" : "설정이 필요해요";
      paintNightbotTile(data.configured ? "" : "bad");
      nightbotDetailEl.textContent = data.configured ? "" : (data.message || "");
      nightbotDetailEl.hidden = !!data.configured;
      nightbotConnectBtn.textContent = data.configured ? "연결" : "설정 확인";
      nightbotConnectBtn.hidden = false;
      nightbotDisconnectBtn.hidden = true;
      announceStatusEl.textContent = data.configured
        ? "봇 탭에서 Nightbot을 연결하면 공지를 보낼 수 있어요."
        : "Val Town의 Nightbot OAuth 환경변수를 확인하세요.";
      announceStatusEl.className = "card-note" + (data.configured ? "" : " err");
    }
  } catch (e) {
    nightbotConnected = false;
    nightbotStatusEl.textContent = "연결 상태를 확인하지 못했어요";
    paintNightbotTile("bad");
    nightbotDetailEl.textContent = errorMessage(e);
    nightbotDetailEl.hidden = false;
    nightbotConnectBtn.hidden = false;
    nightbotConnectBtn.textContent = "다시 연결";
    nightbotDisconnectBtn.hidden = true;
  }
  setAnnounceAvailability();
  loadNightbotTimers();
  loadNightbotCommands();
  loadNightbotRegulars(); // admin_panels.ts ADMIN_REGULARS_JS
  loadOpsStatus();
}

// ── Nightbot 타이머 켜기/끄기 ──
const nbTimersListEl = document.getElementById("nbTimersList");
const nbTimersStatusEl = document.getElementById("nbTimersStatus");
const nbTimersRefreshBtn = document.getElementById("nbTimersRefreshBtn");

function escTimer(v) { return escHtml(v); } // theme.ts THEME_JS
const nbAutoBox = document.getElementById("nbAutoBox");
const nbAutoSelect = document.getElementById("nbAutoSelect");
const nbAutoStatus = document.getElementById("nbAutoStatus");
let nbAuto = null;

function renderNightbotAuto(timers, auto) {
  nbAuto = auto || null;
  nbAutoBox.hidden = !timers.length;
  nbAutoSelect.innerHTML = '<option value="">사용 안 함</option>' + timers.map(t =>
    '<option value="' + escTimer(t.id) + '"' + (nbAuto && nbAuto.timerId === t.id ? " selected" : "") + ">" +
    escTimer(t.name || "(이름 없음)") + "</option>"
  ).join("");
  if (!nbAuto) {
    nbAutoStatus.textContent = "고르면 그날(06시 기준) 엑셀에 기록이 생길 때 켜지고, 1시간 동안 새 기록이 없거나 기록이 없는 날은 꺼져요.";
    return;
  }
  if (nbAuto.missing) {
    nbAutoStatus.textContent = "자동으로 고른 타이머가 Nightbot에서 지워졌어요. 위 칸에서 타이머를 다시 고르세요.";
    return;
  }
  const day = nbAuto.day ? nbAuto.day.slice(5).replace("-", ".") : "";
  const idleMin = nbAuto.idleMinutes || 60;
  const idle = idleMin % 60 ? idleMin + "분" : idleMin / 60 + "시간";
  let text = nbAuto.channel + " 채널, 오늘(" + day + ") " +
    (nbAuto.hasData ? "마지막 기록 " + (kstClockText(nbAuto.lastAt) || "-") : "엑셀 기록 없음");
  if (nbAuto.override !== null && nbAuto.override !== undefined) {
    text += nbAuto.overrideSource === "nightbot"
      ? "\\nNightbot에서 직접 끈 걸 확인해서 오늘은 꺼 두고, 06시부터 다시 자동이에요."
      : "\\n오늘은 직접 " + (nbAuto.override ? "켠" : "끈") + " 상태로 두고, 06시부터 다시 자동이에요.";
  } else if (!nbAuto.hasData) {
    text += ", 꺼짐";
  } else if (nbAuto.active) {
    text += ", 켜짐" + (nbAuto.offAt ? "\\n" + kstClockText(nbAuto.offAt) + "까지 새 기록이 없으면 꺼져요." : "");
  } else {
    text += ", " + idle + " 동안 기록이 없어 꺼짐\\n새 기록이 생기면 다시 켜져요.";
  }
  if (nbAuto.error) text += "\\n마지막 처리 오류: " + nbAuto.error;
  nbAutoStatus.textContent = text + "\\n1분마다 확인해요. 여기서든 Nightbot에서든 직접 끄면 06시까지 꺼 둬요.";
}
// ISO 시각 → 한국시간 "HH:MM"
function kstClockText(iso) {
  const t = Date.parse(iso || "");
  return isFinite(t) ? new Date(t + 9 * 3600000).toISOString().slice(11, 16) : "";
}
nbAutoSelect.addEventListener("change", async () => {
  const timerId = nbAutoSelect.value;
  const channel = chInput.value.trim();
  if (timerId && !channel) { nbAutoStatus.textContent = "위에서 채널을 먼저 고르세요."; return; }
  if (timerId && !(await uiConfirm("이 타이머를 자동으로 켜고 끌까요?", channel + " 채널의 엑셀 기록을 기준으로 해요.", "자동으로"))) {
    nbAutoSelect.value = nbAuto ? nbAuto.timerId : "";
    return;
  }
  nbAutoSelect.disabled = true;
  nbAutoStatus.textContent = "설정하는 중이에요";
  try {
    await fetchJson(API + "admin/nightbot-timers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "auto", timerId, channel })
    });
    await loadNightbotTimers();
  } catch (e) {
    nbAutoStatus.textContent = "설정 실패: " + errorMessage(e);
  } finally {
    nbAutoSelect.disabled = false;
  }
});

function renderNightbotTimers(timers, auto) {
  renderNightbotAuto(timers, auto);
  if (!timers.length) {
    nbTimersListEl.innerHTML = "";
    nbTimersStatusEl.textContent = "만들어 둔 타이머가 없어요. 새 타이머로 추가하세요.";
    return;
  }
  nbTimersCache = timers;
  nbTimersListEl.innerHTML = timers.map(t =>
    '<div class="list-row nb-row' + (t.enabled ? "" : " off") + '">' +
    '<div class="grow"><div class="row-title">' + escTimer(t.name || "이름 없음") +
    (auto && auto.timerId === t.id ? '<span class="badge">엑셀 자동</span>' : "") + "</div>" +
    '<div class="row-sub">' + escTimer(t.intervalLabel) + ", 채팅 " + t.lines + "줄 이상</div>" +
    '<div class="row-msg">' + escTimer(t.message) + "</div></div>" +
    '<button class="btn btn-sm btn-quiet" type="button" data-edit-timer="' + escTimer(t.id) + '">편집</button>' +
    '<input class="switch" type="checkbox" aria-label="' + escTimer(t.name || "타이머") + ' 켜기" data-timer-id="' + escTimer(t.id) + '"' + (t.enabled ? " checked" : "") + ">" +
    "</div>"
  ).join("");
  const on = timers.filter(t => t.enabled).length;
  nbTimersStatusEl.textContent = "켜진 타이머 " + on + " / " + timers.length + "개. 스위치를 누르면 바로 켜지고 꺼져요.";
  nbTimersListEl.querySelectorAll("[data-edit-timer]").forEach(btn => {
    btn.onclick = () => openTimerEditor(nbTimersCache.find(t => t.id === btn.dataset.editTimer));
  });
  nbTimersListEl.querySelectorAll("[data-timer-id]").forEach(box => {
    box.addEventListener("change", async () => {
      const enabled = box.checked;
      box.disabled = true;
      nbTimersStatusEl.textContent = "바꾸는 중이에요";
      try {
        await fetchJson(API + "admin/nightbot-timers", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: box.dataset.timerId, enabled })
        });
        await loadNightbotTimers();
      } catch (e) {
        box.checked = !enabled;
        box.disabled = false;
        nbTimersStatusEl.textContent = "변경 실패: " + errorMessage(e);
      }
    });
  });
}
async function loadNightbotTimers() {
  if (!nightbotConnected) {
    nbTimersListEl.innerHTML = "";
    nbTimersStatusEl.textContent = "Nightbot을 연결하면 보여요.";
    return;
  }
  nbTimersStatusEl.textContent = "타이머를 불러오는 중이에요";
  try {
    const data = await fetchJson(API + "admin/nightbot-timers");
    renderNightbotTimers(Array.isArray(data.timers) ? data.timers : [], data.auto || null);
  } catch (e) {
    nbTimersListEl.innerHTML = "";
    nbTimersStatusEl.textContent = errorMessage(e);
  }
}
nbTimersRefreshBtn.onclick = () => loadNightbotTimers();
// ── Nightbot 타이머·명령어 편집 ──
let nbTimersCache = [];
let nbCommandsCache = [];
const nbTimerEditor = document.getElementById("nbTimerEditor");
const nbCmdEditor = document.getElementById("nbCmdEditor");
const nbCmdListEl = document.getElementById("nbCmdList");
const nbCmdStatusEl = document.getElementById("nbCmdStatus");
const NB_INTERVALS = [
  ["*/5 * * * *", "5분마다"], ["*/10 * * * *", "10분마다"], ["*/15 * * * *", "15분마다"],
  ["*/20 * * * *", "20분마다"], ["*/30 * * * *", "30분마다"], ["*/45 * * * *", "45분마다"],
  ["0 * * * *", "1시간마다"], ["0 */2 * * *", "2시간마다"], ["0 */3 * * *", "3시간마다"],
  ["0 */6 * * *", "6시간마다"], ["0 */12 * * *", "12시간마다"]
];
const NB_LEVELS = [
  ["everyone", "누구나"], ["subscriber", "구독자(멤버십) 이상"], ["regular", "레귤러 이상"],
  ["twitch_vip", "트위치 VIP 이상"], ["moderator", "모더레이터 이상"], ["owner", "방장만"]
];
function nbLevelLabel(v) {
  const f = NB_LEVELS.find(l => l[0] === v);
  return f ? f[1] : v;
}
function nbField(label, html) {
  return '<label class="nb-field"><span class="field-label">' + label + "</span>" + html + "</label>";
}
function nbSelect(id, list, value) {
  const opts = list.slice();
  if (value && !opts.some(o => o[0] === value)) opts.push([value, "사용자 지정 (" + value + ")"]);
  return '<div class="select-wrap"><select class="field" id="' + id + '">' + opts.map(o =>
    '<option value="' + escTimer(o[0]) + '"' + (o[0] === value ? " selected" : "") + ">" + escTimer(o[1]) + "</option>"
  ).join("") + "</select></div>";
}
function nbCounter(textarea, out) {
  const update = () => { out.textContent = textarea.value.length + " / 400"; };
  textarea.addEventListener("input", update);
  update();
}
async function nbPost(path, body) {
  return fetchJson(API + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}
function nbEditorButtons(prefix, isNew) {
  return '<div class="nb-actions">' +
    (isNew ? "" : '<button class="btn btn-danger" type="button" id="' + prefix + 'Delete">삭제</button>') +
    '<button class="btn" type="button" id="' + prefix + 'Cancel">취소</button>' +
    '<button class="btn btn-primary" type="button" id="' + prefix + 'Save">저장</button>' +
    "</div>";
}

function openTimerEditor(t) {
  const isNew = !t;
  t = t || { id: "", name: "", rawMessage: "", interval: "*/15 * * * *", lines: 2 };
  nbTimerEditor.innerHTML =
    '<p class="nb-edit-title">' + (isNew ? "새 타이머" : "타이머 편집") + "</p>" +
    nbField("이름", '<input class="field" type="text" id="nbTName" maxlength="100" value="' + escTimer(t.name) + '">') +
    nbField('메시지 <b id="nbTCount"></b>', '<textarea class="field mono" id="nbTMsg" maxlength="400" rows="4">' + escTimer(t.rawMessage) + "</textarea>") +
    '<div class="nb-row2">' +
    nbField("간격", nbSelect("nbTInterval", NB_INTERVALS, t.interval)) +
    nbField("최소 채팅 줄 수 (5분당)", '<input class="field" type="number" inputmode="numeric" id="nbTLines" min="0" max="1000" value="' + t.lines + '">') +
    "</div>" + nbEditorButtons("nbT", isNew);
  nbTimerEditor.hidden = false;
  nbCounter(document.getElementById("nbTMsg"), document.getElementById("nbTCount"));
  document.getElementById("nbTCancel").onclick = () => { nbTimerEditor.hidden = true; };
  document.getElementById("nbTSave").onclick = async () => {
    nbTimersStatusEl.textContent = "저장하는 중이에요";
    try {
      await nbPost("admin/nightbot-timers", {
        action: "save",
        id: t.id,
        name: document.getElementById("nbTName").value,
        message: document.getElementById("nbTMsg").value,
        interval: document.getElementById("nbTInterval").value,
        lines: Number(document.getElementById("nbTLines").value)
      });
      nbTimerEditor.hidden = true;
      await loadNightbotTimers();
      showToast(isNew ? "새 타이머를 추가했어요" : "타이머를 저장했어요", [nbTimersStatusEl.textContent]);
    } catch (e) {
      nbTimersStatusEl.textContent = "저장 실패: " + errorMessage(e);
    }
  };
  if (!isNew) {
    document.getElementById("nbTDelete").onclick = async () => {
      if (!(await uiConfirm(t.name + " 타이머를 삭제할까요?", "Nightbot에서도 바로 지워지고 되돌릴 수 없어요.", "삭제", true))) return;
      try {
        await nbPost("admin/nightbot-timers", { action: "delete", id: t.id });
        nbTimerEditor.hidden = true;
        await loadNightbotTimers();
      } catch (e) {
        nbTimersStatusEl.textContent = "삭제 실패: " + errorMessage(e);
      }
    };
  }
  nbTimerEditor.scrollIntoView({ block: "nearest", behavior: "smooth" });
  document.getElementById("nbTName").focus();
}

function renderNightbotCommands(commands) {
  nbCommandsCache = commands;
  if (!commands.length) {
    nbCmdListEl.innerHTML = "";
    nbCmdStatusEl.textContent = "만들어 둔 명령어가 없어요. 새 명령어로 추가하세요.";
    return;
  }
  nbCmdListEl.innerHTML = commands.map(c =>
    '<div class="list-row nb-row"><div class="grow">' +
    '<div class="row-title">' + escTimer(c.name) + "</div>" +
    '<div class="row-sub">' + escTimer(nbLevelLabel(c.userLevel)) + ", 쿨다운 " + c.coolDown + "초</div>" +
    '<div class="row-msg">' + escTimer(c.message) + "</div></div>" +
    '<button class="btn btn-sm btn-quiet" type="button" data-edit-cmd="' + escTimer(c.id) + '">편집</button></div>'
  ).join("");
  nbCmdStatusEl.textContent = "명령어 " + commands.length + "개. 편집을 누르면 여기서 바로 고칠 수 있어요.";
  nbCmdListEl.querySelectorAll("[data-edit-cmd]").forEach(btn => {
    btn.onclick = () => openCommandEditor(nbCommandsCache.find(c => c.id === btn.dataset.editCmd));
  });
}
async function loadNightbotCommands() {
  if (!nightbotConnected) {
    nbCmdListEl.innerHTML = "";
    nbCmdStatusEl.textContent = "Nightbot을 연결하면 보여요.";
    return;
  }
  nbCmdStatusEl.textContent = "명령어를 불러오는 중이에요";
  try {
    const data = await fetchJson(API + "admin/nightbot-commands");
    renderNightbotCommands(Array.isArray(data.commands) ? data.commands : []);
  } catch (e) {
    nbCmdListEl.innerHTML = "";
    nbCmdStatusEl.textContent = errorMessage(e);
  }
}
function openCommandEditor(c) {
  const isNew = !c;
  c = c || { id: "", name: "!", rawMessage: "", userLevel: "everyone", coolDown: 5 };
  nbCmdEditor.innerHTML =
    '<p class="nb-edit-title">' + (isNew ? "새 명령어" : "명령어 편집") + "</p>" +
    nbField("명령어", '<input class="field" type="text" id="nbCName" maxlength="100" placeholder="!스택" value="' + escTimer(c.name) + '">') +
    nbField('응답 <b id="nbCCount"></b>', '<textarea class="field mono" id="nbCMsg" maxlength="400" rows="4">' + escTimer(c.rawMessage) + "</textarea>") +
    '<div class="nb-row2">' +
    nbField("사용 권한", nbSelect("nbCLevel", NB_LEVELS, c.userLevel)) +
    nbField("쿨다운 (초)", '<input class="field" type="number" inputmode="numeric" id="nbCCool" min="5" max="86400" value="' + c.coolDown + '">') +
    "</div>" + nbEditorButtons("nbC", isNew);
  nbCmdEditor.hidden = false;
  nbCounter(document.getElementById("nbCMsg"), document.getElementById("nbCCount"));
  document.getElementById("nbCCancel").onclick = () => { nbCmdEditor.hidden = true; };
  document.getElementById("nbCSave").onclick = async () => {
    nbCmdStatusEl.textContent = "저장하는 중이에요";
    try {
      await nbPost("admin/nightbot-commands", {
        action: "save",
        id: c.id,
        name: document.getElementById("nbCName").value,
        message: document.getElementById("nbCMsg").value,
        userLevel: document.getElementById("nbCLevel").value,
        coolDown: Number(document.getElementById("nbCCool").value)
      });
      nbCmdEditor.hidden = true;
      await loadNightbotCommands();
      showToast(isNew ? "새 명령어를 추가했어요" : "명령어를 저장했어요", [nbCmdStatusEl.textContent]);
    } catch (e) {
      nbCmdStatusEl.textContent = "저장 실패: " + errorMessage(e);
    }
  };
  if (!isNew) {
    document.getElementById("nbCDelete").onclick = async () => {
      if (!(await uiConfirm(c.name + " 명령어를 삭제할까요?", "Nightbot에서도 바로 지워지고 되돌릴 수 없어요.", "삭제", true))) return;
      try {
        await nbPost("admin/nightbot-commands", { action: "delete", id: c.id });
        nbCmdEditor.hidden = true;
        await loadNightbotCommands();
      } catch (e) {
        nbCmdStatusEl.textContent = "삭제 실패: " + errorMessage(e);
      }
    };
  }
  nbCmdEditor.scrollIntoView({ block: "nearest", behavior: "smooth" });
  document.getElementById("nbCName").focus();
}
document.getElementById("nbTimerNewBtn").onclick = () => {
  if (!nightbotConnected) { nbTimersStatusEl.textContent = "위에서 Nightbot을 먼저 연결하세요."; return; }
  openTimerEditor(null);
};
document.getElementById("nbCmdNewBtn").onclick = () => {
  if (!nightbotConnected) { nbCmdStatusEl.textContent = "위에서 Nightbot을 먼저 연결하세요."; return; }
  openCommandEditor(null);
};
document.getElementById("nbCmdRefreshBtn").onclick = () => loadNightbotCommands();
// ── 상태 점검 ──
const opsListEl = document.getElementById("opsList");
function agoText(sec) {
  if (sec === null || sec === undefined) return "기록 없음";
  if (sec < 60) return sec + "초 전";
  if (sec < 3600) return Math.round(sec / 60) + "분 전";
  if (sec < 86400) return Math.round(sec / 3600) + "시간 전";
  return Math.round(sec / 86400) + "일 전";
}
function kstShort(iso) {
  const t = Date.parse(iso || "");
  if (!isFinite(t)) return "";
  const d = new Date(t + 9 * 3600000).toISOString();
  return d.slice(5, 10).replace("-", ".") + " " + d.slice(11, 16);
}
function opsRow(ok, title, detail) {
  return '<div class="ops-row' + (ok ? "" : " bad") + '"><i class="ops-dot" aria-label="' + (ok ? "정상" : "확인 필요") + '"></i><b>' + escTimer(title) + "</b><span>" + escTimer(detail) + "</span></div>";
}
async function loadOpsStatus() {
  try {
    const d = await fetchJson(API + "admin/ops-status");
    const rows = [];
    rows.push(opsRow(nightbotConnected, "Nightbot 연결", nightbotConnected ? (nightbotAccountName || "연결됨") : "연결 안 됨, 봇 탭에서 연결"));
    rows.push(opsRow(d.runDue.ok, "Cloudflare 크론 (예약 공지·엑셀 자동 타이머)",
      d.runDue.at ? "마지막 " + agoText(d.runDue.ageSec) : "기록 없음 · Worker 확인 필요"));
    (d.dailyReset || []).forEach(r => {
      rows.push(opsRow(r.ok, "06시 초기화 · " + r.channel,
        r.noRecord ? "다음 06시 실행 후 표시"
          : kstShort(r.at) + (r.ok ? "" : " · 오늘 실행 기록 없음")));
    });
    if (d.donation) {
      rows.push(opsRow(d.donation.ok !== false, "마지막 후원 수신",
        agoText(d.donation.ageSec) + (d.donation.ok === false && d.donation.message ? " · " + d.donation.message : "")));
    } else {
      rows.push(opsRow(true, "마지막 후원 수신", "아직 기록 없음"));
    }
    if (d.runs) {
      const pct = Math.floor(d.runs.count / d.runs.limit * 100);
      rows.push(opsRow(pct < 70, "Val Town 하루 실행 (추정)",
        d.runs.count.toLocaleString("ko-KR") + " / " + d.runs.limit.toLocaleString("ko-KR") + "회 (" + pct + "%) · 오전 9시 초기화"));
    }
    if (d.excelTimer) {
      const st = d.excelTimer.state || {};
      const last = st.hasData && st.lastAt ? "마지막 기록 " + kstClockText(st.lastAt) : "";
      let detail;
      if (st.override !== null && st.override !== undefined) {
        detail = (st.override ? "켜짐" : "꺼짐") + " · 오늘은 직접 설정" +
          (st.overrideSource === "nightbot" ? " (Nightbot에서 끔)" : "");
      } else if (st.applied === true) {
        detail = "켜짐" + (last ? " · " + last : "");
      } else if (st.applied === false) {
        detail = "꺼짐 · " + (st.hasData ? "1시간 동안 기록 없음" + (last ? " (" + last + ")" : "") : "오늘 기록 없음");
      } else {
        detail = "확인 전";
      }
      if (st.error) detail += " · 오류: " + st.error;
      rows.push(opsRow(!st.error, "엑셀 자동 타이머", detail));
    }
    opsListEl.innerHTML = rows.join("");
  } catch (e) {
    opsListEl.innerHTML = '<p class="card-note err">상태를 확인하지 못했어요: ' + escTimer(errorMessage(e)) + "</p>";
  }
}
document.getElementById("opsRefreshBtn").onclick = () => { loadNightbotStatus(); loadOpsStatus(); };

// ── 백업 불러오기 ──
const restoreFile = document.getElementById("restoreFile");
const backupStatusEl = document.getElementById("backupStatus");
document.getElementById("restoreBtn").onclick = () => { restoreFile.value = ""; restoreFile.click(); };
document.getElementById("backupBtn").onclick = () => {
  backupStatusEl.textContent = "백업 파일을 만드는 중이에요. 잠시 뒤 내려받기가 시작돼요.";
  window.location.href = "/admin/backup";
};
restoreFile.addEventListener("change", async () => {
  const file = restoreFile.files && restoreFile.files[0];
  if (!file) return;
  let text = "", data = null;
  try {
    text = await file.text();
    data = JSON.parse(text);
  } catch (e) {
    backupStatusEl.textContent = "백업 파일을 읽을 수 없어요.";
    return;
  }
  if (!data || data.type !== "aguking-stack-backup") {
    backupStatusEl.textContent = "이 서버에서 만든 백업 파일이 아니에요.";
    return;
  }
  const keys = Object.keys(data.blob || {}).length;
  const ex = data.excel || {};
  const exRows = ["excel_items", "excel_logs"].map(t => (ex[t] && ex[t].rows ? ex[t].rows.length : 0));
  const ok = await uiConfirm(
    kstShort(data.createdAt) + " 백업으로 되돌릴까요?",
    "스택·기록·설정 " + keys + "개를 백업 시점으로 되돌려요. 백업 뒤에 새로 생긴 채널·설정은 지워져요.\\n" +
    "엑셀 장부는 지금 내용을 지우고 백업 내용(현재 표 " + exRows[0] + "줄, 기록 " + exRows[1] + "줄)으로 바꿔요.\\n\\n" +
    "되돌리기 전에 지금 상태를 먼저 백업 받아 두는 걸 권해요.",
    "되돌리기",
    true
  );
  if (!ok) { backupStatusEl.textContent = ""; return; }
  backupStatusEl.textContent = "되돌리는 중이에요. 잠시 걸릴 수 있어요.";
  try {
    const r = await fetchJson(API + "admin/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: text
    });
    const ec = r.excel || {};
    backupStatusEl.textContent = "";
    showToast("백업으로 되돌렸어요", ["설정 " + r.keys + "개를 되돌리고 " + (r.removed || 0) + "개를 정리했어요.", "엑셀 현재 표 " + (ec.excel_items || 0) + "줄, 기록 " + (ec.excel_logs || 0) + "줄"]);
    load();
  } catch (e) {
    backupStatusEl.textContent = "되돌리지 못했어요: " + errorMessage(e);
  }
});

// ── ⏳ 선택 대기 후원 ──
const pendListEl = document.getElementById("pendList");
const pendStatusEl = document.getElementById("pendStatus");
const pendCardEl = document.getElementById("pendCard");
const pendCountEl = document.getElementById("pendCount");
let pendChannel = "";
async function loadPendingDonations(ch) {
  if (typeof ch === "string") pendChannel = ch.trim();
  if (!pendChannel) { pendListEl.replaceChildren(); pendCardEl.hidden = true; return; }
  try {
    const d = await fetchJson(API + "admin/donation-choices?ch=" + encodeURIComponent(pendChannel));
    const list = d.pending || [];
    // 처리가 중간에 멈춘 후원 (같은 후원이 다시 와도 적립하지 않고 보류 중)
    const held = d.held || [];
    const total = list.length + held.length;
    // 대기 중인 후원이 없으면 카드를 숨긴다. (있을 때만 눈에 띄게)
    pendCardEl.hidden = !total;
    pendCountEl.textContent = total ? String(total) : "";
    if (!total) { pendListEl.replaceChildren(); return; }
    pendListEl.innerHTML = held.map(h =>
      '<div class="pend-row"><div class="list-row"><span class="tile h2">' + svgIcon("x") + "</span>" +
      '<div class="pend-main"><div class="pend-name">' + escTimer(h.donor || "이름 없음") + ' <span class="num">' + Number(h.amount).toLocaleString("ko-KR") + "원</span></div>" +
      '<div class="card-hint">' + kstShort(h.at) + ", 적립이 중간에 멈춘 후원이에요. " +
      (h.changesText ? "이미 반영된 것: " + escTimer(h.changesText) : "반영된 것 없음") + "</div>" +
      '<div class="card-hint">' + escTimer(h.error) + "</div></div></div>" +
      '<div class="pend-actions">' +
      '<button class="btn btn-sm" type="button" data-held="' + escTimer(h.id) + '">확인 완료</button>' +
      "</div></div>"
    ).join("") + list.map(p =>
      '<div class="pend-row"><div class="list-row"><span class="tile h2">' + svgIcon("gift") + "</span>" +
      '<div class="pend-main"><div class="pend-name">' + escTimer(p.donor || "이름 없음") + ' <span class="num">' + Number(p.amount).toLocaleString("ko-KR") + "원</span></div>" +
      '<div class="card-hint">' + kstShort(p.at) + ", " + (p.active ? "채팅 선택 " + Math.ceil(p.remainingSec / 60) + "분 남음" : "채팅 선택 시간 지남") + "</div></div></div>" +
      '<div class="pend-actions">' +
      p.options.map(o => '<button class="btn btn-sm" type="button" data-pend="' + escTimer(p.id) + '" data-item="' + escTimer(o.item) + '" data-label="' + escTimer(o.item + " " + o.count) + '">' + escTimer(o.item) + ' <span class="num">' + o.count + "</span></button>").join("") +
      '<button class="btn btn-sm btn-danger" type="button" data-pend="' + escTimer(p.id) + '" data-item="" data-label="">적립 안 함</button>' +
      "</div></div>"
    ).join("");
    pendListEl.querySelectorAll("[data-held]").forEach(btn => {
      btn.onclick = async () => {
        const h = held.find(x => x.id === btn.dataset.held);
        const who = (h.donor || "후원자") + "님 " + Number(h.amount).toLocaleString("ko-KR") + "원";
        const ok = await uiConfirm(
          "확인 완료로 표시할까요?",
          who + " 후원이에요. 스택은 바뀌지 않아요. 빠진 만큼은 스택 탭에서 직접 더해 주세요. 표시한 뒤에는 같은 후원이 다시 와도 적립하지 않아요.",
          "확인 완료"
        );
        if (!ok) return;
        btn.disabled = true;
        try {
          const r = await nbPost("admin/donation-choices", { channel: pendChannel, held: h.id });
          showToast("처리했어요", [r.message]);
          load();
        } catch (e) {
          showToast("처리하지 못했어요", [errorMessage(e)]);
          btn.disabled = false;
        }
      };
    });
    pendListEl.querySelectorAll("[data-pend]").forEach(btn => {
      btn.onclick = async () => {
        const item = btn.dataset.item;
        const p = list.find(x => x.id === btn.dataset.pend);
        const who = (p.donor || "후원자") + "님 " + Number(p.amount).toLocaleString("ko-KR") + "원";
        const ok = item
          ? await uiConfirm(btn.dataset.label + "(으)로 적립할까요?", who + " 후원이에요. 흡연↔금연, 먹어↔먹지마 상쇄 규칙이 그대로 적용돼요.", "적립")
          : await uiConfirm("적립하지 않고 지울까요?", who + " 후원을 목록에서만 지워요. 스택은 바뀌지 않아요.", "지우기", true);
        if (!ok) return;
        btn.disabled = true;
        try {
          const r = await nbPost("admin/donation-choices", { channel: pendChannel, id: p.id, item: item || null });
          showToast("처리했어요", [r.message]);
          load();
        } catch (e) {
          showToast("처리하지 못했어요", [errorMessage(e)]);
          btn.disabled = false;
        }
      };
    });
  } catch (e) {
    pendCardEl.hidden = false;
    pendStatusEl.textContent = "선택 대기 후원을 불러오지 못했어요: " + errorMessage(e);
  }
}
document.getElementById("pendRefreshBtn").onclick = () => loadPendingDonations();


nightbotConnectBtn.onclick = () => {
  const ch = chInput.value.trim();
  window.location.href = API + "admin/nightbot-connect" + (ch ? "?ch=" + encodeURIComponent(ch) : "");
};
nightbotDisconnectBtn.onclick = async () => {
  if (!(await uiConfirm("Nightbot 연결을 해제할까요?", "공지, 후원 응답, 타이머·명령어 관리가 멈춰요. 다시 연결하면 돼요.", "해제", true))) return;
  nightbotDisconnectBtn.disabled = true;
  try {
    const data = await fetchJson(API + "admin/nightbot-disconnect", { method: "POST" });
    announceStatusEl.textContent = data.message || "Nightbot 연결을 해제했습니다.";
    announceStatusEl.className = "status announce-status";
    await loadNightbotStatus();
  } catch (e) {
    announceStatusEl.textContent = "연결 해제 실패: " + errorMessage(e);
    announceStatusEl.className = "status announce-status err";
  } finally {
    nightbotDisconnectBtn.disabled = false;
  }
};

// ── YouTube 연결·채금/해제 (youtube_mod.ts) ──
function paintYoutubeTile(state) {
  if (!youtubeTileEl) return;
  youtubeTileEl.className = "tile" + (state === "ok" ? " h4" : state === "bad" ? " h2" : "");
}
async function loadYoutubeStatus() {
  if (!youtubeStatusEl) return;
  youtubeStatusEl.textContent = "연결 상태를 확인하는 중이에요";
  paintYoutubeTile("");
  try {
    const data = await fetchJson(API + "admin/youtube-status");
    if (data.connected) {
      youtubeStatusEl.textContent = "연결됨" + (data.email ? " (" + data.email + ")" : "");
      paintYoutubeTile("ok");
      if (youtubeDetailEl) { youtubeDetailEl.textContent = data.warning || ""; youtubeDetailEl.hidden = !data.warning; }
      youtubeConnectBtn.hidden = true;
      youtubeDisconnectBtn.hidden = false;
    } else {
      youtubeStatusEl.textContent = data.configured ? "연결되지 않았어요" : "설정이 필요해요";
      paintYoutubeTile(data.configured ? "" : "bad");
      if (youtubeDetailEl) {
        youtubeDetailEl.textContent = data.configured ? "" : (data.message || "");
        youtubeDetailEl.hidden = !!data.configured;
      }
      youtubeConnectBtn.hidden = false;
      youtubeDisconnectBtn.hidden = true;
    }
  } catch (e) {
    youtubeStatusEl.textContent = "연결 상태를 확인하지 못했어요";
    paintYoutubeTile("bad");
    youtubeConnectBtn.hidden = false;
    youtubeDisconnectBtn.hidden = true;
  }
}
if (youtubeConnectBtn) {
  youtubeConnectBtn.onclick = () => {
    window.location.href = API + "admin/youtube-connect";
  };
}
if (youtubeDisconnectBtn) {
  youtubeDisconnectBtn.onclick = async () => {
    if (!(await uiConfirm("YouTube 연결을 해제할까요?", "채금/숨김 기능이 멈춰요. 다시 연결하면 돼요.", "해제", true))) return;
    youtubeDisconnectBtn.disabled = true;
    try {
      const data = await fetchJson(API + "admin/youtube-disconnect", { method: "POST" });
      if (ytBanStatusEl) ytBanStatusEl.textContent = data.message || "YouTube 연결을 해제했습니다.";
      await loadYoutubeStatus();
    } catch (e) {
      if (ytBanStatusEl) ytBanStatusEl.textContent = "연결 해제 실패: " + errorMessage(e);
    } finally {
      youtubeDisconnectBtn.disabled = false;
    }
  };
}
if (ytBanBtn) {
  ytBanBtn.onclick = async () => {
    const target = ytBanTargetEl.value.trim();
    if (!target) { if (ytBanStatusEl) ytBanStatusEl.textContent = "닉네임 또는 채널ID를 입력하세요."; return; }
    ytBanBtn.disabled = true;
    try {
      const data = await fetchJson(API + "admin/youtube-ban", {
        method: "POST",
        body: JSON.stringify({ target, kind: ytBanKindEl.value, seconds: Number(ytBanSecondsEl.value) || 300 }),
      });
      if (!data.ok) throw new Error(data.error || "채금 실패");
      if (ytBanStatusEl) ytBanStatusEl.textContent = "채금됨: " + (data.displayName || target) + " (" + data.channelId + ")";
    } catch (e) {
      if (ytBanStatusEl) ytBanStatusEl.textContent = "채금 실패: " + errorMessage(e);
    } finally {
      ytBanBtn.disabled = false;
    }
  };
}
if (ytUnbanBtn) {
  ytUnbanBtn.onclick = async () => {
    const target = ytUnbanTargetEl.value.trim();
    if (!target) { if (ytBanStatusEl) ytBanStatusEl.textContent = "해제할 채널ID 또는 banId를 입력하세요."; return; }
    ytUnbanBtn.disabled = true;
    try {
      const data = await fetchJson(API + "admin/youtube-unban", {
        method: "POST",
        body: JSON.stringify({ target }),
      });
      if (!data.ok) throw new Error(data.error || "해제 실패");
      if (ytBanStatusEl) ytBanStatusEl.textContent = "해제됨: " + target;
    } catch (e) {
      if (ytBanStatusEl) ytBanStatusEl.textContent = "해제 실패: " + errorMessage(e);
    } finally {
      ytUnbanBtn.disabled = false;
    }
  };
}

// 브라우저 시간 기준 "9월 28일 22:57" (24시간). 브라우저마다 다른 오전/오후 표기를 쓰지 않는다.
function localDateText(ms, opt) {
  const d = new Date(ms);
  const p = n => (n < 10 ? "0" : "") + n;
  return (opt && opt.year ? d.getFullYear() + "년 " : "") +
    (d.getMonth() + 1) + "월 " + d.getDate() + "일 " +
    p(d.getHours()) + ":" + p(d.getMinutes()) + (opt && opt.seconds ? ":" + p(d.getSeconds()) : "");
}
function formatAnnouncementDate(raw, withSeconds) {
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return String(raw || "");
  return localDateText(ms, { seconds: !!withSeconds });
}

function setDefaultScheduleTime() {
  if (announceScheduleAtEl.value) return;
  const d = new Date(Date.now() + 10 * 60 * 1000);
  d.setSeconds(0, 0);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  announceScheduleAtEl.value = local;
  setAnnounceAvailability();
}

function renderAnnouncementPresets(presets) {
  announcePresetsEl.replaceChildren();
  if (!presets || !presets.length) {
    const empty = document.createElement("p");
    empty.className = "card-note";
    empty.style.marginTop = "0";
    empty.textContent = "문구를 쓰고 문구 저장을 누르면 여기 모여요.";
    announcePresetsEl.appendChild(empty);
    return;
  }
  presets.forEach(preset => {
    const wrap = document.createElement("span");
    wrap.className = "preset";
    const useBtn = document.createElement("button");
    useBtn.type = "button";
    useBtn.className = "preset-use";
    useBtn.textContent = preset.message;
    useBtn.title = preset.message + " (누르면 입력칸에 넣어요)";
    useBtn.onclick = () => {
      announceMessageEl.value = preset.message;
      updateAnnounceCount();
      announceMessageEl.focus();
    };
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "preset-del";
    delBtn.innerHTML = svgIcon("x");
    delBtn.title = "문구 지우기";
    delBtn.setAttribute("aria-label", preset.message + " 문구 지우기");
    delBtn.onclick = async () => {
      if (!(await uiConfirm("이 문구를 지울까요?", preset.message, "지우기", true))) return;
      delBtn.disabled = true;
      try {
        await fetchJson(API + "admin/announcement-preset", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "delete", id: preset.id })
        });
        await loadAnnouncementAdminData(chInput.value.trim());
      } catch (e) {
        announceStatusEl.textContent = "문구를 지우지 못했어요: " + errorMessage(e);
        announceStatusEl.className = "status announce-status err";
      } finally {
        delBtn.disabled = false;
      }
    };
    wrap.append(useBtn, delBtn);
    announcePresetsEl.appendChild(wrap);
  });
}

function renderAnnouncementSchedules(schedules) {
  announceSchedulesEl.replaceChildren();
  const pending = (schedules || []).filter(s => s.status === "pending" || s.status === "sending");
  if (!pending.length) {
    const empty = document.createElement("p");
    empty.className = "card-note";
    empty.style.marginTop = "0";
    empty.textContent = "예약한 공지가 없어요.";
    announceSchedulesEl.appendChild(empty);
    return;
  }
  pending.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  pending.forEach(schedule => {
    const row = document.createElement("div");
    row.className = "list-row";
    const tile = document.createElement("span");
    tile.className = "tile";
    tile.innerHTML = svgIcon("clock");
    const body = document.createElement("div");
    body.className = "grow";
    const time = document.createElement("div");
    time.className = "row-title";
    time.textContent = formatAnnouncementDate(schedule.scheduledAt) + (schedule.status === "sending" ? " 보내는 중" : "");
    const msg = document.createElement("div");
    msg.className = "row-msg";
    msg.textContent = schedule.message;
    const who = document.createElement("div");
    who.className = "row-sub";
    who.textContent = schedule.createdBy || "관리자";
    body.append(time, msg, who);
    row.append(tile, body);
    if (schedule.status === "pending") {
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn btn-sm btn-danger";
      cancel.textContent = "취소";
      cancel.onclick = async () => {
        if (!(await uiConfirm("이 예약을 취소할까요?", formatAnnouncementDate(schedule.scheduledAt) + "\\n" + schedule.message, "예약 취소", true))) return;
        cancel.disabled = true;
        try {
          await fetchJson(API + "admin/announcement-schedule", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "cancel", id: schedule.id })
          });
          showToast("예약을 취소했어요", [schedule.message]);
          await loadAnnouncementAdminData(chInput.value.trim());
        } catch (e) {
          announceStatusEl.textContent = "예약을 취소하지 못했어요: " + errorMessage(e);
          announceStatusEl.className = "card-note err";
          cancel.disabled = false;
        }
      };
      row.appendChild(cancel);
    }
    announceSchedulesEl.appendChild(row);
  });
}

function renderAnnouncementLogs(logs) {
  announceLogsEl.replaceChildren();
  if (!logs || !logs.length) {
    const empty = document.createElement("p");
    empty.className = "card-note";
    empty.style.marginTop = "0";
    empty.textContent = "아직 보낸 공지가 없어요.";
    announceLogsEl.appendChild(empty);
    return;
  }
  logs.forEach(log => {
    const ok = log.status === "success";
    const row = document.createElement("div");
    row.className = "list-row";
    const tile = document.createElement("span");
    tile.className = "tile " + (ok ? "h4" : "h2");
    tile.innerHTML = svgIcon(ok ? "check" : "x");
    const body = document.createElement("div");
    body.className = "grow";
    const msg = document.createElement("div");
    msg.className = "log-text";
    // 서버가 실제로 보낸 문구를 그대로 저장한다. (공지·현재스택 전송 모두)
    msg.textContent = stripAnnouncePrefix(log.message);
    const meta = document.createElement("div");
    meta.className = "row-sub";
    meta.textContent = formatAnnouncementDate(log.time, true) + " " + (log.mode === "scheduled" ? "예약" : "바로") + " " + (log.actor || "관리자");
    body.append(msg, meta);
    if (log.error) {
      const err = document.createElement("div");
      err.className = "log-err";
      err.textContent = log.error;
      body.appendChild(err);
    }
    row.append(tile, body);
    announceLogsEl.appendChild(row);
  });
}
async function loadAnnouncementAdminData(ch) {
  if (!ch) return;
  try {
    const data = await fetchJson(API + "admin/announcement-data?ch=" + encodeURIComponent(ch));
    announceAdminNameEl.textContent = data.currentAdmin || "";
    renderAnnouncementPresets(data.presets || []);
    renderAnnouncementSchedules(data.schedules || []);
    renderAnnouncementLogs(data.logs || []);
  } catch (e) {
    announceLogsEl.replaceChildren();
    const err = document.createElement("p");
    err.className = "card-note err";
    err.textContent = "공지 정보를 불러오지 못했어요: " + errorMessage(e);
    announceLogsEl.appendChild(err);
  }
}

// 관리자 화면을 여러 창에 열어도 예약 공지 확인은 한 창에서만 돌린다.
// (같은 예약을 동시에 보내려다 겹치는 것을 줄인다)
const DUE_LOCK_KEY = "stack-admin-due-lock";
const DUE_LOCK_MS = 12000;
const adminTabId = Math.random().toString(36).slice(2) + Date.now().toString(36);
function claimDueLock() {
  try {
    const now = Date.now();
    const raw = localStorage.getItem(DUE_LOCK_KEY);
    if (raw) {
      const current = JSON.parse(raw);
      if (current && current.id !== adminTabId && now - current.at < DUE_LOCK_MS) {
        return false;
      }
    }
    localStorage.setItem(DUE_LOCK_KEY, JSON.stringify({ id: adminTabId, at: now }));
    return true;
  } catch {
    // localStorage 를 못 쓰면 예전처럼 이 창에서 확인한다.
    return true;
  }
}

async function runDueAnnouncements(silent) {
  try {
    const data = await fetchJson(API + "admin/announcement-run-due", { method: "POST" });
    if (data.processed) {
      await loadAnnouncementAdminData(chInput.value.trim());
      if (!silent) {
        announceStatusEl.textContent = "예약 공지 처리: 성공 " + data.sent + "건 / 실패 " + data.failed + "건";
        announceStatusEl.className = "status announce-status" + (data.failed ? " err" : "");
      }
      state.etag = "";
      load();
    }
  } catch (e) {
    if (!silent) {
      announceStatusEl.textContent = "예약 공지 확인 실패: " + errorMessage(e);
      announceStatusEl.className = "status announce-status err";
    }
  }
}

presetSaveBtn.onclick = async () => {
  const message = announceMessageEl.value.trim();
  if (!message) return;
  presetSaveBtn.disabled = true;
  try {
    const data = await fetchJson(API + "admin/announcement-preset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add", message })
    });
    announceStatusEl.textContent = data.message || "프리셋에 저장했습니다.";
    announceStatusEl.className = "status announce-status";
    await loadAnnouncementAdminData(chInput.value.trim());
  } catch (e) {
    announceStatusEl.textContent = "프리셋 저장 실패: " + errorMessage(e);
    announceStatusEl.className = "status announce-status err";
  } finally {
    setAnnounceAvailability();
  }
};

announceScheduleAtEl.addEventListener("input", setAnnounceAvailability);
announceScheduleBtn.onclick = async () => {
  const message = announceMessageEl.value.trim();
  const ch = chInput.value.trim();
  if (!message || !announceScheduleAtEl.value || !ch) return;
  const scheduledAt = new Date(announceScheduleAtEl.value);
  if (!Number.isFinite(scheduledAt.getTime())) {
    announceStatusEl.textContent = "예약 시간을 올바르게 입력해주세요.";
    announceStatusEl.className = "status announce-status err";
    return;
  }
  announceScheduleBtn.disabled = true;
  try {
    const data = await fetchJson(API + "admin/announcement-schedule", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "create",
        channel: ch,
        message,
        scheduledAt: scheduledAt.toISOString()
      })
    });
    announceStatusEl.textContent = (data.message || "공지를 예약했습니다.") + " " + formatAnnouncementDate(data.schedule && data.schedule.scheduledAt);
    announceStatusEl.className = "status announce-status";
    announceMessageEl.value = "";
    announceScheduleAtEl.value = "";
    updateAnnounceCount();
    setDefaultScheduleTime();
    await loadAnnouncementAdminData(ch);
  } catch (e) {
    announceStatusEl.textContent = "공지 예약 실패: " + errorMessage(e);
    announceStatusEl.className = "status announce-status err";
  } finally {
    setAnnounceAvailability();
  }
};

announceRefreshBtn.onclick = async () => {
  announceRefreshBtn.disabled = true;
  try {
    await runDueAnnouncements(true);
    await loadAnnouncementAdminData(chInput.value.trim());
  } finally {
    announceRefreshBtn.disabled = false;
  }
};

function looksLikeNameWithNumber(name) {
  return /(^|\\s)-?\\d+(?:\\.\\d+)?$/.test(name.trim());
}
function parseAmount(raw) {
  const s = String(raw).trim();
  if (!/^\\d+(?:\\.\\d{1,6})?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > 1000000000) return null;
  const rounded = Math.round(n * 1e6) / 1e6;
  if (rounded <= 0) return null;
  return String(rounded);
}

async function loadStack(ch, seq) {
  if (!ch) return;
  try {
    const data = await fetchJson(API + "api/stack?ch=" + encodeURIComponent(ch));
    if (seq !== loadSeq || ch !== chInput.value.trim()) return;
    renderStack(data.items || []);
  } catch (e) {
    if (seq !== loadSeq) return;
    stackItemsEl.replaceChildren();
    stackHeadlineEl.textContent = "스택을 불러오지 못했어요";
    setStatus("스택 불러오기 실패: " + errorMessage(e), true);
  }
}

// 제목: "스택 16개가 / 쌓여 있어요" (숫자는 모든 항목의 합)
function renderStackHeadline(items) {
  stackHeadlineEl.replaceChildren();
  if (!items.length) {
    stackHeadlineEl.append("쌓인 스택이", document.createElement("br"), "없어요");
    return;
  }
  const total = Math.round(items.reduce((sum, it) => sum + (Number(it.count) || 0), 0) * 1e6) / 1e6;
  const hl = document.createElement("span");
  hl.className = "hl";
  hl.textContent = formatCount(total) + "개";
  stackHeadlineEl.append("스택 ", hl, "가", document.createElement("br"), "쌓여 있어요");
}

function stepButton(cls, iconName, label) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.innerHTML = svgIcon(iconName);
  b.setAttribute("aria-label", label);
  return b;
}

function renderStack(items) {
  renderStackHeadline(items);
  stackItemsEl.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "stack-empty";
    empty.textContent = "항목 추가를 누르거나, 채팅에서 !스택 추가 흡연 처럼 입력하면 여기 쌓여요.";
    stackItemsEl.appendChild(empty);
    return;
  }
  items.forEach(it => {
    const row = document.createElement("div");
    row.className = "list-row stack-row";

    const nameBtn = document.createElement("button");
    nameBtn.type = "button";
    nameBtn.className = "stack-name";
    nameBtn.textContent = it.item;
    nameBtn.title = "이 항목의 기록만 보기";
    nameBtn.onclick = () => {
      showAdminTab("history");
      focusItem(it.item);
    };

    const stepper = document.createElement("div");
    stepper.className = "stepper";
    const minus = stepButton("step-btn", "minus", it.item + " 1 빼기");
    const plus = stepButton("step-btn plus", "plus", it.item + " 1 더하기");
    const countBtn = document.createElement("button");
    countBtn.type = "button";
    countBtn.className = "step-count";
    countBtn.textContent = formatCount(it.count);
    countBtn.setAttribute("aria-label", it.item + " 지금 " + formatCount(it.count) + "개. 눌러서 수량 직접 입력");
    stepper.append(minus, countBtn, plus);
    row.append(itemTile(it.item), nameBtn, stepper);

    // 누르자마자 숫자를 바꿔 보여주고, 서버 결과로 다시 맞춘다.
    let shown = Number(it.count) || 0;
    const bump = delta => {
      shown = Math.max(0, Math.round((shown + delta) * 1e6) / 1e6);
      countBtn.textContent = formatCount(shown);
    };
    minus.onclick = () => {
      bump(-1);
      runAction("차감", it.item, "1", { quiet: true });
    };
    plus.onclick = async () => {
      if (looksLikeNameWithNumber(it.item) && !(await uiConfirm(
        "이름 끝에 숫자가 있어요",
        "이 항목의 실제 이름은 “" + it.item + "”예요. 잘못 만들어진 항목이면 취소하고, 지운 뒤 새로 추가하세요.",
        "그대로 더하기"
      ))) return;
      bump(1);
      runAction("추가", it.item, "1", { quiet: true });
    };
    countBtn.onclick = () => openAmountSheet(it);
    stackItemsEl.appendChild(row);
  });
}

function amountField(labelText) {
  const wrap = document.createElement("div");
  const label = document.createElement("label");
  label.className = "field-label";
  label.textContent = labelText;
  const input = document.createElement("input");
  input.className = "field num";
  input.type = "text";
  input.inputMode = "decimal";
  input.autocomplete = "off";
  input.value = "1";
  input.id = "sheetAmount";
  label.htmlFor = input.id;
  const err = document.createElement("p");
  err.className = "field-error";
  err.setAttribute("role", "alert");
  input.addEventListener("input", () => { err.textContent = ""; });
  input.addEventListener("focus", () => input.select());
  wrap.append(label, input, err);
  return { wrap, input, err };
}

// 숫자를 누르면: 원하는 만큼 더하거나 빼고, 항목을 지운다.
async function openAmountSheet(it) {
  const f = amountField("몇 개를 바꿀까요?");
  const check = () => {
    if (parseAmount(f.input.value) !== null) return true;
    f.err.textContent = "0보다 큰 숫자를 넣으세요. 소수는 여섯째 자리까지 돼요.";
    f.input.focus();
    return false;
  };
  f.input.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      const primary = sheetEl && sheetEl.querySelector(".btn-primary");
      if (primary) primary.click();
    }
  });
  const choice = await uiSheet({
    title: it.item,
    text: "지금 " + formatCount(it.count) + "개예요.",
    content: f.wrap,
    actions: [
      { id: "delete", label: "삭제", kind: "danger-text" },
      { id: "sub", label: "빼기", validate: check },
      { id: "add", label: "더하기", kind: "primary", validate: check }
    ]
  });
  if (choice === "add" || choice === "sub") {
    runAction(choice === "add" ? "추가" : "차감", it.item, parseAmount(f.input.value));
  } else if (choice === "delete") {
    const ok = await uiConfirm(
      it.item + " 항목을 지울까요?",
      "지금 숫자 " + formatCount(it.count) + "개가 사라져요. 기록에는 남아요.",
      "삭제",
      true
    );
    if (ok) runAction("삭제", it.item);
  }
}

// 항목 추가: 자주 쓰는 항목을 누르거나 이름을 직접 입력한다.
const QUICK_ITEMS = ["흡연", "금연", "먹어", "먹지마", "짠", "오늘의 재미", "무서움 지수"];
function newItemNameProblem(name) {
  if (!name) return "항목을 고르거나 이름을 입력하세요.";
  if (name.length > 100) return "이름은 100자까지 쓸 수 있어요.";
  if (looksLikeNameWithNumber(name)) return "이름 끝에 숫자가 있어요. 수량은 아래 칸에 따로 넣으세요.";
  return "";
}
openAddBtn.onclick = async () => {
  const wrap = document.createElement("div");
  wrap.className = "add-sheet";
  let picked = "";
  const chips = document.createElement("div");
  chips.className = "quick-items";
  const nameLabel = document.createElement("label");
  nameLabel.className = "field-label";
  nameLabel.textContent = "다른 이름";
  const nameInput = document.createElement("input");
  nameInput.className = "field";
  nameInput.id = "sheetName";
  nameInput.autocomplete = "off";
  nameInput.placeholder = "오늘의 벌칙";
  nameLabel.htmlFor = nameInput.id;
  const f = amountField("수량");
  const paint = () => chips.querySelectorAll("button").forEach(b =>
    b.setAttribute("aria-pressed", String(b.dataset.name === picked)));
  QUICK_ITEMS.forEach(name => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip-btn";
    b.dataset.name = name;
    const tile = itemTile(name);
    tile.classList.add("tile-sm");
    b.append(tile, name);
    b.onclick = () => {
      picked = picked === name ? "" : name;
      nameInput.value = "";
      f.err.textContent = "";
      paint();
    };
    chips.appendChild(b);
  });
  nameInput.addEventListener("input", () => {
    picked = "";
    f.err.textContent = "";
    paint();
  });
  paint();
  wrap.append(chips, nameLabel, nameInput, f.wrap);
  const nameOf = () => picked || nameInput.value.trim();
  const check = () => {
    const problem = newItemNameProblem(nameOf());
    if (problem) { f.err.textContent = problem; return false; }
    if (parseAmount(f.input.value) === null) {
      f.err.textContent = "수량은 0보다 큰 숫자로 넣으세요.";
      f.input.focus();
      return false;
    }
    return true;
  };
  const r = await uiSheet({
    title: "항목 추가",
    content: wrap,
    actions: [{ id: "no", label: "취소" }, { id: "add", label: "추가", kind: "primary", validate: check }]
  });
  if (r === "add") runAction("추가", nameOf(), parseAmount(f.input.value));
};

// 스택 변경. 빠르게 여러 번 누를 수 있게, 화면 전체 새로고침은 마지막 변경 뒤 한 번만 한다.
let reloadTimer = null;
function scheduleReload(delay) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    state.etag = "";
    load();
  }, delay);
}
async function runAction(action, item, amount, opts) {
  const quiet = !!(opts && opts.quiet);
  const ch = chInput.value.trim();
  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }
  const body = { channel: ch, action };
  if (item !== undefined) body.item = item;
  if (amount !== undefined) body.amount = amount;
  try {
    const data = await fetchJson(API + "api/stack", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!quiet) showToast("처리했어요", [data.message]);
    scheduleReload(quiet ? 700 : 0);
  } catch (e) {
    showToast("처리하지 못했어요", [errorMessage(e)]);
    scheduleReload(0);
  }
}

document.getElementById("resetBtn").onclick = () => {
  const ch = chInput.value.trim();
  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }
  uiConfirm("스택을 모두 비울까요?", ch + " 채널의 모든 항목이 사라져요. 되돌릴 수 없어요.", "모두 비우기", true)
    .then(ok => { if (ok) runAction("초기화"); });
};
document.getElementById("resetHistoryBtn").onclick = () => {
  const ch = chInput.value.trim();
  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }
  uiConfirm("기록을 모두 지울까요?", ch + " 채널의 기록이 전부 사라져요. 되돌릴 수 없어요.", "모두 지우기", true)
    .then(ok => { if (ok) runAction("기록초기화"); });
};

function updateAnnounceCount() {
  announceCountEl.textContent = announceMessageEl.value.length + " / 380";
  setAnnounceAvailability();
}
announceMessageEl.addEventListener("input", updateAnnounceCount);
announceMessageEl.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    if (!announceBtn.disabled) announceBtn.click();
  }
});
announceBtn.onclick = async () => {
  const message = announceMessageEl.value.trim();
  if (!nightbotConnected) {
    announceStatusEl.textContent = "Nightbot을 먼저 연결해주세요.";
    announceStatusEl.className = "status announce-status err";
    return;
  }
  if (!message) {
    announceStatusEl.textContent = "공지 문구를 입력해주세요.";
    announceStatusEl.className = "status announce-status err";
    return;
  }
  announceCooldown = true;
  setAnnounceAvailability();
  announceStatusEl.textContent = "전송 중...";
  announceStatusEl.className = "status announce-status";
  try {
    const data = await fetchJson(API + "admin/announce", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, channel: chInput.value.trim() })
    });
    announceStatusEl.textContent = (data.message || "전송했습니다.") +
      (data.actor ? " · " + data.actor : "") +
      (data.logWarning ? " · " + data.logWarning : "") +
      " (Nightbot 제한: 5초당 1회)";
    announceMessageEl.value = "";
    updateAnnounceCount();
    await loadAnnouncementAdminData(chInput.value.trim());
    state.etag = "";
    load();
    setTimeout(() => {
      announceCooldown = false;
      setAnnounceAvailability();
    }, 5000);
  } catch (e) {
    announceCooldown = false;
    announceStatusEl.textContent = "공지 전송 실패: " + errorMessage(e);
    announceStatusEl.className = "status announce-status err";
    setAnnounceAvailability();
    loadNightbotStatus();
    await loadAnnouncementAdminData(chInput.value.trim());
    state.etag = "";
    load();
  }
};
updateAnnounceCount();

sendStackBtn.onclick = async () => {
  const ch = chInput.value.trim();
  if (!ch) {
    setStatus("채널을 입력해주세요.", true);
    return;
  }
  if (!nightbotConnected) {
    announceStatusEl.textContent = "Nightbot을 먼저 연결해주세요.";
    announceStatusEl.className = "status announce-status err";
    return;
  }
  // 공지와 같은 Nightbot 제한(5초당 1회)을 쓰므로 쿨다운을 함께 건다.
  announceCooldown = true;
  setAnnounceAvailability();
  setStatus("현재 스택 전송 중...");
  try {
    const data = await fetchJson(API + "admin/send-stack", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel: ch })
    });
    showToast(data.message || "채팅에 보냈어요", [
      data.sent || "",
      data.logWarning || ""
    ].filter(Boolean));
    setTimeout(() => {
      announceCooldown = false;
      setAnnounceAvailability();
    }, 5000);
  } catch (e) {
    announceCooldown = false;
    setStatus("스택 전송 실패: " + errorMessage(e), true);
    setAnnounceAvailability();
    loadNightbotStatus();
  }
  await loadAnnouncementAdminData(ch);
  state.etag = "";
  load();
};

const nightbotOAuthResult = new URLSearchParams(window.location.search).get("nightbot");
if (nightbotOAuthResult === "connected") {
  showToast("Nightbot을 연결했어요", ["이제 공지와 후원 응답을 보낼 수 있어요."]);
} else if (nightbotOAuthResult === "denied") {
  announceStatusEl.textContent = "Nightbot 연결 권한 승인이 취소되었습니다.";
  announceStatusEl.className = "status announce-status err";
} else if (nightbotOAuthResult === "error") {
  announceStatusEl.textContent = "Nightbot 연결 중 오류가 발생했습니다. 다시 연결해주세요.";
  announceStatusEl.className = "status announce-status err";
}

const monitorLinkEl = document.getElementById("monitorLink");
const excelLinkEl = document.getElementById("excelLink");
loadAdmin = async (ch, seq) => {
  const monitorHref = "/monitor?from=" + encodeURIComponent(ch);
  const excelHref = "${EXCEL_ADMIN_URL}?ch=" + encodeURIComponent(ch);
  monitorLinkEl.href = monitorHref;
  excelLinkEl.href = excelHref;
  document.getElementById("railMonitor").href = monitorHref;
  document.getElementById("railExcel").href = excelHref;
  await Promise.all([
    loadStack(ch, seq),
    loadAnnouncementAdminData(ch),
    loadMaintenanceStatus(ch),
    loadChannelSettings(ch),
    loadPendingDonations(ch),
    loadOpsStatus(),
    loadPoliceData(ch)
  ]);
};
setDefaultScheduleTime();
loadMaintenanceStatus(chInput.value);
loadNightbotStatus();
loadYoutubeStatus();
loadPoliceData(chInput.value);
setTimeout(() => runDueAnnouncements(true), 1200);
// 화면이 가려져 있으면(다른 탭·최소화) 서버를 부르지 않는다.
announceAdminDataTimer = setInterval(() => {
  if (document.hidden) return;
  loadAnnouncementAdminData(chInput.value.trim());
}, 30000);
announceDueTimer = setInterval(() => {
  if (document.hidden || !claimDueLock()) return;
  runDueAnnouncements(true);
}, 15000);
`;

export const ADMIN_POLICE_JS = `
let policeLogsData = [];
let policeTargetsData = [];
let policeBlockedData = [];
let policeEnvBlockedData = [];
let policeProtectedData = [];
let policeEnvProtectedData = [];

function escapePoliceHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function loadPoliceData(ch) {
  if (!ch) ch = chInput.value.trim();
  const statusEl = document.getElementById("policeStatus");
  if (statusEl) statusEl.textContent = "불러오는 중...";
  try {
    const data = await fetchJson(API + "admin/police-data?ch=" + encodeURIComponent(ch));
    if (!data || !data.ok) throw new Error(data && data.error || "불러오기 실패");

    const toggle = document.getElementById("policeEnabledToggle");
    if (toggle) toggle.checked = Boolean(data.enabled);

    policeTargetsData = Array.isArray(data.targets) ? data.targets : [];
    policeLogsData = Array.isArray(data.logs) ? data.logs : [];
    policeBlockedData = Array.isArray(data.blocked) ? data.blocked : [];
    policeEnvBlockedData = Array.isArray(data.envBlocked) ? data.envBlocked : [];
    policeProtectedData = Array.isArray(data.protectedTargets) ? data.protectedTargets : [];
    policeEnvProtectedData = Array.isArray(data.envProtected) ? data.envProtected : [];

    const targetCountEl = document.getElementById("policeTargetCount");
    if (targetCountEl) targetCountEl.textContent = policeTargetsData.length;
    const logCountEl = document.getElementById("policeLogCount");
    if (logCountEl) logCountEl.textContent = policeLogsData.length;
    const blockedCountEl = document.getElementById("policeBlockedCount");
    if (blockedCountEl) blockedCountEl.textContent = policeBlockedData.length;
    const protectedCountEl = document.getElementById("policeProtectedCount");
    if (protectedCountEl) protectedCountEl.textContent = policeProtectedData.length;

    renderPoliceBlacklist();
    renderPoliceProtected();
    renderPoliceTargets();
    renderPoliceLogs();

    if (statusEl) statusEl.textContent = "";
  } catch (e) {
    if (statusEl) {
      statusEl.textContent = "폴리스 데이터 조회 실패: " + errorMessage(e);
      statusEl.className = "card-note err";
    }
  }
}

function renderPoliceBlacklist() {
  const container = document.getElementById("policeBlackList");
  if (!container) return;
  if (!policeBlockedData.length) {
    container.innerHTML = '<span class="card-hint">등록된 차단 사용자가 없습니다.</span>';
    return;
  }
  container.innerHTML = policeBlockedData.map(u => {
    const isEnv = policeEnvBlockedData.some(x => String(x).toLowerCase() === String(u).toLowerCase());
    if (isEnv) {
      return '<span class="police-chip env">🛡️ ' + escapePoliceHtml(u) + ' <small style="font-size:11px;opacity:0.8;">(기본)</small></span>';
    }
    return '<span class="police-chip">🚫 ' + escapePoliceHtml(u) +
      ' <button type="button" title="차단 해제" data-unblock="' + escapePoliceHtml(u) + '">&times;</button></span>';
  }).join("");

  container.querySelectorAll("[data-unblock]").forEach(btn => {
    btn.onclick = async () => {
      const u = btn.dataset.unblock;
      if (!(await uiConfirm("차단을 해제할까요?", u + " 사용자의 신고 제한을 해제합니다.", "차단 해제"))) return;
      await runPoliceAction({ action: "unblock", caller: u });
    };
  });
}

function renderPoliceProtected() {
  const container = document.getElementById("policeProtectList");
  if (!container) return;
  if (!policeProtectedData.length) {
    container.innerHTML = '<span class="card-hint">등록된 보호 대상이 없습니다.</span>';
    return;
  }
  container.innerHTML = policeProtectedData.map(u => {
    const isEnv = policeEnvProtectedData.some(x => String(x).toLowerCase() === String(u).toLowerCase());
    if (isEnv) {
      return '<span class="police-chip env">🛡️ ' + escapePoliceHtml(u) + ' <small style="font-size:11px;opacity:0.8;">(기본)</small></span>';
    }
    return '<span class="police-chip">🛡️ ' + escapePoliceHtml(u) +
      ' <button type="button" title="보호 해제" data-unprotect="' + escapePoliceHtml(u) + '">&times;</button></span>';
  }).join("");

  container.querySelectorAll("[data-unprotect]").forEach(btn => {
    btn.onclick = async () => {
      const u = btn.dataset.unprotect;
      if (!(await uiConfirm("보호 대상을 해제할까요?", u + " 님을 보호 대상(신고 불가)에서 해제합니다.", "보호 해제"))) return;
      await runPoliceAction({ action: "unprotect", target: u });
    };
  });
}

function renderPoliceTargets() {
  const container = document.getElementById("policeTargetList");
  if (!container) return;
  if (!policeTargetsData.length) {
    container.innerHTML = '<p class="card-hint">이번 방송에 접수된 신고 대상이 없습니다.</p>';
    return;
  }
  container.innerHTML = policeTargetsData.map((t, idx) => {
    const reps = Array.isArray(t.reporters) ? t.reporters.join(", ") : "";
    return '<div class="police-target-item">' +
      '<div style="min-width:0;flex:1;">' +
        '<div style="display:flex;align-items:center;gap:6px;">' +
          '<b style="font-size:14px;">' + (idx + 1) + '. ' + escapePoliceHtml(t.target) + '</b>' +
          '<span class="badge" style="color:var(--c-danger);border-color:var(--c-danger);margin:0;">' + t.count + '명</span>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--c-text-3);margin-top:2px;">신고자: ' + escapePoliceHtml(reps) + '</div>' +
      '</div>' +
      '<button class="btn btn-sm btn-quiet" type="button" data-del-target="' + escapePoliceHtml(t.target) + '">초기화</button>' +
    '</div>';
  }).join("");

  container.querySelectorAll("[data-del-target]").forEach(btn => {
    btn.onclick = async () => {
      const target = btn.dataset.delTarget;
      if (!(await uiConfirm("신고 기록을 초기화할까요?", target + " 대상의 이번 방송 신고 기록을 지웁니다.", "초기화", true))) return;
      await runPoliceAction({ action: "resetTarget", target });
    };
  });
}

function renderPoliceLogs() {
  const container = document.getElementById("policeLogTableContainer");
  if (!container) return;
  const q = (document.getElementById("policeLogSearch")?.value || "").trim().toLowerCase();
  const filtered = policeLogsData.filter(it => {
    if (!q) return true;
    return (it.caller || "").toLowerCase().includes(q) ||
      (it.target || "").toLowerCase().includes(q) ||
      (it.reason || "").toLowerCase().includes(q);
  });

  if (!filtered.length) {
    container.innerHTML = '<p class="card-hint" style="padding:16px 0;text-align:center;">접수된 신고 기록이 없습니다.</p>';
    return;
  }

  let html = '<table class="police-table"><thead><tr>' +
    '<th style="width:85px;">시각(KST)</th>' +
    '<th style="width:120px;">신고자</th>' +
    '<th style="width:140px;">신고대상</th>' +
    '<th>신고사유</th>' +
    '<th style="width:60px;text-align:center;">누적</th>' +
    '<th style="width:165px;">조치</th>' +
    '</tr></thead><tbody>';

  html += filtered.map(it => {
    return '<tr>' +
      '<td style="white-space:nowrap;color:var(--c-text-3);font-size:12px;">' + escapePoliceHtml(it.atKst || "") + '</td>' +
      '<td style="white-space:nowrap;"><b>' + escapePoliceHtml(it.caller || "시청자") + '</b></td>' +
      '<td style="white-space:nowrap;"><span class="police-target-badge">' + escapePoliceHtml(it.target || "") + '</span></td>' +
      '<td style="white-space:nowrap;max-width:380px;overflow:hidden;text-overflow:ellipsis;" title="' + escapePoliceHtml(it.reason || "") + '">' + escapePoliceHtml(it.reason || "") + '</td>' +
      '<td style="white-space:nowrap;text-align:center;"><b class="num">' + (it.count || 1) + '회</b></td>' +
      '<td style="white-space:nowrap;"><div class="police-act-btns">' +
        '<button class="btn btn-sm btn-quiet" type="button" data-act-block="' + escapePoliceHtml(it.caller || "") + '" title="신고자 차단">차단</button>' +
        '<button class="btn btn-sm btn-quiet" type="button" data-act-del-target="' + escapePoliceHtml(it.target || "") + '" title="대상 기록 초기화">대상초기화</button>' +
        '<button class="btn btn-sm btn-quiet btn-del-log" type="button" data-act-del-log="' + escapePoliceHtml(it.id || "") + '" title="로그 항목 삭제">삭제</button>' +
      '</div></td>' +
      '</tr>';
  }).join("");

  html += '</tbody></table>';
  container.innerHTML = html;

  container.querySelectorAll("[data-act-block]").forEach(btn => {
    btn.onclick = async () => {
      const u = btn.dataset.actBlock;
      if (!u || u === "시청자") return;
      if (!(await uiConfirm("신고자를 차단할까요?", u + " 님을 블랙리스트에 추가하여 신고 권한을 제한합니다.", "차단"))) return;
      await runPoliceAction({ action: "block", caller: u });
    };
  });
  container.querySelectorAll("[data-act-del-target]").forEach(btn => {
    btn.onclick = async () => {
      const target = btn.dataset.actDelTarget;
      if (!(await uiConfirm("신고 기록을 초기화할까요?", target + " 대상의 신고 집계와 로그를 삭제합니다.", "초기화", true))) return;
      await runPoliceAction({ action: "resetTarget", target });
    };
  });
  container.querySelectorAll("[data-act-del-log]").forEach(btn => {
    btn.onclick = async () => {
      const logId = btn.dataset.actDelLog;
      await runPoliceAction({ action: "deleteLog", logId });
    };
  });
}

async function runPoliceAction(payload) {
  const ch = chInput.value.trim();
  const statusEl = document.getElementById("policeStatus");
  if (statusEl) {
    statusEl.textContent = "처리 중...";
    statusEl.className = "card-note";
  }
  try {
    const res = await fetchJson(API + "admin/police-action", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, channel: ch })
    });
    if (!res || !res.ok) throw new Error(res && res.error || "요청 실패");
    showToast("처리 완료", [res.message || "정상적으로 반영되었습니다."]);
    await loadPoliceData(ch);
  } catch (e) {
    if (statusEl) {
      statusEl.textContent = "작업 실패: " + errorMessage(e);
      statusEl.className = "card-note err";
    }
  }
}

document.getElementById("policeRefreshBtn")?.addEventListener("click", () => {
  loadPoliceData(chInput.value.trim());
});

document.getElementById("policeEnabledToggle")?.addEventListener("change", function() {
  runPoliceAction({ action: "toggle", enabled: this.checked });
});

document.getElementById("policeResetAllBtn")?.addEventListener("click", async () => {
  if (!(await uiConfirm("신고 기록을 전체 초기화할까요?", "이번 방송의 모든 누적 신고 현황과 상세 접수 기록이 초기화됩니다. 되돌릴 수 없어요.", "전체 초기화", true))) return;
  await runPoliceAction({ action: "resetAll" });
});

document.getElementById("policeBlackAddBtn")?.addEventListener("click", () => {
  const input = document.getElementById("policeBlackInput");
  const val = (input?.value || "").trim();
  if (!val) return;
  runPoliceAction({ action: "block", caller: val }).then(() => {
    if (input) input.value = "";
  });
});

document.getElementById("policeBlackInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    document.getElementById("policeBlackAddBtn")?.click();
  }
});

document.getElementById("policeProtectAddBtn")?.addEventListener("click", () => {
  const input = document.getElementById("policeProtectInput");
  const val = (input?.value || "").trim();
  if (!val) return;
  runPoliceAction({ action: "protect", target: val }).then(() => {
    if (input) input.value = "";
  });
});

document.getElementById("policeProtectInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    document.getElementById("policeProtectAddBtn")?.click();
  }
});

document.getElementById("policeLogSearch")?.addEventListener("input", () => {
  renderPoliceLogs();
});

// ── YouTube 숨겨진 사용자 명단 대조기 (Match Tool) ──────────────────
let banMatchItems = [];
let banMatchFilter = "all";

function renderBanMatchTable() {
  const container = document.getElementById("banMatchTableContainer");
  if (!container) return;
  const q = (document.getElementById("banMatchSearch")?.value || "").trim().toLowerCase();

  const filtered = banMatchItems.filter(item => {
    if (banMatchFilter === "matched" && item.status !== "matched") return false;
    if (banMatchFilter === "studio_only" && item.status !== "studio_only") return false;
    if (banMatchFilter === "bot_only" && item.status !== "bot_only") return false;

    if (!q) return true;
    return (item.displayName || "").toLowerCase().includes(q) ||
      (item.channelId || "").toLowerCase().includes(q) ||
      (item.handle || "").toLowerCase().includes(q) ||
      (item.reason || "").toLowerCase().includes(q);
  });

  if (!filtered.length) {
    container.innerHTML = '<p class="card-hint" style="padding:16px 0;text-align:center;">조건에 일치하는 대조 결과가 없습니다.</p>';
    return;
  }

  let html = '<table class="police-table"><thead><tr>' +
    '<th style="width:110px;">상태</th>' +
    '<th style="width:160px;">시청자(이름/핸들)</th>' +
    '<th style="width:170px;">채널 ID</th>' +
    '<th>제재 사유</th>' +
    '<th style="width:150px;white-space:nowrap;">제재 일시(KST)</th>' +
    '<th style="width:110px;text-align:center;">관리 작업</th>' +
    '</tr></thead><tbody>';

  html += filtered.map(item => {
    let statusBadge = '';
    if (item.status === 'matched') {
      statusBadge = '<span class="badge" style="color:var(--c-go);border-color:var(--c-go);margin:0;">' + escapePoliceHtml(item.statusLabel || "🟢 일치") + '</span>';
    } else if (item.status === 'studio_only') {
      statusBadge = '<span class="badge" style="color:var(--c-warn);border-color:var(--c-warn);margin:0;">' + escapePoliceHtml(item.statusLabel || "🟡 유튜브 단독") + '</span>';
    } else {
      statusBadge = '<span class="badge" style="color:var(--c-danger);border-color:var(--c-danger);margin:0;">' + escapePoliceHtml(item.statusLabel || "🔴 봇 단독") + '</span>';
    }

    const channelLink = item.channelId && item.channelId.startsWith("UC")
      ? '<a href="https://www.youtube.com/channel/' + encodeURIComponent(item.channelId) + '" target="_blank" rel="noopener noreferrer" style="color:var(--c-accent);text-decoration:none;">' + escapePoliceHtml(item.channelId) + '</a>'
      : (item.channelId ? escapePoliceHtml(item.channelId) : '<span style="color:var(--c-text-3);">-</span>');

    let actionBtn = '';
    if (item.status === 'studio_only') {
      actionBtn = '<button class="btn btn-sm btn-quiet" type="button" data-sync-studio="' + escapePoliceHtml(item.channelId || item.displayName) + '" data-sync-name="' + escapePoliceHtml(item.displayName) + '" title="봇 영구 DB에 등록">+ 봇DB 등록</button>';
    } else {
      actionBtn = '<button class="btn btn-sm btn-quiet" type="button" data-unban-target="' + escapePoliceHtml(item.channelId || item.displayName) + '" title="차단 해제">해제</button>';
    }

    return '<tr>' +
      '<td style="white-space:nowrap;">' + statusBadge + '</td>' +
      '<td style="white-space:nowrap;"><b>' + escapePoliceHtml(item.displayName) + '</b>' + (item.handle ? ' <small style="color:var(--c-text-3);">(' + escapePoliceHtml(item.handle) + ')</small>' : '') + '</td>' +
      '<td style="white-space:nowrap;font-family:monospace;font-size:12px;">' + channelLink + '</td>' +
      '<td style="max-width:320px;overflow:hidden;text-overflow:ellipsis;" title="' + escapePoliceHtml(item.reason || "") + '">' + escapePoliceHtml(item.reason || "-") + '</td>' +
      '<td style="white-space:nowrap;font-size:12px;color:var(--c-text-2);">' + escapePoliceHtml(item.bannedAt || "-") + '</td>' +
      '<td style="white-space:nowrap;text-align:center;">' + actionBtn + '</td>' +
      '</tr>';
  }).join("");

  html += '</tbody></table>';
  container.innerHTML = html;

  // 동기화 등록 버튼 이벤트
  container.querySelectorAll("[data-sync-studio]").forEach(btn => {
    btn.onclick = async () => {
      const cid = btn.dataset.syncStudio;
      const dName = btn.dataset.syncName || cid;
      btn.disabled = true;
      btn.textContent = "등록 중...";
      try {
        const res = await fetchJson(API + "admin/youtube-permanent-ban-save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channelId: cid, displayName: dName, reason: "유튜브 스튜디오 직접 등록 동기화" })
        });
        if (!res || !res.ok) throw new Error(res && res.error || "등록 실패");
        const it = banMatchItems.find(x => (x.channelId === cid || x.displayName === dName));
        if (it) {
          it.status = "matched";
          it.statusLabel = "🟢 일치 (동기화 완료)";
          it.reason = "유튜브 스튜디오 직접 등록 동기화";
        }
        renderBanMatchTable();
      } catch (err) {
        alert("동기화 등록 실패: " + errorMessage(err));
        btn.disabled = false;
        btn.textContent = "+ 봇DB 등록";
      }
    };
  });

  // 차단 해제 버튼 이벤트
  container.querySelectorAll("[data-unban-target]").forEach(btn => {
    btn.onclick = async () => {
      const target = btn.dataset.unbanTarget;
      if (!(await uiConfirm("차단 해제 확인", target + " 대상의 차단을 해제하시겠습니까?", "해제", false))) return;
      btn.disabled = true;
      btn.textContent = "해제 중...";
      try {
        const res = await fetchJson(API + "admin/youtube-unban", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target })
        });
        if (!res || !res.ok) throw new Error(res && res.error || "해제 실패");
        banMatchItems = banMatchItems.filter(x => x.channelId !== target && x.displayName !== target);
        renderBanMatchTable();
      } catch (err) {
        alert("차단 해제 실패: " + errorMessage(err));
        btn.disabled = false;
        btn.textContent = "해제";
      }
    };
  });
}

async function runBanMatching() {
  const inputEl = document.getElementById("banMatchInput");
  const statusEl = document.getElementById("banMatchStatus");
  const input = (inputEl?.value || "").trim();
  if (!input) {
    alert("YouTube 스튜디오의 숨겨진 사용자 명단을 붙여넣어 주세요.");
    inputEl?.focus();
    return;
  }
  if (statusEl) {
    statusEl.textContent = "명단 대조 분석 중...";
    statusEl.className = "card-hint";
  }

  try {
    const res = await fetchJson(API + "admin/youtube-match-bans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input })
    });
    if (!res || !res.ok) throw new Error(res && res.error || "분석 실패");

    banMatchItems = Array.isArray(res.items) ? res.items : [];

    const summary = res.summary || {};
    document.getElementById("banMatchMatchedCount").textContent = summary.matchedCount || 0;
    document.getElementById("banMatchStudioOnlyCount").textContent = summary.studioOnlyCount || 0;
    document.getElementById("banMatchBotOnlyCount").textContent = summary.botOnlyCount || 0;
    document.getElementById("banMatchBotTotalCount").textContent = summary.totalBot || 0;

    document.getElementById("banMatchSummaryGrid").style.display = "grid";
    document.getElementById("banMatchFilterBar").style.display = "flex";

    renderBanMatchTable();
    if (statusEl) {
      statusEl.textContent = "분석 완료 (" + (summary.analyzedAt || "") + ")";
      statusEl.className = "card-hint";
    }
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = "분석 오류: " + errorMessage(err);
      statusEl.className = "card-note err";
    }
  }
}

async function loadBotPermanentBans() {
  const statusEl = document.getElementById("banMatchStatus");
  if (statusEl) {
    statusEl.textContent = "봇 영구 숨김 목록 불러오는 중...";
    statusEl.className = "card-hint";
  }
  try {
    const res = await fetchJson(API + "admin/youtube-permanent-bans");
    if (!res || !res.ok) throw new Error(res && res.error || "조회 실패");

    const bans = Array.isArray(res.bans) ? res.bans : [];
    banMatchItems = bans.map(b => ({
      status: "bot_only",
      statusLabel: "🔴 봇 DB 등록",
      displayName: b.displayName || b.channelId,
      channelId: b.channelId,
      reason: b.reason || "영구 숨김 (/ban)",
      bannedAt: b.kstTime || "-",
      timestamp: b.timestamp || 0,
      kind: "permanent"
    }));

    document.getElementById("banMatchMatchedCount").textContent = "0";
    document.getElementById("banMatchStudioOnlyCount").textContent = "0";
    document.getElementById("banMatchBotOnlyCount").textContent = bans.length;
    document.getElementById("banMatchBotTotalCount").textContent = bans.length;

    document.getElementById("banMatchSummaryGrid").style.display = "grid";
    document.getElementById("banMatchFilterBar").style.display = "flex";

    renderBanMatchTable();
    if (statusEl) {
      statusEl.textContent = "봇 영구 DB " + bans.length + "명 조회 완료";
      statusEl.className = "card-hint";
    }
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = "조회 실패: " + errorMessage(err);
      statusEl.className = "card-note err";
    }
  }
}

document.getElementById("banMatchBtn")?.addEventListener("click", runBanMatching);
document.getElementById("banLoadPermBtn")?.addEventListener("click", loadBotPermanentBans);
document.getElementById("banMatchClearBtn")?.addEventListener("click", () => {
  const inputEl = document.getElementById("banMatchInput");
  if (inputEl) inputEl.value = "";
  const statusEl = document.getElementById("banMatchStatus");
  if (statusEl) statusEl.textContent = "";
  banMatchItems = [];
  document.getElementById("banMatchSummaryGrid").style.display = "none";
  document.getElementById("banMatchFilterBar").style.display = "none";
  const container = document.getElementById("banMatchTableContainer");
  if (container) container.innerHTML = "";
});

document.querySelectorAll("[data-match-filter]").forEach(btn => {
  btn.addEventListener("click", () => {
    banMatchFilter = btn.dataset.matchFilter || "all";
    document.querySelectorAll("[data-match-filter]").forEach(b => {
      b.className = b.dataset.matchFilter === banMatchFilter ? "btn btn-sm btn-primary" : "btn btn-sm btn-quiet";
    });
    renderBanMatchTable();
  });
});

document.getElementById("banMatchSearch")?.addEventListener("input", () => {
  renderBanMatchTable();
});

document.getElementById("banMatchCsvBtn")?.addEventListener("click", () => {
  if (!banMatchItems.length) {
    alert("내보낼 대조 결과 데이터가 없습니다.");
    return;
  }
  const rows = [
    ["상태", "시청자(이름)", "핸들", "채널ID", "제재사유", "제재일시(KST)"]
  ];
  for (const it of banMatchItems) {
    rows.push([
      it.statusLabel || it.status,
      it.displayName || "",
      it.handle || "",
      it.channelId || "",
      it.reason || "",
      it.bannedAt || ""
    ]);
  }
  const csvContent = rows.map(r => r.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(",")).join("\\r\\n");
  const blob = new Blob(["\\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const u = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = u;
  a.download = "youtube_hidden_ban_match_" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(u);
});
`;