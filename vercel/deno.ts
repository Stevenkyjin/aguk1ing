// 2026.12.03 Ver. 2.4.34
import { readFile } from "node:fs/promises";

export const Deno = {
  env: { get: (name: string): string | undefined => process.env[name] },
  readTextFile: (path: string | URL): Promise<string> => readFile(path, "utf8"),
};
