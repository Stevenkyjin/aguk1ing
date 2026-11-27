// 2026.11.21 Ver. 2.4.31
import type { Client, InStatement, TransactionMode } from "@libsql/client";
import { getDatabase } from "./database.ts";

type SqlQuery = InStatement | { sql: string; args?: unknown[] };

export function createSqlite(getClient: () => Client) {
  return {
    execute(query: SqlQuery, args?: unknown[]) {
      const stmt = typeof query === "string" && args
        ? { sql: query, args: args as never[] }
        : (query as InStatement);
      return getClient().execute(stmt);
    },
    batch(queries: SqlQuery[], mode: TransactionMode = "write") {
      return getClient().batch(queries as InStatement[], mode);
    },
  };
}

export const sqlite = createSqlite(getDatabase);
