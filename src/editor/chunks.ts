import type { Editor } from "@tiptap/core";
import { Fragment, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { yUndoPluginKey } from "@tiptap/y-tiptap";
import type { InlineContent } from "../model/types";

export interface Chunk {
  id: string;
  pos: number;
  node: PMNode;
}

/** ID가 겹치면 문서에서 먼저 나오는 쪽을 원본으로 본다. */
// ponytail: 바뀔 때마다 문서 전체를 훑는다. 아주 긴 문서에서 느려지면 플러그인 상태로 옮긴다.
export function indexChunks(doc: PMNode): Map<string, Chunk> {
  const chunks = new Map<string, Chunk>();
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const id = node.attrs.chunkId as string | null;
    if (id && !chunks.has(id)) chunks.set(id, { id, pos, node });
    return false;
  });
  return chunks;
}

export const inlineOf = (node: PMNode): InlineContent => node.content.toJSON() ?? [];

/** 이 위치에서 제안할 수 있는 청크의 ID. 표 안이면 null. */
export function suggestableChunkAt($pos: ResolvedPos): string | null {
  if (!$pos.parent.isTextblock) return null;
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).type.name === "table") return null;
  }
  return $pos.parent.attrs.chunkId;
}

/** 블록 종류와 ID는 두고 안의 내용만 바꾼다. 청크가 없으면 false. */
export function replaceChunk(editor: Editor, chunkId: string, content: InlineContent): boolean {
  const { state } = editor;
  const chunk = indexChunks(state.doc).get(chunkId);
  if (!chunk) return false;
  // 직전 타이핑과 한 번에 되돌려지지 않도록 실행 취소 단위를 끊는다.
  const undoManager = yUndoPluginKey.getState(state)?.undoManager;
  undoManager?.stopCapturing();
  const from = chunk.pos + 1;
  editor.view.dispatch(
    state.tr.replaceWith(from, from + chunk.node.content.size, Fragment.fromJSON(state.schema, content)),
  );
  undoManager?.stopCapturing();
  return true;
}
