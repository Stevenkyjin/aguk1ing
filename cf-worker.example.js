// 2026.10.31 Ver. 2.4.11
// cf-worker.example.js — Cloudflare Workers 1분 크론 예제.
// 실제 배포: https://aguking-announce-cron.qscesz0102.workers.dev/
// Val Town 크론은 매일 06시 초기화(cron.ts) 하나뿐이라, 예약 공지·엑셀 자동 타이머·
// 상태 점검은 이 워커가 1분마다 POST /admin/announcement-run-due 를 호출하는 방식으로 돈다.
// (받는 쪽: main.ts → handleAnnouncementRunDue → processDueAnnouncements + syncExcelTimer)
//
// wrangler.toml:
//   name = "aguking-announce-cron"
//   main = "cf-worker.js"
//   compatibility_date = "2024-01-01"
//   [triggers]
//   crons = ["* * * * *"]
//
// 시크릿 (Val Town의 ANNOUNCEMENT_CRON_SECRET 과 같은 값):
//   wrangler secret put ANNOUNCEMENT_CRON_SECRET
// 그 외 vars:
//   STACK_URL = "https://aguking-stack.val.run"  (wrangler.toml [vars] 또는 대시보드)

const RUN_DUE_PATH = "/admin/announcement-run-due";

async function callRunDue(env) {
  const base = (env.STACK_URL || "https://aguking-stack.val.run").replace(/\/+$/, "");
  const res = await fetch(base + RUN_DUE_PATH, {
    method: "POST",
    headers: { "x-announcement-key": env.ANNOUNCEMENT_CRON_SECRET || "" },
  });
  const body = await res.text().catch(() => "");
  // 403 = 키 불일치(양쪽 시크릿 확인), 405 = GET으로 호출함(POST 확인).
  if (!res.ok) throw new Error(`run-due HTTP ${res.status}: ${body.slice(0, 200)}`);
  return body.slice(0, 200);
}

// 길이·내용과 상관없이 같은 시간에 비교한다. (키를 한 글자씩 맞혀 보는 시간 차 공격 방지)
function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

export default {
  // 1분 크론. throw하면 Workers가 재시도·알림하므로 조용히 넘기지 않는다.
  async scheduled(_event, env, _ctx) {
    console.log("run-due ok:", await callRunDue(env));
  },
  // 상태 확인·직접 실행 (1.3.0)
  //   상태 확인:  GET /
  //   직접 실행:  POST / (헤더 x-announcement-key: <ANNOUNCEMENT_CRON_SECRET>)
  // 예전에는 GET /?key=<키> 로 실행했는데, 주소에 실린 키는 브라우저 기록·로그에 남고
  // GET 은 링크만 눌러도 실행되므로 POST + 헤더로 바꿨다. GET /?key= 는 더 이상 실행하지 않는다.
  async fetch(req, env, _ctx) {
    if (req.method === "GET") {
      return new Response(
        "예약 공지 발송기가 동작 중입니다. 직접 실행하려면 POST 요청에 x-announcement-key 헤더를 붙이세요.",
        { headers: { "content-type": "text/plain; charset=utf-8" } },
      );
    }
    if (req.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, POST" } });
    }
    const key = req.headers.get("x-announcement-key") || "";
    const secret = env.ANNOUNCEMENT_CRON_SECRET || "";
    if (!secret || !key || !timingSafeEqual(key, secret)) return new Response("Forbidden", { status: 403 });
    try {
      const result = await callRunDue(env);
      return new Response(`run-due ok: ${result}`, {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    } catch (err) {
      return new Response(String(err).slice(0, 300), { status: 502 });
    }
  },
};
