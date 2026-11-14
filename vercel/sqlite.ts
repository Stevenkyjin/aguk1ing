// 2026.11.11 Ver. 2.4.23
import type { Client, InStatement, TransactionMode } from "@libsql/client";
import { getDatabase } from "./database.ts";

export function createSqlite(getClient: () => Client) {
  return {
    execute(query: InStatement, args?: unknown[]) {
      return getClient().execute(typeof query === "string" && args ? { sql: query, args: args as never[] } : query);
    },
    batch(queries: InStatement[], mode: TransactionMode = "write") {
      return getClient().batch(queries, mode);
    },
  };
}

export const sqlite = createSqlite(getDatabase);
