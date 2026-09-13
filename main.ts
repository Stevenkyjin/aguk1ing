// ver.4.4 main.ts — 서버 로직. 화면/상수는 ./ui.ts 에 있다. (val.town 80,000자 제한 때문에 분리)
// ui.ts 와 반드시 같은 버전끼리 배포할 것. (import 이름이 하나만 어긋나도 전체가 멈춘다)
import {
  isSafeChannelName,
  isSafeItemName,
  label,
  MONITOR_HTML,
  normalizeChannel,
  renderAdminHtml,
  toNfc,
} from "./ui.ts";

// ver. 3 core: security + concurrency + JSON API + dedupe

function getAdminAccounts(): Map<string, string> {
  const rawAccounts = Deno.env.get("ADMIN_ACCOUNTS") || "";
  const accounts = new Map<string, string>();

  for (const entry of rawAccounts.split(",")) {
    const separatorIndex = entry.indexOf(":");
    if (separatorIndex <= 0) continue;

    const username = toNfc(entry.slice(0, separatorIndex).trim());
    const password = entry.slice(separatorIndex + 1).trim();
    if (username && password) accounts.set(username, password);
  }

  return accounts;
}

function timingSafeEqualText(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);

  for (let i = 0; i < length; i++) {
    diff |= (left[i] || 0) ^ (right[i] || 0);
  }

  return diff === 0;
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(value: string): Promise<string> {
  return bytesToHex(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
}

async function getAuthenticatedAdminUser(req: Request): Promise<string | null> {
  const accounts = getAdminAccounts();
  if (!accounts.size) return null;

  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Basic ")) return null;

  try {
    // 브라우저는 한글 아이디/비밀번호를 UTF-8로 보내므로 UTF-8로 풀어야 비교가 맞는다.
    const decoded = new TextDecoder().decode(
      Uint8Array.from(
        atob(authHeader.slice("Basic ".length)),
        (c) => c.charCodeAt(0),
      ),
    );
    const separatorIndex = decoded.indexOf(":");
    if (separatorIndex < 0) return null;

    const inputUser = toNfc(decoded.slice(0, separatorIndex).trim());
    const inputPassword = decoded.slice(separatorIndex + 1);
    const stored = accounts.get(inputUser);
    if (!stored) return null;

    const valid = stored.startsWith("sha256$")
      ? timingSafeEqualText(
        await sha256Hex(inputPassword),
        stored.slice("sha256$".length),
      )
      : timingSafeEqualText(inputPassword, stored);

    return valid ? inputUser : null;
  } catch {
    return null;
  }
}

async function checkAuth(req: Request): Promise<boolean> {
  return (await getAuthenticatedAdminUser(req)) !== null;
}

const STACK_API_SECRET = Deno.env.get("STACK_API_SECRET") || "";

function checkStackApiKey(req: Request): boolean {
  if (!STACK_API_SECRET) return false;

  const headerKey = req.headers.get("x-stack-key") || "";
  if (headerKey && timingSafeEqualText(headerKey, STACK_API_SECRET)) {
    return true;
  }

  const url = new URL(req.url);
  const queryKey = url.searchParams.get("key") || "";
  return !!queryKey && timingSafeEqualText(queryKey, STACK_API_SECRET);
}

function unauthorizedResponse(): Response {
  return jsonResponse({ ok: false, error: "인증이 필요합니다." }, 401, {
    "WWW-Authenticate": 'Basic realm="Admin Area", charset="UTF-8"',
  });
}

function forbiddenResponse(): Response {
  return jsonResponse({ ok: false, error: "권한이 없습니다." }, 403);
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });
}

function textResponse(
  body: string,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });
}

function redirectResponse(location: string): Response {
  // 302 를 쓴다. 301 은 브라우저가 오래 캐시해서 나중에 되돌리기 어렵다.
  return new Response(null, {
    status: 302,
    headers: {
      location,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}

// 알림 전용 서비스워커.
// 페이지에서 직접 띄우는 알림과 달리, 탭이 백그라운드에서 멈춰 있어도 배너가 뜬다.
// 알림을 누르면 이미 열려 있는 /admin 탭으로 이동하고, 없으면 새로 연다.
const SERVICE_WORKER_JS =
  `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.indexOf("/admin") !== -1) return w.focus();
    }
    return self.clients.openWindow("/admin");
  })());
});
`;

function htmlResponse(html: string): Response {
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

// Maintenance

const MAINTENANCE_KEY = "system_maintenance";
const MAINTENANCE_MESSAGE = "🚧 스택봇 점검중입니다.";

async function safeGetJSON<T>(
  blobStore: { getJSON: (k: string) => Promise<unknown> },
  key: string,
  fallback: T,
): Promise<T> {
  try {
    return ((await blobStore.getJSON(key)) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

async function getMaintenanceMode(
  blob: { getJSON: (k: string) => Promise<unknown> },
): Promise<boolean> {
  const value = await safeGetJSON<{ on?: boolean } | null>(
    blob,
    MAINTENANCE_KEY,
    null,
  );
  return value?.on === true;
}

async function setMaintenanceMode(
  blob: { setJSON: (k: string, v: unknown) => Promise<void> },
  on: boolean,
): Promise<void> {
  await blob.setJSON(MAINTENANCE_KEY, { on: !!on });
}

// Validation / parsing

function roundAmount(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function parsePositiveAmount(value: unknown): number | null {
  const s = String(value ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;

  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000_000) return null;
  return roundAmount(n);
}

type ParsedCommandAmount = {
  item: string;
  amount: number;
  valid: boolean;
  // 수량으로 인식하려던 마지막 토큰 (오류 안내 문구용)
  lastToken: string | null;
};

function endsWithBareNumber(item: string): boolean {
  return /(^|\s)-?\d+(?:\.\d+)?$/.test(item.trim());
}

function splitItemAndAmount(rest: string[]): ParsedCommandAmount {
  const tokens = rest.map((token) => toNfc(token.trim())).filter(Boolean);
  if (!tokens.length) {
    return { item: "", amount: 1, valid: true, lastToken: null };
  }

  const last = tokens[tokens.length - 1];
  if (tokens.length === 1 || !/^-?(?:\d+(?:\.\d+)?)$/.test(last)) {
    return { item: tokens.join(" "), amount: 1, valid: true, lastToken: last };
  }

  const item = tokens.slice(0, -1).join(" ");
  const amount = parsePositiveAmount(last);
  return amount === null
    ? { item, amount: 0, valid: false, lastToken: last }
    : { item, amount, valid: true, lastToken: last };
}

function normalizeItem(raw: unknown): string {
  return toNfc(String(raw ?? "").trim());
}

function sanitizeStack(input: unknown): Record<string, number> {
  const out: Record<string, number> = Object.create(null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;

  for (
    const [rawItem, rawValue] of Object.entries(
      input as Record<string, unknown>,
    )
  ) {
    const item = normalizeItem(rawItem);
    const value = Number(rawValue);
    if (!isSafeItemName(item) || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    out[item] = roundAmount((out[item] || 0) + value);
  }
  return out;
}

// History: bounded + normalized + exact-duplicate removal

const MAX_HISTORY_ENTRIES = 1000;

interface HistoryEntry {
  time: string;
  action: "추가" | "차감" | "삭제" | "초기화";
  item?: string;
  source?:
    | "nightbot"
    | "admin"
    | "api"
    | "youtube-auto"
    | "cron"
    | "toonation";
  actor?: string;
  amount?: number;
  count?: number;
}

function historyFingerprint(entry: HistoryEntry): string {
  return JSON.stringify([
    entry.time,
    entry.action,
    entry.source || "",
    entry.actor || "",
    entry.item || "",
    entry.amount ?? null,
    entry.count ?? null,
  ]);
}

function sanitizeHistory(input: unknown): HistoryEntry[] {
  if (!Array.isArray(input)) return [];

  const seen = new Set<string>();
  const out: HistoryEntry[] = [];

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Partial<HistoryEntry>;
    if (typeof e.time !== "string") continue;
    if (!["추가", "차감", "삭제", "초기화"].includes(e.action || "")) continue;

    const item = e.item === undefined ? undefined : normalizeItem(e.item);
    if (item !== undefined && !isSafeItemName(item)) continue;

    const amount = e.amount === undefined ? undefined : Number(e.amount);
    const count = e.count === undefined ? undefined : Number(e.count);
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) {
      continue;
    }
    if (count !== undefined && (!Number.isFinite(count) || count < 0)) continue;

    const clean: HistoryEntry = {
      time: e.time,
      action: e.action as HistoryEntry["action"],
      ...(typeof e.source === "string"
        ? { source: e.source as HistoryEntry["source"] }
        : {}),
      ...(typeof e.actor === "string" ? { actor: e.actor.slice(0, 100) } : {}),
      ...(item === undefined ? {} : { item }),
      ...(amount === undefined ? {} : { amount: roundAmount(amount) }),
      ...(count === undefined ? {} : { count: roundAmount(count) }),
    };

    const fp = historyFingerprint(clean);
    if (seen.has(fp)) continue;
    seen.add(fp);
    out.push(clean);
  }

  return out
    .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime())
    .slice(-MAX_HISTORY_ENTRIES);
}

async function readHistory(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel: string,
): Promise<HistoryEntry[]> {
  return sanitizeHistory(await safeGetJSON(blob, `history_${channel}`, null));
}

async function appendHistory(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
    setJSON: (k: string, v: unknown) => Promise<void>;
  },
  channel: string,
  entry: HistoryEntry,
): Promise<void> {
  const history = await readHistory(blob, channel);
  const clean: HistoryEntry = {
    ...entry,
    item: entry.item === undefined ? undefined : normalizeItem(entry.item),
    amount: entry.amount === undefined ? undefined : roundAmount(entry.amount),
    count: entry.count === undefined ? undefined : roundAmount(entry.count),
  };

  const fp = historyFingerprint(clean);
  if (!history.some((e) => historyFingerprint(e) === fp)) {
    history.push(clean);
  }

  await blob.setJSON(`history_${channel}`, sanitizeHistory(history));
}

function formatStack(stack: Record<string, number>): string {
  const keys = Object.keys(stack);
  if (!keys.length) return "🤖​ 현재 스택 없음.";
  return keys.map((k) => `${label(k)} ${roundAmount(stack[k])}`).join(", ");
}

// Unified stack action engine (single source of truth)

type StackAction = "추가" | "차감" | "삭제" | "초기화";

const STACK_ACTIONS: readonly string[] = ["추가", "차감", "삭제", "초기화"];

function isStackAction(value: string): value is StackAction {
  return STACK_ACTIONS.includes(value);
}

type ActionResult = {
  ok: boolean;
  action?: StackAction;
  channel: string;
  item?: string;
  amount?: number;
  count?: number;
  stack: Record<string, number>;
  message: string;
  error?: string;
};

async function readStack(
  blob: { getJSON: (k: string) => Promise<unknown> },
  channel: string,
): Promise<Record<string, number>> {
  return sanitizeStack(await safeGetJSON(blob, `stack_${channel}`, null));
}

async function writeStack(
  blob: { setJSON: (k: string, v: unknown) => Promise<void> },
  channel: string,
  stack: Record<string, number>,
): Promise<void> {
  await blob.setJSON(`stack_${channel}`, sanitizeStack(stack));
}

async function applyStackAction(
  blob: {
    getJSON: (k: string) => Promise<unknown>;
    setJSON: (k: string, v: unknown) => Promise<void>;
    delete: (k: string) => Promise<void>;
  },
  channel: string,
  action: StackAction,
  rawItem?: unknown,
  rawAmount?: unknown,
  historyMeta: Pick<HistoryEntry, "source" | "actor"> = {},
): Promise<ActionResult> {
  const item = normalizeItem(rawItem);
  const amount = rawAmount === undefined ? 1 : parsePositiveAmount(rawAmount);
  const stack = await readStack(blob, channel);

  if (action === "초기화") {
    await blob.delete(`stack_${channel}`);
    await appendHistory(blob, channel, {
      time: new Date().toISOString(),
      action: "초기화",
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      stack: Object.create(null),
      message: "스택을 초기화했습니다.",
    };
  }

  if (!item) {
    return {
      ok: false,
      channel,
      stack,
      message: "항목을 입력해주세요.",
      error: "INVALID_ITEM",
    };
  }
  if (!isSafeItemName(item)) {
    return {
      ok: false,
      channel,
      stack,
      message: "항목 이름은 1~100 자로 입력해주세요.",
      error: "INVALID_ITEM",
    };
  }
  if (amount === null) {
    return {
      ok: false,
      channel,
      item,
      stack,
      message: "수량은 0 보다 큰 숫자만 입력할 수 있습니다.",
      error: "INVALID_AMOUNT",
    };
  }

  if (action === "추가") {
    const next = roundAmount((stack[item] || 0) + amount);
    stack[item] = next;
    await writeStack(blob, channel, stack);
    await appendHistory(blob, channel, {
      time: new Date().toISOString(),
      action,
      item,
      amount,
      count: next,
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      item,
      amount,
      count: next,
      stack,
      message: `${label(item)} ${next}`,
    };
  }

  if (action === "차감") {
    if (!(item in stack)) {
      return {
        ok: false,
        action,
        channel,
        item,
        amount,
        stack,
        message: `${label(item)} 항목이 없습니다.`,
        error: "NOT_FOUND",
      };
    }
    const next = roundAmount(stack[item] - amount);
    if (next <= 0) {
      delete stack[item];
      await writeStack(blob, channel, stack);
      await appendHistory(blob, channel, {
        time: new Date().toISOString(),
        action,
        item,
        amount,
        count: 0,
        ...historyMeta,
      });
      return {
        ok: true,
        action,
        channel,
        item,
        amount,
        count: 0,
        stack,
        message: `${label(item)} 0 이하가 되어 삭제했습니다.`,
      };
    }
    stack[item] = next;
    await writeStack(blob, channel, stack);
    await appendHistory(blob, channel, {
      time: new Date().toISOString(),
      action,
      item,
      amount,
      count: next,
      ...historyMeta,
    });
    return {
      ok: true,
      action,
      channel,
      item,
      amount,
      count: next,
      stack,
      message: `${label(item)} ${next}`,
    };
  }

  if (!(item in stack)) {
    return {
      ok: false,
      action,
      channel,
      item,
      stack,
      message: `${label(item)} 항목이 없습니다.`,
      error: "NOT_FOUND",
    };
  }
  delete stack[item];
  await writeStack(blob, channel, stack);
  await appendHistory(blob, channel, {
    time: new Date().toISOString(),
    action,
    item,
    ...historyMeta,
  });
  return {
    ok: true,
    action,
    channel,
    item,
    stack,
    message: `${label(item)} 삭제했습니다.`,
  };
}

// Concurrency: serialize every mutation by normalized channel.

const channelLocks = new Map<string, Promise<void>>();

async function withChannelLock<T>(
  channel: string,
  task: () => Promise<T>,
): Promise<T> {
  const previous = channelLocks.get(channel) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  channelLocks.set(channel, current);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (channelLocks.get(channel) === current) channelLocks.delete(channel);
  }
}

// JSON API helpers

const MAX_JSON_BODY_BYTES = 16 * 1024;

async function readJsonBody(
  req: Request,
): Promise<Record<string, unknown> | null> {
  const contentLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    return null;
  }
  try {
    const text = await req.text();
    if (new TextEncoder().encode(text).byteLength > MAX_JSON_BODY_BYTES) {
      return null;
    }
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function sameOrigin(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const valid = (value: string | null) => {
    if (!value) return false;
    try {
      return new URL(value).origin === url.origin;
    } catch {
      return false;
    }
  };
  return valid(origin) || valid(referer);
}

function getValidatedChannel(raw: unknown): string | null {
  const value = toNfc(String(raw ?? "").trim());
  if (!value || !isSafeChannelName(value)) return null;
  return normalizeChannel(value);
}

type BlobStore = {
  getJSON: (key: string) => Promise<unknown>;
  setJSON: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<void>;
};

// 매일 06:00 크론(cron.ts)이 보내는 초기화 요청 표시
const DAILY_RESET_TRIGGER = "daily-reset";
// 크론 재시도 등으로 같은 초기화가 두 번 기록되지 않도록 이 시간 안의 중복 요청은 건너뛴다.
const DAILY_RESET_DEDUPE_MS = 60 * 60 * 1000;

// JSON API: GET /api/stack?ch=  (공개 조회)
//           POST /api/stack     (관리자 화면 또는 API Key)
async function handleStackJsonApi(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method === "GET") {
    const channel = getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return jsonResponse(
        { ok: false, error: "유효하지 않은 채널명입니다." },
        400,
      );
    }
    return await withChannelLock(channel, async () => {
      const stack = await readStack(blob, channel);
      return jsonResponse({
        ok: true,
        channel,
        stack,
        items: Object.entries(stack).map(([item, count]) => ({
          item,
          label: label(item),
          count,
        })),
      });
    });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "GET, POST",
    });
  }

  // 관리자(Basic 인증)는 같은 출처(관리자 화면)에서 온 요청만 허용한다.
  // API Key 요청은 서버 간 호출이므로 출처 검사를 하지 않는다.
  const adminUser = await getAuthenticatedAdminUser(req);
  const apiKey = checkStackApiKey(req);
  if (!adminUser && !apiKey) return forbiddenResponse();
  if (!apiKey && !sameOrigin(req, url)) return forbiddenResponse();

  const body = await readJsonBody(req);
  if (!body) {
    return jsonResponse({
      ok: false,
      error: "JSON body가 올바르지 않거나 너무 큽니다.",
    }, 400);
  }

  const channel = getValidatedChannel(body.channel);
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  const action = toNfc(String(body.action ?? ""));

  // 기록초기화는 되돌릴 수 없으므로 관리자만 실행할 수 있다.
  if (action === "기록초기화") {
    if (!adminUser) return forbiddenResponse();
    return await withChannelLock(channel, async () => {
      await blob.delete(`history_${channel}`);
      return jsonResponse({
        ok: true,
        action,
        channel,
        message: "기록 (History) 을 초기화했습니다.",
      });
    });
  }

  if (!isStackAction(action)) {
    return jsonResponse(
      { ok: false, error: "지원하지 않는 action입니다." },
      400,
    );
  }

  const isDailyReset = !adminUser && apiKey && action === "초기화" &&
    body.trigger === DAILY_RESET_TRIGGER;
  const historyMeta: Pick<HistoryEntry, "source" | "actor"> = adminUser
    ? { source: "admin", actor: adminUser }
    : isDailyReset
    ? { source: "cron", actor: "매일 06:00 초기화" }
    : { source: "api", actor: "API Key" };

  return await withChannelLock(channel, async () => {
    if (isDailyReset) {
      const now = Date.now();
      const history = await readHistory(blob, channel);
      const alreadyDone = history.some((e) =>
        e.action === "초기화" &&
        e.source === "cron" &&
        now - Date.parse(e.time) < DAILY_RESET_DEDUPE_MS
      );
      if (alreadyDone) {
        return jsonResponse({
          ok: true,
          action,
          channel,
          skipped: true,
          stack: await readStack(blob, channel),
          message: "최근 1시간 안에 매일 초기화를 이미 실행해서 건너뜁니다.",
        });
      }
    }

    const result = await applyStackAction(
      blob,
      channel,
      action,
      body.item,
      body.amount,
      historyMeta,
    );
    return jsonResponse(result, result.ok ? 200 : 400);
  });
}

async function handleHistoryJsonApi(
  req: Request,
  url: URL,
  blob: Pick<BlobStore, "getJSON">,
): Promise<Response> {
  if (req.method !== "GET") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "GET",
    });
  }
  const channel = getValidatedChannel(url.searchParams.get("ch"));
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  // 후원 기록 자체는 공개하되, 비로그인 방문자에게는 후원자 닉네임을 가린다.
  // 화면에서만 가리면 /api/history 를 직접 열어 볼 수 있으므로 서버에서 바꿔서 내보낸다.
  // 마스킹 문구는 "투네이션 후원" 으로 둔다. 후원자가 투네이션에서 익명으로 보낸
  // 경우의 실제 표기("투네이션 익명")와 헷갈리지 않게 하려는 것이다.
  // 투네이션 외 출처(admin 등)의 계정명은 그대로 비공개다.
  const DONOR_MASK = "투네이션 후원";
  const isAdmin = !!(await getAuthenticatedAdminUser(req));
  const history = (await readHistory(blob, channel)).map((entry) =>
    isAdmin ? entry : {
      ...entry,
      actor: entry.source === "toonation" ? DONOR_MASK : undefined,
    }
  );

  const payload = { ok: true, channel, history };

  // 기록이 바뀌지 않았으면 본문 없이 304로 응답한다.
  // (History 페이지를 자동 새로고침으로 오래 켜 둬도 같은 데이터를 매번 다시 받지 않게)
  const etag = `"${(await sha256Hex(JSON.stringify(payload))).slice(0, 32)}"`;
  const ifNoneMatch = (req.headers.get("if-none-match") || "").replace(
    /^W\//,
    "",
  );
  if (ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        vary: "Authorization",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    });
  }
  return jsonResponse(payload, 200, { etag, vary: "Authorization" });
}

// Toonation 후원 → 스택 자동 적립
//
// 금액을 기준 단가의 정수 조합으로 푼다.
//   11,900 × a + 12,000 × b = 후원금액
//   예) 11900 → 흡연 1 / 24000 → 금연 2 / 23900 → 흡연 1 + 금연 1
// 두 단가가 100원밖에 차이나지 않아서 금액이 커지면 조합이 여러 개 나올 수 있다.
// (예: 1,428,000 = 11900×120 = 12000×119) 이런 금액은 자동 적립하지 않고 보류한다.
const DONATION_UNITS: readonly { unit: number; item: string }[] = [
  { unit: 11900, item: "흡연" },
  { unit: 12000, item: "금연" },
];

// 조합이 여러 개일 때: "hold" = 적립 보류(수동 처리) / "first" = 첫 후보로 적립
const DONATION_AMBIGUOUS_POLICY: "hold" | "first" = "hold";

// 같은 후원이 재시도로 두 번 들어오는 것을 막는다.
const MAX_DONATION_IDS = 300;

type DonationSplit = { item: string; count: number }[];

function donationTotal(split: DonationSplit): number {
  return split.reduce((sum, s) => sum + s.count, 0);
}

function solveDonation(amount: number): DonationSplit[] {
  const [A, B] = DONATION_UNITS;
  const out: DonationSplit[] = [];

  for (let a = 0; a * A.unit <= amount; a++) {
    const rest = amount - a * A.unit;
    if (rest % B.unit !== 0) continue;
    const b = rest / B.unit;
    if (a + b < 1) continue;
    out.push([
      ...(a ? [{ item: A.item, count: a }] : []),
      ...(b ? [{ item: B.item, count: b }] : []),
    ]);
  }

  // 한 종류로 떨어지는 조합을 먼저, 그 다음 개수가 적은 조합을 먼저 본다.
  return out.sort((x, y) =>
    (x.length - y.length) || (donationTotal(x) - donationTotal(y))
  );
}

async function readDonationIds(
  blob: Pick<BlobStore, "getJSON">,
  channel: string,
): Promise<string[]> {
  const raw = await safeGetJSON<unknown>(blob, `donation_ids_${channel}`, null);
  return Array.isArray(raw) ? raw.filter((v) => typeof v === "string") : [];
}

// POST /api/donation   (API Key 전용)
// body: { channel, amount, id?, name?, message? }
async function handleDonationApi(
  req: Request,
  _url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  if (!checkStackApiKey(req)) return forbiddenResponse();

  const body = await readJsonBody(req);
  if (!body) {
    return jsonResponse({
      ok: false,
      error: "JSON body가 올바르지 않거나 너무 큽니다.",
    }, 400);
  }

  const channel = getValidatedChannel(body.channel);
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  const amount = Number(body.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100_000_000) {
    return jsonResponse(
      { ok: false, error: "후원 금액이 올바르지 않습니다." },
      400,
    );
  }

  if (await getMaintenanceMode(blob)) {
    return jsonResponse({ ok: false, error: MAINTENANCE_MESSAGE }, 503);
  }

  const donationId = toNfc(String(body.id ?? "").trim()).slice(0, 100);
  const donor = toNfc(String(body.name ?? "").trim()).slice(0, 50);

  return await withChannelLock(channel, async () => {
    // 중복 후원 차단
    if (donationId) {
      const seen = await readDonationIds(blob, channel);
      if (seen.includes(donationId)) {
        return jsonResponse({
          ok: true,
          duplicated: true,
          channel,
          amount,
          stack: await readStack(blob, channel),
          message: "이미 처리한 후원입니다.",
        });
      }
      await blob.setJSON(
        `donation_ids_${channel}`,
        [...seen, donationId].slice(-MAX_DONATION_IDS),
      );
    }

    const candidates = solveDonation(amount);

    if (!candidates.length) {
      return jsonResponse({
        ok: true,
        matched: false,
        channel,
        amount,
        stack: await readStack(blob, channel),
        message: `${amount}원은 스택 단가 조합에 맞지 않아 적립하지 않았습니다.`,
      });
    }

    if (candidates.length > 1 && DONATION_AMBIGUOUS_POLICY === "hold") {
      return jsonResponse({
        ok: true,
        matched: false,
        held: true,
        channel,
        amount,
        candidates,
        stack: await readStack(blob, channel),
        message:
          `${amount}원은 해석이 여러 가지라 자동 적립하지 않았습니다. 관리자 화면에서 직접 처리해주세요.`,
      });
    }

    const applied: { item: string; count: number; total?: number }[] = [];

    for (const { item, count } of candidates[0]) {
      const result = await applyStackAction(
        blob,
        channel,
        "추가",
        item,
        count,
        {
          source: "toonation",
          actor: donor ? `투네이션 ${donor}` : "투네이션",
        },
      );
      if (result.ok) applied.push({ item, count, total: result.count });
    }

    const stack = await readStack(blob, channel);
    return jsonResponse({
      ok: true,
      matched: true,
      channel,
      amount,
      applied,
      stack,
      message: applied.map((a) => `${label(a.item)} +${a.count}`).join(", ") ||
        "적립된 항목이 없습니다.",
    });
  });
}

// 나이트봇 텍스트 API: /?ch=채널&q=명령&key=STACK_API_SECRET
// - q가 없으면 현재 스택을 보여준다. (인증 불필요)
// - 명령은 API Key로만 실행한다. 관리자 화면은 /api/stack(POST)을 쓴다.
async function handleNightbotRequest(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  const requestedQuery = toNfc((url.searchParams.get("q") || "").trim());
  const channel = getValidatedChannel(url.searchParams.get("ch"));

  if (!channel) return textResponse("채널명을 입력해주세요.", 200);
  if (requestedQuery && !checkStackApiKey(req)) return forbiddenResponse();
  if (await getMaintenanceMode(blob)) {
    return textResponse(MAINTENANCE_MESSAGE, 200);
  }

  const historyMeta: Pick<HistoryEntry, "source" | "actor"> = {
    source: "nightbot",
    actor: "nightbot",
  };

  return await withChannelLock(channel, async () => {
    if (!requestedQuery) {
      return textResponse(formatStack(await readStack(blob, channel)));
    }

    const parts = requestedQuery.split(/\s+/);
    const command = parts[0];

    if (command === "기록초기화") {
      return textResponse("기록초기화는 관리자 화면에서만 할 수 있습니다.");
    }

    if (command === "추가" || command === "차감" || command === "빼기") {
      const parsed = splitItemAndAmount(parts.slice(1));
      if (!parsed.item) {
        return textResponse(
          command === "추가"
            ? "사용법 : !스택 추가 [항목] [숫자 (생략가능, 소수 가능)]"
            : "사용법 : !스택 차감 (빼기) [항목] [숫자 (생략가능, 소수 가능)]",
        );
      }
      if (!parsed.valid) {
        return textResponse(
          `수량은 0 보다 큰 숫자만 입력할 수 있습니다. (인식된 수량 토큰: "${
            parsed.lastToken ?? ""
          }")`,
        );
      }
      if (command === "추가" && endsWithBareNumber(parsed.item)) {
        return textResponse(
          `항목 이름("${parsed.item}") 끝에 숫자가 포함되어 있어 추가하지 않았습니다.`,
        );
      }

      const result = await applyStackAction(
        blob,
        channel,
        command === "추가" ? "추가" : "차감",
        parsed.item,
        parsed.amount,
        historyMeta,
      );
      return textResponse(result.message, 200);
    }

    if (command === "삭제") {
      const result = await applyStackAction(
        blob,
        channel,
        "삭제",
        parts.slice(1).join(" "),
        undefined,
        historyMeta,
      );
      return textResponse(result.message, 200);
    }

    if (command === "초기화") {
      const result = await applyStackAction(
        blob,
        channel,
        "초기화",
        undefined,
        undefined,
        historyMeta,
      );
      return textResponse(result.message, 200);
    }

    return textResponse(
      "알 수 없는 명령입니다. (추가/차감/삭제/초기화)",
      200,
    );
  });
}

// Main (HTTP)

export default async function (req: Request): Promise<Response> {
  const { blob } = await import("https://esm.town/v/std/blob");
  const url = new URL(req.url);

  // /admin 은 기록 조회까지 공개하고, 관리 패널은 로그인한 관리자에게만 내려준다.
  if (url.pathname === "/admin") {
    const adminUser = await getAuthenticatedAdminUser(req);

    // ?login=1 은 브라우저 로그인 창을 띄우기 위한 주소다.
    // 로그인 창을 같은 경로(/admin)에서 띄워야 이후 요청에도 인증 정보가 함께 간다.
    if (url.searchParams.has("login")) {
      if (!adminUser) return unauthorizedResponse();
      const back = new URL(url.href);
      back.searchParams.delete("login");
      return redirectResponse(back.pathname + back.search);
    }

    return htmlResponse(renderAdminHtml(!!adminUser));
  }
  if (url.pathname === "/monitor") return htmlResponse(MONITOR_HTML);

  // 알림용 서비스워커. 반드시 최상위 경로(/sw.js)에서 내려줘야 사이트 전체를 담당한다.
  if (url.pathname === "/sw.js") {
    return new Response(SERVICE_WORKER_JS, {
      headers: {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-cache",
        "service-worker-allowed": "/",
        "x-content-type-options": "nosniff",
      },
    });
  }

  // 예전 주소로 들어오거나 이미 공유된 링크를 눌러도 통합된 화면으로 보낸다.
  if (url.pathname === "/history") {
    return redirectResponse("/admin" + url.search);
  }

  if (url.pathname === "/api/stack") {
    return handleStackJsonApi(req, url, blob);
  }
  if (url.pathname === "/api/donation") {
    return handleDonationApi(req, url, blob);
  }
  if (url.pathname === "/api/history") {
    return handleHistoryJsonApi(req, url, blob);
  }

  if (url.pathname === "/admin/maintenance-status") {
    if (!(await checkAuth(req))) return unauthorizedResponse();
    return jsonResponse({ ok: true, on: await getMaintenanceMode(blob) });
  }

  if (url.pathname === "/admin/maintenance" && req.method === "POST") {
    if (!(await checkAuth(req))) return unauthorizedResponse();
    if (!sameOrigin(req, url)) return forbiddenResponse();
    const body = await readJsonBody(req);
    if (!body || typeof body.on !== "boolean") {
      return jsonResponse(
        { ok: false, error: "on(boolean)이 필요합니다." },
        400,
      );
    }
    await setMaintenanceMode(blob, body.on);
    return jsonResponse({ ok: true, on: body.on });
  }

  // 시간 기준 운영에서는 YouTube 연동을 쓰지 않는다.
  // 남아 있는 워커나 Push 알림이 들어오면 로그에서 바로 보이도록 410으로 응답한다.
  if (
    url.pathname === "/youtube-check" ||
    url.pathname.startsWith("/youtube-webhook")
  ) {
    return jsonResponse({
      ok: false,
      error:
        "YouTube 자동 초기화는 사용하지 않습니다. (매일 06:00 초기화로 운영)",
    }, 410);
  }

  return handleNightbotRequest(req, url, blob);
}