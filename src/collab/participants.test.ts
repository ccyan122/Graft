import { expect, test } from "vitest";
import { type Participant, readParticipant, settleTone, TONES } from "./participants";

const person = (clientId: number, tone: number, id = `p${clientId}`): Participant => ({ clientId, id, name: id, tone, chunk: null });

test("모두 같은 색으로 들어와도 8명까지는 서로 다른 색으로 정리된다", () => {
  let people = Array.from({ length: TONES }, (_, i) => person(i + 1, 3));
  // 모두가 같은 순간의 상태를 보고 동시에 고치는 최악의 경우
  for (let round = 0; round < TONES; round++) people = people.map((p) => ({ ...p, tone: settleTone(p, people) }));
  expect(new Set(people.map((p) => p.tone)).size).toBe(TONES);
});

test("9명째는 색을 바꾸지 않고 겹친 채 둔다", () => {
  const people = Array.from({ length: TONES }, (_, i) => person(i + 1, i));
  expect(settleTone(person(99, 3), people)).toBe(3);
});

test("같은 사람의 다른 탭과는 겹쳐도 된다", () => {
  expect(settleTone(person(9, 3, "나"), [person(1, 3, "나")])).toBe(3);
});

test("다른 사람이 보낸 이상한 값을 걸러 낸다", () => {
  expect(readParticipant(1, undefined)).toBeNull();
  expect(readParticipant(1, { user: { id: "a", name: { x: 1 } } })).toBeNull();
  expect(readParticipant(1, { user: { id: "a", name: "가".repeat(99), tone: "url(x)" }, chunk: 3 })).toEqual({
    clientId: 1,
    id: "a",
    name: "가".repeat(30),
    tone: 0,
    chunk: null,
  });
});
