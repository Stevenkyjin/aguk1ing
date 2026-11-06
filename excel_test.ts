// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 TheNoir Inc. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 TheNoir Inc.의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.31 excel_test.ts — 게스트 후원 엑셀 봇(excel.ts) 파싱, 산식, CSV 및 명령 제어 단위 테스트
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  excelTestApi,
  parseAmount,
  parseCommand,
  setExcelAutoReset,
  timerQuery,
  useExcelDbForTest,
} from "./excel.ts";
import { PRIMARY_CHANNEL } from "./shared.ts";
import { sleep, withLedgerGuard } from "./core.ts";

function createMockSqlite() {
  return {
    // deno-lint-ignore require-await
    execute: async (_query: unknown) => {
      return { rows: [] };
    },
    // deno-lint-ignore require-await
    batch: async (_stmts: unknown[], _mode?: string) => {
      return [];
    },
  };
}

Deno.test("parseAmount: 올바른 양의 10진수 숫자만 파싱하고 0/음수/비정상/범위초과는 null 반환", () => {
  // 정상 숫자
  assertEquals(parseAmount("1"), 1);
  assertEquals(parseAmount("10000"), 10000);
  assertEquals(parseAmount("0.5"), 0.5);
  assertEquals(parseAmount("12.345678"), 12.345678);
  assertEquals(parseAmount("1000000000"), 1000000000); // 10억 상한

  // 비정상/범위초과/0/음수
  assertEquals(parseAmount("0"), null);
  assertEquals(parseAmount("-1"), null);
  assertEquals(parseAmount("-0.5"), null);
  assertEquals(parseAmount("1,000"), null); // 콤마 불허
  assertEquals(parseAmount("0x10"), null); // 16진수 불허
  assertEquals(parseAmount("1e3"), null); // 지수 표기 불허
  assertEquals(parseAmount("abc"), null);
  assertEquals(parseAmount(""), null);
  assertEquals(parseAmount(undefined), null);
  assertEquals(parseAmount("1000000001"), null); // 10억 초과
});

Deno.test("parseCommand: 추가/차감/삭제/초기화 명령 및 인자 파싱", () => {
  // 추가 (금액 지정)
  assertEquals(parseCommand("추가 홍길동 12000 벌금"), {
    command: "추가",
    name: "홍길동",
    amount: 12000,
    memo: "벌금",
  });

  // 추가 (금액 생략 시 기본 1)
  assertEquals(parseCommand("추가 홍길동"), {
    command: "추가",
    name: "홍길동",
    amount: 1,
    memo: "",
  });

  // 추가 (금액 생략 + 메모만 있음)
  assertEquals(parseCommand("추가 홍길동 합방 벌금 낼것"), {
    command: "추가",
    name: "홍길동",
    amount: 1,
    memo: "합방 벌금 낼것",
  });

  // 차감
  assertEquals(parseCommand("차감 이순신 500 간식비"), {
    command: "차감",
    name: "이순신",
    amount: 500,
    memo: "간식비",
  });

  // 차감 (기본 1)
  assertEquals(parseCommand("차감 이순신"), {
    command: "차감",
    name: "이순신",
    amount: 1,
    memo: "",
  });

  // 삭제
  assertEquals(parseCommand("삭제 강감찬"), {
    command: "삭제",
    name: "강감찬",
  });

  // 초기화
  assertEquals(parseCommand("초기화"), {
    command: "초기화",
  });

  // 알 수 없는 명령
  assertEquals(parseCommand("목록"), {
    command: "unknown",
  });
});

Deno.test("parseCommand: 예약어 및 비정상 금액 입력 시 거부 플래그 반환", () => {
  // Object.prototype 예약어 차단
  const res1 = parseCommand("추가 constructor 100");
  assertEquals(res1.command, "추가");
  if (res1.command === "추가") {
    assertEquals(res1.badName, "constructor");
  }

  const res2 = parseCommand("차감 prototype 100");
  assertEquals(res2.command, "차감");
  if (res2.command === "차감") {
    assertEquals(res2.badName, "prototype");
  }

  // 잘못된 금액 (0, 음수, 콤마 등)
  const res3 = parseCommand("추가 영희 0");
  assertEquals(res3.command, "추가");
  if (res3.command === "추가") {
    assertEquals(res3.badAmount, "0");
  }

  const res4 = parseCommand("추가 영희 -5");
  assertEquals(res4.command, "추가");
  if (res4.command === "추가") {
    assertEquals(res4.badAmount, "-5");
  }

  const res5 = parseCommand("추가 영희 1,000");
  assertEquals(res5.command, "추가");
  if (res5.command === "추가") {
    assertEquals(res5.badAmount, "1,000");
  }
});

Deno.test("timerQuery: 나이트봇 타이머의 '오늘' 쿼리만 빈 문자열로 정규화하고 유저 요청은 보존", () => {
  // 나이트봇 타이머 (nightbot-channel 헤더 존재, nightbot-user 헤더 없음)
  const timerReq = new Request(
    "https://aguking-excel.val.run/api/excel?q=오늘",
    {
      headers: {
        "user-agent": "Nightbot/1.0",
        "nightbot-channel": "name=test_ch&id=ch_123",
      },
    },
  );
  assertEquals(timerQuery(timerReq, "오늘"), "");
  assertEquals(timerQuery(timerReq, " 오늘 "), "");

  // 일반 채팅 유저 (nightbot-user 헤더 존재)
  const userReq = new Request(
    "https://aguking-excel.val.run/api/excel?q=%EC%98%A4%EB%8A%98",
    {
      headers: {
        "user-agent": "Nightbot/1.0",
        "nightbot-channel": "name=test_ch&id=ch_123",
        "nightbot-user": "name=hong&user=hong",
      },
    },
  );
  assertEquals(timerQuery(userReq, "오늘"), "오늘");

  // 일반 인물 조회 쿼리
  assertEquals(timerQuery(timerReq, "홍길동"), "홍길동");
});

Deno.test("csvCell: CSV 인젝션 방어 (수식 기호 이스케이프) 및 음수/콤마/따옴표 포맷팅", () => {
  const { csvCell } = excelTestApi;

  // 수식 문자(=, +, -, @, 탭, CR)로 시작하는 문자열은 ' 접두어 주입으로 실행 차단
  assertEquals(csvCell("=SUM(A1:A10)"), "'=SUM(A1:A10)");
  assertEquals(csvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assertEquals(csvCell("-cmd"), "'-cmd");
  assertEquals(csvCell("@malicious"), "'@malicious");
  assertEquals(csvCell("\tSecret"), "'\tSecret");

  // 일반 음수/양수 숫자는 따옴표/접두어 없이 보존
  assertEquals(csvCell("-15.5"), "-15.5");
  assertEquals(csvCell("+100"), "+100");
  assertEquals(csvCell("42"), "42");

  // 콤마, 따옴표, 줄바꿈 포함 시 RFC 4180 따옴표 감싸기 및 이중 따옴표 치환
  assertEquals(csvCell("홍길동, 철수"), '"홍길동, 철수"');
  assertEquals(csvCell('소개 "천재"'), '"소개 ""천재"""');
  assertEquals(csvCell("1행\n2행"), '"1행\n2행"');
});

Deno.test("handleCommand: 잘못된 입력 및 예약어에 대한 안내 메시지 반환", async () => {
  const mockDb = createMockSqlite();
  useExcelDbForTest(mockDb, mockBlob());

  const { handleCommand } = excelTestApi;

  // 이름 생략
  assertEquals(
    await handleCommand("test_ch", "추가", "nightbot"),
    "사용법: 추가 이름(띄어쓰기 없이) 금액 [메모]",
  );
  assertEquals(
    await handleCommand("test_ch", "차감", "nightbot"),
    "사용법: 차감 이름(띄어쓰기 없이) 금액 [메모]",
  );

  // 예약어 이름
  assertEquals(
    await handleCommand("test_ch", "추가 constructor 100", "nightbot"),
    "이름은 띄어쓰기 없이 100자 이내로 입력해주세요.",
  );

  // 잘못된 금액
  assertEquals(
    await handleCommand("test_ch", "추가 홍길동 0", "nightbot"),
    "금액은 0보다 큰 숫자로 입력해주세요. (예: 추가 홍길동 12000)",
  );
  assertEquals(
    await handleCommand("test_ch", "추가 홍길동 -5", "nightbot"),
    "금액은 0보다 큰 숫자로 입력해주세요. (예: 추가 홍길동 12000)",
  );
  assertEquals(
    await handleCommand("test_ch", "차감 홍길동 1,000", "nightbot"),
    "금액은 0보다 큰 숫자로 입력해주세요. (예: 차감 홍길동 12000)",
  );
});

Deno.test("resolveExcelChannel: 기본 채널 별칭 정규화", async () => {
  const mockDb = createMockSqlite();
  useExcelDbForTest(mockDb, mockBlob());

  const { resolveExcelChannel } = excelTestApi;

  // 공백이 포함된 레거시 별칭은 PRIMARY_CHANNEL로 정상 정규화
  const resolved = await resolveExcelChannel("암본이수혁 aguking");
  assertEquals(resolved, PRIMARY_CHANNEL);

  // 일반 채널 이름은 그대로 반환
  assertEquals(
    await resolveExcelChannel("my_custom_channel"),
    "my_custom_channel",
  );
});

function mockBlob() {
  const store = new Map<string, unknown>();
  return {
    getJSON: async (key: string) => structuredClone(store.get(key) ?? null),
    setJSON: async (key: string, value: unknown) => {
      store.set(key, structuredClone(value));
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  };
}

Deno.test("엑셀 SQL 쓰기는 복원 공통 잠금이 풀린 다음 실행한다", async () => {
  const blob = mockBlob();
  let writes = 0;
  useExcelDbForTest({
    ...createMockSqlite(),
    batch: async () => {
      writes++;
      return [];
    },
  }, blob);
  let ready!: () => void, resume!: () => void;
  const started = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const blocked = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const restoring = withLedgerGuard(blob, async () => {
    ready();
    await blocked;
  });
  await started;
  const writing = setExcelAutoReset("review", true);
  try {
    await sleep(10);
    assertEquals(writes, 0);
  } finally {
    resume();
  }
  await restoring;
  await writing;
  assertEquals(writes, 1);
});
