// 2026.11.11 Ver. 2.4.23
import handler from "aguking-entry";
import cron from "../cron.ts";
import { createNodeHandler } from "./bridge.ts";

declare const APP_ENTRY: "main" | "excel";

export async function handleWeb(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/cron") {
    if (APP_ENTRY !== "main") return new Response("Not found", { status: 404 });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { allow: "GET" } });
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
    if (process.env.CRON_RESET_ENABLED?.trim() !== "1") return Response.json({ ok: true, skipped: true, reason: "disabled" });
    await cron(undefined as never); // The legacy handler does not use Interval.
    return Response.json({ ok: true });
  }
  return handler(request);
}

export default createNodeHandler(handleWeb, () => {
  const origin = process.env[APP_ENTRY === "main" ? "STACK_URL" : "EXCEL_URL"]?.trim();
  if (!origin) throw new Error("Application origin is required");
  return origin;
});
