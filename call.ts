// 2026.11.11 Ver. 2.4.23
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// call.ts — 채팅 "!호출 <이름>" → 텔레그램 알림으로 사람 부르기.
// main.ts handleNightbotRequest 가 부른다. 부른 사람은 Nightbot-User 헤더의 이름.
// 같은 대상은 CALL_COOLDOWN_MS 동안 한 번만 알린다. (도배 방지)
// 사용법 안내도 채널마다 USAGE_COOLDOWN_MS 동안 한 번만 보낸다.
// 쿨다운 중 남은 시간 안내도 대상마다 WAIT_NOTICE_COOLDOWN_MS 동안 한 번만 보낸다.
// call_cooldown_* / call_usage_* / call_wait_* 키는 임시값이라 백업하지 않는다. (ops.ts 백업은 등록한 키만 담으므로 따로 할 일 없음)
import { toNfc } from "./shared.ts";
import { type BlobStore, getJSONOr, withBlobGuard } from "./core.ts";
import { channelTag, notifyTelegram } from "./notify.ts";

// 부를 수 있는 이름 → 텔레그램에서 태그할 아이디.
// 알림 받는 곳이 그룹이면 "@아이디" 를 넣는다. (그 사람에게 따로 알림이 간다)
// 본인과의 1:1 대화로 받으면 비워 둔다.
const CALL_TARGETS: Record<string, string> = {
  "진": "",
};
const CALL_COOLDOWN_MS = 5 * 60 * 1000; // 같은 대상 5분에 한 번
const USAGE_COOLDOWN_MS = 5 * 60 * 1000; // 사용법 안내는 채널당 5분에 한 번
const WAIT_NOTICE_COOLDOWN_MS = 1 * 60 * 1000; // 남은 시간 안내는 대상당 1분에 한 번

export const FEATURE_CALL_DISABLED_PREFIX = "feature_call_disabled_";

export async function isCallEnabled(
  blob: BlobStore,
  channel: string,
): Promise<boolean> {
  const disabled = await getJSONOr<boolean>(
    blob,
    `${FEATURE_CALL_DISABLED_PREFIX}${channel}`,
    false,
  );
  return !disabled;
}

export async function setCallEnabled(
  blob: BlobStore,
  channel: string,
  enabled: boolean,
): Promise<void> {
  if (enabled) {
    await blob.delete(`${FEATURE_CALL_DISABLED_PREFIX}${channel}`);
  } else {
    await blob.setJSON(`${FEATURE_CALL_DISABLED_PREFIX}${channel}`, true);
  }
}

// key 에 기록된 시각으로부터 cooldownMs 가 지났으면 지금 시각을 기록하고 true.
// 아직이면 아무것도 안 하고 false.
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

export async function handleCall(
  blob: BlobStore,
  channel: string,
  caller: string,
  rawTarget: unknown,
): Promise<string> {
  if (!(await isCallEnabled(blob, channel))) {
    return "🙅 현재 호출 기능이 꺼져 있습니다.";
  }

  const target = toNfc(String(rawTarget ?? "")).replace(/^@+/, "").trim();
  const names = Object.keys(CALL_TARGETS);
  if (!Object.hasOwn(CALL_TARGETS, target)) {
    if (
      !(await passCooldown(blob, `call_usage_${channel}`, USAGE_COOLDOWN_MS))
    ) {
      return "";
    }
    return `사용법 : !호출 ${names.join(" / ")}`;
  }

  // 쿨다운 확인과 기록 사이에 잠금이 없으면, 같은 대상을 거의 동시에 부른 두 요청이
  // 둘 다 "지났다"고 보고 둘 다 알림을 보낸다. 확인+기록을 잠금 안에서 한 번에 해 한쪽만 통과시킨다. (1.8.4)
  const key = `call_cooldown_${channel}_${target}`;
  const decision = await withBlobGuard(
    blob,
    `lock_call_${channel}_${target}`,
    async (): Promise<{ send: true } | { send: false; since: number }> => {
      const last = await getJSONOr<{ at?: string } | null>(blob, key, null);
      const since = Date.now() - Date.parse(String(last?.at ?? ""));
      if (since < CALL_COOLDOWN_MS) return { send: false, since };
      await blob.setJSON(key, {
        at: new Date().toISOString(),
        by: String(caller || "").slice(0, 50),
      });
      return { send: true };
    },
  );

  if (!decision.send) {
    const waitKey = `call_wait_${channel}_${target}`;
    if (!(await passCooldown(blob, waitKey, WAIT_NOTICE_COOLDOWN_MS))) {
      return "";
    }
    const left = Math.ceil((CALL_COOLDOWN_MS - decision.since) / 60000);
    return `🙅 호출은 ${
      CALL_COOLDOWN_MS / 60000
    }분에 한 번! ${left}분 남았어요.`;
  }

  // 알림 전송은 잠금 밖에서. (네트워크 호출 동안 잠금을 쥐고 있지 않게)
  const mention = CALL_TARGETS[target];
  await notifyTelegram(blob, `호출 · ${target}`, {
    facts: [caller ? `${caller}님` : "", channelTag(channel)],
    lines: [
      mention
        ? `${mention} 시청자가 찾고 있어요 👀`
        : "시청자가 찾고 있어요 👀",
    ],
    hint: "유튜브 채팅 !호출",
  }).catch(() => {});

  return `🚨 ${target}님 긴급 호출!`;
}
