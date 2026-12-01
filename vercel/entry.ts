// 2026.12.01 Ver. 2.4.32
import handler from "aguking-entry";
import excel from "../excel.ts";
import cron, { cronResetEnabled } from "../cron.ts";
import { createNodeHandler } from "./bridge.ts";
import { waitUntil } from "@vercel/functions";

declare const APP_ENTRY: "main" | "excel";

export async function handleWeb(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/cron") {
    if (APP_ENTRY !== "main") return new Response("Not found", { status: 404 });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { allow: "GET" } });
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
    if (!cronResetEnabled()) return Response.json({ ok: true, skipped: true, reason: "disabled" });
    await cron();
    return Response.json({ ok: true });
  }
  if (APP_ENTRY === "main" && (url.pathname === "/excel" || url.pathname.startsWith("/excel/"))) {
    const stripped = new URL(request.url);
    const sub = url.pathname.slice("/excel".length);
    stripped.pathname = sub || "/";
    return excel(new Request(stripped.toString(), request), { waitUntil, basePath: "/excel" });
  }
  if (APP_ENTRY === "excel") return excel(request, { waitUntil });
  return handler(request);
}

export default createNodeHandler(handleWeb, () => {
  const origin = (process.env[APP_ENTRY === "main" ? "STACK_URL" : "EXCEL_URL"] || process.env.STACK_URL || "https://agu.thenoir.dev").trim();
  return origin;
});
