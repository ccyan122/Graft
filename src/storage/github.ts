import type { ReportSnapshot } from "../model/types";
import { type ReportBundle, type StorageAdapter, StorageError, type Stored } from "./adapter";

export interface GitHubTarget {
  /** owner/name */
  repo: string;
  branch: string;
  /** 확장자를 뺀 경로. .graft.json과 .md 두 파일을 쓴다. */
  path: string;
}

/** 주소를 붙여넣어도 owner/name만 남긴다. 알아볼 수 없으면 null */
export const parseRepo = (text: string) =>
  text.trim().match(/^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] ?? null;

export const HEAD_QUERY = `query($owner: String!, $name: String!, $ref: String!, $path: String!) {
  repository(owner: $owner, name: $name) {
    ref(qualifiedName: $ref) { target { ... on Commit { oid file(path: $path) { oid } } } }
  }
}`;

export const COMMIT_MUTATION = `mutation($input: CreateCommitOnBranchInput!, $path: String!) {
  createCommitOnBranch(input: $input) { commit { file(path: $path) { oid } } }
}`;

type Commit = { oid: string; file: { oid: string } | null };

const base64 = (text: string) =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""));

export class GitHubStorageAdapter implements StorageAdapter {
  readonly #target: GitHubTarget;
  readonly #token: string;
  readonly #parse: (text: string) => ReportSnapshot;

  constructor(target: GitHubTarget, token: string, parse: (text: string) => ReportSnapshot) {
    this.#target = target;
    this.#token = token;
    this.#parse = parse;
  }

  get #json() {
    return `${this.#target.path}.graft.json`;
  }

  async load(): Promise<Stored | null> {
    const { file } = await this.#head();
    if (!file) return null;
    const response = await this.#fetch(`/repos/${this.#target.repo}/git/blobs/${file.oid}`, {
      headers: { Accept: "application/vnd.github.raw+json" },
    });
    try {
      return { snapshot: this.#parse(await response.text()), revision: file.oid };
    } catch {
      throw new StorageError("invalid-data", `레포의 ${this.#json}을 Graft 문서로 읽을 수 없습니다. 파일 이름을 바꿔 주세요.`);
    }
  }

  async save({ snapshot, markdown }: ReportBundle, options: { baseRevision: string | null; message: string }) {
    const { repo, branch, path } = this.#target;
    for (let attempt = 1; ; attempt++) {
      const head = await this.#head();
      if ((head.file?.oid ?? null) !== options.baseRevision) {
        throw new StorageError("conflict", "GitHub의 문서가 다른 곳에서 먼저 바뀌었습니다.");
      }
      const input = {
        branch: { repositoryNameWithOwner: repo, branchName: branch },
        expectedHeadOid: head.oid,
        message: { headline: options.message },
        fileChanges: {
          additions: [
            { path: this.#json, contents: base64(JSON.stringify(snapshot, null, 2)) },
            { path: `${path}.md`, contents: base64(markdown) },
          ],
        },
      };
      try {
        const data = await this.#graphql<{ createCommitOnBranch: { commit: Commit } }>(COMMIT_MUTATION, { input, path: this.#json });
        return { revision: data.createCommitOnBranch.commit.file!.oid };
      } catch (error) {
        // 그 사이 다른 파일의 커밋이 끼어들었으면 새 기준으로 다시 확인하고 저장한다.
        if (attempt === 3 || (await this.#head()).oid === head.oid) throw error;
      }
    }
  }

  async #head(): Promise<Commit> {
    const { repo, branch } = this.#target;
    const [owner, name] = repo.split("/");
    const variables = { owner, name, ref: `refs/heads/${branch}`, path: this.#json };
    const data = await this.#graphql<{ repository: { ref: { target: Commit } | null } }>(HEAD_QUERY, variables);
    if (!data.repository.ref) {
      throw new StorageError("invalid-data", `${branch} 브랜치가 없습니다. 빈 레포라면 GitHub에서 README를 먼저 만들어 주세요.`);
    }
    return data.repository.ref.target;
  }

  async #graphql<T>(query: string, variables: object): Promise<T> {
    const response = await this.#fetch("/graphql", { method: "POST", body: JSON.stringify({ query, variables }) });
    const { data, errors } = await response.json();
    if (!errors?.length) return data;
    const [{ type, message }] = errors;
    if (type === "NOT_FOUND") throw new StorageError("auth", "레포를 찾을 수 없습니다. 이름과 토큰이 허용한 레포를 확인해 주세요.");
    if (type === "FORBIDDEN") throw new StorageError("auth", "토큰에 권한이 없습니다. 이 레포의 Contents를 Read and write로 허용해 주세요.");
    throw new StorageError("network", `GitHub가 요청을 거부했습니다: ${message}`);
  }

  async #fetch(path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`https://api.github.com${path}`, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${this.#token}` },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new StorageError("network", "GitHub에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    }
    if (response.ok) return response;
    if (response.status === 401) throw new StorageError("auth", "토큰이 잘못되었거나 만료되었습니다.");
    if (response.status === 403) throw new StorageError("auth", "GitHub가 접근을 막았습니다. 토큰 권한을 확인하거나 잠시 뒤 다시 시도해 주세요.");
    throw new StorageError("network", `GitHub가 응답하지 못했습니다(${response.status}).`);
  }
}
