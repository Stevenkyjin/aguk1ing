// 2026.11.11 Ver. 2.4.23
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createNodeHandler } from "./bridge.ts";

test("Node bridge preserves body, query, status, cookies and trusted client identity", async () => {
  const server = createServer(createNodeHandler(async (request) => {
    const headers = new Headers({ "content-type": "application/json" });
    headers.append("set-cookie", "a=1; HttpOnly");
    headers.append("set-cookie", "b=2; HttpOnly");
    return new Response(JSON.stringify({
      url: request.url, body: await request.json(), ip: request.headers.get("cf-connecting-ip"),
    }), { status: 201, headers });
  }, () => "https://main.example"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/stack?ch=test`, {
      method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.99" },
      body: JSON.stringify({ amount: 1.25 }),
    });
    assert.equal(response.status, 201);
    const data = await response.json();
    assert.equal(data.url, "https://main.example/api/stack?ch=test");
    assert.deepEqual(data.body, { amount: 1.25 });
    assert.equal(data.ip, "127.0.0.1");
    assert.equal(response.headers.getSetCookie().length, 2);
    assert.equal(response.headers.get("cache-control"), "no-store");
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test("Node bridge turns failures into a retriable response without leaking secrets", async () => {
  const server = createServer(createNodeHandler(async () => { throw new Error("secret-token"); }, () => "https://main.example"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "30");
    assert.ok(!(await response.text()).includes("secret-token"));
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});
