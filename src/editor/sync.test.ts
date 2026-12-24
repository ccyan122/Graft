import { Editor } from "@tiptap/core";
import { afterEach, expect, test } from "vitest";
import YProvider from "y-partyserver/provider";
import * as Y from "yjs";
import { createDoc } from "../model/snapshot";
import { isStale, setStatus, submit, suggestionsOf } from "../model/suggestions";
import { indexChunks, inlineOf, replaceChunk } from "./chunks";
import { BODY, bodyExtensions, bodySchema } from "./schema";

const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));

const text = (t: string) => [{ type: "text", text: t }];

/** 방장과 팀원. link()를 부르기 전에는 서로 끊겨 있다. */
function pair() {
  const host = createDoc(bodySchema, BODY, {
    meta: { title: "", hostId: "h", font: "gothic" },
    body: { type: "doc", content: [{ type: "paragraph", attrs: { chunkId: "a" }, content: text("앞뒤") }] },
    suggestions: [],
  });
  const guest = new Y.Doc();
  Y.applyUpdate(guest, Y.encodeStateAsUpdate(host));
  const edit = (doc: Y.Doc) => {
    const provider = new YProvider("localhost", "room", doc, { connect: false });
    const editor = new Editor({ element: document.createElement("div"), extensions: bodyExtensions(doc, provider) });
    cleanup.push(() => (editor.destroy(), provider.destroy()));
    return editor;
  };
  const editors = { host: edit(host), guest: edit(guest) };
  const link = () => {
    for (const [from, to] of [[host, guest], [guest, host]]) {
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from), "relay");
      from.on("update", (update: Uint8Array, origin: unknown) => origin !== "relay" && Y.applyUpdate(to, update, "relay"));
    }
  };
  return { host, guest, editors, link };
}

const blocks = (e: Editor) => e.state.doc.content.content.map((n) => [n.attrs.chunkId, n.textContent]);

test("문서를 여는 것만으로는 아무것도 바뀌지 않는다", async () => {
  const { host, guest, editors } = pair();
  // 확장들의 onCreate는 다음 틱에 실행된다. 여기서 난 오류는 Vitest가 실패로 처리한다.
  await Promise.all(Object.values(editors).map((e) => new Promise((done) => e.on("create", done))));
  expect(blocks(editors.guest)).toEqual([["a", "앞뒤"]]);
  expect(Y.encodeStateVector(guest)).toEqual(Y.encodeStateVector(host));
});

test("한쪽에서 문단을 나누면 양쪽의 청크 ID가 같다", () => {
  const { editors, link } = pair();
  link();
  editors.host.chain().setTextSelection(2).splitBlock().run();
  expect(blocks(editors.host).map(([, t]) => t)).toEqual(["앞", "뒤"]);
  expect(blocks(editors.guest)).toEqual(blocks(editors.host));
});

test("끊긴 사이의 제안은 다시 이어질 때 구버전으로 도착한다", () => {
  const { host, guest, editors, link } = pair();
  submit(suggestionsOf(guest), { chunkId: "a", author: { id: "g", name: "팀원" }, base: text("앞뒤"), proposed: text("팀원 글") });
  replaceChunk(editors.host, "a", text("방장 글"));
  link();

  const [suggestion] = suggestionsOf(host).values();
  expect(blocks(editors.guest)).toEqual([["a", "방장 글"]]);
  expect(isStale(suggestion, inlineOf(indexChunks(editors.host.state.doc).get("a")!.node))).toBe(true);

  replaceChunk(editors.host, "a", suggestion.proposed);
  setStatus(suggestionsOf(host), suggestion.id, "applied");
  expect(blocks(editors.guest)).toEqual([["a", "팀원 글"]]);
  expect([...suggestionsOf(guest).values()].map((s) => s.status)).toEqual(["applied"]);
});

test("실행 취소는 내 변경만 되돌린다", () => {
  const { editors, link } = pair();
  link();
  editors.host.commands.insertContentAt(1, "방장 ");
  editors.guest.commands.insertContentAt(editors.guest.state.doc.content.size - 1, " 팀원");
  editors.host.commands.undo();
  expect(blocks(editors.guest)).toEqual([["a", "앞뒤 팀원"]]);
});
