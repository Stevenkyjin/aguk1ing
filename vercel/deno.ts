// 2026.11.21 Ver. 2.4.31
import { readFile } from "node:fs/promises";

export const Deno = {
  env: { get: (name: string): string | undefined => process.env[name] },
  readTextFile: (path: string | URL): Promise<string> => readFile(path, "utf8"),
};
