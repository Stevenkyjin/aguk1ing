// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 TheNoir Inc. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 TheNoir Inc.의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// report.ts — 채팅 "!신고 <내용>" → 텔레그램 긴급 알림으로 관리자에게 전달.
// main.ts handleNightbotRequest 가 부른다. 신고자는 Nightbot-User 헤더의 이름.
// 동일 신고자는 CALLER_COOLDOWN_MS 동안 한 번만 접수. (도배 방지)
// 채널 전역은 CHANNEL_COOLDOWN_MS 쿨다운 적용.
// 사용법 안내도 채널마다 USAGE_COOLDOWN_MS 동안 한 번만 보낸다.
// 쿨다운 중 대기 안내도 WAIT_NOTICE_COOLDOWN_MS 동안 한 번만 보낸다.

import {
  cleanReporterDisplayName,
  deduplicateReporters,
  extractReportTarget,
  normalizeReporterName,
  toNfc,
} from "./shared.ts";
export {
  cleanReporterDisplayName,
  deduplicateReporters,
  extractReportTarget,
  normalizeReporterName,
};
import { type BlobStore, getJSONOr, withBlobGuard } from "./core.ts";
import { channelTag, notifyTelegram } from "./notify.ts";
import { readReports, reportIgnore, REPORTS_KEY, reportMaxPerUser } from "./ytchat.ts";

export const FEATURE_REPORT_DISABLED_PREFIX = "feature_report_disabled_";
export const FEATURE_REPORT_BLOCKED_PREFIX = "feature_report_blocked_";
export const FEATURE_REPORT_TARGETS_PREFIX = "feature_report_targets_";
export const FEATURE_REPORT_LOGS_PREFIX = "feature_report_logs_";
export const FEATURE_REPORT_PROTECTED_PREFIX = "feature_report_protected_";

export type ReportLogItem = {
  id: string;
  at: string;
  atKst: string;
  caller: string;
  target: string;
  reason: string;
  count: number;
};

export function getEnvProtectedTargets(): string[] {
  const raw = ((typeof Deno !== "undefined" ? Deno.env.get("YT_REPORT_IGNORE") : "") || "").trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map(cleanReporterDisplayName)
    .filter(Boolean);
}

export async function getProtectedTargets(
  blob: BlobStore,
  channel: string,
): Promise<string[]> {
  const envProtected = getEnvProtectedTargets();
  const dbProtected = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`,
    [],
  );
  const map = new Map<string, string>();
  for (const u of envProtected) {
    const clean = cleanReporterDisplayName(u);
    if (clean) map.set(clean.toLowerCase(), clean);
  }
  if (Array.isArray(dbProtected)) {
    for (const u of dbProtected) {
      const clean = cleanReporterDisplayName(u);
      if (clean) map.set(clean.toLowerCase(), clean);
    }
  }
  return Array.from(map.values());
}

export async function isTargetProtected(
  blob: BlobStore,
  channel: string,
  target: string,
): Promise<boolean> {
  const norm = normalizeReporterName(target);
  if (!norm) return false;
  const list = await getProtectedTargets(blob, channel);
  return list.some((u) => u.toLowerCase() === norm);
}

export async function protectTarget(
  blob: BlobStore,
  channel: string,
  target: string,
): Promise<{ added: boolean; list: string[] }> {
  const clean = cleanReporterDisplayName(target);
  const norm = clean.toLowerCase();
  if (!norm) return { added: false, list: await getProtectedTargets(blob, channel) };
  const current = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`,
    [],
  );
  const currentList = Array.isArray(current) ? current.filter(Boolean) : [];
  let added = false;
  const idx = currentList.findIndex((u) => u.toLowerCase() === norm);
  if (idx >= 0) {
    if (currentList[idx] !== clean) {
      currentList[idx] = clean;
      await blob.setJSON(`${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`, currentList);
    }
  } else {
    currentList.push(clean);
    await blob.setJSON(`${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`, currentList);
    added = true;
  }
  return { added, list: await getProtectedTargets(blob, channel) };
}

export async function unprotectTarget(
  blob: BlobStore,
  channel: string,
  target: string,
): Promise<{ removed: boolean; list: string[] }> {
  const norm = normalizeReporterName(target);
  if (!norm) return { removed: false, list: await getProtectedTargets(blob, channel) };
  const current = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`,
    [],
  );
  const currentList = Array.isArray(current) ? current.filter(Boolean) : [];
  const nextList = currentList.filter((u) => u.toLowerCase() !== norm);
  const removed = nextList.length !== currentList.length;
  if (removed) {
    if (nextList.length === 0) {
      await blob.delete(`${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`);
    } else {
      await blob.setJSON(`${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`, nextList);
    }
  }
  return { removed, list: await getProtectedTargets(blob, channel) };
}

export async function getReportLogs(
  blob: BlobStore,
  channel: string,
): Promise<ReportLogItem[]> {
  const logs = await getJSONOr<ReportLogItem[]>(
    blob,
    `${FEATURE_REPORT_LOGS_PREFIX}${channel}`,
    [],
  );
  return Array.isArray(logs) ? logs : [];
}

export async function addReportLog(
  blob: BlobStore,
  channel: string,
  item: ReportLogItem,
): Promise<void> {
  const current = await getReportLogs(blob, channel);
  const next = [item, ...current].slice(0, 300);
  await blob.setJSON(`${FEATURE_REPORT_LOGS_PREFIX}${channel}`, next);
}

export async function deleteReportLog(
  blob: BlobStore,
  channel: string,
  logId: string,
): Promise<ReportLogItem[]> {
  const current = await getReportLogs(blob, channel);
  const next = current.filter((it) => it.id !== logId);
  await blob.setJSON(`${FEATURE_REPORT_LOGS_PREFIX}${channel}`, next);
  return next;
}

export async function clearReportLogs(
  blob: BlobStore,
  channel: string,
  target?: string,
): Promise<void> {
  if (target && target.trim()) {
    const normTarget = target.trim().replace(/^@+/, "").toLowerCase();
    const current = await getReportLogs(blob, channel);
    const next = current.filter(
      (it) => it.target.replace(/^@+/, "").toLowerCase() !== normTarget,
    );
    await blob.setJSON(`${FEATURE_REPORT_LOGS_PREFIX}${channel}`, next);
    return;
  }
  await blob.delete(`${FEATURE_REPORT_LOGS_PREFIX}${channel}`);
}

export async function getPoliceData(
  blob: BlobStore,
  channel: string,
) {
  const enabled = await isReportEnabled(blob, channel);
  const blocked = await getBlockedReporters(blob, channel);
  const envBlocked = getEnvBlockedReporters();
  const dbBlocked = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`,
    [],
  );
  const protectedTargets = await getProtectedTargets(blob, channel);
  const dbProtected = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_PROTECTED_PREFIX}${channel}`,
    [],
  );
  const envProtected = getEnvProtectedTargets();
  const rs = await readReports(blob);
  const targets = Object.values(rs.targets || {}).map((t) => {
    const dedup = deduplicateReporters(t.reporters || {});
    return {
      target: t.target,
      reporters: Object.values(dedup.reporters),
      count: Object.keys(dedup.reporters).length,
      step: t.timeoutStep || 0,
      banned: t.banApplied || false,
      timedOut: t.timedOut || false,
    };
  }).sort((a, b) => b.count - a.count);
  const logs = await getReportLogs(blob, channel);

  return {
    ok: true,
    enabled,
    blocked,
    dbBlocked: Array.isArray(dbBlocked) ? dbBlocked : [],
    envBlocked,
    protectedTargets,
    dbProtected: Array.isArray(dbProtected) ? dbProtected : [],
    envProtected,
    targets,
    logs,
  };
}

type TargetReportRecord = {
  target: string;
  reporters: string[];
  count: number;
  at: string;
};

export function getEnvBlockedReporters(): string[] {
  const rawBlocked = ((typeof Deno !== "undefined"
    ? (Deno.env.get("REPORT_BLOCKED_USERS") || Deno.env.get("YT_REPORT_BLOCKED_USERS"))
    : "") || "").trim();
  if (!rawBlocked) return [];
  return rawBlocked
    .split(",")
    .map(normalizeReporterName)
    .filter(Boolean);
}

export async function getBlockedReporters(
  blob: BlobStore,
  channel: string,
): Promise<string[]> {
  const envBlocked = getEnvBlockedReporters();
  const dbBlocked = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`,
    [],
  );
  const map = new Map<string, string>();
  for (const u of envBlocked) {
    const clean = cleanReporterDisplayName(u);
    if (clean) map.set(clean.toLowerCase(), clean);
  }
  if (Array.isArray(dbBlocked)) {
    for (const u of dbBlocked) {
      const clean = cleanReporterDisplayName(u);
      if (clean) map.set(clean.toLowerCase(), clean);
    }
  }
  return Array.from(map.values());
}

export async function isReporterBlocked(
  blob: BlobStore,
  channel: string,
  caller: string,
): Promise<boolean> {
  const norm = normalizeReporterName(caller);
  if (!norm) return false;
  const list = await getBlockedReporters(blob, channel);
  return list.some((u) => u.toLowerCase() === norm);
}

export async function blockReporter(
  blob: BlobStore,
  channel: string,
  caller: string,
): Promise<{ added: boolean; list: string[] }> {
  const clean = cleanReporterDisplayName(caller);
  const norm = clean.toLowerCase();
  if (!norm) return { added: false, list: await getBlockedReporters(blob, channel) };
  const current = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`,
    [],
  );
  const currentList = Array.isArray(current) ? current.filter(Boolean) : [];
  let added = false;
  const idx = currentList.findIndex((u) => u.toLowerCase() === norm);
  if (idx >= 0) {
    if (currentList[idx] !== clean) {
      currentList[idx] = clean;
      await blob.setJSON(`${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`, currentList);
    }
  } else {
    currentList.push(clean);
    await blob.setJSON(`${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`, currentList);
    added = true;
  }
  return { added, list: await getBlockedReporters(blob, channel) };
}

export async function unblockReporter(
  blob: BlobStore,
  channel: string,
  caller: string,
): Promise<{ removed: boolean; list: string[] }> {
  const norm = normalizeReporterName(caller);
  if (!norm) return { removed: false, list: await getBlockedReporters(blob, channel) };
  const current = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`,
    [],
  );
  const currentList = Array.isArray(current) ? current.filter(Boolean) : [];
  const nextList = currentList.filter((u) => u.toLowerCase() !== norm);
  const removed = nextList.length !== currentList.length;
  if (removed) {
    if (nextList.length === 0) {
      await blob.delete(`${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`);
    } else {
      await blob.setJSON(`${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`, nextList);
    }
  }
  return { removed, list: await getBlockedReporters(blob, channel) };
}

const CALLER_COOLDOWN_MS = 30 * 1000; // 동일 신고자 30초에 1회
const CHANNEL_COOLDOWN_MS = 5 * 1000; // 채널 전역 5초에 1회 (나이트봇 쿨다운 연계)
const USAGE_COOLDOWN_MS = 20 * 1000; // 사용법 안내 20초에 1회
const WAIT_NOTICE_COOLDOWN_MS = 10 * 1000; // 남은 시간 안내 10초에 1회

export async function isReportEnabled(
  blob: BlobStore,
  channel: string,
): Promise<boolean> {
  const disabled = await getJSONOr<boolean>(
    blob,
    `${FEATURE_REPORT_DISABLED_PREFIX}${channel}`,
    false,
  );
  return !disabled;
}

export async function setReportEnabled(
  blob: BlobStore,
  channel: string,
  enabled: boolean,
): Promise<void> {
  if (enabled) {
    await blob.delete(`${FEATURE_REPORT_DISABLED_PREFIX}${channel}`);
  } else {
    await blob.setJSON(`${FEATURE_REPORT_DISABLED_PREFIX}${channel}`, true);
  }
}

async function passCooldown(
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

export async function handleReport(
  blob: BlobStore,
  channel: string,
  caller: string,
  rawContent: unknown,
): Promise<string> {
  // 1. 기능 활성화 확인
  if (!(await isReportEnabled(blob, channel))) {
    return "🙅 현재 신고 기능이 꺼져 있습니다.";
  }

  // 1-1. 차단된 신고자 확인 (환경변수 또는 텔레그램 명령어로 차단된 사용자)
  if (caller && (await isReporterBlocked(blob, channel, caller))) {
    return "🙅 신고 권한이 제한된 사용자입니다.";
  }

  // 2. 신고 내용 파싱 및 검증
  const content = toNfc(String(rawContent ?? "")).replace(/\s+/g, " ").trim().slice(0, 300);
  if (!content) {
    if (!(await passCooldown(blob, `report_usage_${channel}`, USAGE_COOLDOWN_MS))) {
      return "";
    }
    return "사용법 : !신고 @[대상] [사유] (예: !신고 @홍길동 도배 및 욕설)";
  }

  const { target, reason, hasAt } = extractReportTarget(content);
  if (!hasAt || !target || target === "신고대상") {
    return "";
  }

  // 2-1. 보호 대상(화이트리스트) 및 자기 자신 신고 방지
  if (await isTargetProtected(blob, channel, target)) {
    return "🙅 화이트리스트는 신고할 수 없습니다.";
  }
  if (caller && target.toLowerCase() === caller.trim().replace(/^@+/, "").toLowerCase()) {
    return "🙅 자기 자신은 신고할 수 없습니다.";
  }

  const callerKey = caller ? toNfc(caller).trim().slice(0, 50) : "anonymous";

  // 3. 쿨다운 검사 (채널 전역 + 신고자별)
  const channelCooldownKey = `report_cooldown_ch_${channel}`;
  const callerCooldownKey = `report_cooldown_u_${channel}_${callerKey}`;

  const decision = await withBlobGuard(
    blob,
    `lock_report_${channel}`,
    async (): Promise<
      | { send: true; target: string; reason: string; reporters: string[]; count: number }
      | { send: false; reason: "caller" | "channel" | "already" | "in_timeout" | "banned" | "cap_exceeded"; since?: number; target?: string; remainMins?: number }
    > => {
      const now = Date.now();
      // 채널 쿨다운
      const lastCh = await getJSONOr<{ at?: string } | null>(blob, channelCooldownKey, null);
      const sinceCh = now - Date.parse(String(lastCh?.at ?? ""));
      if (sinceCh < CHANNEL_COOLDOWN_MS) {
        return { send: false, reason: "channel", since: sinceCh };
      }

      // 신고자 쿨다운
      if (callerKey !== "anonymous") {
        const lastCaller = await getJSONOr<{ at?: string } | null>(blob, callerCooldownKey, null);
        const sinceCaller = now - Date.parse(String(lastCaller?.at ?? ""));
        if (sinceCaller < CALLER_COOLDOWN_MS) {
          return { send: false, reason: "caller", since: sinceCaller };
        }
      }

      // 대상별 누적 신고 집계 기록 (/reports 와 동일한 ytchat_reports 단일 저장소 연동)
      const { target, reason } = extractReportTarget(content);
      const targetKey = target.toLowerCase();
      const rs = await readReports(blob);
      if (!rs.targets) rs.targets = {};

      const existing = rs.targets[targetKey];
      const t = existing ?? { target, reporters: {}, alerted: 0 };
      t.target = target; // 최신 표기명 유지

      // 1) 3차 누적으로 이미 영구 숨김(/ban)된 대상인지 확인
      if (t.banApplied) {
        return { send: false, reason: "banned", target };
      }

      // 2) 대상자의 채금 상태 및 만료 여부 확인
      if (t.timedOut && t.timeoutUntil) {
        if (now < t.timeoutUntil) {
          const remainMins = Math.max(1, Math.ceil((t.timeoutUntil - now) / 60000));
          return { send: false, reason: "in_timeout", target, remainMins };
        } else {
          // 채금 만료되어 풀림 -> 신고자 목록 초기화하여 재신고 허용
          t.timedOut = false;
          t.reporters = {};
          t.alerted = 0;
          delete t.timeoutUntil;
        }
      }

      const cNorm = callerKey !== "anonymous" ? normalizeReporterName(callerKey) : "";
      if (cNorm && cNorm !== "anonymous") {
        const alreadyReported = Object.keys(t.reporters).some((rid) => normalizeReporterName(rid) === cNorm) ||
          Object.values(t.reporters).some((rname) => normalizeReporterName(rname) === cNorm);
        if (alreadyReported) {
          return { send: false, reason: "already", target };
        }

        // 3) 1인당 한 방송 내 신고 상한 최대 10명 확인 (대상자 채금 만료 후 초기화 시 슬롯 복구)
        const cap = reportMaxPerUser();
        let distinctTargets = 0;
        for (const [k, other] of Object.entries(rs.targets)) {
          if (k === targetKey) continue;
          if (other.reporters && Object.keys(other.reporters).some((rid) => normalizeReporterName(rid) === cNorm || normalizeReporterName(other.reporters[rid]) === cNorm)) {
            distinctTargets++;
          }
        }
        if (distinctTargets >= cap) {
          return { send: false, reason: "cap_exceeded", target };
        }
      }

      const isoNow = new Date(now).toISOString();
      await blob.setJSON(channelCooldownKey, { at: isoNow, by: callerKey });
      if (callerKey !== "anonymous") {
        await blob.setJSON(callerCooldownKey, { at: isoNow });
      }

      const cKey = cNorm && cNorm !== "anonymous" ? cNorm : `anon_${now}`;
      const cName = caller ? toNfc(caller).trim() : "시청자";
      if (cNorm && cNorm !== "anonymous") {
        for (const [rid, rname] of Object.entries(t.reporters)) {
          if (normalizeReporterName(rid) === cNorm || normalizeReporterName(rname) === cNorm) {
            delete t.reporters[rid];
          }
        }
      }
      t.reporters[cKey] = cName;
      const dedup = deduplicateReporters(t.reporters);
      t.reporters = dedup.reporters;
      t.alerted = Object.keys(t.reporters).length;
      rs.targets[targetKey] = t;

      await blob.setJSON(REPORTS_KEY, rs);

      const cumulativeReporters = Object.values(t.reporters);
      const cumulativeCount = cumulativeReporters.length;

      // 상세 로그 저장 (feature_report_logs_<channel>)
      const kstDate = new Date(now + 9 * 3600 * 1000);
      const pad = (n: number) => String(n).padStart(2, "0");
      const atKst = `${pad(kstDate.getUTCMonth() + 1)}.${pad(kstDate.getUTCDate())} ${pad(kstDate.getUTCHours())}:${pad(kstDate.getUTCMinutes())}`;
      const logItem: ReportLogItem = {
        id: `rep_${now}_${Math.random().toString(36).slice(2, 7)}`,
        at: isoNow,
        atKst,
        caller: caller ? toNfc(caller).trim() : "시청자",
        target,
        reason: reason || "(사유 미기재)",
        count: cumulativeCount,
      };
      const logsKey = `${FEATURE_REPORT_LOGS_PREFIX}${channel}`;
      const currentLogs = await getJSONOr<ReportLogItem[]>(blob, logsKey, []);
      const nextLogs = [logItem, ...(Array.isArray(currentLogs) ? currentLogs : [])].slice(0, 300);
      await blob.setJSON(logsKey, nextLogs);

      return {
        send: true,
        target,
        reason,
        reporters: cumulativeReporters,
        count: cumulativeCount,
      };
    },
  );

  if (!decision.send) {
    if (decision.reason === "already") {
      return "🙅 이미 신고한 대상입니다.";
    }
    if (decision.reason === "in_timeout") {
      return `⏳ 해당 대상은 현재 채금 진행 중입니다 (약 ${decision.remainMins || 1}분 남음). 풀린 뒤에도 문제 발생 시 다시 신고해 주세요.`;
    }
    if (decision.reason === "banned") {
      return "⛔ 해당 대상은 이미 3차 누적으로 영구 숨김(/ban) 처리되었습니다.";
    }
    if (decision.reason === "cap_exceeded") {
      return `🙅 한 방송 내 신고 상한(최대 ${reportMaxPerUser()}명)을 초과했습니다.`;
    }
    const waitKey = `report_wait_${channel}_${callerKey}`;
    if (!(await passCooldown(blob, waitKey, WAIT_NOTICE_COOLDOWN_MS))) {
      return "";
    }
    const remainSec = decision.reason === "caller"
      ? Math.ceil((CALLER_COOLDOWN_MS - (decision.since ?? 0)) / 1000)
      : Math.ceil((CHANNEL_COOLDOWN_MS - (decision.since ?? 0)) / 1000);
    return `🙅 신고는 잠시 후에 다시 접수할 수 있어요. (${remainSec}초 대기)`;
  }

  // 4. 텔레그램 긴급 알림 발송 (잠금 밖에서 실행)
  const targetFact = decision.target || "신고대상";
  const callerFact = caller ? `${caller}` : "시청자";
  const reportReason = decision.reason ? decision.reason : "(사유 미기재)";
  const reportersText = (decision.reporters && decision.reporters.length > 0)
    ? decision.reporters.join(", ")
    : callerFact;
  const count = decision.count || 1;

  await notifyTelegram(
    blob,
    "👮 채팅 신고 접수",
    {
      facts: [callerFact, targetFact],
      lines: [
        `신고 내용: ${reportReason}`,
        `신고자(누적) : ${reportersText} (총 ${count}명)`,
      ],
      hint: `필요하면 /ban ${targetFact} 으로 조치하세요.`,
    },
    undefined,
    { level: "warning" },
  );

  return "👮 [신고 접수]";
}
