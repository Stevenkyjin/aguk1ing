// 2026.11.11 Ver. 2.4.23
// goal.ts — 방송 화면용 "오늘 후원 목표 바" 오버레이.
//   /goal?ch=채널            → OBS 브라우저 소스로 넣는 투명 배경 목표 바 (공개, 10초마다 /api/goal 읽음)
//   GET  /api/goal?ch=채널   → { target, current, percent, day } (공개, 방송 화면이 읽는다)
//   GET  /admin/goal?ch=채널 → 목표 금액 설정 폼 (관리자)
//   POST /admin/goal { channel, target } → 목표 금액 저장 (관리자)
//
// 목표 금액(target)은 채널별 상시 설정이고, 진행도(current)는 오늘(방송일) 후원 합계다.
// (readDonationToday 는 06시 방송일 경계로 리셋되므로 "오늘 모금액"이 된다)

import { type BlobStore, getJSONOr } from "./core.ts";
import { readDonationToday } from "./donation.ts";
import { escapeHtml, won } from "./notify.ts";

export const GOAL_KEY_PREFIX = "goal_"; // blob: goal_<채널> = { target, updatedAt }

export type GoalConfig = { target: number; updatedAt?: string };

export function goalKey(channel: string): string {
  return `${GOAL_KEY_PREFIX}${channel}`;
}

// 목표 금액 검증: 0 이상 정수(원), 10억 상한. 0 이면 "목표 없음".
export function sanitizeTarget(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, 1_000_000_000);
}

export async function readGoalTarget(
  blob: Pick<BlobStore, "getJSON">,
  channel: string,
): Promise<number> {
  const cfg = await getJSONOr<GoalConfig | null>(blob, goalKey(channel), null);
  return sanitizeTarget(cfg?.target);
}

export async function writeGoalTarget(
  blob: Pick<BlobStore, "setJSON">,
  channel: string,
  target: number,
): Promise<void> {
  await blob.setJSON(goalKey(channel), {
    target: sanitizeTarget(target),
    updatedAt: new Date().toISOString(),
  });
}

export type GoalSnapshot = {
  target: number;
  current: number;
  percent: number; // 0~100 로 자른 값 (표시용)
  day: string;
};

// 오늘 모금액 / 목표를 모은다.
export async function goalSnapshot(
  blob: Pick<BlobStore, "getJSON">,
  channel: string,
): Promise<GoalSnapshot> {
  const [target, today] = await Promise.all([
    readGoalTarget(blob, channel),
    readDonationToday(blob, channel),
  ]);
  const current = Math.max(0, Math.floor(today.won || 0));
  const percent = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
  return { target, current, percent, day: today.day };
}

// ── OBS 오버레이 페이지 (투명 배경, 공개) ──────────────────────
export function renderGoalOverlay(channel: string): string {
  const chJson = JSON.stringify(channel).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>후원 목표</title>
<style>
  :root { color-scheme: light dark; }
  html, body { margin: 0; padding: 0; background: transparent; }
  #wrap {
    font-family: Pretendard, system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
    padding: 10px 14px; color: #fff;
    text-shadow: 0 1px 2px rgba(0,0,0,.65), 0 0 1px rgba(0,0,0,.9);
  }
  #row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px;
    font-size: 18px; font-weight: 700; margin-bottom: 6px; }
  #pct { font-variant-numeric: tabular-nums; }
  #bar { position: relative; height: 18px; border-radius: 999px;
    background: rgba(0,0,0,.38); box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.55); overflow: hidden; }
  #fill { height: 100%; width: 0%; border-radius: 999px;
    background: linear-gradient(90deg, #ffb020, #ff5f6d); transition: width .6s ease; }
  #hidden { display: none; }
</style>
</head>
<body>
<div id="wrap">
  <div id="row"><span id="label">오늘 후원</span><span id="pct"></span></div>
  <div id="bar"><div id="fill"></div></div>
</div>
<script>
  var CH = ${chJson};
  var wrap = document.getElementById("wrap");
  var label = document.getElementById("label");
  var pct = document.getElementById("pct");
  var fill = document.getElementById("fill");
  function won(n){ try { return Number(n).toLocaleString("ko-KR") + "원"; } catch(_) { return n + "원"; } }
  async function load(){
    try {
      var res = await fetch("/api/goal?ch=" + encodeURIComponent(CH), { cache: "no-store" });
      if (!res.ok) return;
      var d = await res.json();
      if (!d || !d.ok) return;
      if (!d.target || d.target <= 0) { wrap.style.display = "none"; return; } // 목표 미설정이면 숨김
      wrap.style.display = "";
      label.textContent = "오늘 후원 " + won(d.current) + " / " + won(d.target);
      pct.textContent = d.percent + "%";
      fill.style.width = Math.min(100, d.percent) + "%";
    } catch(_) {}
  }
  load();
  setInterval(load, 10000);
</script>
</body>
</html>`;
}

// ── 관리자 설정 폼 (GET /admin/goal) ──────────────────────────
export function renderGoalAdmin(channel: string, target: number): string {
  const ch = escapeHtml(channel);
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>후원 목표 설정</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 460px; margin: 40px auto; padding: 0 16px; }
  h1 { font-size: 20px; } label { display:block; margin: 14px 0 6px; font-weight: 600; }
  input { width: 100%; padding: 10px; font-size: 16px; box-sizing: border-box; }
  button { margin-top: 16px; padding: 10px 16px; font-size: 16px; cursor: pointer; }
  .hint { color: #666; font-size: 13px; margin-top: 8px; }
  .url { background:#f4f4f5; padding:8px; border-radius:6px; word-break: break-all; font-size: 13px; }
  #msg { margin-top: 12px; font-weight: 600; }
</style>
</head>
<body>
  <h1>후원 목표 설정 · ${ch}</h1>
  <label for="target">오늘 목표 금액 (원)</label>
  <input id="target" type="number" min="0" step="1000" value="${target || ""}" placeholder="예: 100000 (0 또는 비우면 끔)">
  <button id="save">저장</button>
  <p id="msg"></p>
  <p class="hint">방송 화면(OBS) 브라우저 소스에 넣을 주소:</p>
  <p class="url" id="overlayUrl"></p>
  <p class="hint">목표를 0 또는 비워 저장하면 방송 화면에서 목표 바가 숨겨집니다. 진행도는 오늘(06시 기준) 후원 합계입니다.</p>
<script>
  var CH = ${JSON.stringify(channel).replace(/</g, "\\u003c")};
  document.getElementById("overlayUrl").textContent = location.origin + "/goal?ch=" + encodeURIComponent(CH);
  document.getElementById("save").addEventListener("click", async function(){
    var msg = document.getElementById("msg");
    var target = Number(document.getElementById("target").value) || 0;
    msg.textContent = "저장 중…";
    try {
      var res = await fetch("/admin/goal", {
        method: "POST",
        headers: { "content-type": "application/json", "x-requested-with": "aguking-admin" },
        body: JSON.stringify({ channel: CH, target: target })
      });
      var d = await res.json().catch(function(){ return null; });
      msg.textContent = (res.ok && d && d.ok) ? ("저장됐어요. 현재 목표: " + (d.target ? d.target.toLocaleString("ko-KR") + "원" : "없음")) : ("저장 실패: " + ((d && d.error) || res.status));
    } catch(e) { msg.textContent = "저장 실패: " + e; }
  });
</script>
</body>
</html>`;
}

