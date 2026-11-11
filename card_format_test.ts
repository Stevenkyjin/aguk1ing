// 2026.11.11 Ver. 2.4.23
// card_format_test.ts — 텔레그램 카드 렌더링 규약 및 직접 HTML 태그 사용 금지 가드.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { escapeHtml as notifyEscapeHtml, renderCard } from "./notify.ts";
import { escapeHtml, scriptJson } from "./shared.ts";

// renderCard 는 lines/facts/hint 를 escapeHtml 로 이스케이프하고, 마크다운 표기만 서식으로 바꾼다.
//   `코드` → <code>코드</code>,  **굵게** → <b>굵게</b>
// 그래서 카드 줄에 <b>/<code> 를 직접 쓰면 글자 그대로 보인다. (한때 /감사·/tamper_test 버그)

Deno.test("renderCard: 백틱은 <code>, **는 <b> 로 변환된다", () => {
  const html = renderCard("log", "제목", { lines: ["`명령` 과 **강조** 확인"] });
  assert(html.includes("<code>명령</code>"), "백틱이 <code> 로 변환되지 않음");
  assert(html.includes("<b>강조</b>"), "** 가 <b> 로 변환되지 않음");
});

Deno.test("renderCard: 줄에 직접 쓴 <b>/<code> 는 서식이 아니라 글자로 이스케이프된다", () => {
  const html = renderCard("log", "제목", { lines: ["<b>직접</b> <code>태그</code>"] });
  assert(!html.includes("<b>직접</b>"), "직접 쓴 <b> 가 서식으로 새어 나옴");
  assert(html.includes("&lt;b&gt;") && html.includes("&lt;code&gt;"), "직접 태그가 이스케이프되지 않음");
});

Deno.test("renderCard: 빈 문자열 줄은 걸러지고, 폭 0 공백 줄은 간격으로 남는다", () => {
  const noGap = renderCard("log", "제목", { lines: ["A", "", "B"] });
  assertEquals(noGap.split("\n").filter((l) => l === "").length, 0, '"" 가 빈 줄로 남음 (걸러져야 함)');
  const withGap = renderCard("log", "제목", { lines: ["A", "​", "B"] });
  assert(withGap.includes("​"), "폭 0 공백 간격이 사라짐");
});

Deno.test("renderCard: facts 의 특수문자도 이스케이프된다 (주입 방지)", () => {
  const html = renderCard("warning", "제목", { facts: ["<script>", "a & b"] });
  assert(!html.includes("<script>"), "facts 의 <script> 가 그대로 노출됨");
  assert(html.includes("&lt;script&gt;") || html.includes("&amp;"), "facts 가 이스케이프되지 않음");
});

// ── 가드: 텔레그램 전용 파일의 카드 줄에 HTML 태그를 직접 쓰지 못하게 한다 ──
// 아래 파일들은 HTML 페이지를 만들지 않고 텔레그램 카드만 만든다. 따라서 이 파일 안의
// <b>·<code> 같은 태그는 거의 100% "카드 줄에 직접 태그를 쓴" 실수다. (renderCard 가 글자로 바꿈)
// 서식이 필요하면 백틱(`코드`) 또는 **굵게** 를 쓸 것.
Deno.test("가드: 텔레그램 카드 파일에 직접 HTML 태그(<b>/<code> 등)를 쓰지 않는다", async () => {
  const files = ["./tg_commands.ts", "./integrity.ts", "./announce.ts"];
  const tagRe = /<\/?(?:b|code|i|u|s|strong|em)>/g;
  const offenders: string[] = [];
  for (const rel of files) {
    const text = await Deno.readTextFile(new URL(rel, import.meta.url));
    text.split("\n").forEach((line, i) => {
      const m = line.match(tagRe);
      if (m) offenders.push(`${rel}:${i + 1}  ${m.join(",")}  →  ${line.trim().slice(0, 80)}`);
    });
  }
  assertEquals(
    offenders,
    [],
    "텔레그램 카드 줄에 직접 HTML 태그가 있습니다. 백틱/** 로 바꾸세요:\n" + offenders.join("\n"),
  );
});

Deno.test("escapeHtml & scriptJson: shared.ts 표준 5-엔티티 이스케이프 및 스크립트 탈출 방어", () => {
  const dangerous = `<script alert="xss"> & 'test'</script>`;
  const escaped = escapeHtml(dangerous);
  assertEquals(escaped, "&lt;script alert=&quot;xss&quot;&gt; &amp; &#39;test&#39;&lt;/script&gt;");

  // notify.ts 에서 재내보낸 escapeHtml 과 동일 동작 보장
  assertEquals(notifyEscapeHtml(dangerous), escaped);

  // scriptJson 은 < 문자를 \u003c 로 치환하여 </script> 태그 탈출 원천 차단
  const jsonWithScript = scriptJson({ html: "</script><script>alert(1)</script>" });
  assert(!jsonWithScript.includes("<"), "scriptJson 결과에 날것의 < 가 포함됨");
  assert(jsonWithScript.includes("\\u003c/script>"), "scriptJson 이 < 를 \\u003c 로 치환하지 않음");
});

