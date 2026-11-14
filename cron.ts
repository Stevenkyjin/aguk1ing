// 2026.11.04 Ver. 2.4.22
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// cron.ts — 매일 06:00 KST 스택 초기화 (시간 기준, B)
// Val Town Cron 스케줄은 지금 설정 그대로 두면 된다. (UTC 기준 0 21 * * * = KST 06:00)
//
// - main.ts 의 /api/stack 에 trigger:"daily-reset" 으로 초기화를 요청한다.
//   → History에 "자동초기화(06시)"로 기록된다.
// - 일시적인 오류(네트워크, 5xx)는 최대 3번까지 다시 시도한다.
//   서버가 최근 1시간 안의 매일 초기화를 건너뛰므로 재시도해도 두 번 초기화되지 않는다.
// - 초기화할 채널은 관리자 화면 ⚙️ 설정의 "매일 06시 자동 초기화"로 정한다.
//   (blob "auto_reset_channels". 한 번도 설정하지 않았으면 기본 채널만)
// - 초기화에 실패하면 텔레그램으로 알리고(notify.ts), 끝나면 상태 점검(ops.ts checkHealth)도 한 번 한다.

import { isKst06Hour, readAutoResetChannels } from "./core.ts";
import { reportProblem, reportResolved } from "./notify.ts";
import { checkHealth, dailyResetTitle } from "./ops.ts";
import { toKstDate } from "./shared.ts";
import { getBlobStore } from "./storage.ts";

const getBlob = getBlobStore;

// 스택 서버 주소. val 이름을 바꾸거나 포크하면 STACK_URL 환경 변수로 맞춘다.
// (Cloudflare aguking-announce-cron 의 STACK_URL 과 같은 값)
const STACK_API_URL =
  ((Deno.env.get("STACK_URL") || "").trim() || "https://aguking-stack.val.run")
    .replace(/\/+$/, "") + "/api/stack";
const STACK_API_SECRET = (Deno.env.get("STACK_API_SECRET") || "").trim();

const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_DELAY_MS = 5_000;

// 관리자 화면과 같은 규칙(core.ts)으로 읽는다.
// 설정 읽기 실패 시 기본 채널로 대체하지 않고 예외를 호출자에게 전달한다.
async function autoResetChannels(): Promise<string[]> {
  const { blob } = await import("https://esm.town/v/std/blob");
  return await readAutoResetChannels(blob);
}

// 성공하면 true
async function resetChannel(channel: string): Promise<{ ok: boolean; detail: string }> {
  let detail = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(STACK_API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-stack-key": STACK_API_SECRET,
        },
        body: JSON.stringify({
          channel,
          action: "초기화",
          trigger: "daily-reset",
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.ok) {
        console.log(
          `[${channel}]`,
          data.skipped ? "매일 초기화 건너뜀:" : "매일 초기화 성공:",
          data.message,
        );
        return { ok: true, detail: "" };
      }
      detail = `HTTP ${res.status} ${data?.error || data?.message || ""}`.trim();

      console.error(
        `[${channel}] 매일 초기화 실패 (${attempt}/${MAX_ATTEMPTS}):`,
        res.status,
        data,
      );
      // 인증·요청 오류(4xx)는 다시 시도해도 결과가 같으므로 바로 끝낸다.
      if (res.status >= 400 && res.status < 500) return { ok: false, detail };
    } catch (err) {
      detail = String(err);
      console.error(
        `[${channel}] 매일 초기화 요청 오류 (${attempt}/${MAX_ATTEMPTS}):`,
        String(err),
      );
    }

    if (attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
  return { ok: false, detail };
}

// ── [기능 OFF] 매일 06:00 스택 자동 초기화 크론 전면 비활성화 (2.4.22) ──
// 다시 켤 때는 환경변수 CRON_RESET_ENABLED=1 로 설정하거나 아래 CRON_RESET_DEFAULT = true 로 변경
export const CRON_RESET_DEFAULT = false;

export function cronResetEnabled(): boolean {
  const env = typeof Deno !== "undefined" ? Deno.env.get("CRON_RESET_ENABLED") : undefined;
  if (env !== undefined) return env.trim() === "1";
  return CRON_RESET_DEFAULT;
}

export async function runCron(_interval?: unknown) {
  if (!cronResetEnabled()) {
    console.log("[cron] 스택 자동 초기화 크론이 전면 비활성화(OFF)되어 즉시 종료합니다.");
    return;
  }
  // 매일 06:00 KST 시간대가 아니면 즉시 건너뜀 (Val Town 크론이 매시간 또는 잘못 트리거되어도 오작동 방지)
  if (!isKst06Hour()) {
    const kstH = toKstDate().getUTCHours();
    console.log(`[cron] 현재 시각(${kstH}시 KST)은 스택 자동 초기화 시각(06시 KST)이 아니므로 안전하게 건너뜁니다.`);
    return;
  }

  const blob = await getBlob().catch(() => null);
  if (!STACK_API_SECRET) {
    console.error("STACK_API_SECRET이 없어 매일 초기화를 실행할 수 없습니다.");
    if (blob) {
      await reportProblem(blob, "daily_reset_secret", "06시 초기화 불가", {
        lines: ["STACK_API_SECRET 환경 변수가 없어요."],
        hint: "Val Town 환경 변수에 STACK_API_SECRET 을 다시 넣어 주세요.",
      });
    }
    return;
  }
  if (blob) await reportResolved(blob, "daily_reset_secret");

  let channels: string[];
  try {
    channels = await autoResetChannels();
    if (blob) await reportResolved(blob, "daily_reset_channels");
  } catch (err) {
    console.error("매일 초기화 채널 설정을 읽지 못해 이번 실행을 중단합니다:", String(err));
    if (blob) {
      await reportProblem(blob, "daily_reset_channels", "초기화 채널 설정을 읽지 못함", {
        quote: String(err),
        hint: "설정 저장소 상태를 확인해 주세요. 안전을 위해 이번 실행에서는 어떤 채널도 초기화하지 않았어요.",
      });
    }
    return;
  }
  if (!channels.length) {
    console.log("매일 초기화할 채널이 없습니다.");
    return;
  }
  // 채널끼리는 서로 영향이 없으므로 한 채널이 실패해도 나머지는 계속한다.
  for (const channel of channels) {
    const r = await resetChannel(channel);
    if (!blob) continue;
    const key = "daily_reset:" + channel;
    if (r.ok) await reportResolved(blob, key);
    else {
      await reportProblem(blob, key, dailyResetTitle(channel), {
        quote: r.detail,
        hint: "관리 화면 설정 탭의 상태 점검을 확인해 주세요.",
      });
    }
  }
  if (blob) await checkHealth(blob);
}

export default runCron;

/**
 * Vercel Cron 또는 HTTP 요청으로 크론 작업을 트리거할 수 있는 표준 핸들러
 */
export async function handleCron(_req?: Request): Promise<Response> {
  await runCron();
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "content-type": "application/json" },
  });
}

