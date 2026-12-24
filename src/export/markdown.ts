import type { JSONContent } from "@tiptap/core";
import { DOMParser as PMDOMParser, type Schema } from "@tiptap/pm/model";

const TAGS = { bold: ["**", "strong"], italic: ["*", "em"] } as const;
type MarkName = keyof typeof TAGS;

const has = (node: JSONContent, mark: MarkName) => !!node.marks?.some((m) => m.type === mark);

const isWord = (char = "") => /[\p{L}\p{N}]/u.test(char);

const escapeText = (text: string) =>
  text
    .replace(/[\\`*[\]<&~$|]/g, "\\$&")
    // 단어 사이의 밑줄은 서식이 되지 않으므로 그대로 둔다.
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_");

/** "2026. 12. 24."나 "- "로 시작하는 문단이 목록이나 제목으로 바뀌지 않게 한다. */
const escapeLineStart = (line: string) => line.replace(/^\s+/, "").replace(/^(\d{1,9})([.)])/, "$1\\$2").replace(/^[#>+=-]/, "\\$&");

function inline(nodes: JSONContent[], marks: MarkName[] = ["bold", "italic"]): string {
  const [mark, ...rest] = marks;
  if (!mark) return nodes.map((n) => (n.type === "hardBreak" ? "\\\n" : escapeText(n.text ?? ""))).join("");

  const groups: JSONContent[][] = [];
  for (const node of nodes) {
    const last = groups.at(-1);
    if (last && has(last[0], mark) === has(node, mark)) last.push(node);
    else groups.push([node]);
  }
  return groups
    .map((group, i) => {
      const text = inline(group, rest);
      if (!has(group[0], mark)) return text;
      const [, before, inner, after] = text.match(/^((?:\\\n|\s)*)([\s\S]*?)((?:\\\n|\s)*)$/)!;
      if (!inner) return text;
      // "**매출(잠정)**은"처럼 기호와 글자 사이에 낀 별표는 서식으로 읽히지 않는다. 그런 자리에는 태그를 쓴다.
      const [star, tag] = TAGS[mark];
      const touching = groups[i - 1]?.at(-1)?.marks?.length || groups[i + 1]?.[0].marks?.length;
      const opens = isWord(inner[0]) || !isWord(before ? " " : groups[i - 1]?.at(-1)?.text?.at(-1));
      const closes = isWord(inner.at(-1)) || !isWord(after ? " " : groups[i + 1]?.[0].text?.[0]);
      const safe = !touching && opens && closes && !/^\*|\*$/.test(inner);
      return before + (safe ? star + inner + star : `<${tag}>${inner}</${tag}>`) + after;
    })
    .join("");
}

const paragraph = (node: JSONContent) =>
  inline(node.content ?? [])
    // 끝에 남은 줄바꿈은 역슬래시 글자로 보인다.
    .replace(/(\\\n|\s)+$/, "")
    .split("\n")
    .map(escapeLineStart)
    .join("\n");

const indent = (text: string, prefix: string) => text.replace(/\n(?!\n|$)/g, `\n${prefix}`);

function table(node: JSONContent): string {
  const rows = (node.content ?? []).map((row) => {
    const cells = (row.content ?? []).map((cell) => (cell.content ?? []).map(paragraph).join("<br>").replace(/\\?\n/g, "<br>"));
    return `| ${cells.join(" | ")} |`;
  });
  const columns = node.content?.[0]?.content?.length ?? 0;
  return [rows[0], `|${" --- |".repeat(columns)}`, ...rows.slice(1)].join("\n");
}

function list(node: JSONContent): string {
  const start: number = node.attrs?.start ?? 1;
  return (node.content ?? [])
    .map((item, i) => {
      const marker = node.type === "orderedList" ? `${start + i}. ` : "- ";
      const [first, ...nested] = item.content ?? [];
      // 1이 아닌 번호로 시작하는 목록은 앞에 빈 줄이 있어야 목록으로 읽힌다.
      const gap = nested.some((n) => (n.attrs?.start ?? 1) !== 1) ? "\n\n" : "\n";
      return marker + indent([paragraph(first), blocks(nested)].filter(Boolean).join(gap), " ".repeat(marker.length));
    })
    .join("\n");
}

function block(node: JSONContent): string {
  switch (node.type) {
    case "heading":
      return `${"#".repeat(node.attrs!.level)} ${inline(node.content ?? []).replace(/\\?\n/g, "<br>")}`;
    case "bulletList":
    case "orderedList":
      return list(node);
    case "blockquote":
      return blocks(node.content).replace(/^/gm, "> ").replace(/^> $/gm, ">");
    case "table":
      return table(node);
    default:
      return paragraph(node);
  }
}

function blocks(nodes: JSONContent[] = []): string {
  let previous = "";
  const parts: string[] = [];
  for (const node of nodes) {
    const text = block(node);
    if (!text) continue;
    // 같은 종류의 목록이 이어지면 하나로 합쳐지므로 사이를 끊는다.
    if (node.type === previous && previous.endsWith("List")) parts.push("<!-- -->");
    parts.push(text);
    previous = node.type!;
  }
  return parts.join("\n\n");
}

export const toMarkdown = (body: JSONContent) => `${blocks(body.content)}\n`;

/** 지원하지 않는 요소는 글자만 남긴다. 스키마에 맞추는 일은 ProseMirror의 HTML 해석기가 맡는다. */
export async function fromMarkdown(schema: Schema, text: string): Promise<JSONContent> {
  const { marked } = await import("marked");
  const { body } = new DOMParser().parseFromString(marked.parse(text, { async: false, gfm: true }), "text/html");
  for (const image of body.querySelectorAll("img")) image.replaceWith(image.alt);
  for (const box of body.querySelectorAll("input")) box.replaceWith(box.checked ? "[x] " : "[ ] ");
  for (const pre of body.querySelectorAll("pre")) {
    const p = document.createElement("p");
    p.append(...pre.textContent!.trimEnd().split("\n").flatMap((line, i) => (i ? [document.createElement("br"), line] : [line])));
    pre.replaceWith(p);
  }
  const json: JSONContent = PMDOMParser.fromSchema(schema).parse(body).toJSON();
  const assignIds = (node: JSONContent) => {
    if (node.type === "paragraph" || node.type === "heading") node.attrs = { ...node.attrs, chunkId: crypto.randomUUID() };
    else node.content?.forEach(assignIds);
  };
  assignIds(json);
  return json;
}
