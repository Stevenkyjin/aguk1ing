// 2026.12.01 Ver. 2.4.33
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { timerBot, botDown } from "./timers.ts";
import { scopeOn, timersLine, maintenanceBody } from "./bot_control.ts";
import type { MaintenanceState } from "./core.ts";

Deno.test("timers: timerBot - Nightbot 타이머 메시지에서 봇 종류와 채널 식별", () => {
  const origins = ["https://aguking-stack.val.run", "https://stevenkyjin-aguking_stack.web.val.run"];

  // 1. 스택봇 타이머
  const stackMsg = "$(urlfetch https://aguking-stack.val.run/?ch=aguking&q=$(querystring))";
  const r1 = timerBot(stackMsg, origins);
  assertEquals(r1?.bot, "stack");
  assertEquals(r1?.channel, "aguking");

  // 2. 엑셀봇 타이머
  const excelMsg = "$(urlfetch https://aguking-excel.val.run/api/excel?ch=test_channel)";
  const r2 = timerBot(excelMsg, origins);
  assertEquals(r2?.bot, "excel");
  assertEquals(r2?.channel, "test_channel");

  // 3. 무관한 외부 타이머
  const extMsg = "$(urlfetch https://api.rtainc.co/twitch/uptime)";
  const r3 = timerBot(extMsg, origins);
  assertEquals(r3, null);

  // 4. 통합 도메인(https://agu.thenoir.dev)에서 스택 vs /excel 타이머 구분
  const unifiedOrigins = ["https://agu.thenoir.dev"];
  const r4 = timerBot("$(urlfetch https://agu.thenoir.dev/?ch=aguking&q=$(querystring)&key=k)", unifiedOrigins);
  assertEquals(r4?.bot, "stack");
  assertEquals(r4?.channel, "aguking");

  const r5 = timerBot("$(urlfetch https://agu.thenoir.dev/excel/?ch=aguking&q=&key=k)", unifiedOrigins);
  assertEquals(r5?.bot, "excel");
  assertEquals(r5?.channel, "aguking");

  const r6 = timerBot("$(urlfetch https://agu.thenoir.dev/excel?ch=aguking&q=)", unifiedOrigins);
  assertEquals(r6?.bot, "excel");
  assertEquals(r6?.channel, "aguking");
});

Deno.test("timers: botDown - 점검 모드(전체/채널별/엑셀별)에 따른 봇 차단 판정", () => {
  const normalState: MaintenanceState = {
    full: false,
    all: false,
    channels: [],
    excel: [],
  };
  assertEquals(botDown(normalState, "stack", "ch1"), false);
  assertEquals(botDown(normalState, "excel", "ch1"), false);

  // full 점검 모드: 모든 봇 차단
  const fullState: MaintenanceState = { full: true, all: false, channels: [], excel: [] };
  assertEquals(botDown(fullState, "stack", "ch1"), true);
  assertEquals(botDown(fullState, "excel", "ch1"), true);

  // all 점검 모드: 스택봇 전체 차단
  const allState: MaintenanceState = { full: false, all: true, channels: [], excel: [] };
  assertEquals(botDown(allState, "stack", "ch1"), true);
  assertEquals(botDown(allState, "excel", "ch1"), false);

  // channel 단위 점검 모드
  const chState: MaintenanceState = { full: false, all: false, channels: ["ch1"], excel: ["ch2"] };
  assertEquals(botDown(chState, "stack", "ch1"), true);
  assertEquals(botDown(chState, "stack", "ch2"), false);
  assertEquals(botDown(chState, "excel", "ch1"), false);
  assertEquals(botDown(chState, "excel", "ch2"), true);
});

Deno.test("bot_control: scopeOn & timersLine & maintenanceBody 검증", () => {
  const state: MaintenanceState = {
    full: false,
    all: false,
    channels: ["channel_a"],
    excel: ["channel_b"],
  };

  assertEquals(scopeOn(state, "channel", "channel_a"), true);
  assertEquals(scopeOn(state, "channel", "channel_b"), false);
  assertEquals(scopeOn(state, "excel", "channel_b"), true);

  // timersLine 포맷팅
  assertEquals(timersLine({ off: 2, on: 1 }), "Nightbot 타이머 2개 끔 · 1개 다시 켬");
  assertEquals(timersLine(null), "");
  assertEquals(timersLine(null, "API 오류"), "타이머를 바꾸지 못했어요: API 오류 (1분마다 다시 시도해요)");

  // maintenanceBody 응답 구조
  const body = maintenanceBody(state, "channel_a");
  assertEquals(body.ok, true);
  assertEquals(body.on, true);
  assertEquals(body.channelOn, true);
  assertEquals(body.excelOn, false);
});
