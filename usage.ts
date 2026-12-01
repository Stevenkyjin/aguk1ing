// 2026.12.01 Ver. 2.4.33
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// usage.ts — 하루 한도가 있는 서비스 사용량. 관리 화면 "API" 탭과 한도 경고(ops.ts)가 읽는다.
//
//   Vercel             하루 실행(호출) 수   서버가 직접 센다 (추정)              UTC 자정 = 한국 오전 9시
//   Cloudflare Workers 하루 요청 수        CLOUDFLARE_API_TOKEN 이 있으면 실제 값,  UTC 자정 = 한국 오전 9시
//                                          없으면 1분 크론 도착 횟수로 센다 (추정)
//   YouTube Data API   하루 할당량(단위)   방송 시간 알림이 부른 횟수로 센다 (추정)  태평양 자정 = 한국 오후 4·5시
//
// Vercel·YouTube 는 남은 한도를 알려주는 방법이 없어서 직접 센다.
//   - 요청마다 메모리에서 세고, 새로 뜬 워커는 첫 요청에서 바로, 그 뒤로는 30초마다 저장소(ops_usage)에 더한다.
//     (요청마다 쓰면 그 자체가 부담이고, 인스턴스가 내려가면 오래 모아 두었을 때 잃는다)
//   - 워커가 저장하기 전에 꺼지면 마지막 30초 안의 몇 건을 덜 셀 수 있어서 "추정"이다.
//
// 환경 변수 (모두 선택)
//   VERCEL_DAILY_RUNS           Vercel 하루 한도 (기본 100000)
//   VALTOWN_DAILY_RUNS          Val Town 레거시 하루 한도 호환용
//   CLOUDFLARE_API_TOKEN        Cloudflare API 토큰 (권한: Account Analytics 읽기)
//   CLOUDFLARE_ACCOUNT_ID       Cloudflare 계정 ID
//   CLOUDFLARE_DAILY_REQUESTS   Cloudflare Workers 하루 한도 (기본 100000)
//   YOUTUBE_DAILY_QUOTA         YouTube 하루 할당량 (기본 10000)
//
//   GET /admin/api-usage → 세 서비스 사용량
import {
  type BlobStore,
  getAuthenticatedAdminUser,
  jsonResponse,
  unauthorizedResponse,
  withBlobGuard,
} from "./core.ts";
import { getBlobStore } from "./storage.ts";

const USAGE_KEY = "ops_usage"; // { utcDay, runs, worker, ptDay, youtube, updatedAt }
const OLD_RUNS_KEY = "ops_runs"; // 예전 버전이 쓰던 키 (오늘 값 이어받기용)
const flushMs = () => Number(Deno.env.get("RUNS_FLUSH_MS")) || 30_000; // 시험할 때만 줄여 쓴다

const env = (k: string) => (Deno.env.get(k) || "").trim();
export const dailyRunLimit = () =>
  Number(env("VERCEL_DAILY_RUNS")) || Number(env("VALTOWN_DAILY_RUNS")) || 100_000;
const cloudflareLimit = () => Number(env("CLOUDFLARE_DAILY_REQUESTS")) || 100_000;
const youtubeLimit = () => Number(env("YOUTUBE_DAILY_QUOTA")) || 10_000;

export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
// 미국 태평양 시간 날짜 (YouTube 할당량이 이때 초기화된다)
const ptDay = (t = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(t));

type Usage = { utcDay: string; runs: number; worker: number; ptDay: string; youtube: number };

const pending = { runs: 0, worker: 0, youtube: 0 };
let lastFlush = 0; // 0 이면 이 워커의 첫 요청에서 바로 저장한다

// 요청이 들어올 때마다 부른다. 기다릴 필요 없다. (첫 요청과 30초마다 한 번만 저장소에 쓴다)
export async function countRun(): Promise<void> {
  pending.runs++;
  if (Date.now() - lastFlush < flushMs()) return;
  lastFlush = Date.now();
  const add = { ...pending };
  pending.runs = pending.worker = pending.youtube = 0;
  try {
    const blob = await getBlobStore();
    await withBlobGuard(blob, "ops_usage_guard", async () => {
      const cur = await readUsage(blob as BlobStore);
      await blob.setJSON(USAGE_KEY, {
        utcDay: cur.utcDay,
        runs: cur.runs + add.runs,
        worker: cur.worker + add.worker,
        ptDay: cur.ptDay,
        youtube: cur.youtube + add.youtube,
        updatedAt: new Date().toISOString(),
      });
    });
  } catch {
    pending.runs += add.runs; // 다음에 다시 더한다
    pending.worker += add.worker;
    pending.youtube += add.youtube;
  }
}
// Cloudflare 1분 크론이 도착할 때 (Cloudflare 요청 수 추정용)
export function countWorker(): void {
  pending.worker++;
}
// YouTube API 를 부를 때. playlistItems.list · videos.list 는 한 번에 1단위.
export function countYouTube(units = 1): void {
  pending.youtube += units;
}

// 오늘 값. 날짜가 바뀐 항목은 0 부터.
async function readUsage(blob: BlobStore): Promise<Usage> {
  const raw = await blob.getJSON(USAGE_KEY).catch(() => null) as Partial<Usage> | null;
  const u = utcDay(), p = ptDay();
  let runs = raw && raw.utcDay === u ? Number(raw.runs) || 0 : 0;
  if (!raw) {
    const old = await blob.getJSON(OLD_RUNS_KEY).catch(() => null) as { day?: string; count?: number } | null;
    if (old && old.day === u) runs = Number(old.count) || 0;
  }
  return {
    utcDay: u,
    runs,
    worker: raw && raw.utcDay === u ? Number(raw.worker) || 0 : 0,
    ptDay: p,
    youtube: raw && raw.ptDay === p ? Number(raw.youtube) || 0 : 0,
  };
}

export async function readRuns(blob: BlobStore): Promise<number> {
  return (await readUsage(blob)).runs;
}

// YouTube 할당량이 초기화되는 시각(태평양 자정)을 한국 시간으로. 서머타임이면 오후 4시, 아니면 오후 5시.
function youtubeResetText(): string {
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "shortOffset" })
    .formatToParts(new Date()).find((x) => x.type === "timeZoneName")?.value || "GMT-8";
  const utcHour = -Number(off.replace("GMT", "") || -8);
  const kst = (utcHour + 9 + 24) % 24;
  return `매일 ${kst < 12 ? "오전" : "오후"} ${kst % 12 || 12}시`;
}

export type ServiceUsage = {
  used: number;
  limit: number;
  source: "api" | "estimate";
  reset: string;
  note: string;
  enabled?: boolean;
  error?: string;
};

// Cloudflare: 토큰이 있으면 GraphQL 분석 API 로 오늘(UTC) 요청 수를 받아 온다. 1분 동안은 다시 묻지 않는다.
let cfCache: { at: number; value: ServiceUsage } | null = null;
async function cloudflareUsage(estimate: number): Promise<ServiceUsage> {
  const token = env("CLOUDFLARE_API_TOKEN"), account = env("CLOUDFLARE_ACCOUNT_ID");
  const base: ServiceUsage = {
    used: estimate,
    limit: cloudflareLimit(),
    source: "estimate",
    reset: "매일 오전 9시",
    note: "1분 크론이 도착한 횟수로 센 값이에요. CLOUDFLARE_API_TOKEN · CLOUDFLARE_ACCOUNT_ID 를 넣으면 실제 값을 보여 줘요.",
  };
  if (!token || !account) return base;
  const cacheMs = Number(env("CF_CACHE_MS")) || 60_000; // 시험할 때만 줄여 쓴다
  if (cfCache && Date.now() - cfCache.at < cacheMs) return cfCache.value;
  let value: ServiceUsage;
  try {
    const query = `query ($accountTag: string, $start: string, $end: string) {
      viewer { accounts(filter: { accountTag: $accountTag }) {
        workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: $start, datetime_leq: $end }) { sum { requests } }
      } } }`;
    let res: Response;
    try {
      res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          query,
          variables: { accountTag: account, start: `${utcDay()}T00:00:00Z`, end: new Date().toISOString() },
        }),
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      throw new Error("Cloudflare에 연결하지 못했어요.");
    }
    const data = await res.json().catch(() => null) as {
      data?: { viewer?: { accounts?: { workersInvocationsAdaptive?: { sum?: { requests?: number } }[] }[] } };
      errors?: { message?: string }[];
    } | null;
    if (!res.ok || data?.errors?.length) {
      throw new Error(data?.errors?.[0]?.message || `HTTP ${res.status}`);
    }
    const rows = data?.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
    const used = rows.reduce((n, r) => n + (Number(r.sum?.requests) || 0), 0);
    value = { ...base, used, source: "api", note: "Cloudflare에서 받아 온 실제 값이에요. (계정의 모든 Worker 합계)" };
  } catch (err) {
    value = {
      ...base,
      error: `Cloudflare에서 값을 받지 못해 추정값을 보여 줘요: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  cfCache = { at: Date.now(), value };
  return value;
}

export async function apiUsage(
  blob: BlobStore,
): Promise<Record<"vercel" | "valtown" | "cloudflare" | "youtube", ServiceUsage>> {
  const u = await readUsage(blob);
  const vercelUsage: ServiceUsage = {
    used: u.runs,
    limit: dailyRunLimit(),
    source: "estimate",
    reset: "매일 오전 9시",
    note: "Vercel 서버리스 함수가 받은 요청(호출)을 직접 센 값이에요. 방송 화면이 가장 많이 써요.",
  };
  return {
    vercel: vercelUsage,
    valtown: vercelUsage, // 레거시 하위 호환
    cloudflare: await cloudflareUsage(u.worker),
    youtube: {
      used: u.youtube,
      limit: youtubeLimit(),
      source: "estimate",
      reset: youtubeResetText(),
      enabled: !!env("YOUTUBE_API_KEY"),
      note: env("YOUTUBE_API_KEY")
        ? "방송 시간 알림이 부른 횟수로 센 값이에요. 같은 API 키를 다른 곳에서도 쓰면 실제로는 더 많아요."
        : "YOUTUBE_API_KEY 가 없어서 쓰지 않아요.",
    },
  };
}

export async function handleApiUsage(req: Request, blob: BlobStore): Promise<Response> {
  if (!(await getAuthenticatedAdminUser(req))) return unauthorizedResponse();
  return jsonResponse({ ok: true, checkedAt: new Date().toISOString(), ...(await apiUsage(blob)) });
}
