import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import { createServer } from "vite";
import YProvider from "y-partyserver/provider";
import * as Y from "yjs";

export const tempDir = () => mkdtempSync(join(tmpdir(), "graft-relay-"));

/** 개발 서버와 같은 설정으로, 저장 위치만 임시 폴더로 바꿔 띄운다. */
export async function start(persist: string) {
  const server = await createServer({
    configFile: false,
    // 기본 캐시를 쓰면 개발 서버나 다른 테스트와 같은 폴더를 동시에 지운다.
    cacheDir: join(persist, "vite"),
    logLevel: "error",
    optimizeDeps: { noDiscovery: true },
    server: { port: 0, host: "127.0.0.1", watch: null },
    plugins: [cloudflare({ persistState: { path: persist }, inspectorPort: false, types: { generate: false } })],
  });
  await server.listen();
  return { host: `127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`, close: () => server.close() };
}

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
export async function until(check: () => boolean, ms = 8000) {
  for (let left = ms; !check(); left -= 20) {
    if (left <= 0) throw new Error("시간 초과");
    await wait(20);
  }
}

export async function joinRoom(host: string, room: string) {
  const provider = new YProvider(host, room, new Y.Doc(), { party: "room", protocol: "ws", disableBc: true });
  await until(() => provider.synced);
  return { provider, notes: provider.doc.getMap<string>("notes") };
}
