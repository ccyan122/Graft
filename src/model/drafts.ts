import type { InlineContent } from "./types";

export interface Draft {
  base: InlineContent;
  proposed: InlineContent;
}

/** 등록하지 않은 제안은 작성자 브라우저에만 둔다. */
export const draftsOf = (roomId: string) => {
  const keyOf = (chunkId: string) => `graft:draft:${roomId}:${chunkId}`;
  return {
    get(chunkId: string): Draft | undefined {
      const saved = localStorage.getItem(keyOf(chunkId));
      return saved ? JSON.parse(saved) : undefined;
    },
    set: (chunkId: string, draft: Draft) => localStorage.setItem(keyOf(chunkId), JSON.stringify(draft)),
    delete: (chunkId: string) => localStorage.removeItem(keyOf(chunkId)),
  };
};

export type Drafts = ReturnType<typeof draftsOf>;
