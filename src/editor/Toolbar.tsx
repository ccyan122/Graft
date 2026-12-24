import { type Editor, useEditorState } from "@tiptap/react";
import { Bold, Italic, List, ListOrdered, type LucideIcon, Quote, Redo2, Table, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type DocMeta, FONT_NAMES, FONTS } from "../model/types";

interface Props {
  editor: Editor;
  font: DocMeta["font"];
  onFont: (font: DocMeta["font"]) => void;
}

export function Toolbar({ editor, font, onFont }: Props) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      level: [1, 2, 3].find((level) => e.isActive("heading", { level })) ?? 0,
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      blockquote: e.isActive("blockquote"),
      table: e.isActive("table"),
    }),
  });
  const run = () => editor.chain().focus();

  const icon = (label: string, Icon: LucideIcon, onClick: () => void, pressed?: boolean) => (
    <Button
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      className="aria-pressed:bg-accent"
      onClick={onClick}
    >
      <Icon />
    </Button>
  );
  const text = (label: string, onClick: () => void) => (
    <Button variant="ghost" size="xs" onClick={onClick}>
      {label}
    </Button>
  );

  return (
    <div role="toolbar" aria-label="서식" className="no-print flex flex-wrap items-center gap-1 border-b bg-card px-4 py-1.5">
      <select
        aria-label="문서 폰트"
        title="문서 전체에 적용됩니다"
        value={font}
        onChange={(e) => onFont(e.target.value as DocMeta["font"])}
        className="rounded-full border bg-card px-3 py-1 text-sm"
      >
        {FONTS.map((f) => (
          <option key={f} value={f}>
            {FONT_NAMES[f]}
          </option>
        ))}
      </select>
      <select
        aria-label="문단 종류"
        value={active.level}
        disabled={active.table}
        onChange={(e) => {
          const level = Number(e.target.value) as 0 | 1 | 2 | 3;
          if (level) run().setHeading({ level }).run();
          else run().setParagraph().run();
        }}
        className="rounded-full border bg-card px-3 py-1 text-sm disabled:opacity-50"
      >
        <option value={0}>본문</option>
        <option value={1}>제목 1</option>
        <option value={2}>제목 2</option>
        <option value={3}>제목 3</option>
      </select>
      {icon("굵게", Bold, () => run().toggleBold().run(), active.bold)}
      {icon("기울임", Italic, () => run().toggleItalic().run(), active.italic)}
      {icon("글머리표", List, () => run().toggleBulletList().run(), active.bulletList)}
      {icon("번호 매기기", ListOrdered, () => run().toggleOrderedList().run(), active.orderedList)}
      {icon("인용구", Quote, () => run().toggleBlockquote().run(), active.blockquote)}
      {active.table ? (
        <>
          {text("행 추가", () => run().addRowAfter().run())}
          {text("열 추가", () => run().addColumnAfter().run())}
          {text("행 삭제", () => run().deleteRow().run())}
          {text("열 삭제", () => run().deleteColumn().run())}
          {text("표 삭제", () => run().deleteTable().run())}
        </>
      ) : (
        icon("표", Table, () => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())
      )}
      <span className="flex-1" />
      {icon("실행 취소", Undo2, () => run().undo().run())}
      {icon("다시 실행", Redo2, () => run().redo().run())}
    </div>
  );
}
