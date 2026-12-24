import type { JSONContent } from "@tiptap/core";
import { expect, test } from "vitest";
import { bodySchema } from "../editor/schema";
import { fromMarkdown, toMarkdown } from "./markdown";

const t = (text: string, ...marks: string[]): JSONContent => ({ type: "text", text, ...(marks.length && { marks: marks.map((type) => ({ type })) }) });
const br = { type: "hardBreak" };
const p = (...content: (JSONContent | string)[]): JSONContent => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? t(c) : c)) });
const node = (type: string, ...content: JSONContent[]): JSONContent => ({ type, content });
const list = (type: string, start: number | null, ...items: JSONContent[][]): JSONContent => ({
  type,
  ...(start && { attrs: { start, type: null } }),
  content: items.map((content) => ({ type: "listItem", content })),
});
const cell = (type: string, ...content: JSONContent[]) => ({ type, content });

/** 스키마의 기본값을 채우고 청크 ID를 지워 비교한다. */
const normal = (body: JSONContent) => {
  const doc = bodySchema.nodeFromJSON(body);
  doc.check();
  return JSON.parse(JSON.stringify(doc.toJSON(), (key, value) => (key === "chunkId" ? undefined : value)));
};

test.each<[string, JSONContent[]]>([
  ["제목", [1, 2, 3].map((level) => ({ type: "heading", attrs: { level }, content: [t(`${level}. 배경`)] }))],
  ["숫자로 시작하는 문단", [p("2026. 12. 24. 작성"), p("1) 항목"), p("1. 추진 배경", br, "2. 계획")]],
  ["기호로 시작하는 문단", [p("- 대시"), p("# 해시"), p("> 부등호"), p("+ 더하기"), p("===", br, "---"), p("-12% 감소")]],
  ["서식 기호가 든 글", [p("2 * 3 * 4, *별표*, _밑줄_, file_name_v2, `코드`, ~~물결~~, [링크](x), a|b, \\n, $5와 $6")]],
  ["태그처럼 보이는 글", [p("a<b>c</b> &amp; <!-- x --> A&B")]],
  ["기호와 조사 사이의 굵게", [p("전년보다 ", t("+12%", "bold"), " 늘었다"), p("약", t("+3%", "bold"), "다"), p(t("매출(잠정)", "bold"), "은 ", t("“강조”", "bold"), "라고 ", t("했다.", "italic"), "그리고")]],
  ["겹치거나 맞닿은 서식", [p(t("가", "bold"), t("나", "bold", "italic"), t("다", "italic"), t("라", "bold"), "마"), p(t("전부", "bold", "italic"))]],
  ["서식 안의 줄바꿈", [p(t("한 줄", "bold"), br, t("두 줄", "bold"))]],
  ["겹친 목록", [list("bulletList", null, [p("가"), list("orderedList", 1, [p("나")], [p("다"), list("bulletList", null, [p("라")])])], [p("- 마")])]],
  ["중간 번호에서 시작하는 목록", [p("앞"), list("orderedList", 3, [p("셋"), list("orderedList", 7, [p("일곱")])], [p("넷")])]],
  ["이어진 두 목록", [list("bulletList", null, [p("가")]), list("bulletList", null, [p("나")])]],
  ["인용구", [node("blockquote", p("가", br, "나"), p("다")), p("뒤")]],
  [
    "표",
    [
      node(
        "table",
        node("tableRow", cell("tableHeader", p("구분|값")), cell("tableHeader", { type: "paragraph" })),
        node("tableRow", cell("tableCell", p("a\\b", br, "c")), cell("tableCell", p(t("12%", "bold")))),
      ),
      p("뒤"),
    ],
  ],
])("내보냈다가 불러오면 같다: %s", async (_, content) => {
  const body = { type: "doc", content };
  expect(normal(await fromMarkdown(bodySchema, toMarkdown(body)))).toEqual(normal(body));
});

test("서식 양 끝의 공백은 서식 밖으로 옮긴다", () => {
  expect(toMarkdown({ type: "doc", content: [p("앞", t(" 굵게 ", "bold"), "뒤")] })).toBe("앞 **굵게** 뒤\n");
});

test("태그는 별표로 쓸 수 없는 자리에만 쓴다", () => {
  const bold = (before: string, text: string, after: string) => toMarkdown({ type: "doc", content: [p(before, t(text, "bold"), after)] });
  expect(bold("전년보다 ", "12%", " 증가")).toBe("전년보다 **12%** 증가\n");
  expect(bold("총 ", "매출(잠정)", "은")).toBe("총 <strong>매출(잠정)</strong>은\n");
});

test("지원하지 않는 요소도 글자는 남긴다", async () => {
  const source = [
    "#### 작은 제목", "[링크](https://example.com) ~~취소~~ `코드`", "![그림 설명](a.png)", "- [x] 끝난 일\n- [ ] 남은 일",
    "```js\nconst a = 1;\nconst b = 2;\n```", "- 첫 문단\n\n  둘째 문단", "> # 인용 제목\n> - 인용 목록", "***", "<script>alert(1)</script>끝",
  ].join("\n\n");
  const body = await fromMarkdown(bodySchema, source);
  const doc = bodySchema.nodeFromJSON(body);
  doc.check();
  const text = doc.textBetween(0, doc.content.size, "\n", "\n");
  for (const kept of ["작은 제목", "링크 취소 코드", "그림 설명", "[x] 끝난 일", "[ ] 남은 일", "const a = 1;\nconst b = 2;", "첫 문단", "둘째 문단", "인용 제목", "인용 목록", "끝"]) {
    expect(text).toContain(kept);
  }
  expect(text).not.toContain("alert");
});

test("불러온 문단마다 다른 청크 ID를 준다", async () => {
  const ids: string[] = [];
  bodySchema.nodeFromJSON(await fromMarkdown(bodySchema, "# 가\n\n나\n\n- 다")).descendants((n) => void (n.isTextblock && ids.push(n.attrs.chunkId)));
  expect(ids).toHaveLength(3);
  expect(new Set(ids.filter(Boolean)).size).toBe(3);
});

test("빈 파일도 열린다", async () => {
  bodySchema.nodeFromJSON(await fromMarkdown(bodySchema, "")).check();
});
