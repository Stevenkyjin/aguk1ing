// 2026.12.03 Ver. 2.4.34
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// announce.ts — Nightbot 공지 (즉시 전송 / 프리셋 / 예약 / 전송 로그 / 방송 시간 알림).
// main.ts 가 80,000자 제한을 넘지 않도록 분리했다.
// 공통 도구는 core.ts, 채팅 전송·기록은 stack.ts 에서 바로 가져온다.
//
// 동시성
//   - 프리셋·예약·전송 로그는 모든 채널이 같이 쓰는 blob 이라 바꿀 때마다 ANNOUNCE_GUARD_KEY 로 잠근다.
//   - 1분마다 오는 run-due 는 ANNOUNCE_RUN_LEASE_KEY 로 한 번에 하나만 돈다.
//     (Cloudflare 크론과 관리자 "지금 보내기"가 겹쳐도 같은 예약을 두 번 보내지 않게)
//   - 예약 상태를 바꿀 때는 항상 최신 목록을 다시 읽어 그 예약 하나만 고친다.
//     (보내는 동안 관리자가 새로 넣은 예약을 옛 목록으로 덮어쓰지 않게)
import { label, PRIMARY_CHANNEL, toKstIso, toNfc } from "./shared.ts";
import {
  type BlobStore,
  checkAnnouncementCronKey,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  getJSONOr,
  getMaintenanceState,
  getValidatedChannel,
  jsonResponse,
  readJsonBody,
  sameOrigin,
  sleep,
  unauthorizedResponse,
  usedQueryKey,
  withBlobGuard,
  withBlobLease,
} from "./core.ts";
import {
  appendHistory,
  formatStackForChat,
  HISTORY_RETENTION_MS,
  NIGHTBOT_MESSAGE_MAX,
  readStack,
  roundAmount,
  sendNightbotChat,
} from "./stack.ts";
import {
  notifyAlert,
  notifyEvent,
  reportProblem,
  reportResolved,
  spanText,
  won,
} from "./notify.ts";
import { type DonationToday, readDonationToday } from "./donation.ts";
import { countYouTube } from "./usage.ts";
import { banUser, listSavedBans, pollLiveChat, postVodComment } from "./youtube_mod.ts";
import {
  type ChatActivityState,
  formatMention,
  getTopChatters,
  readAttendanceState,
  readChatActivityState,
} from "./engagement.ts";
import {
  chatEnabled,
  formatHighlightComment,
  formatModHits,
  formatReportAlert,
  type Highlight,
  ingestChatConsumers,
  moderationEnabled,
  readChatState,
  reportAlertEnabled,
  REPORTS_KEY,
  timeoutSeconds,
  vodCommentEnabled,
  YT_CHAT_STATE_KEY,
} from "./ytchat.ts";

const ANNOUNCE_GUARD_KEY = "announce_guard";
const ANNOUNCE_RUN_LEASE_KEY = "announce_run_lease";
// 예약 5건 × 5.2초 + 방송 시간 알림까지 넉넉히 끝나는 시간
const ANNOUNCE_RUN_LEASE_MS = 2 * 60 * 1000;

function withAnnounceGuard<T>(
  blob: BlobStore,
  task: () => Promise<T>,
): Promise<T> {
  return withBlobGuard(blob, ANNOUNCE_GUARD_KEY, task);
}

const NIGHTBOT_ANNOUNCE_PREFIX = "📢 [공지] ";

const ANNOUNCEMENT_LOG_KEY = "nightbot_announcement_logs";
const ANNOUNCEMENT_PRESET_KEY = "nightbot_announcement_presets";
const ANNOUNCEMENT_SCHEDULE_KEY = "nightbot_announcement_schedules";
const MAX_ANNOUNCEMENT_LOGS = 100;
const MAX_ANNOUNCEMENT_PRESETS = 12;
const MAX_ANNOUNCEMENT_SCHEDULES = 100;
const MAX_DUE_ANNOUNCEMENTS_PER_RUN = 5;
const ANNOUNCEMENT_SENDING_STALE_MS = 5 * 60 * 1000;
const MIN_SCHEDULE_LEAD_MS = 10 * 1000;
const MAX_SCHEDULE_AHEAD_MS = 180 * 24 * 60 * 60 * 1000;
type AnnouncementLog = {
  id: string;
  time: string;
  status: "success" | "failure";
  mode: "manual" | "scheduled";
  channel: string;
  actor: string;
  message: string;
  scheduleId?: string;
  scheduledAt?: string;
  error?: string;
};

type AnnouncementPreset = {
  id: string;
  message: string;
  createdAt: string;
  createdBy: string;
};

type AnnouncementSchedule = {
  id: string;
  channel: string;
  message: string;
  scheduledAt: string;
  createdAt: string;
  createdBy: string;
  status: "pending" | "sending" | "sent" | "failed" | "cancelled";
  sendingAt?: string;
  sentAt?: string;
  error?: string;
};

function normalizeAnnouncementText(value: unknown): string {
  return toNfc(String(value ?? "")).replace(/\s+/g, " ").trim();
}

export function validateAnnouncementMessage(value: unknown): string {
  const text = normalizeAnnouncementText(value);
  if (!text) throw new Error("공지 문구를 입력해주세요.");
  if ((NIGHTBOT_ANNOUNCE_PREFIX + text).length > NIGHTBOT_MESSAGE_MAX) {
    throw new Error(
      `공지 문구가 너무 깁니다. 최종 메시지는 ${NIGHTBOT_MESSAGE_MAX}자 이하여야 합니다.`,
    );
  }
  return text;
}

function sanitizeAnnouncementLogs(input: unknown): AnnouncementLog[] {
  if (!Array.isArray(input)) return [];
  const out: AnnouncementLog[] = [];
  // History 와 같이 30일 지난 전송 로그는 자동으로 삭제한다.
  const cutoff = Date.now() - HISTORY_RETENTION_MS;
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Partial<AnnouncementLog>;
    if (typeof r.id !== "string" || typeof r.time !== "string") continue;
    if (Date.parse(r.time) < cutoff) continue;
    if (r.status !== "success" && r.status !== "failure") continue;
    if (r.mode !== "manual" && r.mode !== "scheduled") continue;
    const channel = getValidatedChannel(r.channel);
    if (!channel) continue;
    const message = normalizeAnnouncementText(r.message);
    if (!message) continue;
    out.push({
      id: r.id.slice(0, 100),
      time: r.time,
      status: r.status,
      mode: r.mode,
      channel,
      actor: toNfc(String(r.actor ?? "")).slice(0, 100),
      message: message.slice(0, 400),
      ...(typeof r.scheduleId === "string"
        ? { scheduleId: r.scheduleId.slice(0, 100) }
        : {}),
      ...(typeof r.scheduledAt === "string"
        ? { scheduledAt: r.scheduledAt }
        : {}),
      ...(typeof r.error === "string"
        ? { error: toNfc(r.error).slice(0, 500) }
        : {}),
    });
  }
  return out
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .slice(-MAX_ANNOUNCEMENT_LOGS);
}

function sanitizeAnnouncementPresets(input: unknown): AnnouncementPreset[] {
  if (!Array.isArray(input)) return [];
  const out: AnnouncementPreset[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Partial<AnnouncementPreset>;
    if (typeof r.id !== "string" || typeof r.createdAt !== "string") continue;
    const message = normalizeAnnouncementText(r.message);
    if (
      !message ||
      (NIGHTBOT_ANNOUNCE_PREFIX + message).length > NIGHTBOT_MESSAGE_MAX
    ) continue;
    const key = message.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: r.id.slice(0, 100),
      message,
      createdAt: r.createdAt,
      createdBy: toNfc(String(r.createdBy ?? "")).slice(0, 100),
    });
  }
  return out.slice(-MAX_ANNOUNCEMENT_PRESETS);
}

function sanitizeAnnouncementSchedules(input: unknown): AnnouncementSchedule[] {
  if (!Array.isArray(input)) return [];
  const out: AnnouncementSchedule[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Partial<AnnouncementSchedule>;
    if (
      typeof r.id !== "string" || typeof r.createdAt !== "string" ||
      typeof r.scheduledAt !== "string"
    ) continue;
    if (
      !["pending", "sending", "sent", "failed", "cancelled"].includes(
        String(r.status),
      )
    ) continue;
    const channel = getValidatedChannel(r.channel);
    if (!channel) continue;
    const message = normalizeAnnouncementText(r.message);
    if (
      !message ||
      (NIGHTBOT_ANNOUNCE_PREFIX + message).length > NIGHTBOT_MESSAGE_MAX
    ) continue;
    if (!Number.isFinite(Date.parse(r.scheduledAt))) continue;
    out.push({
      id: r.id.slice(0, 100),
      channel,
      message,
      scheduledAt: new Date(r.scheduledAt).toISOString(),
      createdAt: r.createdAt,
      createdBy: toNfc(String(r.createdBy ?? "")).slice(0, 100),
      status: r.status as AnnouncementSchedule["status"],
      ...(typeof r.sendingAt === "string" ? { sendingAt: r.sendingAt } : {}),
      ...(typeof r.sentAt === "string" ? { sentAt: r.sentAt } : {}),
      ...(typeof r.error === "string"
        ? { error: toNfc(r.error).slice(0, 500) }
        : {}),
    });
  }
  out.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  if (out.length <= MAX_ANNOUNCEMENT_SCHEDULES) return out;
  // 건수 제한을 넘으면 아직 보내지 않은 예약(pending/sending)을 먼저 지키고,
  // 남는 자리만 최근 기록(sent/failed/cancelled)으로 채운다.
  const live = out.filter(isActiveSchedule);
  const done = out.filter(s => !isActiveSchedule(s));
  const room = Math.max(0, MAX_ANNOUNCEMENT_SCHEDULES - live.length);
  const kept = new Set([...live, ...done.slice(Math.max(0, done.length - room))]);
  return out.filter((s) => kept.has(s));
}

function isActiveSchedule(schedule: AnnouncementSchedule): boolean {
  return schedule.status === "pending" || schedule.status === "sending";
}

async function readAnnouncementLogs(
  blob: Pick<BlobStore, "getJSON">,
): Promise<AnnouncementLog[]> {
  return sanitizeAnnouncementLogs(
    await getJSONOr(blob, ANNOUNCEMENT_LOG_KEY, null),
  );
}

async function readAnnouncementPresets(
  blob: Pick<BlobStore, "getJSON">,
): Promise<AnnouncementPreset[]> {
  return sanitizeAnnouncementPresets(
    await getJSONOr(blob, ANNOUNCEMENT_PRESET_KEY, null),
  );
}

async function readAnnouncementSchedules(
  blob: Pick<BlobStore, "getJSON">,
): Promise<AnnouncementSchedule[]> {
  return sanitizeAnnouncementSchedules(
    await getJSONOr(blob, ANNOUNCEMENT_SCHEDULE_KEY, null),
  );
}

export function appendAnnouncementLog(
  blob: BlobStore,
  log: AnnouncementLog,
): Promise<void> {
  return withAnnounceGuard(blob, async () => {
    const logs = await readAnnouncementLogs(blob);
    logs.push(log);
    await blob.setJSON(ANNOUNCEMENT_LOG_KEY, sanitizeAnnouncementLogs(logs));
  });
}

export async function recordAnnouncementAttempt(
  blob: BlobStore,
  args: {
    channel: string;
    actor: string;
    message: string;
    status: "success" | "failure";
    mode: "manual" | "scheduled";
    scheduleId?: string;
    scheduledAt?: string;
    error?: string;
  },
): Promise<void> {
  const time = new Date().toISOString();
  const error = args.error ? toNfc(args.error).slice(0, 500) : undefined;
  await appendAnnouncementLog(blob, {
    id: crypto.randomUUID(),
    time,
    status: args.status,
    mode: args.mode,
    channel: args.channel,
    actor: args.actor.slice(0, 100),
    // 실제로 채팅에 나간 문구 그대로 남긴다. (화면에서 접두사를 덧붙이지 않도록)
    message: NIGHTBOT_ANNOUNCE_PREFIX + args.message,
    ...(args.scheduleId ? { scheduleId: args.scheduleId } : {}),
    ...(args.scheduledAt ? { scheduledAt: args.scheduledAt } : {}),
    ...(error ? { error } : {}),
  });
  await appendHistory(blob, args.channel, {
    time,
    action: args.status === "success" ? "공지성공" : "공지실패",
    source: "admin",
    actor: args.actor.slice(0, 100),
    note: NIGHTBOT_ANNOUNCE_PREFIX + args.message,
    ...(error ? { error } : {}),
  });
}
async function sendNightbotAnnouncement(
  blob: BlobStore,
  url: URL,
  message: string,
): Promise<string> {
  const text = validateAnnouncementMessage(message);
  return await sendNightbotChat(blob, url, NIGHTBOT_ANNOUNCE_PREFIX + text);
}

export async function handleAdminAnnouncement(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();

  const body = await readJsonBody(req);
  if (!body) {
    return jsonResponse(
      { ok: false, error: "올바른 JSON body가 필요합니다." },
      400,
    );
  }
  const channel = getValidatedChannel(body.channel);
  if (!channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  let message = "";
  try {
    message = validateAnnouncementMessage(body.message);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 400);
  }

  try {
    const sent = await sendNightbotAnnouncement(blob, url, message);
    let logWarning = "";
    try {
      await recordAnnouncementAttempt(blob, {
        channel,
        actor: adminUser,
        message,
        status: "success",
        mode: "manual",
      });
    } catch (logErr) {
      logWarning = logErr instanceof Error ? logErr.message : String(logErr);
    }
    return jsonResponse({
      ok: true,
      message: "Nightbot으로 공지를 전송했습니다.",
      sent,
      actor: adminUser,
      ...(logWarning
        ? {
          logWarning:
            `전송은 성공했지만 기록 저장에 실패했습니다: ${logWarning}`,
        }
        : {}),
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    try {
      await recordAnnouncementAttempt(blob, {
        channel,
        actor: adminUser,
        message,
        status: "failure",
        mode: "manual",
        error,
      });
    } catch {
      // 실제 Nightbot 오류를 가리지 않도록 기록 실패는 여기서 무시한다.
    }
    // 502 는 val.run 앞단(Cloudflare)이 오류 페이지로 바꿔버리므로 200 + ok:false 로 보낸다.
    return jsonResponse({ ok: false, error }, 200);
  }
}
// 텔레그램 /say (tg_commands.ts). 관리 화면 "공지 보내기"와 같다: 검사 → Nightbot 전송 → 전송 로그·기록.
// 모든 기능 점검 중에도 보낸다. (사람이 직접 보낸 공지이므로. 관리 화면과 같음)
export async function sendChatAnnouncement(
  blob: BlobStore,
  url: URL,
  channel: string,
  raw: string,
  actor: string,
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  let message = "";
  try {
    message = validateAnnouncementMessage(raw);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  try {
    await sendNightbotAnnouncement(blob, url, message);
    await recordAnnouncementAttempt(blob, {
      channel,
      actor,
      message,
      status: "success",
      mode: "manual",
    })
      .catch(() => {});
    return { ok: true, text: NIGHTBOT_ANNOUNCE_PREFIX + message };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await recordAnnouncementAttempt(blob, {
      channel,
      actor,
      message,
      status: "failure",
      mode: "manual",
      error,
    })
      .catch(() => {});
    return { ok: false, error };
  }
}

export async function handleAnnouncementAdminData(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "GET") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "GET",
    });
  }
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  const requestedChannel = url.searchParams.get("ch");
  const channel = requestedChannel
    ? getValidatedChannel(requestedChannel)
    : null;
  if (requestedChannel && !channel) {
    return jsonResponse(
      { ok: false, error: "유효하지 않은 채널명입니다." },
      400,
    );
  }

  const [presets, schedules, logs] = await Promise.all([
    readAnnouncementPresets(blob),
    readAnnouncementSchedules(blob),
    readAnnouncementLogs(blob),
  ]);
  const channelSchedules = channel
    ? schedules.filter((s) => s.channel === channel)
    : schedules;
  const channelLogs = channel
    ? logs.filter((l) => l.channel === channel)
    : logs;
  return jsonResponse({
    ok: true,
    presets: presets.slice().reverse(),
    schedules: channelSchedules.slice().reverse().slice(0, 30),
    logs: channelLogs.slice().reverse().slice(0, 20),
    currentAdmin: adminUser,
  });
}

export async function handleAnnouncementPreset(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  if (!body) {
    return jsonResponse(
      { ok: false, error: "올바른 JSON body가 필요합니다." },
      400,
    );
  }
  const action = String(body.action ?? "");
  return await withAnnounceGuard(blob, async () => {
    const presets = await readAnnouncementPresets(blob);

    if (action === "add") {
      let message = "";
      try {
        message = validateAnnouncementMessage(body.message);
      } catch (err) {
        return jsonResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }, 400);
      }
      if (
        presets.some((p) => p.message.toLowerCase() === message.toLowerCase())
      ) {
        return jsonResponse({
          ok: false,
          error: "이미 같은 문구가 프리셋에 있습니다.",
        }, 409);
      }
      presets.push({
        id: crypto.randomUUID(),
        message,
        createdAt: new Date().toISOString(),
        createdBy: adminUser,
      });
      await blob.setJSON(
        ANNOUNCEMENT_PRESET_KEY,
        sanitizeAnnouncementPresets(presets),
      );
      return jsonResponse({ ok: true, message: "프리셋에 저장했습니다." });
    }

    if (action === "delete") {
      const id = String(body.id ?? "");
      const next = presets.filter((p) => p.id !== id);
      if (next.length === presets.length) {
        return jsonResponse(
          { ok: false, error: "프리셋을 찾지 못했습니다." },
          404,
        );
      }
      await blob.setJSON(ANNOUNCEMENT_PRESET_KEY, next);
      return jsonResponse({ ok: true, message: "프리셋을 삭제했습니다." });
    }

    return jsonResponse(
      { ok: false, error: "지원하지 않는 프리셋 작업입니다." },
      400,
    );
  });
}

export async function handleAnnouncementSchedule(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  const adminUser = await getAuthenticatedAdminUser(req);
  if (!adminUser) return unauthorizedResponse();
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  if (!body) {
    return jsonResponse(
      { ok: false, error: "올바른 JSON body가 필요합니다." },
      400,
    );
  }
  const action = String(body.action ?? "create");
  return await withAnnounceGuard(blob, async () => {
    const schedules = await readAnnouncementSchedules(blob);

    if (action === "create") {
      const channel = getValidatedChannel(body.channel);
      if (!channel) {
        return jsonResponse(
          { ok: false, error: "유효하지 않은 채널명입니다." },
          400,
        );
      }
      let message = "";
      try {
        message = validateAnnouncementMessage(body.message);
      } catch (err) {
        return jsonResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }, 400);
      }
      const scheduledMs = Date.parse(String(body.scheduledAt ?? ""));
      const now = Date.now();
      if (!Number.isFinite(scheduledMs)) {
        return jsonResponse({
          ok: false,
          error: "예약 시간을 올바르게 입력해주세요.",
        }, 400);
      }
      if (scheduledMs < now + MIN_SCHEDULE_LEAD_MS) {
        return jsonResponse({
          ok: false,
          error: "예약 시간은 현재보다 최소 10초 뒤여야 합니다.",
        }, 400);
      }
      if (scheduledMs > now + MAX_SCHEDULE_AHEAD_MS) {
        return jsonResponse({
          ok: false,
          error: "예약은 최대 180일 뒤까지 설정할 수 있습니다.",
        }, 400);
      }
      if (schedules.filter(isActiveSchedule).length >= MAX_ANNOUNCEMENT_SCHEDULES) {
        return jsonResponse({ ok: false, error: `대기·전송 중인 공지가 ${MAX_ANNOUNCEMENT_SCHEDULES}건입니다. 기존 예약을 취소하거나 전송된 뒤 다시 등록해 주세요.` }, 409);
      }
      const schedule: AnnouncementSchedule = {
        id: crypto.randomUUID(),
        channel,
        message,
        scheduledAt: new Date(scheduledMs).toISOString(),
        createdAt: new Date().toISOString(),
        createdBy: adminUser,
        status: "pending",
      };
      schedules.push(schedule);
      await blob.setJSON(
        ANNOUNCEMENT_SCHEDULE_KEY,
        sanitizeAnnouncementSchedules(schedules),
      );
      return jsonResponse({
        ok: true,
        message: "공지를 예약했습니다.",
        schedule,
      });
    }

    if (action === "cancel") {
      const id = String(body.id ?? "");
      const target = schedules.find((s) => s.id === id);
      if (!target) {
        return jsonResponse(
          { ok: false, error: "예약을 찾지 못했습니다." },
          404,
        );
      }
      if (target.status !== "pending") {
        return jsonResponse({
          ok: false,
          error: "대기 중인 예약만 취소할 수 있습니다.",
        }, 409);
      }
      target.status = "cancelled";
      target.error = `관리자 ${adminUser} 취소`;
      await blob.setJSON(
        ANNOUNCEMENT_SCHEDULE_KEY,
        sanitizeAnnouncementSchedules(schedules),
      );
      return jsonResponse({ ok: true, message: "예약을 취소했습니다." });
    }

    return jsonResponse(
      { ok: false, error: "지원하지 않는 예약 작업입니다." },
      400,
    );
  });
}
// 예약 하나의 상태를 바꾼다. 항상 최신 목록을 다시 읽어서 그 예약만 고친다.
// mutate 가 false 를 돌려주면 저장하지 않는다. 반환값: 고친 예약 (없거나 안 고쳤으면 null)
async function patchSchedule(
  blob: BlobStore,
  id: string,
  mutate: (target: AnnouncementSchedule) => boolean,
): Promise<AnnouncementSchedule | null> {
  return await withAnnounceGuard(blob, async () => {
    const schedules = await readAnnouncementSchedules(blob);
    const target = schedules.find((s) => s.id === id);
    if (!target || !mutate(target)) return null;
    await blob.setJSON(
      ANNOUNCEMENT_SCHEDULE_KEY,
      sanitizeAnnouncementSchedules(schedules),
    );
    return { ...target };
  });
}

function isDueForSending(s: AnnouncementSchedule, now: number): boolean {
  if (s.status === "pending") return Date.parse(s.scheduledAt) <= now;
  if (s.status !== "sending" || !s.sendingAt) return false;
  // 보내다가 멈춘 예약은 5분 뒤 다시 보낸다.
  return now - Date.parse(s.sendingAt) >= ANNOUNCEMENT_SENDING_STALE_MS;
}

// run-due 잠금 안에서 호출된다. (handleAnnouncementRunDue 참고)
const FULL_PAUSE_ERROR = "모든 기능 점검 중이라 보내지 않았어요.";

async function processDueAnnouncements(
  blob: BlobStore,
  url: URL,
): Promise<{ processed: number; sent: number; failed: number }> {
  const schedules = await readAnnouncementSchedules(blob);
  const logs = await readAnnouncementLogs(blob);
  // 모든 기능 점검 중이면 때가 된 예약 공지를 보내지 않고 "실패(점검 중)"로 남긴다.
  // (점검이 끝난 뒤 한꺼번에 늦게 나가지 않게)
  const paused = (await getMaintenanceState(blob)).full;
  const due = schedules
    .filter((s) => isDueForSending(s, Date.now()))
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
    .slice(0, MAX_DUE_ANNOUNCEMENTS_PER_RUN);

  let processed = 0;
  let sent = 0;
  let failed = 0;
  for (const candidate of due) {
    const alreadySent = logs.some((log) =>
      log.scheduleId === candidate.id && log.status === "success"
    );
    if (alreadySent) {
      await patchSchedule(blob, candidate.id, (t) => {
        t.status = "sent";
        t.sentAt = t.sentAt || new Date().toISOString();
        t.sendingAt = undefined;
        t.error = undefined;
        return true;
      });
      continue;
    }

    // 보내기 직전에 최신 상태를 다시 확인하고 "보내는 중"으로 표시한다.
    // (그 사이 관리자가 취소했으면 보내지 않는다)
    const target = await patchSchedule(blob, candidate.id, (t) => {
      if (!isDueForSending(t, Date.now())) return false;
      t.status = "sending";
      t.sendingAt = new Date().toISOString();
      t.error = undefined;
      return true;
    });
    if (!target) continue;

    if (processed > 0) await sleep(5200); // Nightbot 전송 제한(5초당 1회)
    processed++;

    let error = "";
    try {
      if (paused) throw new Error(FULL_PAUSE_ERROR);
      await sendNightbotAnnouncement(blob, url, target.message);
      sent++;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      failed++;
    }
    await patchSchedule(blob, target.id, (t) => {
      t.status = error ? "failed" : "sent";
      t.sentAt = new Date().toISOString();
      t.sendingAt = undefined;
      t.error = error ? error.slice(0, 500) : undefined;
      return true;
    });
    try {
      await recordAnnouncementAttempt(blob, {
        channel: target.channel,
        actor: target.createdBy,
        message: target.message,
        status: error ? "failure" : "success",
        mode: "scheduled",
        scheduleId: target.id,
        scheduledAt: target.scheduledAt,
        ...(error ? { error } : {}),
      });
    } catch {
      // 전송 결과는 이미 예약에 남았으므로 로그 저장 실패로 다시 보내지 않는다.
    }
  }
  return { processed, sent, failed };
}

export async function handleAnnouncementRunDue(
  req: Request,
  url: URL,
  blob: BlobStore,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, {
      Allow: "POST",
    });
  }
  const adminUser = await getAuthenticatedAdminUser(req);
  const cronKey = checkAnnouncementCronKey(req);
  if (!adminUser && !cronKey) return forbiddenResponse();
  if (adminUser && !cronKey && !sameOrigin(req, url)) {
    return forbiddenResponse();
  }
  // CF 워커는 x-announcement-key 헤더 권장. ?key= 는 호환용으로 Warning만 보낸다.
  const queryKeyWarn: Record<string, string> =
    cronKey && usedQueryKey(req, ["x-announcement-key"])
      ? {
        Warning:
          '299 - "query ?key= is deprecated, use x-announcement-key header"',
      }
      : {};

  try {
    // 다른 요청(다른 프로세스 포함)이 이미 돌고 있으면 이번에는 건너뛴다. 1분 뒤 다시 온다.
    const run = await withBlobLease(
      blob,
      ANNOUNCE_RUN_LEASE_KEY,
      ANNOUNCE_RUN_LEASE_MS,
      async () => {
        const result = await processDueAnnouncements(blob, url);
        let reminderSent = 0;
        try {
          // 방금 예약 공지를 보냈다면 Nightbot 연속 전송 제한을 피해서 잠깐 쉰다.
          if (result.processed > 0) await sleep(5200);
          reminderSent = (await processStreamReminders(blob, url)).sent;
          await reportResolved(blob, "stream_reminder");
        } catch (err) {
          console.error("방송 시간 알림 오류:", String(err));
          await reportProblem(blob, "stream_reminder", "방송 시간 알림 오류", {
            quote: String(err),
            hint: "YOUTUBE_API_KEY와 YouTube API 하루 할당량을 확인해 주세요.",
          }, { level: "warning" });
        }
        // 라이브 채팅 하이라이트 수집 (YT_CHAT_ENABLED 켜졌고 방송 중일 때만). 실패해도 run-due 는 계속.
        try {
          if (chatEnabled()) {
            const st = await getJSONOr<
              { videoId?: string; startedAt?: string; live?: boolean } | null
            >(blob, STREAM_REMINDER_STATE_KEY, null);
            if (st?.videoId && st.startedAt && st.live !== false) {
              const { messages } = await pollLiveChat(blob, url, st);
              // 읽기 전용 소비자: 투표 집계 · 명령 통계 · 모더레이션 · 시청자 신고 · 시청자 참여
              const { modHits, reports, timeouts, quizWinner } = await ingestChatConsumers(
                blob,
                st.videoId,
                messages,
              );
              if (quizWinner) {
                await notifyAlert(blob, "info", "🎯 퀴즈 정답자 탄생!", {
                  lines: [
                    `1등: **${formatMention(quizWinner.author)}** (${quizWinner.elapsedSec}초 컷!)`,
                    `정답: \`${quizWinner.text}\``,
                    "스피드 퀴즈가 성공적으로 마감되었습니다.",
                  ],
                });
              }
              if (moderationEnabled()) {
                if (modHits.length) {
                  await reportProblem(blob, "ytchat_mod", "⚠️ 채팅 위반 의심 감지", {
                    lines: formatModHits(modHits),
                    hint: "자동 삭제는 하지 않았어요. 필요하면 `/ban` 으로 직접 조치하세요.",
                  }, { level: "warning" });
                } else {
                  await reportResolved(blob, "ytchat_mod");
                }
              }
              // 시청자 신고 알림: Nightbot 실시간 !신고(report.ts) 도입으로 중복 방지를 위해 기본 비활성화.
              // (필요 시 YT_REPORT_ALERT=1 로 켤 수 있음)
              if (reportAlertEnabled()) {
                for (const r of reports) {
                  await notifyAlert(blob, "warning", "🚨 시청자 신고 접수", {
                    lines: formatReportAlert(r),
                  });
                }
              }
              // 자동 채금: 신고 누적 또는 도배 감지 대상을 채팅 금지
              for (const t of timeouts) {
                const isPermanent = t.kind === "permanent";
                const banKind = isPermanent ? "permanent" : "timeout";
                const durSec = isPermanent ? 0 : (t.durationSeconds || timeoutSeconds());
                const mins = Math.round(durSec / 60);
                const nameHint = t.author || t.target;
                try {
                  const b = await banUser(
                    blob,
                    url,
                    t.target,
                    banKind,
                    durSec,
                    t.reason || (isPermanent
                      ? `제재 누적 (영구 숨김)`
                      : `시청자 신고 ${t.count}명 누적 (${t.step || 1}차 누적 채금, ${mins}분)`),
                    nameHint,
                  );
                  const displayName = b.displayName || nameHint || t.target;
                  await notifyAlert(blob, isPermanent ? "critical" : "warning", t.alertTitle || (isPermanent ? "🚨 자동 영구 숨김 (/ban)" : "⛔ 자동 채금 (신고 누적)"), {
                    lines: [
                      `대상: **${formatMention(displayName)}** (${b.channelId})`,
                      t.alertDetail || (isPermanent
                        ? `제재 누적 → **채널에서 사용자 영구 숨김(/ban)** 적용`
                        : `신고 ${t.count}명 누적 (${t.step || 1}차) → **${mins}분 채팅 금지** 적용`),
                      isPermanent ? "차단 해제하려면 `/unban 대상`" : "풀려면 `/unban 대상`. 오조치면 `/unban` 후 설정 조정.",
                    ],
                  });
                } catch (err) {
                  await notifyAlert(blob, "warning", isPermanent ? "자동 영구 숨김 실패" : "자동 채금 실패", {
                    lines: [
                      `대상: **${formatMention(t.author || t.target)}** (${t.reason || (isPermanent ? "영구 숨김" : `신고 ${t.count}명`)})`,
                      `사유: ${String(err).slice(0, 140)}`,
                      "대상을 못 찾았을 수 있어요. `/ban 대상` 으로 직접 조치하세요.",
                    ],
                  });
                }
              }
            }
          }
        } catch (err) {
          console.error("라이브 채팅 폴링 오류:", String(err));
        }
        // 도배 채금 60분 상향 소급 적용 1회 자동 실행
        try {
          const appliedKey = "retroactive_spam_60m_applied";
          if (!(await blob.getJSON(appliedKey))) {
            await blob.setJSON(appliedKey, { at: new Date().toISOString() });
            await applyRetroactiveSpamTimeouts(blob, url, 3600);
          }
        } catch (err) {
          console.error("소급 채금 자동 점검 오류:", String(err));
        }
        // 방송이 끝난 뒤 하이라이트를 VOD 댓글로 1회 작성 (YT_VOD_COMMENT=1 일 때만). 실패해도 계속.
        try {
          if (chatEnabled() && vodCommentEnabled()) {
            await maybePostVodHighlightComment(blob, url);
          }
        } catch (err) {
          console.error("VOD 하이라이트 댓글 오류:", String(err));
        }
        return { ...result, reminderSent };
      },
    );
    if (!run.ran) {
      return jsonResponse(
        {
          ok: true,
          skipped: true,
          processed: 0,
          sent: 0,
          failed: 0,
          reminderSent: 0,
          message: "다른 요청이 예약 공지를 처리하는 중이라 건너뛰었습니다.",
        },
        200,
        queryKeyWarn,
      );
    }
    return jsonResponse({ ok: true, ...run.value }, 200, queryKeyWarn);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }, 500);
  }
}
// ─── 방송 시간 알림 (리방 안내) ───────────────────────────────
// run-due 가 호출될 때마다(= Cloudflare 크론 1분마다) 같이 확인한다.
// YouTube API 는 5분에 한 번만 부른다. (호출당 할당량 2, 하루 약 576)
// 11시간 50분 안내만 보내기 직전에 한 번 더 확인한다. (방송당 할당량 2 추가)
//   리방을 11시간 45~50분 사이에 하면 5분 확인으로는 이전 방송이 끝난 것을 아직 모를 수 있어서,
//   "다시보기 없음" 안내가 새 방송 채팅에 잘못 나가지 않게 막는다.
// 방송이 9·10·11시간, 11시간 20·30·40분, 11시간 50분을 넘으면 각각 한 번씩만 공지하고, 새 방송(다른 영상 ID)이면 처음부터 다시 센다.
// 방송이 안 잡힌 확인이 끼어도 보낸 기록은 지우지 않는다. (YouTube 가 잠깐 빈 결과를 줘도
// 같은 방송이 다시 잡혔을 때 이미 보낸 알림을 또 보내지 않게)
//
// 텔레그램 🟣 방송 알림 (Ver. 0.1.7, notify.ts notifyEvent "stream", 설정 탭에서 끌 수 있음)
//   방송 시작 : 새 방송(다른 영상 ID)이 잡히면. 제목·시작 시각·주소. 늦게 잡혔으면 "N분 전 시작"
//   방송 시간 안내: 위의 리방 안내 채팅 공지를 보낼 때 같이. (loud 인 11시간 = 리방 1시간 전만 소리)
//   방송 종료 : 방송이 "두 번 연달아"(5분 간격) 안 잡히면 끝난 것으로 본다. 방송 시간(시작~끝)을 적는다.
//               한 번만 안 잡혔다가 다시 잡히면 종료로 치지 않는다. (YouTube 가 잠깐 빈 결과를 주는 경우)
//               끝난 시각은 YouTube 가 알려 준 actualEndTime, 없으면 처음 안 잡힌 확인 시각.
//   YouTube 추가 호출은 없다. (영상 조회에 snippet 을 같이 받아 제목을 얻는다. 할당량은 그대로 1)
//   배포 전에 이미 끝난 방송·하루가 넘은 방송은 종료 알림을 보내지 않는다. (옛 기록으로 엉뚱한 알림이 가지 않게)
const STREAM_REMINDER_STATE_KEY = "stream_reminder_state";
// 방송 시간 알림을 보낼 채널 = 기본 채널 (shared.ts)
const STREAM_REMINDER_CHANNEL = PRIMARY_CHANNEL;
// 리방 알림 대상 유튜브 채널 ID. YOUTUBE_CHANNEL_ID 환경 변수로 바꿀 수 있다.
const YOUTUBE_CHANNEL_ID = (Deno.env.get("YOUTUBE_CHANNEL_ID") || "").trim() ||
  "UC1LiqB9tfyRge5fZ2-7BTVQ";
// 기존 5분 -> 50초. 1분마다 호출되는 크론(run-due) 주기마다 매번 YouTube 방송 상태를 확인한다.
export const STREAM_CHECK_INTERVAL_MS = 50 * 1000;
const STREAM_REMINDER_LATE_LIMIT_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
// 종료 알림은 끝난 지 이 시간 안에 확인됐을 때만 보낸다.
const STREAM_END_NOTICE_LIMIT_MS = 2 * HOUR_MS;
// 시작 뒤 이 시간이 지난 방송은 종료 알림을 보내지 않는다. (YouTube 방송은 12시간을 넘지 않는다)
const STREAM_MAX_MS = 24 * HOUR_MS;
// hours   : 방송 시작 뒤 몇 시간에 보낼지. 보낸 기록(sentHours)에 이 값이 그대로 남는다.
//           9·10·11 은 예전 기록과 맞추려고 그대로 두고, 11시간 50분은 11 + 50/60 (= 11.8333…) 이다.
// label   : 텔레그램·/stream 에 보이는 이름
// loud    : 텔레그램 알림에 소리를 낸다. (예전처럼 리방 1시간 전만)
// recheck : 보내기 직전에 YouTube 를 한 번 더 확인한다. (위 설명 참고)
type StreamReminder = {
  hours: number;
  label: string;
  message: string;
  loud?: true;
  recheck?: true;
};
const STREAM_REMINDERS: readonly StreamReminder[] = [
  { hours: 9, label: "9시간", message: "리방시간이 약 3시간 남았습니다." },
  { hours: 10, label: "10시간", message: "리방시간이 약 2시간 남았습니다." },
  {
    hours: 11,
    label: "11시간",
    message: "리방시간이 약 1시간 남았습니다.",
    loud: true,
  },
  { hours: 11 + 20 / 60, label: "11시간 20분", message: "리방시간이 약 30분 남았습니다." },
  { hours: 11 + 30 / 60, label: "11시간 30분", message: "리방시간이 약 20분 남았습니다." },
  { hours: 11 + 40 / 60, label: "11시간 40분", message: "리방시간이 약 10분 남았습니다." },
  {
    hours: 11 + 50 / 60,
    label: "11시간 50분",
    message: "현재 시점부터 다시보기 없습니다.",
    recheck: true,
  },
];
// 보낼 시각 (방송 시작 뒤 ms). 소수 시간 계산 오차를 없앤다.
const reminderMs = (r: StreamReminder) => Math.round(r.hours * HOUR_MS);

type StreamReminderState = {
  lastCheckAt?: string;
  live?: boolean; // 마지막 확인에서 방송 중이었는지 (없으면 예전 기록 = 방송 중으로 본다)
  videoId?: string;
  startedAt?: string;
  sentHours?: number[];
  title?: string; // 방송 제목 (텔레그램 알림용)
  offSince?: string; // 방송이 처음 안 잡힌 확인 시각 (두 번째에도 안 잡히면 종료)
  endedAt?: string; // YouTube 가 알려 준 끝난 시각
  endNotified?: string; // 종료를 확인(알림)한 영상 ID
};

type VideoInfo = { startedAt?: string; endedAt?: string; title?: string };

// 채널 업로드 목록 최근 5개를 보고, "방송 중"인 영상과 영상별 방송 시각을 돌려준다.
// extraVideoId: 기존 방송 중이던 영상 ID를 함께 조회하여 종료 시각(actualEndTime)을 즉시 확보한다.
export async function checkYouTube(
  apiKey: string,
  extraVideoId?: string,
): Promise<
  {
    live: { videoId: string; startedAt: string; title?: string } | null;
    videos: Record<string, VideoInfo>;
  }
> {
  const uploads = "UU" + YOUTUBE_CHANNEL_ID.slice(2);
  const listRes = await fetch(
    "https://www.googleapis.com/youtube/v3/playlistItems?" +
      new URLSearchParams({
        part: "contentDetails",
        playlistId: uploads,
        maxResults: "5",
        key: apiKey,
      }),
    { signal: AbortSignal.timeout(10_000) },
  );
  countYouTube(1); // 할당량 1단위 (API 탭 · 한도 경고용)
  if (!listRes.ok) throw new Error(`YouTube playlistItems ${listRes.status}`);
  const list = await listRes.json() as {
    items?: { contentDetails?: { videoId?: string } }[];
  };
  const ids = (list.items ?? [])
    .map((it) => it.contentDetails?.videoId)
    .filter((id): id is string => typeof id === "string");
  if (extraVideoId && !ids.includes(extraVideoId)) {
    ids.push(extraVideoId);
  }
  if (!ids.length) return { live: null, videos: {} };

  const vRes = await fetch(
    "https://www.googleapis.com/youtube/v3/videos?" +
      new URLSearchParams({
        // snippet(제목)을 같이 받아도 할당량은 호출당 1 그대로다.
        part: "liveStreamingDetails,snippet",
        id: ids.join(","),
        key: apiKey,
      }),
    { signal: AbortSignal.timeout(10_000) },
  );
  countYouTube(1);
  if (!vRes.ok) throw new Error(`YouTube videos ${vRes.status}`);
  const data = await vRes.json() as {
    items?: {
      id?: string;
      snippet?: { title?: string };
      liveStreamingDetails?: {
        actualStartTime?: string;
        actualEndTime?: string;
      };
    }[];
  };
  const videos: Record<string, VideoInfo> = {};
  let live: { videoId: string; startedAt: string; title?: string } | null =
    null;
  for (const v of data.items ?? []) {
    if (!v.id) continue;
    const d = v.liveStreamingDetails;
    const title = typeof v.snippet?.title === "string"
      ? v.snippet.title
      : undefined;
    videos[v.id] = {
      startedAt: d?.actualStartTime,
      endedAt: d?.actualEndTime,
      title,
    };
    if (!live && d?.actualStartTime && !d.actualEndTime) {
      live = { videoId: v.id, startedAt: d.actualStartTime, title };
    }
  }
  return { live, videos };
}

// 한국시간 "HH:MM" (날짜가 다르면 "MM.DD HH:MM")
function kstClock(iso: string, sameDayAs?: string): string {
  const t = toKstIso(iso);
  const time = t.slice(11, 16);
  if (!sameDayAs || toKstIso(sameDayAs).slice(0, 10) === t.slice(0, 10)) return time;
  return `${t.slice(5, 7)}.${t.slice(8, 10)} ${time}`;
}

// 텔레그램 /stream · /today (tg_commands.ts). 저장해 둔 확인 결과만 읽는다. (YouTube 를 새로 부르지 않음)
// YouTube 방송은 12시간을 넘길 수 없어서 "리방까지" = 12시간 - 방송 시간.
const STREAM_LIMIT_MS = 12 * HOUR_MS;
export async function streamStatus(
  blob: BlobStore,
): Promise<{ live: boolean; title: string; suffix: string; lines: string[] }> {
  if (!Deno.env.get("YOUTUBE_API_KEY")?.trim()) {
    return {
      live: false,
      title: "방송 확인 꺼짐",
      suffix: "",
      lines: ["YOUTUBE_API_KEY 가 없어서 방송을 확인하지 않아요."],
    };
  }
  const s = (await getJSONOr<StreamReminderState | null>(
    blob,
    STREAM_REMINDER_STATE_KEY,
    null,
  )) ?? {};
  const now = Date.now();
  const checked = s.lastCheckAt
    ? `마지막 확인 ${spanText(now - Date.parse(s.lastCheckAt))} 전`
    : "아직 확인 전";
  const live = !!s.videoId && !!s.startedAt && s.live !== false;
  if (live) {
    const elapsed = now - Date.parse(s.startedAt!);
    const left = STREAM_LIMIT_MS - elapsed;
    const next = STREAM_REMINDERS.find((r) =>
      !(s.sentHours ?? []).includes(r.hours) && elapsed < reminderMs(r)
    );
    return {
      live: true,
      title: "방송 중",
      suffix: `${spanText(elapsed)}째`,
      lines: [
        s.title ?? "",
        `시작 ${kstClock(s.startedAt!)}`,
        left > 0
          ? `리방까지 약 ${spanText(left)} (12시간 기준)`
          : "12시간이 지났어요",
        next
          ? `다음 안내: ${next.label} (${
            kstClock(
              new Date(Date.parse(s.startedAt!) + reminderMs(next))
                .toISOString(),
            )
          })`
          : "",
        s.videoId ? `https://youtu.be/${s.videoId}` : "",
        checked,
      ],
    };
  }
  const end = s.endedAt ?? s.offSince;
  return {
    live: false,
    title: "방송 중 아님",
    suffix: "",
    lines: [
      s.startedAt && end
        ? `지난 방송: ${kstClock(s.startedAt, end)} ~ ${
          kstClock(end, s.startedAt)
        } (${spanText(Date.parse(end) - Date.parse(s.startedAt))})`
        : "",
      s.startedAt && end ? (s.title ?? "") : "",
      checked,
    ],
  };
}

function notifyStreamStart(
  blob: BlobStore,
  s: StreamReminderState,
  now: number,
): Promise<void> {
  const started = s.startedAt ?? new Date(now).toISOString();
  const late = now - Date.parse(started);
  return notifyEvent(blob, "stream", "라이브 방송 송출 시작", {
    facts: [kstClock(started) ? `시작: ${kstClock(started)}` : "", "📺 YouTube Live"].filter(Boolean),
    lines: [
      s.title ? `🎬 방송 제목: **${s.title}**` : "",
      late >= 10 * 60_000 ? `⚠️ ${spanText(late)} 전에 시작됨 (지연 감지)` : "",
      s.videoId ? `🔗 바로가기: https://youtu.be/${s.videoId}` : "",
      "⚡ 스택 집계 및 실시간 후원 연동 활성화",
    ].filter(Boolean),
  }, { suffix: kstClock(started) });
}

function notifyStreamEnd(
  blob: BlobStore,
  s: StreamReminderState,
  endIso: string,
): Promise<void> {
  const start = s.startedAt ?? endIso;
  const duration = spanText(Date.parse(endIso) - Date.parse(start));
  return notifyEvent(blob, "stream", "라이브 방송 종료", {
    facts: [`총 방송 시간: ${duration}`, "📺 YouTube Live"],
    lines: [
      `🕒 송출 기간: ${kstClock(start)} ~ ${kstClock(endIso, start)}`,
      s.title ? `🎬 방송 제목: **${s.title}**` : "",
      "오늘도 방송 수고 많으셨습니다!",
    ].filter(Boolean),
  }, { suffix: duration });
}

// 방송 결산 카드를 만든다. (데이터는 부르는 쪽이 읽어서 넘긴다 — 테스트하기 좋게 순수 함수로)
export function buildStreamSettlement(
  s: StreamReminderState,
  endIso: string,
  donation: DonationToday,
  stack: Record<string, number>,
  engagement?: {
    attendanceFirst?: string;
    topChatters?: { author: string; count: number }[];
  },
): { title: string; suffix: string; body: { facts: string[]; lines: string[] } } {
  const start = s.startedAt ?? endIso;
  const duration = spanText(Date.parse(endIso) - Date.parse(start));
  const items = Object.entries(donation.items).filter(([, n]) => n);
  const lines = [
    `🕒 ${kstClock(start)} ~ ${kstClock(endIso, start)}`,
    `💸 후원 ${donation.count}건 · ${won(donation.won)}` +
      (donation.count
        ? ` (바로 적립 ${donation.matched} · 선택 대기 ${donation.pending} · 단가 아님 ${donation.ignored})`
        : ""),
    items.length
      ? `➕ 적립: ${items.map(([it, n]) => `${label(it)} +${roundAmount(n)}`).join(" · ")}`
      : "➕ 후원으로 적립한 것 없음",
    `📦 ${formatStackForChat(stack).replace(/^📢\s*/, "")}`,
  ];
  if (engagement?.attendanceFirst) {
    lines.push(`🥇 오늘 출석 1등: ${formatMention(engagement.attendanceFirst)}`);
  }
  lines.push("오늘도 방송 수고 많으셨습니다! 🎉");
  return {
    title: "방송 결산",
    suffix: duration,
    body: {
      facts: [`총 방송 시간: ${duration}`, s.title ? `🎬 ${s.title}` : "📺 YouTube Live"],
      lines,
    },
  };
}

// ── [기능 OFF] 방송 종료 후 정산/결산 카드 알림 비활성화 (2.4.20) ──
// 2.4.24 시스템 복구: 결산 카드 활성화 (수맘 제외)
export const SETTLEMENT_CARD_ENABLED = true;
// 방송이 끝나면 오늘(방송일) 후원·스택을 모아 결산 카드를 텔레그램으로 보낸다.
async function notifyStreamSettlement(
  blob: BlobStore,
  s: StreamReminderState,
  endIso: string,
): Promise<void> {
  if (!SETTLEMENT_CARD_ENABLED) return;
  try {
    const [donation, stack, attendance, chatAct] = await Promise.all([
      readDonationToday(blob, PRIMARY_CHANNEL),
      readStack(blob, PRIMARY_CHANNEL),
      readAttendanceState(blob).catch(() => ({ dayKey: "", entries: {}, total: 0 })),
      readChatActivityState(blob).catch(() => ({ authors: {} })),
    ]);
    const topChatters = getTopChatters(chatAct, 10);
    const topAttendance = Object.values(attendance.entries).find((e) => e.seq === 1);
    const card = buildStreamSettlement(s, endIso, donation, stack, {
      attendanceFirst: topAttendance?.author,
      topChatters,
    });
    await notifyEvent(blob, "stream", card.title, card.body, { suffix: card.suffix });
  } catch (err) {
    console.error("방송 결산 전송 실패:", String(err));
  }
}

/**
 * 방송 종료 후 VOD에 등록할 하이라이트 타임라인 및 수맘 댓글 생성
 * [기능 OFF] VOD 댓글 작성 기능 전면 비활성화 (2.4.20)
 * 2.4.24 시스템 복구: 하이라이트 타임라인 VOD 댓글 활성화 (수맘 제외)
 */
export const VOD_COMMENTS_ENABLED = true;
export function prepareVodComments(
  highlights: Highlight[] | undefined | null,
  _chatAct?: ChatActivityState | undefined | null,
): { highlightComment: string | null; sumamComment: string | null } {
  if (!VOD_COMMENTS_ENABLED) {
    return {
      highlightComment: null,
      sumamComment: null,
    };
  }
  const hl = (highlights && highlights.length) ? formatHighlightComment(highlights).trim() : null;
  return {
    highlightComment: hl || null,
    sumamComment: null,
  };
}

// 방송이 끝난 뒤(종료 알림까지 나간 방송) 하이라이트 타임라인과 수맘 TOP 10을 각각 독립된 VOD 댓글로 1회 작성한다.
// 스패너(모더레이터) 계정으로 commentThreads.insert — 영상 주인이 아니어도 된다. YT_VOD_COMMENT=1 전용.
async function maybePostVodHighlightComment(blob: BlobStore, url: URL): Promise<void> {
  const state = await getJSONOr<StreamReminderState | null>(
    blob,
    STREAM_REMINDER_STATE_KEY,
    null,
  );
  // 종료가 확정된 방송만 (지금 방송 중이 아니고, 종료 알림까지 보낸 그 영상)
  if (!state || state.live !== false) return;
  const videoId = state.videoId;
  if (!videoId || state.endNotified !== videoId) return;

  const chat = await readChatState(blob);
  if (chat.videoId !== videoId) return; // 하이라이트가 이 방송 것이 아님
  if (chat.commentedVideoId === videoId) return; // 이미 처리함
  const highlights = chat.highlights ?? [];

  // 채팅 활력 집계 (수맘 TOP 10) 및 하이라이트 분리 댓글 생성
  const chatAct = await readChatActivityState(blob).catch(() => ({ authors: {} }));
  const { highlightComment, sumamComment } = prepareVodComments(highlights, chatAct);

  // 먼저 "처리함" 으로 표시해 매분 재시도·중복 댓글을 막는다. (실패 시 수동으로 다시 올리면 됨)
  chat.commentedVideoId = videoId;
  await blob.setJSON(YT_CHAT_STATE_KEY, chat);
  if (!highlightComment && !sumamComment) return; // 하이라이트도 수맘도 없으면 조용히 넘긴다

  const posted: string[] = [];
  const errors: string[] = [];

  // 1. 하이라이트 타임라인 독립 댓글 등록
  if (highlightComment) {
    try {
      await postVodComment(blob, url, videoId, highlightComment);
      posted.push(`방송 하이라이트 ${highlights.length}개`);
    } catch (err) {
      console.error("VOD 하이라이트 댓글 실패:", String(err));
      errors.push(`하이라이트 댓글: ${String(err).slice(0, 150)}`);
    }
  }

  // 2. 수맘 TOP 10 개별 분리 댓글 등록 (유튜브 API 연속 요청 완충을 위해 1초 대기)
  if (sumamComment) {
    if (highlightComment) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    try {
      await postVodComment(blob, url, videoId, sumamComment);
      posted.push("수맘 TOP 10");
    } catch (err) {
      console.error("VOD 수맘 댓글 실패:", String(err));
      errors.push(`수맘 TOP 10 댓글: ${String(err).slice(0, 150)}`);
    }
  }

  if (posted.length > 0) {
    await notifyAlert(blob, "info", "📺 VOD 댓글 작성 완료 (개별 분리)", {
      lines: [
        `${posted.join(" 및 ")} 댓글을 각각 별도 댓글로 다시보기에 올렸어요.`,
        `https://youtu.be/${videoId}`,
        highlightComment ? "댓글 속 시각을 누르면 그 장면으로 이동합니다." : "",
      ].filter(Boolean),
    });
  }

  if (errors.length > 0) {
    await notifyAlert(blob, "warning", "VOD 댓글 작성 실패", {
      lines: [
        `방송: https://youtu.be/${videoId}`,
        ...errors.map((e) => `사유: ${e}`),
        "영상에 댓글이 허용돼 있는지, 스패너 계정 토큰이 유효한지 확인해주세요.",
      ],
    });
  }
}

// 도배 채금 60분 상향 소급 적용 (최근 6시간 이내 대상자)
export async function applyRetroactiveSpamTimeouts(
  blob: BlobStore,
  url: URL,
  newDurationSeconds = 3600,
): Promise<{ updated: { channelId: string; displayName: string; banId: string }[] }> {
  const savedBans = await listSavedBans(blob).catch(() => []);
  const now = Date.now();
  const updated: { channelId: string; displayName: string; banId: string }[] = [];

  const targets = savedBans.filter((b) =>
    b.kind === "timeout" &&
    b.seconds < newDurationSeconds &&
    (now - b.at) < 6 * 3600 * 1000
  );

  for (const t of targets) {
    try {
      const b = await banUser(
        blob,
        url,
        t.channelId,
        "timeout",
        newDurationSeconds,
        `도배 채금 ${Math.round(newDurationSeconds / 60)}분 상향 소급 적용`,
        t.displayName,
      );
      const displayName = b.displayName || t.displayName || t.channelId;
      updated.push({
        channelId: b.channelId,
        displayName,
        banId: b.banId,
      });
      await notifyAlert(blob, "warning", "⛔ 도배 채금 60분 상향 소급 적용", {
        lines: [
          `대상: **${formatMention(displayName)}** (${b.channelId})`,
          `도배 자동 채금 기준 변경(5분 ➔ **${Math.round(newDurationSeconds / 60)}분**)에 따라 기존 대상자에게 **60분 채팅 금지**가 소급 적용되었습니다.`,
        ],
      });
    } catch (err) {
      console.error(`소급 채금 적용 실패 (${t.channelId}):`, String(err));
    }
  }

  return { updated };
}

// 방송이 안 잡혔을 때: 종료 상태를 판별하여 종료 알림을 반환한다.
// 저장은 부르는 쪽이 한다.
export function markStreamOff(
  state: StreamReminderState,
  videos: Record<string, VideoInfo>,
  now: number,
): { endIso: string } | null {
  const wasLive = state.live !== false;
  state.live = false;
  const id = state.videoId;
  if (!id || state.endNotified === id) return null;
  const endedAt = videos[id]?.endedAt;
  if (endedAt) {
    // 유튜브 API가 명시적인 actualEndTime을 반환했으면 보류 없이 즉각 종료 알림을 보낸다.
    state.endedAt = endedAt;
    state.endNotified = id;
    delete state.offSince;
    if (!state.startedAt) return null;
    const fresh = now - Date.parse(endedAt) <= STREAM_END_NOTICE_LIMIT_MS &&
      now - Date.parse(state.startedAt) <= STREAM_MAX_MS;
    return fresh ? { endIso: endedAt } : null;
  }
  if (wasLive && !state.offSince) {
    state.offSince = new Date(now).toISOString(); // API 일시 미응답 대비: 1회차 보류 (다음 50초 점검에서 재확인)
    return null;
  }
  // 두 번째로 안 잡힘 (또는 배포 전 기록이라 첫 안 잡힘 시각이 없음) → 종료로 확인
  const endIso = state.endedAt ?? state.offSince;
  state.endNotified = id;
  if (endIso) state.endedAt = endIso; // /stream 의 "지난 방송"에 쓴다
  delete state.offSince;
  if (!endIso || !state.startedAt) return null;
  const fresh = now - Date.parse(endIso) <= STREAM_END_NOTICE_LIMIT_MS &&
    now - Date.parse(state.startedAt) <= STREAM_MAX_MS;
  return fresh ? { endIso } : null;
}

// YouTube 에 방송 상태를 물어 state 를 고치고 저장한다. (방송 시작·종료 텔레그램 알림도 여기서)
// 50초마다 하는 확인과 recheck 안내 직전 확인이 같이 쓴다.
// 반환값: 지금 방송 중인 영상 ID (방송 중이 아니면 null)
export async function refreshStreamState(
  blob: BlobStore,
  state: StreamReminderState,
  apiKey: string,
  now: number,
): Promise<string | null> {
  const { live, videos } = await checkYouTube(apiKey, state.videoId);
  state.lastCheckAt = new Date(now).toISOString();
  if (!live) {
    // 영상 ID·보낸 기록은 남겨 두고, 방송 중이 아니라는 것만 적는다.
    const ended = markStreamOff(state, videos, now);
    await blob.setJSON(STREAM_REMINDER_STATE_KEY, state);
    if (ended) {
      await notifyStreamEnd(blob, state, ended.endIso);
      await notifyStreamSettlement(blob, state, ended.endIso); // 종료 직후 오늘 결산 카드
    }
    return null;
  }
  state.live = true;
  const isNew = live.videoId !== state.videoId;
  if (isNew) {
    // 새 방송 → 처음부터 다시 센다.
    state.videoId = live.videoId;
    state.sentHours = [];
    delete state.endNotified;
    delete state.endedAt;
    // 새 방송 시작 시 시청자 신고 누적 집계 및 자동채금 이력 초기화
    try {
      await blob.setJSON(REPORTS_KEY, { videoId: live.videoId, targets: {} });
    } catch { /* 무시 */ }
  }
  delete state.offSince; // 다시 잡혔다 (잠깐 안 잡힌 것은 종료가 아님)
  state.startedAt = live.startedAt;
  if (live.title) state.title = live.title;
  await blob.setJSON(STREAM_REMINDER_STATE_KEY, state);
  if (isNew) await notifyStreamStart(blob, state, now);
  return live.videoId;
}

// run-due 잠금 안에서 호출된다. (handleAnnouncementRunDue 참고) 테스트용으로 내보낸다.
export async function processStreamReminders(
  blob: BlobStore,
  url: URL,
  forceCheck = false,
): Promise<{ sent: number; checked?: boolean }> {
  {
    const apiKey = Deno.env.get("YOUTUBE_API_KEY")?.trim();
    if (!apiKey) return { sent: 0, checked: false };

    const state = (await getJSONOr<StreamReminderState | null>(
      blob,
      STREAM_REMINDER_STATE_KEY,
      null,
    )) ?? {};
    const now = Date.now();
    const lastCheck = state.lastCheckAt ? Date.parse(state.lastCheckAt) : 0;

    // 마지막 확인 후 50초가 지났을 때 또는 강제 확인(forceCheck) 요청 시 YouTube 에 다시 물어본다.
    let checkedNow = false;
    if (forceCheck || now - lastCheck >= STREAM_CHECK_INTERVAL_MS) {
      await refreshStreamState(blob, state, apiKey, now);
      checkedNow = true;
    }
    // 방송이 끝난 것으로 확인된 뒤에는 시간 경과 알림을 보내지 않는다.
    if (!state.videoId || !state.startedAt || state.live === false) {
      return { sent: 0, checked: checkedNow };
    }

    const elapsed = now - Date.parse(state.startedAt);
    const sentHours = state.sentHours ?? [];
    const target = STREAM_REMINDERS
      .filter((r) => elapsed >= reminderMs(r))
      .pop();
    if (!target || sentHours.includes(target.hours)) return { sent: 0 };
    // 너무 늦게 감지한 알림(30분 초과)은 보내지 않고 넘긴다.
    const tooLate =
      elapsed - reminderMs(target) > STREAM_REMINDER_LATE_LIMIT_MS;

    // recheck 안내는 보내기 직전에 YouTube 를 한 번 더 확인한다. (이번 실행에서 막 확인했으면 생략)
    //   이전 방송이 끝났거나 새 방송으로 바뀌었으면 보내지 않는다.
    //   YouTube 가 잠깐 빈 결과를 준 것이면 다음 확인(5분 뒤)에 다시 잡혀서 그때 보낸다.
    //   확인 자체가 실패하면(할당량 초과 등) 예전처럼 저장된 상태로 보내고 텔레그램에 적는다.
    let recheckNote = "";
    if (target.recheck && !checkedNow && !tooLate) {
      const videoId = state.videoId;
      let liveId: string | null = videoId;
      try {
        liveId = await refreshStreamState(blob, state, apiKey, Date.now());
      } catch (err) {
        recheckNote = `YouTube 재확인 실패 (확인 없이 진행): ${
          String(err).slice(0, 200)
        }`;
      }
      if (liveId !== videoId) return { sent: 0 };
    }

    // 보내기 전에 먼저 "보냄"으로 기록해서 중복 전송을 막는다.
    state.sentHours = STREAM_REMINDERS
      .filter((r) => r.hours <= target.hours)
      .map((r) => r.hours);
    await blob.setJSON(STREAM_REMINDER_STATE_KEY, state);
    if (tooLate) return { sent: 0 };

    const channel = getValidatedChannel(STREAM_REMINDER_CHANNEL);
    // 텔레그램에도 같이 알린다. loud 인 안내(리방 1시간 전)만 소리를 낸다.
    const tell = (chatOk: boolean, error?: string) =>
      notifyEvent(blob, "stream", `방송 경과 알림 (${target.label})`, {
        facts: [target.loud ? "🔔 리방 대비 안내" : "ℹ️ 정기 시간 안내"],
        lines: [
          chatOk ? `💬 채팅창에 안내가 송출되었습니다: "${target.message}"` : `⚠️ 채팅 송출 실패: ${error ?? ""}`,
          recheckNote,
        ].filter(Boolean),
      }, { suffix: target.message, silent: !target.loud });
    try {
      if ((await getMaintenanceState(blob)).full) {
        throw new Error(FULL_PAUSE_ERROR);
      }
      await sendNightbotAnnouncement(blob, url, target.message);
      if (channel) {
        await recordAnnouncementAttempt(blob, {
          channel,
          actor: "방송시간 알림",
          message: target.message,
          status: "success",
          mode: "scheduled",
        }).catch(() => {});
      }
      await tell(true);
      return { sent: 1 };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      if (channel) {
        await recordAnnouncementAttempt(blob, {
          channel,
          actor: "방송시간 알림",
          message: target.message,
          status: "failure",
          mode: "scheduled",
          error,
        }).catch(() => {});
      }
      await tell(false, error);
      return { sent: 0 };
    }
  }
}
