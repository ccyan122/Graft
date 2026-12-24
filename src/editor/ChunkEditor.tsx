import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Bold, Italic } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { InlineContent } from "../model/types";
import { inlineOf } from "./chunks";
import { chunkExtensions } from "./schema";

interface Props {
  initial: InlineContent;
  onChange: (content: InlineContent) => void;
}

/** 문단 하나짜리 제안 편집기 */
export function ChunkEditor({ initial, onChange }: Props) {
  const editor = useEditor({
    extensions: chunkExtensions,
    content: { type: "doc", content: [{ type: "paragraph", content: initial }] },
    autofocus: "end",
    editorProps: {
      attributes: {
        "aria-label": "수정할 내용",
        role: "textbox",
        class: "min-h-24 rounded-lg border bg-card p-3 leading-7 outline-none focus-visible:ring-2 focus-visible:ring-ring",
      },
    },
    onUpdate: ({ editor }) => onChange(inlineOf(editor.state.doc.firstChild!)),
  });
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({ bold: editor.isActive("bold"), italic: editor.isActive("italic") }),
  });

  return (
    <div>
      <div className="mb-1 flex gap-1">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="굵게"
          aria-pressed={active.bold}
          className="aria-pressed:bg-accent"
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="기울임"
          aria-pressed={active.italic}
          className="aria-pressed:bg-accent"
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic />
        </Button>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
