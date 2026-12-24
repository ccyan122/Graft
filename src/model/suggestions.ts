import type * as Y from "yjs";
import type { Author, InlineContent, Suggestion } from "./types";

export type SuggestionMap = Y.Map<Suggestion>;

export const suggestionsOf = (doc: Y.Doc): SuggestionMap => doc.getMap("suggestions");

// 두 내용 모두 같은 서식 규칙을 쓰는 ProseMirror가 만든 JSON이라 키 순서까지 같다.
export const sameContent = (a: InlineContent, b: InlineContent) => JSON.stringify(a) === JSON.stringify(b);

/** 제안 당시 원문과 현재 본문이 다르면 구버전이다. 저장하지 않고 매번 계산한다. */
export const isStale = (suggestion: Suggestion, current: InlineContent) => !sameContent(suggestion.base, current);

/** 한 사람이 한 청크에 열어 둘 수 있는 제안은 하나다. */
function openOnly(map: SuggestionMap, suggestion: Suggestion) {
  map.doc!.transact(() => {
    for (const other of map.values()) {
      if (
        other.id !== suggestion.id &&
        other.status === "open" &&
        other.chunkId === suggestion.chunkId &&
        other.author.id === suggestion.author.id
      ) {
        map.set(other.id, { ...other, status: "closed" });
      }
    }
    map.set(suggestion.id, { ...suggestion, status: "open" });
  });
}

/** 원문과 같은 제안은 등록하지 않고 false를 돌려준다. */
export function submit(
  map: SuggestionMap,
  draft: { chunkId: string; author: Author; base: InlineContent; proposed: InlineContent },
): boolean {
  if (sameContent(draft.base, draft.proposed)) return false;
  openOnly(map, { ...draft, id: crypto.randomUUID(), createdAt: Date.now(), status: "open" });
  return true;
}

export function setStatus(map: SuggestionMap, id: string, status: Suggestion["status"]) {
  const suggestion = map.get(id);
  if (!suggestion) return;
  if (status === "open") openOnly(map, suggestion);
  else map.set(id, { ...suggestion, status });
}
