// 2026.12.01 Ver. 2.4.33
import { build } from "esbuild";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { vercelBuildOptions } from "./vercel-build-options.mjs";

const app = process.env.APP_ENTRY || "main";
if (!["main", "excel"].includes(app)) throw new Error("APP_ENTRY must be main or excel");
const directory = ".vercel/output/functions/app.func";
await rm(".vercel/output", { recursive: true, force: true });
await mkdir(directory, { recursive: true });

const result = await build({
  ...vercelBuildOptions(app), outfile: `${directory}/index.mjs`,
  metafile: true,
});
await writeFile(`${directory}/.vc-config.json`, JSON.stringify({
  runtime: "nodejs24.x", handler: "index.mjs", launcherType: "Nodejs", maxDuration: 300, supportsResponseStreaming: true,
}, null, 2));
await writeFile(".vercel/output/config.json", JSON.stringify({
  version: 3, routes: [{ src: "/(.*)", dest: "/app" }],
}, null, 2));
await mkdir("build", { recursive: true });
await writeFile(`build/vercel-${app}-meta.json`, JSON.stringify(result.metafile));
console.log(`Built ${app}: ${directory}/index.mjs`);
