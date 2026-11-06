// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 TheNoir Inc. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 TheNoir Inc.의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// theme.ts — 모든 화면(관리·모니터·엑셀)이 같이 쓰는 디자인.
//   색 : 기본 다크(모던 다크: 차콜·네이비 + 네온 블루/그린), 라이트(클린 미니멀: 흰색 + 로얄 블루)
//   글꼴 : Pretendard (jsDelivr). 없으면 기기 기본 한글 글꼴.
//   아이콘 : Tabler Icons(MIT) 중 쓰는 것만 SVG 로 넣었다. 아이콘 글꼴 전체(1MB 넘음)를 받지 않기 위해서.
//   부품 : 버튼, 카드, 목록 줄, 항목 타일, − 숫자 + 스테퍼, 스위치, 탭 바(폰)/왼쪽 메뉴(PC), 아래 시트, 토스트.
//
// 테마 설정은 localStorage "stack-theme" = "dark" | "light" | "system" (값이 없으면 dark).
// 예전 화면의 CSS 변수(--bg, --panel, --accent …)도 새 색으로 연결해 두어서, 아직 옮기지 않은 화면도 색이 맞는다.

// 쓰는 아이콘 (Tabler Icons outline, MIT License, https://tabler.io/icons)
export const ICON_PATHS: Record<string, string> = {
  "list-numbers": "<path d=\"M11 6h9\"/> <path d=\"M11 12h9\"/> <path d=\"M12 18h8\"/> <path d=\"M4 16a2 2 0 1 1 4 0c0 .591 -.5 1 -1 1.5l-3 2.5h4\"/> <path d=\"M6 10v-6l-2 2\"/>",
  "history": "<path d=\"M12 8l0 4l2 2\"/> <path d=\"M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5\"/>",
  "speakerphone": "<path d=\"M18 8a3 3 0 0 1 0 6\"/> <path d=\"M10 8v11a1 1 0 0 1 -1 1h-1a1 1 0 0 1 -1 -1v-5\"/> <path d=\"M12 8h0l4.524 -3.77a.9 .9 0 0 1 1.476 .692v12.156a.9 .9 0 0 1 -1.476 .692l-4.524 -3.77h-8a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h8\"/>",
  "robot": "<path d=\"M6 4m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z\"/> <path d=\"M12 2v2\"/> <path d=\"M9 12v9\"/> <path d=\"M15 12v9\"/> <path d=\"M5 16l4 -2\"/> <path d=\"M15 14l4 2\"/> <path d=\"M9 18h6\"/> <path d=\"M10 8v.01\"/> <path d=\"M14 8v.01\"/>",
  "shield": "<path d=\"M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1 -8.5 15a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3\"/>",
  "settings": "<path d=\"M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z\"/> <path d=\"M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0\"/>",
  "send": "<path d=\"M10 14l11 -11\"/> <path d=\"M21 3l-6.5 18a.55 .55 0 0 1 -1 0l-3.5 -7l-7 -3.5a.55 .55 0 0 1 0 -1l18 -6.5\"/>",
  "plus": "<path d=\"M12 5l0 14\"/> <path d=\"M5 12l14 0\"/>",
  "minus": "<path d=\"M5 12l14 0\"/>",
  "chevron-down": "<path d=\"M6 9l6 6l6 -6\"/>",
  "refresh": "<path d=\"M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4\"/> <path d=\"M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4\"/>",
  "smoking": "<path d=\"M3 13m0 1a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1z\"/> <path d=\"M8 13l0 4\"/> <path d=\"M16 5v.5a2 2 0 0 0 2 2a2 2 0 0 1 2 2v.5\"/>",
  "smoking-no": "<path d=\"M8 13l0 4\"/> <path d=\"M16 5v.5a2 2 0 0 0 2 2a2 2 0 0 1 2 2v.5\"/> <path d=\"M3 3l18 18\"/> <path d=\"M17 13h3a1 1 0 0 1 1 1v2c0 .28 -.115 .533 -.3 .714m-3.7 .286h-13a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1h9\"/>",
  "bowl": "<path d=\"M4 8h16a1 1 0 0 1 1 1v.5c0 1.5 -2.517 5.573 -4 6.5v1a1 1 0 0 1 -1 1h-8a1 1 0 0 1 -1 -1v-1c-1.687 -1.054 -4 -5 -4 -6.5v-.5a1 1 0 0 1 1 -1z\"/>",
  "beer": "<path d=\"M9 21h6a1 1 0 0 0 1 -1v-3.625c0 -1.397 .29 -2.775 .845 -4.025l.31 -.7c.556 -1.25 .845 -2.253 .845 -3.65v-4a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1v4c0 1.397 .29 2.4 .845 3.65l.31 .7a9.931 9.931 0 0 1 .845 4.025v3.625a1 1 0 0 0 1 1z\"/> <path d=\"M6 8h12\"/>",
  "ghost": "<path d=\"M5 11a7 7 0 0 1 14 0v7a1.78 1.78 0 0 1 -3.1 1.4a1.65 1.65 0 0 0 -2.6 0a1.65 1.65 0 0 1 -2.6 0a1.65 1.65 0 0 0 -2.6 0a1.78 1.78 0 0 1 -3.1 -1.4v-7\"/> <path d=\"M10 10l.01 0\"/> <path d=\"M14 10l.01 0\"/> <path d=\"M10 14a3.5 3.5 0 0 0 4 0\"/>",
  "mood-happy": "<path d=\"M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/> <path d=\"M9 9l.01 0\"/> <path d=\"M15 9l.01 0\"/> <path d=\"M8 13a4 4 0 1 0 8 0h-8\"/>",
  "ban": "<path d=\"M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/> <path d=\"M5.7 5.7l12.6 12.6\"/>",
  "gift": "<path d=\"M3 8m0 1a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1z\"/> <path d=\"M12 8l0 13\"/> <path d=\"M19 12v7a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-7\"/> <path d=\"M7.5 8a2.5 2.5 0 0 1 0 -5a4.8 8 0 0 1 4.5 5a4.8 8 0 0 1 4.5 -5a2.5 2.5 0 0 1 0 5\"/>",
  "trash": "<path d=\"M4 7l16 0\"/> <path d=\"M10 11l0 6\"/> <path d=\"M14 11l0 6\"/> <path d=\"M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12\"/> <path d=\"M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3\"/>",
  "x": "<path d=\"M18 6l-12 12\"/> <path d=\"M6 6l12 12\"/>",
  "check": "<path d=\"M5 12l5 5l10 -10\"/>",
  "logout": "<path d=\"M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2\"/> <path d=\"M9 12h12l-3 -3\"/> <path d=\"M18 15l3 -3\"/>",
  "search": "<path d=\"M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0\"/> <path d=\"M21 21l-6 -6\"/>",
  "calendar": "<path d=\"M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12z\"/> <path d=\"M16 3v4\"/> <path d=\"M8 3v4\"/> <path d=\"M4 11h16\"/> <path d=\"M11 15h1\"/> <path d=\"M12 15v3\"/>",
  "alert-triangle": "<path d=\"M12 9v4\"/> <path d=\"M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z\"/> <path d=\"M12 16h.01\"/>",
  "clock": "<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0\"/> <path d=\"M12 7v5l3 3\"/>",
  "download": "<path d=\"M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2\"/> <path d=\"M7 11l5 5l5 -5\"/> <path d=\"M12 4l0 12\"/>",
  "upload": "<path d=\"M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2\"/> <path d=\"M7 9l5 -5l5 5\"/> <path d=\"M12 4l0 12\"/>",
  "eye": "<path d=\"M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/> <path d=\"M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6\"/>",
  "eye-off": "<path d=\"M10.585 10.587a2 2 0 0 0 2.829 2.828\"/> <path d=\"M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87\"/> <path d=\"M3 3l18 18\"/>",
  "copy": "<path d=\"M7 7m0 2.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z\"/> <path d=\"M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1\"/>",
  "table": "<path d=\"M3 5a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14z\"/> <path d=\"M3 10h18\"/> <path d=\"M10 3v18\"/>",
  "device-tv": "<path d=\"M3 7m0 2a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z\"/> <path d=\"M16 3l-4 4l-4 -4\"/>",
  "moon": "<path d=\"M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454z\"/>",
  "sun": "<path d=\"M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\"/> <path d=\"M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7\"/>",
  "link": "<path d=\"M9 15l6 -6\"/> <path d=\"M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464\"/> <path d=\"M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463\"/>",
  "pencil": "<path d=\"M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4\"/> <path d=\"M13.5 6.5l4 4\"/>",
  "external-link": "<path d=\"M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6\"/> <path d=\"M11 13l9 -9\"/> <path d=\"M15 4h5v5\"/>",
  "chevron-left": "<path d=\"M15 6l-6 6l6 6\"/>",
  "chevron-right": "<path d=\"M9 6l6 6l-6 6\"/>",
  "arrow-left": "<path d=\"M5 12l14 0\"/> <path d=\"M5 12l6 6\"/> <path d=\"M5 12l6 -6\"/>",
  "dots": "<path d=\"M5 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/> <path d=\"M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/> <path d=\"M19 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/>",
  "info-circle": "<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0\"/> <path d=\"M12 9h.01\"/> <path d=\"M11 12h1v4h1\"/>",
  "users": "<path d=\"M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\"/> <path d=\"M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2\"/> <path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/> <path d=\"M21 21v-2a4 4 0 0 0 -3 -3.85\"/>",
  "chart-bar": "<path d=\"M3 13a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z\"/> <path d=\"M15 9a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z\"/> <path d=\"M9 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z\"/> <path d=\"M4 20h14\"/>",
  "wallet": "<path d=\"M17 8v-3a1 1 0 0 0 -1 -1h-10a2 2 0 0 0 0 4h12a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1 -1 1h-12a2 2 0 0 1 -2 -2v-12\"/> <path d=\"M20 12v4h-4a2 2 0 0 1 0 -4h4\"/>",
  "mood-smile": "<path d=\"M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/> <path d=\"M9 10l.01 0\"/> <path d=\"M15 10l.01 0\"/> <path d=\"M9.5 15a3.5 3.5 0 0 0 5 0\"/>"
};

// 서버에서 HTML 을 만들 때 쓰는 아이콘
export function icon(name: string, label = ""): string {
  const body = ICON_PATHS[name] || "";
  const a11y = label
    ? ` role="img" aria-label="${label.replace(/"/g, "&quot;")}"`
    : ` aria-hidden="true"`;
  return `<svg class="ico" viewBox="0 0 24 24"${a11y}>${body}</svg>`;
}

// 항목별 아이콘·색. 목록에 없는 항목은 첫 글자 + 이름으로 계산한 색(늘 같은 색).
export const ITEM_LOOKS: Record<string, { icon: string; hue: number }> = {
  "흡연": { icon: "smoking", hue: 0 },
  "금연": { icon: "smoking-no", hue: 2 },
  "먹어": { icon: "bowl", hue: 1 },
  "먹지마": { icon: "ban", hue: 2 },
  "짠": { icon: "beer", hue: 5 },
  "오늘의 재미": { icon: "mood-happy", hue: 4 },
  "무서움 지수": { icon: "ghost", hue: 3 },
};

export const FONT_STACK =
  `"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", system-ui, sans-serif`;

// <head> 에 넣는 공통 부분. 테마는 화면이 그려지기 전에 정해서 깜빡이지 않게 한다.
// 글꼴 CSS 는 다른 서버(jsDelivr)에서 오므로 내용이 바뀌면 브라우저가 쓰지 않도록 해시(SRI)를 붙인다. (1.3.0)
// 관리 화면에 남이 바꾼 CSS 가 들어가면 화면을 가리거나 입력값을 빼낼 수 있다.
// 해시는 npm pretendard@1.3.9 꾸러미의 이 파일 그대로다. (jsDelivr /npm/ 은 꾸러미 파일을 그대로 내려준다)
// 맞지 않으면 글꼴만 기기 기본 한글 글꼴로 바뀌고 화면은 그대로 동작한다.
// 버전을 올리면 해시도 새로 계산할 것: openssl dgst -sha384 -binary 파일 | openssl base64 -A
const PRETENDARD_CSS =
  "https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css";
const PRETENDARD_SRI = "sha384-uR1wgObmx89ZQ4VVXHdzjbDJZ1PvBK01K+E3GebmaBKdZ87qRJvBWPoPbzWeEd5T";

// forceDark: 방송 화면(모니터)처럼 설정과 관계없이 다크로 보여줄 때
export function themeHead(forceDark = false): string {
  return `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#121212">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="stylesheet" href="${PRETENDARD_CSS}" integrity="${PRETENDARD_SRI}" crossorigin="anonymous" referrerpolicy="no-referrer">
<script>
(function () {
  var d = document.documentElement, pref = "dark";
  try { pref = localStorage.getItem("stack-theme") || "dark"; } catch (e) {}
  if (pref !== "light" && pref !== "system") pref = "dark";
  ${forceDark ? 'pref = "dark";' : ""}
  var dark = pref === "dark" || (pref === "system" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  d.dataset.themePref = pref;
  d.dataset.theme = dark ? "dark" : "light";
})();
</script>`;
}

export const THEME_CSS = `
:root, [data-theme="dark"] {
  --c-bg:#121212; --c-card:#1A1A2E; --c-raise:#20203A; --c-btn:#2A2A45; --c-btn-hover:#34345A;
  --c-field:#101019; --c-line:#26263F; --c-text:#F5F5F5; --c-text-2:#A5A5C0; --c-text-3:#7C7C99;
  --c-accent:#00F2FE; --c-on-accent:#03191C; --c-accent-soft:rgba(0,242,254,.12);
  --c-go:#00FF7F; --c-on-go:#052A16; --c-danger:#FF4D6D; --c-danger-soft:rgba(255,77,109,.14);
  --c-danger-line:#5A2433; --c-warn:#FFC857; --c-scrim:rgba(4,4,12,.62);
  --h0:#00F2FE; --h1:#FFC857; --h2:#FF4D6D; --h3:#A48BFF; --h4:#00FF7F; --h5:#6EA8FF;
  color-scheme:dark;
}
[data-theme="light"] {
  --c-bg:#FFFFFF; --c-card:#F8F9FA; --c-raise:#FFFFFF; --c-btn:#E9EDF2; --c-btn-hover:#DDE3EA;
  --c-field:#FFFFFF; --c-line:#E2E8F0; --c-text:#1E293B; --c-text-2:#5B6B82; --c-text-3:#8492A6;
  --c-accent:#2563EB; --c-on-accent:#FFFFFF; --c-accent-soft:rgba(37,99,235,.10);
  --c-go:#2563EB; --c-on-go:#FFFFFF; --c-danger:#E11D48; --c-danger-soft:rgba(225,29,72,.08);
  --c-danger-line:#F6C7D2; --c-warn:#B45309; --c-scrim:rgba(15,23,42,.38);
  --h0:#2563EB; --h1:#F59E0B; --h2:#E11D48; --h3:#7C3AED; --h4:#059669; --h5:#0EA5E9;
  color-scheme:light;
}
:root {
  --font:${FONT_STACK};
  --font-num:${FONT_STACK};
  /* 아직 새 디자인으로 옮기지 않은 화면용 (예전 변수 이름 → 새 색) */
  --bg:var(--c-bg); --panel:var(--c-card); --line:var(--c-line); --text:var(--c-text);
  --dim:var(--c-text-2); --input-bg:var(--c-field); --accent:var(--c-accent);
  --accent-soft:var(--c-accent-soft); --on-accent:var(--c-on-accent);
  --warn:var(--c-warn); --warn-soft:rgba(255,200,87,.14);
  --danger:var(--c-danger); --danger-soft:var(--c-danger-soft);
  --reset:var(--h3); --reset-soft:rgba(164,139,255,.16);
  --font-body:var(--font); --font-display:var(--font); --font-mono:ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --radius:12px; --radius-lg:18px; --shadow:none;
}
* { box-sizing:border-box; }
[hidden] { display:none !important; }
html { -webkit-text-size-adjust:100%; }
body {
  margin:0; min-height:100vh; background:var(--c-bg); color:var(--c-text);
  font-family:var(--font); font-size:15px; line-height:1.5; letter-spacing:-0.01em;
  -webkit-font-smoothing:antialiased; -webkit-tap-highlight-color:transparent;
  word-break:keep-all; overflow-wrap:break-word;
}
:focus-visible { outline:2px solid var(--c-accent); outline-offset:2px; border-radius:8px; }
button { font:inherit; color:inherit; cursor:pointer; }
input, select, textarea { font:inherit; color:var(--c-text); }
.ico { width:1.2em; height:1.2em; flex:none; vertical-align:-0.22em; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
.num { font-family:var(--font-num); font-variant-numeric:tabular-nums; }

/* 버튼 */
.btn {
  display:inline-flex; align-items:center; justify-content:center; gap:6px;
  min-height:44px; padding:0 16px; border:0; border-radius:12px;
  background:var(--c-btn); color:var(--c-text); font-size:14px; font-weight:700; white-space:nowrap;
  transition:background-color .12s, transform .08s;
}
.btn:hover { background:var(--c-btn-hover); }
.btn:active { transform:scale(.97); }
.btn:disabled { opacity:.45; cursor:default; transform:none; }
.btn-primary { background:var(--c-accent); color:var(--c-on-accent); }
.btn-primary:hover { background:var(--c-accent); filter:brightness(1.08); }
.btn-danger { color:var(--c-danger); }
.btn-danger-solid { background:var(--c-danger); color:#fff; }
.btn-danger-solid:hover { background:var(--c-danger); filter:brightness(1.08); }
.btn-quiet { background:transparent; color:var(--c-text-2); }
.btn-quiet:hover { background:var(--c-btn); color:var(--c-text); }
.btn-sm { min-height:34px; padding:0 12px; font-size:13px; border-radius:10px; }
.btn-block { width:100%; }
.icon-btn {
  width:40px; height:40px; flex:none; display:grid; place-items:center; border:0; border-radius:12px;
  background:transparent; color:var(--c-text-2); font-size:18px;
}
.icon-btn:hover { background:var(--c-btn); color:var(--c-text); }

/* 입력칸 */
.field {
  width:100%; min-height:48px; padding:0 14px; border:1px solid var(--c-line); border-radius:12px;
  background:var(--c-field); font-size:16px;
}
.field:focus { outline:none; border-color:var(--c-accent); }
textarea.field { padding:12px 14px; min-height:96px; resize:vertical; line-height:1.5; }
.field-label { display:block; margin:0 0 6px; font-size:13px; font-weight:600; color:var(--c-text-2); }
.field-error { margin:6px 0 0; font-size:13px; color:var(--c-danger); min-height:0; }

/* 카드 · 목록 줄 */
.card { background:var(--c-card); border-radius:18px; padding:16px 18px; }
.card + .card { margin-top:12px; }
.card-title { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0 0 4px; font-size:16px; font-weight:700; }
.card-hint { font-size:12px; font-weight:500; color:var(--c-text-2); }
.list-row { display:flex; align-items:center; gap:12px; min-height:60px; padding:8px 0; }
.list-row + .list-row { border-top:1px solid var(--c-line); }
.muted { color:var(--c-text-2); }
.attn { color:var(--c-danger); }

/* 항목 타일: 다크는 옅은 바탕 + 색 아이콘, 라이트는 색 바탕 + 흰 아이콘 */
.tile {
  --hue:var(--h0);
  width:36px; height:36px; flex:none; display:grid; place-items:center; border-radius:11px;
  background:color-mix(in srgb, var(--hue) 15%, var(--c-card)); color:var(--hue);
  font-size:18px; font-weight:800;
}
.tile .ico { width:20px; height:20px; }
.tile.h1 { --hue:var(--h1); } .tile.h2 { --hue:var(--h2); } .tile.h3 { --hue:var(--h3); }
.tile.h4 { --hue:var(--h4); } .tile.h5 { --hue:var(--h5); }
[data-theme="light"] .tile { background:var(--hue); color:#fff; }
[data-theme="light"] .tile.h1 { color:#3D2600; }
/* 라이트 화면 안에 다크로 보여줄 부분(방송 화면 미리 보기 등) */
[data-theme="light"] [data-theme="dark"] .tile { background:color-mix(in srgb, var(--hue) 15%, var(--c-card)); color:var(--hue); }

/* − 숫자 + */
.stepper { display:flex; align-items:center; gap:6px; flex:none; }
.step-btn {
  width:44px; height:44px; display:grid; place-items:center; border:0; border-radius:13px;
  background:var(--c-btn); color:var(--c-text); font-size:20px;
}
.step-btn:hover { background:var(--c-btn-hover); }
.step-btn:active { transform:scale(.94); }
.step-btn.plus { background:var(--c-go); color:var(--c-on-go); }
.step-btn.plus:hover { filter:brightness(1.08); }
.step-count {
  min-width:52px; height:44px; padding:0 6px; border:0; border-radius:12px; background:transparent;
  font-size:24px; font-weight:800; text-align:center;
}
.step-count:hover { background:var(--c-btn); }

/* 스위치 (체크박스를 그대로 쓴다) */
.switch {
  appearance:none; -webkit-appearance:none; position:relative; flex:none; margin:0;
  width:46px; height:28px; border-radius:99px; background:var(--c-btn); cursor:pointer;
  transition:background-color .15s;
}
.switch::after {
  content:""; position:absolute; top:3px; left:3px; width:22px; height:22px; border-radius:50%;
  background:var(--c-text-3); transition:transform .15s, background-color .15s;
}
.switch:checked { background:var(--c-go); }
.switch:checked::after { transform:translateX(18px); background:var(--c-on-go); }
.switch:disabled { opacity:.4; cursor:default; }

/* 알약 선택 (필터·테마 등) */
.seg { display:flex; gap:4px; padding:4px; border-radius:14px; background:var(--c-field); }
.seg button {
  flex:1; min-height:38px; border:0; border-radius:10px; background:transparent;
  color:var(--c-text-2); font-size:13px; font-weight:700;
}
.seg button[aria-pressed="true"] { background:var(--c-btn); color:var(--c-accent); }
.chip-btn {
  display:inline-flex; align-items:center; gap:6px; min-height:36px; padding:0 14px;
  border:0; border-radius:99px; background:var(--c-card); color:var(--c-text); font-size:13px; font-weight:600; white-space:nowrap;
}
.chip-btn[aria-pressed="true"] { background:var(--c-accent); color:var(--c-on-accent); }

/* 앱 틀: 폰은 아래 탭 바, PC(900px 이상)는 왼쪽 메뉴 */
.app { max-width:600px; margin:0 auto; padding:calc(env(safe-area-inset-top) + 6px) 16px calc(104px + env(safe-area-inset-bottom)); }
.tabbar {
  position:fixed; left:0; right:0; bottom:0; z-index:40; display:flex;
  padding:6px 6px calc(6px + env(safe-area-inset-bottom));
  background:var(--c-bg); border-top:1px solid var(--c-line);
}
.tabbar .rail-brand { display:none; }
.tabbar .tab {
  flex:1; min-height:52px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:3px;
  border:0; border-radius:12px; background:transparent; color:var(--c-text-3); font-size:11px; font-weight:600;
}
.tabbar .tab .ico { width:22px; height:22px; }
.tabbar .tab[aria-selected="true"] { color:var(--c-accent); font-weight:800; }
.tabbar a.tab { text-decoration:none; }
@media (min-width:900px) {
  body { padding-left:220px; }
  .app { max-width:720px; padding-bottom:64px; }
  .tabbar {
    top:0; right:auto; width:220px; flex-direction:column; gap:2px;
    padding:24px 12px; border-top:0; border-right:1px solid var(--c-line); background:var(--c-card);
  }
  .tabbar .rail-brand { display:block; padding:0 12px 20px; font-size:17px; font-weight:800; }
  .tabbar .tab { flex:none; flex-direction:row; justify-content:flex-start; gap:10px; min-height:44px; padding:0 12px; font-size:14px; }
  .tabbar .tab[aria-selected="true"] { background:var(--c-accent-soft); }
  .tabbar .rail-sep { height:1px; margin:10px 8px; background:var(--c-line); }
}
.tabbar .rail-sep, .tabbar .rail-only { display:none; }
@media (min-width:900px) { .tabbar .rail-sep { display:block; } .tabbar .rail-only { display:flex; } }
.tile-sm { width:24px; height:24px; border-radius:7px; font-size:12px; }
.tile-sm .ico { width:15px; height:15px; }

/* 아래에서 올라오는 확인 시트 (PC 에서는 가운데 창) */
dialog.sheet {
  width:100%; max-width:520px; max-height:88vh; overflow:auto; margin:auto auto 0; padding:0; border:0;
  border-radius:22px 22px 0 0; background:var(--c-raise); color:var(--c-text);
}
dialog.sheet::backdrop { background:var(--c-scrim); }
dialog.sheet[open] { animation:sheet-up .2s ease-out; }
.sheet-body { padding:22px 20px calc(18px + env(safe-area-inset-bottom)); }
.sheet-grip { width:40px; height:4px; margin:-10px auto 14px; border-radius:99px; background:var(--c-btn); }
.sheet-title { margin:0 0 6px; font-size:19px; font-weight:800; }
.sheet-text { margin:0 0 16px; font-size:14px; color:var(--c-text-2); white-space:pre-line; word-break:keep-all; }
.sheet-slot:not(:empty) { margin:0 0 16px; }
.sheet-actions {
  position:sticky; bottom:calc(-18px - env(safe-area-inset-bottom)); display:flex; gap:8px;
  margin:0 -20px calc(-18px - env(safe-area-inset-bottom)); padding:10px 20px calc(18px + env(safe-area-inset-bottom));
  background:var(--c-raise);
}
.sheet-actions .btn { flex:1; min-height:50px; }
.sheet-actions.stack { flex-direction:column; gap:6px; }
.sheet-actions.stack .btn { justify-content:flex-start; padding:0 18px; }
@media (min-width:640px) {
  dialog.sheet { margin:auto; border-radius:22px; }
  dialog.sheet[open] { animation:sheet-fade .16s ease-out; }
  .sheet-grip { display:none; }
}
@keyframes sheet-up { from { transform:translateY(24px); opacity:.4; } to { transform:none; opacity:1; } }
@keyframes sheet-fade { from { transform:scale(.97); opacity:0; } to { transform:none; opacity:1; } }

/* 토스트 */
.toast {
  position:fixed; left:50%; bottom:calc(84px + env(safe-area-inset-bottom)); z-index:60;
  width:min(92vw, 420px); transform:translateX(-50%);
  padding:14px 16px; border-radius:16px; background:var(--c-raise); color:var(--c-text);
  border:1px solid var(--c-line); cursor:pointer;
}
.toast-title { margin:0 0 2px; font-size:14px; font-weight:800; }
.toast-body { font-size:13px; line-height:1.55; color:var(--c-text-2); white-space:pre-line; word-break:break-word; }
.toast.show { animation:toast-in .22s ease-out; }
@keyframes toast-in { from { opacity:0; transform:translate(-50%, 10px); } to { opacity:1; transform:translate(-50%, 0); } }
@media (min-width:900px) { .toast { bottom:28px; left:calc(50% + 110px); } }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation:none !important; transition:none !important; }
}
`;

// 브라우저에서 쓰는 공통 도구: 테마 바꾸기, 아이콘, 항목 모양, 확인 시트(confirm/prompt 대신)
export const THEME_JS = `
const ICONS = ${JSON.stringify(ICON_PATHS)};
// HTML 이스케이프. 관리·엑셀·방송 화면이 모두 이 하나를 쓴다. (innerHTML 에 넣는 글자는 반드시 거칠 것)
function escHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const ITEM_LOOKS = ${JSON.stringify(ITEM_LOOKS)};
function svgIcon(name, label) {
  const a = label ? ' role="img" aria-label="' + String(label).replace(/"/g, "&quot;") + '"' : ' aria-hidden="true"';
  return '<svg class="ico" viewBox="0 0 24 24"' + a + ">" + (ICONS[name] || "") + "</svg>";
}
function itemLook(name) {
  const key = String(name || "").trim();
  // hasOwnProperty: "constructor" 같은 이름에 Object 의 함수가 나오지 않게 (1.3.0)
  if (Object.prototype.hasOwnProperty.call(ITEM_LOOKS, key)) return ITEM_LOOKS[key];
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return { icon: "", hue: h % 6, letter: Array.from(key)[0] || "?" };
}
function itemTile(name) {
  const look = itemLook(name);
  const tile = document.createElement("span");
  tile.className = "tile h" + look.hue;
  if (look.icon) tile.innerHTML = svgIcon(look.icon);
  else tile.textContent = look.letter;
  return tile;
}

function getThemePref() {
  return document.documentElement.dataset.themePref || "dark";
}
function applyThemePref(pref) {
  const d = document.documentElement;
  if (pref !== "light" && pref !== "system") pref = "dark";
  const dark = pref === "dark" || (pref === "system" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  d.dataset.themePref = pref;
  d.dataset.theme = dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? "#121212" : "#FFFFFF";
}
function setThemePref(pref) {
  try { localStorage.setItem("stack-theme", pref); } catch (e) {}
  applyThemePref(pref);
}
if (window.matchMedia) {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (getThemePref() === "system") applyThemePref("system");
  });
}
applyThemePref(getThemePref());

// 확인 시트. actions: [{ id, label, kind: "primary" | "danger" | "" }]
// 반환: 누른 버튼의 id (바깥을 누르거나 Esc 면 null)
let sheetEl = null;
function uiSheet(opts) {
  if (!window.HTMLDialogElement) {
    // 아주 오래된 브라우저: 기본 확인 창으로 대신한다.
    const ok = window.confirm([opts.title, opts.text].filter(Boolean).join("\\n\\n"));
    const main = (opts.actions || []).find(a => a.kind);
    return Promise.resolve(ok ? (main ? main.id : "ok") : null);
  }
  if (!sheetEl) {
    sheetEl = document.createElement("dialog");
    sheetEl.className = "sheet";
    document.body.appendChild(sheetEl);
  }
  const el = sheetEl;
  el.innerHTML = '<div class="sheet-body"><div class="sheet-grip"></div><h2 class="sheet-title"></h2><p class="sheet-text"></p><div class="sheet-slot"></div><div class="sheet-actions"></div></div>';
  el.querySelector(".sheet-title").textContent = opts.title || "";
  const textEl = el.querySelector(".sheet-text");
  if (opts.text) textEl.textContent = opts.text; else textEl.remove();
  if (opts.content) el.querySelector(".sheet-slot").appendChild(opts.content);
  const actionsEl = el.querySelector(".sheet-actions");
  if (opts.stack) actionsEl.classList.add("stack");
  return new Promise(resolve => {
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      el.onclick = null;
      el.oncancel = null;
      if (el.open) el.close();
      resolve(value);
    };
    (opts.actions || [{ id: null, label: "닫기" }]).forEach(a => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn" + (a.kind === "primary" ? " btn-primary" : a.kind === "danger" ? " btn-danger-solid" : a.kind === "danger-text" ? " btn-danger" : "");
      b.textContent = a.label;
      b.onclick = () => {
        if (a.validate && a.validate() === false) return;
        finish(a.id);
      };
      actionsEl.appendChild(b);
    });
    el.oncancel = e => { e.preventDefault(); finish(null); };
    el.onclick = e => { if (e.target === el) finish(null); };
    el.showModal();
    const focusTarget = el.querySelector("input, textarea, select") || actionsEl.lastElementChild;
    if (focusTarget) setTimeout(() => focusTarget.focus({ preventScroll: true }), 30);
    el.scrollTop = 0;
  });
}
async function uiConfirm(title, text, okLabel, danger) {
  const r = await uiSheet({
    title, text,
    actions: [{ id: "no", label: "취소" }, { id: "yes", label: okLabel || "확인", kind: danger ? "danger" : "primary" }]
  });
  return r === "yes";
}
`;
