// 2026.11.20 Ver. 2.4.29
import type { Client } from "@libsql/client";
import { getDatabase } from "./database.ts";

// One shared database for main, excel, timers and backups. Values remain private.
export function createBlobStore(getClient: () => Client) {
  let ready: Promise<unknown> | undefined;
  function ensureTable(): Promise<unknown> {
    return ready ??= getClient().execute(`CREATE TABLE IF NOT EXISTS app_json_store (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, last_modified TEXT NOT NULL
    )`).catch((error: unknown) => { ready = undefined; throw error; });
  }
  return {
    async getJSON(key: string): Promise<unknown> {
      await ensureTable();
      const result = await getClient().execute({ sql: "SELECT value FROM app_json_store WHERE key = ?", args: [key] });
      return result.rows.length ? JSON.parse(String(result.rows[0].value)) : null;
    },
    async setJSON(key: string, value: unknown): Promise<void> {
      const json = JSON.stringify(value);
      if (json === undefined) throw new TypeError("Value must be JSON serializable");
      await ensureTable();
      await getClient().execute({
        sql: `INSERT INTO app_json_store (key, value, last_modified) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, last_modified = excluded.last_modified`,
        args: [key, json, new Date().toISOString()],
      });
    },
    async delete(key: string): Promise<void> {
      await ensureTable();
      await getClient().execute({ sql: "DELETE FROM app_json_store WHERE key = ?", args: [key] });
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
