// 2026.11.21 Ver. 2.4.30
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
// @ts-ignore Build configuration is JavaScript.
import { vercelBuildOptions } from "../scripts/vercel-build-options.mjs";

test("bundled real libSQL driver cold-starts and performs HTTP queries", async () => {
  await mkdir("build/test", { recursive: true });
  const out = "build/test/real-driver.mjs";
  await build({ ...vercelBuildOptions("main") as any, entryPoints: ["vercel/database.ts"], outfile: out });
  process.env.TURSO_DATABASE_URL = "https://database.example";
  process.env.TURSO_AUTH_TOKEN = "test-only-placeholder";
  const previousFetch = globalThis.fetch;
  let queries = 0;
  globalThis.fetch = async (input) => {
    const request = input as Request;
    assert.equal(new URL(request.url).hostname, "database.example");
    const body = await request.json();
    assert.equal(body.requests[0].stmt.sql, "SELECT 42 AS answer");
    queries++;
    return Response.json({ baton: null, base_url: null, results: [
      { type: "ok", response: { type: "execute", result: {
        cols: [{ name: "answer", decltype: null }], rows: [[{ type: "integer", value: "42" }]],
        affected_row_count: 0, last_insert_rowid: null, replication_index: null,
      } } },
      { type: "ok", response: { type: "close" } },
    ] });
  };
  try {
    const module = await import(pathToFileURL(resolve(out)).href);
    const database = module.getDatabase();
    const result = await database.execute("SELECT 42 AS answer");
    assert.equal(result.rows[0].answer, 42);
    assert.equal(queries, 1);
    database.close();
  } finally {
    globalThis.fetch = previousFetch;
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;
  }
});
