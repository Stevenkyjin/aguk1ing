// 2026.12.03 Ver. 2.4.34
import type { Client } from "@libsql/client";
import { getDatabase } from "./database.ts";
import type { StackHistoryPair } from "../storage_types.ts";

// One shared database for main, excel, timers and backups. Values remain private.
export function createBlobStore(getClient: () => Client) {
  let ready: Promise<unknown> | undefined;
  function ensureTable(): Promise<unknown> {
    return ready ??= getClient().execute(`CREATE TABLE IF NOT EXISTS app_json_store (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, last_modified TEXT NOT NULL
    )`).catch((error: unknown) => { ready = undefined; throw error; });
  }
  function upsert(key: string, value: unknown) {
    const json = JSON.stringify(value);
    if (json === undefined) throw new TypeError("Value must be JSON serializable");
    return {
      sql: `INSERT INTO app_json_store (key, value, last_modified) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, last_modified = excluded.last_modified`,
      args: [key, json, new Date().toISOString()],
    };
  }
  const remove = (key: string) => ({ sql: "DELETE FROM app_json_store WHERE key = ?", args: [key] });
  return {
    async getJSON(key: string): Promise<unknown> {
      await ensureTable();
      const result = await getClient().execute({ sql: "SELECT value FROM app_json_store WHERE key = ?", args: [key] });
      return result.rows.length ? JSON.parse(String(result.rows[0].value)) : null;
    },
    async setJSON(key: string, value: unknown): Promise<void> {
      const statement = upsert(key, value);
      await ensureTable();
      await getClient().execute(statement);
    },
    async delete(key: string): Promise<void> {
      await ensureTable();
      await getClient().execute(remove(key));
    },
    async writeStackHistory(channel: string, { stack, history }: StackHistoryPair): Promise<void> {
      const key = "stack_" + channel;
      const statements = [stack === null ? remove(key) : upsert(key, stack), upsert("history_" + channel, history)];
      await ensureTable();
      await getClient().batch(statements, "write");
    },
    async list(prefix = ""): Promise<{ key: string; lastModified: string }[]> {
      await ensureTable();
      // substr avoids treating %, _ and backslashes as LIKE wildcards.
      const result = await getClient().execute({
        sql: "SELECT key, last_modified FROM app_json_store WHERE substr(key, 1, length(?)) = ? ORDER BY key",
        args: [prefix, prefix],
      });
      return result.rows.map((row) => ({ key: String(row.key), lastModified: String(row.last_modified) }));
    },
  };
}

export const blob = createBlobStore(getDatabase);
