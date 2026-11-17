// 2026.10.31 Ver. 2.4.13
// loader_test.ts — Val Town 로더(valtown/loader.ts) 회귀 테스트 (1.9.0)
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  type BundleManifest,
  type CacheStore,
  cacheKey,
  createLoader,
  importFromText,
  sha256Hex,
} from "./valtown/loader.ts";

const CODE = `export default (x) => "안녕 " + x;`;

function memCache(): CacheStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    getJSON: async (k) => map.get(k),
    setJSON: async (k, v) => void map.set(k, v),
    list: async (p = "") => [...map.keys()].filter((k) => k.startsWith(p)).map((key) => ({ key })),
    delete: async (k) => void map.delete(k),
  };
}

async function setup(opts: { code?: string; token?: string; status?: number } = {}) {
  const manifest: BundleManifest = {
    repo: "o/r",
    ref: "abc123",
    source: "src",
    files: { "main.js": await sha256Hex(CODE) },
  };
  const calls: { url: string; auth: string | null }[] = [];
  const cache = memCache();
  const fetchStub = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), auth: new Headers(init?.headers).get("Authorization") });
    return new Response(opts.code ?? CODE, { status: opts.status ?? 200 });
  }) as typeof fetch;
  const load = createLoader(manifest, {
    fetch: fetchStub,
    getEnv: (n) => (n === "GITHUB_TOKEN" ? ("token" in opts ? opts.token : "tok") : undefined),
    getCache: async () => cache,
    importCode: importFromText,
  });
  return { manifest, calls, cache, load };
}

const flush = () => new Promise((r) => setTimeout(r, 10));

Deno.test("loader: GitHub 에서 받은 번들을 실행하고 캐시에 넣는다", async () => {
  const { load, calls, cache, manifest } = await setup();
  const mod = await load("main.js");
  assertEquals((mod.default as (x: string) => string)("세계"), "안녕 세계");
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, "https://api.github.com/repos/o/r/contents/main.js?ref=abc123");
  assertEquals(calls[0].auth, "Bearer tok");
  await flush();
  assertEquals(cache.map.has(cacheKey(manifest, "main.js")), true);
  // 같은 인스턴스에서는 다시 받지 않는다
  await load("main.js");
  assertEquals(calls.length, 1);
});

Deno.test("loader: 해시가 다르면 실행하지 않는다", async () => {
  const { load } = await setup({ code: `export default () => "변조"` });
  await assertRejects(() => load("main.js"), Error, "해시가 bundle.ts 와 다릅니다");
});

Deno.test("loader: 토큰이 없고 캐시도 없으면 실행하지 않는다", async () => {
  const { load, calls } = await setup({ token: undefined });
  await assertRejects(() => load("main.js"), Error, "GITHUB_TOKEN");
  assertEquals(calls.length, 0);
});

Deno.test("loader: GitHub 오류는 실패로 알리고 다음 요청에서 다시 시도한다", async () => {
  const { load, calls } = await setup({ status: 404 });
  await assertRejects(() => load("main.js"), Error, "HTTP 404");
  await assertRejects(() => load("main.js"), Error, "HTTP 404");
  assertEquals(calls.length, 2);
});

Deno.test("loader: bundle.ts 에 없는 파일은 거부한다", async () => {
  const { load } = await setup();
  await assertRejects(() => load("other.js"), Error, "bundle.ts 에");
});

Deno.test("loader: 캐시가 맞으면 GitHub 없이 실행, 변조된 캐시는 무시, 지난 배포 캐시는 지운다", async () => {
  const { load, calls, cache, manifest } = await setup();
  cache.map.set(cacheKey(manifest, "main.js"), { code: CODE });
  cache.map.set("loader_bundle_oldref_main.js", { code: "old" });
  await load("main.js");
  assertEquals(calls.length, 0);

  const second = await setup();
  second.cache.map.set(cacheKey(second.manifest, "main.js"), { code: `export default () => "변조"` });
  second.cache.map.set("loader_bundle_oldref_main.js", { code: "old" });
  await second.load("main.js");
  assertEquals(second.calls.length, 1); // 변조된 캐시는 버리고 GitHub 에서 받음
  await flush();
  assertEquals(second.cache.map.has("loader_bundle_oldref_main.js"), false);
  assertEquals(
    (second.cache.map.get(cacheKey(second.manifest, "main.js")) as { code: string }).code,
    CODE,
  );
});

Deno.test("integrity: 로더 번들로 실행 중이면 번들 해시로 정상 판정", async () => {
  const g = globalThis as Record<string, unknown>;
  const prev = g.__AGUKING_BUNDLE__;
  g.__AGUKING_BUNDLE__ = { file: "main.js", sha256: "f".repeat(64) };
  try {
    const { runIntegrityCheck } = await import("../../integrity.ts");
    const report = await runIntegrityCheck();
    assertEquals(report.ok, true);
    assertEquals(report.results[0].file, "main.js");
  } finally {
    g.__AGUKING_BUNDLE__ = prev;
  }
});
