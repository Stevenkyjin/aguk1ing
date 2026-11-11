// 2026.11.11 Ver. 2.4.23
// Only injected by the Vercel build; Val Town keeps its native Deno runtime.
import { readFile } from "node:fs/promises";

export const Deno = {
  env: { get: (name: string): string | undefined => process.env[name] },
  readTextFile: (path: string | URL): Promise<string> => readFile(path, "utf8"),
};
