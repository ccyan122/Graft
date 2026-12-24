import { type Editor, EditorContent, useEditorState } from "@tiptap/react";
import { useState } from "react";
import type { DocMeta, Suggestion } from "../model/types";
import { type Chunk, suggestableChunkAt } from "./chunks";
import { Gutter } from "./Gutter";
import { Toolbar } from "./Toolbar";

interface Props {
  editor: Editor;
  font: DocMeta["font"];
  onFont: (font: DocMeta["font"]) => void;
  chunks: Map<string, Chunk>;
  suggestions: Suggestion[];
  selected: string | null;
  onOpen: (chunkId: string) => void;
  onSuggest: (chunkId: string) => void;
}

export function BodyEditor({ editor, font, onFont, chunks, suggestions, selected, onOpen, onSuggest }: Props) {
  const [hovered, setHovered] = useState<string | null>(null);
  const cursor = useEditorState({ editor, selector: ({ editor }) => suggestableChunkAt(editor.state.selection.$from) });

  const counts = new Map<string, number>();
  for (const s of suggestions) {
    if (s.status === "open" && chunks.has(s.chunkId)) counts.set(s.chunkId, (counts.get(s.chunkId) ?? 0) + 1);
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar editor={editor} font={font} onFont={onFont} />
      <div className="flex-1 overflow-y-auto p-4 sm:p-8">
        <div
          className="mx-auto flex max-w-[58rem]"
          onMouseMove={(e) => {
            const block = (e.target as Element).closest(".paper [data-chunkid]");
            if (block) setHovered(block.closest("table") ? null : block.getAttribute("data-chunkid"));
          }}
          onKeyDown={() => setHovered(null)}
        >
          <div data-font={font} className="paper min-w-0 flex-1 rounded-xl p-6 shadow-sm sm:p-14">
            <EditorContent editor={editor} />
          </div>
          <Gutter
            editor={editor}
            chunks={chunks}
            counts={counts}
            active={hovered && chunks.has(hovered) ? hovered : cursor}
            selected={selected}
            onOpen={onOpen}
            onSuggest={onSuggest}
          />
        </div>
      </div>
    </main>
  );
}
