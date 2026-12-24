import { CloudUpload } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type * as Y from "yjs";
import { Button } from "./components/ui/button";
import { BODY, bodySchema } from "./editor/schema";
import { toMarkdown } from "./export/markdown";
import { parseSnapshot, readMeta, takeSnapshot } from "./model/snapshot";
import type { ReportSnapshot } from "./model/types";
import type { Stored } from "./storage/adapter";
import { type GitHubTarget, GitHubStorageAdapter, parseRepo } from "./storage/github";
import { createSaver } from "./storage/saver";

/** 마지막으로 확인한 원격 버전까지 기억해야 새로고침한 뒤에도 충돌을 알아챈다. */
type Connection = GitHubTarget & { revision: string | null };
type State = { kind: "idle" | "changed" | "saving" | "saved" } | { kind: "failed"; message: string };

// 레포 정보와 토큰은 이 브라우저에만 둔다. Y.Doc이나 Awareness에 넣으면 모두에게 전송된다.
const connectionKey = (roomId: string) => `graft:github:${roomId}`;
const tokenKey = (roomId: string) => `graft:github-token:${roomId}`;

const loadConnection = (roomId: string): Connection | null => JSON.parse(localStorage.getItem(connectionKey(roomId)) ?? "null");

function remember(roomId: string, connection: Connection, token: string) {
  localStorage.setItem(connectionKey(roomId), JSON.stringify(connection));
  // 탭을 닫으면 사라진다.
  sessionStorage.setItem(tokenKey(roomId), token);
}

const adapterFor = (target: GitHubTarget, token: string) =>
  new GitHubStorageAdapter(target, token, (text) => parseSnapshot(bodySchema, text));

export function useGitHub(roomId: string, doc: Y.Doc) {
  const [connection, setConnection] = useState(() => loadConnection(roomId));
  const [token, setToken] = useState(() => sessionStorage.getItem(tokenKey(roomId)) ?? "");
  const [state, setState] = useState<State>({ kind: "idle" });
  const edits = useRef(0);

  useEffect(() => {
    const onUpdate = () => {
      edits.current++;
      setState((s) => (s.kind === "saved" ? { kind: "changed" } : s));
    };
    doc.on("update", onUpdate);
    return () => doc.off("update", onUpdate);
  }, [doc]);

  const start = (target: Connection, withToken: string) => {
    let taken = 0;
    const save = createSaver(
      adapterFor(target, withToken),
      () => {
        taken = edits.current;
        const snapshot = takeSnapshot(doc, BODY);
        return { snapshot, markdown: toMarkdown(snapshot.body) };
      },
      target.revision,
      (result) => {
        if ("error" in result) return setState({ kind: "failed", message: result.error.message });
        const saved = { ...target, revision: result.revision };
        remember(roomId, saved, withToken);
        setConnection(saved);
        setState({ kind: taken === edits.current ? "saved" : "changed" });
      },
    );
    return (message: string) => {
      setState({ kind: "saving" });
      return save(message);
    };
  };

  // 저장기가 최신 버전을 기억하므로 연결을 바꿀 때만 새로 만든다.
  const [saver, setSaver] = useState(() => (connection && token ? start(connection, token) : null));

  return {
    connection,
    token,
    state,
    /** 제안을 반영할 때와 [GitHub에 저장]을 누를 때만 부른다. */
    save(what: string) {
      if (!connection) return;
      if (saver) saver(`${readMeta(doc).title || "제목 없는 보고서"}: ${what}`);
      else setState({ kind: "failed", message: "토큰은 탭을 닫으면 지워집니다. 다시 입력해 주세요." });
    },
    /** 연결을 바꾸고 바로 저장한다. */
    connect(next: Connection, nextToken: string) {
      remember(roomId, next, nextToken);
      setConnection(next);
      setToken(nextToken);
      const save = start(next, nextToken);
      setSaver(() => save);
      save("GitHub 연결");
    },
  };
}

export type GitHub = ReturnType<typeof useGitHub>;

const LABELS = { idle: "GitHub에 저장", changed: "GitHub에 저장", saving: "저장 중", saved: "GitHub에 저장됨", failed: "GitHub 저장 실패" };

export function GitHubButton({ github, onSettings }: { github: GitHub; onSettings: () => void }) {
  const { connection, state } = github;
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={state.kind === "saving"}
      onClick={() => (connection && state.kind !== "failed" ? github.save("저장") : onSettings())}
    >
      <CloudUpload /> {connection ? LABELS[state.kind] : "GitHub 연결"}
    </Button>
  );
}

interface DialogProps {
  github: GitHub;
  title: string;
  /** 새 방을 만들고 그 ID를 돌려준다. */
  onOpenRemote: (snapshot: ReportSnapshot) => string;
  onClose: () => void;
}

export function GitHubDialog({ github, title, onOpenRemote, onClose }: DialogProps) {
  const { connection } = github;
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(github.state.kind === "failed" ? github.state.message : "");
  const [found, setFound] = useState<{ target: GitHubTarget; token: string; remote: Stored } | null>(null);

  useEffect(() => dialog.current!.showModal(), []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name)).trim();
    const repo = parseRepo(field("repo"));
    const path = field("path").replace(/^\/+|\/+$/g, "");
    if (!repo) return setError("레포는 owner/name 형식으로 적어 주세요.");
    if (!path) return setError("파일 이름을 적어 주세요.");
    const target = { repo, path, branch: field("branch") };
    const token = field("token");
    const same = connection && connection.repo === repo && connection.path === path && connection.branch === target.branch;

    setBusy(true);
    setError("");
    try {
      const remote = await adapterFor(target, token).load();
      if (!remote || (same && remote.revision === connection.revision)) {
        github.connect({ ...target, revision: remote?.revision ?? null }, token);
        onClose();
      } else {
        setFound({ target, token, remote });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const input = (name: string, label: string, props: React.ComponentProps<"input">, hint?: React.ReactNode) => (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input
        name={name}
        required
        spellCheck={false}
        autoComplete="off"
        className="rounded-lg border bg-background px-3 py-2 font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
        {...props}
      />
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="github-title"
      className="no-print m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl border bg-card p-6 text-foreground shadow-lg backdrop:bg-black/40"
    >
      <h2 id="github-title" className="mb-4 text-lg font-semibold">
        {found ? "GitHub에 다른 버전이 있습니다" : "GitHub 연결"}
      </h2>
      {found ? (
        <div className="flex flex-col gap-4 text-sm">
          <p>
            <b>{found.target.path}</b>에 {new Date(found.remote.snapshot.savedAt).toLocaleString("ko-KR")}에 저장한 문서가 있습니다.
            지금 문서와 내용이 다를 수 있습니다.
          </p>
          <p className="text-muted-foreground">
            GitHub 문서를 열면 새 문서로 열리고, 지금 문서는 그대로 남습니다. 같이 쓰려면 새 링크를 보내야 합니다. 덮어써도 이전
            버전은 GitHub 커밋 기록에 남습니다.
          </p>
          <footer className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setFound(null)}>
              뒤로
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                github.connect({ ...found.target, revision: found.remote.revision }, found.token);
                onClose();
              }}
            >
              지금 문서로 덮어쓰기
            </Button>
            <Button
              onClick={() => {
                const roomId = onOpenRemote(found.remote.snapshot);
                remember(roomId, { ...found.target, revision: found.remote.revision }, found.token);
              }}
            >
              GitHub 문서 열기
            </Button>
          </footer>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {input("repo", "레포", { defaultValue: connection?.repo, placeholder: "owner/name" })}
          {input("branch", "브랜치", { defaultValue: connection?.branch ?? "main" })}
          {input("path", "파일 이름", { defaultValue: connection?.path ?? title }, "이 이름으로 .graft.json(원본)과 .md(읽기용)를 함께 저장합니다.")}
          {input(
            "token",
            "토큰",
            { type: "password", defaultValue: github.token },
            <>
              <a className="underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
                세분화 토큰을 만들 때
              </a>{" "}
              이 레포 하나만 고르고 Contents를 Read and write로 허용하세요. 토큰은 이 탭에만 있고 탭을 닫으면 지워집니다.
            </>,
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-accent px-3 py-2 text-sm">
              {error}
            </p>
          )}
          <footer className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              취소
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "확인 중" : "연결하고 저장"}
            </Button>
          </footer>
        </form>
      )}
    </dialog>
  );
}
