// 2026.11.21 Ver. 2.4.31
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// core.ts — 모든 서버 파일이 같이 쓰는 기본 도구.
//   관리자 인증 · API key · 응답 만들기 · 입력 검사 · 채널 key · 잠금(락)
//
// 이 파일은 다른 서버 파일(main.ts 등)을 import 하지 않는다. (상수·입력 검사는 ./shared.ts)
// 그래서 어느 파일이든 여기서 바로 가져다 쓸 수 있고, 예전의 configureX() 주입이 필요 없다.
import { AsyncLocalStorage } from "node:async_hooks";
import {
  isSafeChannelName,
  normalizeChannel,
  ownValue,
  PRIMARY_CHANNEL,
  toKstDate,
  toNfc,
} from "./shared.ts";

// ── 저장소 타입 ──────────────────────────────────────────────

export type BlobStore = {
  getJSON: (key: string) => Promise<unknown>;
  setJSON: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<void>;
};

export type BlobListEntry = { key: string; lastModified?: string };

// std/blob 의 list 는 타입에 없을 때가 있어서 있는지 확인하고 쓴다.
export async function listBlobKeys(
  blob: BlobStore,
  prefix = "",
): Promise<BlobListEntry[]> {
  const lister = (blob as unknown as {
    list?: (prefix?: string) => Promise<BlobListEntry[]>;
  }).list;
  if (typeof lister !== "function") {
    throw new Error("저장소 목록을 읽을 수 없습니다.");
  }
  return (await lister.call(blob, prefix)) || [];
}

// 키가 없는 경우에만 fallback 을 쓴다.
// 저장소 자체 오류는 숨기지 않고 throw 하여 빈 데이터로 덮어쓰는 사고를 막는다.
export async function getJSONOr<T>(
  blob: Pick<BlobStore, "getJSON">,
  key: string,
  fallback: T,
): Promise<T> {
  const value = await blob.getJSON(key);
  return (value as T) ?? fallback;
}

// 마지막 기록 이후 쿨다운이 지났으면 현재 시각을 기록하고 true를 반환한다.
// 동시 요청을 직렬화해야 하는 호출자는 별도 잠금을 사용한다.
export async function passCooldown(
  blob: BlobStore,
  key: string,
  cooldownMs: number,
): Promise<boolean> {
  const last = await getJSONOr<{ at?: string } | null>(blob, key, null);
  const since = Date.now() - Date.parse(String(last?.at ?? ""));
  if (since < cooldownMs) return false;
  await blob.setJSON(key, { at: new Date().toISOString() });
  return true;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── 시간 (방송일은 한국시간 06:00 에 바뀐다) ─────────────────

const DAY_MS = 86_400_000;
// UTC 에 3시간을 더하면 KST 06:00 이 날짜 경계(00:00)가 된다.
const BROADCAST_DAY_SHIFT_MS = 3 * 3_600_000;

export function broadcastDay(time: number = Date.now()): string {
  return new Date(time + BROADCAST_DAY_SHIFT_MS).toISOString().slice(0, 10);
}

// 가장 최근의 한국시간 06:00 (UTC 21:00) 시각
export function lastResetBoundary(now: number = Date.now()): number {
  return Math.floor((now + BROADCAST_DAY_SHIFT_MS) / DAY_MS) * DAY_MS -
    BROADCAST_DAY_SHIFT_MS;
}
// 주어진 시각(기본값: 현재)이 한국 표준시(KST) 기준 06시대(06:00:00 ~ 06:59:59)인지 확인합니다.
export function isKst06Hour(time: number = Date.now()): boolean {
  return toKstDate(time).getUTCHours() === 6;
}

// ── 문자열·해시 ──────────────────────────────────────────────

const encoder = new TextEncoder();

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}

export function timingSafeEqualText(a: string, b: string): boolean {
  return timingSafeEqualBytes(encoder.encode(a), encoder.encode(b));
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function sha256Hex(value: string): Promise<string> {
  return bytesToHex(
    await crypto.subtle.digest("SHA-256", encoder.encode(value)),
  );
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

// ── 관리자 인증 (Basic) ──────────────────────────────────────
//
// ADMIN_ACCOUNTS 의 비밀번호 자리에는 pbkdf2 형식만 쓸 수 있다. (1.3.0 부터)
//   pbkdf2$<반복횟수>$<salt(base64)>$<hash(base64)>
// 예전 형식(sha256$<hex> · 평문)은 1.3.0 부터 로그인되지 않는다. (salt 가 없거나 평문이라 유출 시 바로 풀린다)
// 예전 형식이 남아 있으면 상태 점검(ops.ts)이 텔레그램으로 알린다. 만드는 법은 README "관리자 비밀번호".

// 로그아웃용 가짜 계정. 이 계정으로 인증시키면 브라우저에 저장된
// 관리자 로그인 정보가 덮어써져서 이후 요청은 관리자로 인식되지 않는다.
export const LOGOUT_USER = "__logout__";

function getAdminAccounts(): Map<string, string> {
  const rawAccounts = Deno.env.get("ADMIN_ACCOUNTS") || "";
  const accounts = new Map<string, string>();

  // 줄바꿈이나 세미콜론이 있으면 그것으로만 계정을 나눈다.
  // (그래야 비밀번호 안에 쉼표를 쓸 수 있다. 없으면 기존처럼 쉼표로 나눈다)
  const separator = /[\n;]/.test(rawAccounts) ? /[\n;]/ : /,/;
  for (const entry of rawAccounts.split(separator)) {
    const separatorIndex = entry.indexOf(":");
    if (separatorIndex <= 0) continue;

    const username = toNfc(entry.slice(0, separatorIndex).trim());
    const password = entry.slice(separatorIndex + 1).trim();
    if (username === LOGOUT_USER) continue; // 로그아웃용 이름은 관리자 계정으로 쓰지 않는다.
    if (username && password) accounts.set(username, password);
  }

  return accounts;
}

const PBKDF2_MIN_ITERATIONS = 10_000;
// 너무 큰 값은 틀린 로그인 한 번에도 CPU 를 오래 쓰게 해서(없는 아이디도 같은 계산을 한다) 막는다.
// 권장은 600,000. (README "관리자 비밀번호")
const PBKDF2_MAX_ITERATIONS = 1_000_000;

async function pbkdf2Matches(password: string, spec: string): Promise<boolean> {
  const [, iterRaw, saltB64, hashB64] = spec.split("$");
  const iterations = Number(iterRaw);
  if (
    !Number.isInteger(iterations) || iterations < PBKDF2_MIN_ITERATIONS ||
    iterations > PBKDF2_MAX_ITERATIONS
  ) return false;
  const salt = base64ToBytes(saltB64 || "");
  const expected = base64ToBytes(hashB64 || "");
  if (!salt?.length || !expected?.length || expected.length > 64) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      key,
      expected.length * 8,
    ),
  );
  return timingSafeEqualBytes(bits, expected);
}

// PBKDF2 는 일부러 느리게 만든 계산이라, 관리자 화면이 요청을 보낼 때마다 다시 하지 않도록
// 확인이 끝난 조합을 이 프로세스 안에서만 5분 동안 기억한다.
// (저장된 해시가 바뀌면 캐시 키도 바뀌어서 예전 비밀번호는 바로 통하지 않는다)
const VERIFIED_CACHE_MS = 5 * 60 * 1000;
const VERIFIED_CACHE_MAX = 50;
const verifiedCache = new Map<string, number>();

function verifiedCacheKey(
  username: string,
  password: string,
  stored: string,
): Promise<string> {
  return sha256Hex(JSON.stringify([username, password, stored]));
}

// 최근 5분 안에 맞았던 조합인지 (계산 없이). 로그인 제한 중에도 이미 로그인한 관리자는 계속 쓸 수 있게 먼저 본다.
async function recentlyVerified(
  username: string,
  password: string,
  stored: string,
): Promise<boolean> {
  if (!stored.startsWith("pbkdf2$")) return false;
  const until = verifiedCache.get(
    await verifiedCacheKey(username, password, stored),
  );
  return !!until && until > Date.now();
}

async function passwordMatches(
  username: string,
  password: string,
  stored: string,
): Promise<boolean> {
  // pbkdf2 가 아닌 예전 형식(sha256$ · 평문)은 받지 않는다. (1.3.0)
  if (!stored.startsWith("pbkdf2$")) return false;
  const ok = await pbkdf2Matches(password, stored);
  if (ok) {
    if (verifiedCache.size >= VERIFIED_CACHE_MAX) verifiedCache.clear();
    verifiedCache.set(
      await verifiedCacheKey(username, password, stored),
      Date.now() + VERIFIED_CACHE_MS,
    );
  }
  return ok;
}

// ADMIN_ACCOUNTS 에 pbkdf2 가 아닌(로그인할 수 없는) 계정 이름. 상태 점검 알림용.
export function legacyAdminAccounts(): string[] {
  return [...getAdminAccounts()]
    .filter(([, stored]) => !stored.startsWith("pbkdf2$"))
    .map(([name]) => name);
}

// ── 로그인 시도 제한 ─────────────────────────────────────────
// 아이디로 막으면 남이 일부러 틀려서 관리자를 잠글 수 있으므로 "보낸 곳(IP)"으로 막는다.
//   - 한 곳에서 10분에 10번 틀리면 그곳은 10분 동안 비밀번호 계산 없이 실패한다.
//   - 이 프로세스 전체에서 1분에 60번 넘게 틀리면 1분 동안 새 계산을 멈춘다. (여러 IP 로 나눠 보내는 경우 CPU 보호)
//   - 단, 최근 5분 안에 맞았던 조합(이미 로그인한 관리자)은 막힘과 상관없이 통과한다.
// Val Town 은 요청을 여러 프로세스로 나눠 돌리므로 프로세스마다 따로 센다. (완벽하지 않지만 CPU·대입 속도를 크게 줄인다)
const LOGIN_WINDOW_MS = 10 * 60_000;
const LOGIN_MAX_PER_CLIENT = 10;
const LOGIN_GLOBAL_WINDOW_MS = 60_000;
const LOGIN_MAX_GLOBAL = 60;
const LOGIN_CLIENTS_MAX = 1000;
const loginFailures = new Map<string, { since: number; count: number }>();
const distributedBlockedClients = new Map<string, number>(); // client -> unblockUntil timestamp
let loginGlobal = { since: 0, count: 0 };

// 보낸 곳. Cloudflare 가 붙이는 cf-connecting-ip 만 믿는다. (1.8.3)
//   Cloudflare 는 이 헤더를 진짜 클라이언트 IP 로 항상 덮어쓰므로 보낸 쪽이 꾸밀 수 없다.
//   예전에는 없으면 x-real-ip · x-forwarded-for 첫 값으로 넘어갔는데, 이 둘은 보낸 쪽이 넣을 수 있어
//   (Cloudflare 가 지우지 않고 XFF 는 앞에 끼워 넣음) 꾸민 IP 로 IP별 제한을 피하거나
//   관리자 IP 로 10번 틀려 10분 잠글 수 있었다. 그래서 fallback 을 뺐다.
//   값이 없으면 "unknown" 이라 전역 한도(분당 60회)로는 여전히 막힌다.
export function loginClient(req: Request): string {
  const ip = (req.headers.get("cf-connecting-ip") || "").trim().slice(0, 64);
  return ip || "unknown";
}

function loginBlocked(client: string, now: number): boolean {
  const distUnblock = distributedBlockedClients.get(client);
  if (distUnblock && now < distUnblock) return true;
  const c = loginFailures.get(client);
  if (c && now - c.since < LOGIN_WINDOW_MS && c.count >= LOGIN_MAX_PER_CLIENT) {
    return true;
  }
  return now - loginGlobal.since < LOGIN_GLOBAL_WINDOW_MS &&
    loginGlobal.count >= LOGIN_MAX_GLOBAL;
}

function noteLoginFailure(client: string, now: number): void {
  const c = loginFailures.get(client);
  if (c && now - c.since < LOGIN_WINDOW_MS) {
    c.count++;
    if (c.count >= LOGIN_MAX_PER_CLIENT && client !== "unknown") {
      distributedBlockedClients.set(client, now + LOGIN_WINDOW_MS);
    }
  } else {
    if (loginFailures.size >= LOGIN_CLIENTS_MAX) {
      for (const [k, v] of loginFailures) {
        if (now - v.since >= LOGIN_WINDOW_MS) loginFailures.delete(k);
      }
      if (loginFailures.size >= LOGIN_CLIENTS_MAX) loginFailures.clear();
    }
    loginFailures.set(client, { since: now, count: 1 });
  }
  if (now - loginGlobal.since < LOGIN_GLOBAL_WINDOW_MS) loginGlobal.count++;
  else loginGlobal = { since: now, count: 1 };
}

// 테스트용: 로그인 제한 기록을 비운다.
export function resetLoginLimits(): void {
  loginFailures.clear();
  distributedBlockedClients.clear();
  loginGlobal = { since: 0, count: 0 };
  verifiedCache.clear();
}
// ── 공용 요청 속도 제한 (DDoS / 비정상 고속 요청 과부하 방어) ──────────────
// 계수는 인스턴스별(메모리)이지만, "차단" 판정은 로그인 차단과 같은 방식으로 blob 에 공유해
// 한 인스턴스가 막은 대상을 다른 인스턴스도 막는다. (checkHealth 주기에 syncRateBlocks 로 동기화)
const rateLimitMap = new Map<
  string,
  { since: number; count: number; blockedUntil?: number }
>();
const RATE_WINDOW_MS = 10_000; // 10초
const RATE_MAX_REQ = 40; // 10초 내 최대 40회 허용 (초당 4회 수준)
const RATE_BLOCK_MS = 60_000; // 초과 시 1분간 일시 차단

export const RATE_BLOCK_KEY = "ops_rate_blocks"; // { [id]: unblockUntil(ms) }
const distributedRateBlocks = new Map<string, number>(); // id -> 해제 시각(ms)
let rateBlocksDirty = false; // 새 차단이 생겨 blob 에 반영이 필요한지

function markRateBlock(id: string, until: number): void {
  if (until > (distributedRateBlocks.get(id) || 0)) {
    distributedRateBlocks.set(id, until);
    rateBlocksDirty = true;
  }
}

// 키 하나(IP 또는 채널+유저)에 대한 속도 제한 판정. 창·한도·차단시간을 받는다.
function rateLimitHit(
  id: string,
  now: number,
  windowMs: number,
  maxReq: number,
  blockMs: number,
): { limited: boolean; retryAfter?: number } {
  // 다른 인스턴스가 공유한 차단을 먼저 본다.
  const distUntil = distributedRateBlocks.get(id);
  if (distUntil) {
    if (now < distUntil) {
      return { limited: true, retryAfter: Math.ceil((distUntil - now) / 1000) };
    }
    distributedRateBlocks.delete(id);
  }
  const entry = rateLimitMap.get(id);
  if (entry) {
    if (entry.blockedUntil && now < entry.blockedUntil) {
      return {
        limited: true,
        retryAfter: Math.ceil((entry.blockedUntil - now) / 1000),
      };
    }
    if (now - entry.since < windowMs) {
      entry.count++;
      if (entry.count > maxReq) {
        entry.blockedUntil = now + blockMs;
        markRateBlock(id, entry.blockedUntil);
        return { limited: true, retryAfter: Math.ceil(blockMs / 1000) };
      }
    } else {
      entry.since = now;
      entry.count = 1;
      entry.blockedUntil = undefined;
    }
  } else {
    if (rateLimitMap.size > 2000) {
      for (const [k, v] of rateLimitMap) {
        if (now - v.since > windowMs * 2) rateLimitMap.delete(k);
      }
    }
    rateLimitMap.set(id, { since: now, count: 1 });
  }
  return { limited: false };
}

// 속도 제한 차단 목록을 공용 blob 과 합치고 만료분을 지운다. checkHealth 주기(ops.ts)에서 부른다.
// 새 차단이 있으면 blob 에 기록하고, blob 의 차단은 이 인스턴스 메모리로 가져온다. (최종 일관성)
export async function syncRateBlocks(
  blob: Pick<BlobStore, "getJSON" | "setJSON">,
): Promise<void> {
  const now = Date.now();
  const hadLocal = rateBlocksDirty;
  rateBlocksDirty = false;
  const raw = await blob.getJSON(RATE_BLOCK_KEY).catch(() => null) as
    | Record<string, unknown>
    | null;
  let storedCount = 0;
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) {
      storedCount++;
      const n = Number(v);
      if (
        Number.isFinite(n) && n > now && n > (distributedRateBlocks.get(k) || 0)
      ) {
        distributedRateBlocks.set(k, n);
      }
    }
  }
  const merged: Record<string, number> = {};
  for (const [k, v] of distributedRateBlocks) {
    if (v > now) merged[k] = v;
    else distributedRateBlocks.delete(k);
  }
  // 새 차단이 생겼거나, 저장본에 만료된 항목이 있으면 다시 쓴다.
  if (hadLocal || Object.keys(merged).length !== storedCount) {
    await blob.setJSON(RATE_BLOCK_KEY, merged).catch(() => {});
  }
}

// IP 기준 속도 제한 (공개·비명령 엔드포인트용).
export function checkRateLimit(
  req: Request,
): { limited: boolean; retryAfter?: number } {
  const ip = loginClient(req);
  if (ip === "unknown") return { limited: false };
  return rateLimitHit(
    `ip:${ip}`,
    Date.now(),
    RATE_WINDOW_MS,
    RATE_MAX_REQ,
    RATE_BLOCK_MS,
  );
}

// Nightbot 명령 전용 속도 제한. 모든 시청자 명령이 Nightbot 서버의 한 IP 로 들어오므로
// IP 로 묶으면 붐비는 방송에서 전체 명령이 막힌다. 그래서 채널+유저(Nightbot-User)로 묶어
// 한 사람의 폭주만 막고 다른 시청자는 영향받지 않게 한다. 유저를 못 찾으면 IP 로 되돌아간다.
const CMD_WINDOW_MS = 10_000; // 10초
const CMD_MAX_REQ = 12; // 한 사람이 10초에 12회까지 (사람이 정상적으로 넘기 어려움)
const CMD_BLOCK_MS = 30_000; // 초과 시 30초 일시 차단
export function checkCommandRateLimit(
  req: Request,
): { limited: boolean; retryAfter?: number } {
  const user = nightbotUserName(req);
  if (!user) return checkRateLimit(req); // 유저 식별 불가 시 IP 기준으로
  let ch = "";
  try {
    ch = new URL(req.url).searchParams.get("ch")?.trim() || "";
  } catch { /* 무시 */ }
  return rateLimitHit(
    `cmd:${ch}:${user}`,
    Date.now(),
    CMD_WINDOW_MS,
    CMD_MAX_REQ,
    CMD_BLOCK_MS,
  );
}

export function resetRateLimits(): void {
  rateLimitMap.clear();
  distributedRateBlocks.clear();
  rateBlocksDirty = false;
}

function decodeBasicAuth(
  req: Request,
): { user: string; password: string } | null {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return null;
  try {
    // 브라우저는 한글 아이디/비밀번호를 UTF-8로 보내므로 UTF-8로 풀어야 비교가 맞는다.
    const raw = base64ToBytes(header.slice("Basic ".length));
    if (!raw) return null;
    const decoded = new TextDecoder().decode(raw);
    const separatorIndex = decoded.indexOf(":");
    if (separatorIndex < 0) return null;
    return {
      user: toNfc(decoded.slice(0, separatorIndex).trim()),
      password: decoded.slice(separatorIndex + 1),
    };
  } catch {
    return null;
  }
}

// 없는 아이디에도 같은 계산을 한 번 해서, 응답 시간만으로 아이디가 있는지 알 수 없게 한다.
// 저장된 pbkdf2 설정 중 가장 무거운 것을 쓴다. (pbkdf2 계정이 없으면 원래 빠르므로 건너뜀)
function heaviestPbkdf2Spec(accounts: Map<string, string>): string | null {
  let best: string | null = null;
  let bestIterations = 0;
  for (const stored of accounts.values()) {
    if (!stored.startsWith("pbkdf2$")) continue;
    const iterations = Number(stored.split("$")[1]);
    if (
      Number.isInteger(iterations) && iterations <= PBKDF2_MAX_ITERATIONS &&
      iterations > bestIterations
    ) {
      best = stored;
      bestIterations = iterations;
    }
  }
  return best;
}

export async function getAuthenticatedAdminUser(
  req: Request,
): Promise<string | null> {
  const accounts = getAdminAccounts();
  if (!accounts.size) return null;
  const credential = decodeBasicAuth(req);
  if (!credential) return null;
  // 로그아웃한 브라우저는 요청마다 가짜 계정을 보낸다. 실패로 세지도, 계산하지도 않는다.
  if (credential.user === LOGOUT_USER) return null;
  const stored = accounts.get(credential.user);
  // 이미 로그인한 관리자(최근에 맞았던 조합)는 계산·제한 없이 바로 통과
  if (
    stored &&
    await recentlyVerified(credential.user, credential.password, stored)
  ) {
    return credential.user;
  }
  const client = loginClient(req);
  const now = Date.now();
  if (loginBlocked(client, now)) {
    recordAuthFailure();
    return null;
  }
  let ok = false;
  try {
    if (stored) {
      ok = await passwordMatches(credential.user, credential.password, stored);
    } else {
      const spec = heaviestPbkdf2Spec(accounts);
      if (spec) await pbkdf2Matches(credential.password, spec);
    }
  } catch {
    ok = false;
  }
  if (ok) {
    loginFailures.delete(client);
    return credential.user;
  }
  noteLoginFailure(client, now);
  recordAuthFailure();
  return null;
}

// ── 로그인 실패 기록 ─────────────────────────────────────────
// 15분 동안 몇 번 실패했는지만 센다. (입력한 아이디·비밀번호는 남기지 않는다)
// 막는 것은 위의 "로그인 시도 제한"이 한다. ops.ts 상태 점검이 이 값을 읽어 많으면 텔레그램으로 알린다.
// 실패할 때마다 저장소에 쓰면 틀린 요청만으로 쓰기 횟수를 소모시킬 수 있어서,
// 메모리에 모았다가 처음 한 번은 바로, 그 뒤로는 5초마다(빨리 쌓이면 0.5초마다) 한 번에 더한다.
// 여러 프로세스가 동시에 더하면 조금 덜 셀 수 있다. (알림용이라 괜찮다)
export const AUTH_FAIL_KEY = "ops_auth_failures"; // { since, count, lastAt }
export const AUTH_FAIL_WINDOW_MS = 15 * 60 * 1000;

export type AuthFailures = {
  since: number;
  count: number;
  lastAt: number;
  blocked?: Record<string, number>;
};

export function readAuthFailures(
  value: unknown,
  now = Date.now(),
): AuthFailures {
  const v = (value && typeof value === "object" ? value : {}) as Partial<
    AuthFailures
  >;
  const since = Number(v.since);
  const blocked: Record<string, number> = {};
  if (v.blocked && typeof v.blocked === "object") {
    for (const [k, exp] of Object.entries(v.blocked)) {
      const expNum = Number(exp);
      if (Number.isFinite(expNum) && expNum > now) {
        blocked[k] = expNum;
        distributedBlockedClients.set(k, expNum);
      }
    }
  }
  if (!Number.isFinite(since) || now - since >= AUTH_FAIL_WINDOW_MS) {
    return { since: now, count: 0, lastAt: 0, blocked };
  }
  return {
    since,
    count: Number(v.count) || 0,
    lastAt: Number(v.lastAt) || 0,
    blocked,
  };
}

const AUTH_FAIL_FLUSH_MS = 5_000;
const AUTH_FAIL_BURST_FLUSH_MS = 500;
const AUTH_FAIL_BURST = 5;
let authFailPending = 0;
let authFailFlushedAt = 0;
let authFailFlushing: Promise<void> | null = null;

function recordAuthFailure(): void {
  authFailPending++;
  const now = Date.now();
  const since = now - authFailFlushedAt;
  if (authFailFlushing) return;
  if (
    since < AUTH_FAIL_FLUSH_MS &&
    !(authFailPending >= AUTH_FAIL_BURST && since >= AUTH_FAIL_BURST_FLUSH_MS)
  ) return;
  authFailFlushedAt = now;
  const add = authFailPending;
  authFailPending = 0;
  authFailFlushing = (async () => {
    const { blob } = await import("https://esm.town/v/std/blob");
    const cur = readAuthFailures(await blob.getJSON(AUTH_FAIL_KEY), now);
    const mergedBlocked: Record<string, number> = { ...cur.blocked };
    for (const [k, exp] of distributedBlockedClients) {
      if (exp > now) {
        mergedBlocked[k] = Math.max(mergedBlocked[k] || 0, exp);
      } else {
        distributedBlockedClients.delete(k);
      }
    }
    await blob.setJSON(AUTH_FAIL_KEY, {
      since: cur.since,
      count: cur.count + add,
      lastAt: now,
      blocked: mergedBlocked,
    });
  })().catch(() => {
    authFailPending += add; // 다음에 다시 더한다
  }).finally(() => {
    authFailFlushing = null;
  });
}

// 테스트용: 모아 둔 실패 기록이 저장될 때까지 기다린다.
export async function flushAuthFailures(): Promise<void> {
  if (authFailFlushing) await authFailFlushing;
}

export function isLogoutCredential(req: Request): boolean {
  return decodeBasicAuth(req)?.user === LOGOUT_USER;
}

// ── API key ──────────────────────────────────────────────────

// 환경 변수는 요청 때마다 읽는다. (값을 바꾼 뒤 바로 반영되고, 테스트에서 바꿔 쓸 수 있게)
const env = (name: string) => (Deno.env.get(name) || "").trim();

// 1.2.3 까지는 각 키가 없으면 공용 STACK_API_SECRET 으로 대신했다.
// 그러면 Nightbot 주소(?key=)에 실린 키 하나가 새는 것만으로 스택 초기화·가짜 후원·예약 공지까지 열려서,
// 1.3.0 부터는 각자 자기 키만 받는다. (없으면 그 기능은 인증 실패)
//   필수 : STACK_API_SECRET(06시 초기화·서버 간 스택) · DONATION_API_SECRET(후원 중계) · ANNOUNCEMENT_CRON_SECRET(1분 크론)
//   선택 : NIGHTBOT_API_SECRET · EXCEL_API_SECRET (모든 채널 공용 key. 채널 전용 key 를 쓰면 없어도 된다)
export const REQUIRED_SECRETS = [
  "STACK_API_SECRET",
  "DONATION_API_SECRET",
  "ANNOUNCEMENT_CRON_SECRET",
] as const;
const SEPARATE_SECRETS = [
  "DONATION_API_SECRET",
  "ANNOUNCEMENT_CRON_SECRET",
  "NIGHTBOT_API_SECRET",
  "EXCEL_API_SECRET",
] as const;

export function hasSecret(name: string): boolean {
  return !!env(name);
}

// 상태 점검용: 없는 필수 키, 공용 키(STACK_API_SECRET)와 값이 같은 키
export function secretProblems(): { missing: string[]; reused: string[] } {
  const master = env("STACK_API_SECRET");
  return {
    missing: REQUIRED_SECRETS.filter((n) => !env(n)),
    reused: master ? SEPARATE_SECRETS.filter((n) => env(n) === master) : [],
  };
}

function checkSecret(
  req: Request,
  secret: string,
  headerNames: readonly string[],
  allowQueryKey = false,
): boolean {
  if (!secret) return false;
  for (const name of headerNames) {
    const value = req.headers.get(name) || "";
    if (value && timingSafeEqualText(value, secret)) return true;
  }
  if (!allowQueryKey) return false;
  const queryKey = new URL(req.url).searchParams.get("key") || "";
  return !!queryKey && timingSafeEqualText(queryKey, secret);
}

// Nightbot urlfetch는 커스텀 헤더를 보낼 수 없어 ?key= 가 필수다.
// 그래서 Nightbot 경로(checkNightbotApiKey·checkChannelKey·엑셀 Nightbot 명령)는
// ?key= 를 정식으로 유지한다. 서버 간 호출(cron·toonation 중계·CF 워커)은
// 헤더(x-stack-key 등) 사용을 권장하고, ?key= 는 호환용으로만 남긴다.
// 서버 간 엔드포인트에서 ?key= 로 인증되면 usedQueryKey() 로 감지해
// Warning 헤더로 deprecate를 알린다 (차단하지는 않음).
export function hasAuthHeader(
  req: Request,
  headerNames: readonly string[],
): boolean {
  return headerNames.some((name) => !!(req.headers.get(name) || "").trim());
}

export function hasQueryKey(req: Request): boolean {
  try {
    return !!(new URL(req.url).searchParams.get("key") || "").trim();
  } catch {
    return false;
  }
}

// 헤더 없이 ?key= 로만 온 요청인지. 서버 간 엔드포인트의 deprecate 경고용.
// (Nightbot 경로는 정상 케이스라 이 함수로 경고하지 않는다.)
export function usedQueryKey(
  req: Request,
  headerNames: readonly string[],
): boolean {
  return !hasAuthHeader(req, headerNames) && hasQueryKey(req);
}

// 기존 서버/cron 호환을 위해 ?key= 도 유지한다. (서버 간은 헤더 권장, Nightbot은 ?key= 필수)
export const checkStackApiKey = (req: Request) =>
  checkSecret(req, env("STACK_API_SECRET"), ["x-stack-key"], true);

// Nightbot Custom API 는 query parameter 사용이 일반적이다.
export const checkNightbotApiKey = (req: Request) =>
  checkSecret(req, env("NIGHTBOT_API_SECRET"), ["x-nightbot-key"], true);

// 신규 연동은 x-donation-key 사용을 권장한다. x-stack-key 는 기존 연동 호환용.
export const checkDonationApiKey = (req: Request) =>
  checkSecret(req, env("DONATION_API_SECRET"), [
    "x-donation-key",
    "x-stack-key",
  ], true);

// 예약 공지를 1분마다 부르는 Cloudflare Worker 가 쓰는 키.
export const checkAnnouncementCronKey = (req: Request) =>
  checkSecret(
    req,
    env("ANNOUNCEMENT_CRON_SECRET"),
    ["x-announcement-key"],
    true,
  );

export const checkExcelApiKey = (req: Request) =>
  checkSecret(req, env("EXCEL_API_SECRET"), ["x-excel-key"], true);


export const CHANNEL_KEYS_KEY = "channel_keys";
export const SETTINGS_GUARD_KEY = "settings_guard";
export const CHANNEL_ACCESS_KEY = "channel_access";
export type ChannelAccess = { user: string; status: "active" | "blocked" };

export async function readChannelAccess(blob: Pick<BlobStore, "getJSON">): Promise<Record<string, ChannelAccess>> {
  return (await blob.getJSON(CHANNEL_ACCESS_KEY) ?? {}) as Record<string, ChannelAccess>;
}
// 매일 06시 자동 초기화할 채널 목록. 값이 없으면 기본 채널만.
export const AUTO_RESET_KEY = "auto_reset_channels";

// 돌려주는 객체는 프로토타입이 없다. (keys["constructor"] 가 함수로 나오지 않게)
export async function readChannelKeys(
  blob: Pick<BlobStore, "getJSON">,
): Promise<Record<string, string>> {
  const out: Record<string, string> = Object.create(null);
  const raw = await blob.getJSON(CHANNEL_KEYS_KEY).catch(() => null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [ch, key] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key === "string" && key.length >= 8) out[ch] = key;
  }
  return out;
}

export async function checkChannelKey(
  req: Request,
  channel: string,
  blob: Pick<BlobStore, "getJSON">,
  headerNames: readonly string[] = ["x-nightbot-key"],
): Promise<boolean> {
  let given = new URL(req.url).searchParams.get("key") || "";
  for (const name of headerNames) given ||= req.headers.get(name) || "";
  if (!given) return false;
  const [keys, access] = await Promise.all([readChannelKeys(blob), readChannelAccess(blob)]);
  const key = ownValue(keys, channel);
  return ownValue(access, channel)?.status !== "blocked" &&
    typeof key === "string" && key.length >= 8 && timingSafeEqualText(given, key);
}

// 채널 전용 key: 20자, 영문 대문자·소문자·숫자·특수기호를 각각 1개 이상 섞어 매번 새로 만든다.
// 특수기호는 Nightbot 명령어 주소(?key=)에 그대로 넣어도 깨지지 않는 것만 쓴다.
// (& # % + ? / = 는 주소를, ( ) $ 는 Nightbot 변수 문법을 깨뜨리므로 제외)
const KEY_LENGTH = 20;
const KEY_GROUPS = [
  "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  "abcdefghijklmnopqrstuvwxyz",
  "0123456789",
  "-_.~!*",
];

// 0 ~ max-1 사이의 치우침 없는 난수 (crypto 기반). 방송 화면 토큰·텔레그램 연결 번호도 이걸 쓴다.
export function randomIndex(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export function newChannelKey(): string {
  const all = KEY_GROUPS.join("");
  // 종류별 1개씩 먼저 넣고, 나머지는 전체에서 고른 뒤 순서를 섞는다.
  const chars = KEY_GROUPS.map((g) => g[randomIndex(g.length)]);
  while (chars.length < KEY_LENGTH) chars.push(all[randomIndex(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export async function readAutoResetChannels(
  blob: Pick<BlobStore, "getJSON">,
): Promise<string[]> {
  // 설정이 없는 새 설치만 기본 채널을 사용한다. 저장소 오류는 호출자에게 전파해
  // 읽기 실패를 "설정 없음"으로 오인하고 의도치 않게 초기화하지 않도록 한다.
  const raw = await blob.getJSON(AUTO_RESET_KEY);
  if (raw === undefined || raw === null) return [PRIMARY_CHANNEL];
  if (!Array.isArray(raw)) {
    throw new Error("매일 초기화 채널 설정 형식이 올바르지 않습니다.");
  }
  return [
    ...new Set(
      raw.map((c) => getValidatedChannel(c)).filter((c): c is string => !!c),
    ),
  ];
}

// ── 입력 검사 ────────────────────────────────────────────────

export function getValidatedChannel(raw: unknown): string | null {
  const value = toNfc(String(raw ?? "").trim());
  if (!value || !isSafeChannelName(value)) return null;
  return normalizeChannel(value);
}

const MAX_JSON_BODY_BYTES = 16 * 1024;

export async function readJsonBody(
  req: Request,
): Promise<Record<string, unknown> | null> {
  const contentLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    return null;
  }
  try {
    const text = await req.text();
    if (encoder.encode(text).byteLength > MAX_JSON_BODY_BYTES) return null;
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

// 다른 사이트에서 관리자 브라우저의 로그인 정보를 이용해 몰래 실행하는 것을 막는다.
// Origin/Referer 검증 외에도 최신 브라우저의 Sec-Fetch-Site 헤더 및 커스텀 헤더를 지원하여 이중 방어한다.
export function sameOrigin(req: Request, url: URL): boolean {
  // 1. 커스텀 헤더가 있으면 브라우저 교차 사이트 폼(form submit) 우회 불가
  if (req.headers.get("x-requested-with") === "aguking-admin") return true;

  // 2. 브라우저가 자동 첨부하는 Sec-Fetch-Site 헤더 (cross-site면 즉시 거부)
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && (fetchSite === "cross-site")) return false;

  // 3. Origin / Referer 검증
  const valid = (value: string | null) => {
    if (!value) return false;
    try {
      return new URL(value).origin === url.origin;
    } catch {
      return false;
    }
  };
  return valid(req.headers.get("origin")) || valid(req.headers.get("referer"));
}

// ── Nightbot 요청 헤더 ───────────────────────────────────────
// Nightbot 은 urlfetch 요청 헤더(Nightbot-User)에 명령어를 친 사람 정보를 담아 보낸다.
// 타이머에서 호출하면 이 헤더가 없다.

function nightbotUserParams(req: Request): URLSearchParams | null {
  const raw = req.headers.get("nightbot-user");
  if (!raw) return null;
  try {
    return new URLSearchParams(raw);
  } catch {
    return null;
  }
}

// 변경 명령(추가/차감/삭제/초기화)은 방장·모더레이터·Nightbot 레귤러만 쓸 수 있다.
// key 로 직접 부른 요청(Nightbot 헤더 없음)은 허용한다. (key 를 가진 서버·관리자)
// 1.3.0: 타이머가 부른 요청과, 사용자 헤더는 있는데 등급을 읽을 수 없는 요청은 막는다. (예전에는 허용)
const EDIT_LEVELS = new Set(["owner", "moderator", "regular"]);

export function canEditFromNightbot(req: Request): boolean {
  if (isNightbotTimer(req)) return false;
  if (!req.headers.get("nightbot-user")) return true;
  const level = (nightbotUserParams(req)?.get("userLevel") || "").trim()
    .toLowerCase();
  return EDIT_LEVELS.has(level);
}

// Nightbot 타이머가 부른 요청인지. Nightbot 은 urlfetch 에 Nightbot-Channel 헤더를 늘 붙이고,
// Nightbot-User 는 사람이 명령어를 쳤을 때만 붙인다. (docs.nightbot.tv/variables/urlfetch)
// 그래서 "채널 헤더는 있고 사용자 헤더는 없음" = 타이머. key 로 직접 부른 요청(헤더 둘 다 없음)은 타이머가 아니다.
export function isNightbotTimer(req: Request): boolean {
  return !!req.headers.get("nightbot-channel") &&
    !req.headers.get("nightbot-user");
}

// 봇 켜고 끄기(!스택 온/오프 · !엑셀 온/오프)는 방장·모더레이터·Nightbot 레귤러만. (시청자는 무응답)
// key 로 직접 부른 요청(헤더 없음)은 허용하고, 타이머가 부른 것은 막는다.
const TOGGLE_LEVELS = new Set(["owner", "moderator", "regular"]);

export function canToggleFromNightbot(req: Request): boolean {
  if (isNightbotTimer(req)) return false;
  if (!req.headers.get("nightbot-user")) return true;
  const level = (nightbotUserParams(req)?.get("userLevel") || "").trim()
    .toLowerCase();
  return TOGGLE_LEVELS.has(level);
}

// "온"/"on" → true, "오프"/"off" → false, 그 밖에는 null
export function botToggleWord(q: string | null | undefined): boolean | null {
  const w = String(q ?? "").replace(/\s+/g, "").toLowerCase();
  return w === "온" || w === "on"
    ? true
    : w === "오프" || w === "off"
    ? false
    : null;
}

// 명령어를 친 사람 닉네임. Nightbot 이 붙이는 Nightbot-User 헤더에서만 읽는다.
// 1.2.3 까지는 헤더가 없으면 주소의 &u= 값을 썼는데, 주소는 부르는 쪽이 마음대로 바꿀 수 있어서
// 텔레그램 "관리 변경" 알림에 다른 사람(예: 방장) 이름을 적어 넣을 수 있었다.
export function nightbotUserName(req: Request): string | null {
  const params = nightbotUserParams(req);
  const fromHeader = toNfc(
    (params?.get("displayName") || params?.get("name") || "").trim(),
  );
  return fromHeader ? fromHeader.slice(0, 100) : null;
}

// ── 응답 ─────────────────────────────────────────────────────

type ExtraHeaders = Record<string, string>;

export const GLOBAL_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "x-content-type-options": "nosniff",
  "x-xss-protection": "1; mode=block",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy":
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
  "x-protected-by": "Stevenkyjin-Proprietary-Armor",
};

const BASE_HEADERS: Record<string, string> = {
  "cache-control": "no-store",
  ...GLOBAL_SECURITY_HEADERS,
};

export function applyGlobalSecurityHeaders(res: Response, url?: URL): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(GLOBAL_SECURITY_HEADERS)) {
    if (!headers.has(k)) {
      headers.set(k, v);
    }
  }
  if (url?.protocol === "https:" && !headers.has("strict-transport-security")) {
    headers.set(
      "strict-transport-security",
      "max-age=31536000; includeSubDomains",
    );
  }
  const body = (res.status === 204 || res.status === 205 || res.status === 304)
    ? null
    : res.body;
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/**
 * 오류 글, 리포트 및 로그에 섞여 들어올 수 있는 비밀값
 * (주소의 key=·token=, 텔레그램 봇 토큰, Bearer/Basic 인증 헤더, GitHub 토큰, PBKDF2 해시)을 마스킹합니다.
 */
export function isSensitiveUrlParameter(name: string): boolean {
  return /^(?:key|token|access_token|secret|password|auth|refresh_token|api_key|apikey|client_secret|id_token)$/i.test(name);
}

// Parse before masking: URLSearchParams decodes names and visits duplicate keys.
// Only the audit copy is changed; the request used for authentication stays intact.
export function maskSensitiveUrl(path: string): string {
  try {
    const url = new URL(path, "https://audit.invalid");
    const params = new URLSearchParams();
    for (const [name, value] of url.searchParams) {
      params.append(name, isSensitiveUrlParameter(name) ? "[REDACTED]" : maskSensitive(value));
    }
    const search = params.toString();
    return maskSensitive(url.pathname + (search ? "?" + search : ""));
  } catch {
    return "[invalid request path]";
  }
}

export function maskSensitive(text: string, secrets: readonly string[] = []): string {
  if (!text) return "";
  // Also remove credentials reflected into another field (channel, UA, reason).
  // Mask before truncating so an abbreviated secret cannot survive in a log.
  for (const secret of secrets.filter(Boolean).sort((a, b) => b.length - a.length)) {
    for (const value of new Set([secret, encodeURIComponent(secret), new URLSearchParams({ v: secret }).toString().slice(2)])) {
      text = text.split(value).join("[REDACTED]");
    }
  }
  // Scan parameter prefixes without consuming their values: a non-sensitive
  // value may itself contain a URL with ?key= or an encoded parameter name.
  let masked = "", cursor = 0;
  for (const match of text.matchAll(/([?&])([^=&\s?#]+)=/g)) {
    let sensitive = true;
    try {
      sensitive = isSensitiveUrlParameter(decodeURIComponent(match[2].replace(/\+/g, " ")));
    } catch { /* Fail closed for malformed parameter names. */ }
    if (!sensitive) continue;
    const start = match.index! + match[0].length;
    if (start < cursor) continue; // Already covered by an outer secret value.
    const length = text.slice(start).match(/^[^&\s#]*/)?.[0].length ?? 0;
    masked += text.slice(cursor, start) + "•••";
    cursor = start + length;
  }
  text = masked + text.slice(cursor);
  return text
    .replace(/(?:bot)?\d{6,15}:[A-Za-z0-9_-]{20,}/g, "bot•••")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1•••")
    .replace(/(Basic\s+)[A-Za-z0-9+/=]+/gi, "$1•••")
    .replace(/ghp_[A-Za-z0-9]{36}/g, "ghp_••••")
    .replace(/github_pat_[A-Za-z0-9_]{82}/g, "github_pat_••••")
    .replace(/pbkdf2\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+/g, "pbkdf2$••••");
}

// 관리 화면처럼 버튼으로 무언가를 바꾸는 HTML 에 붙인다. 다른 사이트가 iframe 으로 덮어 클릭을 유도(클릭재킹)하지 못하게.
// 방송 화면(OBS 브라우저 소스)은 붙이지 않는다.
export const NO_FRAME_HEADERS: Readonly<Record<string, string>> = {
  "x-frame-options": "DENY",
  "content-security-policy":
    "frame-ancestors 'none'; default-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:;",
};

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: ExtraHeaders = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...BASE_HEADERS,
      ...extraHeaders,
    },
  });
}

export function textResponse(
  body: string,
  status = 200,
  extraHeaders: ExtraHeaders = {},
): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      ...BASE_HEADERS,
      ...extraHeaders,
    },
  });
}

export function htmlResponse(
  html: string,
  status = 200,
  extraHeaders: ExtraHeaders = {},
): Response {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      ...BASE_HEADERS,
      ...extraHeaders,
    },
  });
}

// 302 를 쓴다. 301 은 브라우저가 오래 캐시해서 나중에 되돌리기 어렵다.
// (Val Town 에서는 Response.redirect 가 동작하지 않는다)
export function redirectResponse(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      location,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}

export const BASIC_AUTH_CHALLENGE = 'Basic realm="Admin Area", charset="UTF-8"';

export function unauthorizedResponse(): Response {
  return jsonResponse({ ok: false, error: "인증이 필요합니다." }, 401, {
    "WWW-Authenticate": BASIC_AUTH_CHALLENGE,
  });
}

export function forbiddenResponse(): Response {
  return jsonResponse({ ok: false, error: "권한이 없습니다." }, 403);
}

// ── 잠금 ─────────────────────────────────────────────────────
//
// 두 단계로 줄을 세운다.
//   1) withLocalLock : 같은 프로세스 안의 요청끼리 (메모리)
//   2) withBlobMark  : 다른 프로세스의 요청끼리 (blob 에 선점 표시 → 잠깐 대기 → 다시 읽어 확인)
// Val Town 은 요청마다 다른 프로세스에서 돌 수 있어 1) 만으로는 부족하다.
//
// 어떤 잠금을 잡고 있는지는 AsyncLocalStorage 로 "이 요청의 흐름"에만 기록한다.
// 그래서 같은 요청 안에서 다시 잡으면(예: 후원 1건이 차감+추가를 연달아 할 때) 그냥 통과하고,
// 동시에 들어온 다른 요청은 반드시 기다린다.
// (예전 코드는 이 기록을 모듈 전역 Set 에 두어서, 다른 요청도 잠금을 건너뛸 수 있었다)

const heldLocks = new AsyncLocalStorage<ReadonlySet<string>>();

function isHolding(id: string): boolean {
  return heldLocks.getStore()?.has(id) === true;
}

function runHolding<T>(id: string, task: () => Promise<T>): Promise<T> {
  const next = new Set(heldLocks.getStore() ?? []);
  next.add(id);
  return heldLocks.run(next, task);
}

const localQueues = new Map<string, Promise<void>>();

export async function withLocalLock<T>(
  name: string,
  task: () => Promise<T>,
): Promise<T> {
  const id = `local:${name}`;
  if (isHolding(id)) return await task();

  const previous = localQueues.get(id) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  localQueues.set(id, current);
  await previous;
  try {
    return await runHolding(id, task);
  } finally {
    release();
    if (localQueues.get(id) === current) localQueues.delete(id);
  }
}

// 채널 하나의 스택·기록 변경을 같은 프로세스 안에서 한 줄로 세운다.
export function withChannelLock<T>(
  channel: string,
  task: () => Promise<T>,
): Promise<T> {
  return withLocalLock(`channel:${channel}`, task);
}

type BlobMark = { token?: string; at?: string };

// 잠금 표시({ token, at }) 모양인지. 예전 버전이 남긴 잠금 키를 백업·채널 목록에서 거를 때 쓴다.
export function isLockMark(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return typeof v.token === "string" && typeof v.at === "string";
}

export type BlobMarkOptions = {
  renewMs?: number; // 긴 복원 작업이 진행되는 동안 선점 시각을 갱신한다.
  settleMs?: number; // 선점 표시를 쓴 뒤 다시 읽기까지 기다리는 시간
  staleMs?: number; // 이보다 오래된 표시는 멈춘 요청으로 보고 무시
  attempts?: number; // 선점 시도 횟수
  // true 면 선점하지 못했을 때 작업을 실행하지 않고 LockBusyError 를 던진다. (1.3.0, 스택·후원 잠금)
  // 겹쳐서 실행하면 한쪽 변경이 덮어써져 사라질 수 있기 때문이다. 부른 쪽은 "잠시 후 다시"로 답한다.
  strict?: boolean;
};

// strict 잠금을 얻지 못했을 때. main.ts 가 잡아서 Nightbot 에는 안내 문구, API 에는 503 으로 답한다.
// (503 이면 후원 중계기가 30초 뒤 다시 보낸다. 같은 후원 ID 는 중복으로 걸러진다)
export class LockBusyError extends Error {
  constructor(key: string) {
    super(`다른 처리와 겹쳐서 잠시 뒤에 다시 해야 해요. (${key})`);
    this.name = "LockBusyError";
  }
}

// 다른 프로세스와 줄 세우기. 기본은 선점하지 못해도 작업을 실행한다. (strict 면 실행하지 않고 던진다)
// 같은 흐름에서 같은 key 를 다시 잡으면 바로 실행한다.
export async function withBlobMark<T>(
  blob: BlobStore,
  key: string,
  task: () => Promise<T>,
  options: BlobMarkOptions = {},
): Promise<T> {
  const id = `blob:${key}`;
  if (isHolding(id)) return await task();

  const settleMs = options.settleMs ?? 120;
  const staleMs = options.staleMs ?? 5000;
  const attempts = options.attempts ?? 4;
  const token = crypto.randomUUID();
  let acquired = false;

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const current = await getJSONOr<BlobMark | null>(blob, key, null);
      const at = Date.parse(String(current?.at ?? ""));
      // 처리 중 멈춘 요청에 영원히 막히지 않도록 오래된 선점은 무시한다.
      if (current && Number.isFinite(at) && Date.now() - at < staleMs) {
        await sleep(settleMs + Math.floor(Math.random() * 120));
        continue;
      }
      await blob.setJSON(key, { token, at: new Date().toISOString() });
      await sleep(settleMs);
      const check = await getJSONOr<BlobMark | null>(blob, key, null);
      if (check?.token === token) {
        acquired = true;
        break;
      }
      await sleep(settleMs + Math.floor(Math.random() * 120));
    } catch {
      // 저장소 오류로 선점에 실패해도 작업 자체는 막지 않는다. (strict 면 아래에서 던진다)
      break;
    }
  }

  if (!acquired) {
    if (options.strict) {
      console.warn(`잠금을 얻지 못해 실행하지 않습니다: ${key}`);
      throw new LockBusyError(key);
    }
    // 예전 동작대로 실행은 하되, 겹쳤을 수 있다는 흔적을 로그에 남긴다.
    console.warn(`잠금을 얻지 못하고 진행합니다: ${key}`);
  }
  try {
    let renewal = Promise.resolve();
    const timer = acquired && options.renewMs
      ? setInterval(() => {
        renewal = renewal.then(async () => {
          const mark = await getJSONOr<BlobMark | null>(blob, key, null);
          if (mark?.token !== token) throw new LockBusyError(key);
          await blob.setJSON(key, { token, at: new Date().toISOString() });
        }).catch((err) => {
          console.error("잠금 갱신 실패:", String(err));
        });
      }, options.renewMs)
      : null;
    try {
      return await runHolding(id, task);
    } finally {
      if (timer !== null) clearInterval(timer);
      await renewal;
    }
  } finally {
    if (acquired) {
      try {
        const check = await getJSONOr<BlobMark | null>(blob, key, null);
        if (check?.token === token) await blob.delete(key);
      } catch {
        // 선점 표시는 staleMs 후 자동으로 무시된다.
      }
    }
  }
}

// 같은 프로세스 + 다른 프로세스 모두와 줄을 세운다.
export function withBlobGuard<T>(
  blob: BlobStore,
  key: string,
  task: () => Promise<T>,
  options: BlobMarkOptions = {},
): Promise<T> {
  return withLocalLock(key, () => withBlobMark(blob, key, task, options));
}

// 복원/롤백과 장부 변경은 같은 잠금을 가장 먼저 잡는다.
// 일반 점검 모드는 후원 적립을 멈추지 않으므로 복원 잠금을 대신할 수 없다.
// Blob은 CAS를 제공하지 않는다. 기존 분산 선점의 한계는 유지되며 실패 시에는 실행하지 않는다.
export function withLedgerGuard<T>(
  blob: BlobStore,
  task: () => Promise<T>,
): Promise<T> {
  return withBlobGuard(blob, "lock_ledger_restore", task, {
    strict: true,
    settleMs: 25,
    attempts: 40,
    staleMs: 300_000,
    renewMs: 30_000,
  });
}

// 이미 누가 하고 있으면 기다리지 않고 건너뛰는 잠금. (1분마다 오는 크론 작업용)
// 반환값 ran=false 이면 다른 요청이 처리 중이라 이번에는 실행하지 않은 것이다.
export async function withBlobLease<T>(
  blob: BlobStore,
  key: string,
  ttlMs: number,
  task: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  const id = `lease:${key}`;
  if (isHolding(id)) return { ran: true, value: await task() };

  const current = await getJSONOr<BlobMark | null>(blob, key, null);
  const at = Date.parse(String(current?.at ?? ""));
  if (current && Number.isFinite(at) && Date.now() - at < ttlMs) {
    return { ran: false };
  }
  const token = crypto.randomUUID();
  await blob.setJSON(key, { token, at: new Date().toISOString() });
  await sleep(200);
  const check = await getJSONOr<BlobMark | null>(blob, key, null);
  if (check?.token !== token) return { ran: false };

  try {
    return { ran: true, value: await runHolding(id, task) };
  } finally {
    try {
      const last = await getJSONOr<BlobMark | null>(blob, key, null);
      if (last?.token === token) await blob.delete(key);
    } catch {
      // ttl 이 지나면 자동으로 무시된다.
    }
  }
}

// ── 점검 모드 (2026.09.30 stack.ts 에서 옮김) ─────────────────────
// 저장 모양 { full, all, channels, excel }. 예전 { on: true } 는 "모든 채널 점검"으로 읽는다.
//   full     : 모든 기능 점검 — 모든 채널의 스택봇·엑셀봇, 두 타이머, 후원 채팅 답장, 예약 공지, 리방 안내를 멈춘다.
//              후원 적립은 계속한다. (멈추면 그동안의 후원이 사라지므로) 관리 화면에서 직접 누른 공지는 나간다.
//   all      : 모든 채널 점검 — 모든 채널의 스택봇
//   channels : 채널별 스택봇 끔 (관리 화면 "이 채널 스택봇" = 채팅 !스택 오프)
//   excel    : 채널별 엑셀봇 끔 (관리 화면 "이 채널 엑셀봇" = 채팅 !엑셀 오프)
// 꺼진 봇의 Nightbot 타이머는 timers.ts syncBotTimers 가 끄고, 다시 켜지면 그때 끈 것만 켠다.
export const MAINTENANCE_KEY = "system_maintenance";
const MAINTENANCE_GUARD_KEY = "maintenance_guard";

export type MaintenanceState = {
  full: boolean;
  all: boolean;
  channels: string[];
  excel: string[];
};
export type MaintenanceScope = "full" | "all" | "channel" | "excel";

function channelList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [
      ...new Set(
        raw.map((c) => getValidatedChannel(c)).filter((c): c is string => !!c),
      ),
    ]
    : [];
}

export async function getMaintenanceState(
  blob: { getJSON: (k: string) => Promise<unknown> },
): Promise<MaintenanceState> {
  const value = await getJSONOr<
    {
      on?: boolean;
      all?: boolean;
      full?: boolean;
      channels?: unknown;
      excel?: unknown;
    } | null
  >(blob, MAINTENANCE_KEY, null);
  return {
    full: value?.full === true,
    all: value?.all === true || value?.on === true,
    channels: channelList(value?.channels),
    excel: channelList(value?.excel),
  };
}

// 스택봇이 멈춰 있는지. channel 을 주면 "모든 기능·모든 채널 점검이거나 이 채널을 껐으면" true.
export async function getMaintenanceMode(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel?: string | null,
): Promise<boolean> {
  const state = await getMaintenanceState(blob);
  if (state.full || state.all) return true;
  const ch = channel ? getValidatedChannel(channel) : null;
  return !!ch && state.channels.includes(ch);
}

// 엑셀봇이 멈춰 있는지 (모든 기능 점검이거나 이 채널 엑셀봇을 껐으면)
export function isExcelOff(state: MaintenanceState, channel: string): boolean {
  const ch = getValidatedChannel(channel);
  return state.full || (!!ch && state.excel.includes(ch));
}

// 관리자 두 명이 동시에(또는 채팅 !스택 오프와 관리 화면이 동시에) 바꿔도 서로 덮어쓰지 않게 잠금 안에서 바꾼다.
// 돌려주는 값: 바뀐 뒤 상태와 바뀌기 전 상태
export function setMaintenance(
  blob: BlobStore,
  scope: MaintenanceScope,
  on: boolean,
  channel?: string | null,
): Promise<{ state: MaintenanceState; before: MaintenanceState }> {
  return withBlobGuard(blob, MAINTENANCE_GUARD_KEY, async () => {
    const before = await getMaintenanceState(blob);
    const state: MaintenanceState = structuredClone(before);
    if (scope === "full") state.full = on;
    else if (scope === "all") state.all = on;
    else if (channel) {
      const list = new Set(scope === "excel" ? state.excel : state.channels);
      if (on) list.add(channel);
      else list.delete(channel);
      if (scope === "excel") state.excel = [...list];
      else state.channels = [...list];
    }
    await blob.setJSON(MAINTENANCE_KEY, state);
    return { state, before };
  });
}

// 예전 모양 (channel 이 있으면 채널 스택봇, 없으면 모든 채널)
export async function setMaintenanceMode(
  blob: BlobStore,
  on: boolean,
  channel?: string | null,
): Promise<MaintenanceState> {
  return (await setMaintenance(blob, channel ? "channel" : "all", on, channel))
    .state;
}
