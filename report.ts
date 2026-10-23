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
    async (): Promise<{ send: true } | { send: false; reason: "caller" | "channel"; since: number }> => {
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
      return { send: true };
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
  await notifyTelegram(
    blob,
    "🚨 채팅 신고 접수",
    {
      facts: [caller ? `${caller}님` : "시청자", channelTag(channel)],
      lines: [
        `신고 내용: ${content}`,
      ],
      hint: "유튜브 채팅 !신고",
    },
    undefined,
    { level: "warning" },
  );

  return "🚨 [신고 접수] 신고가 관리자에게 전달되었습니다!";
}
