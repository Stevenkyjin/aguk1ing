// 2026.11.11 Ver. 2.4.23
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// monitor_drag.ts — 방송 화면 배지 끌어 옮기기 · 옮긴 자리 저장
//
// 방송 화면(/monitor?ch=채널, /m/<토큰>)의 배지를 마우스로 끌어 옮기고,
// 옮긴 자리를 채널별로 blob(monitor_pos_<채널>)에 저장한다.
//   · 칸 모드: 배지(.chip)마다 따로 움직이고, 항목 이름으로 저장한다. (순서가 바뀌어도 안 섞인다)
//   · 한 줄 모드: 띠(.bar) 전체가 한 덩어리로 움직인다.
//   · 움직이지 않고 두 번 누르면(더블클릭) 원래 자리로 돌아간다.
//   · 새로고침·방송 프로그램 재시작 뒤에도 그 자리에 남는다.
//   · 다른 기기에서 옮기면 켜져 있는 방송 화면이 다음 모양 확인(약 10초) 때 따라온다.
//
// ui.ts 는 고치지 않는다. 서버가 방송 화면 HTML 끝(</body> 앞)에 스크립트를 덧붙인다.
// main.ts 에서 쓰는 곳
//   POST /api/monitor-pos           → handleMonitorPos  (옮긴 자리 저장)
//   /monitor?ch= · /m/<토큰> 화면    → withMonitorDrag   (스크립트와 저장된 자리를 페이지에 넣기)
//   GET /api/stack?…&look=1         → withMonitorPos    (응답에 pos 를 실어 다른 기기에서 옮긴 자리 전달)

import {
  type BlobStore,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getValidatedChannel,
  jsonResponse,
  readJsonBody,
  sameOrigin,
} from "./core.ts";
import { toNfc } from "./shared.ts";

const MONITOR_POS_KEY_PREFIX = "monitor_pos_"; // blob: monitor_pos_<채널>
const MONITOR_POS_MAX = 60; // 저장하는 배지 수 한도
const MONITOR_POS_LIMIT = 5000; // 좌표 한도 (px)

// main.ts 의 짧은 주소 토큰 표와 같은 키·규칙.
// main.ts 를 import 하면 두 파일이 서로 물리므로 여기 따로 둔다.
const MONITOR_TOKENS_KEY = "monitor_tokens";
const TOKEN_RE = /^[A-Za-z0-9]{10}$/;

export type MonitorPos = Record<string, { x: number; y: number }>;

// 저장·전달 전에 항상 거친다. 좌표 말고는 아무것도 남기지 않는다.
export function sanitizeMonitorPos(raw: unknown): MonitorPos {
  const out: MonitorPos = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const clamp = (n: number) =>
    Math.max(-MONITOR_POS_LIMIT, Math.min(MONITOR_POS_LIMIT, Math.round(n)));
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MONITOR_POS_MAX) break;
    const key = toNfc(String(k)).slice(0, 80);
    if (!key || key === "__proto__" || !v || typeof v !== "object") continue;
    const x = Number((v as { x?: unknown }).x);
    const y = Number((v as { y?: unknown }).y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const p = { x: clamp(x), y: clamp(y) };
    if (!p.x && !p.y) continue; // 원래 자리는 저장하지 않는다
    out[key] = p;
    count++;
  }
  return out;
}

export async function readMonitorPos(blob: BlobStore, channel: string): Promise<MonitorPos> {
  const raw = await blob.getJSON(MONITOR_POS_KEY_PREFIX + channel).catch(() => null);
  return sanitizeMonitorPos(raw);
}

async function channelOfToken(blob: BlobStore, token: string): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  const raw = await blob.getJSON(MONITOR_TOKENS_KEY).catch(() => null);
  if (!raw || typeof raw !== "object") return null;
  const hit = Object.entries(raw as Record<string, unknown>).find(([, t]) => t === token);
  return hit ? hit[0] : null;
}

// POST /api/monitor-pos { m: 토큰 | channel: 채널, pos }
// 짧은 주소(/m/<토큰>) 방송 화면은 토큰으로 저장하므로 관리자 로그인은 요구하지 않는다.
// (방송 프로그램의 상호작용 창에는 로그인 정보가 없다)
// 채널 이름으로 저장하려면 관리자 로그인이 있어야 한다. sameOrigin 은 헤더만 넣으면 통과해서,
// 채널 이름만 알면 누구나 생방송 배지를 화면 밖으로 보낼 수 있었다. (1.8.1)
// 같은 출처에서 온 요청만 받고, 좌표 말고는 아무것도 바뀌지 않는다. 숫자·기록은 건드리지 않는다.
export async function handleMonitorPos(req: Request, url: URL, blob: BlobStore): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, { Allow: "POST" });
  }
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  if (!body) {
    return jsonResponse({ ok: false, error: "JSON body가 올바르지 않거나 너무 큽니다." }, 400);
  }
  let channel: string | null;
  if (typeof body.m === "string") {
    channel = await channelOfToken(blob, body.m);
  } else {
    // WWW-Authenticate 는 붙이지 않는다. (방송 화면에 로그인 창이 뜨지 않게)
    if (!(await getAuthenticatedAdminUser(req))) {
      return jsonResponse({ ok: false, error: "인증이 필요합니다." }, 401);
    }
    channel = getValidatedChannel(body.channel);
  }
  if (!channel) {
    return jsonResponse({ ok: false, error: "방송 화면 주소가 바뀌었거나 채널명이 올바르지 않습니다." }, 404);
  }
  const pos = sanitizeMonitorPos(body.pos);
  await blob.setJSON(MONITOR_POS_KEY_PREFIX + channel, pos);
  return jsonResponse({ ok: true });
}

// GET /api/stack?…&look=1 응답에 pos 를 덧붙인다.
// 방송 화면이 원래 10초쯤마다 부르는 요청이라, 다른 기기에서 옮긴 자리가 요청을 늘리지 않고 전달된다.
export async function withMonitorPos(
  req: Request,
  url: URL,
  blob: BlobStore,
  res: Response,
): Promise<Response> {
  if (req.method !== "GET" || url.searchParams.get("look") !== "1" || res.status !== 200) return res;
  try {
    const data = await res.clone().json();
    if (!data || data.ok !== true || typeof data.channel !== "string") return res;
    data.pos = await readMonitorPos(blob, data.channel);
    return jsonResponse(data, 200);
  } catch {
    return res;
  }
}

// 방송 화면 HTML 끝에 끌어 옮기기 스크립트와 저장된 자리를 넣는다.
// 짧은 주소(/m/<토큰>)는 페이지 안에도 채널 이름을 넣지 않으므로 토큰만 넣는다.
export async function withMonitorDrag(
  html: string,
  blob: BlobStore,
  channel: string | null,
  token: string | null = null,
): Promise<string> {
  if (!channel) return html;
  const pos = await readMonitorPos(blob, channel);
  const cfg = token ? { m: token, pos } : { ch: channel, pos };
  const block = "<style>" + DRAG_CSS + "</style>" +
    '<script type="application/json" id="dragCfg">' +
    JSON.stringify(cfg).replace(/</g, "\\u003c") +
    "</script>" +
    "<script>" + DRAG_JS + "</script>";
  const at = html.lastIndexOf("</body>");
  return at === -1 ? html + block : html.slice(0, at) + block + html.slice(at);
}

// 배지를 화면(소스) 밖으로 끌어도 스크롤바가 생기지 않게 한다.
const DRAG_CSS = `
html { overflow:hidden; }
body.overlay #strip > .chip, body.overlay #strip > .bar {
  cursor:grab; touch-action:none; -webkit-user-select:none; user-select:none;
}
body.overlay.drag-now, body.overlay.drag-now * { cursor:grabbing !important; }
`;

// 방송 화면에서 도는 스크립트. ui.ts 의 방송 화면 스크립트 뒤에 실행된다.
// (예전 방송 프로그램 브라우저에서도 돌도록 단순한 문법만 쓴다)
const DRAG_JS = `
(function () {
  var host = document.getElementById("strip");
  var cfgEl = document.getElementById("dragCfg");
  if (!host || !cfgEl) return;
  var CFG = {};
  try { CFG = JSON.parse(cfgEl.textContent) || {}; } catch (e) {}
  var pos = clean(CFG.pos);
  var drag = null, lastTap = null, saveTimer = null, quietUntil = 0;
  var realFetch = window.fetch;

  function clean(raw) {
    var out = {};
    if (!raw || typeof raw !== "object") return out;
    Object.keys(raw).forEach(function (k) {
      var v = raw[k];
      if (v && typeof v.x === "number" && typeof v.y === "number" && isFinite(v.x) && isFinite(v.y)) {
        out[k] = { x: Math.round(v.x), y: Math.round(v.y) };
      }
    });
    return out;
  }
  function get(k) {
    return Object.prototype.hasOwnProperty.call(pos, k) ? pos[k] : null;
  }

  // 저장 이름: 칸은 항목 이름, 한 줄 띠는 통째로 하나, "스택 없음" 칸도 하나
  function keyOf(el) {
    if (el.classList.contains("bar")) return "__bar";
    if (el.classList.contains("empty") || el.classList.contains("offline")) return "__empty";
    var n = el.querySelector(".name");
    return n ? (n.textContent || "").slice(0, 80) : "";
  }
  function placeAll() {
    var list = host.children;
    for (var i = 0; i < list.length; i++) {
      var el = list[i], k = keyOf(el), p = k ? get(k) : null;
      el.style.transform = p && (p.x || p.y) ? "translate(" + p.x + "px," + p.y + "px)" : "";
    }
  }

  // 글자 크기 자동 맞추기(ui.ts 의 fitInto)는 옮기기 전 자리로 재게 한다.
  // 배지를 멀리 옮겼다고 전체 글자가 작아지면 안 되니까.
  var realFit = window.fitInto;
  if (typeof realFit === "function") {
    window.fitInto = function (box, holder, w, h) {
      var list = box.children, keep = [];
      for (var i = 0; i < list.length; i++) {
        keep.push(list[i].style.transform);
        list[i].style.transform = "";
      }
      try {
        return realFit(box, holder, w, h);
      } finally {
        for (var j = 0; j < list.length; j++) list[j].style.transform = keep[j];
      }
    };
  }

  // 다른 기기에서 옮긴 자리: 방송 화면이 원래 받아 오는 /api/stack?…&look=1 응답에 실려 온다.
  if (typeof realFetch === "function") {
    window.fetch = function (input) {
      var p = realFetch.apply(window, arguments);
      var u = typeof input === "string" ? input : (input && input.url) || "";
      if (u.indexOf("/api/stack?") !== -1 && u.indexOf("look=1") !== -1) {
        p.then(function (r) { return r.clone().json(); })
          .then(function (d) { if (d && d.ok && d.pos) adopt(d.pos); })
          .catch(function () {});
      }
      return p;
    };
  }
  function adopt(raw) {
    // 끄는 중이거나, 방금 여기서 옮겨 저장 중이면 서버의 예전 값으로 되돌리지 않는다.
    if (drag || Date.now() < quietUntil) return;
    var next = clean(raw);
    if (JSON.stringify(next) === JSON.stringify(pos)) return;
    pos = next;
    placeAll();
  }

  function save() {
    quietUntil = Date.now() + 15000;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      var body = { pos: pos };
      if (CFG.m) body.m = CFG.m; else body.channel = CFG.ch;
      realFetch.call(window, "/api/monitor-pos", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      }).catch(function () {});
      quietUntil = Date.now() + 15000;
    }, 400);
  }

  // 끌어 옮기기. 숫자가 바뀌면 배지를 새로 그리므로, 움직임은 body 에서 받는다.
  // (끄는 도중에 배지가 새로 그려져도 끊기지 않게)
  host.addEventListener("pointerdown", function (e) {
    if (e.button !== 0 || drag) return;
    var el = e.target && e.target.closest ? e.target.closest(".chip, .bar") : null;
    if (!el || el.parentNode !== host) return;
    var k = keyOf(el);
    if (!k) return;
    var p = get(k) || { x: 0, y: 0 };
    drag = { k: k, id: e.pointerId, mx: e.clientX, my: e.clientY, x: p.x, y: p.y, moved: false };
    try { document.body.setPointerCapture(e.pointerId); } catch (err) {}
    document.body.classList.add("drag-now");
    e.preventDefault();
  });
  document.body.addEventListener("pointermove", function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.mx, dy = e.clientY - drag.my;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    pos[drag.k] = { x: Math.round(drag.x + dx), y: Math.round(drag.y + dy) };
    placeAll();
  });
  function end(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag;
    drag = null;
    document.body.classList.remove("drag-now");
    try { document.body.releasePointerCapture(e.pointerId); } catch (err) {}
    if (d.moved) {
      lastTap = null;
      save();
      return;
    }
    // 움직이지 않고 두 번 누르면 원래 자리로
    var now = Date.now();
    if (lastTap && lastTap.k === d.k && now - lastTap.t < 450) {
      lastTap = null;
      if (get(d.k)) {
        delete pos[d.k];
        placeAll();
        save();
      }
    } else {
      lastTap = { k: d.k, t: now };
    }
  }
  document.body.addEventListener("pointerup", end);
  document.body.addEventListener("pointercancel", end);

  // 배지를 새로 그리면 화면에 보이기 전에 바로 자리를 입힌다.
  if (window.MutationObserver) new MutationObserver(placeAll).observe(host, { childList: true });
  placeAll();
})();
`;

