import { useEffect, useState } from "react";
import type { Awareness } from "y-protocols/awareness";
import type { Author } from "../model/types";

/** tokens.css의 --user-0 ~ --user-7. 빨강과 초록은 비교 표시 전용이라 없다. */
export const TONES = 8;

export interface Participant extends Author {
  clientId: number;
  tone: number;
  /** 커서가 있는 청크 */
  chunk: string | null;
}

export const toneColor = (tone: number) => `var(--user-${tone})`;

/** 다른 사람이 보낸 값이므로 그대로 믿지 않는다. */
export function readParticipant(clientId: number, state: Record<string, unknown> | undefined): Participant | null {
  const user = state?.user as Partial<Record<"id" | "name" | "tone", unknown>> | undefined;
  if (typeof user?.id !== "string" || typeof user.name !== "string") return null;
  const tone = Number.isInteger(user.tone) ? Math.abs(user.tone as number) % TONES : 0;
  const chunk = typeof state?.chunk === "string" ? state.chunk : null;
  return { clientId, id: user.id, name: user.name.slice(0, 30), tone, chunk };
}

/** 색이 겹치면 clientId가 작은 쪽이 지키고, 나머지가 빈 색으로 옮긴다. 8명이 넘으면 겹친다. */
export function settleTone(me: Pick<Participant, "clientId" | "id" | "tone">, everyone: Participant[]): number {
  const others = everyone.filter((p) => p.id !== me.id);
  if (!others.some((p) => p.tone === me.tone && p.clientId < me.clientId)) return me.tone;
  const used = new Set(others.map((p) => p.tone));
  const free = Array.from({ length: TONES }, (_, tone) => tone).find((tone) => !used.has(tone));
  return free ?? me.tone;
}

const firstTone = (id: string) => [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TONES;

/** 내 정보를 알리고, 나를 뺀 접속자 목록을 돌려준다. */
export function useParticipants(awareness: Awareness | undefined, me: Author) {
  const [others, setOthers] = useState<Participant[]>([]);
  const [tone, setTone] = useState(() => firstTone(me.id));

  useEffect(() => {
    awareness?.setLocalStateField("user", { ...me, tone });
  }, [awareness, me, tone]);

  useEffect(() => {
    if (!awareness) return;
    const update = () => {
      const everyone = [...awareness.getStates()].flatMap(([clientId, state]) => readParticipant(clientId, state) ?? []);
      setOthers(everyone.filter((p) => p.clientId !== awareness.clientID && p.id !== me.id));
      setTone((now) => settleTone({ clientId: awareness.clientID, id: me.id, tone: now }, everyone));
    };
    update();
    awareness.on("change", update);
    return () => awareness.off("change", update);
  }, [awareness, me.id]);

  return { others, tone };
}
