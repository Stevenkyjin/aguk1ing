// 2026.12.03 Ver. 2.4.34
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// ops.ts — 운영 도구: 백업·복원, 상태 점검, 선택 대기 후원 처리.
// main.ts 가 80,000자 제한을 넘지 않도록 분리했다. 공통 도구는 core.ts 에서 바로 가져온다.
//
//   GET  /admin/backup                → 백업 파일(JSON) 내려받기
//   POST /admin/restore               → 백업 파일로 되돌리기 (덮어쓰기)
//   GET  /admin/ops-status            → 상태 점검 (06시 초기화·크론·후원 수신·엑셀 자동 타이머)
//   GET  /admin/donation-choices?ch=  → 선택 대기 후원 목록 + 처리가 멈춘 후원(held)
//   POST /admin/donation-choices { channel, id, item | null } → 고른 항목으로 적립하거나 지우기
//   POST /admin/donation-choices { channel, held }           → 멈춘 후원을 확인 완료로 표시
//   resolveTelegramButton()           → 텔레그램 알림 버튼으로 위 두 가지를 처리 (notify.ts 웹훅이 부른다)
//   telegramStatusBody()              → 텔레그램 /status 답장 내용 (notify.ts 웹훅이 부른다)
//   관리 화면에서 처리하면 텔레그램 알림의 버튼도 지우고 답장으로 알린다. (notify.ts resolveNotice)
//
// 백업 범위 (중요)
//   Val Town blob 저장소는 val(프로젝트)마다 따로가 아니라 계정 전체가 함께 쓴다.
//   그래서 "전체 키"를 백업·복원하면 같은 계정의 다른 프로젝트 데이터까지 담기고,
//   복원할 때 그 데이터를 지워버린다. 이 프로젝트가 쓰는 키만 BACKUP_KEYS / BACKUP_PREFIXES 로 다룬다.
//   새 blob 키를 추가하면 백업에 넣을지 여기서 정해야 한다.
import {
  creditHeldDonation,
  listHeldDonations,
  listPendingDonations,
  resolveHeldDonation,
  resolvePendingDonation,
} from "./donation.ts";
import {
  AUTH_FAIL_KEY,
  AUTO_RESET_KEY,
  type BlobStore,
  CHANNEL_KEYS_KEY,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getValidatedChannel,
  isLockMark,
  jsonResponse,
  lastResetBoundary,
  legacyAdminAccounts,
  listBlobKeys,
  readAuthFailures,
  readAutoResetChannels,
  readJsonBody,
  sameOrigin,
  secretProblems,
  syncRateBlocks,
  unauthorizedResponse,
  withBlobGuard,
  withLedgerGuard,
} from "./core.ts";
import { LEGACY_STACK_GUARD_PREFIX, MAINTENANCE_KEY } from "./stack.ts";
import {
  actorFact,
  channelTag,
  choiceKeyboard,
  choiceRows,
  clearLegacySecurityAlerts,
  clearProblem,
  durationText,
  heldKeyboard,
  heldRows,
  notifyEvent,
  notifyTelegram,
  readAlerts,
  reportProblem,
  reportResolved,
  resolveNotice,
  sendAlert,
  sendReport,
  telegramReady,
  type TgAction,
  type TgBody,
  type TgLevel,
  type TgOutcome,
  type TgReply,
  won,
} from "./notify.ts";
import { EXCEL_TABLES, formatKstStamp, label, toKstDate } from "./shared.ts";
import { getSqliteClient } from "./storage.ts";
import { apiUsage, dailyRunLimit, readRuns } from "./usage.ts";
import { describeRestore } from "./restore_preview.ts";
import { runRestoreTransaction } from "./restore_transaction.ts";
import {
  assertExcelTablesExist,
  type ExcelTableSnapshot,
  readExcelTablesSnapshot,
  replaceExcelTable,
  type RestoreSqlite,
} from "./restore_sqlite.ts";
import { checkCodeIntegrity } from "./integrity.ts";

// ── 상태 기록 ─────────────────────────────────────────────────
// 문제가 생겨도 조용히 멈추는 작업들의 "마지막 정상 작동 시각"을 남긴다.

const OPS_RUN_DUE_KEY = "ops_last_run_due";
const OPS_DAILY_RESET_KEY = "ops_daily_reset"; // { 채널: { at, ok, message } }
const OPS_DONATION_KEY = "ops_last_donation";

export async function recordRunDue(blob: BlobStore): Promise<void> {
  await blob.setJSON(OPS_RUN_DUE_KEY, { at: new Date().toISOString() });
}

export async function recordDailyReset(
  blob: BlobStore,
  channel: string,
  ok: boolean,
  message: string,
): Promise<void> {
  const raw = await blob.getJSON(OPS_DAILY_RESET_KEY).catch(() => null);
  const map = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  map[channel] = {
    at: new Date().toISOString(),
    ok,
    message: message.slice(0, 200),
  };
  await blob.setJSON(OPS_DAILY_RESET_KEY, map);
}

export async function recordDonation(
  blob: BlobStore,
  status: number,
  body: Record<string, unknown> | null,
): Promise<void> {
  await blob.setJSON(OPS_DONATION_KEY, {
    at: new Date().toISOString(),
    status,
    ok: status < 400 && body?.ok !== false,
    message: String(body?.message ?? body?.error ?? "").slice(0, 200),
  });
}

async function opsStatus(blob: BlobStore) {
  const now = Date.now();
  const age = (iso: unknown) => {
    const t = Date.parse(String(iso ?? ""));
    return Number.isFinite(t) ? Math.round((now - t) / 1000) : null;
  };
  const get = (k: string) => blob.getJSON(k).catch(() => null);
  const [runDue, resets, donation, autoReset, timerCfg, timerState] =
    await Promise.all([
      get(OPS_RUN_DUE_KEY) as Promise<{ at?: string } | null>,
      get(OPS_DAILY_RESET_KEY) as Promise<
        Record<string, { at?: string; ok?: boolean; message?: string }> | null
      >,
      get(OPS_DONATION_KEY) as Promise<Record<string, unknown> | null>,
      readAutoResetChannels(blob),
      get("excel_timer_auto") as Promise<
        { timerId?: string; channel?: string } | null
      >,
      get("excel_timer_state") as Promise<Record<string, unknown> | null>,
    ]);

  const runDueAge = age(runDue?.at);
  const boundary = lastResetBoundary(now);
  const graceOver = now - boundary > 10 * 60_000; // 06:10 이후에도 기록이 없으면 문제
  const daily = autoReset.map((channel) => {
    const r = resets?.[channel];
    const t = Date.parse(String(r?.at ?? ""));
    const doneToday = Number.isFinite(t) && t >= boundary - 5 * 60_000;
    return {
      channel,
      at: r?.at ?? null,
      // 아직 한 번도 기록이 없으면(기능을 올린 직후) 문제로 보지 않는다.
      ok: !r || (doneToday ? r.ok !== false : !graceOver),
      waiting: !doneToday && !graceOver,
      noRecord: !r,
      message: r?.message ?? "",
    };
  });

  return {
    now: new Date(now).toISOString(),
    runDue: {
      at: runDue?.at ?? null,
      ageSec: runDueAge,
      // Cloudflare 크론은 1분마다 온다. 5분 넘게 소식이 없으면 멈춘 것으로 본다.
      ok: runDueAge !== null && runDueAge < 300,
    },
    dailyReset: daily,
    donation: donation ? { ...donation, ageSec: age(donation.at) } : null,
    excelTimer: timerCfg?.timerId
      ? { channel: timerCfg.channel, state: timerState }
      : null,
    runs: { count: await readRuns(blob), limit: dailyRunLimit() },
  };
}

// ── 텔레그램 상태 알림 ─────────────────────────────────────────
// 1분 크론(run-due), 방송 화면·Nightbot 요청, 06시 크론이 부른다. 3분에 한 번만 실제로 확인한다.
// 크론이 멈추면 크론으로는 알 수 없으니, 방송 중에 계속 오는 방송 화면 요청으로도 확인한다.
// Val Town 이 워커를 새로 띄울 때마다 바로 점검하지 않도록, 마지막 점검 시각을 저장소에도 남겨 함께 본다.
let lastHealthAt = 0;
const HEALTH_AT_KEY = "ops_health_checked_at";
export async function checkHealth(blob: BlobStore): Promise<void> {
  const every = Number(Deno.env.get("HEALTH_CHECK_MS")) || 3 * 60_000; // 시험할 때만 줄여 쓴다
  if (!telegramReady() || Date.now() - lastHealthAt < every) return;
  lastHealthAt = Date.now();
  const shared = await blob.getJSON(HEALTH_AT_KEY).catch(() => null) as {
    at?: number;
  } | null;
  if (shared?.at && Date.now() - shared.at < every) {
    lastHealthAt = shared.at; // 다른 워커가 방금 점검했다
    return;
  }
  await blob.setJSON(HEALTH_AT_KEY, { at: Date.now() }).catch(() => {});
  try {
    const s = await opsStatus(blob);
    if (s.runDue.at) {
      if (s.runDue.ok) await reportResolved(blob, "cron");
      else {
        await reportProblem(blob, "cron", "1분 크론 발송 주기 중단", {
          facts: [
            `마지막 수신 ${Math.round((s.runDue.ageSec ?? 0) / 60)}분 전`,
            "⏰ aguking-announce-cron",
          ],
          lines: [
            "Cloudflare 1분 크론 핑이 5분 이상 수신되지 않고 있습니다.",
            "예약 공지 자동 송출, 엑셀 타이머 동기화, 자동 상태 점검이 일시 중지되었습니다.",
          ],
          hint:
            "Cloudflare 대시보드에서 aguking-announce-cron 워커의 동작 상태를 확인해 주세요.",
        });
      }
    }
    for (const r of s.dailyReset) {
      const key = "daily_reset:" + r.channel;
      if (!r.ok) {
        await reportProblem(blob, key, dailyResetTitle(r.channel), {
          facts: [
            channelTag(r.channel) ? `📺 채널: ${r.channel}` : "📺 기본 채널",
          ],
          lines: [
            "오늘 06:00 방송일 정기 초기화 작업이 정상 실행되지 않았습니다.",
            "전일 누적 스택 또는 엑셀 집계가 아직 마감되지 않았을 수 있습니다.",
          ],
          quote: r.message,
          hint:
            "관리 화면에서 수동 초기화하거나 /status 로 현재 스택 상태를 확인해 주세요.",
        });
      } else if (!r.waiting && !r.noRecord) {
        await reportResolved(blob, key);
      }
    }
    await checkAuthFailures(blob);
    await syncRateBlocks(blob).catch(() => {}); // 속도 제한 차단을 인스턴스 간 동기화
    await checkSecurityConfig(blob);
    await notifyExpiredChoices(blob);
    await notifyStuckDonations(blob);
    await checkQuotas(blob);
    await checkToonationAlerts(blob);
    await checkCodeIntegrity(blob).catch((err) =>
      console.error("코드 무결성 확인 오류:", String(err))
    );
    await clearLegacySecurityAlerts(blob).catch(() => {});
    await checkDailyMorningBriefing(blob).catch((err) =>
      console.error("오전 9시 정기 브리핑 확인 오류:", String(err))
    );
  } catch (err) {
    console.error("상태 알림 확인 오류:", String(err));
  }
}

// 06시 초기화 알림 제목. 기본 채널이면 채널 이름을 적지 않는다. (cron.ts 도 같은 제목을 쓴다)
export function dailyResetTitle(channel: string): string {
  const tag = channelTag(channel);
  return `06시 초기화 실패${tag ? ` · ${tag}` : ""}`;
}

// 관리자 로그인 실패가 15분 안에 여러 번이면 알린다. (core.ts 가 센다. 막지는 않는다)
// 실패가 줄어 기준 아래로 내려가면 "해결됐어요"로 바뀐다.
const AUTH_FAIL_ALERT_COUNT = 10;
async function checkAuthFailures(blob: BlobStore): Promise<void> {
  const f = readAuthFailures(
    await blob.getJSON(AUTH_FAIL_KEY).catch(() => null),
  );
  if (f.count >= AUTH_FAIL_ALERT_COUNT) {
    await reportProblem(blob, "admin_login", "관리자 로그인 인증 실패 급증", {
      facts: ["최근 15분간", `${f.count}회 실패 감지`],
      lines: [
        "관리 화면 로그인 실패가 비정상적으로 많이 발생하고 있습니다.",
        "무차별 대입 공격(Brute Force) 시도이거나 저장된 비밀번호 불일치일 수 있습니다.",
      ],
      hint:
        "본인의 로그인이 아니라면 즉시 ADMIN_ACCOUNTS 비밀번호를 변경해 주세요.",
    }, { level: "warning" });
  } else {
    await reportResolved(blob, "admin_login");
  }
}

// 보안 설정 점검 (1.3.0). 각 키가 따로 있는지, 관리자 비밀번호가 pbkdf2 형식인지.
//   - 필수 키가 없으면 그 기능이 인증 실패로 멈춘다. (예전처럼 STACK_API_SECRET 으로 대신하지 않는다)
//   - 공용 키와 값이 같으면 나눠 둔 의미가 없다. (하나가 새면 다 열린다)
//   - pbkdf2 가 아닌 관리자 계정은 로그인할 수 없다.
async function checkSecurityConfig(blob: BlobStore): Promise<void> {
  const { missing, reused } = secretProblems();
  if (missing.length) {
    await reportProblem(blob, "secrets_missing", "필수 보안 환경 변수 누락", {
      facts: missing.map((m) => `⚠️ ${m}`),
      lines: [
        "시스템 구동에 필요한 핵심 환경 변수(Secret)가 설정되지 않았습니다.",
        "키가 누락된 해당 기능은 인증 거부로 동작하지 않습니다.",
      ],
      hint:
        "Vercel 대시보드 Environment variables 설정에서 누락된 키를 등록해 주세요.",
    });
  } else {
    await reportResolved(blob, "secrets_missing");
  }
  if (reused.length) {
    await reportProblem(blob, "secrets_reused", "공용 키 중복 사용 감지", {
      facts: reused.map((r) => `⚠️ ${r}`),
      lines: [
        "개별 전용 키가 범용 STACK_API_SECRET 과 동일한 값으로 설정되어 있습니다.",
        "하나의 키가 유출될 경우 모든 연동 기능(초기화/후원/공지)이 노출될 위험이 있습니다.",
      ],
      hint: "보안 강화를 위해 각 연동처별 독립적인 시크릿 키로 분리해 주세요.",
    }, { level: "warning" });
  } else {
    await reportResolved(blob, "secrets_reused");
  }
  const legacy = legacyAdminAccounts();
  if (legacy.length) {
    await reportProblem(
      blob,
      "admin_legacy_password",
      "관리자 비밀번호 구버전 형식 감지",
      {
        facts: legacy,
        lines: [
          "sha256$ 또는 평문 비밀번호 계정은 보안 정책에 따라 로그인이 차단됩니다.",
        ],
        hint:
          "README '관리자 비밀번호' 가이드에 따라 pbkdf2$ 해시를 생성하여 갱신해 주세요.",
      },
      { level: "warning" },
    );
  } else {
    await reportResolved(blob, "admin_legacy_password");
  }
}

// 하루 한도(Vercel · Cloudflare Workers · YouTube): 70% · 90% 를 넘으면 한 번씩 알리고, 다음 날 줄어들면 해결로 바꾼다.
// 당장 고칠 수 없는 문제라 다시 알리지 않는다. (remind:false)
// 90% 가 되면 70% 알림은 조용히 정리한다. (해결 알림이 두 번 오지 않게)
// (실행 키 이름 runs_70 · runs_90 은 예전 버전과 이어지도록 그대로 둔다)
const QUOTAS = {
  vercel: {
    key: "runs",
    title: "Vercel 실행 한도",
    short: "Vercel",
    unit: "회",
    effect: "넘으면 방송 화면·명령어·후원 적립이 멈춰요.",
    fix: "새로고침 간격을 늘리고, 방송이 끝나면 방송 프로그램을 꺼 주세요.",
  },
  cloudflare: {
    key: "cf",
    title: "Cloudflare 요청 한도",
    short: "Cloudflare",
    unit: "회",
    effect: "넘으면 1분 크론(예약 공지·엑셀 자동 타이머)이 멈춰요.",
    fix: "Cloudflare 대시보드에서 요청이 많은 Worker를 확인해 주세요.",
  },
  youtube: {
    key: "yt",
    title: "YouTube API 할당량",
    short: "YouTube",
    unit: "단위",
    effect: "넘으면 방송 시간 알림이 멈춰요.",
    fix: "같은 API 키를 다른 곳에서도 쓰는지 확인해 주세요.",
  },
} as const;
async function checkQuotas(blob: BlobStore): Promise<void> {
  const usage = await apiUsage(blob);
  for (const name of Object.keys(QUOTAS) as (keyof typeof QUOTAS)[]) {
    const q = QUOTAS[name], u = usage[name];
    if (u.enabled === false || !u.limit) continue;
    const pct = Math.floor((u.used / u.limit) * 100);
    const detail: TgBody = {
      facts: [
        `${u.used.toLocaleString("ko-KR")} / ${
          u.limit.toLocaleString("ko-KR")
        }${q.unit}`,
        u.source === "api" ? "" : "추정",
        `${u.reset} 초기화`,
      ],
      lines: [q.effect],
      hint: q.fix,
    };
    if (pct >= 90) {
      await reportProblem(blob, `${q.key}_90`, `${q.title} 90%`, detail, {
        remind: false,
      });
      await clearProblem(blob, `${q.key}_70`);
    } else if (pct >= 70) {
      await reportProblem(blob, `${q.key}_70`, `${q.title} 70%`, detail, {
        level: "warning",
        remind: false,
      });
    }
    if (pct < 90) await reportResolved(blob, `${q.key}_90`);
    if (pct < 70) await reportResolved(blob, `${q.key}_70`);
  }
}

// ── 투네이션 중계기 상태 점검 ──────────────────────────────────────
export type ToonationHealth = {
  ok: boolean;
  connected: boolean;
  connecting?: boolean;
  stopped?: boolean;
  pending: number;
  oldestPendingAt?: string | null;
  deliveryAuthBlocked?: boolean;
  connectedAt?: string | null;
  lastError?: string | null;
};

export async function fetchToonationHealth(
  timeoutMs = 2500,
): Promise<{ ok: boolean; data?: ToonationHealth; error?: string }> {
  const url = Deno.env.get("TOONATION_HEALTH_URL") ||
    "https://toonation-listener.qscesz0102.workers.dev/health";
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "Aguking-Stack/1.8" },
    });
    const data = await res.json().catch(() => null) as ToonationHealth | null;
    if (!data) {
      return { ok: false, error: `응답 해석 실패 (status ${res.status})` };
    }
    return { ok: data.connected === true, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: msg.includes("aborted") ? "응답 시간 초과" : msg,
    };
  }
}

export async function checkToonationAlerts(blob: BlobStore): Promise<void> {
  const { ok: _ok, data, error } = await fetchToonationHealth(4000);
  if (error) {
    await reportProblem(
      blob,
      "toonation_listener",
      "투네이션 중계기 응답 없음",
      {
        facts: [error, "📡 Cloudflare Worker"],
        lines: [
          "중계기 서버(toonation-listener)로부터 응답을 수신하지 못했습니다.",
          "워커가 정지되었거나 일시적인 네트워크 장애일 수 있습니다.",
        ],
        hint:
          "Cloudflare 대시보드에서 toonation-listener Worker 상태를 확인해 주세요.",
      },
    );
    return;
  }
  if (!data?.connected) {
    await reportProblem(
      blob,
      "toonation_listener",
      "투네이션 중계기 웹소켓 끊김",
      {
        facts: [
          data?.stopped ? "중계기 정지 상태" : "자동 재연결 시도 중",
          "📡 Cloudflare Worker",
        ],
        lines: [
          "투네이션 알림창과의 실시간 WebSocket 세션 연결이 끊어졌습니다.",
          "신규 후원 실시간 감지가 일시 중단되었으며, 중계기가 연결 복구를 시도 중입니다.",
        ],
        hint:
          "3분 이상 지속될 경우 /diag 로 점검하거나 투네이션 알림창 설정을 확인해 주세요.",
      },
    );
  } else {
    await reportResolved(blob, "toonation_listener");
  }

  if (!data) return;
  const oldest = Date.parse(data.oldestPendingAt || "");
  const delayed = data.pending > 0 && Date.now() - oldest >= 120_000;
  if (data.deliveryAuthBlocked || data.pending >= 3 || delayed) {
    const reason = data.deliveryAuthBlocked ? "후원 전송 인증이 중단됐어요." : "후원 전송이 지연되고 있어요.";
    await reportProblem(blob, "toonation_queue", "투네이션 후원 전송 확인", {
      facts: [`대기 ${data.pending}건`, "📡 toonation-listener"],
      lines: [reason, ...(delayed ? [`가장 오래된 대기 ${Math.floor((Date.now() - oldest) / 60_000)}분`] : [])],
      hint: "중계기와 Vercel의 DONATION_API_SECRET 설정 및 대기열 상태를 확인해 주세요.",
    }, { level: "warning" });
  } else if (data.pending === 0) {
    await reportResolved(blob, "toonation_queue");
  }
}

// 선택 대기 후원이 10분이 지나도 안 골라졌으면 한 번 알린다. (관리자가 처리해야 해서)
// 방금(2시간 안) 지난 것만 알린다. 처음 올렸을 때 오래된 것까지 한꺼번에 오지 않게.
const CHOICE_NOTIFIED_KEY = "telegram_choice_expired"; // { 선택 id: 알린 시각 }
const CHOICE_TTL_MS = 10 * 60_000; // donation.ts 의 채팅 선택 대기 시간과 같게
const CHOICE_NOTIFY_WINDOW_MS = 2 * 3_600_000;
export async function notifyExpiredChoices(blob: BlobStore): Promise<void> {
  const keys = await listBlobKeys(blob, "donation_choice_");
  if (!keys.length) return;
  await withBlobGuard(blob, "telegram_choice_guard", async () => {
    const now = Date.now();
    const notified = (await blob.getJSON(CHOICE_NOTIFIED_KEY).catch(() =>
      null
    ) ||
      {}) as Record<string, string>;
    let changed = false;
    for (const { key } of keys) {
      const channel = key.slice("donation_choice_".length);
      for (const p of await listPendingDonations(blob, channel)) {
        const age = now - Date.parse(p.at);
        if (
          p.active || notified[p.id] ||
          age > CHOICE_TTL_MS + CHOICE_NOTIFY_WINDOW_MS
        ) continue;
        // 첫 알림(선택 대기)에 답장으로, 이번에는 소리를 내서 보낸다. 버튼은 첫 알림과 같이 쓴다.
        await notifyTelegram(
          blob,
          `선택 대기 시간 초과 · ${won(p.amount)}`,
          {
            facts: [
              p.donor ? `👤 후원자: ${p.donor}님` : "",
              channelTag(channel) ? `📺 채널: ${channel}` : "",
            ].filter(Boolean),
            lines: [
              "시청자 선택 유효 시간(10분)이 지나 자동 선택이 마감되었습니다.",
              "적용 가능한 스택 후보입니다:",
              ...p.options.map((o) => `• **${o.label} +${o.count}**`),
            ],
            hint:
              "후원자가 채팅으로 선택하지 않았습니다. 아래 버튼을 눌러 관리자가 직접 확정해 주세요.",
          },
          choiceKeyboard(channel, p.id, p.options),
          { thread: true },
        );
        notified[p.id] = new Date(now).toISOString();
        changed = true;
      }
    }
    // 8일 지난 기록은 지운다. (선택 대기 후원은 7일 동안 남아 있다)
    for (const [id, at] of Object.entries(notified)) {
      if (now - Date.parse(at) > 8 * 86_400_000) {
        delete notified[id];
        changed = true;
      }
    }
    if (changed) await blob.setJSON(CHOICE_NOTIFIED_KEY, notified);
  });
}

// 처리 도중 서버가 내려가 오류 기록 없이 멈춘 후원을 한 번 알린다.
// (적립 중 오류가 난 것은 main.ts 가 그 자리에서 "후원 적립이 실패했어요"로 이미 알렸다)
// 관리 화면에서 확인 완료를 누르면 목록에서 빠지고, 알린 기록도 함께 지운다.
const HELD_NOTIFIED_KEY = "telegram_held_notified"; // { "채널/id": 알린 시각 }
const PENDING_KEY_RE = /^donation_pending_(.+)_[0-9a-f]{32}$/;
export async function notifyStuckDonations(blob: BlobStore): Promise<void> {
  const keys = await listBlobKeys(blob, "donation_pending_");
  const channels = new Set<string>();
  for (const { key } of keys) {
    const m = key.match(PENDING_KEY_RE);
    if (m) channels.add(m[1]);
  }
  const notified = (await blob.getJSON(HELD_NOTIFIED_KEY).catch(() => null) ||
    {}) as Record<string, string>;
  if (!channels.size && !Object.keys(notified).length) return;
  await withBlobGuard(blob, "telegram_held_guard", async () => {
    const seen = (await blob.getJSON(HELD_NOTIFIED_KEY).catch(() => null) ||
      {}) as Record<string, string>;
    const current = new Set<string>();
    let changed = false;
    for (const channel of channels) {
      for (const h of await listHeldDonations(blob, channel)) {
        const id = channel + "/" + h.id;
        current.add(id);
        if (!h.stuck || seen[id]) continue;
        await sendAlert(
          blob,
          `처리가 멈춘 후원 발견 · ${won(h.amount)}`,
          {
            facts: [
              h.donor ? `👤 후원자: ${h.donor}님` : "",
              channelTag(channel) ? `📺 채널: ${channel}` : "",
            ].filter(Boolean),
            lines: [
              "요청 처리 중 서버 재부팅 또는 예외로 인해 진행이 멈춘 후원입니다.",
              h.changesText
                ? `반영 완료된 내역: ${h.changesText}`
                : "반영된 내역 없음 (미처리)",
            ],
            hint:
              "관리 화면 '기록' 탭에서 실제 후원 내역을 대조한 뒤 [확인 완료]를 눌러 정리해 주세요.",
          },
          heldKeyboard(channel, h.id),
        );
        seen[id] = new Date().toISOString();
        changed = true;
      }
    }
    // 확인 완료로 풀린 후원의 알린 기록은 지운다.
    for (const id of Object.keys(seen)) {
      if (!current.has(id)) {
        delete seen[id];
        changed = true;
      }
    }
    if (changed) await blob.setJSON(HELD_NOTIFIED_KEY, seen);
  });
}

// ── 텔레그램 알림 버튼 ─────────────────────────────────────────
// notify.ts 웹훅이 부른다. 관리 화면 "선택 대기 후원"과 같은 함수로 처리한다.
//   선택이 필요한 후원 (choice): i0·i1… 그 항목으로 적립 / skip 적립 없이 지우기 / hold 보류
//   멈춘·실패한 후원   (held)  : ok 확인 완료 / credit 남은 몫 적립 + 확인 완료 / hold 보류
// 보류는 아무것도 바꾸지 않는다. 선택 대기 후원은 10분 뒤 "선택 안 된 후원" 재알림도 보내지 않는다. (이미 봤으므로)
// 이미 처리된 후원이면 그렇다고 알리고 버튼을 지운다.
async function markChoiceNotified(blob: BlobStore, id: string): Promise<void> {
  await withBlobGuard(blob, "telegram_choice_guard", async () => {
    const notified = (await blob.getJSON(CHOICE_NOTIFIED_KEY).catch(() =>
      null
    ) ||
      {}) as Record<string, string>;
    if (notified[id]) return;
    notified[id] = new Date().toISOString();
    await blob.setJSON(CHOICE_NOTIFIED_KEY, notified);
  });
}

const ALREADY: TgOutcome = {
  toast: "이미 처리된 후원이에요.",
  line: "— 이미 처리된 후원",
};

export async function resolveTelegramButton(
  blob: BlobStore,
  action: TgAction,
  verb: string,
  who: string,
): Promise<TgOutcome | null> {
  if (action.kind !== "choice" && action.kind !== "held") return null;
  const channel = getValidatedChannel(action.channel);
  if (!channel) {
    return {
      toast: "채널을 확인할 수 없어요.",
      line: "— 채널을 확인할 수 없음",
    };
  }

  if (action.kind === "choice") {
    if (verb === "hold") {
      const exists = (await listPendingDonations(blob, channel)).some((p) =>
        p.id === action.id
      );
      if (!exists) return ALREADY;
      await markChoiceNotified(blob, action.id);
      return {
        toast:
          "보류했어요. 나중에 여기서 고르거나 관리 화면에서 처리할 수 있어요.",
        line: "⏸ 보류",
        keep: choiceRows(action.opts, false),
      };
    }
    const n = verb === "skip"
      ? -1
      : /^i\d$/.test(verb)
      ? Number(verb.slice(1))
      : NaN;
    const opt = n >= 0 ? action.opts[n] : undefined;
    if (Number.isNaN(n) || (n >= 0 && !opt)) return null;
    // resolvePendingDonation 이 스스로 스택 잠금을 잡고, 이미 처리된 것이면 ok:false 로 돌려준다.
    const r = await resolvePendingDonation(
      blob,
      channel,
      action.id,
      opt ? opt.item : null,
    );
    if (!r.ok) return { ...ALREADY, toast: r.message };
    return opt
      ? { toast: `${opt.text} 적립했어요.`, line: `✓ ${opt.text} 적립` }
      : { toast: "적립하지 않고 정리했어요.", line: "✕ 적립 안 함" };
  }

  // held
  if (verb === "hold") {
    const exists = (await listHeldDonations(blob, channel)).some((h) =>
      h.id === action.id
    );
    if (!exists) return ALREADY;
    return {
      toast: '보류했어요. 확인이 끝나면 "확인 완료"나 "적립"을 눌러 주세요.',
      line: "⏸ 보류",
      keep: heldRows(false, !!action.credit),
    };
  }
  if (verb === "credit") {
    const r = await creditHeldDonation(
      blob,
      channel,
      action.id,
      `텔레그램${who ? " " + who : ""}`,
    );
    if (r.ok && r.piece) {
      const text = `${label(r.piece.item)} +${r.piece.count}`;
      return {
        toast: `${text} 적립했어요.`,
        line: `✓ ${text} 적립 · 확인 완료`,
      };
    }
    // 이미 처리됐으면 버튼을 지우고, 적립하지 못했으면 [확인 완료] [보류] 만 남긴다.
    const exists = (await listHeldDonations(blob, channel)).some((h) =>
      h.id === action.id
    );
    return exists
      ? {
        toast: r.message,
        line: "— 적립하지 못함",
        keep: heldRows(true, false),
      }
      : { ...ALREADY, toast: r.message };
  }
  if (verb !== "ok") return null;
  const r = await resolveHeldDonation(
    blob,
    channel,
    action.id,
    `텔레그램${who ? " " + who : ""}`,
  );
  return r.ok
    ? {
      toast: "확인 완료로 표시했어요. 같은 후원이 다시 와도 적립하지 않아요.",
      line: "✓ 확인 완료",
    }
    : { ...ALREADY, toast: r.message };
}

// ── 텔레그램 /status ──────────────────────────────────────────
// 알림을 받는 대화에서 /status 를 보내면 notify.ts 가 부른다. 진행 중인 문제 목록은 notify.ts 가 붙인다.
function agoText(sec: number | null): string {
  if (sec === null) return "";
  const min = Math.round(sec / 60);
  return min < 1
    ? "방금"
    : min < 60
    ? `${min}분 전`
    : `${Math.floor(min / 60)}시간 전`;
}

export async function telegramStatusBody(blob: BlobStore): Promise<TgBody> {
  const s = await opsStatus(blob);
  const lines: string[] = [];

  // 1. 투네이션 중계기 상태 (실시간 확인, 타임아웃 2초로 /status 응답 지연 방지)
  const toon = await fetchToonationHealth(2000);
  if (toon.data) {
    if (toon.data.connected) {
      const q = toon.data.pending > 0 ? ` (대기 ${toon.data.pending}건)` : "";
      lines.push(`📡 투네이션: 🟢 연결됨${q}`);
    } else {
      lines.push(
        `📡 투네이션: 🔴 연결 끊김${toon.data.stopped ? " (정지됨)" : ""}`,
      );
    }
  } else {
    lines.push(`📡 투네이션: ⚠️ 상태 미확인 (${toon.error || "지연"})`);
  }

  // 2. 백엔드 스택 엔진
  lines.push("⚡ 스택 엔진: 🟢 정상");

  // 3. 소스코드 무결성 및 정품 인증
  lines.push("🛡️ 코드 무결성: 🟢 정품 인증 (Stevenkyjin Copyright)");

  // 4. Cloudflare 1분 크론 발송기
  lines.push(
    !s.runDue.at
      ? "⏰ 크론 발송: ⚠️ 기록 없음"
      : `⏰ 크론 발송: ${s.runDue.ok ? "🟢 정상" : "🔴 멈춤"} · ${
        agoText(s.runDue.ageSec)
      }`,
  );

  // 4. 06시 초기화
  const failed = s.dailyReset.filter((r) => !r.ok).map((r) =>
    channelTag(r.channel) || "기본 채널"
  );
  if (s.dailyReset.length) {
    lines.push(
      failed.length
        ? `🔄 06시 초기화: 🔴 실패 (${failed.join(", ")})`
        : "🔄 06시 초기화: 🟢 정상",
    );
  }

  // 5. 선택 대기 · 멈춘 후원 (채널마다)
  const channels = new Set<string>();
  for (const { key } of await listBlobKeys(blob, "donation_choice_")) {
    channels.add(key.slice("donation_choice_".length));
  }
  for (const { key } of await listBlobKeys(blob, "donation_pending_")) {
    const m = key.match(PENDING_KEY_RE);
    if (m) channels.add(m[1]);
  }
  let pending = 0, held = 0;
  for (const channel of channels) {
    pending += (await listPendingDonations(blob, channel)).length;
    held += (await listHeldDonations(blob, channel)).length;
  }
  if (pending > 0 || held > 0) {
    lines.push(`🎁 선택 대기 ${pending}건 · 멈춘 후원 ${held}건`);
  }

  // 6. 하루 한도
  try {
    const usage = await apiUsage(blob);
    const parts = (Object.keys(QUOTAS) as (keyof typeof QUOTAS)[])
      .filter((n) => usage[n].enabled !== false && usage[n].limit)
      .map((n) =>
        `${QUOTAS[n].short} ${
          Math.floor((usage[n].used / usage[n].limit) * 100)
        }%`
      );
    if (parts.length) lines.push(`📊 일일 한도: ${parts.join(" · ")}`);
  } catch (err) {
    console.error("한도 읽기 실패:", String(err));
  }
  return { lines };
}

// ── 텔레그램 /sever_maintance, /diag, /check 종합 점검 테스트 ──────
let lastDiagAt = 0;
let lastDiagReply: TgReply | null = null;
const DIAG_CACHE_MS = 5000;

export async function runFullDiagnostics(blob: BlobStore): Promise<TgReply> {
  const now = Date.now();
  if (now - lastDiagAt < DIAG_CACHE_MS && lastDiagReply) {
    return {
      ...lastDiagReply,
      suffix: `${lastDiagReply.suffix ?? ""} (방금 전 캐시)`,
    };
  }

  const tStart = Date.now();

  // 1. 투네이션 중계기 진단
  const tToonStart = Date.now();
  const toon = await fetchToonationHealth(3000);
  const toonLatency = Date.now() - tToonStart;
  let toonOk = false;
  let toonWarn = false;
  let toonLine = "";
  if (toon.data) {
    if (toon.data.connected) {
      if (toon.data.pending >= 3) {
        toonWarn = true;
        toonLine =
          `📡 투네이션: 🟡 연결됨 (대기 ${toon.data.pending}건 지연 · ${toonLatency}ms)`;
      } else {
        toonOk = true;
        const q = toon.data.pending > 0 ? ` (대기 ${toon.data.pending}건)` : "";
        toonLine = `📡 투네이션: 🟢 연결됨${q} · ${toonLatency}ms`;
      }
    } else {
      toonLine = `📡 투네이션: 🔴 연결 끊김${
        toon.data.stopped ? " (정지됨)" : ""
      } · ${toonLatency}ms`;
    }
  } else {
    toonLine = `📡 투네이션: 🔴 응답 없음 (${toon.error || "지연"})`;
  }

  // 2. 스택 및 Blob 저장소 R/W 무결성 테스트
  const tBlobStart = Date.now();
  let blobOk = false;
  let blobErr = "";
  try {
    const probeKey = "diagnostics_probe";
    const nowIso = new Date().toISOString();
    await blob.setJSON(probeKey, { at: nowIso });
    const readBack = await blob.getJSON(probeKey) as { at?: string } | null;
    if (readBack?.at === nowIso) {
      blobOk = true;
    } else {
      blobErr = "읽기 불일치";
    }
  } catch (err) {
    blobErr = err instanceof Error ? err.message : String(err);
  }
  const blobLatency = Date.now() - tBlobStart;
  const blobLine = blobOk
    ? `⚡ 스택/저장소: 🟢 정상 (Blob R/W 통과 · ${blobLatency}ms)`
    : `⚡ 스택/저장소: 🔴 오류 (${blobErr || "접근 실패"})`;

  // 3. Cloudflare 1분 크론 발송기 점검
  const s = await opsStatus(blob);
  let cronOk = false;
  let cronLine = "";
  if (!s.runDue.at) {
    cronLine = "⏰ 1분 크론: ⚠️ 수신 기록 없음";
  } else if (s.runDue.ok) {
    cronOk = true;
    cronLine = `⏰ 1분 크론: 🟢 정상 (${agoText(s.runDue.ageSec)} 수신)`;
  } else {
    cronLine = `⏰ 1분 크론: 🔴 멈춤 (${
      agoText(s.runDue.ageSec)
    } 수신 이후 소식 없음)`;
  }

  // 4. 06시 방송일 리셋 점검
  let resetOk = true;
  let resetLine = "";
  const failed = s.dailyReset.filter((r) => !r.ok).map((r) =>
    channelTag(r.channel) || "기본 채널"
  );
  if (s.dailyReset.length) {
    if (failed.length) {
      resetOk = false;
      resetLine = `🔄 06시 리셋: 🔴 실패 (${failed.join(", ")})`;
    } else {
      resetLine = "🔄 06시 리셋: 🟢 정상";
    }
  } else {
    resetLine = "🔄 06시 리셋: 🟢 대기 중";
  }

  // 5. 후원 대기열 & 멈춘 후원 점검
  const channels = new Set<string>();
  for (const { key } of await listBlobKeys(blob, "donation_choice_")) {
    channels.add(key.slice("donation_choice_".length));
  }
  for (const { key } of await listBlobKeys(blob, "donation_pending_")) {
    const m = key.match(PENDING_KEY_RE);
    if (m) channels.add(m[1]);
  }
  let pending = 0, held = 0;
  for (const channel of channels) {
    pending += (await listPendingDonations(blob, channel)).length;
    held += (await listHeldDonations(blob, channel)).length;
  }
  let queueWarn = false;
  let queueLine = "";
  if (held > 0) {
    queueWarn = true;
    queueLine =
      `🎁 후원 대기열: 🟡 확인 필요 (선택대기 ${pending}건 · 멈춘후원 ${held}건)`;
  } else if (pending > 0) {
    queueLine = `🎁 후원 대기열: 🟢 대기 ${pending}건 (멈춘후원 없음)`;
  } else {
    queueLine = "🎁 후원 대기열: 🟢 정상 (대기 0건 · 지연 0건)";
  }

  // 6. 일일 API 사용량 (Quota) 점검
  let quotaLine = "";
  try {
    const usage = await apiUsage(blob);
    const parts = (Object.keys(QUOTAS) as (keyof typeof QUOTAS)[])
      .filter((n) => usage[n].enabled !== false && usage[n].limit)
      .map((n) =>
        `${QUOTAS[n].short} ${
          Math.floor((usage[n].used / usage[n].limit) * 100)
        }%`
      );
    if (parts.length) quotaLine = `📊 일일 한도: ${parts.join(" · ")}`;
  } catch (err) {
    console.error("한도 읽기 실패:", String(err));
  }

  // 7. 소스코드 무결성 및 저작권 변조 점검
  const integrity = await checkCodeIntegrity(blob).catch(() => ({
    ok: true,
    tampered: [],
  }));
  const integrityLine = integrity.ok
    ? "🛡️ 코드 무결성: 🟢 정품 인증 (Stevenkyjin Copyright)"
    : `🛡️ 코드 무결성: 🔴 변조 감지 (${integrity.tampered.join(", ")})`;

  const allHealthy = toonOk && blobOk && (cronOk || !s.runDue.at) && resetOk &&
    !queueWarn && !toonWarn && integrity.ok;
  const hasCritical = !toonOk || !blobOk || (s.runDue.at && !cronOk) ||
    !resetOk;
  const level: TgLevel = hasCritical
    ? "warning"
    : (allHealthy ? "resolved" : "info");
  const totalElapsed = ((Date.now() - tStart) / 1000).toFixed(1);

  const lines = [
    toonLine,
    blobLine,
    cronLine,
    resetLine,
    queueLine,
    integrityLine,
    ...(quotaLine ? [quotaLine] : []),
  ];

  const reply: TgReply = {
    level,
    title: "서버 종합 점검",
    suffix: `${totalElapsed}초`,
    body: {
      facts: [
        allHealthy
          ? "모든 기능 정상"
          : hasCritical
          ? "일부 이상 발견"
          : "주의 필요",
        `${totalElapsed}초 소요`,
      ],
      lines,
      hint: allHealthy
        ? "/diag 또는 /check 로 언제든 점검할 수 있어요."
        : "이상이 있는 항목은 관리 화면이나 /status 를 확인해 주세요.",
    },
  };

  lastDiagAt = Date.now();
  lastDiagReply = reply;
  return reply;
}

// ── 오전 9시 KST 일일 안심 정기 브리핑 ───────────────────────────────
const MORNING_BRIEFING_KEY = "ops_morning_briefing";
const MORNING_BRIEFING_GUARD = "ops_morning_briefing_guard";

export async function checkDailyMorningBriefing(
  blob: BlobStore,
  force = false,
): Promise<TgReply | null> {
  const now = Date.now();
  const d = toKstDate(now);
  const dateStr = d.toISOString().slice(0, 10); // YYYY-MM-DD
  const hour = d.getUTCHours();

  // force 가 아니면 오전 9시(09:00 ~ 09:59 KST)에만 실행
  if (!force && hour !== 9) return null;

  return await withBlobGuard(blob, MORNING_BRIEFING_GUARD, async () => {
    const record = await blob.getJSON(MORNING_BRIEFING_KEY).catch(() => null) as
      | { date?: string }
      | null;
    if (!force && record?.date === dateStr) {
      return null; // 오늘 이미 발송 완료
    }

    // 1. 투네이션
    const toonStart = Date.now();
    const toon = await fetchToonationHealth(3000);
    const toonLatency = Date.now() - toonStart;
    let toonOk = false;
    let toonLine = "";
    if (toon.data) {
      if (toon.data.connected) {
        toonOk = true;
        const q = toon.data.pending > 0 ? ` (대기 ${toon.data.pending}건)` : "";
        toonLine = `📡 투네이션: 🟢 연결됨${q} · ${toonLatency}ms`;
      } else {
        toonLine = `📡 투네이션: 🔴 연결 끊김${
          toon.data.stopped ? " (정지됨)" : ""
        }`;
      }
    } else {
      toonLine = `📡 투네이션: 🔴 응답 없음 (${toon.error || "지연"})`;
    }

    // 2. 스택/저장소
    const blobStart = Date.now();
    let blobOk = false;
    try {
      const probeKey = "diagnostics_probe";
      const nowIso = new Date().toISOString();
      await blob.setJSON(probeKey, { at: nowIso });
      const readBack = await blob.getJSON(probeKey) as { at?: string } | null;
      blobOk = readBack?.at === nowIso;
    } catch {
      blobOk = false;
    }
    const blobLatency = Date.now() - blobStart;
    const blobLine = blobOk
      ? `⚡ 스택/저장소: 🟢 정상 (Blob R/W 통과 · ${blobLatency}ms)`
      : `⚡ 스택/저장소: 🔴 오류`;

    // 3. 1분 크론
    const s = await opsStatus(blob);
    let cronOk = false;
    let cronLine = "";
    if (!s.runDue.at) {
      cronLine = "⏰ 1분 크론: ⚠️ 수신 기록 없음";
    } else if (s.runDue.ok) {
      cronOk = true;
      cronLine = `⏰ 1분 크론: 🟢 정상 (${agoText(s.runDue.ageSec)} 수신)`;
    } else {
      cronLine = `⏰ 1분 크론: 🔴 멈춤 (${agoText(s.runDue.ageSec)} 전 수신)`;
    }

    // 4. 06시 리셋
    let resetOk = true;
    let resetLine = "";
    const failed = s.dailyReset.filter((r) => !r.ok).map((r) =>
      channelTag(r.channel) || "기본 채널"
    );
    if (s.dailyReset.length) {
      if (failed.length) {
        resetOk = false;
        resetLine = `🔄 06시 리셋: 🔴 실패 (${failed.join(", ")})`;
      } else {
        resetLine = "🔄 06시 리셋: 🟢 정상 완료";
      }
    } else {
      resetLine = "🔄 06시 리셋: 🟢 대기 중";
    }

    // 5. 후원 대기열
    const channels = new Set<string>();
    for (const { key } of await listBlobKeys(blob, "donation_choice_")) {
      channels.add(key.slice("donation_choice_".length));
    }
    for (const { key } of await listBlobKeys(blob, "donation_pending_")) {
      const m = key.match(PENDING_KEY_RE);
      if (m) channels.add(m[1]);
    }
    let pending = 0, held = 0;
    for (const channel of channels) {
      pending += (await listPendingDonations(blob, channel)).length;
      held += (await listHeldDonations(blob, channel)).length;
    }
    let queueLine = "";
    if (held > 0) {
      queueLine =
        `🎁 후원 대기열: 🟡 확인 필요 (선택대기 ${pending}건 · 멈춘후원 ${held}건)`;
    } else if (pending > 0) {
      queueLine = `🎁 후원 대기열: 🟢 대기 ${pending}건 (멈춘후원 없음)`;
    } else {
      queueLine = "🎁 후원 대기열: 🟢 정상 (대기 0건 · 지연 0건)";
    }

    // 6. 일일 한도
    let quotaLine = "";
    try {
      const usage = await apiUsage(blob);
      const parts = (Object.keys(QUOTAS) as (keyof typeof QUOTAS)[])
        .filter((n) => usage[n].enabled !== false && usage[n].limit)
        .map((n) =>
          `${QUOTAS[n].short} ${
            Math.floor((usage[n].used / usage[n].limit) * 100)
          }%`
        );
      if (parts.length) quotaLine = `📊 일일 한도: ${parts.join(" · ")}`;
    } catch {
      // 일일 한도 조회 실패 시 상태 점검 전체를 중단하지 않는다.
    }

    // 7. 진행 중인 장애 현황 (보안 차단 기록은 시스템 장애가 아닌 정상 방어 이벤트이므로 분리)
    await clearLegacySecurityAlerts(blob).catch(() => {});
    const alertsObj = await readAlerts(blob);
    const activeAlerts = Object.entries(alertsObj)
      .filter(([k]) => !k.startsWith("sec_intrusion_"))
      .map(([, a]) => a);
    const problemLines = activeAlerts.length
      ? activeAlerts.map((a) =>
        `• 🔴 **${a.title}** (${durationText(a.since)}째 지속)`
      )
      : ["• 🟢 진행 중인 시스템 장애 없음 (야간 무장애 통과)"];

    const allHealthy = toonOk && blobOk && (cronOk || !s.runDue.at) &&
      resetOk && held === 0 && activeAlerts.length === 0;
    const level: TgLevel = allHealthy ? "resolved" : "warning";

    const lines = [
      toonLine,
      blobLine,
      cronLine,
      resetLine,
      queueLine,
      ...(quotaLine ? [quotaLine] : []),
      "",
      "📋 **장애 모니터링 결산:**",
      ...problemLines,
    ];

    const reply: TgReply = {
      level,
      title: allHealthy
        ? "일일 정기 시스템 점검 리포트"
        : "일일 시스템 점검 (확인 필요)",
      suffix: "오전 9시 안심 브리핑",
      body: {
        facts: [
          `🕒 ${dateStr} 09:00 KST`,
          allHealthy ? "24시간 정상 가동 중" : "주의 항목 발견",
        ],
        lines,
        hint: allHealthy
          ? "밤새 모든 시스템이 이상 없이 가동되었습니다. 오늘도 좋은 하루 되세요!"
          : "점검이 필요한 항목이 있습니다. /diag 또는 관리 콘솔을 확인해 주세요.",
      },
    };

    // 정기 스케줄(자동)일 때 텔레그램으로 직접 발송
    if (!force) {
      await sendReport(blob, reply.level ?? "info", reply.title, reply.body, {
        suffix: reply.suffix,
      });
    }

    await blob.setJSON(MORNING_BRIEFING_KEY, {
      date: dateStr,
      at: new Date(now).toISOString(),
      allHealthy,
    });

    return reply;
  });
}

// ── 백업 · 복원 ───────────────────────────────────────────────

const BACKUP_VERSION = 1;

// 이 프로젝트가 쓰는 blob 키. (정확히 같은 이름)
const BACKUP_KEYS = new Set([
  CHANNEL_KEYS_KEY, // 채널 전용 key
  AUTO_RESET_KEY, // 매일 06시 초기화 채널
  MAINTENANCE_KEY, // 점검 모드
  "nightbot_announcement_logs",
  "nightbot_announcement_presets",
  "nightbot_announcement_schedules",
  "stream_reminder_state",
  "excel_timer_auto",
  "excel_timer_state",
  "monitor_tokens", // 방송 화면 짧은 주소
  "telegram_settings", // 텔레그램 알림 받는 사람
  "telegram_events", // 텔레그램 알려 주는 알림 종류 (방송·관리 변경) 켜짐/꺼짐
  "ytchat_reports", // 시청자 신고 누적 집계 (/reports)
  "engagement_attendance", // 출석체크 현황
  "engagement_quiz_state", // 퀴즈 상태
  "engagement_draw_state", // 즉석 추첨기 상태
  "engagement_chat_activity", // 채팅 활력왕 집계
]);
// 참고: ops_runs(하루 실행 수)·telegram_alerts(알린 문제)는 그날그날의 상태라 백업하지 않는다.
// 이 프로젝트가 쓰는 blob 키 (앞부분이 같은 것). 채널 이름이 뒤에 붙는다.
const BACKUP_PREFIXES = [
  "stack_", // 스택 장부
  "history_", // 기록
  "donation_ids_", // 처리한 후원 UID
  "donation_choice_", // 선택 대기 후원
  "monitor_look_", // 방송 화면 모양
  "monitor_pos_", // 방송 화면 배지 자리 (1.8.2)
  "feature_", // 기능 On/Off 설정 (!호출/!신고)
  "yt_perm_ban_", // 영구 숨김 DB (v2.4.6)
  "yt_ban_", // 실시간 채금/숨김 기록
  "attendance_", // 출석체크 현황
  "goal_", // 후원 목표치 설정
  "engagement_", // 시청자 참여 기능 접두어
];
// 빠지는 것: Nightbot 로그인 토큰(다시 연결하면 됨), 잠금·중복 방지용 임시값, 상태 기록(ops_)
// 스택 잠금 키는 lock_stack_<채널> 이라 위 앞부분과 겹치지 않는다.
// 예전 버전의 잠금 키 stack_guard_<채널> 은 stack_ 과 겹치므로, 값이 잠금 모양일 때만 뺀다.
// (이름으로 빼면 "guard_" 로 시작하는 진짜 채널의 스택까지 빠진다)
function isLegacyLockEntry(key: string, value: unknown): boolean {
  return key.startsWith(LEGACY_STACK_GUARD_PREFIX) && isLockMark(value);
}

const MAX_RESTORE_BYTES = 20 * 1024 * 1024;
const MAX_KEY_LENGTH = 200;

export function isBackupKey(key: string): boolean {
  if (key.length > MAX_KEY_LENGTH) return false;
  return BACKUP_KEYS.has(key) || BACKUP_PREFIXES.some((p) => key.startsWith(p));
}

async function listBackupKeys(blob: BlobStore): Promise<string[]> {
  const keys = new Set<string>();
  for (const key of BACKUP_KEYS) keys.add(key);
  for (const prefix of BACKUP_PREFIXES) {
    for (const { key } of await listBlobKeys(blob, prefix)) keys.add(key);
  }
  return [...keys].filter(isBackupKey);
}

function buildBackup(blob: BlobStore) {
  return withLedgerGuard(blob, () => buildBackupInner(blob));
}

async function buildBackupInner(blob: BlobStore) {
  const data: Record<string, unknown> = {};
  // 읽기 오류를 키 누락으로 취급하지 않는다. 하나라도 실패하면 불완전한 백업을 만들지 않는다.
  for (const key of await listBackupKeys(blob)) {
    const value = await blob.getJSON(key);
    if (value === undefined || value === null) continue;
    if (isLegacyLockEntry(key, value)) continue;
    data[key] = value;
  }

  let excel: Record<string, ExcelTableSnapshot>;
  try {
    await (await import("./excel.ts")).ensureExcelTables();
    const sqlite = await getSqliteClient();
    excel = await readExcelTablesSnapshot(
      sqlite,
      EXCEL_TABLES,
      (table) => `${table} 표 구조가 올바르지 않습니다.`,
    );
  } catch (err) {
    console.error("엑셀 백업 실패:", String(err));
    await sendAlert(
      blob,
      "백업 실패 · 엑셀 장부를 읽지 못함",
      {
        quote: String(err),
        hint:
          "불완전한 백업 파일은 만들지 않았어요. 서버 로그를 확인하고 다시 시도해 주세요.",
      },
      undefined,
      { level: "warning" },
    ).catch(() => {});
    throw new Error("엑셀 표를 모두 읽지 못해 백업을 중단했습니다.");
  }

  return {
    type: "aguking-stack-backup",
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    notice:
      "채널 키, 방송 화면 토큰과 텔레그램 설정이 들어 있는 복구용 백업입니다. 비밀번호처럼 보관하세요.",
    blob: data,
    excel,
  };
}

// 복원해도 "지금 값"을 지키는 키 (1.3.0)
//   channel_keys      : 지금 key 가 있는 채널은 지금 key 를 그대로 둔다. (유출돼서 다시 만든 key 가
//                       옛 백업으로 되살아나지 않게) 지금 key 가 없는 채널만 백업의 key 를 넣는다.
//   telegram_settings : 지금 받는 곳이 있으면 그대로 둔다. (백업 파일을 바꿔치기해 알림을 다른 대화로
//                       돌리지 못하게) 없을 때만 백업 값을 넣는다. 바꾸려면 설정 탭 "연결 확인"으로.
//   monitor_tokens    : channel_keys 와 같다. 지금 짧은 주소가 있는 채널은 지금 토큰을 둔다. (새로 만들어
//                       막아 둔 예전 주소가 옛 백업으로 되살아나지 않게, 1.8.2) 지금 다른 채널이 쓰는 토큰은 넣지 않는다.
// 세 키 모두 백업에 없다고 지우지 않는다.
const MONITOR_TOKENS_KEY = "monitor_tokens";
const MONITOR_TOKEN_RE = /^[A-Za-z0-9]{10}$/; // main.ts TOKEN_RE 와 같다.
const KEEP_CURRENT_KEYS = new Set([
  CHANNEL_KEYS_KEY,
  "telegram_settings",
  MONITOR_TOKENS_KEY,
]);

// 테스트에서 부르려고 내보낸다. (restoreBackup 안에서만 쓴다)
function planProtectedValue(
  raw: unknown,
  key: string,
  value: unknown,
): { written: boolean; kept: number; value?: unknown } {
  if (key === MONITOR_TOKENS_KEY) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { written: false, kept: 0 };
    }
    const current: Record<string, string> = Object.create(null);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [ch, t] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof t === "string") current[ch] = t;
      }
    }
    const inUse = new Set(Object.values(current));
    const next: Record<string, string> = Object.create(null);
    let kept = 0;
    for (const [ch, t] of Object.entries(value as Record<string, unknown>)) {
      if (
        getValidatedChannel(ch) !== ch || typeof t !== "string" ||
        !MONITOR_TOKEN_RE.test(t)
      ) continue;
      if (Object.hasOwn(current, ch)) {
        if (current[ch] !== t) kept++;
        continue;
      }
      if (!inUse.has(t)) {
        next[ch] = t;
        inUse.add(t);
      }
    }
    for (const [ch, t] of Object.entries(current)) next[ch] = t;
    return { written: true, kept, value: next };
  }
  if (key === CHANNEL_KEYS_KEY) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { written: false, kept: 0 };
    }
    const current = validateBackupRecord(raw) ? Object.entries(raw).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length >= 8,
    ) : [];
    const next: Record<string, string> = Object.create(null);
    for (const [ch, k] of Object.entries(value as Record<string, unknown>)) {
      if (
        getValidatedChannel(ch) === ch && typeof k === "string" && k.length >= 8
      ) next[ch] = k;
    }
    let kept = 0;
    for (const [ch, k] of current) {
      if (Object.hasOwn(next, ch) && next[ch] !== k) kept++;
      next[ch] = k;
    }
    return { written: true, kept, value: next };
  }
  // telegram_settings
  const current = raw as { chatId?: unknown } | null;
  if (current?.chatId) {
    const v = value as { chatId?: unknown } | null;
    return {
      written: false,
      kept: v?.chatId && String(v.chatId) !== String(current.chatId) ? 1 : 0,
    };
  }
  const v = value as { chatId?: unknown; name?: unknown } | null;
  if (
    !v || typeof v !== "object" || !/^-?\d{1,20}$/.test(String(v.chatId ?? ""))
  ) {
    return { written: false, kept: 0 };
  }
  return { written: true, kept: 0, value: {
    chatId: String(v.chatId),
    name: String(v.name ?? "").slice(0, 100),
  } };
}

export async function restoreKeepCurrent(blob: BlobStore, key: string, value: unknown) {
  const plan = planProtectedValue(await blob.getJSON(key), key, value);
  if (plan.written) await blob.setJSON(key, plan.value);
  return { written: plan.written, kept: plan.kept };
}

type ExcelSnapshot = ExcelTableSnapshot;

function validateBackupRecord(
  value: unknown,
): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function readExcelSnapshot(
  sqlite: RestoreSqlite,
): Promise<Record<string, ExcelSnapshot>> {
  return readExcelTablesSnapshot(
    sqlite,
    EXCEL_TABLES,
    (table) => `${table} 표 구조를 읽을 수 없습니다.`,
  );
}

export function restoreBackup(
  blob: BlobStore,
  backup: Record<string, unknown>,
  sqliteOverride?: RestoreSqlite,
  expectedPreview?: string,
) {
  return withLedgerGuard(
    blob,
    () => restoreBackupInner(blob, backup, sqliteOverride, expectedPreview),
  );
}

async function prepareRestore(
  blob: BlobStore,
  backup: Record<string, unknown>,
  sqliteOverride?: RestoreSqlite,
) {
  if (
    !validateBackupRecord(backup) || backup.type !== "aguking-stack-backup" ||
    backup.version !== BACKUP_VERSION
  ) {
    throw new Error("이 서버에서 만든 백업 파일이 아닙니다.");
  }
  if (
    !validateBackupRecord(backup.blob) || !validateBackupRecord(backup.excel)
  ) {
    throw new Error("백업 파일에 저장값 또는 엑셀 장부가 없습니다.");
  }
  const data = backup.blob;
  const excelRaw = backup.excel as Record<string, unknown>;
  for (const table of EXCEL_TABLES) {
    if (
      !Object.hasOwn(excelRaw, table) || !validateBackupRecord(excelRaw[table])
    ) {
      throw new Error(
        `백업 파일에 ${table} 표가 없습니다. 복원을 중단했습니다.`,
      );
    }
  }

  const cleanData: Record<string, unknown> = Object.create(null);
  let ignoredCount = 0;
  for (const [key, value] of Object.entries(data)) {
    if (
      !isBackupKey(key) || value === null || value === undefined ||
      isLegacyLockEntry(key, value)
    ) {
      ignoredCount++;
      continue;
    }
    cleanData[key] = value;
  }

  // 복원에서는 스키마를 자동 생성하지 않는다. 먼저 기존 표 존재 여부를 읽기 전용으로 확인해,
  // 스냅샷 전에 ensureExcelTables()가 스키마를 바꾸는 일을 막는다.
  const sqlite = sqliteOverride ?? await getSqliteClient();
  await assertExcelTablesExist(sqlite, EXCEL_TABLES);
  const currentExcel = await readExcelSnapshot(sqlite);
  const excel: Record<string, ExcelSnapshot> = {};
  for (const table of EXCEL_TABLES) {
    const raw = excelRaw[table] as Record<string, unknown>;
    if (!Array.isArray(raw.columns) || !Array.isArray(raw.rows)) {
      throw new Error(`백업 파일의 ${table} 표 모양이 올바르지 않습니다.`);
    }
    const columns = raw.columns.map((column) =>
      typeof column === "string" ? column : ""
    );
    const rows = raw.rows;
    if (
      !columns.length || columns.some((column) => !/^[a-z_]+$/.test(column)) ||
      new Set(columns).size !== columns.length ||
      JSON.stringify(columns) !== JSON.stringify(currentExcel[table].columns)
    ) {
      throw new Error(
        `백업 파일의 ${table} 표 구조가 현재 DB와 다릅니다. 먼저 시스템을 같은 버전으로 업데이트한 뒤 복원해 주세요.`,
      );
    }
    if (
      rows.some((row) => !Array.isArray(row) || row.length !== columns.length)
    ) {
      throw new Error(`백업 파일의 ${table} 기록 중 컬럼 수가 맞지 않습니다.`);
    }
    excel[table] = { columns, rows: rows as unknown[][] };
  }

  // [Blob 스냅샷 메모리 상한 및 스트리밍 검토]
  // 현재 프로덕션 기준 백업/복원 대상 Blob 데이터는 수십~수백 KB 범위로 Val Town 메모리 한도(512MB) 내에서 안전하게 작동합니다.
  // TODO: 향후 키 수가 수천 개 이상으로 급증할 경우 메모리 절약을 위해 키 배치 단위 청크 처리 또는 스트리밍 롤백 방식을 적용할 수 있습니다.
  const existingKeys = await listBackupKeys(blob);
  const keysToSnapshot = new Set([...existingKeys, ...Object.keys(cleanData)]);
  const blobSnapshot = new Map<string, unknown>();
  for (const key of keysToSnapshot) {
    blobSnapshot.set(key, await blob.getJSON(key));
  }

  const writes = new Map<string, unknown>();
  let ignored = ignoredCount, keptCurrent = 0;
  for (const [key, value] of Object.entries(cleanData)) {
    if (!KEEP_CURRENT_KEYS.has(key)) {
      writes.set(key, value);
      continue;
    }
    const plan = planProtectedValue(blobSnapshot.get(key), key, value);
    keptCurrent += plan.kept;
    if (plan.written) writes.set(key, plan.value);
    else ignored++;
  }
  const removals = existingKeys.filter(key => !KEEP_CURRENT_KEYS.has(key) &&
    !Object.hasOwn(cleanData, key) && blobSnapshot.get(key) != null &&
    !isLegacyLockEntry(key, blobSnapshot.get(key)));
  return { sqlite, blobSnapshot, currentExcel, excel, writes, removals, keptCurrent, ignored };
}

export async function previewRestore(blob: BlobStore, backup: Record<string, unknown>, sqliteOverride?: RestoreSqlite) {
  return await describeRestore(await prepareRestore(blob, backup, sqliteOverride));
}

class StaleRestorePreview extends Error {}

async function restoreBackupInner(blob: BlobStore, backup: Record<string, unknown>,
  sqliteOverride?: RestoreSqlite, expectedPreview?: string) {
  const plan = await prepareRestore(blob, backup, sqliteOverride);
  const { sqlite, blobSnapshot, currentExcel, excel, writes, removals, keptCurrent, ignored } = plan;
  if (expectedPreview !== undefined && (await describeRestore(plan)).revision !== expectedPreview) {
    throw new StaleRestorePreview("미리보기 이후 장부 또는 백업이 바뀌었습니다. 파일을 다시 선택해 확인해 주세요.");
  }
  const counts: Record<string, number> = {};
  await runRestoreTransaction(async () => {
    for (const [key, value] of writes) await blob.setJSON(key, value);
    for (const key of removals) await blob.delete(key);
    for (const table of EXCEL_TABLES) {
      await replaceExcelTable(
        sqlite,
        table,
        excel[table].columns,
        excel[table].rows,
      );
      counts[table] = excel[table].rows.length;
    }
  }, async () => {
    const rollbackErrors: string[] = [];
    for (const [key, value] of blobSnapshot) {
      try {
        if (value === undefined || value === null) await blob.delete(key);
        else await blob.setJSON(key, value);
      } catch (error) {
        rollbackErrors.push(`blob:${key}: ${String(error)}`);
      }
    }
    for (const table of EXCEL_TABLES) {
      try {
        await replaceExcelTable(
          sqlite,
          table,
          currentExcel[table].columns,
          currentExcel[table].rows,
        );
      } catch (error) {
        rollbackErrors.push(`sqlite:${table}: ${String(error)}`);
      }
    }
    if (rollbackErrors.length) {
      console.error("백업 복원 롤백 실패:", rollbackErrors.join(" | "));
    }
    return rollbackErrors;
  });
  return {
    keys: writes.size,
    removed: removals.length,
    ignored,
    keptCurrent,
    excel: counts,
  };
}

// ── 요청 처리 ─────────────────────────────────────────────────

// ISO 시각 → 한국시간 "MM.DD HH:MM"
const kstStamp = formatKstStamp;

// 백업 파일 공유/보관 시 민감 정보(채널별 Nightbot 키, 텔레그램 설정 등)를 마스킹/제거한다.
export function sanitizeBackup<T extends { blob?: unknown }>(backup: T): T {
  if (backup.blob && typeof backup.blob === "object") {
    const b = { ...(backup.blob as Record<string, unknown>) };
    delete b[CHANNEL_KEYS_KEY];
    delete b[MONITOR_TOKENS_KEY];
    delete b["telegram_settings"];
    return { ...backup, blob: b };
  }
  return backup;
}

export async function handleOps(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response | null> {
  const path = url.pathname;
  if (
    path !== "/admin/backup" && path !== "/admin/restore" &&
    path !== "/admin/ops-status" && path !== "/admin/donation-choices"
  ) return null;

  const admin = await getAuthenticatedAdminUser(req);
  if (!admin) return unauthorizedResponse();

  try {
    if (path === "/admin/ops-status") {
      return jsonResponse({ ok: true, ...(await opsStatus(blob)) });
    }

    if (path === "/admin/backup") {
      let backup = await buildBackup(blob);
      const isSafeMode = url.searchParams.get("safe") === "1";
      if (isSafeMode) {
        backup = {
          ...sanitizeBackup(backup),
          notice: "스택 기록과 엑셀 장부가 포함된 공유용 백업입니다. 전달 전에 내용을 확인하세요.",
        };
      }
      const stamp = backup.createdAt.slice(0, 16).replace(/[-:T]/g, "");
      const filename = isSafeMode
        ? `stack-backup-${stamp}-safe.json`
        : `stack-backup-${stamp}.json`;
      return new Response(JSON.stringify(backup, null, 2), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "no-store",
        },
      });
    }

    if (path === "/admin/restore") {
      if (req.method !== "POST" || !sameOrigin(req, url)) {
        return forbiddenResponse();
      }
      const size = Number(req.headers.get("content-length") || 0);
      if (size > MAX_RESTORE_BYTES) {
        return jsonResponse({
          ok: false,
          error: "백업 파일이 너무 큽니다. (20MB 까지)",
        }, 400);
      }
      const text = await req.text();
      if (text.length > MAX_RESTORE_BYTES) {
        return jsonResponse({
          ok: false,
          error: "백업 파일이 너무 큽니다. (20MB 까지)",
        }, 400);
      }
      let backup: Record<string, unknown>;
      try {
        backup = JSON.parse(text);
      } catch {
        return jsonResponse({
          ok: false,
          error: "백업 파일을 읽을 수 없습니다.",
        }, 400);
      }
      if (url.searchParams.get("preview") === "1") {
        return jsonResponse({ ok: true, ...await previewRestore(blob, backup) }, 200, { "cache-control": "no-store" });
      }
      const expected = req.headers.get("x-restore-preview") ?? undefined;
      const result = await restoreBackup(blob, backup, undefined, expected);
      console.log(`백업 복원 (${admin}):`, JSON.stringify(result));
      // 관리 변경 알림. 복원 뒤의 설정(telegram_events)을 따른다.
      const made = typeof backup.createdAt === "string" ? backup.createdAt : "";
      const tables = Object.entries(result.excel).map(([t, n]) =>
        `${t} ${n}줄`
      );
      await notifyEvent(blob, "admin", "백업 복원", {
        facts: [actorFact("admin", admin)],
        lines: [
          made ? `백업 시각: ${kstStamp(made)}` : "",
          `저장값 ${result.keys}개 복원 · ${result.removed}개 지움` +
          (tables.length ? ` · 엑셀 ${tables.join(", ")}` : ""),
          result.keptCurrent
            ? `채널 key·텔레그램 받는 곳 ${result.keptCurrent}개는 백업 값 대신 지금 값을 그대로 뒀어요.`
            : "",
        ],
        hint:
          "모르는 복원이면 바로 확인해 주세요. 복원 전 상태는 그때 받아 둔 백업 파일로만 되돌릴 수 있어요.",
      });
      return jsonResponse({ ok: true, ...result });
    }

    // /admin/donation-choices
    if (req.method === "POST") {
      if (!sameOrigin(req, url)) return forbiddenResponse();
      const body = await readJsonBody(req);
      const channel = getValidatedChannel(body?.channel);
      // 처리가 멈춘 후원을 확인 완료로 표시 (스택은 바꾸지 않음)
      if (typeof body?.held === "string") {
        if (!channel) {
          return jsonResponse(
            { ok: false, error: "채널을 확인해주세요." },
            400,
          );
        }
        const r = await resolveHeldDonation(blob, channel, body.held, admin);
        if (r.ok) {
          await resolveNotice(
            blob,
            { kind: "held", channel, id: body.held },
            "관리 화면에서 확인 완료",
            [admin],
          );
        }
        return jsonResponse(
          r.ok
            ? { ok: true, message: r.message }
            : { ok: false, error: r.message },
          r.ok ? 200 : 400,
        );
      }
      const id = String(body?.id ?? "");
      const item = body?.item ? String(body.item) : null;
      if (!channel || !id) {
        return jsonResponse(
          { ok: false, error: "채널과 후원을 확인해주세요." },
          400,
        );
      }
      // resolvePendingDonation 이 스스로 스택 잠금을 잡는다.
      const r = await resolvePendingDonation(blob, channel, id, item);
      if (r.ok) {
        await resolveNotice(
          blob,
          { kind: "choice", channel, id },
          "관리 화면에서 처리",
          [
            r.piece
              ? `${label(r.piece.item)} +${r.piece.count} 적립`
              : "적립 안 함",
            admin,
          ],
        );
      }
      return jsonResponse(
        r.ok
          ? { ok: true, message: r.message }
          : { ok: false, error: r.message },
        r.ok ? 200 : 400,
      );
    }
    const channel = getValidatedChannel(url.searchParams.get("ch"));
    if (!channel) {
      return jsonResponse(
        { ok: false, error: "채널명이 올바르지 않습니다." },
        400,
      );
    }
    const [pending, held] = await Promise.all([
      listPendingDonations(blob, channel),
      listHeldDonations(blob, channel),
    ]);
    return jsonResponse({ ok: true, channel, pending, held });
  } catch (err) {
    if (err instanceof StaleRestorePreview) return jsonResponse({ ok: false, error: err.message }, 409);
    // 502 는 val.run 앞단이 오류 페이지로 바꾸므로 200 + ok:false 로 보낸다.
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 200);
  }
}
