import type { JSONContent } from "@tiptap/core";
import {
  BorderStyle,
  Document,
  HeadingLevel,
  type ILevelsOptions,
  type IParagraphOptions,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { DocMeta } from "../model/types";

/** 파일에 폰트를 넣지 않으므로 Word에 흔히 있는 것을 지정한다. [영문, 한글] */
const FONTS: Record<DocMeta["font"], [string, string]> = {
  gothic: ["Malgun Gothic", "Malgun Gothic"],
  myeongjo: ["Batang", "Batang"],
  "latin-sans": ["Arial", "Malgun Gothic"],
  "latin-serif": ["Times New Roman", "Batang"],
};

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
const BULLETS = ["•", "◦", "▪"];
/** A4에서 좌우 여백 20mm를 뺀 너비(1/20pt) */
const MARGIN = 1134;
const WIDTH = 11906 - MARGIN * 2;

const levels = (level: (i: number) => Pick<ILevelsOptions, "format" | "text" | "start">): ILevelsOptions[] =>
  Array.from({ length: 9 }, (_, i) => ({
    level: i,
    ...level(i),
    style: { paragraph: { indent: { left: 480 * (i + 1), hanging: 360 } } },
  }));

const runs = (node: JSONContent, bold = false) =>
  (node.content ?? []).map((n) =>
    n.type === "hardBreak"
      ? new TextRun({ break: 1 })
      : new TextRun({
          text: n.text,
          bold: bold || n.marks?.some((m) => m.type === "bold") || undefined,
          italics: n.marks?.some((m) => m.type === "italic") || undefined,
        }),
  );

export function toDocx(body: JSONContent, meta: DocMeta): Promise<Blob> {
  const starts = new Set<number>();
  let instance = 0;

  const text = (node: JSONContent, options: IParagraphOptions = {}) => new Paragraph({ children: runs(node), ...options });

  const list = (node: JSONContent, depth: number): Paragraph[] => {
    const start: number = node.attrs?.start ?? 1;
    const ordered = node.type === "orderedList";
    if (ordered) starts.add(start);
    const numbering = { reference: ordered ? `ordered-${start}` : "bullet", level: Math.min(depth, 8), instance: ++instance };
    return (node.content ?? []).flatMap((item) =>
      (item.content ?? []).flatMap((child) =>
        child.type === "paragraph" ? [text(child, { numbering, spacing: { after: 60 } })] : list(child, depth + 1),
      ),
    );
  };

  const table = (node: JSONContent) => {
    const columns = node.content?.[0]?.content?.length ?? 1;
    const width = Math.floor(WIDTH / columns);
    return new Table({
      width: { size: width * columns, type: WidthType.DXA },
      columnWidths: Array(columns).fill(width),
      rows: (node.content ?? []).map((row) => {
        const cells = row.content ?? [];
        return new TableRow({
          cantSplit: true,
          tableHeader: cells.every((cell) => cell.type === "tableHeader"),
          children: cells.map(
            (cell) =>
              new TableCell({
                width: { size: width, type: WidthType.DXA },
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                shading: cell.type === "tableHeader" ? { type: ShadingType.CLEAR, fill: "F4F5F7" } : undefined,
                children: (cell.content ?? []).map((p) =>
                  text(p, { spacing: { after: 0 }, children: runs(p, cell.type === "tableHeader") }),
                ),
              }),
          ),
        });
      }),
    });
  };

  const block = (node: JSONContent): (Paragraph | Table)[] => {
    switch (node.type) {
      case "heading":
        return [text(node, { heading: HEADINGS[node.attrs!.level - 1] })];
      case "bulletList":
      case "orderedList":
        return list(node, 0);
      case "blockquote":
        return (node.content ?? []).map((p) =>
          text(p, { indent: { left: 360 }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: "C9CDD4", space: 12 } } }),
        );
      case "table":
        // 표 바로 뒤에 다른 표가 오면 Word가 하나로 붙인다.
        return [table(node), new Paragraph({ spacing: { after: 0 } })];
      default:
        return [text(node)];
    }
  };

  const children = (body.content ?? []).flatMap(block);
  const [latin, korean] = FONTS[meta.font] ?? FONTS.gothic;
  const heading = (size: number) => ({
    run: { size, bold: true },
    paragraph: { keepNext: true, spacing: { before: 320, after: 120 } },
  });

  return Packer.toBlob(
    new Document({
      title: meta.title,
      creator: "Graft",
      styles: {
        default: {
          document: {
            run: { size: 22, font: { ascii: latin, hAnsi: latin, cs: latin, eastAsia: korean } },
            paragraph: { spacing: { line: 360, after: 120 } },
          },
          heading1: heading(34),
          heading2: heading(28),
          heading3: heading(24),
        },
      },
      numbering: {
        config: [
          { reference: "bullet", levels: levels((i) => ({ format: LevelFormat.BULLET, text: BULLETS[i % 3] })) },
          ...[...starts].map((start) => ({
            reference: `ordered-${start}`,
            levels: levels((i) => ({ format: LevelFormat.DECIMAL, text: `%${i + 1}.`, start })),
          })),
        ],
      },
      sections: [
        {
          properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN } } },
          children,
        },
      ],
    }),
  );
}
