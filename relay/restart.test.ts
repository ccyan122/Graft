// @vitest-environment node
// Cloudflare 플러그인은 한 프로세스에서 서버 하나만 안정적으로 띄운다. 그래서 파일을 나눈다.
import { rmSync } from "node:fs";
import { expect, test } from "vitest";
import { joinRoom, start, tempDir, wait } from "./testing";

test("서버를 다시 시작해도 1MB가 넘는 문서까지 남아 있다", async () => {
  const dir = tempDir();
  const room = crypto.randomUUID();
  const before = await start(dir);
  const a = await joinRoom(before.host, room);
  for (const key of ["x", "y", "z"]) a.notes.set(key, key.repeat(500_000));
  await wait(3000);
  a.provider.destroy();
  await before.close();

  const after = await start(dir);
  const b = await joinRoom(after.host, room);
  expect([...b.notes.values()].map((v) => v.length)).toEqual([500_000, 500_000, 500_000]);
  b.provider.destroy();
  await after.close();
  rmSync(dir, { recursive: true, force: true });
}, 60_000);
