// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 TheNoir Inc. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 TheNoir Inc.의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// bot_control.ts — 점검 모드 바꾸기. 관리 화면 스위치(main.ts) · 채팅 !스택 온/오프(main.ts) · 텔레그램 명령(tg_commands.ts)이 같이 쓴다.
//   바꾼 뒤: 꺼진 봇의 Nightbot 타이머를 끄고(켜진 봇은 그때 끈 것만 다시 켜고), 텔레그램 "관리 변경"으로 알린다.
//   notify=false 면 알리지 않는다. (텔레그램 명령은 그 대화에 바로 답하므로 따로 알리지 않는다)
import { type BlobStore, type MaintenanceScope, type MaintenanceState, setMaintenance } from "./core.ts";
import { type BotTimersResult, syncBotTimers } from "./timers.ts";
import { notifyEvent } from "./notify.ts";

// ── 점검 모드 바꾸기 (관리 화면 스위치 · 채팅 !스택 온/오프) ──
// 바꾼 뒤: 꺼진 봇의 Nightbot 타이머를 끄고(켜진 봇은 그때 끈 것만 다시 켜고), 텔레그램 "관리 변경"으로 알린다.
// timerWaitMs 만큼만 타이머 처리를 기다린다. (채팅 답장이 늦지 않게. 못 끝낸 것은 1분 크론이 마저 한다)
export const SCOPE_NAMES: Record<MaintenanceScope, string> = {
  full: "모든 기능 점검",
  all: "모든 채널 점검",
  channel: "스택봇",
  excel: "엑셀봇",
};

export function scopeOn(state: MaintenanceState, scope: MaintenanceScope, channel: string | null): boolean {
  if (scope === "full") return state.full;
  if (scope === "all") return state.all;
  return !!channel && (scope === "excel" ? state.excel : state.channels).includes(channel);
}

export async function changeMaintenance(
  blob: BlobStore,
  url: URL,
  scope: MaintenanceScope,
  on: boolean,
  channel: string | null,
  who: string,
  timerWaitMs = 8000,
  notify = true,
): Promise<{ state: MaintenanceState; changed: boolean; timers: BotTimersResult | null; timerError?: string }> {
  const { state, before } = await setMaintenance(blob, scope, on, channel);
  const changed = scopeOn(before, scope, channel) !== on;
  let timers: BotTimersResult | null = null;
  let timerError: string | undefined;
  const sync = syncBotTimers(blob, url, true).then((r) => (timers = r)).catch((err) => {
    timerError = err instanceof Error ? err.message : String(err);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([sync, new Promise<void>((r) => (timer = setTimeout(r, timerWaitMs)))]);
  clearTimeout(timer);
  const t = timers as BotTimersResult | null;
  if (changed && notify) {
    const name = SCOPE_NAMES[scope];
    const perChannel = scope === "channel" || scope === "excel";
    const lines = [
      scope === "full"
        ? (on
          ? "스택·엑셀 명령과 타이머, 후원 채팅 답장, 예약 공지, 리방 안내를 멈췄어요. 후원 적립은 계속돼요."
          : "모든 기능이 다시 움직여요. (따로 끈 채널·봇은 그대로예요)")
        : scope === "excel"
        ? (on ? "!엑셀 은 점검 안내만 답하고, 엑셀 타이머는 꺼져요." : "!엑셀 이 다시 답해요.")
        : (on
          ? "후원 적립은 계속돼요. 후원 채팅 답장은 멈추고, !스택 은 점검 안내만 답해요. 스택 타이머는 꺼져요."
          : "!스택 과 후원 채팅 답장이 다시 나가요."),
      t && (t.off || t.on) ? `Nightbot 타이머 ${t.off ? `${t.off}개 끔` : ""}${t.off && t.on ? " · " : ""}${t.on ? `${t.on}개 다시 켬` : ""}` : "",
      timerError ? `타이머를 바꾸지 못했어요: ${timerError}` : "",
    ];
    await notifyEvent(
      blob,
      "admin",
      perChannel ? `${name} 점검모드 ${on ? "ON" : "OFF"}` : `${name} ${on ? "ON" : "OFF"}`,
      { facts: [who, perChannel ? `채널 ${channel}` : "전체 채널"], lines },
    );
  }
  return { state, changed, timers: t, ...(timerError ? { timerError } : {}) };
}

// 바꾼 결과 한 줄 (텔레그램 답·관리 화면 공용): "Nightbot 타이머 1개 끔"
export function timersLine(t: BotTimersResult | null, timerError?: string): string {
  if (timerError) return `타이머를 바꾸지 못했어요: ${timerError} (1분마다 다시 시도해요)`;
  if (!t || (!t.off && !t.on)) return "";
  return `Nightbot 타이머 ${[t.off ? `${t.off}개 끔` : "", t.on ? `${t.on}개 다시 켬` : ""].filter(Boolean).join(" · ")}`;
}

export function maintenanceBody(state: MaintenanceState, ch: string | null) {
  return {
    ok: true,
    full: state.full,
    all: state.all,
    on: state.full || state.all || (!!ch && state.channels.includes(ch)),
    channel: ch,
    channelOn: !!ch && state.channels.includes(ch),
    excelOn: !!ch && state.excel.includes(ch),
    channels: state.channels,
    excel: state.excel,
  };
}
