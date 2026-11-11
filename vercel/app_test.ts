// 2026.11.11 Ver. 2.4.23
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createClient } from "@libsql/client";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pbkdf2Sync } from "node:crypto";
// @ts-expect-error Build configuration is JavaScript.
import { vercelBuildOptions } from "../scripts/vercel-build-options.mjs";

test("actual application bundles preserve authentication, OFF flags, cross-links and SQLite schema", async () => {
  const db = createClient({ url: ":memory:" });
  (globalThis as any).__migrationTestDatabase = db;
  process.env.STACK_URL = "https://stack.example";
  process.env.EXCEL_URL = "https://excel.example";
  const salt = Buffer.from("migration-test-salt");
  const hash = pbkdf2Sync("test-password", salt, 10000, 32, "sha256");
  process.env.ADMIN_ACCOUNTS = `migration-admin:pbkdf2$10000$${salt.toString("base64")}$${hash.toString("base64")}`;
  process.env.CRON_SECRET = "migration-test-secret";
  process.env.CRON_RESET_ENABLED = "0";
  const auth = { authorization: `Basic ${Buffer.from("migration-admin:test-password").toString("base64")}` };
  await mkdir("build/test", { recursive: true });
  try {
    for (const app of ["main", "excel"]) {
      const options = vercelBuildOptions(app);
      const out = `build/test/${app}.mjs`;
      await build({ ...options, outfile: out, plugins: [
        { name: "local-test-database", setup(builder) {
          builder.onLoad({ filter: /vercel\/database\.ts$/ }, () => ({ contents: "export const getDatabase = () => globalThis.__migrationTestDatabase", loader: "ts" }));
        } }, ...options.plugins,
      ] });
      const module = await import(pathToFileURL(resolve(out)).href);
      const web = module.handleWeb as (request: Request) => Promise<Response>;
      const origin = app === "main" ? "https://stack.example" : "https://excel.example";
      const admin = await web(new Request(`${origin}/admin`, { headers: auth }));
      assert.equal(admin.status, 200);
      const page = await admin.text();
      assert.ok(page.includes(app === "main" ? "https://excel.example/admin" : "https://stack.example/admin"));
      assert.ok(!page.includes("https://aguking-excel.val.run"));
      const anonymous = await web(new Request(`${origin}/admin?login=1`));
      assert.equal(anonymous.status, 401);
      const cron = await web(new Request(`${origin}/api/cron`));
      assert.equal(cron.status, app === "main" ? 401 : 404);
      if (app === "main") {
        const reset = await web(new Request(`${origin}/api/cron`, { headers: { authorization: "Bearer migration-test-secret" } }));
        assert.deepEqual(await reset.json(), { ok: true, skipped: true, reason: "disabled" });
        const donation = await web(new Request(`${origin}/api/donation`, { method: "POST", body: "{}" }));
        assert.equal((await donation.json()).ok, false);
        const due = await web(new Request(`${origin}/admin/announcement-run-due`, { method: "POST" }));
        assert.equal((await due.json()).ok, false);
        const nightbot = await web(new Request(`${origin}/?ch=${encodeURIComponent("아구")}&q=test`));
        assert.equal(await nightbot.text(), "");
      } else {
        // Exercise the real application's SQL schema and transaction code.
        // Admin renders before the first data request; use the authenticated data endpoint.
        const stats = await web(new Request(`${origin}/admin/api/stats?ch=${encodeURIComponent("아구")}`, { headers: auth }));
        assert.equal(stats.status, 200);
        const tables = await db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='excel_items'");
        assert.equal(tables.rows.length, 1);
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
      }
    }
  } finally {
    // countRun is deliberately approximate and detached in the existing app.
    // Let its short lock operation finish before disposing the local database.
    await new Promise((resolve) => setTimeout(resolve, 500));
    db.close(); delete (globalThis as any).__migrationTestDatabase;
  }
});
