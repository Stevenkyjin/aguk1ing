// 2026.11.21 Ver. 2.4.30
import { resolve } from "node:path";

export function vercelBuildOptions(app) {
  if (!["main", "excel"].includes(app)) throw new Error("APP_ENTRY must be main or excel");
  return {
    entryPoints: ["vercel/entry.ts"], bundle: true,
    platform: "node", target: "node24", format: "esm", minify: false,
    // libSQL's WebSocket dependency includes CommonJS modules. Node's ESM
    // bundles need a real require for their built-in imports (events, stream).
    banner: { js: 'import { createRequire as __nodeCreateRequire } from "node:module"; const require = __nodeCreateRequire(import.meta.url);' },
    inject: [resolve("vercel/deno.ts")], define: { APP_ENTRY: JSON.stringify(app) },
    plugins: [{
      name: "valtown-runtime-adapters",
      setup(builder) {
        builder.onResolve({ filter: /^aguking-entry$/ }, () => ({ path: resolve(`${app}.ts`) }));
        builder.onResolve({ filter: /^https:\/\/esm\.town\/v\/std\/blob(?:\/main\.ts)?$/ }, () => ({ path: resolve("vercel/storage.ts") }));
        builder.onResolve({ filter: /^https:\/\/esm\.town\/v\/std\/sqlite(?:\/main\.ts)?$/ }, () => ({ path: resolve("vercel/sqlite.ts") }));
      },
    }],
  };
}
