import type { Schema } from "@tiptap/pm/model";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { suggestionsOf } from "./suggestions";
import { type DocMeta, FONTS, type ReportSnapshot, type Suggestion } from "./types";

export const metaOf = (doc: Y.Doc): Y.Map<string> => doc.getMap("meta");

export const readMeta = (doc: Y.Doc) => metaOf(doc).toJSON() as DocMeta;

/** 언제나 새 Y.Doc을 만든다. 쓰던 문서에 다시 넣으면 CRDT가 본문을 두 벌로 만든다. */
export function createDoc(schema: Schema, bodyField: string, data: Pick<ReportSnapshot, "meta" | "body" | "suggestions">) {
  const doc = new Y.Doc();
  doc.transact(() => {
    prosemirrorJSONToYXmlFragment(schema, data.body, doc.getXmlFragment(bodyField));
    for (const [key, value] of Object.entries(data.meta)) metaOf(doc).set(key, value);
    for (const suggestion of data.suggestions) suggestionsOf(doc).set(suggestion.id, suggestion);
  });
  return doc;
}

export const takeSnapshot = (doc: Y.Doc, bodyField: string): ReportSnapshot => ({
  schemaVersion: 1,
  savedAt: Date.now(),
  meta: readMeta(doc),
  body: yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(bodyField)),
  suggestions: [...suggestionsOf(doc).values()],
});

type Json = Record<string, unknown>;

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`백업 파일을 열 수 없습니다: ${what}`);
}

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const areStrings = (object: Json, ...keys: string[]) => keys.every((key) => typeof object[key] === "string");

/** 외부 파일을 검증한다. 필요한 필드만 골라 담고, 하나라도 어긋나면 던진다. */
export function parseSnapshot(schema: Schema, text: string): ReportSnapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    check(false, "JSON 형식이 아닙니다.");
  }
  check(isObject(raw) && raw.schemaVersion === 1, "지원하지 않는 형식입니다.");
  const { meta, body, suggestions, savedAt } = raw;
  check(isObject(meta) && areStrings(meta, "title", "hostId"), "문서 정보가 잘못되었습니다.");
  const font = FONTS.find((f) => f === meta.font);
  check(font, "알 수 없는 폰트입니다.");
  check(typeof savedAt === "number" && Array.isArray(suggestions), "필드가 빠져 있습니다.");

  const validate = (json: unknown, type: string) => {
    try {
      const node = schema.nodeFromJSON(json);
      node.check();
      return node.type.name === type;
    } catch {
      return false;
    }
  };
  const isInline = (content: unknown) => Array.isArray(content) && validate({ type: "paragraph", content }, "paragraph");
  check(validate(body, "doc"), "본문에 지원하지 않는 내용이 있습니다.");

  return {
    schemaVersion: 1,
    savedAt,
    meta: { title: meta.title as string, hostId: meta.hostId as string, font },
    body: body as ReportSnapshot["body"],
    suggestions: suggestions.map((s: unknown) => {
      check(
        isObject(s) &&
          areStrings(s, "id", "chunkId") &&
          isObject(s.author) &&
          areStrings(s.author, "id", "name") &&
          typeof s.createdAt === "number" &&
          ["open", "applied", "closed"].includes(s.status as string) &&
          isInline(s.base) &&
          isInline(s.proposed),
        "제안 정보가 잘못되었습니다.",
      );
      const { id, chunkId, author, base, proposed, createdAt, status } = s as unknown as Suggestion;
      return { id, chunkId, author: { id: author.id, name: author.name }, base, proposed, createdAt, status };
    }),
  };
}
