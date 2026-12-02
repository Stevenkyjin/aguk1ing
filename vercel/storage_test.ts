// 2026.12.03 Ver. 2.4.34
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { createBlobStore } from "./storage.ts";
import { createSqlite } from "./sqlite.ts";
import { assertExcelTablesExist, readExcelTablesSnapshot, replaceExcelTable } from "../restore_sqlite.ts";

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

test("stack changes and resets commit together with history or leave the old pair intact", async () => {
  const db = createClient({ url: ":memory:" });
  const store = createBlobStore(() => db);
  try {
    await store.writeStackHistory("demo", { stack: { A: 1 }, history: ["first"] });
    await db.execute(`CREATE TRIGGER reject_history BEFORE INSERT ON app_json_store
      WHEN NEW.key = 'history_demo' BEGIN SELECT RAISE(ABORT, 'history unavailable'); END`);
    for (const stack of [{ A: 2 }, null]) {
      await assert.rejects(store.writeStackHistory("demo", { stack, history: ["second"] }), /history unavailable/);
      assert.deepEqual(await store.getJSON("stack_demo"), { A: 1 });
      assert.deepEqual(await store.getJSON("history_demo"), ["first"]);
    }
    await db.execute("DROP TRIGGER reject_history");
    await store.writeStackHistory("demo", { stack: null, history: ["first", "reset"] });
    assert.equal(await store.getJSON("stack_demo"), null);
    assert.deepEqual(await store.getJSON("history_demo"), ["first", "reset"]);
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

test("libSQL ResultSet Row objects round-trip through Excel snapshot backup and restore", async () => {
  const db = createClient({ url: ":memory:" });
  try {
    const sql = createSqlite(() => db);
    await sql.execute("CREATE TABLE excel_items (channel TEXT NOT NULL, name TEXT NOT NULL, qty REAL NOT NULL, note TEXT)");
    await sql.execute("INSERT INTO excel_items VALUES (?, ?, ?, ?)", ["test", "alice", 12.5, null]);
    await assertExcelTablesExist(sql, ["excel_items"]);
    const snapshot = await readExcelTablesSnapshot(sql, ["excel_items"], (t) => `${t} failed`);
    assert.deepEqual(snapshot.excel_items.columns, ["channel", "name", "qty", "note"]);
    assert.deepEqual(snapshot.excel_items.rows, [["test", "alice", 12.5, null]]);
    const serialized = JSON.parse(JSON.stringify(snapshot));
    await sql.execute("DELETE FROM excel_items");
    await replaceExcelTable(sql, "excel_items", serialized.excel_items.columns, serialized.excel_items.rows);
    const restored = await sql.execute("SELECT channel, name, qty, note FROM excel_items");
    assert.equal(restored.rows.length, 1);
    assert.equal(restored.rows[0].name, "alice");
    assert.equal(restored.rows[0].qty, 12.5);
    assert.equal(restored.rows[0].note, null);
  } finally { db.close(); }
});
