/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.22 Ver. 1.9.11
// ui.ts — 공통 상수/검증, 모니터(방송 화면용) 화면.
// 색·글꼴·부품은 ./theme.ts 에 있다.
// Admin 화면은 ./admin_ui.ts, Admin 조각은 ./admin_parts.ts 로 분리했다.
import { FONT_STACK, icon, THEME_CSS, THEME_JS, themeHead } from "./theme.ts";

// 공통 상수·입력 검사는 ./shared.ts 로 옮겼다. 예전 import 가 깨지지 않게 여기서 다시 내보낸다.
import { EMOJI_MAP, label, PRIMARY_CHANNEL } from "./shared.ts";
export {
  EMOJI_MAP,
  isSafeChannelName,
  isSafeItemName,
  label,
  normalizeChannel,
  PRIMARY_CHANNEL,
  toNfc,
} from "./shared.ts";
export const AUTO_REFRESH_INTERVAL_MS = 15000;
export const CLIENT_COMMON_JS = `
let timer = null;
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
function errorMessage(e) {
  return e && e.message ? e.message : "알 수 없는 오류";
}
async function fetchJson(path, options) {
  const res = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    ...(options || {})
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok || !data || data.ok === false) {
    const detail = data && (data.message || data.error);
    // HTML 오류 페이지(예: val.run 502)는 통째로 보여주지 않고 짧게 알린다.
    const isHtml = text.trim().startsWith("<");
    throw new Error(detail || ("HTTP " + res.status + (isHtml
      ? " · 서버가 잠시 응답하지 못했습니다. 잠시 후 다시 시도해주세요."
      : (text ? ": " + text.slice(0, 300) : ""))));
  }
  return data;
}
function bindCommonControls(load) {
  document.getElementById("loadBtn").onclick = load;
  document.getElementById("autoRefresh").onchange = e => {
    clearInterval(timer);
    timer = e.target.checked ? setInterval(load, ${AUTO_REFRESH_INTERVAL_MS}) : null;
  };
  chInput.addEventListener("keydown", e => {
    if (e.key === "Enter") load();
  });
}
`;

// ── 모니터 (방송 화면용) ─────────────────────────────────────
//   /monitor            → 설정 화면: 채널별 모양을 고르고 "방송 화면에 적용"으로 서버에 저장한다. (관리자만)
//   /monitor?ch=채널    → 방송 화면용. 방송 프로그램의 브라우저(웹) 소스에 한 번만 넣으면 된다.
//   /m/<토큰>           → 같은 방송 화면의 짧은 주소. 채널 이름이 드러나지 않고, 설정 화면에서 새로 만들면
//                         예전 짧은 주소는 바로 안 보이게 된다. (토큰 관리는 main.ts /admin/monitor-token)
//                         저장된 모양과 지금 숫자가 페이지에 들어 있어서 주소를 넣자마자 바로 그려진다.
//                         그 뒤로는 새로고침 간격마다 숫자와 모양을 한 번에 받아(/api/stack?look=1) 바꾼다.
//   GET  /api/monitor-look?ch=            → 저장된 모양 (공개, 방송 화면이 읽는다)
//   POST /admin/monitor-look { channel, look } → 모양 저장 (관리자, main.ts)
//
// 모양 (MonitorLook)
//   style  "" 칸(아이콘 + 이름 + 큰 숫자) | "line" 한 줄 글자(🚫먹지마 2 》먹어 28)
//   sep    한 줄일 때 구분 기호: "" 》 | "slash" / | "bar" | | "dot" ·
//   색     chip(바탕색) + alpha(0~100, 불투명도) · text(글자) · num(숫자) · accent(방금 바뀐 숫자)
//          · outline(글자 테두리, "" = 없음) · page(배경을 채울 때 색)
//   theme  색 묶음 프리셋. 고르면 위 색이 한꺼번에 바뀌고, 빠진 색은 이 프리셋에서 채운다.
//   font · size(50~250 %) · bg("" 투명 | "fill" 색 채우기) · dir("" 가로 | "col" 세로) · every(숫자 새로고침 초: 2 · 5 · ""=10 · 15)
//          배경은 투네이션·위플랩 위젯처럼 기본이 투명이라 주소만 넣으면 바로 방송 화면 위에 뜬다.
//          (예전 주소의 bg=clear 도 투명으로 읽는다)
//   anchor 붙일 위치: "" 왼쪽 위 | tc 가운데 위 | tr 오른쪽 위 | bl 왼쪽 아래 | bc 가운데 아래 | br 오른쪽 아래
//          고른 모서리에 붙은 채 반대쪽으로 자란다. 투명 배경 + 소스를 화면 전체 크기로 두면 화면의 그 자리에 붙는다.
//   empty  "" 스택이 없으면 아무것도 안 보이기(기본) | "show" "스택 없음" 표시
//   fit    "" 넘치면 작게 줄이기(기본) | "wrap" 다음 줄로 넘기기
//          소스 상자보다 길어지면 글자 크기를 줄여 한 줄(한 칸)에 맞춘다. 잘리지 않게. (방송 화면에서만)
// 주소에 위 값을 직접 적으면 저장된 모양보다 우선한다. (예전에 복사해 둔 ?theme=…&size=… 주소도 그대로 동작)
// 크기는 .strip 의 글자 크기(10px × 크기)를 기준으로 em 단위로 모두 함께 커지고 작아진다.

// 색 묶음 프리셋. swatch 는 설정 화면 버튼의 바탕 (반투명 색은 방송 화면처럼 보이게)
type MonitorTheme = {
  label: string;
  chip: string;
  alpha: number;
  text: string;
  num: string;
  accent: string;
  outline: string;
  page: string;
  swatch?: string;
};
const MONITOR_THEMES: Record<string, MonitorTheme> = {
  dark: { label: "기본", chip: "#1a1a2e", alpha: 94, text: "#f5f5f5", num: "#f5f5f5", accent: "#00f2fe", outline: "", page: "#121212" },
  caption: { label: "반투명 검정", chip: "#000000", alpha: 55, text: "#ffffff", num: "#ffffff", accent: "#ffd400", outline: "#000000", page: "#000000", swatch: "linear-gradient(135deg, #8d7b6b, #d8c7b5)" },
  white: { label: "화이트", chip: "#ffffff", alpha: 97, text: "#1e293b", num: "#1e293b", accent: "#2563eb", outline: "", page: "#eef2f6" },
  board: { label: "스코어보드", chip: "#000000", alpha: 88, text: "#ffffff", num: "#ffffff", accent: "#ffd400", outline: "", page: "#000000" },
  sakura: { label: "벚꽃", chip: "#ffe4ed", alpha: 97, text: "#4a1d2e", num: "#4a1d2e", accent: "#e8336d", outline: "", page: "#fff1f5" },
  violet: { label: "보랏빛", chip: "#281a48", alpha: 94, text: "#f3eeff", num: "#f3eeff", accent: "#c58bff", outline: "", page: "#170f2b" },
  mint: { label: "민트", chip: "#d6f7e8", alpha: 97, text: "#073b2e", num: "#073b2e", accent: "#0e9f6e", outline: "", page: "#ebfbf4" },
};

// css: Google Fonts 주소의 family 부분 (없으면 이미 불러온 Pretendard)
// single: 굵기가 하나뿐인 글꼴. 억지로 굵게 만들면 뭉개져서 보통 굵기로 쓴다.
// adj: 글자가 작게 그려지는 글꼴은 글자만 조금 키운다.
type MonitorFont = { label: string; family: string; css: string; single: boolean; adj?: number };
const MONITOR_FONTS: Record<string, MonitorFont> = {
  pretendard: { label: "프리텐다드", family: FONT_STACK, css: "", single: false },
  noto: { label: "노토 산스", family: '"Noto Sans KR", sans-serif', css: "Noto+Sans+KR:wght@700;800", single: false },
  blackhan: { label: "검은고딕", family: '"Black Han Sans", sans-serif', css: "Black+Han+Sans", single: true },
  dohyeon: { label: "도현", family: '"Do Hyeon", sans-serif', css: "Do+Hyeon", single: true },
  jua: { label: "주아", family: '"Jua", sans-serif', css: "Jua", single: true },
  gowun: { label: "고운돋움", family: '"Gowun Dodum", sans-serif', css: "Gowun+Dodum", single: true },
  nanumpen: { label: "나눔펜", family: '"Nanum Pen Script", cursive', css: "Nanum+Pen+Script", single: true, adj: 1.3 },
};

// ── 저장되는 모양 ──
export const MONITOR_LOOK_KEY_PREFIX = "monitor_look_"; // blob: monitor_look_<채널>
const MONITOR_SEPS: Record<string, string> = { "": "》", slash: "/", bar: "|", dot: "·" };
export type MonitorLook = {
  style: "" | "line";
  sep: string;
  theme: string;
  chip: string;
  alpha: number;
  text: string;
  num: string;
  accent: string;
  outline: string;
  page: string;
  font: string;
  size: number;
  bg: "" | "fill";
  dir: "" | "col";
  every: "" | "2" | "5" | "15";
  anchor: string;
  fit: "" | "wrap";
  empty: "" | "show";
};
const MONITOR_ANCHORS = ["tc", "tr", "bl", "bc", "br"]; // "" = 왼쪽 위

// 저장·표시 전에 항상 거친다. 모르는 값은 기본값으로, 빠진 색은 프리셋 색으로 채운다.
// 브라우저 쪽 fullLook() 과 규칙이 같아야 한다. (테스트로 둘을 비교한다)
export function sanitizeMonitorLook(raw: unknown): MonitorLook {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, table: Record<string, unknown>, fallback: string) =>
    typeof v === "string" && Object.hasOwn(table, v) ? v : fallback;
  const hex = (v: unknown) =>
    typeof v === "string" && /^#?[0-9a-f]{6}$/i.test(v) ? "#" + v.replace(/^#/, "").toLowerCase() : null;
  const missing = (v: unknown) => v === undefined || v === null;
  const theme = pick(r.theme, MONITOR_THEMES, "dark");
  const t = MONITOR_THEMES[theme];
  const alpha = Number(r.alpha);
  const sep = String(r.sep || "");
  const every = String(r.every || "");
  const anchor = String(r.anchor || "");
  return {
    style: r.style === "line" ? "line" : "",
    sep: sep !== "" && Object.hasOwn(MONITOR_SEPS, sep) ? sep : "",
    theme,
    chip: hex(r.chip) || t.chip,
    alpha: !missing(r.alpha) && r.alpha !== "" && Number.isFinite(alpha)
      ? Math.min(100, Math.max(0, Math.round(alpha)))
      : t.alpha,
    text: hex(r.text) || t.text,
    num: hex(r.num) || t.num,
    accent: hex(r.accent) || t.accent,
    outline: missing(r.outline) ? t.outline : (hex(r.outline) || ""),
    page: hex(r.page) || t.page,
    font: pick(r.font, MONITOR_FONTS, "pretendard"),
    size: Math.min(250, Math.max(50, Math.round((Number(r.size) || 100) / 10) * 10)),
    bg: r.bg === "fill" ? "fill" : "",
    dir: r.dir === "col" ? "col" : "",
    every: every === "2" || every === "5" || every === "15" ? every : "",
    anchor: MONITOR_ANCHORS.includes(anchor) ? anchor : "",
    fit: r.fit === "wrap" ? "wrap" : "",
    empty: r.empty === "show" ? "show" : "",
  };
}

// <script type="application/json"> 안에 넣어도 안전한 JSON
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const MONITOR_CSS = `
.strip {
  display:flex; flex-wrap:wrap; gap:1em; align-items:flex-start;
  font-size:calc(10px * var(--s, 1) * var(--fit, 1)); font-family:var(--ov-font, var(--font));
}
.strip.col { flex-direction:column; }

/* 칸 */
.chip {
  display:flex; align-items:center; gap:1em; padding:1em 1.6em 1em 1em; border-radius:1.6em;
  background:var(--ov-chip, rgba(26,26,46,.94)); color:var(--ov-text, #F5F5F5);
  border:.2em solid transparent; box-shadow:inset 0 0 0 1px var(--ov-edge, transparent);
  transition:border-color .3s;
}
.chip .name { font-size:calc(1.8em * var(--fa, 1)); font-weight:700; text-shadow:var(--ov-shadow, none); }
.chip .count {
  display:inline-block; font-family:inherit; font-size:calc(3em * var(--fa, 1)); font-weight:800;
  min-width:1ch; line-height:1; color:var(--ov-num, inherit); text-shadow:var(--ov-shadow, none); transition:color .3s;
}
/* 타일 글자 18px 기준: 36px 칸, 11px 모서리, 20px 아이콘 (크기 100% 에서 예전과 똑같다) */
.chip .tile { font-size:1.8em; width:2em; height:2em; border-radius:calc(11em / 18); }
.chip .tile .ico { width:calc(20em / 18); height:calc(20em / 18); }
.chip.bump { border-color:var(--ov-accent, var(--c-accent)); }
.chip.bump .count { color:var(--ov-accent, var(--c-accent)); animation:bump .5s ease-out; }
.chip.empty .name, .chip.offline .name { color:var(--ov-sub, var(--c-text-2)); font-size:calc(1.5em * var(--fa, 1)); font-weight:600; }

/* 한 줄 */
.strip.line { display:block; }
.bar {
  display:inline-flex; flex-wrap:wrap; align-items:baseline; column-gap:.45em; row-gap:.1em; max-width:100%;
  padding:.28em .6em; border-radius:.42em; background:var(--ov-chip, rgba(0,0,0,.55)); color:var(--ov-text, #fff);
  font-size:calc(2.6em * var(--fa, 1)); font-weight:800; line-height:1.3; text-shadow:var(--ov-shadow, none);
}
.bar .it { display:inline-flex; align-items:baseline; gap:.2em; white-space:nowrap; }
.bar .sep { margin-left:.25em; }
.bar .count { display:inline-block; font-family:inherit; color:var(--ov-num, inherit); transition:color .3s; }
.bar .it.bump .count { color:var(--ov-accent, var(--c-accent)); animation:bump .5s ease-out; }
.bar.empty { color:var(--ov-sub, inherit); font-size:calc(2em * var(--fa, 1)); font-weight:600; }
.strip.line.col .bar { flex-direction:column; align-items:flex-start; }
.strip.line.col .sep { display:none; }

.font-single .chip .name, .font-single .chip .count, .font-single .chip .tile,
.font-single .bar, .font-single .bar * { font-weight:400; font-synthesis:none; }
@keyframes bump { 0% { transform:scale(1.25); } 100% { transform:scale(1); } }
body.overlay { background:transparent; padding:calc(12px * var(--s, 1)); min-height:0; }
body.overlay.fill { background:var(--ov-bg, #121212); }

/* 붙일 위치: 오른쪽·가운데는 그쪽으로 모으고, 아래는 화면(소스) 바닥에 붙인다.
   safe: 칸보다 넓어지면 왼쪽 끝부터 보여 준다 (넘친 부분이 왼쪽으로 잘려 안 보이지 않게).
   safe 를 모르는 브라우저는 바로 앞 줄(그냥 오른쪽·가운데)을 쓴다. */
.a-right .strip { justify-content:flex-end; justify-content:safe flex-end; }
.a-center .strip { justify-content:center; justify-content:safe center; }
.a-right .strip.col { align-items:flex-end; align-items:safe flex-end; }
.a-center .strip.col { align-items:center; align-items:safe center; }
.a-right .strip.line { text-align:right; }
.a-center .strip.line { text-align:center; }
.a-right .bar { justify-content:flex-end; justify-content:safe flex-end; }
.a-center .bar { justify-content:center; justify-content:safe center; }
.a-right .strip.line.col .bar { align-items:flex-end; align-items:safe flex-end; }
.a-center .strip.line.col .bar { align-items:center; align-items:safe center; }
body.overlay.a-bottom { min-height:100vh; display:flex; flex-direction:column; justify-content:flex-end; }
/* 넘치면 작게 줄이기: 줄을 바꾸지 않고 한 줄로 두고, 넘치는 만큼 --fit 으로 글자 크기를 줄인다 */
.fit .strip { flex-wrap:nowrap; }
.fit .chip { flex-shrink:0; }
.fit .chip .name { white-space:nowrap; }
.fit .bar { flex-wrap:nowrap; max-width:none; }
.fit .bar .it { flex-shrink:0; }

/* 설정 화면에는 왼쪽 메뉴가 없어서 PC 에서도 가운데에 둔다 */
@media (min-width:900px) { body.setup-page { padding-left:0; } }
.setup h1 { margin:18px 0 4px; font-size:26px; font-weight:800; letter-spacing:-.02em; }
.setup .lead { margin:0 0 18px; color:var(--c-text-2); }
.setup .card > * + * { margin-top:16px; }
.preview-card { position:sticky; top:calc(env(safe-area-inset-top) + 8px); z-index:5; }
.preview {
  padding:calc(12px * var(--s, 1)); border-radius:14px; background:var(--ov-bg, #121212);
  min-height:86px; max-height:42vh; overflow:auto;
}
/* 투명일 때 미리 보기 바탕: 방송 화면처럼 밝고 어두운 곳이 섞인 그림 */
.preview.clear { background:linear-gradient(120deg, #3b3a45 0%, #8d7b6b 45%, #d8c7b5 70%, #f1ece6 100%); }
.preview.a-bottom { display:flex; flex-direction:column; justify-content:flex-end; }
.seg.grid3 { display:grid; grid-template-columns:repeat(3, 1fr); }
.swatches { display:grid; grid-template-columns:repeat(auto-fill, minmax(140px, 1fr)); gap:8px; }
.swatch {
  padding:8px; border:2px solid transparent; border-radius:14px; background:var(--sw-bg);
  box-shadow:inset 0 0 0 1px var(--c-line);
}
.swatch[aria-pressed="true"] { border-color:var(--c-accent); }
.sw-chip {
  display:flex; align-items:center; gap:8px; padding:8px 10px; border-radius:10px;
  background:var(--sw-chip); color:var(--sw-text); text-shadow:var(--sw-shadow, none);
  font-size:13px; font-weight:700;
}
.sw-chip i { width:10px; height:10px; flex:none; border-radius:50%; background:var(--sw-accent); }
.colors { display:grid; gap:10px; padding:12px; border-radius:14px; background:var(--c-field); }
.color-row { display:flex; align-items:center; gap:10px; min-height:40px; }
.color-row .lbl { width:70px; flex:none; font-size:13px; font-weight:600; color:var(--c-text-2); }
.color-row input[type="color"] {
  width:48px; height:38px; flex:none; padding:3px; border:1px solid var(--c-line); border-radius:10px;
  background:var(--c-card); cursor:pointer;
}
.color-row input[type="range"] { flex:1; min-width:0; margin:0; accent-color:var(--c-accent); }
.color-row output { min-width:4.5ch; text-align:right; font-size:13px; font-weight:700; font-variant-numeric:tabular-nums; }
.color-row .seg { flex:1; }
.color-row .hint { font-size:12px; color:var(--c-text-3); }
.fonts {
  display:grid; grid-template-columns:repeat(auto-fill, minmax(120px, 1fr)); gap:4px;
  padding:4px; border-radius:14px; background:var(--c-field);
}
.fonts button {
  min-height:46px; padding:0 8px; border:0; border-radius:10px; background:transparent; color:var(--c-text-2);
  font-size:18px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
}
.fonts button[aria-pressed="true"] { background:var(--c-btn); color:var(--c-accent); }
.seg.sep button { font-size:17px; }
.size-row { display:flex; align-items:center; gap:12px; }
.size-row input { flex:1; min-height:36px; margin:0; accent-color:var(--c-accent); }
.size-row output { min-width:4.5ch; text-align:right; font-weight:700; font-variant-numeric:tabular-nums; }
.inline-row { display:flex; align-items:center; gap:10px; }
.inline-row .seg { flex:1; }
.inline-row input[type="color"] {
  width:48px; height:38px; flex:none; padding:3px; border:1px solid var(--c-line); border-radius:10px;
  background:var(--c-field); cursor:pointer;
}
.apply-note { margin:10px 0 0; font-size:13px; line-height:1.5; color:var(--c-warn); }
.url-row { display:flex; gap:8px; }
.url-row .field { font-size:13px; color:var(--c-text-2); }
.help { margin:0; font-size:13px; color:var(--c-text-2); line-height:1.6; }
.back { display:inline-flex; align-items:center; gap:6px; margin-top:18px; color:var(--c-text-2); font-size:14px; text-decoration:none; }
.back:hover { color:var(--c-text); }
`;

const MONITOR_JS = `
const MON_THEMES = ${JSON.stringify(MONITOR_THEMES)};
const MON_FONTS = ${JSON.stringify(MONITOR_FONTS)};
const MON_SEPS = ${JSON.stringify(MONITOR_SEPS)};
const MON_EMOJI = ${JSON.stringify(EMOJI_MAP)};
const LOOK_KEYS = ["style", "sep", "theme", "chip", "alpha", "text", "num", "accent", "outline", "page", "font", "size", "bg", "dir", "every", "anchor", "fit", "empty"];
const MON_ANCHORS = ${JSON.stringify(MONITOR_ANCHORS)};
const COLOR_KEYS = ["chip", "alpha", "text", "num", "accent", "outline", "page"];
const own = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
const hexOf = v => typeof v === "string" && /^#?[0-9a-f]{6}$/i.test(v) ? "#" + v.replace(/^#/, "").toLowerCase() : null;
const missing = v => v === undefined || v === null;
// 주소·저장된 값에서 모양을 읽는다. 서버의 sanitizeMonitorLook 과 같은 규칙.
function fullLook(get) {
  const theme = own(MON_THEMES, get("theme")) ? get("theme") : "dark";
  const t = MON_THEMES[theme];
  const a = get("alpha"), alpha = Number(a);
  const sep = String(get("sep") || ""), every = String(get("every") || ""), o = get("outline");
  const anchor = String(get("anchor") || "");
  return {
    style: get("style") === "line" ? "line" : "",
    sep: sep !== "" && own(MON_SEPS, sep) ? sep : "",
    theme,
    chip: hexOf(get("chip")) || t.chip,
    alpha: !missing(a) && a !== "" && Number.isFinite(alpha) ? Math.min(100, Math.max(0, Math.round(alpha))) : t.alpha,
    text: hexOf(get("text")) || t.text,
    num: hexOf(get("num")) || t.num,
    accent: hexOf(get("accent")) || t.accent,
    outline: missing(o) ? t.outline : (hexOf(o) || ""),
    page: hexOf(get("page")) || t.page,
    font: own(MON_FONTS, get("font")) ? get("font") : "pretendard",
    size: Math.min(250, Math.max(50, Math.round((Number(get("size")) || 100) / 10) * 10)),
    bg: get("bg") === "fill" ? "fill" : "",
    dir: get("dir") === "col" ? "col" : "",
    every: every === "2" || every === "5" || every === "15" ? every : "",
    anchor: MON_ANCHORS.includes(anchor) ? anchor : "",
    fit: get("fit") === "wrap" ? "wrap" : "",
    empty: get("empty") === "show" ? "show" : "",
  };
}
// 붙일 위치 → a-right / a-center / a-bottom (방송 화면은 body, 설정 화면은 미리 보기 칸)
function applyAnchor(el, anchor) {
  el.classList.toggle("a-right", anchor === "tr" || anchor === "br");
  el.classList.toggle("a-center", anchor === "tc" || anchor === "bc");
  el.classList.toggle("a-bottom", anchor === "bl" || anchor === "bc" || anchor === "br");
}
// 안을 비운다. replaceChildren() 은 크롬 86 이후에만 있어서, 방송 프로그램에 들어 있는
// 예전 브라우저에서는 오류가 나 아무것도 안 보인다. 그래서 어디서나 되는 방식으로 지운다.
function clearEl(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}
function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function rgba(h, a) { return "rgba(" + hexRgb(h).join(",") + "," + a + ")"; }
// 밝은 색인지 (항목 타일 모양·테두리를 정할 때)
function isLight(h) {
  const [r, g, b] = hexRgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4;
}
// 글자 테두리: 8방향 그림자 (방송 프로그램 브라우저에서도 잘 나오는 방식)
function outlineShadow(c) {
  const w = 0.07, out = [];
  for (let i = 0; i < 8; i++) {
    const r = i * Math.PI / 4;
    out.push((Math.cos(r) * w).toFixed(3) + "em " + (Math.sin(r) * w).toFixed(3) + "em 0 " + c);
  }
  return out.join(", ");
}
const loadedFonts = new Set();
function loadFont(id) {
  const f = MON_FONTS[id];
  if (!f || !f.css || loadedFonts.has(id)) return;
  loadedFonts.add(id);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=" + f.css + "&display=swap";
  document.head.appendChild(link);
}
// el 과 그 안의 띠에 색·글꼴·크기를 입힌다. (방송 화면은 html, 설정 화면은 미리 보기 칸)
function applyLook(el, look) {
  const f = MON_FONTS[look.font];
  const light = isLight(look.chip);
  loadFont(look.font);
  el.dataset.theme = light ? "light" : "dark";
  const st = el.style;
  st.setProperty("--ov-bg", look.page);
  st.setProperty("--ov-chip", rgba(look.chip, look.alpha / 100));
  st.setProperty("--ov-text", look.text);
  st.setProperty("--ov-num", look.num);
  st.setProperty("--ov-sub", rgba(look.text, 0.7));
  st.setProperty("--ov-edge", light && look.alpha >= 60 ? "rgba(15,23,42,.10)" : "transparent");
  st.setProperty("--ov-accent", look.accent);
  st.setProperty("--ov-shadow", look.outline ? outlineShadow(look.outline) : "none");
  st.setProperty("--ov-font", f.family);
  st.setProperty("--s", String(look.size / 100));
  st.setProperty("--fa", String(f.adj || 1));
  el.classList.toggle("font-single", !!f.single);
}
// 스택을 그린다. opts: { style, sep, dir, empty, offline }
// 스택이 없거나 연결이 안 될 때는 기본으로 아무것도 그리지 않는다. (empty: "show" 일 때만 글자로 알린다)
function renderStrip(host, items, prevCounts, opts) {
  const line = opts.style === "line";
  host.className = "strip" + (line ? " line" : "") + (opts.dir === "col" ? " col" : "");
  clearEl(host);
  if (!items || !items.length) {
    const text = !items ? "연결을 확인하는 중" : "스택 없음";
    if (!items && !opts.offline) return;
    if (opts.empty !== "show") return;
    if (line) {
      const bar = document.createElement("div");
      bar.className = "bar empty";
      bar.textContent = text;
      host.appendChild(bar);
    } else {
      host.appendChild(simpleChip(text, items ? "empty" : "offline"));
    }
    return;
  }
  const changed = it => prevCounts && prevCounts.get(it.item) !== it.count;
  if (line) {
    const bar = document.createElement("div");
    bar.className = "bar";
    items.forEach((it, i) => {
      const box = document.createElement("span");
      box.className = "it";
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = (Object.prototype.hasOwnProperty.call(MON_EMOJI, it.item) ? MON_EMOJI[it.item] : "") + it.item;
      const count = document.createElement("span");
      count.className = "count num";
      count.textContent = formatCount(it.count);
      box.append(name, count);
      // 구분 기호는 앞 항목에 붙인다. 줄이 넘어가도 기호만 혼자 남지 않게.
      if (i < items.length - 1) {
        const sep = document.createElement("span");
        sep.className = "sep";
        sep.textContent = MON_SEPS[opts.sep] || MON_SEPS[""];
        box.appendChild(sep);
      }
      if (changed(it)) {
        box.classList.add("bump");
        setTimeout(() => box.classList.remove("bump"), 2600);
      }
      bar.appendChild(box);
    });
    host.appendChild(bar);
    return;
  }
  items.forEach(it => {
    const chip = document.createElement("div");
    chip.className = "chip";
    chip.appendChild(itemTile(it.item));
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = it.item;
    const count = document.createElement("span");
    count.className = "count num";
    count.textContent = formatCount(it.count);
    chip.append(name, count);
    if (changed(it)) {
      chip.classList.add("bump");
      setTimeout(() => chip.classList.remove("bump"), 2600);
    }
    host.appendChild(chip);
  });
}
function simpleChip(text, cls) {
  const chip = document.createElement("div");
  chip.className = "chip " + cls;
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = text;
  chip.appendChild(name);
  return chip;
}
function formatCount(raw) {
  const n = Number(raw);
  return Number.isFinite(n) ? n.toLocaleString("ko-KR", { maximumFractionDigits: 6 }) : String(raw);
}
// host(띠) 안의 칸들이 availW × availH 안에 들어가도록 holder 에 --fit 을 정한다. 줄인 비율을 돌려준다.
// em 단위라 모두 같은 비율로 줄어서 한 번에 거의 맞고, 글꼴 차이로 남는 만큼은 한 번 더 줄인다.
// 방송 화면(소스 상자)과 설정 화면 미리 보기가 같이 쓴다.
function fitInto(host, holder, availW, availH) {
  holder.style.setProperty("--fit", "1");
  let fit = 1;
  if (!host.children.length) return fit;
  for (let pass = 0; pass < 3; pass++) {
    let L = Infinity, R = -Infinity, T = Infinity, B = -Infinity;
    for (let i = 0; i < host.children.length; i++) {
      const r = host.children[i].getBoundingClientRect();
      L = Math.min(L, r.left); R = Math.max(R, r.right); T = Math.min(T, r.top); B = Math.max(B, r.bottom);
    }
    const k = Math.min(availW / Math.max(1, R - L), availH / Math.max(1, B - T));
    if (k >= 1) break;
    fit = Math.max(0.2, fit * k * 0.99);
    holder.style.setProperty("--fit", String(fit));
  }
  return fit;
}
async function fetchStack(ch, withLook, token) {
  const src = token ? "m=" + encodeURIComponent(token) : "ch=" + encodeURIComponent(ch);
  const res = await fetch("/api/stack?" + src + (withLook ? "&look=1" : ""), { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    const err = new Error((data && data.error) || "HTTP " + res.status);
    err.status = res.status;
    throw err;
  }
  return withLook ? data : data.items || [];
}
`;

// 방송 화면은 처음 그리는 순간부터 투명해야 한다. 다크 color-scheme 이면 방송 프로그램의 브라우저가
// 빈 바탕을 검게 칠해 버리므로, 이 화면에서만 color-scheme 을 끈다. (색 채우기는 body 가 칠한다)
const OVERLAY_HEAD_STYLE = `<style>:root { color-scheme:normal !important; background:transparent !important; }</style>`;

// 방송 화면일 때 look: 이 채널에 저장된 모양, items: 지금 스택 (없으면 null).
// 둘 다 페이지에 넣어 보내서, 따로 받아 오기 전에 첫 화면부터 그려진다.
export function renderMonitorHtml(
  overlay: boolean,
  look: MonitorLook | null = null,
  items: { item: string; count: number }[] | null = null,
  token: string | null = null,
): string {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
${themeHead(overlay)}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<title>${overlay ? "스택 방송 화면" : "방송 화면에 띄우기"}</title>
<style>${THEME_CSS}${MONITOR_CSS}</style>${overlay ? OVERLAY_HEAD_STYLE : ""}
</head>
${overlay ? monitorOverlayBody(look, items, token) : MONITOR_SETUP_BODY}
</html>`;
}

function monitorOverlayBody(
  look: MonitorLook | null,
  items: { item: string; count: number }[] | null,
  token: string | null,
): string {
  return `<body class="overlay">
<div id="strip" class="strip" aria-live="polite"></div>
<script type="application/json" id="savedLook">${scriptJson(look ?? {})}</script>
<script type="application/json" id="initialStack">${scriptJson(items)}</script>
<script type="application/json" id="shortToken">${scriptJson(token)}</script>
<script>
${THEME_JS}
${MONITOR_JS}
(function () {
  const q = new URLSearchParams(location.search);
  const ch = (q.get("ch") || "").trim();
  // 짧은 주소(/m/토큰)로 열었으면 채널 이름 대신 토큰으로 숫자를 받아 온다.
  let token = null;
  try { token = JSON.parse(document.getElementById("shortToken").textContent); } catch (e) {}
  // 주소에 모양 값이 적혀 있으면 그 값이 저장된 모양보다 우선한다. (예전에 복사해 둔 주소)
  const fromUrl = {};
  LOOK_KEYS.forEach(k => { if (q.has(k)) fromUrl[k] = q.get(k); });
  let saved = {};
  try { saved = JSON.parse(document.getElementById("savedLook").textContent) || {}; } catch (e) {}
  const host = document.getElementById("strip");
  let look = null, lookJson = "", prev = null, failures = 0, last = null;

  // 배경: 기본은 투명, "색 채우기"일 때만 칠한다.
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = "normal";
  function setFill(on) {
    document.body.classList.toggle("fill", on);
  }
  // 모양이 바뀌었으면 입히고 true
  function applyAll() {
    const m = Object.assign({}, saved, fromUrl);
    const next = fullLook(k => m[k]);
    const json = JSON.stringify(next);
    if (json === lookJson) return false;
    look = next;
    lookJson = json;
    applyLook(document.documentElement, look);
    applyAnchor(document.body, look.anchor);
    document.body.classList.toggle("fit", look.fit !== "wrap");
    setFill(look.bg === "fill");
    return true;
  }
  // 소스 상자보다 넓거나 높으면 --fit 으로 글자 크기를 줄여 맞춘다. (크기 설정 × fit)
  // em 단위라 모두 같은 비율로 줄어서 한 번에 거의 맞고, 글꼴 차이로 남는 만큼은 한 번 더 줄인다.
  function fitStrip() {
    const root = document.documentElement;
    if (look.fit === "wrap") { root.style.setProperty("--fit", "1"); return; }
    const bs = getComputedStyle(document.body);
    const availH = window.innerHeight - parseFloat(bs.paddingTop) - parseFloat(bs.paddingBottom);
    fitInto(host, root, host.clientWidth, availH);
  }
  function draw(items, prevCounts, opts) {
    renderStrip(host, items, prevCounts, opts);
    fitStrip();
  }
  // 숫자는 새로고침마다, 모양은 10초에 한 번만 같이 받는다. (2초 새로고침일 때 서버 요청을 줄이려고)
  // 관리 화면에서 모양을 바꾸면 여기서 알아채고 새로고침 없이 바꾼다.
  let lookAt = 0;
  async function tick() {
    try {
      const wantLook = Date.now() - lookAt >= 9500;
      const data = await fetchStack(ch, wantLook, token);
      const items = wantLook ? data.items || [] : data;
      if (wantLook) {
        lookAt = Date.now();
        if ("look" in data) {
          saved = data.look || {};
          applyAll();
        }
      }
      failures = 0;
      draw(items, prev, look);
      prev = new Map(items.map(it => [it.item, it.count]));
      last = items;
    } catch (e) {
      failures++;
      // 짧은 주소를 새로 만들어 이 주소가 없어졌으면, 마지막 숫자도 지우고 아무것도 안 보이게 한다.
      if (token && e.status === 404) {
        clearEl(host);
        prev = null;
        last = null;
        return;
      }
      // 한두 번 실패는 그대로 두고, 계속 실패하면 알린다. (마지막 숫자는 남겨 둔다)
      if (failures >= 3 && !last) draw(null, null, Object.assign({}, look, { offline: true }));
    }
  }
  applyAll();
  // 페이지에 들어 있는 지금 숫자로 바로 그린다. (주소를 넣자마자 보이게)
  let initial = null;
  try { initial = JSON.parse(document.getElementById("initialStack").textContent); } catch (e) {}
  if (Array.isArray(initial)) {
    draw(initial, null, look);
    prev = new Map(initial.map(it => [it.item, it.count]));
    last = initial;
  }
  // 소스 크기를 바꾸거나 글꼴이 늦게 도착하면 다시 맞춘다.
  window.addEventListener("resize", fitStrip);
  if (document.fonts) {
    document.fonts.ready.then(fitStrip);
    if (document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", fitStrip);
  }
  const wait = () => (Number(look.every) || 10) * 1000;
  async function loop() {
    await tick();
    setTimeout(loop, wait());
  }
  // 처음 숫자가 이미 그려졌으면 한 간격 뒤부터, 아니면 바로 받아 온다.
  if (last) setTimeout(loop, wait()); else loop();
})();
</script>
</body>`;
}

const MONITOR_SETUP_BODY = `<body class="setup-page">
<main class="app setup">
<h1>방송 화면에 띄우기</h1>
<p class="lead">스택 숫자를 방송 화면 위에 띄워요. 주소는 한 번만 넣고, 모양은 여기서 바꾼 뒤 적용하면 방송 화면에 바로 반영돼요.</p>
<p class="lead" style="margin-top:-6px"><a href="/admin/goal">💰 후원 목표 바 설정 →</a> · 오늘 후원/목표 진행 바를 방송 화면에 띄우기</p>
<section class="card">
  <div>
    <label class="field-label" for="ch">채널</label>
    <input class="field" id="ch" value="${PRIMARY_CHANNEL.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`)}" autocomplete="off">
  </div>
</section>
<section class="card preview-card">
  <p class="card-title"><span>미리 보기 <span class="card-hint" id="previewNote">불러오는 중</span></span><button class="btn btn-sm btn-primary" id="applyBtn" type="button" disabled>적용됨</button></p>
  <div class="preview" id="preview"><div id="strip" class="strip"></div></div>
  <p class="apply-note" id="applyNote" hidden></p>
</section>
<section class="card">
  <p class="card-title">모양</p>
  <div>
    <span class="field-label">보여 주는 방식</span>
    <div class="seg" data-opt="style"><button type="button" data-v="">칸</button><button type="button" data-v="line">한 줄 글자</button></div>
  </div>
  <div id="sepBox">
    <span class="field-label">구분 기호</span>
    <div class="seg sep" data-opt="sep"><button type="button" data-v="">》</button><button type="button" data-v="slash">/</button><button type="button" data-v="bar">|</button><button type="button" data-v="dot">·</button></div>
  </div>
  <div>
    <span class="field-label">색 묶음 <span class="card-hint">누르면 아래 색이 한꺼번에 바뀌어요</span></span>
    <div class="swatches" id="themeBox"></div>
  </div>
  <div>
    <span class="field-label">색 하나씩 고르기</span>
    <div class="colors">
      <div class="color-row"><span class="lbl">바탕</span><input type="color" id="c_chip" aria-label="바탕색"><input type="range" id="c_alpha" min="0" max="100" step="5" aria-label="바탕 진하기"><output id="c_alphaOut" for="c_alpha"></output></div>
      <div class="color-row"><span class="lbl">글자</span><input type="color" id="c_text" aria-label="글자색"><span class="hint">이름</span></div>
      <div class="color-row"><span class="lbl">숫자</span><input type="color" id="c_num" aria-label="숫자색"></div>
      <div class="color-row"><span class="lbl">강조</span><input type="color" id="c_accent" aria-label="강조색"><span class="hint">방금 바뀐 숫자</span></div>
      <div class="color-row"><span class="lbl">글자 테두리</span><div class="seg" data-opt="outlineOn"><button type="button" data-v="">없음</button><button type="button" data-v="on">있음</button></div><input type="color" id="c_outline" aria-label="글자 테두리 색"></div>
    </div>
  </div>
  <div>
    <span class="field-label">글꼴</span>
    <div class="fonts" id="fontBox"></div>
  </div>
  <div>
    <label class="field-label" for="size">크기</label>
    <div class="size-row">
      <input type="range" id="size" min="50" max="250" step="10">
      <output id="sizeOut" for="size"></output>
    </div>
  </div>
</section>
<section class="card">
  <p class="card-title">화면</p>
  <div>
    <span class="field-label">배경</span>
    <div class="inline-row"><div class="seg" data-opt="bg"><button type="button" data-v="">투명</button><button type="button" data-v="fill">색 채우기</button></div><input type="color" id="c_page" aria-label="배경색"></div>
  </div>
  <div>
    <span class="field-label">붙일 위치 <span class="card-hint">그 자리에 붙은 채 반대쪽으로 늘어나요</span></span>
    <div class="seg grid3" data-opt="anchor"><button type="button" data-v="">왼쪽 위</button><button type="button" data-v="tc">가운데 위</button><button type="button" data-v="tr">오른쪽 위</button><button type="button" data-v="bl">왼쪽 아래</button><button type="button" data-v="bc">가운데 아래</button><button type="button" data-v="br">오른쪽 아래</button></div>
  </div>
  <div>
    <span class="field-label">스택이 없을 때</span>
    <div class="seg" data-opt="empty"><button type="button" data-v="">아무것도 안 보이기</button><button type="button" data-v="show">"스택 없음" 보이기</button></div>
  </div>
  <div>
    <span class="field-label">글자가 소스보다 길어지면</span>
    <div class="seg" data-opt="fit"><button type="button" data-v="">작게 줄여서 한 줄로</button><button type="button" data-v="wrap">다음 줄로 넘기기</button></div>
  </div>
  <div>
    <span class="field-label">배치</span>
    <div class="seg" data-opt="dir"><button type="button" data-v="">가로</button><button type="button" data-v="col">세로</button></div>
  </div>
  <div>
    <span class="field-label">숫자 새로고침 <span class="card-hint">2초면 투네이션처럼 거의 바로 바뀌어요</span></span>
    <div class="seg" data-opt="every"><button type="button" data-v="2">2초</button><button type="button" data-v="5">5초</button><button type="button" data-v="">10초</button><button type="button" data-v="15">15초</button></div>
  </div>
</section>
<section class="card">
  <p class="card-title">방송 화면 주소 <span class="card-hint">한 번만 넣으면 돼요</span></p>
  <div class="url-row"><input class="field" id="url" readonly aria-label="방송 화면 주소"><button class="btn btn-primary" id="copyBtn" type="button">${icon("copy")} 복사</button></div>
  <p class="help" id="urlNote"></p>
  <button class="btn btn-sm" id="loginBtn" type="button" hidden>로그인하고 짧은 주소 보기</button>
  <button class="btn btn-sm btn-quiet" id="regenBtn" type="button" hidden>${icon("refresh")} 새 주소 만들기</button>
  <p class="help" id="obsHelp"></p>
</section>
<a class="back" href="/admin">${icon("chevron-left")} 관리 화면으로</a>
</main>
<div class="toast" id="toast" role="status" aria-live="polite" hidden><div class="toast-title" id="toastTitle"></div><div class="toast-body" id="toastBody"></div></div>
<script>
${THEME_JS}
${MONITOR_JS}
(function () {
  const $ = id => document.getElementById(id);
  const chInput = $("ch"), urlInput = $("url"), host = $("strip"), preview = $("preview"), note = $("previewNote");
  const sizeInput = $("size"), sizeOut = $("sizeOut");
  const applyBtn = $("applyBtn"), applyNote = $("applyNote");
  const CH_KEY = "stack-monitor-ch";
  const OLD_KEY = "stack-monitor-look"; // 예전 버전이 이 브라우저에 기억해 둔 모양
  const store = (k, v) => {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    } catch (e) {}
    return null;
  };
  const pick = l => { const o = {}; LOOK_KEYS.forEach(k => { o[k] = l[k]; }); return o; };
  const DEFAULT = fullLook(() => undefined);

  let opts = DEFAULT;          // 지금 화면에서 고른 모양 (미리 보기)
  let savedJson = "";          // 서버에 저장된 모양
  let lookFor = "";            // 저장된 모양을 불러온 채널 (불러오기 전에는 적용하지 않는다)
  let lastOutline = "#000000"; // 테두리를 껐다 켤 때 되살릴 색
  let legacy = null;
  try { const o = JSON.parse(store(OLD_KEY) || "null"); if (o && typeof o === "object") legacy = o; } catch (e) {}
  const from = new URLSearchParams(location.search).get("from");
  chInput.value = from || store(CH_KEY) || (legacy && legacy.ch) || chInput.value;
  const dirty = () => !!lookFor && JSON.stringify(pick(opts)) !== savedJson;
  const set = patch => { opts = Object.assign({}, opts, patch); update(); };

  // 색 묶음 버튼: 그 묶음의 바탕 위에 이름 하나를 그려 보여준다.
  const themeBox = $("themeBox");
  Object.keys(MON_THEMES).forEach(id => {
    const t = MON_THEMES[id];
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.dataset.v = id;
    b.style.setProperty("--sw-bg", t.swatch || t.page);
    b.style.setProperty("--sw-chip", rgba(t.chip, t.alpha / 100));
    b.style.setProperty("--sw-text", t.text);
    b.style.setProperty("--sw-accent", t.accent);
    b.style.setProperty("--sw-shadow", t.outline ? outlineShadow(t.outline) : "none");
    const chip = document.createElement("span");
    chip.className = "sw-chip";
    chip.append(document.createElement("i"), t.label);
    b.appendChild(chip);
    b.onclick = () => {
      const patch = { theme: id };
      COLOR_KEYS.forEach(k => { patch[k] = t[k]; });
      set(patch);
    };
    themeBox.appendChild(b);
  });
  // 지금 색이 어느 묶음과 똑같은지 (하나씩 바꿨으면 없음)
  const presetOf = l => Object.keys(MON_THEMES).find(id => COLOR_KEYS.every(k => MON_THEMES[id][k] === l[k])) || "";

  // 글꼴 버튼: 이름을 그 글꼴로 써서 보여준다.
  const fontBox = $("fontBox");
  Object.keys(MON_FONTS).forEach(id => {
    const f = MON_FONTS[id];
    loadFont(id);
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.v = id;
    b.style.fontFamily = f.family;
    b.style.fontWeight = f.single ? "400" : "700";
    if (f.adj) b.style.fontSize = Math.round(17 * f.adj) + "px";
    b.textContent = f.label;
    b.onclick = () => set({ font: id });
    fontBox.appendChild(b);
  });
  document.querySelectorAll(".seg").forEach(seg => {
    seg.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b) return;
      if (seg.dataset.opt === "outlineOn") set({ outline: b.dataset.v ? (opts.outline || lastOutline) : "" });
      else set({ [seg.dataset.opt]: b.dataset.v });
    });
  });
  ["chip", "text", "num", "accent", "page"].forEach(k => {
    $("c_" + k).addEventListener("input", e => set({ [k]: e.target.value.toLowerCase() }));
  });
  $("c_outline").addEventListener("input", e => { lastOutline = e.target.value.toLowerCase(); set({ outline: lastOutline }); });
  $("c_alpha").addEventListener("input", e => set({ alpha: Number(e.target.value) }));
  sizeInput.addEventListener("input", () => set({ size: Number(sizeInput.value) || 100 }));

  function paintControls() {
    const press = (box, v) => box.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
    press(themeBox, presetOf(opts));
    press(fontBox, opts.font);
    document.querySelectorAll(".seg").forEach(seg => {
      press(seg, seg.dataset.opt === "outlineOn" ? (opts.outline ? "on" : "") : opts[seg.dataset.opt]);
    });
    $("sepBox").hidden = opts.style !== "line";
    ["chip", "text", "num", "accent", "page"].forEach(k => { $("c_" + k).value = opts[k]; });
    $("c_outline").value = opts.outline || lastOutline;
    $("c_outline").hidden = !opts.outline;
    $("c_page").hidden = opts.bg !== "fill";
    $("c_alpha").value = String(opts.alpha);
    $("c_alphaOut").textContent = opts.alpha + "%";
    sizeInput.value = String(opts.size);
    sizeOut.textContent = opts.size + "%";
  }
  function obsHelp() {
    const s = opts.size / 100, r = n => Math.round(n * s / 10) * 10;
    const dims = opts.dir === "col" ? "너비 " + r(300) + ", 높이 " + r(500) : "너비 " + r(800) + ", 높이 " + r(140);
    const start = "방송 프로그램에서 브라우저(웹) 소스를 추가하고 이 주소를 넣으세요. ";
    const fit = opts.fit === "wrap"
      ? " 글자가 소스보다 길어지면 다음 줄로 넘어가니 높이를 넉넉하게 잡아 주세요."
      : " 글자가 소스보다 길어지면 자동으로 작아져서 잘리지 않아요.";
    if (opts.bg !== "fill") {
      return start + "소스 크기를 " + dims + " 정도로 잡고, 투네이션처럼 끌어서 원하는 곳에 두면 돼요." + fit +
        " (소스를 화면 전체 크기로 두고 위의 붙일 위치로 자리를 정해도 돼요.)";
    }
    return start + "소스 크기는 " + dims + " 정도면 돼요." + fit;
  }
  let items = null;
  // 스택이 비어 있어도(06시 초기화 뒤 등) 모양을 고를 수 있게 미리 보기에는 예시를 보여 준다.
  const SAMPLE = [{ item: "금연", count: 1 }, { item: "흡연", count: 11.9 }, { item: "먹지마", count: 2 }];
  // 미리 보기는 늘 한 줄(가로)로 보여 주고, 폰처럼 칸이 좁으면 칸에 맞게 작게 줄인다.
  // (실제 방송 화면은 소스 상자 크기에 따라 정해지고, 넓은 소스에서는 줄지 않는다)
  preview.classList.add("fit");
  function renderPreview() {
    if (!items) return;
    const sample = !items.length;
    renderStrip(host, sample ? SAMPLE : items, null, opts);
    const k = fitInto(host, preview, host.clientWidth, Infinity);
    const small = k < 0.98 ? " · 화면이 좁아서 " + Math.round(k * 100) + "%로 줄여 보여 줘요" : "";
    note.textContent = sample
      ? "스택이 비어 있어서 예시로 보여 줘요. 방송 화면에는 " +
        (opts.empty === "show" ? '"스택 없음"이 보여요.' : "아무것도 안 보여요.") + small
      : "지금 숫자" + small;
  }
  window.addEventListener("resize", renderPreview);
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", renderPreview);
  function update() {
    if (opts.outline) lastOutline = opts.outline;
    paintControls();
    applyLook(preview, opts);
    applyAnchor(preview, opts.anchor);
    preview.classList.toggle("clear", opts.bg !== "fill");
    urlInput.value = shortUrl || location.origin + "/monitor?ch=" + encodeURIComponent(chInput.value.trim());
    $("obsHelp").textContent = obsHelp();
    const d = dirty();
    applyBtn.disabled = !d;
    applyBtn.textContent = !lookFor ? "불러오는 중" : d ? "방송 화면에 적용" : "적용됨";
    applyNote.hidden = !d;
    applyNote.textContent = "미리 보기만 바뀌었어요. 방송 화면에 적용을 누르면 켜져 있는 방송 화면도 15초 안에 바뀌어요.";
    renderPreview();
  }

  // 채널에 저장된 모양을 불러온다. 저장된 적이 없으면 예전에 이 브라우저에서 고른 모양을 채워 둔다. (적용 전)
  let lookSeq = 0;
  // 짧은 주소 (관리자만 볼 수 있다. 로그인하지 않았으면 긴 주소를 보여 준다)
  let shortUrl = "", tokenSeq = 0;
  const urlNote = $("urlNote"), regenBtn = $("regenBtn"), loginBtn = $("loginBtn");
  // login: true 면 로그인 창을 띄워서라도 받아 온다. (버튼을 눌렀을 때만)
  async function loadToken(login) {
    const ch = chInput.value.trim();
    shortUrl = "";
    regenBtn.hidden = true;
    loginBtn.hidden = true;
    urlNote.textContent = "";
    update();
    if (!ch) return;
    const my = ++tokenSeq;
    try {
      const res = await fetch("/admin/monitor-token?ch=" + encodeURIComponent(ch) + (login ? "&login=1" : ""), { cache: "no-store", credentials: "same-origin" });
      const data = await res.json().catch(() => null);
      if (my !== tokenSeq) return;
      if (data && data.ok && data.token) {
        shortUrl = location.origin + "/m/" + data.token;
        regenBtn.hidden = false;
        urlNote.textContent = "주소에 채널 이름이 드러나지 않는 짧은 주소예요. 예전 긴 주소도 계속 쓸 수 있어요.";
      } else if (data && data.needLogin) {
        urlNote.textContent = "관리자로 로그인하면 채널 이름이 안 드러나는 짧은 주소를 쓸 수 있어요. 지금은 긴 주소예요.";
        loginBtn.hidden = false;
      } else if (res.status === 401) {
        urlNote.textContent = "로그인하지 못했어요. 지금은 긴 주소예요.";
        loginBtn.hidden = false;
      }
    } catch (e) {}
    update();
  }
  loginBtn.onclick = () => loadToken(true);
  regenBtn.onclick = async () => {
    const ch = chInput.value.trim();
    if (!ch) return;
    if (!(await uiConfirm(
      "새 주소를 만들까요?",
      "지금 방송 프로그램에 넣어 둔 짧은 주소는 바로 아무것도 안 보이게 돼요. 새 주소를 복사해서 방송 프로그램의 URL을 바꿔 주세요.",
      "새 주소 만들기",
      true
    ))) return;
    regenBtn.disabled = true;
    try {
      const res = await fetch("/admin/monitor-token", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: ch })
      });
      const data = await res.json().catch(() => null);
      if (!data || !data.ok || !data.token) throw new Error((data && data.error) || "HTTP " + res.status);
      shortUrl = location.origin + "/m/" + data.token;
      update();
      toast("새 주소를 만들었어요", "복사해서 방송 프로그램의 URL을 새 주소로 바꿔 주세요.");
    } catch (e) {
      toast("새 주소를 만들지 못했어요", e.message);
    } finally {
      regenBtn.disabled = false;
    }
  };

  async function loadLook() {
    const ch = chInput.value.trim();
    lookFor = "";
    update();
    if (!ch) return;
    const my = ++lookSeq;
    try {
      const res = await fetch("/api/monitor-look?ch=" + encodeURIComponent(ch), { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (my !== lookSeq) return;
      if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || "HTTP " + res.status);
      const server = data.look ? fullLook(k => data.look[k]) : DEFAULT;
      savedJson = JSON.stringify(pick(server));
      opts = !data.look && legacy ? fullLook(k => legacy[k]) : server;
      lookFor = ch;
      update();
    } catch (e) {
      if (my !== lookSeq) return;
      applyBtn.textContent = "불러오지 못함";
      applyNote.hidden = false;
      applyNote.textContent = "저장된 모양을 불러오지 못했어요: " + e.message;
    }
  }
  let previewSeq = 0;
  async function loadPreview() {
    const ch = chInput.value.trim();
    if (!ch) { note.textContent = "채널을 입력하세요"; items = null; clearEl(host); return; }
    const my = ++previewSeq;
    note.textContent = "불러오는 중";
    try {
      const got = await fetchStack(ch);
      if (my !== previewSeq) return;
      items = got;
      renderPreview();
    } catch (e) {
      if (my !== previewSeq) return;
      items = null;
      clearEl(host);
      note.textContent = "불러오지 못했어요: " + e.message;
    }
  }
  applyBtn.onclick = async () => {
    const ch = lookFor;
    if (!ch || !dirty()) return;
    applyBtn.disabled = true;
    applyBtn.textContent = "적용하는 중";
    try {
      const res = await fetch("/admin/monitor-look", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: ch, look: pick(opts) })
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) throw new Error("관리자 로그인이 필요해요. 관리 화면에서 로그인한 뒤 다시 눌러 주세요.");
      if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || "HTTP " + res.status);
      if (ch === lookFor) {
        savedJson = JSON.stringify(pick(fullLook(k => data.look[k])));
        opts = fullLook(k => data.look[k]);
      }
      store(OLD_KEY, null);
      legacy = null;
      if (!shortUrl) loadToken();
      toast("방송 화면에 적용했어요", "켜져 있는 방송 화면은 15초 안에 바뀌어요.");
    } catch (e) {
      toast("적용하지 못했어요", e.message);
    }
    update();
  };
  let typing = null;
  chInput.addEventListener("input", () => {
    store(CH_KEY, chInput.value.trim());
    lookFor = "";
    update();
    clearTimeout(typing);
    typing = setTimeout(() => { loadLook(); loadPreview(); loadToken(); }, 400);
  });
  // 적용하지 않은 채 나가려 하면 브라우저가 한 번 물어본다.
  window.addEventListener("beforeunload", e => {
    if (dirty()) { e.preventDefault(); e.returnValue = ""; }
  });
  $("copyBtn").onclick = async () => {
    try {
      await navigator.clipboard.writeText(urlInput.value);
      toast("주소를 복사했어요", "방송 프로그램의 브라우저(웹) 소스 URL 칸에 붙여넣으세요.");
    } catch (e) {
      urlInput.select();
      toast("주소를 선택해 두었어요", "Ctrl+C(또는 길게 눌러 복사)로 복사하세요.");
    }
  };
  function toast(title, body) {
    const t = $("toast");
    $("toastTitle").textContent = title;
    $("toastBody").textContent = body;
    t.hidden = false;
    t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => { t.hidden = true; }, 3500);
    t.onclick = () => { t.hidden = true; };
  }
  update();
  loadLook();
  loadPreview();
  loadToken();
})();
</script>
</body>`;
