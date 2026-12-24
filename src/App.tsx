import { type ReactNode, useEffect, useState } from "react";
import { type Room, useConnection } from "./collab/room";
import { Button } from "./components/ui/button";
import { BODY, bodySchema } from "./editor/schema";
import { createDoc } from "./model/snapshot";
import type { Author, ReportSnapshot } from "./model/types";
import { Workspace } from "./Workspace";
import * as Y from "yjs";

const ME = "graft:me";
const LAST_ROOM = "graft:last-room";

function loadMe(): Author {
  const saved = localStorage.getItem(ME);
  if (saved) return JSON.parse(saved);
  const me = { id: crypto.randomUUID(), name: "" };
  localStorage.setItem(ME, JSON.stringify(me));
  return me;
}

const join = (id: string): Room => ({ id, doc: new Y.Doc() });

/** 새 방의 첫 내용은 만든 사람이 여기서 한 번만 넣는다. 방장도 그 사람이다. */
const create = (hostId: string, snapshot?: ReportSnapshot): Room => ({
  id: crypto.randomUUID(),
  doc: createDoc(bodySchema, BODY, {
    meta: { title: "", font: "gothic", ...snapshot?.meta, hostId },
    body: snapshot?.body ?? { type: "doc", content: [{ type: "paragraph", attrs: { chunkId: crypto.randomUUID() } }] },
    suggestions: snapshot?.suggestions ?? [],
  }),
});

export function App() {
  const [me, setMe] = useState(loadMe);
  const [room, setRoom] = useState(() => {
    const id = location.hash.slice(1) || localStorage.getItem(LAST_ROOM);
    return id ? join(id) : create(me.id);
  });

  useEffect(() => {
    // 이름을 넣기 전에는 새 방이 저장되지 않는다. 주소를 먼저 쓰면 새로고침했을 때 없는 문서가 된다.
    if (!me.name) return;
    if (!location.hash) history.replaceState(null, "", `#${room.id}`);
    else if (location.hash !== `#${room.id}`) history.pushState(null, "", `#${room.id}`);
    const follow = () => location.hash.length > 1 && setRoom(join(location.hash.slice(1)));
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [room, me.name]);

  const rename = (name: string) => {
    const next = { ...me, name };
    localStorage.setItem(ME, JSON.stringify(next));
    setMe(next);
  };

  const open = (snapshot?: ReportSnapshot) => {
    const next = create(me.id, snapshot);
    setRoom(next);
    return next.id;
  };

  if (!me.name) return <NameForm onSubmit={rename} />;
  return <Connected key={room.id} room={room} me={me} onRename={rename} onCreate={open} />;
}

interface ConnectedProps {
  room: Room;
  me: Author;
  onRename: (name: string) => void;
  onCreate: (snapshot?: ReportSnapshot) => string;
}

function Connected({ room, me, onRename, onCreate }: ConnectedProps) {
  const { provider, phase, online, savedHere } = useConnection(room, BODY);

  useEffect(() => {
    if (phase === "ready") localStorage.setItem(LAST_ROOM, room.id);
  }, [phase, room.id]);

  if (phase === "ready" && provider) {
    return (
      <Workspace room={room} provider={provider} online={online} savedHere={savedHere} me={me} onRename={onRename} onCreate={onCreate} />
    );
  }
  return (
    <Center>
      {phase === "missing" ? (
        <>
          <h1 className="text-lg font-semibold">문서를 찾을 수 없습니다</h1>
          <p className="text-muted-foreground">링크가 맞는지 확인해 주세요. 만든 사람이 다시 접속하면 자동으로 열립니다.</p>
          <Button onClick={() => onCreate()}>새 문서 만들기</Button>
        </>
      ) : (
        <p role="status">문서를 불러오는 중입니다.</p>
      )}
    </Center>
  );
}

function NameForm({ onSubmit }: { onSubmit: (name: string) => void }) {
  return (
    <Center>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const name = String(new FormData(event.currentTarget).get("name")).trim();
          if (name) onSubmit(name);
        }}
      >
        <label htmlFor="name" className="text-lg font-semibold">
          이름을 알려 주세요
        </label>
        <p className="text-muted-foreground">같이 쓰는 사람에게 보입니다. 로그인은 필요 없습니다.</p>
        <input
          id="name"
          name="name"
          required
          maxLength={30}
          autoFocus
          autoComplete="name"
          className="rounded-lg border bg-card px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit">들어가기</Button>
      </form>
    </Center>
  );
}

const Center = ({ children }: { children: ReactNode }) => (
  <main className="grid h-dvh place-items-center p-6">
    <div className="flex max-w-sm flex-col items-start gap-3">{children}</div>
  </main>
);
