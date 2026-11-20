// 2026.11.20 Ver. 2.4.28
import { createClient, type Client } from "@libsql/client/web";

let client: Client | undefined;

// Lazy initialization allows builds without production credentials.
export function getDatabase(): Client {
  if (client) return client;
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!url || !authToken) throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required");
  if (!/^(libsql|https):\/\//.test(url)) throw new Error("A remote Turso database is required");
  client = createClient({ url, authToken, intMode: "number" });
  return client;
}
