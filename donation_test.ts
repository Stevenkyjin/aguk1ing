// 2026.12.01 Ver. 2.4.33
// donation_test.ts — 후원 금액 분류와 룰렛 결과 회귀 테스트.
import {
  donationCandidates,
  handleDonationReceipts,
  rouletteCandidates,
} from "./donation.ts";

import { sha256Hex } from "./core.ts";

function assertEqual(actual: unknown, expected: unknown, message: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message}: expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)}`,
    );
  }
}

Deno.test("기본 후원 단가는 지정된 항목으로 분류된다", () => {
  assertEqual(donationCandidates(11_900), [[{ item: "흡연", count: 1 }]], "11,900원");
  assertEqual(donationCandidates(12_000), [[{ item: "금연", count: 1 }]], "12,000원");
  assertEqual(donationCandidates(14_000), [[{ item: "먹어", count: 1 }]], "14,000원");
  assertEqual(donationCandidates(15_000), [[{ item: "먹지마", count: 1 }]], "15,000원");
});

Deno.test("기존 주 단가가 공배수에서 우선한다", () => {
  assertEqual(donationCandidates(60_000), [[{ item: "금연", count: 5 }]], "60,000원은 금연 5로 자동 분류");
});

Deno.test("현재 제외 설정인 30,000원·150,000원·300,000원은 자동 적립 후보가 없다", () => {
  assertEqual(donationCandidates(30_000), [], "30,000원 제외");
  assertEqual(donationCandidates(150_000), [], "150,000원 제외");
  assertEqual(donationCandidates(300_000), [], "300,000원 제외");
});

Deno.test("메시지로 공배수 후보를 좁힐 수 없는 금액은 선택 대기로 남는다", () => {
  assertEqual(donationCandidates(210_000), [
    [{ item: "먹어", count: 15 }],
    [{ item: "먹지마", count: 14 }],
  ], "210,000원 공배수");
});

Deno.test("등록된 룰렛 결과만 합산한다", () => {
  assertEqual(rouletteCandidates(["3잔", "짠", "꽝"]), [[{ item: "짠", count: 4 }]], "3잔 + 짠, 꽝은 제외");
  assertEqual(rouletteCandidates(["꽝", "나가리"]), [], "미등록 결과");
});

Deno.test("후원 장부 조회는 기존 ID 상태만 읽으며 읽기 오류는 재처리하지 않는다", async () => {
  const original = Deno.env.get("DONATION_API_SECRET");
  Deno.env.set("DONATION_API_SECRET", "local-test-only");
  try {
    const ids = ["1","2","3","4"].map(s => s.padStart(32, "0"));
    const values = new Map<string, unknown>([
      ["donation_ids_demo", [ids[0]]],
      ["donation_done_demo_" + (await sha256Hex(ids[1])).slice(0,32), { at: "recorded" }],
      ["donation_pending_demo_" + (await sha256Hex(ids[2])).slice(0,32), { uid: ids[2] }],
    ]);
    const store = {
      getJSON: async (key: string) => values.get(key),
      setJSON: async () => { throw new Error("unexpected write"); },
      delete: async () => { throw new Error("unexpected delete"); }
    };
    const request = (query = false) => new Request("https://test.invalid/api/donation/receipts" +
      (query ? "?key=local-test-only" : ""), { method: "POST", headers: query ? {} : { "x-donation-key": "local-test-only" },
      body: JSON.stringify({channel:"demo", ids}) });
    assertEqual((await handleDonationReceipts(request(true), store)).status, 403, "헤더 인증");
    const response = await handleDonationReceipts(request(), store);
    assertEqual((await response.json()).states, ["processed","processed","held","unseen"], "처리 상태");
    const fail = { ...store, getJSON: async () => { throw new Error("unavailable"); } };
    assertEqual((await handleDonationReceipts(request(), fail)).status, 503, "조회 오류");
  } finally {
    if (original === undefined) Deno.env.delete("DONATION_API_SECRET");
    else Deno.env.set("DONATION_API_SECRET", original);
  }
});
