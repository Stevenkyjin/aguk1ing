/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.23 Ver. 2.0.0
// report.ts — 채팅 "!신고 <내용>" → 텔레그램 긴급 알림으로 관리자에게 전달.
// main.ts handleNightbotRequest 가 부른다. 신고자는 Nightbot-User 헤더의 이름.
// 동일 신고자는 CALLER_COOLDOWN_MS 동안 한 번만 접수. (도배 방지)
// 채널 전역은 CHANNEL_COOLDOWN_MS 쿨다운 적용.
// 사용법 안내도 채널마다 USAGE_COOLDOWN_MS 동안 한 번만 보낸다.
// 쿨다운 중 대기 안내도 WAIT_NOTICE_COOLDOWN_MS 동안 한 번만 보낸다.

import { toNfc } from "./shared.ts";
import { type BlobStore, getJSONOr, withBlobGuard } from "./core.ts";
import { channelTag, notifyTelegram } from "./notify.ts";

export const FEATURE_REPORT_DISABLED_PREFIX = "feature_report_disabled_";
export const FEATURE_REPORT_BLOCKED_PREFIX = "feature_report_blocked_";
export const FEATURE_REPORT_TARGETS_PREFIX = "feature_report_targets_";

export function extractReportTarget(content: string): { target: string; reason: string } {
  const trimmed = toNfc(String(content || "")).replace(/\s+/g, " ").trim();
  const match = trimmed.match(/^@?([^\s,]+)(?:\s+(.*))?$/);
  if (!match) return { target: "신고대상", reason: trimmed };
  const target = match[1].replace(/^@+/, "").trim();
  const reason = (match[2] ?? "").trim();
  return { target: target || "신고대상", reason };
}

type TargetReportRecord = {
  target: string;
  reporters: string[];
  count: number;
  at: string;
};

export function normalizeReporterName(name: string): string {
  return toNfc(String(name || ""))
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
}

export function getEnvBlockedReporters(): string[] {
  const raw = ((typeof Deno !== "undefined"
    ? (Deno.env.get("REPORT_BLOCKED_USERS") || Deno.env.get("YT_REPORT_BLOCKED_USERS"))
    : "") || "").trim();
  if (!raw) return [];
  return raw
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
  const set = new Set<string>();
  for (const u of envBlocked) set.add(u);
  if (Array.isArray(dbBlocked)) {
    for (const u of dbBlocked) {
      const norm = normalizeReporterName(u);
      if (norm) set.add(norm);
    }
  }
  return Array.from(set);
}

export async function isReporterBlocked(
  blob: BlobStore,
  channel: string,
  caller: string,
): Promise<boolean> {
  const norm = normalizeReporterName(caller);
  if (!norm) return false;
  const list = await getBlockedReporters(blob, channel);
  return list.includes(norm);
}

export async function blockReporter(
  blob: BlobStore,
  channel: string,
  caller: string,
): Promise<{ added: boolean; list: string[] }> {
  const norm = normalizeReporterName(caller);
  if (!norm) return { added: false, list: await getBlockedReporters(blob, channel) };
  const current = await getJSONOr<string[]>(
    blob,
    `${FEATURE_REPORT_BLOCKED_PREFIX}${channel}`,
    [],
  );
  const currentList = Array.isArray(current) ? current.map(normalizeReporterName).filter(Boolean) : [];
  let added = false;
  if (!currentList.includes(norm)) {
    currentList.push(norm);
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
  const currentList = Array.isArray(current) ? current.map(normalizeReporterName).filter(Boolean) : [];
  const nextList = currentList.filter((u) => u !== norm);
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
    return "사용법 : !신고 [대상] [사유] (예: !신고 홍길동 도배 및 욕설)";
  }

  const callerKey = caller ? toNfc(caller).trim().slice(0, 50) : "anonymous";

  // 3. 쿨다운 검사 (채널 전역 + 신고자별)
  const channelCooldownKey = `report_cooldown_ch_${channel}`;
  const callerCooldownKey = `report_cooldown_u_${channel}_${callerKey}`;

  const decision = await withBlobGuard(
    blob,
    `lock_report_${channel}`,
    async (): Promise<
      | { send: true; target: string; reporters: string[]; count: number }
      | { send: false; reason: "caller" | "channel"; since: number }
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

      const isoNow = new Date(now).toISOString();
      await blob.setJSON(channelCooldownKey, { at: isoNow, by: callerKey });
      if (callerKey !== "anonymous") {
        await blob.setJSON(callerCooldownKey, { at: isoNow });
      }

      // 대상별 누적 신고 집계 기록
      const { target } = extractReportTarget(content);
      const targetNorm = normalizeReporterName(target);
      const targetsKey = `${FEATURE_REPORT_TARGETS_PREFIX}${channel}`;
      const targetsMap = await getJSONOr<Record<string, TargetReportRecord>>(blob, targetsKey, {});

      // 24시간 지난 오래된 대상 기록 정리
      for (const [k, v] of Object.entries(targetsMap)) {
        if (now - Date.parse(v?.at || "") > 24 * 60 * 60 * 1000) {
          delete targetsMap[k];
        }
      }

      const cName = callerKey !== "anonymous" ? callerKey : "시청자";
      const existing = targetsMap[targetNorm];
      let cumulativeReporters: string[];
      let cumulativeCount: number;

      if (!existing) {
        cumulativeReporters = [cName];
        cumulativeCount = 1;
        targetsMap[targetNorm] = {
          target,
          reporters: [cName],
          count: 1,
          at: isoNow,
        };
      } else {
        existing.target = target;
        existing.count = (existing.count || 0) + 1;
        existing.at = isoNow;
        if (!Array.isArray(existing.reporters)) existing.reporters = [];
        if (!existing.reporters.includes(cName)) {
          existing.reporters.push(cName);
        }
        cumulativeReporters = [...existing.reporters];
        cumulativeCount = existing.count;
      }

      await blob.setJSON(targetsKey, targetsMap);

      return {
        send: true,
        target,
        reporters: cumulativeReporters,
        count: cumulativeCount,
      };
    },
  );

  if (!decision.send) {
    const waitKey = `report_wait_${channel}_${callerKey}`;
    if (!(await passCooldown(blob, waitKey, WAIT_NOTICE_COOLDOWN_MS))) {
      return "";
    }
    const remainSec = decision.reason === "caller"
      ? Math.ceil((CALLER_COOLDOWN_MS - decision.since) / 1000)
      : Math.ceil((CHANNEL_COOLDOWN_MS - decision.since) / 1000);
    return `🙅 신고는 잠시 후에 다시 접수할 수 있어요. (${remainSec}초 대기)`;
  }

  // 4. 텔레그램 긴급 알림 발송 (잠금 밖에서 실행)
  const targetFact = decision.target || "신고대상";
  const callerFact = caller ? `${caller}` : "시청자";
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
        `신고 내용: ${content}`,
        `신고자(누적) : ${reportersText} (총 ${count}회)`,
      ],
      hint: `필요하면 /ban ${targetFact} 으로 조치하세요.`,
    },
    undefined,
    { level: "warning" },
  );

  return "👮 [신고 접수]";
}
