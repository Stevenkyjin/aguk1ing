// 2026.12.03 Ver. 2.4.34
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createClient } from "@libsql/client";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pbkdf2Sync } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { createBlobStore } from "./storage.ts";
// @ts-ignore Build configuration is JavaScript.
import { vercelBuildOptions } from "../scripts/vercel-build-options.mjs";

async function assertBackgroundExcelAlert(
  web: (request: Request) => Promise<Response>,
  origin: string,
  route: string,
  store: ReturnType<typeof createBlobStore>,
) {
  // Use the request context consumed by the installed @vercel/functions helper.
  const contextKey = Symbol.for("@vercel/request-context");
  const previousContext = (globalThis as any)[contextKey];
  const tasks: Promise<unknown>[] = [];
  (globalThis as any)[contextKey] = { get: () => ({ waitUntil: (task: Promise<unknown>) => { tasks.push(task); } }) };
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const previousToken = process.env.TELEGRAM_BOT_TOKEN;
  const previousChat = process.env.TELEGRAM_CHAT_ID;
  process.env.TELEGRAM_BOT_TOKEN = "123456:fixture-only-token-abcdefghijklmnop";
  process.env.TELEGRAM_CHAT_ID = "12345678";
  Date.now = () => originalNow() + 60_000;
  let start!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => { start = resolve; });
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  let returned = false, delivered = false;
  const secret = "fixture-nested-lifecycle-secret";
  const bodies: string[] = [];
  globalThis.fetch = async (_input, init) => {
    bodies.push(String(init?.body || ""));
    start();
    await blocked;
    delivered = true;
    return Response.json({ ok: true, result: { message_id: 1 } });
  };
  const response = web(new Request(`${origin}${route}?ch=test&q=today&key=fixture-delayed-denial`, {
    headers: { "cf-connecting-ip": "192.0.2.243", "user-agent": "https://outer.invalid/?next=https://inner.invalid/?key=" + secret },
  })).then((result) => { returned = true; return result; });
  try {
    await started;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(returned, true);
    assert.equal(delivered, false);
    assert.equal(tasks.length, 1);
    const result = await response;
    assert.equal(result.status, 200);
    assert.ok((await result.text()).includes("권한"));
    const logs = await store.getJSON("security_audit_logs") as any[];
    assert.equal(logs.length, 2);
    assert.ok(!JSON.stringify(logs).includes(secret));
    assert.ok(!bodies.join("").includes(secret));
    assert.ok(!bodies.join("").includes("fixture-delayed-denial"));
    release();
    await Promise.all(tasks);
    assert.equal(delivered, true);
  } finally {
    release();
    await response;
    await Promise.all(tasks);
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    if (previousContext === undefined) delete (globalThis as any)[contextKey];
    else (globalThis as any)[contextKey] = previousContext;
    if (previousToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = previousToken;
    if (previousChat === undefined) delete process.env.TELEGRAM_CHAT_ID; else process.env.TELEGRAM_CHAT_ID = previousChat;
  }
}

test("actual application bundles preserve authentication, live commands, cross-links and SQLite schema", async (t) => {
  const db = createClient({ url: ":memory:" });
  (globalThis as any).__migrationTestDatabase = db;
  process.env.STACK_URL = "https://stack.example";
  process.env.EXCEL_URL = "https://excel.example";
  process.env.MASTER_LICENSE_OVERRIDE = "1";
  process.env.STACK_API_SECRET = "migration-test-secret";
  const salt = Buffer.from("migration-test-salt");
  const hash = pbkdf2Sync("test-password", salt, 10000, 32, "sha256");
  process.env.ADMIN_ACCOUNTS = `migration-admin:pbkdf2$10000$${salt.toString("base64")}$${hash.toString("base64")}`;
  process.env.CRON_SECRET = "migration-test-secret";
  process.env.CRON_RESET_ENABLED = "0";
  const auth = { authorization: `Basic ${Buffer.from("migration-admin:test-password").toString("base64")}` };
  await mkdir("build/test", { recursive: true });
  try {
    for (const app of ["main", "excel"]) {
      await db.execute("DELETE FROM app_json_store WHERE key LIKE 'lock_%'").catch(() => {});
      const options = vercelBuildOptions(app);
      const out = `build/test/${app}.mjs`;
      await build({ ...options as any, outfile: out, plugins: [
        { name: "local-test-database", setup(builder) {
          builder.onLoad({ filter: /vercel[/\\]database\.ts$/ }, () => ({ contents: "export const getDatabase = () => globalThis.__migrationTestDatabase", loader: "ts" }));
        } }, ...options.plugins,
      ] });
      const module = await import(pathToFileURL(resolve(out)).href);
      const web = module.handleWeb as (request: Request) => Promise<Response>;
      const origin = app === "main" ? "https://stack.example" : "https://excel.example";
      const store = createBlobStore(() => db);
      const channelKey = "fixture-channel-key-123";
      const otherKey = "fixture-other-key-456";
      await store.setJSON("channel_keys", { test: channelKey, other: otherKey });
      await store.setJSON("channel_access", { test: { user: "fixture", status: "active" } });
      await store.setJSON("security_audit_logs", []);
      const admin = await web(new Request(`${origin}/admin`, { headers: auth }));
      assert.equal(admin.status, 200);
      const page = await admin.text();
      assert.ok(
        page.includes(app === "main" ? "https://excel.example/admin" : "https://stack.example/admin") ||
        page.includes("https://agu.thenoir.dev/excel/admin") ||
        page.includes("https://agu.thenoir.dev/admin")
      );
      assert.ok(!page.includes("https://aguking-excel.val.run"));
      const anonymous = await web(new Request(`${origin}/admin?login=1`));
      assert.equal(anonymous.status, 401);
      const cron = await web(new Request(`${origin}/api/cron`));
      assert.equal(cron.status, app === "main" ? 401 : 404);
      // Exercise the real bundled HTTP paths, including Excel through main's router.
      const routes = app === "main" ? ["/", "/excel/"] : ["/"];
      for (const route of routes) {
        await store.setJSON("security_audit_logs", []);
        const wrong = await web(new Request(`${origin}${route}?ch=test&q=today&%6bey=fixture-wrong-key`, {
          headers: { "Nightbot-Channel": "name=test&provider=twitch", "Nightbot-User": "name=fixture&userLevel=owner" },
        }));
        assert.equal(wrong.status, 200);
        const denial = await wrong.text();
        assert.ok(denial.includes("권한"));
        assert.ok(denial.includes("Copyright (c) 2026 Stevenkyjin. All rights reserved."));
        // main records asynchronously; wait for its bounded local storage operation.
        let logs: any[] = [];
        for (let attempt = 0; attempt < 100; attempt++) {
          logs = (await store.getJSON("security_audit_logs") as any[]) || [];
          if (logs.length) break;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.equal(logs.length, 1);
        assert.ok(!JSON.stringify(logs).includes("fixture-wrong-key"));
        const allowed = await web(new Request(`${origin}${route}?ch=test&q=&key=${channelKey}`, {
          headers: { "Nightbot-Channel": "name=test&provider=twitch", "Nightbot-User": "name=fixture&userLevel=owner" },
        }));
        assert.equal(allowed.status, 200);
        assert.match(await allowed.text(), app === "main" && route === "/" ? /없음\./ : /아직 비어 있어요/);
        assert.equal((await store.getJSON("security_audit_logs") as any[]).length, 1);
        if (app === "excel" || route === "/excel/") {
          await assertBackgroundExcelAlert(web, origin, route, store);
        }
      }
      if (app === "main") {
        const beforeDonationKey = process.env.DONATION_API_SECRET;
        process.env.DONATION_API_SECRET = "fixture-receipt-only";
        try {
          const receipt = await web(new Request(origin + "/api/donation/receipts", {
            method: "POST", headers: { "x-donation-key": "fixture-receipt-only", "content-type": "application/json" },
            body: JSON.stringify({ channel: "test", ids: ["00000000000000000000000000000001"] })
          }));
          assert.equal(receipt.status, 200);
          assert.deepEqual(await receipt.json(), { ok: true, states: ["unseen"] });
        } finally {
          if (beforeDonationKey === undefined) delete process.env.DONATION_API_SECRET;
          else process.env.DONATION_API_SECRET = beforeDonationKey;
        }
        const oldSecret = "fixture-legacy-key-789";
        await store.setJSON("security_audit_logs", [{ id: "legacy", timestamp: "2026-11-22T00:00:00Z", kstTime: "fixture", ip: "192.0.2.10", method: "GET", host: "fixture", path: "/?%6bey=" + oldSecret, reason: "blocked" }]);
        for (const endpoint of ["/admin/security-logs", "/api/security-logs"]) {
          assert.equal((await web(new Request(origin + endpoint))).status, 401);
          const response = await web(new Request(origin + endpoint, { headers: auth }));
          assert.equal(response.status, 200);
          const body = await response.text();
          assert.ok(!body.includes(oldSecret));
          assert.equal(JSON.parse(body).count, 1);
        }
        // Reading is non-destructive; cleanup of historical production data is separate.
        assert.ok(JSON.stringify(await store.getJSON("security_audit_logs")).includes(oldSecret));
        const reset = await web(new Request(`${origin}/api/cron`, { headers: { authorization: "Bearer migration-test-secret" } }));
        assert.deepEqual(await reset.json(), { ok: true, skipped: true, reason: "disabled" });
        await t.test("06시 초기화는 정상 건너뜀, 설정 오류, 채널별 성공·실패를 구분한다", async () => {
          const originalFetch = globalThis.fetch;
          const originalNow = Date.now;
          const call = () => web(new Request(origin + "/api/cron", { headers: { authorization: "Bearer migration-test-secret" } }));
          try {
            process.env.CRON_RESET_ENABLED = "1";
            Date.now = () => Date.parse("2026-12-01T11:05:00Z");
            assert.equal((await (await call()).json()).reason, "outside_window");
            Date.now = () => Date.parse("2026-12-01T21:05:00Z");
            await store.setJSON("auto_reset_channels", []);
            assert.deepEqual(await (await call()).json(), { ok: true, skipped: true, reason: "no_channels" });
            await store.setJSON("auto_reset_channels", {});
            const invalid = await call();
            assert.equal(invalid.status, 503);
            assert.equal((await invalid.json()).reason, "channel_config");
            const channels: string[] = [];
            globalThis.fetch = async (url, init) => {
              assert.equal(String(url), origin + "/api/stack");
              const { channel } = JSON.parse(String(init?.body));
              channels.push(channel);
              return Response.json({ ok: channel !== "failure", skipped: channel === "already" },
                { status: channel === "failure" ? 400 : 200 });
            };
            await store.setJSON("auto_reset_channels", ["failure", "success", "already"]);
            const partial = await call();
            assert.equal(partial.status, 503);
            assert.deepEqual(await partial.json(), { ok: false, total: 3, completed: 1, skippedChannels: 1, failed: 1 });
            assert.deepEqual(channels, ["failure", "success", "already"]);
            await store.setJSON("auto_reset_channels", ["success", "already"]);
            const success = await call();
            assert.equal(success.status, 200);
            assert.deepEqual(await success.json(), { ok: true, total: 2, completed: 1, skippedChannels: 1, failed: 0 });
          } finally {
            globalThis.fetch = originalFetch;
            Date.now = originalNow;
            process.env.CRON_RESET_ENABLED = "0";
            await store.delete("auto_reset_channels");
          }
        });
        await t.test("미완료 예약을 보존하고 빈자리가 생겼을 때만 새 공지를 받는다", async () => {
          const scheduledAt = new Date(Date.now() + 60 * 60_000).toISOString();
          const key = "nightbot_announcement_schedules";
          const create = { action: "create", channel: "test", message: "예약 테스트", scheduledAt };
          const post = (body: object) => web(new Request(origin + "/admin/announcement-schedule", {
            method: "POST", headers: { ...auth, origin, "content-type": "application/json" }, body: JSON.stringify(body),
          }));
          const seed = Array.from({ length: 101 }, (_, i) => ({
            id: "fixture-" + i, channel: "test", message: "예약 " + i, scheduledAt,
            createdAt: new Date(Date.now() - 120_000 + i).toISOString(), status: i === 0 ? "sending" : "pending",
          }));
          await store.setJSON(key, [...seed, { ...seed[1], id: "finished", status: "sent" }]);
          assert.equal((await post(create)).status, 409);
          const original = await store.getJSON(key) as { id: string }[];
          assert.equal(original.length, 102);
          assert.equal((await post({ action: "cancel", id: "fixture-100" })).status, 200);
          assert.equal((await post(create)).status, 409);
          assert.equal((await post({ action: "cancel", id: "fixture-99" })).status, 200);
          assert.equal((await post(create)).status, 200);
          const saved = await store.getJSON(key) as { id: string; status: string }[];
          assert.equal(saved.length, 100);
          assert.equal(saved.filter(item => item.id === "fixture-0" && item.status === "sending").length, 1);
          assert.ok(seed.slice(0, 99).every(item => saved.some(savedItem => savedItem.id === item.id)));
        });
        const donation = await web(new Request(`${origin}/api/donation`, { method: "POST", body: "{}" }));
        assert.equal((await donation.json()).ok, false);
        const due = await web(new Request(`${origin}/admin/announcement-run-due`, { method: "POST" }));
        assert.equal((await due.json()).ok, false);
        const nightbot = await web(new Request(`${origin}/?ch=${encodeURIComponent("아구")}&q=test`));
        const nightbotText = await nightbot.text();
        assert.ok(nightbotText.includes("권한") || nightbotText === "");
      } else {
        // Exercise the real application's SQL schema and transaction code.
        // Admin renders before the first data request; use the authenticated data endpoint.
        const stats = await web(new Request(`${origin}/admin/api/stats?ch=${encodeURIComponent("아구")}`, { headers: auth }));
        assert.equal(stats.status, 200);
        const tables = await db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='excel_items'");
        assert.equal(tables.rows.length, 1);
        await t.test("기록 CSV는 5,001건과 기간·이름·채널 필터를 함께 보존한다", async () => {
          await db.execute(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 5004)
            INSERT INTO excel_logs(channel,name,kind,delta,day,at)
            SELECT CASE WHEN n=5004 THEN 'other' ELSE 'csvdemo' END,
              CASE WHEN n=5003 THEN 'other' ELSE 'fixture' END, '추가', 1,
              CASE WHEN n=5002 THEN '2026-12-01' ELSE '2026-12-02' END, '2026-12-02T01:00:00Z' FROM seq`);
          const params = new URLSearchParams({ ch: "csvdemo", type: "logs", from: "2026-12-02", to: "2026-12-02", name: "fixture" });
          const download = await web(new Request(origin + "/admin/api/csv?" + params, { headers: auth }));
          assert.equal(download.status, 200);
          assert.match(download.headers.get("content-type") ?? "", /text\/csv/);
          await db.execute("INSERT INTO excel_logs(channel,name,kind,delta,day,at) VALUES ('csvdemo','fixture','추가',1,'2026-12-02','2026-12-02T03:00:00Z')");
          const [heading, ...rows] = (await download.text()).split("\r\n");
          assert.ok(heading.startsWith("번호,방송일,시간(KST)"));
          const expected = await db.execute("SELECT id FROM excel_logs WHERE channel='csvdemo' AND name='fixture' AND day='2026-12-02' AND at='2026-12-02T01:00:00Z' ORDER BY id DESC");
          assert.equal(rows.length, 5001);
          assert.deepEqual(rows.map(row => Number(row.split(",", 1)[0])), expected.rows.map(row => Number(row.id)));
        });
        const query = new URLSearchParams({ ch: "아구", q: "추가 테스트게스트 12.5" });
        const denied = await web(new Request(`${origin}/admin?${query}`, { method: "POST", headers: { ...auth, origin: "https://untrusted.example" } }));
        assert.equal(denied.status, 403);
        const added = await web(new Request(`${origin}/admin?${query}`, { method: "POST", headers: { ...auth, origin } }));
        assert.equal(added.status, 200);
        const balance = await db.execute({ sql: "SELECT qty FROM excel_items WHERE name = ?", args: ["테스트게스트"] });
        assert.equal(balance.rows[0].qty, 12.5);
        const log = await db.execute({ sql: "SELECT id FROM excel_logs WHERE name = ? ORDER BY id DESC LIMIT 1", args: ["테스트게스트"] });
        const undoQuery = new URLSearchParams({ ch: "아구", id: String(log.rows[0].id) });
        const undone = await web(new Request(`${origin}/admin/api/undo?${undoQuery}`, { method: "POST", headers: { ...auth, origin } }));
        assert.equal(undone.status, 200);
        const afterUndo = await db.execute({ sql: "SELECT qty FROM excel_items WHERE name = ?", args: ["테스트게스트"] });
        assert.equal(afterUndo.rows[0].qty, 0);
        // Exercise the Node HTTP bridge too: the browser may use the unique
        // deployment URL while EXCEL_URL still points to the branch alias.
        const oldVercel = process.env.VERCEL;
        const oldUrl = process.env.VERCEL_URL;
        process.env.VERCEL = "1";
        process.env.VERCEL_URL = "excel-immutable.example";
        const server = createServer(module.default);
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        try {
          const { port } = server.address() as AddressInfo;
          const status = await new Promise<number | undefined>((resolve, reject) => {
            const req = httpRequest({ hostname: "127.0.0.1", port, method: "POST",
              path: `/admin?${query}`, headers: { ...auth, host: "excel-immutable.example", origin: "https://excel-immutable.example" },
            }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
            req.on("error", reject); req.end();
          });
          assert.equal(status, 200);
          const saved = await db.execute({ sql: "SELECT qty FROM excel_items WHERE name = ?", args: ["테스트게스트"] });
          assert.equal(saved.rows[0].qty, 12.5);
        } finally {
          await new Promise<void>((resolve) => server.close(() => resolve()));
          if (oldVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = oldVercel;
          if (oldUrl === undefined) delete process.env.VERCEL_URL; else process.env.VERCEL_URL = oldUrl;
        }
      }
      await store.setJSON("stack_test", { 타이머항목: 7 });
      await db.execute("INSERT INTO excel_items (channel, name, qty) VALUES ('test', '타이머게스트', 12)");
      const timerRoutes = app === "main" ? ["/", "/excel/", "/excel/api/excel"] : ["/", "/api/excel"];
      const timerHeaders = { "Nightbot-Channel": "name=test&provider=twitch" };
      for (const route of timerRoutes) {
        const stack = app === "main" && route === "/";
        for (const query of stack ? ["", "&q="] : ["", "&q=", "&q=오늘"]) {
          const url = new URL(`${origin}${route}?ch=test${query}`);
          for (const key of [null, "revoked-fixture-key", otherKey]) {
            if (key !== null) url.searchParams.set("key", key);
            const denied = await web(new Request(url, { headers: timerHeaders }));
            assert.equal(denied.status, 200);
            assert.match(denied.headers.get("content-type") ?? "", /^text\/plain/);
            const body = await denied.text();
            assert.ok(body.includes("Copyright (c) 2026 Stevenkyjin. All rights reserved."));
            assert.ok(body.includes("권한"));
            if (key !== null) assert.ok(!body.includes(key));
          }
          url.searchParams.set("key", channelKey);
          const allowed = await web(new Request(url, { headers: timerHeaders }));
          assert.equal(allowed.status, 200);
          assert.match(await allowed.text(), stack ? /타이머항목 7/ : /타이머게스트 12/);
        }
      }
      await store.delete("stack_test");
      await db.execute("DELETE FROM excel_items WHERE channel = 'test' AND name = '타이머게스트'");
      if (app === "main") {
        const moderation = `${origin}/api/retroactive-spam-timeout`;
        const getModeration = await web(new Request(moderation, { headers: auth }));
        assert.equal(getModeration.status, 405);
        assert.equal(getModeration.headers.get("allow"), "POST");
        assert.equal((await web(new Request(moderation, { method: "POST", headers: { origin } }))).status, 401);
        assert.equal((await web(new Request(moderation, { method: "POST", headers: auth }))).status, 403);
        const moderationResult = await web(new Request(moderation, { method: "POST", headers: { ...auth, origin } }));
        assert.equal(moderationResult.status, 200);
        assert.deepEqual((await moderationResult.json()).updated, []);
        // Verify /excel mount preserves /excel prefix in redirects, HTML UI and mutations.
        const redirectRes = await web(new Request(`${origin}/excel/?ch=test`, { headers: auth }));
        assert.equal(redirectRes.status, 302);
        assert.equal(redirectRes.headers.get("location"), "/excel/admin?ch=test");
        const excelPage = await (await web(new Request(`${origin}/excel/admin?ch=test`, { headers: auth }))).text();
        assert.ok(excelPage.includes('"basePath":"/excel"'));
        assert.ok(excelPage.includes('action="/excel/admin"'));
        const excelStats = await web(new Request(`${origin}/excel/admin/api/stats?ch=test`, { headers: auth }));
        assert.equal(excelStats.status, 200);
        const excelAdd = await web(new Request(`${origin}/excel/admin?ch=test&q=${encodeURIComponent("추가 백업게스트 5")}`, {
          method: "POST", headers: { ...auth, origin },
        }));
        assert.equal(excelAdd.status, 200);
        // Exercise backup and restore through the main bundle while libSQL Excel tables are non-empty.
        await store.setJSON("monitor_tokens", { test: "testScreen" });
        const shareRes = await web(new Request(`${origin}/admin/backup?safe=1`, { headers: auth }));
        assert.equal(shareRes.status, 200);
        const share = await shareRes.json();
        for (const field of ["monitor_tokens", "channel_keys", "telegram_settings"]) {
          assert.equal(Object.hasOwn(share.blob, field), false);
        }
        const backupRes = await web(new Request(`${origin}/admin/backup`, { headers: auth }));
        assert.equal(backupRes.status, 200);
        const backupJson = await backupRes.json() as any;
        assert.equal(backupJson.blob.monitor_tokens.test, "testScreen");
        assert.ok(Array.isArray(backupJson.excel?.excel_items?.rows));
        assert.ok(backupJson.excel.excel_items.rows.some((row: unknown[]) => row.includes("백업게스트")));
        await db.execute("DELETE FROM excel_items WHERE channel = 'test' AND name = '백업게스트'");
        const previewRequest = () => web(new Request(origin + "/admin/restore?preview=1", {
          method: "POST", headers: { ...auth, origin, "content-type": "application/json" }, body: JSON.stringify(backupJson)
        }));
        const preview = await (await previewRequest()).json();
        assert.equal(preview.ok, true);
        assert.ok(preview.details.some((d: any) => d.channel === "test" && d.label === "백업게스트" && d.kind === "added"));
        assert.ok(!JSON.stringify(preview).includes("testScreen"));
        await store.setJSON("stack_preview_fixture", { one: 1 });
        const conflict = await web(new Request(origin + "/admin/restore", {
          method: "POST", headers: { ...auth, origin, "content-type": "application/json", "x-restore-preview": preview.revision },
          body: JSON.stringify(backupJson)
        }));
        assert.equal(conflict.status, 409);
        assert.deepEqual(await store.getJSON("stack_preview_fixture"), { one: 1 });
        const fresh = await (await previewRequest()).json();
        const restoreRes = await web(new Request(`${origin}/admin/restore`, {
          method: "POST",
          headers: { ...auth, origin, "x-restore-preview": fresh.revision, "content-type": "application/json" },
          body: JSON.stringify(backupJson),
        }));
        assert.equal(restoreRes.status, 200);
        assert.equal((await restoreRes.json() as any).ok, true);
        const restoredRow = await db.execute({ sql: "SELECT qty FROM excel_items WHERE channel = ? AND name = ?", args: ["test", "백업게스트"] });
        assert.equal(restoredRow.rows[0].qty, 5);
        await db.execute("DELETE FROM excel_items WHERE channel = 'test'");
        await db.execute("DELETE FROM excel_logs WHERE channel = 'test'");
      }
    }
  } finally {
    // countRun is deliberately approximate and detached in the existing app.
    // Let its short lock operation finish before disposing the local database.
    await new Promise((resolve) => setTimeout(resolve, 500));
    db.close(); delete (globalThis as any).__migrationTestDatabase;
  }
});
