import { useEffect, useState } from "react";
import { IndexeddbPersistence } from "y-indexeddb";
import YProvider from "y-partyserver/provider";
import type * as Y from "yjs";

export interface Room {
  id: string;
  doc: Y.Doc;
}

const ROOM_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** missing: 서버와 이 기기 어디에도 내용이 없다. 만든 사람이 접속하면 ready로 바뀐다. */
export type Phase = "loading" | "ready" | "missing";

/**
 * 다른 페이지로 이동하면 브라우저가 이 페이지를 보관해 두고, 서버는 나간 줄 모른다.
 * 떠날 때 직접 끊고, 뒤로 가기로 돌아오면 다시 잇는다.
 */
export function leaveWithPage(relay: YProvider) {
  const leave = () => relay.disconnect();
  const back = (event: PageTransitionEvent) => event.persisted && relay.connect();
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", back);
  return () => {
    window.removeEventListener("pagehide", leave);
    window.removeEventListener("pageshow", back);
  };
}

export function useConnection({ id, doc }: Room, bodyField: string) {
  const [provider, setProvider] = useState<YProvider | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [online, setOnline] = useState(false);
  const [savedHere, setSavedHere] = useState(false);

  useEffect(() => {
    if (!ROOM_ID.test(id)) {
      setPhase("missing");
      return;
    }
    const local = new IndexeddbPersistence(`graft:${id}`, doc);
    const relay = new YProvider(location.host, id, doc, {
      party: "room",
      protocol: location.protocol === "https:" ? "wss" : "ws",
      connect: false,
    });
    const update = () => {
      setOnline(relay.wsconnected);
      setSavedHere(local.synced);
      if (doc.getXmlFragment(bodyField).length) setPhase("ready");
      else if (relay.synced && local.synced) setPhase("missing");
    };
    // 서버가 휴면에서 깨면 접속자 정보를 잊는다. 값을 바꿔야 제공자가 다시 보낸다.
    const announce = () => relay.awareness.setLocalStateField("seen", Date.now());

    local.on("synced", update);
    relay.on("sync", update);
    relay.on("status", update);
    relay.on("custom-message", announce);
    doc.on("update", update);
    update();
    setProvider(relay);
    // connect()는 비동기라, 바로 정리되는 경우(StrictMode)에는 시작하지 않아야 연결이 남지 않는다.
    const timer = setTimeout(() => relay.connect());
    const stopWatching = leaveWithPage(relay);
    return () => {
      clearTimeout(timer);
      stopWatching();
      doc.off("update", update);
      relay.destroy();
      local.destroy();
      setProvider(null);
    };
  }, [id, doc, bodyField]);

  return { provider, phase, online, savedHere };
}
