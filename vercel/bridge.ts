// 2026.11.11 Ver. 2.4.23
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isIP } from "node:net";

type WebHandler = (request: Request) => Promise<Response>;

export function createNodeHandler(webHandler: WebHandler, origin: () => string) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const base = new URL(origin());
      if (base.protocol !== "https:" && base.protocol !== "http:") throw new Error("Invalid application origin");
      const target = new URL(req.url || "/", base);
      // Ignore proxy Host headers and reject absolute-form URLs to another origin.
      if (target.origin !== base.origin) {
        res.writeHead(400); res.end("Invalid request URL"); return;
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      // The legacy security code trusts Cloudflare's header. Never trust a
      // caller-supplied copy on Vercel; translate Vercel's own IP instead.
      headers.delete("cf-connecting-ip");
      const ip = process.env.VERCEL === "1"
        ? headers.get("x-vercel-forwarded-for") || headers.get("x-forwarded-for")
        : req.socket.remoteAddress;
      if (ip && isIP(ip)) headers.set("cf-connecting-ip", ip);
      const method = req.method || "GET";
      const controller = new AbortController();
      const abort = () => controller.abort();
      req.once("aborted", abort);
      res.once("close", () => { if (!res.writableEnded) abort(); });
      const init: RequestInit & { duplex?: "half" } = { method, headers, signal: controller.signal };
      if (method !== "GET" && method !== "HEAD") {
        init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
        init.duplex = "half";
      }
      const response = await webHandler(new Request(target, init));
      res.statusCode = response.status;
      response.headers.forEach((value, key) => { if (key !== "set-cookie") res.setHeader(key, value); });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader("set-cookie", cookies);
      if (!res.hasHeader("cache-control")) res.setHeader("cache-control", "no-store");
      if (method === "HEAD" || !response.body) {
        await response.body?.cancel(); res.end();
      } else {
        await pipeline(Readable.fromWeb(response.body as never), res);
      }
      req.off("aborted", abort);
    } catch (error) {
      // Configuration failures must not leak secrets or SDK response bodies.
      console.error("[vercel] Request failed", error instanceof Error ? error.name : "Error");
      if (!res.headersSent) {
        res.writeHead(503, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "30" });
        res.end("서버 준비 중입니다. 잠시 뒤 다시 시도해 주세요.");
      } else res.destroy();
    }
  };
}
