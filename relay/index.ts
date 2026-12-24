import type { Connection, ConnectionContext } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
// SQLite 한 행의 한도(2MB)보다 작게 나눠 담는다.
const PART_BYTES = 1024 * 1024;
const ROOM_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** 방 하나의 변경을 중계하고 최신 Yjs 상태만 보관한다. 내용은 해석하지 않는다. */
export class Room extends YServer {
  static options = { hibernate: true };

  async onStart() {
    await super.onStart();
    // 휴면에서 깨면 접속자 정보가 비어 있다. 각자 다시 알리게 해야 나간 사람의 커서가 남지 않는다.
    this.broadcastCustomMessage("awake");
  }

  async onLoad() {
    this.createTable();
    const parts = this.ctx.storage.sql
      .exec<{ data: ArrayBuffer }>("SELECT data FROM state ORDER BY part")
      .toArray()
      .map((row) => new Uint8Array(row.data));
    if (!parts.length) return;
    const update = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      update.set(part, offset);
      offset += part.length;
    }
    Y.applyUpdate(this.document, update);
  }

  async onSave() {
    const update = Y.encodeStateAsUpdate(this.document);
    this.ctx.storage.transactionSync(() => {
      this.createTable();
      this.ctx.storage.sql.exec("DELETE FROM state");
      for (let part = 0; part * PART_BYTES < update.length; part++) {
        const data = update.slice(part * PART_BYTES, (part + 1) * PART_BYTES);
        this.ctx.storage.sql.exec("INSERT INTO state (part, data) VALUES (?, ?)", part, data);
      }
    });
  }

  async onConnect(connection: Connection, context: ConnectionContext) {
    super.onConnect(connection, context);
    await this.ctx.storage.setAlarm(Date.now() + KEEP_MS);
  }

  /** 마지막 접속 후 30일이 지난 방을 지운다. */
  async onAlarm() {
    if ([...this.getConnections()].length) await this.ctx.storage.setAlarm(Date.now() + KEEP_MS);
    else await this.ctx.storage.deleteAll();
  }

  private createTable() {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS state (part INTEGER PRIMARY KEY, data BLOB NOT NULL)");
  }
}

export default {
  async fetch(request, _env, ctx) {
    const id = new URL(request.url).pathname.match(/^\/parties\/room\/([^/]+)$/)?.[1];
    // 아무 이름으로나 방을 만들지 못하게 한다.
    if (!id || !ROOM_ID.test(id) || request.headers.get("Upgrade") !== "websocket") {
      return new Response("Not found", { status: 404 });
    }
    // workers-types 4에는 ctx.exports의 타입이 없다.
    const { Room } = (ctx as unknown as { exports: { Room: DurableObjectNamespace<Room> } }).exports;
    return Room.get(Room.idFromName(id)).fetch(request);
  },
} satisfies ExportedHandler;
