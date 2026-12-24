import { beforeEach, describe, expect, test } from "vitest";
import * as Y from "yjs";
import { BODY, bodySchema } from "../editor/schema";
import { createDoc, parseSnapshot, takeSnapshot } from "./snapshot";
import { isStale, setStatus, submit, type SuggestionMap, suggestionsOf } from "./suggestions";
import type { InlineContent, ReportSnapshot } from "./types";

const t = (text: string): InlineContent => [{ type: "text", text }];
const minsu = { id: "m", name: "민수" };
const jihyun = { id: "j", name: "지현" };

describe("제안", () => {
  let map: SuggestionMap;
  beforeEach(() => void (map = suggestionsOf(new Y.Doc())));
  const list = () => [...map.values()].map((s) => [s.author.name, s.status]);
  const add = (author = minsu, proposed = t("새 글"), chunkId = "a") => submit(map, { chunkId, author, base: t("원문"), proposed });

  test("원문과 같으면 등록하지 않는다", () => {
    expect(add(minsu, t("원문"))).toBe(false);
    expect(map.size).toBe(0);
  });

  test("다시 제안하면 같은 청크의 내 이전 제안만 닫힌다", () => {
    add();
    add(jihyun);
    add(minsu, t("다른 문단"), "b");
    add(minsu, t("고친 글"));
    expect([...map.values()].filter((s) => s.status === "closed").map((s) => [s.author.name, s.chunkId])).toEqual([["민수", "a"]]);
  });

  test("하나를 반영해도 나머지는 열린 채 구버전이 된다", () => {
    add();
    add(jihyun, t("지현 글"));
    const [first, second] = [...map.values()];
    expect(isStale(second, t("원문"))).toBe(false);
    setStatus(map, first.id, "applied");
    expect(list()).toEqual(expect.arrayContaining([["민수", "applied"], ["지현", "open"]]));
    expect(isStale(second, first.proposed)).toBe(true);
    // 반영을 취소해 본문이 돌아오면 구버전 표시도 사라진다.
    expect(isStale(second, t("원문"))).toBe(false);
  });

  test("닫힌 제안을 다시 열면 그 사이의 내 제안이 닫힌다", () => {
    add();
    const old = [...map.keys()][0];
    add(minsu, t("고친 글"));
    setStatus(map, old, "open");
    expect([...map.values()].filter((s) => s.status === "open").map((s) => s.id)).toEqual([old]);
  });
});

describe("스냅샷", () => {
  const snapshot: ReportSnapshot = {
    schemaVersion: 1,
    savedAt: 1,
    meta: { title: "보고서", hostId: "h", font: "gothic" },
    body: {
      type: "doc",
      content: [
        { type: "heading", attrs: { chunkId: "a", level: 1 }, content: [{ type: "text", text: "제목" }] },
        { type: "paragraph", attrs: { chunkId: "b" }, content: [{ type: "text", text: "굵게", marks: [{ type: "bold" }] }, { type: "hardBreak" }] },
      ],
    },
    suggestions: [{ id: "s", chunkId: "b", author: minsu, base: t("원문"), proposed: [], createdAt: 1, status: "open" }],
  };
  const parse = (value: unknown) => parseSnapshot(bodySchema, JSON.stringify(value));

  test("저장했다 열어도 본문, 청크 ID, 제안이 같다", () => {
    const again = takeSnapshot(createDoc(bodySchema, BODY, parse(snapshot)), BODY);
    const node = (json: unknown) => bodySchema.nodeFromJSON(json);
    expect(node(again.body).eq(node(snapshot.body))).toBe(true);
    expect({ ...again, body: 0, savedAt: 0 }).toEqual({ ...snapshot, body: 0, savedAt: 0 });
  });

  test.each<[string, unknown]>([
    ["다른 버전", { ...snapshot, schemaVersion: 2 }],
    ["배열", []],
    ["없는 블록", { ...snapshot, body: { type: "doc", content: [{ type: "codeBlock" }] } }],
    ["문서가 아닌 본문", { ...snapshot, body: { type: "paragraph" } }],
    ["알 수 없는 폰트", { ...snapshot, meta: { ...snapshot.meta, font: "x" } }],
    ["잘못된 제안 상태", { ...snapshot, suggestions: [{ ...snapshot.suggestions[0], status: "x" }] }],
    ["제안 안의 블록", { ...snapshot, suggestions: [{ ...snapshot.suggestions[0], proposed: [{ type: "paragraph" }] }] }],
  ])("%s은(는) 거부한다", (_, value) => expect(() => parse(value)).toThrow("백업 파일을 열 수 없습니다"));

  test("JSON이 아니면 거부한다", () => expect(() => parseSnapshot(bodySchema, "{")).toThrow("JSON"));
});
