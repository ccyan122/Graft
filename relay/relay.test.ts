// @vitest-environment node
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { leaveWithPage } from "../src/collab/room";
import { joinRoom, start, tempDir, until, wait } from "./testing";

let shared: Awaited<ReturnType<typeof start>>;
const sharedDir = tempDir();
beforeAll(async () => void (shared = await start(sharedDir)), 60_000);
afterAll(async () => {
  await shared?.close();
  rmSync(sharedDir, { recursive: true, force: true });
}, 30_000);

describe.concurrent("중계 서버", () => {
  test("접속한 사람끼리 바로 전달한다", async () => {
    const room = crypto.randomUUID();
    const [a, b] = [await joinRoom(shared.host, room), await joinRoom(shared.host, room)];
    a.notes.set("a", "하나");
    await until(() => b.notes.get("a") === "하나");
    a.provider.destroy();
    b.provider.destroy();
  });

  test("작성자가 나간 뒤에 들어온 사람도 받는다", async () => {
    const room = crypto.randomUUID();
    const guest = await joinRoom(shared.host, room);
    guest.notes.set("제안", "밤에 남김");
    guest.provider.destroy();
    await wait(300);
    const late = await joinRoom(shared.host, room);
    expect(late.notes.get("제안")).toBe("밤에 남김");
    late.provider.destroy();
  });

  test("페이지를 떠나면 접속자에서 바로 빠지고, 돌아오면 다시 나타난다", async () => {
    const room = crypto.randomUUID();
    const [a, b] = [await joinRoom(shared.host, room), await joinRoom(shared.host, room)];
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const stop = leaveWithPage(a.provider);
    a.provider.awareness.setLocalStateField("user", "민수");
    const seen = () => b.provider.awareness.getStates().has(a.provider.doc.clientID);
    await until(seen);
    page.dispatchEvent(new Event("pagehide"));
    await until(() => !seen());
    page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    await until(seen);
    stop();
    vi.unstubAllGlobals();
    a.provider.destroy();
    b.provider.destroy();
  });

  test("방끼리 섞이지 않는다", async () => {
    const [a, b] = [await joinRoom(shared.host, crypto.randomUUID()), await joinRoom(shared.host, crypto.randomUUID())];
    a.notes.set("a", "비밀");
    await wait(300);
    expect(b.notes.size).toBe(0);
    a.provider.destroy();
    b.provider.destroy();
  });

  test("형식에 맞지 않는 방 이름과 일반 요청은 거부한다", async () => {
    const opened = await new Promise((done) => {
      const socket = new WebSocket(`ws://${shared.host}/parties/room/아무거나`);
      socket.onopen = () => done(true);
      socket.onerror = () => done(false);
    });
    expect(opened).toBe(false);
    expect((await fetch(`http://${shared.host}/parties/room/${crypto.randomUUID()}`)).status).toBe(404);
  });

  test("휴면에서 깨어나면 접속자에게 다시 알리라고 한다", async () => {
    const room = crypto.randomUUID();
    const a = await joinRoom(shared.host, room);
    let awake = 0;
    a.provider.on("custom-message", (message: string) => message === "awake" && awake++);
    a.notes.set("a", "휴면 전");
    // 저장 지연 2초가 끝나고 10초 동안 조용해야 휴면에 들어간다.
    await wait(14_000);
    const b = await joinRoom(shared.host, room);
    expect(b.notes.get("a")).toBe("휴면 전");
    await until(() => awake > 0);
    a.provider.destroy();
    b.provider.destroy();
  }, 30_000);
});
