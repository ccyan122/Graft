import { Extension, getSchema, Node } from "@tiptap/core";
import Blockquote from "@tiptap/extension-blockquote";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { ListItem } from "@tiptap/extension-list";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";
import UniqueID from "@tiptap/extension-unique-id";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { Fragment, type Node as PMNode, Slice } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import StarterKit from "@tiptap/starter-kit";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import type YProvider from "y-partyserver/provider";
import type * as Y from "yjs";
import { readParticipant, toneColor } from "../collab/participants";

export const BODY = "body";

/** 본문과 제안 편집기가 함께 쓴다. 허용 서식이 같아야 두 내용을 비교할 수 있다. */
const common = {
  code: false,
  codeBlock: false,
  horizontalRule: false,
  link: false,
  strike: false,
  underline: false,
  // 본문은 Collaboration이, 제안 편집기는 UndoRedo가 맡는다.
  undoRedo: false,
  // 참여자마다 빈 문단을 덧붙이게 되어 협업 문서에서는 쓸 수 없다.
  trailingNode: false,
} as const;

/**
 * 블록 종류를 바꾸는 경로(여러 문단 변환, "# " 입력, 리스트 해제)는 속성을 버려 청크 ID를 잃는다.
 * UniqueID가 새 ID를 매기기 전에, 원래 자리에 있던 ID를 되돌려 놓는다.
 */
const KeepChunkId = Extension.create({
  name: "keepChunkId",
  // UniqueID(10000)보다 먼저 실행한다.
  priority: 10001,
  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction: (trs, before, { doc, tr }) => {
        if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta(ySyncPluginKey))) return null;
        const lost: number[] = [];
        const alive = new Set<string>();
        doc.descendants((node, pos) => {
          if (!node.isTextblock) return true;
          if (node.attrs.chunkId) alive.add(node.attrs.chunkId);
          else lost.push(pos);
          return false;
        });
        if (!lost.length) return null;
        const back = new Mapping(trs.flatMap((t) => t.mapping.maps)).invert();
        for (const pos of lost) {
          const id = before.doc.resolve(back.map(pos + 1)).parent.attrs.chunkId;
          if (!id || alive.has(id)) continue;
          alive.add(id);
          tr.setNodeAttribute(pos, "chunkId", id);
        }
        return tr.docChanged ? tr : null;
      },
    }),
  ],
});

const blocks = [
  KeepChunkId,
  StarterKit.configure({ ...common, heading: { levels: [1, 2, 3] }, blockquote: false, listItem: false }),
  Blockquote.extend({ content: "paragraph+" }),
  ListItem.extend({ content: "paragraph (bulletList | orderedList)*" }),
  TableKit.configure({ tableCell: false, tableHeader: false }),
  TableCell.extend({ content: "paragraph+" }),
  TableHeader.extend({ content: "paragraph+" }),
  UniqueID.configure({ types: ["paragraph", "heading"], attributeName: "chunkId" }),
];

export const bodySchema = getSchema(blocks);

/** 색은 번호로만 주고받고 CSS 변수로 칠한다. */
const userOf = (user: Record<string, unknown>) => readParticipant(0, { user }) ?? { name: "", tone: 0 };

export const bodyExtensions = (doc: Y.Doc, provider: YProvider) => [
  ...blocks,
  Collaboration.configure({ document: doc, field: BODY }),
  CollaborationCaret.configure({
    // UniqueID도 이 값을 찾아 동기화 시점을 듣는다. awareness만 넘기면 안 된다.
    provider,
    user: provider.awareness.getLocalState()?.user ?? {},
    render: (data) => {
      const { name, tone } = userOf(data);
      const caret = document.createElement("span");
      caret.className = "caret";
      caret.style.setProperty("--user", toneColor(tone));
      const label = document.createElement("span");
      label.className = "caret-label";
      label.textContent = name;
      caret.append(label);
      return caret;
    },
    selectionRender: (data) => ({ class: "caret-selection", style: `--user: ${toneColor(userOf(data).tone)}` }),
  }),
  Placeholder.configure({ placeholder: "내용을 입력하세요" }),
];

/** 여러 블록을 붙여넣으면 줄바꿈으로 이은 한 문단으로 합친다. */
export function flattenToInline(content: Fragment): Fragment {
  const lines: PMNode[] = [];
  content.descendants((node) => {
    if (node.isTextblock) lines.push(node);
    return !node.isTextblock;
  });
  return lines.reduce(
    (all, line, i) =>
      (i ? all.addToEnd(line.type.schema.nodes.hardBreak.create()) : all).append(line.content),
    Fragment.empty,
  );
}

/** 문단 하나만 담는 문서. 스키마가 분할과 병합을 막는다. */
export const chunkExtensions = [
  Node.create({ name: "doc", topNode: true, content: "paragraph" }),
  StarterKit.configure({
    ...common,
    document: false,
    heading: false,
    blockquote: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    listKeymap: false,
  }),
  UndoRedo,
  Extension.create({
    name: "singleParagraph",
    // Enter를 처리하지 않으면 브라우저가 직접 줄을 나눈다.
    addKeyboardShortcuts: () => ({ Enter: () => true }),
    addProseMirrorPlugins: () => [
      new Plugin({
        props: {
          transformPasted: (slice) =>
            slice.content.childCount > 1 ? new Slice(flattenToInline(slice.content), 0, 0) : slice,
        },
      }),
    ],
  }),
];
