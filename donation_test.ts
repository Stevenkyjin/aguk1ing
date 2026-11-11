// 2026.11.11 Ver. 2.4.23
// donation_test.ts — 후원 금액 분류와 룰렛 결과 회귀 테스트.
import {
  donationCandidates,
  rouletteCandidates,
} from "./donation.ts";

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

