import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Chunk } from "./chunks";

interface Props {
  editor: Editor;
  chunks: Map<string, Chunk>;
  counts: Map<string, number>;
  /** 커서나 마우스가 있는 청크. [제안] 버튼을 보여 준다. */
  active: string | null;
  selected: string | null;
  onOpen: (chunkId: string) => void;
  onSuggest: (chunkId: string) => void;
}

/** 편집기 DOM 바깥에 그린다. 안에 넣으면 단어 선택, 복사, 한글 조합을 건드린다. */
export function Gutter({ editor, chunks, counts, active, selected, onOpen, onSuggest }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Record<string, { top: number; height: number }>>({});
  const ids = [...new Set([...counts.keys(), active, selected])].filter((id) => id !== null && chunks.has(id)) as string[];
  const key = JSON.stringify(ids);

  const measure = useCallback(() => {
    const origin = ref.current!.getBoundingClientRect().top;
    const next: typeof boxes = {};
    for (const id of JSON.parse(key) as string[]) {
      const dom = editor.view.nodeDOM(chunks.get(id)!.pos);
      if (!(dom instanceof HTMLElement)) continue;
      const { top, height } = dom.getBoundingClientRect();
      next[id] = { top: top - origin, height };
    }
    setBoxes(next);
  }, [editor, chunks, key]);

  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(editor.view.dom);
    return () => observer.disconnect();
  }, [editor, measure]);

  return (
    <div ref={ref} className="no-print relative w-16 shrink-0 sm:w-36" aria-label="수정 제안">
      {ids.map((id) => {
        const box = boxes[id];
        if (!box) return null;
        const count = counts.get(id);
        return (
          <div key={id} className="absolute left-3 flex flex-col items-start gap-1 sm:flex-row sm:items-center" style={{ top: box.top }}>
            {id === selected && (
              <span className="absolute top-0 -left-2 w-0.5 rounded-full bg-primary" style={{ height: box.height }} />
            )}
            {count && (
              <Button size="xs" variant={id === selected ? "default" : "outline"} onClick={() => onOpen(id)}>
                수정 {count}
              </Button>
            )}
            {id === active && (
              <Button size="xs" variant="ghost" onClick={() => onSuggest(id)}>
                제안
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
