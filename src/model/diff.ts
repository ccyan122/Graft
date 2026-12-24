import { diffArrays } from "diff";
import type { InlineContent } from "./types";

export interface Piece {
  text: string;
  /** 굵게, 기울임 같은 서식 이름을 정렬해 이은 값 */
  marks: string;
}

export interface Segment extends Piece {
  kind: "same" | "add" | "del";
}

interface Run {
  del: Piece[];
  add: Piece[];
  same: Piece[];
}

// 단어 | 공백 | 문장부호 하나
const TOKEN = /[\p{L}\p{N}\p{M}]+|\s+|[^\p{L}\p{N}\p{M}\s]/gu;
const graphemes = new Intl.Segmenter("ko", { granularity: "grapheme" });

const equal = (a: Piece, b: Piece) => a.text === b.text && a.marks === b.marks;

function tokenize(content: InlineContent): Piece[] {
  return content.flatMap((node) => {
    const marks = (node.marks ?? []).map((m) => m.type).sort().join(" ");
    if (node.type === "hardBreak") return [{ text: "\n", marks: "" }];
    // macOS에서 온 한글은 자모가 나뉘어 있어 NFC로 맞춰야 같은 글자로 본다.
    const words = (node.text ?? "").normalize("NFC").match(TOKEN) ?? [];
    return words.map((text) => ({ text, marks }));
  });
}

const split = (pieces: Piece[]): Piece[] =>
  pieces.flatMap(({ text, marks }) => Array.from(graphemes.segment(text), (g) => ({ text: g.segment, marks })));

/** 숫자나 영어 단어 한가운데인지. 12 → 15가 1[2→5]로 보이면 오히려 읽기 어렵다. */
const insideLatin = (chars: Piece[], at: number) =>
  /^[A-Za-z0-9]$/.test(chars[at - 1]?.text ?? "") && /^[A-Za-z0-9]$/.test(chars[at]?.text ?? "");

/** 맞붙은 삭제와 추가에서 공통된 앞뒤 글자를 덜어 낸다. 보고서를 → 보고서는 = 보고서[를→는] */
function trim({ del, add }: Run): Segment[] {
  const a = split(del);
  const b = split(add);
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && equal(a[head], b[head])) head++;
  while (head > 0 && (insideLatin(a, head) || insideLatin(b, head))) head--;
  let tail = 0;
  while (tail < max - head && equal(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
  while (tail > 0 && (insideLatin(a, a.length - tail) || insideLatin(b, b.length - tail))) tail--;
  const as = (kind: Segment["kind"], pieces: Piece[]) => pieces.map((piece) => ({ ...piece, kind }));
  return [
    ...as("same", a.slice(0, head)),
    ...as("del", a.slice(head, a.length - tail)),
    ...as("add", b.slice(head, b.length - tail)),
    ...as("same", a.slice(a.length - tail)),
  ];
}

export function diffInline(before: InlineContent, after: InlineContent): Segment[] {
  const runs: Run[] = [];
  for (const { added, removed, value } of diffArrays(tokenize(before), tokenize(after), { comparator: equal })) {
    const last = runs.at(-1);
    if (!added && !removed) {
      runs.push({ del: [], add: [], same: value });
      continue;
    }
    const run = last && !last.same.length ? last : { del: [], add: [], same: [] };
    if (run !== last) runs.push(run);
    run[added ? "add" : "del"].push(...value);
  }

  // 바뀐 단어 사이에 공백만 남으면 하나의 변경으로 묶는다.
  const merged: Run[] = [];
  runs.forEach((run, i) => {
    const prev = merged.at(-1);
    const next = runs[i + 1];
    if (prev && !prev.same.length && next && run.same.length && run.same.every((t) => !t.text.trim())) {
      prev.del.push(...run.same, ...next.del);
      prev.add.push(...run.same, ...next.add);
    } else if (!(prev && !prev.same.length && !run.same.length)) {
      merged.push({ ...run });
    }
  });

  const out: Segment[] = [];
  for (const run of merged) {
    const segments = run.same.length ? run.same.map((t) => ({ ...t, kind: "same" as const })) : trim(run);
    for (const segment of segments) {
      const last = out.at(-1);
      if (last && last.kind === segment.kind && last.marks === segment.marks) last.text += segment.text;
      else out.push({ ...segment });
    }
  }
  return out;
}
