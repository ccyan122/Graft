import { Editor, type JSONContent } from "@tiptap/core";
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap";
import { afterEach, describe, expect, test } from "vitest";
import YProvider from "y-partyserver/provider";
import * as Y from "yjs";
import { indexChunks, replaceChunk, suggestableChunkAt } from "./chunks";
import { BODY, bodyExtensions, bodySchema, chunkExtensions } from "./schema";

function paste(editor: Editor, html: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  const clipboardData = { getData: (type: string) => (type === "text/html" ? html : ""), files: [] };
  editor.view.dom.dispatchEvent(Object.assign(event, { clipboardData }));
}

const p = (chunkId: string, text = ""): JSONContent => ({
  type: "paragraph",
  attrs: { chunkId },
  content: text ? [{ type: "text", text }] : [],
});

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function open(...content: JSONContent[]) {
  const ydoc = new Y.Doc();
  prosemirrorJSONToYXmlFragment(bodySchema, { type: "doc", content }, ydoc.getXmlFragment(BODY));
  const editor = new Editor({ element: document.createElement("div"), extensions: bodyExtensions(ydoc, new YProvider("localhost", "room", ydoc, { connect: false })) });
  editors.push(editor);
  return editor;
}

/** [ID, 글자] 목록. 새로 생긴 ID는 "new"로 적는다. */
function ids(editor: Editor, known = ["a", "b", "c"]) {
  const out: [string, string][] = [];
  editor.state.doc.descendants((node) => {
    if (node.isTextblock) out.push([known.includes(node.attrs.chunkId) ? node.attrs.chunkId : node.attrs.chunkId ? "new" : "없음", node.textContent]);
  });
  return out;
}

const caret = (editor: Editor, id: string, offset: number) =>
  editor.commands.setTextSelection(indexChunks(editor.state.doc).get(id)!.pos + 1 + offset);

describe("청크 ID", () => {
  test("가운데서 나누면 앞쪽이 기존 ID를 갖는다", () => {
    const e = open(p("a", "앞뒤"));
    caret(e, "a", 1);
    e.commands.splitBlock();
    expect(ids(e)).toEqual([["a", "앞"], ["new", "뒤"]]);
  });

  test("끝에서 나누면 글이 있는 쪽이 기존 ID를 갖는다", () => {
    const e = open(p("a", "글"));
    caret(e, "a", 1);
    e.commands.splitBlock();
    expect(ids(e)).toEqual([["a", "글"], ["new", ""]]);
  });

  test("맨 앞에서 나누면 기존 ID가 글을 따라간다", () => {
    const e = open(p("a", "글"));
    caret(e, "a", 0);
    e.commands.splitBlock();
    expect(ids(e)).toEqual([["new", ""], ["a", "글"]]);
  });

  test("제목과 리스트 항목을 나눠도 같다", () => {
    const e = open(
      { type: "heading", attrs: { level: 2, chunkId: "a" }, content: [{ type: "text", text: "앞뒤" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [p("b", "앞뒤")] }] },
    );
    caret(e, "a", 1);
    e.commands.splitBlock();
    caret(e, "b", 1);
    e.commands.splitListItem("listItem");
    expect(ids(e)).toEqual([["a", "앞"], ["new", "뒤"], ["b", "앞"], ["new", "뒤"]]);
  });

  test("합치면 앞 문단의 ID가 남는다", () => {
    const e = open(p("a", "앞"), p("b", "뒤"));
    caret(e, "b", 0);
    e.commands.joinBackward();
    expect(ids(e)).toEqual([["a", "앞뒤"]]);
  });

  test("나누기를 취소하면 원래대로 돌아온다", () => {
    const e = open(p("a", "앞뒤"));
    caret(e, "a", 1);
    e.commands.splitBlock();
    e.commands.undo();
    expect(ids(e)).toEqual([["a", "앞뒤"]]);
  });

  test("문단 하나를 제목으로 바꿔도 유지된다", () => {
    const e = open(p("a", "글"));
    caret(e, "a", 0);
    e.commands.toggleHeading({ level: 1 });
    expect(e.state.doc.firstChild!.type.name).toBe("heading");
    expect(ids(e)).toEqual([["a", "글"]]);
  });

  test("여러 문단을 한꺼번에 제목으로 바꿔도 유지된다", () => {
    const e = open(p("a", "하나"), p("b", "둘"));
    e.commands.selectAll();
    e.commands.toggleHeading({ level: 1 });
    expect(ids(e)).toEqual([["a", "하나"], ["b", "둘"]]);
    e.commands.setParagraph();
    expect(ids(e)).toEqual([["a", "하나"], ["b", "둘"]]);
  });

  test("리스트 항목들을 제목으로 바꿔도 유지된다", () => {
    const item = (id: string) => ({ type: "listItem", content: [p(id, id)] });
    const e = open({ type: "bulletList", content: [item("a"), item("b")] });
    e.commands.selectAll();
    e.commands.toggleHeading({ level: 2 });
    expect(e.state.doc.firstChild!.type.name).toBe("heading");
    expect(ids(e)).toEqual([["a", "a"], ["b", "b"]]);
  });

  test("'# '을 입력해 제목으로 바꿔도 유지된다", () => {
    const e = open(p("a", "#글"));
    caret(e, "a", 1);
    const { from, to } = e.state.selection;
    e.view.someProp("handleTextInput", (f) => f(e.view, from, to, " ", () => e.state.tr.insertText(" ")));
    expect(e.state.doc.firstChild!.type.name).toBe("heading");
    expect(ids(e)).toEqual([["a", "글"]]);
  });

  test("리스트와 인용구로 감싸도 유지된다", () => {
    const e = open(p("a", "하나"), p("b", "둘"));
    caret(e, "a", 0);
    e.commands.toggleBulletList();
    caret(e, "b", 0);
    e.commands.toggleBlockquote();
    expect(ids(e)).toEqual([["a", "하나"], ["b", "둘"]]);
  });

  test("붙여넣은 문단은 새 ID를 받는다", () => {
    const e = open(p("a", "글"), p("b", "끝"));
    caret(e, "b", 1);
    paste(e, '<p data-chunkid="a">글</p><p data-chunkid="a">글</p>');
    const list = ids(e).map(([id]) => id);
    expect(list.filter((id) => id === "a")).toHaveLength(1);
    expect(list).not.toContain("없음");
  });
});

describe("청크 다루기", () => {
  test("표 안은 제안할 수 없다", () => {
    const cell = { type: "tableCell", content: [p("a", "셀")] };
    const e = open({ type: "table", content: [{ type: "tableRow", content: [cell] }] }, p("b", "글"));
    const at = (id: string) => suggestableChunkAt(e.state.doc.resolve(indexChunks(e.state.doc).get(id)!.pos + 1));
    expect(at("a")).toBeNull();
    expect(at("b")).toBe("b");
  });

  test("반영은 종류와 ID를 유지하고, 직전 타이핑과 따로 취소된다", () => {
    const e = open({ type: "heading", attrs: { level: 2, chunkId: "a" }, content: [{ type: "text", text: "제목" }] });
    caret(e, "a", 2);
    e.commands.insertContent("!");
    expect(replaceChunk(e, "a", [{ type: "text", text: "새 제목" }])).toBe(true);
    expect(e.state.doc.firstChild!.type.name).toBe("heading");
    expect(ids(e)).toEqual([["a", "새 제목"]]);
    e.commands.undo();
    expect(ids(e)).toEqual([["a", "제목!"]]);
    expect(replaceChunk(e, "없는 청크", [])).toBe(false);
  });

  test("내용을 비우는 제안도 반영된다", () => {
    const e = open(p("a", "글"));
    replaceChunk(e, "a", []);
    expect(ids(e)).toEqual([["a", ""]]);
  });
});

describe("제안 편집기", () => {
  const openChunk = () => {
    const e = new Editor({ element: document.createElement("div"), extensions: chunkExtensions, content: "<p>글</p>" });
    editors.push(e);
    e.commands.focus("end");
    return e;
  };

  test("문단을 나눌 수 없다", () => {
    const e = openChunk();
    e.commands.splitBlock();
    e.commands.enter();
    expect(e.state.doc.childCount).toBe(1);
  });

  test("여러 문단을 붙여넣으면 서식을 살려 줄바꿈으로 잇는다", () => {
    const e = openChunk();
    paste(e, "<p>하나</p><p><strong>둘</strong></p>");
    expect(e.getHTML()).toBe("<p>글하나<br><strong>둘</strong></p>");
  });
});
