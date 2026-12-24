import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ReportSnapshot } from "../model/types";
import { StorageError } from "./adapter";
import { GitHubStorageAdapter, parseRepo } from "./github";
import { createSaver, type SaveResult } from "./saver";

const TOKEN = "test-token";
const snapshot = (title: string) => ({ schemaVersion: 1, meta: { title } }) as ReportSnapshot;
const bundle = (title: string) => ({ snapshot: snapshot(title), markdown: `${title}\n` });

/** 브랜치 하나짜리 GitHub. 기준 커밋이 어긋난 커밋은 거부한다. */
class FakeGitHub {
  head = "commit-0";
  files: Record<string, string> = {};
  commits: string[] = [];
  requests: { url: string; init: RequestInit }[] = [];
  beforeCommit = () => {};

  push(files: Record<string, string>, message = "다른 커밋") {
    Object.assign(this.files, files);
    this.commits.push(message);
    this.head = `commit-${this.commits.length}`;
  }
  oid = (path: string) => (path in this.files ? { oid: `blob:${this.files[path]}` } : null);

  fetch = async (url: string, init: RequestInit) => {
    this.requests.push({ url, init });
    if (!url.endsWith("/graphql")) return new Response(decodeURIComponent(url.split("/blobs/blob:")[1]));
    const { query, variables } = JSON.parse(init.body as string);
    if (query.startsWith("query")) {
      const found = variables.ref === "refs/heads/main";
      return Response.json({
        data: { repository: { ref: found ? { target: { oid: this.head, file: this.oid(variables.path) } } : null } },
      });
    }
    this.beforeCommit();
    const { expectedHeadOid, fileChanges, message } = variables.input;
    if (expectedHeadOid !== this.head) return Response.json({ data: null, errors: [{ type: "STALE_DATA", message: "stale" }] });
    const decode = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
    this.push(
      Object.fromEntries(fileChanges.additions.map((f: { path: string; contents: string }) => [f.path, decode(f.contents)])),
      message.headline,
    );
    return Response.json({ data: { createCommitOnBranch: { commit: { file: this.oid(variables.path) } } } });
  };
}

let hub: FakeGitHub;
let adapter: GitHubStorageAdapter;
beforeEach(() => {
  hub = new FakeGitHub();
  vi.stubGlobal("fetch", hub.fetch);
  adapter = new GitHubStorageAdapter({ repo: "team/reports", branch: "main", path: "보고서" }, TOKEN, JSON.parse);
});
afterEach(() => vi.unstubAllGlobals());

const failure = (promise: Promise<unknown>) => promise.then(() => null, (e: StorageError) => e.kind);

test("원본과 마크다운을 한 커밋에 저장하고 다시 읽는다", async () => {
  expect(await adapter.load()).toBeNull();
  const { revision } = await adapter.save(bundle("매출"), { baseRevision: null, message: "첫 저장" });
  expect(hub.commits).toEqual(["첫 저장"]);
  expect(hub.files["보고서.md"]).toBe("매출\n");
  expect(await adapter.load()).toEqual({ snapshot: snapshot("매출"), revision });
});

test("원격 문서가 먼저 바뀌었으면 덮어쓰지 않는다", async () => {
  const { revision } = await adapter.save(bundle("처음"), { baseRevision: null, message: "1" });
  hub.push({ "보고서.graft.json": "다른 사람의 글" });
  expect(await failure(adapter.save(bundle("내 글"), { baseRevision: revision, message: "2" }))).toBe("conflict");
  expect(await failure(adapter.save(bundle("내 글"), { baseRevision: null, message: "2" }))).toBe("conflict");
  expect(hub.files["보고서.graft.json"]).toBe("다른 사람의 글");
});

test("커밋 직전에 문서가 바뀌어도 덮어쓰지 않는다", async () => {
  const { revision } = await adapter.save(bundle("처음"), { baseRevision: null, message: "1" });
  hub.beforeCommit = () => ((hub.beforeCommit = () => {}), hub.push({ "보고서.graft.json": "끼어든 글" }));
  expect(await failure(adapter.save(bundle("내 글"), { baseRevision: revision, message: "2" }))).toBe("conflict");
  expect(hub.files["보고서.graft.json"]).toBe("끼어든 글");
});

test("다른 파일의 커밋이 끼어들면 다시 시도해 저장한다", async () => {
  hub.beforeCommit = () => ((hub.beforeCommit = () => {}), hub.push({ "README.md": "x" }));
  await adapter.save(bundle("매출"), { baseRevision: null, message: "저장" });
  expect(hub.commits).toEqual(["다른 커밋", "저장"]);
});

test("실패 원인을 구분한다", async () => {
  const missing = new GitHubStorageAdapter({ repo: "team/reports", branch: "없음", path: "a" }, TOKEN, JSON.parse);
  expect(await failure(missing.load())).toBe("invalid-data");
  hub.push({ "보고서.graft.json": "JSON 아님" });
  expect(await failure(adapter.load())).toBe("invalid-data");
  vi.stubGlobal("fetch", async () => new Response("", { status: 401 }));
  expect(await failure(adapter.load())).toBe("auth");
  vi.stubGlobal("fetch", async () => Response.json({ errors: [{ type: "FORBIDDEN", message: "" }] }));
  expect(await failure(adapter.load())).toBe("auth");
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError()));
  expect(await failure(adapter.load())).toBe("network");
});

test("토큰은 인증 헤더로만 나간다", async () => {
  await adapter.save(bundle("매출"), { baseRevision: null, message: "저장" });
  await adapter.load();
  for (const { url, init } of hub.requests) {
    expect(url).toMatch(/^https:\/\/api\.github\.com\//);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(url + init.body).not.toContain(TOKEN);
  }
});

test("저장 중에 들어온 요청은 최신 내용 하나로 합친다", async () => {
  let title = "1";
  const results: SaveResult[] = [];
  const save = createSaver(adapter, () => bundle(title), null, (r) => results.push(r));
  const first = save("첫째");
  title = "2";
  save("둘째");
  title = "3";
  save("셋째");
  await first;
  expect(hub.commits).toEqual(["첫째", "셋째"]);
  expect(hub.files["보고서.md"]).toBe("3\n");
  expect(results).toHaveLength(1);
});

test("레포 주소를 알아본다", () => {
  expect(parseRepo(" https://github.com/team/reports.git ")).toBe("team/reports");
  expect(parseRepo("team/my.reports")).toBe("team/my.reports");
  expect(parseRepo("team")).toBeNull();
  expect(parseRepo("https://example.com/team/reports")).toBeNull();
});
