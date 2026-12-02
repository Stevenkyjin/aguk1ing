// 2026.12.03 Ver. 2.4.34
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// storage.ts — 플랫폼 독립형 영구 저장소 어댑터 (Val Town / Vercel KV / Upstash / Memory).
// Vercel 이전 시 특정 플랫폼 종속성 없이 환경 변수(KV_REST_API_*, UPSTASH_*)로 스토리지를 자동 전환합니다.

import type { BlobListEntry, BlobStore, StackHistoryPair } from "./shared.ts";

export type SqliteExecuteResult = {
  columns: string[];
  rows: (unknown[] | ArrayLike<unknown>)[];
  rowsAffected: number;
};

export type SqliteClient = {
  execute: (query: { sql: string; args?: unknown[] } | string) => Promise<SqliteExecuteResult>;
  batch?: (statements: ({ sql: string; args?: unknown[] } | string)[]) => Promise<SqliteExecuteResult[]>;
};

// Older Blob providers can replace one JSON document atomically. A pending pair
// is authoritative until both original keys contain it, including after restart.
const PAIR_PREFIX = "ledger_pending_stack_v1_";
function stackField(key: string) {
  if (key.startsWith("stack_")) return "stack";
  if (key.startsWith("history_")) return "history";
}

export async function readStackField(blob: Pick<BlobStore, "getJSON" | "writeStackHistory">,
  channel: string, field: "stack" | "history"): Promise<unknown> {
  if (!blob.writeStackHistory) {
    const pair = await blob.getJSON(PAIR_PREFIX + channel) as StackHistoryPair | null;
    if (pair) return pair[field];
  }
  return blob.getJSON(field + "_" + channel);
}

type StackStore = BlobStore & Required<Pick<BlobStore, "writeStackHistory">>;

export function stackStore(raw: BlobStore): StackStore {
  if (raw.writeStackHistory) return raw as StackStore;
  const pending = async (channel: string) =>
    await raw.getJSON(PAIR_PREFIX + channel) as StackHistoryPair | null;
  async function finish(channel: string, pair: StackHistoryPair) {
    if (pair.stack === null) await raw.delete("stack_" + channel);
    else await raw.setJSON("stack_" + channel, pair.stack);
    await raw.setJSON("history_" + channel, pair.history);
    await raw.delete(PAIR_PREFIX + channel);
  }
  async function finishBeforeWrite(key: string) {
    const field = stackField(key);
    if (!field) return;
    const channel = key.slice(field.length + 1);
    const pair = await pending(channel);
    if (pair) await finish(channel, pair);
  }
  return {
    async getJSON(key) {
      const field = stackField(key);
      if (field) return readStackField(raw, key.slice(field.length + 1), field);
      return raw.getJSON(key);
    },
    async setJSON(key, value) {
      await finishBeforeWrite(key);
      await raw.setJSON(key, value);
    },
    async delete(key) {
      await finishBeforeWrite(key);
      await raw.delete(key);
    },
    ...(raw.list && { async list(prefix = "") {
      const entries = await raw.list!(prefix);
      const visible = new Map(entries.filter(e => !e.key.startsWith(PAIR_PREFIX)).map(e => [e.key, e]));
      if (["stack_", "history_"].some(p => p.startsWith(prefix) || prefix.startsWith(p))) {
        for (const marker of await raw.list!(PAIR_PREFIX)) {
          if (!marker.key.startsWith(PAIR_PREFIX)) continue;
          const channel = marker.key.slice(PAIR_PREFIX.length);
          const pair = await pending(channel);
          if (!pair) continue;
          for (const field of ["stack", "history"] as const) {
            const key = field + "_" + channel;
            if (!key.startsWith(prefix)) continue;
            if (pair[field] === null) visible.delete(key);
            else visible.set(key, { ...marker, key });
          }
        }
      }
      return [...visible.values()];
    } }),
    async writeStackHistory(channel, pair) {
      await raw.setJSON(PAIR_PREFIX + channel, pair);
      try {
        await finish(channel, pair);
      } catch {
        console.warn("스택 수량과 이력을 함께 저장했습니다. 기존 키 동기화는 다음 변경에서 계속합니다.");
      }
    },
  };
}

// ── 1. 인메모리 Blob 저장소 (테스트 및 로컬 개발용) ───────────────────
class MemoryBlobStore implements BlobStore {
  private data = new Map<string, unknown>();

  getJSON(key: string): Promise<unknown> {
    const val = this.data.get(key);
    return Promise.resolve(val !== undefined ? JSON.parse(JSON.stringify(val)) : null);
  }

  setJSON(key: string, value: unknown): Promise<void> {
    this.data.set(key, JSON.parse(JSON.stringify(value)));
    return Promise.resolve();
  }

  delete(key: string): Promise<void> {
    this.data.delete(key);
    return Promise.resolve();
  }

  async writeStackHistory(channel: string, pair: StackHistoryPair): Promise<void> {
    const { stack, history } = structuredClone(pair);
    if (stack === null) this.data.delete("stack_" + channel);
    else this.data.set("stack_" + channel, stack);
    this.data.set("history_" + channel, history);
  }

  list(prefix = ""): Promise<BlobListEntry[]> {
    return Promise.resolve(
      [...this.data.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((key) => ({ key })),
    );
  }
}

// ── 2. Vercel KV / Upstash Redis REST 어댑터 ────────────────────────
export class UpstashKvBlobStore implements BlobStore {
  private url: string;
  private token: string;

  constructor(url: string, token: string) {
    this.url = url.replace(/\/+$/, "");
    this.token = token;
  }

  private async command(...args: (string | number)[]): Promise<unknown> {
    const res = await fetch(`${this.url}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) {
      throw new Error(`KV command failed: ${res.status} ${await res.text()}`);
    }
    const data = await res.json();
    if (data.error) throw new Error(`KV command failed: ${data.error}`);
    return data.result;
  }

  async getJSON(key: string): Promise<unknown> {
    const raw = await this.command("GET", key);
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "string") {
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    }
    return raw;
  }

  async setJSON(key: string, value: unknown): Promise<void> {
    const serialized = typeof value === "string" ? value : JSON.stringify(value);
    await this.command("SET", key, serialized);
  }

  async delete(key: string): Promise<void> {
    await this.command("DEL", key);
  }

  async writeStackHistory(channel: string, { stack, history }: StackHistoryPair): Promise<void> {
    // MSET is one command for both values. A reset reads as absent (JSON null)
    // and is skipped by the normal backup exporter.
    const result = await this.command("MSET", "stack_" + channel, JSON.stringify(stack),
      "history_" + channel, JSON.stringify(history));
    if (result !== "OK") throw new Error("KV 스택과 이력 저장 응답을 확인할 수 없습니다.");
  }

  async list(prefix = ""): Promise<BlobListEntry[]> {
    const keys = new Set<string>();
    const escaped = prefix.replace(/[\\*?[\]]/g, "\\$&");
    let cursor = "0";
    for (let iter = 0; iter < 10_000; iter++) {
      const args: (string | number)[] = escaped
        ? ["SCAN", cursor, "MATCH", `${escaped}*`, "COUNT", 500]
        : ["SCAN", cursor, "COUNT", 500];
      const raw = await this.command(...args);
      if (!Array.isArray(raw) || raw.length < 2) {
        throw new Error("KV SCAN 응답 형식이 올바르지 않습니다.");
      }
      const nextCursor = String(raw[0] ?? "0");
      const batch = Array.isArray(raw[1]) ? raw[1] : [];
      for (const item of batch) {
        const key = String(item);
        if (!prefix || key.startsWith(prefix)) keys.add(key);
      }
      cursor = nextCursor;
      if (cursor === "0") break;
    }
    return [...keys].sort().map((key) => ({ key }));
  }
}

let cachedBlobStore: BlobStore | null = null;

/**
 * 런타임 환경에 맞는 BlobStore 인스턴스를 반환합니다.
 * 1. Vercel KV / Upstash 환경변수 존재 시: Vercel/Upstash KV REST 클라이언트
 * 2. Val Town 환경 시: Val Town std/blob
 * 3. 기타 로컬/테스트 환경 시: MemoryBlobStore fallback
 */
export async function getBlobStore(): Promise<BlobStore> {
  if (cachedBlobStore) return cachedBlobStore;

  const kvUrl = (typeof Deno !== "undefined"
    ? Deno.env.get("KV_REST_API_URL") ||
      Deno.env.get("STORAGE_REST_API_URL") ||
      Deno.env.get("UPSTASH_REDIS_REST_URL")
    : undefined)?.trim();
  const kvToken = (typeof Deno !== "undefined"
    ? Deno.env.get("KV_REST_API_TOKEN") ||
      Deno.env.get("STORAGE_REST_API_TOKEN") ||
      Deno.env.get("UPSTASH_REDIS_REST_TOKEN")
    : undefined)?.trim();

  if (kvUrl && kvToken) {
    cachedBlobStore = new UpstashKvBlobStore(kvUrl, kvToken);
    return cachedBlobStore;
  }

  try {
    // deno-lint-ignore no-import-prefix
    const { blob } = await import("https://esm.town/v/std/blob");
    if (blob && typeof blob.getJSON === "function") {
      cachedBlobStore = stackStore(blob as BlobStore);
      return cachedBlobStore;
    }
  } catch {
    // Val Town 밖의 환경
  }

  cachedBlobStore = new MemoryBlobStore();
  return cachedBlobStore;
}

let cachedSqliteClient: SqliteClient | null = null;

/**
 * SQLite 클라이언트를 반환합니다.
 */
export async function getSqliteClient(): Promise<SqliteClient> {
  if (cachedSqliteClient) return cachedSqliteClient;

  try {
    // deno-lint-ignore no-import-prefix
    const mod = await import("https://esm.town/v/std/sqlite/main.ts");
    if (mod.sqlite && typeof mod.sqlite.execute === "function") {
      cachedSqliteClient = mod.sqlite as unknown as SqliteClient;
      return cachedSqliteClient;
    }
  } catch {
    // Vercel / Turso / 기타 환경에서는 로컬 또는 대안 SQLite로 확장 가능
  }

  // Fallback 인메모리 에뮬레이터 (테스트 호환)
  cachedSqliteClient = {
    execute() {
      return Promise.resolve({ columns: [], rows: [], rowsAffected: 0 });
    },
    batch() {
      return Promise.resolve([]);
    },
  };
  return cachedSqliteClient;
}
