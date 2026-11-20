// 2026.11.20 Ver. 2.4.29
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { createBlobStore } from "./storage.ts";
import { createSqlite } from "./sqlite.ts";

test("JSON store preserves data, literal prefixes and deletion across adapters", async () => {
  const db = createClient({ url: ":memory:" });
  try {
    const first = createBlobStore(() => db);
    const second = createBlobStore(() => db);
    assert.equal(await first.getJSON("missing"), null);
    await first.setJSON("키_%_가", { total: 1.5, names: ["홍길동"], enabled: false });
    await first.setJSON("키_다른", { total: 2 });
    await first.setJSON("키_%_가", { total: 3 });
    assert.deepEqual(await second.getJSON("키_%_가"), { total: 3 });
    const listed = await second.list("키_%_");
    assert.deepEqual(listed.map((entry) => entry.key), ["키_%_가"]);
    assert.ok(Number.isFinite(Date.parse(listed[0].lastModified)));
    await second.delete("키_%_가");
    assert.equal(await first.getJSON("키_%_가"), null);
    await assert.rejects(first.setJSON("undefined", undefined), TypeError);
  } finally { db.close(); }
});

test("SQLite batch rolls back the ledger when a later statement fails", async () => {
  const db = createClient({ url: ":memory:" });
  try {
    const sql = createSqlite(() => db);
    await sql.execute("CREATE TABLE ledger (id INTEGER PRIMARY KEY, amount REAL NOT NULL)");
    await assert.rejects(sql.batch([
      { sql: "INSERT INTO ledger VALUES (?, ?)", args: [1, 10] },
      { sql: "INSERT INTO ledger VALUES (?, ?)", args: [1, 20] },
    ], "write"));
    assert.equal((await sql.execute("SELECT COUNT(*) AS count FROM ledger")).rows[0].count, 0);
    await sql.execute("INSERT INTO ledger VALUES (?, ?)", [1, 1.25]);
    const result = await sql.execute("SELECT amount FROM ledger");
    assert.equal(result.rows[0][0], 1.25);
    assert.equal(result.rows[0].amount, 1.25);
  } finally { db.close(); }
});

test("JSON storage retries schema creation after a transient failure", async () => {
  const db = createClient({ url: ":memory:" });
  let failed = false;
  const client = new Proxy(db, {
    get(target, property) {
      if (property === "execute") return async (...args: Parameters<typeof db.execute>) => {
        if (!failed) { failed = true; throw new Error("temporary failure"); }
        return target.execute(...args);
      };
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  try {
    const store = createBlobStore(() => client);
    await assert.rejects(store.getJSON("key"), /temporary failure/);
    await store.setJSON("key", 42);
    assert.equal(await store.getJSON("key"), 42);
  } finally { db.close(); }
});
