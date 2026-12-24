import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChunkEditor } from "../editor/ChunkEditor";
import { sameContent } from "../model/suggestions";
import type { Draft, Drafts } from "../model/drafts";
import type { Author, InlineContent, Suggestion } from "../model/types";
import { DiffCard } from "./DiffCard";

interface Props {
  me: Author;
  isHost: boolean;
  chunkId: string | null;
  current: InlineContent | null;
  suggestions: Suggestion[];
  orphans: Suggestion[];
  /** 이 문단에 커서를 둔 다른 사람들의 이름 */
  editing: string[];
  composing: boolean;
  drafts: Drafts;
  onCompose: (composing: boolean) => void;
  onSubmit: (chunkId: string, draft: Draft) => void;
  onApply: (suggestion: Suggestion) => void;
  onStatus: (suggestion: Suggestion, status: Suggestion["status"]) => void;
  onClose: () => void;
}

export function SuggestionPanel(props: Props) {
  const { me, isHost, chunkId, current, suggestions, orphans, composing, drafts, onCompose, onStatus } = props;
  const here = suggestions.filter((s) => s.chunkId === chunkId).sort((a, b) => a.createdAt - b.createdAt);
  const open = here.filter((s) => s.status === "open");
  const done = here.filter((s) => s.status !== "open");
  const mine = open.find((s) => s.author.id === me.id);

  const canClose = (s: Suggestion) => isHost || s.author.id === me.id;
  const closeButton = (s: Suggestion) =>
    canClose(s) && (
      <Button size="sm" variant="ghost" onClick={() => onStatus(s, "closed")}>
        {s.author.id === me.id ? "철회" : "닫기"}
      </Button>
    );

  return (
    <aside
      aria-label="제안 패널"
      className="no-print fixed inset-y-0 right-0 z-10 flex w-full max-w-md flex-col gap-3 overflow-y-auto border-l bg-panel p-4 shadow-lg lg:static lg:w-[26rem] lg:shrink-0 lg:shadow-none"
    >
      <header className="flex items-center justify-between">
        <h2 className="font-semibold">수정 제안</h2>
        <Button variant="ghost" size="icon-sm" aria-label="패널 닫기" onClick={props.onClose}>
          <X />
        </Button>
      </header>

      {chunkId && current ? (
        <>
          {open.map((s) => (
            <DiffCard
              key={s.id}
              suggestion={s}
              current={current}
              editing={props.editing}
              onApply={isHost ? () => props.onApply(s) : undefined}
              actions={closeButton(s)}
            />
          ))}
          {!open.length && !composing && <p className="text-sm text-muted-foreground">이 문단에 열린 제안이 없습니다.</p>}
          {composing ? (
            <Composer
              key={chunkId}
              chunkId={chunkId}
              drafts={drafts}
              start={{ base: current, proposed: mine?.proposed ?? current }}
              replacing={!!mine}
              onCancel={() => onCompose(false)}
              onSubmit={(draft) => {
                props.onSubmit(chunkId, draft);
                onCompose(false);
              }}
            />
          ) : (
            <Button variant="outline" onClick={() => onCompose(true)}>
              {mine ? "내 제안 고치기" : "이 문단에 제안하기"}
            </Button>
          )}
          {done.length > 0 && (
            <details>
              <summary className="text-sm text-muted-foreground">처리됨 {done.length}</summary>
              <div className="mt-3 flex flex-col gap-3">
                {done.map((s) => (
                  <DiffCard
                    key={s.id}
                    suggestion={s}
                    current={null}
                    note={s.status === "applied" ? "반영됨" : "닫힘"}
                    actions={
                      canClose(s) && (
                        <Button size="sm" variant="ghost" onClick={() => onStatus(s, "open")}>
                          다시 열기
                        </Button>
                      )
                    }
                  />
                ))}
              </div>
            </details>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          본문 옆의 &lsquo;수정&rsquo; 뱃지를 누르면 그 문단의 제안이 여기에 나옵니다. 새로 제안하려면 문단에 커서를 두고 &lsquo;제안&rsquo;을
          누르세요.
        </p>
      )}

      {orphans.length > 0 && (
        <section className="mt-4 flex flex-col gap-3 border-t pt-4">
          <h3 className="text-sm font-semibold">원본 문단이 없는 제안</h3>
          {orphans.map((s) => (
            <DiffCard key={s.id} suggestion={s} current={null} note="원본 문단 없음" actions={closeButton(s)} />
          ))}
        </section>
      )}
    </aside>
  );
}

interface ComposerProps {
  chunkId: string;
  drafts: Drafts;
  start: Draft;
  replacing: boolean;
  onCancel: () => void;
  onSubmit: (draft: Draft) => void;
}

function Composer({ chunkId, drafts, start, replacing, onCancel, onSubmit }: ComposerProps) {
  // 원문은 쓰기 시작한 시점으로 고정한다. 쓰는 동안 본문이 바뀌면 등록하자마자 구버전으로 보인다.
  const [draft, setDraft] = useState(() => drafts.get(chunkId) ?? start);
  const finish = (then: () => void) => {
    drafts.delete(chunkId);
    then();
  };

  return (
    <section aria-label="제안 작성" className="rounded-xl border bg-card p-4">
      <ChunkEditor
        initial={draft.proposed}
        onChange={(proposed) => {
          const next = { ...draft, proposed };
          drafts.set(chunkId, next);
          setDraft(next);
        }}
      />
      {replacing && <p className="mt-2 text-xs text-muted-foreground">등록하면 이전 제안은 닫힙니다.</p>}
      <footer className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => finish(onCancel)}>
          취소
        </Button>
        <Button size="sm" disabled={sameContent(draft.base, draft.proposed)} onClick={() => finish(() => onSubmit(draft))}>
          등록
        </Button>
      </footer>
    </section>
  );
}
