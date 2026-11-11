// 2026.11.11 Ver. 2.4.23
// report_test.ts — "!신고" 접수 및 텔레그램 On/Off 토글 기능 테스트.
import {
  addReportLog,
  blockReporter,
  clearReportLogs,
  deleteReportLog,
  extractReportTarget,
  getBlockedReporters,
  getPoliceData,
  getProtectedTargets,
  getReportLogs,
  handleReport,
  isReporterBlocked,
  isReportEnabled,
  isTargetProtected,
  protectTarget,
  setReportEnabled,
  unblockReporter,
  unprotectTarget,
} from "./report.ts";
import { handleCall, isCallEnabled, setCallEnabled } from "./call.ts";
import { telegramCommands } from "./tg_commands.ts";
import type { BlobStore } from "./core.ts";
import { assertEquals, assertMatch, assert } from "jsr:@std/assert@1";
import { readReports, REPORTS_KEY } from "./ytchat.ts";

import { PRIMARY_CHANNEL } from "./shared.ts";

Deno.env.set("TG_COMMANDS_ENABLED", "1");

const CHANNEL = PRIMARY_CHANNEL;

function memoryBlob(init: Record<string, unknown> = {}): BlobStore & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...init };
  return {
    data,
    getJSON: async (key: string) => data[key],
    setJSON: async (key: string, value: unknown) => {
      data[key] = value;
    },
    delete: async (key: string) => {
      delete data[key];
    },
  } as unknown as BlobStore & { data: Record<string, unknown> };
}

Deno.test("extractReportTarget: 대상과 사유를 정확히 분리 파싱한다", () => {
  const p1 = extractReportTarget("수맘_개굴 수맘");
  assertEquals(p1.target, "수맘_개굴");
  assertEquals(p1.reason, "수맘");
  assertEquals(p1.hasAt, false);

  const p2 = extractReportTarget("@홍길동 욕설 및 분란 조장");
  assertEquals(p2.target, "홍길동");
  assertEquals(p2.reason, "욕설 및 분란 조장");
  assertEquals(p2.hasAt, true);

  const p3 = extractReportTarget("수맘_개굴");
  assertEquals(p3.target, "수맘_개굴");
  assertEquals(p3.reason, "");
  assertEquals(p3.hasAt, false);

  const p4 = extractReportTarget("@수맘_개굴");
  assertEquals(p4.target, "수맘_개굴");
  assertEquals(p4.reason, "");
  assertEquals(p4.hasAt, true);

  const p5 = extractReportTarget("＠홍길동 전각골뱅이");
  assertEquals(p5.target, "홍길동");
  assertEquals(p5.reason, "전각골뱅이");
  assertEquals(p5.hasAt, true);
});

Deno.test("!신고: @가 없으면 접수되지 않고 메시지도 출력되지 않는다 (무응답)", async () => {
  const blob = memoryBlob();
  const reply = await handleReport(blob, CHANNEL, "신고자A", "홍길동 악성 도배");
  assertEquals(reply, "");

  // 저장소에 신고가 기록되지 않아야 함
  const rs = blob.data["ytchat_reports"] as { targets?: Record<string, unknown> } | undefined;
  assertEquals(rs, undefined);
});

Deno.test("!신고: 내용이 있으면 정상 접수되고 접수 확인 메시지를 돌려준다", async () => {
  const blob = memoryBlob();
  const reply = await handleReport(blob, CHANNEL, "신고자A", "@홍길동 악성 도배");
  assertEquals(reply, "👮 [신고 접수]");

  // 채널 쿨다운 및 신고자 쿨다운 기록 확인
  const chRec = blob.data[`report_cooldown_ch_${CHANNEL}`] as { at?: string; by?: string } | undefined;
  assertEquals(Boolean(chRec?.at), true);
  assertEquals(chRec?.by, "신고자A");

  // /reports 와 공유되는 ytchat_reports 에 정상 누적 기록 확인
  const rs = blob.data["ytchat_reports"] as { targets?: Record<string, { target: string; reporters: Record<string, string> }> };
  assertEquals(Object.keys(rs?.targets?.홍길동?.reporters || {}).length, 1);
  assertEquals(Object.values(rs?.targets?.홍길동?.reporters || {}), ["신고자A"]);
  assertEquals(rs?.targets?.홍길동?.target, "홍길동");
});

Deno.test("!신고: 동일 대상 중복 신고 시 누적 신고자 및 횟수가 집계되고 /reports 와 연동된다", async () => {
  const blob = memoryBlob();
  await handleReport(blob, CHANNEL, "신고자1", "@홍길동 도배 및 욕설");

  // 채널 쿨다운 초기화하여 2차 신고 접수 가능하게 함
  delete blob.data[`report_cooldown_ch_${CHANNEL}`];

  await handleReport(blob, CHANNEL, "신고자2", "@홍길동 분란 조장");

  const rs = blob.data["ytchat_reports"] as { targets?: Record<string, { target: string; reporters: Record<string, string> }> };
  assertEquals(Object.keys(rs?.targets?.홍길동?.reporters || {}).length, 2);
  assertEquals(Object.values(rs?.targets?.홍길동?.reporters || {}), ["신고자1", "신고자2"]);

  // 텔레그램 /reports 명령어 결과에서도 2명으로 일치하는지 검증
  const hook = telegramCommands(blob, new URL("https://example.com"));
  const resReports = await hook("reports", "", "관리자");
  assertMatch(String(resReports?.body?.lines?.[1] || ""), /홍길동 — 2명/);

  // 대상 지정 삭제: /reports reset 홍길동
  const resResetTarget = await hook("reports", "reset 홍길동", "관리자");
  assertMatch(resResetTarget?.title || "", /신고 기록 삭제/);
  const resReportsAfterTargetReset = await hook("reports", "", "관리자");
  assertMatch(String(resReportsAfterTargetReset?.body?.lines?.[0] || ""), /접수된 시청자 신고가 없어요/);

  // 다시 등록 후 전체 초기화: /police reset
  await handleReport(blob, CHANNEL, "신고자3", "@이순신 분란");
  const resResetAll = await hook("police", "reset", "관리자");
  assertMatch(resResetAll?.title || "", /신고 기록 전체 초기화/);
  const resReportsAfterAllReset = await hook("reports", "", "관리자");
  assertMatch(String(resReportsAfterAllReset?.body?.lines?.[0] || ""), /접수된 시청자 신고가 없어요/);
});

Deno.test("!신고: 내용이 없으면 사용법을 안내한다", async () => {
  const blob = memoryBlob();
  const reply = await handleReport(blob, CHANNEL, "신고자A", "");
  assertMatch(reply, /^사용법/);
});

Deno.test("!신고: 쿨다운 중 중복 호출 시 대기 안내를 보낸다", async () => {
  const blob = memoryBlob();
  const r1 = await handleReport(blob, CHANNEL, "신고자A", "@대상 1차 신고");
  assertEquals(r1, "👮 [신고 접수]");

  const r2 = await handleReport(blob, CHANNEL, "신고자A", "@대상 2차 연속 신고");
  assertMatch(r2, /잠시 후에 다시/);
});

Deno.test("!신고: 기능이 비활성화(OFF)되면 꺼져 있다는 안내를 반환한다", async () => {
  const blob = memoryBlob();
  await setReportEnabled(blob, CHANNEL, false);
  assertEquals(await isReportEnabled(blob, CHANNEL), false);

  const reply = await handleReport(blob, CHANNEL, "신고자A", "@홍길동 도배");
  assertEquals(reply, "🙅 현재 신고 기능이 꺼져 있습니다.");

  // 다시 켜기
  await setReportEnabled(blob, CHANNEL, true);
  assertEquals(await isReportEnabled(blob, CHANNEL), true);
  const replyAfter = await handleReport(blob, CHANNEL, "신고자A", "@홍길동 도배");
  assertEquals(replyAfter, "👮 [신고 접수]");
});

Deno.test("!호출: 기능이 비활성화(OFF)되면 꺼져 있다는 안내를 반환한다", async () => {
  const blob = memoryBlob();
  await setCallEnabled(blob, CHANNEL, false);
  assertEquals(await isCallEnabled(blob, CHANNEL), false);

  const reply = await handleCall(blob, CHANNEL, "시청자A", "진");
  assertEquals(reply, "🙅 현재 호출 기능이 꺼져 있습니다.");

  // 다시 켜기
  await setCallEnabled(blob, CHANNEL, true);
  assertEquals(await isCallEnabled(blob, CHANNEL), true);
  const replyAfter = await handleCall(blob, CHANNEL, "시청자A", "진");
  assertEquals(replyAfter.startsWith("🚨"), true);
});

Deno.test("텔레그램 명령어: /call 및 /police 로 기능 켜기/끄기 및 상태 조회", async () => {
  const blob = memoryBlob();
  const hook = telegramCommands(blob, new URL("https://example.com"));

  // 1. /call off
  const resCallOff = await hook("call", "off", "관리자");
  assertMatch(resCallOff?.title || "", /!호출 기능 꺼짐/);
  assertEquals(await isCallEnabled(blob, CHANNEL), false);

  // 2. /call status (상태 조회)
  const resCallStatus = await hook("call", "", "관리자");
  assertMatch(resCallStatus?.title || "", /!호출 기능 상태/);
  assertMatch(String(resCallStatus?.body?.lines?.[0] || ""), /🔴 꺼짐/);

  // 3. /call on
  const resCallOn = await hook("call", "on", "관리자");
  assertMatch(resCallOn?.title || "", /!호출 기능 켜짐/);
  assertEquals(await isCallEnabled(blob, CHANNEL), true);

  // 4. /police off
  const resPoliceOff = await hook("police", "off", "관리자");
  assertMatch(resPoliceOff?.title || "", /!신고 기능 꺼짐/);
  assertEquals(await isReportEnabled(blob, CHANNEL), false);

  // 5. /police status
  const resPoliceStatus = await hook("police", "", "관리자");
  assertMatch(resPoliceStatus?.title || "", /!신고 기능 상태/);
  assertMatch(String(resPoliceStatus?.body?.lines?.[0] || ""), /🔴 꺼짐/);

  // 6. /police on
  const resPoliceOn = await hook("police", "on", "관리자");
  assertMatch(resPoliceOn?.title || "", /!신고 기능 켜짐/);
  assertEquals(await isReportEnabled(blob, CHANNEL), true);

  // 7. /policeoff 단축 명령어
  const resPoliceOffShort = await hook("policeoff", "", "관리자");
  assertMatch(resPoliceOffShort?.title || "", /!신고 기능 꺼짐/);
  assertEquals(await isReportEnabled(blob, CHANNEL), false);

  // 8. /policeon 단축 명령어
  const resPoliceOnShort = await hook("policeon", "", "관리자");
  assertMatch(resPoliceOnShort?.title || "", /!신고 기능 켜짐/);
  assertEquals(await isReportEnabled(blob, CHANNEL), true);

  // 9. /report on 호환성
  const resReportOn = await hook("report", "on", "관리자");
  assertMatch(resReportOn?.title || "", /!신고 기능 켜짐/);
  assertEquals(await isReportEnabled(blob, CHANNEL), true);

  // 10. /police black 유저 블랙리스트 등록
  const resBlack = await hook("police", "black 악성신고자", "관리자");
  assertMatch(resBlack?.title || "", /신고 블랙리스트 등록 완료/);
  assertMatch(String(resBlack?.body?.lines?.[0] || ""), /악성신고자/);

  // 11. /blacklist 단축 명령어 조회
  const resList = await hook("blacklist", "", "관리자");
  assertMatch(resList?.title || "", /신고 블랙리스트 목록/);
  assertMatch(String(resList?.body?.lines?.[0] || ""), /악성신고자/);

  // 12. /police 상태 조회 시 블랙리스트 표시
  const resStatusWithBlocked = await hook("police", "", "관리자");
  assertMatch(String(resStatusWithBlocked?.body?.lines?.[2] || ""), /블랙리스트/);

  // 13. /unblack 단축 명령어로 해제
  const resUnblack = await hook("unblack", "악성신고자", "관리자");
  assertMatch(resUnblack?.title || "", /신고 블랙리스트 해제 완료/);

  // 14. /police block 호환성
  const resBlockCompat = await hook("police", "block 호환유저", "관리자");
  assertMatch(resBlockCompat?.title || "", /신고 블랙리스트 등록 완료/);
  const resUnblockCompat = await hook("police", "unblock 호환유저", "관리자");
  assertMatch(resUnblockCompat?.title || "", /신고 블랙리스트 해제 완료/);
});

Deno.test("!신고: 차단된 신고자는 접수가 거부되고 안내 메시지를 반환한다", async () => {
  const blob = memoryBlob();

  // 1. 정상 신고자
  const r1 = await handleReport(blob, CHANNEL, "선량한시청자", "@광고유저 불법 광고 도배");
  assertEquals(r1, "👮 [신고 접수]");

  // 2. 유저 차단 등록
  await blockReporter(blob, CHANNEL, "악성유저");
  assertEquals(await isReporterBlocked(blob, CHANNEL, "악성유저"), true);
  assertEquals(await isReporterBlocked(blob, CHANNEL, "@악성유저"), true); // @ 제거 호환

  // 3. 차단된 유저가 신고 시 즉시 거부
  const rBlocked = await handleReport(blob, CHANNEL, "악성유저", "@타겟유저 허위 신고");
  assertEquals(rBlocked, "🙅 신고 권한이 제한된 사용자입니다.");

  // 4. 환경변수 기반 차단 검증
  Deno.env.set("REPORT_BLOCKED_USERS", "환경차단자, 수베so");
  try {
    assertEquals(await isReporterBlocked(blob, CHANNEL, "환경차단자"), true);
    assertEquals(await isReporterBlocked(blob, CHANNEL, "수베so"), true);
    const rEnvBlocked = await handleReport(blob, CHANNEL, "수베so", "@테스트 신고");
    assertEquals(rEnvBlocked, "🙅 신고 권한이 제한된 사용자입니다.");
  } finally {
    Deno.env.delete("REPORT_BLOCKED_USERS");
  }

  // 5. 차단 해제 시 정상 접수 복구
  await unblockReporter(blob, CHANNEL, "악성유저");
  assertEquals(await isReporterBlocked(blob, CHANNEL, "악성유저"), false);

  // 6. YT_REPORT_IGNORE 환경변수: 피신고자 보호 대상은 피신고 시 거부되지만, 타인 신고(!신고)는 정상 가능
  Deno.env.set("YT_REPORT_IGNORE", "홍탕수다냥,수베so,릴라rr");
  try {
    // 보호 대상(릴라rr) 신고 시 거부
    const rProtected = await handleReport(blob, CHANNEL, "선량한시청자", "@릴라rr 욕설");
    assertEquals(rProtected, "🙅 화이트리스트는 신고할 수 없습니다.");

    // 화이트리스트 대상자(수베so)가 타인을 신고할 때는 정상 접수됨 (상호 연동 분리)
    delete blob.data[`report_cooldown_ch_${CHANNEL}`];
    const rWhitelistReporter = await handleReport(blob, CHANNEL, "수베so", "@분란유저 도배");
    assertEquals(rWhitelistReporter, "👮 [신고 접수]");

    // 자기 자신 신고 방지
    const rSelf = await handleReport(blob, CHANNEL, "일반시청자", "@일반시청자 트롤");
    assertEquals(rSelf, "🙅 자기 자신은 신고할 수 없습니다.");
  } finally {
    Deno.env.delete("YT_REPORT_IGNORE");
  }
});

Deno.test("폴리스 대시보드: 신고 로그 저장 및 관리 기능 검증", async () => {
  const blob = memoryBlob();

  // 1. 초기 상태: 로그 비어 있음
  const initialLogs = await getReportLogs(blob, CHANNEL);
  assertEquals(initialLogs.length, 0);

  // 2. !신고 접수 시 상세 로그(신고자, 신고대상, 분리된 사유, 누적횟수)가 저장됨
  const res1 = await handleReport(blob, CHANNEL, "@JiN_KY_00", "@수맘_개굴 수맘");
  assertEquals(res1, "👮 [신고 접수]");

  const logs1 = await getReportLogs(blob, CHANNEL);
  assertEquals(logs1.length, 1);
  assertEquals(logs1[0].caller, "@JiN_KY_00");
  assertEquals(logs1[0].target, "수맘_개굴");
  assertEquals(logs1[0].reason, "수맘");
  assertEquals(logs1[0].count, 1);
  assertMatch(logs1[0].atKst, /^\d{2}\.\d{2} \d{2}:\d{2}$/);

  // 3. getPoliceData 조회 시 targets, logs, blocked, enabled 모두 반환
  const policeData = await getPoliceData(blob, CHANNEL);
  assertEquals(policeData.ok, true);
  assertEquals(policeData.enabled, true);
  assertEquals(policeData.targets.length, 1);
  assertEquals(policeData.targets[0].target, "수맘_개굴");
  assertEquals(policeData.logs.length, 1);

  // 4. 개별 로그 삭제
  const logId = logs1[0].id;
  await deleteReportLog(blob, CHANNEL, logId);
  const logsAfterDel = await getReportLogs(blob, CHANNEL);
  assertEquals(logsAfterDel.length, 0);

  // 5. 대상별 로그 초기화 및 전체 초기화
  await addReportLog(blob, CHANNEL, {
    id: "rep_1",
    at: new Date().toISOString(),
    atKst: "10.23 17:00",
    caller: "유저1",
    target: "대상A",
    reason: "도배",
    count: 1,
  });
  await addReportLog(blob, CHANNEL, {
    id: "rep_2",
    at: new Date().toISOString(),
    atKst: "10.23 17:01",
    caller: "유저2",
    target: "대상B",
    reason: "욕설",
    count: 1,
  });
  assertEquals((await getReportLogs(blob, CHANNEL)).length, 2);

  // 대상A 만 초기화
  await clearReportLogs(blob, CHANNEL, "대상A");
  const remainingLogs = await getReportLogs(blob, CHANNEL);
  assertEquals(remainingLogs.length, 1);
  assertEquals(remainingLogs[0].target, "대상B");

  // 전체 로그 초기화
  await clearReportLogs(blob, CHANNEL);
  assertEquals((await getReportLogs(blob, CHANNEL)).length, 0);
});

Deno.test("피신고자 보호 대상(화이트리스트): 보호 등록 시 신고 접수 거부 및 텔레그램 명령어 연동", async () => {
  const blob = memoryBlob();

  // 1. 초기 상태: 일반 사용자는 신고 접수 가능
  const r1 = await handleReport(blob, CHANNEL, "신고자A", "@게스트1 트롤");
  assertEquals(r1, "👮 [신고 접수]");

  // 2. 게스트1 을 피신고자 보호 대상(화이트리스트)으로 등록
  const { added, list } = await protectTarget(blob, CHANNEL, "게스트1");
  assertEquals(added, true);
  assertEquals(list.includes("게스트1"), true);
  assertEquals(await isTargetProtected(blob, CHANNEL, "게스트1"), true);

  // 3. 보호 대상 신고 시 즉시 거부 ("🙅 화이트리스트는 신고할 수 없습니다.")
  const rProtected = await handleReport(blob, CHANNEL, "신고자B", "@게스트1 분란");
  assertEquals(rProtected, "🙅 화이트리스트는 신고할 수 없습니다.");

  // 4. 텔레그램 명령어 연동: /protect, /unprotect, /whitelist
  const hook = telegramCommands(blob, new URL("https://example.com"));
  const cmdProtect = await hook("protect", "게스트2", "admin");
  assertMatch(cmdProtect?.title || "", /보호 대상.*등록 완료/);

  const cmdList = await hook("whitelist", "", "admin");
  assertMatch(cmdList?.title || "", /보호 대상.*목록/);

  const cmdUnprotect = await hook("unprotect", "게스트1", "admin");
  assertMatch(cmdUnprotect?.title || "", /보호 대상 해제 완료/);
  assertEquals(await isTargetProtected(blob, CHANNEL, "게스트1"), false);

  // 5. 대소문자 입력 시 표기명 갱신 및 @ 핸들 접두사 정규화 검증
  await protectTarget(blob, CHANNEL, "jin_ky_00");
  assertEquals((await getProtectedTargets(blob, CHANNEL)).includes("jin_ky_00"), true);
  // 대문자 @JIN_KY_00 으로 재등록 시 대소문자 표기가 최신 입력(JIN_KY_00)으로 갱신됨
  await protectTarget(blob, CHANNEL, "@JIN_KY_00");
  const pList = await getProtectedTargets(blob, CHANNEL);
  assertEquals(pList.includes("JIN_KY_00"), true);
  assertEquals(await isTargetProtected(blob, CHANNEL, "jin_ky_00"), true);
  assertEquals(await isTargetProtected(blob, CHANNEL, "@JIN_KY_00"), true);
});

Deno.test("!신고: 신고자는 동일 대상에게 1회만 적용되고, 재신고 시 거부된다", async () => {
  const blob = memoryBlob();

  // 1. 신고자A 가 @홍길동 신고 -> 성공
  const r1 = await handleReport(blob, CHANNEL, "신고자A", "@홍길동 1차 신고");
  assertEquals(r1, "👮 [신고 접수]");

  // 쿨다운 초기화
  delete blob.data[`report_cooldown_ch_${CHANNEL}`];
  delete blob.data[`report_cooldown_u_${CHANNEL}_신고자A`];

  // 2. 신고자A 가 동일 대상 @홍길동 재신고 -> 거부 ("🙅 이미 신고한 대상입니다.")
  const rDuplicate = await handleReport(blob, CHANNEL, "신고자A", "@홍길동 2차 시도");
  assertEquals(rDuplicate, "🙅 이미 신고한 대상입니다.");

  // 3. 누적 인원 확인 -> 여전히 1명
  const pData1 = await getPoliceData(blob, CHANNEL);
  assertEquals(pData1.targets[0].count, 1);
  assertEquals(pData1.targets[0].reporters, ["신고자A"]);

  // 4. 신고자A 가 다른 대상 @이순신 신고 -> 성공
  delete blob.data[`report_cooldown_ch_${CHANNEL}`];
  delete blob.data[`report_cooldown_u_${CHANNEL}_신고자A`];
  const rDifferentTarget = await handleReport(blob, CHANNEL, "신고자A", "@이순신 분란");
  assertEquals(rDifferentTarget, "👮 [신고 접수]");

  // 5. 신고자B 가 @홍길동 신고 -> 성공 (2명으로 증가)
  delete blob.data[`report_cooldown_ch_${CHANNEL}`];
  const rOtherReporter = await handleReport(blob, CHANNEL, "신고자B", "@홍길동 욕설");
  assertEquals(rOtherReporter, "👮 [신고 접수]");

  const pData2 = await getPoliceData(blob, CHANNEL);
  const hong = pData2.targets.find((t) => t.target === "홍길동");
  assertEquals(hong?.count, 2);
  assertEquals(hong?.reporters.length, 2);
});

Deno.test("!신고: 대상자가 채금 중이면 대기 안내, 채금 만료 후에는 기존 신고자가 다시 신고 가능", async () => {
  const blob = memoryBlob();

  // 신고자1이 @홍길동 신고
  const r1 = await handleReport(blob, CHANNEL, "신고자1", "@홍길동 1차 신고");
  assertEquals(r1, "👮 [신고 접수]");

  // 3명 누적으로 채금 발동 상태 시뮬레이션
  const rs = await readReports(blob);
  rs.targets["홍길동"].timedOut = true;
  rs.targets["홍길동"].timeoutStep = 1;
  rs.targets["홍길동"].timeoutUntil = Date.now() + 600 * 1000; // 10분 후
  rs.targets["홍길동"].reporters = {}; // 채금 발동 시 신고자 리셋
  await blob.setJSON(REPORTS_KEY, rs);

  delete blob.data[`report_cooldown_ch_${CHANNEL}`];
  delete blob.data[`report_cooldown_u_${CHANNEL}_신고자1`];

  // 채금 진행 중 신고 시 안내 메시지
  const rDuring = await handleReport(blob, CHANNEL, "신고자1", "@홍길동 또 신고");
  assert(rDuring.includes("현재 채금 진행 중"));

  // 채금 만료 시뮬레이션 (timeoutUntil 과거)
  rs.targets["홍길동"].timeoutUntil = Date.now() - 1000;
  await blob.setJSON(REPORTS_KEY, rs);

  delete blob.data[`report_cooldown_ch_${CHANNEL}`];
  delete blob.data[`report_cooldown_u_${CHANNEL}_신고자1`];

  // 채금 만료 후 기존 신고자1이 다시 @홍길동 신고 가능!
  const rAfter = await handleReport(blob, CHANNEL, "신고자1", "@홍길동 채금 풀리고 또 난동");
  assertEquals(rAfter, "👮 [신고 접수]");

  const pData = await getPoliceData(blob, CHANNEL);
  const hong = pData.targets.find((t) => t.target === "홍길동");
  assertEquals(hong?.count, 1);
  assertEquals(hong?.reporters, ["신고자1"]);
});

