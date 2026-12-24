import { describe, expect, test } from "vitest";
import { diffInline } from "./diff";
import type { InlineContent } from "./types";

const t = (text: string, ...marks: string[]): InlineContent =>
  text ? [{ type: "text", text, ...(marks.length && { marks: marks.map((type) => ({ type })) }) }] : [];

const show = (a: InlineContent, b: InlineContent) =>
  diffInline(a, b)
    .map(({ kind, text }) => (kind === "same" ? text : kind === "del" ? `[-${text}-]` : `{+${text}+}`))
    .join("");

describe("diffInline", () => {
  test.each([
    ["조사만 바뀌면 조사만 표시", "보고서를 쓴다", "보고서는 쓴다", "보고서[-를-]{+는+} 쓴다"],
    ["숫자는 통째로 표시", "전년보다 12% 늘었다", "전년보다 15% 늘었다", "전년보다 [-12-]{+15+}% 늘었다"],
    ["영어 단어는 통째로 표시", "the cat sat", "the car sat", "the [-cat-]{+car+} sat"],
    ["단어 추가", "매출이 늘었다", "매출이 크게 늘었다", "매출이 {+크게 +}늘었다"],
    ["이어진 단어 교체는 하나로 묶음", "올해 매출 증가", "지난 분기 증가", "[-올해 매출-]{+지난 분기+} 증가"],
    ["같은 내용", "그대로", "그대로", "그대로"],
    ["전부 삭제", "글", "", "[-글-]"],
    ["빈 문단에 추가", "", "글", "{+글+}"],
  ])("%s", (_, a, b, expected) => expect(show(t(a), t(b))).toBe(expected));

  test("서식만 바뀌어도 드러난다", () => {
    expect(show(t("중요"), t("중요", "bold"))).toBe("[-중요-]{+중요+}");
  });

  test("자모가 분리된 한글도 같은 글자로 본다", () => {
    expect(show(t("보고서".normalize("NFD")), t("보고서"))).toBe("보고서");
  });

  test("줄바꿈을 비교한다", () => {
    expect(show(t("가 나"), [...t("가"), { type: "hardBreak" }, ...t("나")])).toBe("가[- -]{+\n+}나");
  });

  test("어떤 입력이든 삭제를 빼면 새 글, 추가를 빼면 원문이 된다", () => {
    const words = ["보고서를", "보고서는", " ", "  ", "12", "15%", "cat", "car", ".", "매출", "👨‍👩‍👧", "가"];
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const text = () => Array.from({ length: Math.floor(random() * 12) }, () => words[Math.floor(random() * words.length)]).join("");
    for (let i = 0; i < 2000; i++) {
      const [a, b] = [text(), text()];
      const segments = diffInline(t(a), t(b));
      const join = (skip: string) => segments.filter((s) => s.kind !== skip).map((s) => s.text).join("");
      expect(join("add")).toBe(a);
      expect(join("del")).toBe(b);
    }
  });
});
