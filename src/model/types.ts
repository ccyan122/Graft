import type { JSONContent } from "@tiptap/core";

/** 청크 안의 텍스트, 서식, 줄바꿈 (Tiptap JSON) */
export type InlineContent = JSONContent[];

export interface Author {
  id: string;
  name: string;
}

/** status를 뺀 필드는 등록 후 바뀌지 않는다. */
export interface Suggestion {
  id: string;
  chunkId: string;
  author: Author;
  /** 제안을 쓰기 시작한 시점의 원문 */
  base: InlineContent;
  proposed: InlineContent;
  createdAt: number;
  status: "open" | "applied" | "closed";
}

export const FONTS = ["gothic", "myeongjo", "latin-sans", "latin-serif"] as const;

export const FONT_NAMES: Record<(typeof FONTS)[number], string> = {
  gothic: "고딕",
  myeongjo: "명조",
  "latin-sans": "영문 고딕",
  "latin-serif": "영문 명조",
};

export interface DocMeta {
  title: string;
  hostId: string;
  font: (typeof FONTS)[number];
}

export interface ReportSnapshot {
  schemaVersion: 1;
  savedAt: number;
  meta: DocMeta;
  body: JSONContent;
  suggestions: Suggestion[];
}
