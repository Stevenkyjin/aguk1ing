// 2026.12.03 Ver. 2.4.34
// stack_test.ts — 스택 장부 엔진 및 shared 유틸리티 단위 테스트.
import {
  applyStackAction,
  milestoneReached,
  parsePositiveAmount,
  readStack,
  roundAmount,
  sanitizeStack,
} from "./stack.ts";
import type { BlobStore } from "./core.ts";
import { isReservedName, isSafeChannelName, isSafeItemName, normalizeChannel } from "./shared.ts";
import { stackStore, UpstashKvBlobStore } from "./storage.ts";
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";

function createMockBlob(): BlobStore {
  const store = new Map<string, unknown>();
  return {
    async getJSON(key: string) {
      return store.get(key);
    },
    async setJSON(key: string, value: unknown) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

Deno.test("스택 수량 파싱 및 반올림 검증", () => {
  if (roundAmount(1.2345678) !== 1.234568) {
    throw new Error("6자리 반올림 오류");
  }
  if (parsePositiveAmount("10") !== 10) throw new Error("정수 파싱 실패");
  if (parsePositiveAmount("0.5") !== 0.5) throw new Error("소수 파싱 실패");
  if (parsePositiveAmount("-1") !== null) throw new Error("음수 허용 오류");
  if (parsePositiveAmount("0") !== null) throw new Error("0 허용 오류");
  if (parsePositiveAmount("abc") !== null) throw new Error("문자열 허용 오류");
  if (parsePositiveAmount("1.1234567") !== null) throw new Error("소수점 6자리 초과 허용 오류");
});

Deno.test("이전 Blob 저장소는 동기화 중단 뒤에도 수량과 이력을 한 쌍으로 조회·복원한다", async () => {
  const data = new Map<string, unknown>([["stack_demo", { A: 1 }], ["history_demo", []]]);
  let rejectHistory = true;
  const raw: BlobStore = {
    async getJSON(key) { return data.get(key) ?? null; },
    async setJSON(key, value) {
      if (rejectHistory && key === "history_demo") throw new Error("local write unavailable");
      data.set(key, value);
    },
    async delete(key) { data.delete(key); },
    async list(prefix = "") { return [...data.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })); },
  };
  const first = stackStore(raw);
  await applyStackAction(first, "demo", "추가", "A", 1);
  const reopened = stackStore(raw);
  assertEquals(await reopened.getJSON("stack_demo"), { A: 2 });
  const history = await reopened.getJSON("history_demo") as { count: number }[];
  assertEquals(history.map(row => row.count), [2]);
  assertEquals((await reopened.list!()).map(row => row.key).sort(), ["history_demo", "stack_demo"]);
  await assertRejects(() => reopened.setJSON("stack_demo", { A: 9 }), Error, "unavailable");
  rejectHistory = false;
  await reopened.setJSON("stack_demo", { A: 9 });
  assertEquals(await raw.getJSON("history_demo"), history);
  assertEquals(await reopened.getJSON("stack_demo"), { A: 9 });
  assertEquals([...data.keys()].sort(), ["history_demo", "stack_demo"]);
});

Deno.test("KV 스택 변경과 초기화는 수량과 이력을 MSET 한 번에 보낸다", async () => {
  const commands: unknown[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    commands.push(JSON.parse(String(init?.body)));
    return Response.json({ result: "OK" });
  };
  try {
    const kv = new UpstashKvBlobStore("https://kv.example", "fixture");
    await kv.writeStackHistory("demo", { stack: { A: 2 }, history: ["add"] });
    await kv.writeStackHistory("demo", { stack: null, history: ["add", "reset"] });
    assertEquals(commands, [
      ["MSET", "stack_demo", '{"A":2}', "history_demo", '["add"]'],
      ["MSET", "stack_demo", "null", "history_demo", '["add","reset"]'],
    ]);
  } finally { globalThis.fetch = original; }
});

Deno.test("채널 및 항목 이름 검증과 예약어 차단 (보안 방어)", () => {
  if (!isSafeChannelName("test_channel")) throw new Error("정상 채널 거부");
  if (isSafeChannelName("constructor")) throw new Error("constructor 예약어 허용 오류");
  if (isSafeChannelName("__proto__")) throw new Error("__proto__ 예약어 허용 오류");
  if (isSafeChannelName("prototype")) throw new Error("prototype 예약어 허용 오류");
  if (isSafeChannelName("a".repeat(101))) throw new Error("채널 길이 초과 허용 오류");

  if (!isSafeItemName("흡연")) throw new Error("정상 항목 거부");
  if (isSafeItemName("constructor")) throw new Error("항목 constructor 예약어 허용 오류");
  if (isSafeItemName("")) throw new Error("빈 항목 허용 오류");

  if (isReservedName("CONSTRUCTOR")) throw new Error("대소문자 무관 예약어 판정 실패");
  if (normalizeChannel(" 암본이수혁 aguking ") !== "암본이수혁aguking") throw new Error("채널 별칭 정규화 실패");
  if (normalizeChannel(" custom_channel ") !== "custom_channel") throw new Error("채널 공백 정규화 실패");
});

Deno.test("sanitizeStack 객체 프로토타입 오염 방어", () => {
  const malformed = JSON.parse('{"__proto__": 123, "constructor": 456, "valid_item": 5}');
  const clean = sanitizeStack(malformed);
  if (Object.prototype.hasOwnProperty.call(clean, "constructor") && isSafeItemName("constructor")) {
    throw new Error("예약어 항목 누출");
  }
  if (clean.valid_item !== 5) throw new Error("정상 항목 누락");
  if (Object.getPrototypeOf(clean) !== null) throw new Error("프로토타입이 null이 아닙니다");
});

Deno.test("스택 추가 / 차감 / 삭제 / 초기화 생명주기 검증", async () => {
  const blob = createMockBlob();
  const channel = "test_chan";

  // 1. 추가
  const add1 = await applyStackAction(blob, channel, "추가", "흡연", 3);
  if (!add1.ok || add1.count !== 3) throw new Error("추가 실패");

  const add2 = await applyStackAction(blob, channel, "추가", "흡연", 2);
  if (!add2.ok || add2.count !== 5) throw new Error("누적 추가 실패");

  // 2. 다른 항목 추가
  await applyStackAction(blob, channel, "추가", "금연", 1);
  const current1 = await readStack(blob, channel);
  if (current1["흡연"] !== 5 || current1["금연"] !== 1) throw new Error("다중 항목 상태 불일치");

  // 3. 부분 차감
  const sub1 = await applyStackAction(blob, channel, "차감", "흡연", 2);
  if (!sub1.ok || sub1.count !== 3) throw new Error("차감 실패");

  // 4. 전액 차감 시 키 제거
  const sub2 = await applyStackAction(blob, channel, "차감", "금연", 1);
  if (!sub2.ok || sub2.count !== 0) throw new Error("전액 차감 실패");
  const current2 = await readStack(blob, channel);
  if ("금연" in current2) throw new Error("0 이하 항목이 스택에 잔존합니다");

  // 5. 없는 항목 차감 시 NOT_FOUND 에러
  const subNotFound = await applyStackAction(blob, channel, "차감", "없는항목", 1);
  if (subNotFound.ok || subNotFound.error !== "NOT_FOUND") throw new Error("없는 항목 차감 방어 실패");

  // 6. 삭제
  await applyStackAction(blob, channel, "삭제", "흡연");
  const current3 = await readStack(blob, channel);
  if ("흡연" in current3) throw new Error("삭제 실패");

  // 7. 초기화
  await applyStackAction(blob, channel, "추가", "테스트", 10);
  const init = await applyStackAction(blob, channel, "초기화");
  if (!init.ok) throw new Error("초기화 실패");
  const current4 = await readStack(blob, channel);
  if (Object.keys(current4).length !== 0) throw new Error("초기화 후 잔여 항목 존재");
});


Deno.test("milestoneReached: prev→next 로 새로 넘어선 마일스톤만 돌려준다", () => {
  const eq = (a: number | null, b: number | null, msg: string) => {
    if (a !== b) throw new Error(`${msg}: ${a} !== ${b}`);
  };
  eq(milestoneReached(8, 12, 10), 10, "8→12 은 10 달성");
  eq(milestoneReached(10, 12, 10), null, "이미 지난 10 은 다시 안 침");
  eq(milestoneReached(18, 23, 10), 20, "18→23 은 20 달성");
  eq(milestoneReached(19, 31, 10), 30, "여러 개 넘으면 가장 큰 것");
  eq(milestoneReached(0, 5, 10), null, "아직 10 못 넘음");
  eq(milestoneReached(5, 5, 10), null, "변화 없음");
  eq(milestoneReached(8, 12, 0), null, "step 0 이면 끔");
});

Deno.test("applyStackAction: 추가로 마일스톤을 넘으면 축하 메시지가 나온다", async () => {
  const blob = createMockBlob();
  const ch = "테스트채널";
  await applyStackAction(blob, ch, "추가", "흡연", 9); // 0 → 9
  const hit = await applyStackAction(blob, ch, "추가", "흡연", 2); // 9 → 11, 10 달성
  if (hit.milestone !== 10) throw new Error("마일스톤 10 미감지");
  if (!hit.message.includes("🎉") || !hit.message.includes("10 달성")) {
    throw new Error("축하 메시지 누락: " + hit.message);
  }
  const plain = await applyStackAction(blob, ch, "추가", "흡연", 1); // 11 → 12, 마일스톤 아님
  if (plain.milestone) throw new Error("마일스톤 오탐");
  if (plain.message.includes("🎉")) throw new Error("축하 메시지 오탐");
});
