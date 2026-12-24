import { History } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { diffInline } from "../model/diff";
import { isStale } from "../model/suggestions";
import type { InlineContent, Suggestion } from "../model/types";

function Diff({ before, after }: { before: InlineContent; after: InlineContent }) {
  const segments = useMemo(() => diffInline(before, after), [before, after]);
  if (segments.every((s) => s.kind === "same")) {
    return <p className="text-sm text-muted-foreground">이미 본문과 같은 내용입니다.</p>;
  }
  return (
    <p className="diff">
      {segments.map(({ kind, text, marks }, i) => {
        const Tag = kind === "add" ? "ins" : kind === "del" ? "del" : "span";
        return (
          <Tag key={i} className={`${marks.includes("bold") ? "font-bold" : ""} ${marks.includes("italic") ? "italic" : ""}`}>
            {kind === "same" ? text : text.replaceAll("\n", "↵\n")}
          </Tag>
        );
      })}
    </p>
  );
}

interface Props {
  suggestion: Suggestion;
  /** 현재 본문. 처리됐거나 원본 문단이 없으면 null이고, 제안 당시 원문과 비교한다. */
  current: InlineContent | null;
  editing?: string[];
  note?: string;
  onApply?: () => void;
  actions?: ReactNode;
}

export function DiffCard({ suggestion, current, editing = [], note, onApply, actions }: Props) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const stale = current !== null && isStale(suggestion, current);
  const risky = stale || editing.length > 0;
  const before = stale && !showOriginal ? current : suggestion.base;

  return (
    <article className="rounded-xl border bg-card p-4">
      <header className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <strong>{suggestion.author.name}</strong>
        <time className="text-muted-foreground" dateTime={new Date(suggestion.createdAt).toISOString()}>
          {new Date(suggestion.createdAt).toLocaleString("ko", { dateStyle: "short", timeStyle: "short" })}
        </time>
        {stale && (
          <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs">
            <History className="size-3" /> 구버전 기준 제안
          </span>
        )}
        {note && <span className="rounded-full bg-accent px-2 py-0.5 text-xs">{note}</span>}
      </header>
      <Diff before={before} after={suggestion.proposed} />
      {stale && (
        <button
          type="button"
          className="mt-2 text-xs text-muted-foreground underline underline-offset-2"
          onClick={() => setShowOriginal(!showOriginal)}
        >
          {showOriginal ? "현재 본문과 비교" : "제안 당시 원문과 비교"}
        </button>
      )}
      <footer className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {risky && confirming ? (
          <>
            <div className="w-full text-sm">
              {stale && <p>제안 이후에 바뀐 본문을 이 내용으로 덮어씁니다.</p>}
              {editing.length > 0 && <p>{editing.join(", ")} 님이 이 문단에 있습니다. 입력 중이라면 글이 섞일 수 있습니다.</p>}
            </div>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              취소
            </Button>
            <Button size="sm" onClick={onApply}>
              {stale ? "덮어쓰기" : "그래도 반영"}
            </Button>
          </>
        ) : (
          <>
            {actions}
            {onApply && (
              <Button size="sm" onClick={risky ? () => setConfirming(true) : onApply}>
                반영
              </Button>
            )}
          </>
        )}
      </footer>
    </article>
  );
}
