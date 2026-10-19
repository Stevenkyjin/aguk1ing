/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.19 Ver. 1.9.0
// loader.ts — Val Town 에 올라가는 로더. 실제 코드는 비공개 GitHub 저장소의 dist 브랜치에 있다.
//
// 1. bundle.ts(배포할 때 GitHub Actions 가 만든다)에 적힌 커밋·SHA-256 해시의 번들만 실행한다.
// 2. 먼저 Val Town blob 캐시를 보고, 없으면 GitHub API 로 받아 캐시에 넣는다. (GitHub 장애 대비)
// 3. 받은 코드의 해시가 bundle.ts 와 다르면 실행하지 않는다. (변조·잘못된 버전 차단)
// 4. GITHUB_TOKEN(비공개 저장소 Contents 읽기 전용) 은 Val Town 환경 변수에만 둔다.

export type BundleManifest = {
  repo: string; // "owner/name"
  ref: string; // dist 브랜치 커밋 SHA
  source: string; // 번들을 만든 main 커밋 SHA (기록용)
  files: Record<string, string>; // 파일 이름 → SHA-256 (hex)
};

export type CacheStore = {
  getJSON: (key: string) => Promise<unknown>;
  setJSON: (key: string, value: unknown) => Promise<void>;
  list?: (prefix?: string) => Promise<{ key: string }[]>;
  delete?: (key: string) => Promise<void>;
};

export type LoaderDeps = {
  fetch: typeof fetch;
  getEnv: (name: string) => string | undefined;
  getCache: () => Promise<CacheStore | null>;
  importCode: (code: string) => Promise<Record<string, unknown>>;
};

export const CACHE_PREFIX = "loader_bundle_";

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function importFromText(code: string): Promise<Record<string, unknown>> {
  return import(`data:application/javascript;base64,${toBase64(code)}`);
}

export function cacheKey(manifest: BundleManifest, file: string): string {
  return `${CACHE_PREFIX}${manifest.ref}_${file}`;
}

export function createLoader(manifest: BundleManifest, deps: LoaderDeps) {
  const loaded = new Map<string, Promise<Record<string, unknown>>>();

  async function readCache(cache: CacheStore | null, key: string, expected: string): Promise<string | null> {
    if (!cache) return null;
    try {
      const value = await cache.getJSON(key) as { code?: unknown } | null;
      if (value && typeof value.code === "string" && await sha256Hex(value.code) === expected) {
        return value.code;
      }
    } catch (err) {
      console.warn(`[loader] 캐시 읽기 실패 (${key}):`, String(err));
    }
    return null;
  }

  // 지난 배포의 캐시는 지운다. (기다리지 않음)
  async function pruneCache(cache: CacheStore) {
    if (!cache.list || !cache.delete) return;
    const keep = `${CACHE_PREFIX}${manifest.ref}_`;
    for (const { key } of await cache.list(CACHE_PREFIX)) {
      if (!key.startsWith(keep)) await cache.delete(key);
    }
  }

  async function fetchFromGitHub(file: string): Promise<string> {
    const token = deps.getEnv("GITHUB_TOKEN")?.trim();
    if (!token) throw new Error("Val Town 환경 변수 GITHUB_TOKEN 이 없습니다.");
    const url = `https://api.github.com/repos/${manifest.repo}/contents/${encodeURIComponent(file)}` +
      `?ref=${encodeURIComponent(manifest.ref)}`;
    const res = await deps.fetch(url, {
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github.raw+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "aguking-stack-loader",
      },
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`GitHub 에서 ${file} 를 받지 못했습니다 (HTTP ${res.status}).`);
    }
    return await res.text();
  }

  async function loadOnce(file: string): Promise<Record<string, unknown>> {
    const expected = manifest.files[file];
    if (!expected) throw new Error(`bundle.ts 에 ${file} 이 없습니다. 배포가 끝까지 되지 않았습니다.`);

    const cache = await deps.getCache().catch(() => null);
    const key = cacheKey(manifest, file);
    let code = await readCache(cache, key, expected);

    if (code === null) {
      code = await fetchFromGitHub(file);
      const actual = await sha256Hex(code);
      if (actual !== expected) {
        throw new Error(`${file} 해시가 bundle.ts 와 다릅니다 (기대 ${expected.slice(0, 12)}…, 실제 ${actual.slice(0, 12)}…).`);
      }
      if (cache) {
        cache.setJSON(key, { code, savedAt: new Date().toISOString() })
          .then(() => pruneCache(cache))
          .catch((err) => console.warn("[loader] 캐시 저장 실패:", String(err)));
      }
    }

    // integrity.ts 가 번들 실행 중인지·어떤 번들인지 알 수 있게 남긴다.
    (globalThis as Record<string, unknown>).__AGUKING_BUNDLE__ = {
      file,
      sha256: expected,
      ref: manifest.ref,
      source: manifest.source,
    };
    return await deps.importCode(code);
  }

  return function load(file: string): Promise<Record<string, unknown>> {
    let p = loaded.get(file);
    if (!p) {
      // 실패하면 다음 요청에서 다시 시도한다.
      p = loadOnce(file).catch((err) => {
        loaded.delete(file);
        throw err;
      });
      loaded.set(file, p);
    }
    return p;
  };
}
