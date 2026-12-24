import { useEditor, useEditorState } from "@tiptap/react";
import { Link, PanelRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type YProvider from "y-partyserver/provider";
import type * as Y from "yjs";
import { type Participant, toneColor, useParticipants } from "./collab/participants";
import type { Room } from "./collab/room";
import { Button } from "./components/ui/button";
import { DocumentMenu, fileName } from "./DocumentMenu";
import { BodyEditor } from "./editor/BodyEditor";
import { indexChunks, inlineOf, replaceChunk, suggestableChunkAt } from "./editor/chunks";
import { bodyExtensions } from "./editor/schema";
import { GitHubButton, GitHubDialog, useGitHub } from "./GitHub";
import { draftsOf } from "./model/drafts";
import { metaOf, readMeta } from "./model/snapshot";
import { setStatus, submit, suggestionsOf } from "./model/suggestions";
import type { Author, ReportSnapshot, Suggestion } from "./model/types";
import { SuggestionPanel } from "./panel/SuggestionPanel";

function useYMap<T>(map: Y.Map<T>): T[] {
  const [values, setValues] = useState(() => [...map.values()]);
  useEffect(() => {
    const update = () => setValues([...map.values()]);
    update();
    map.observe(update);
    return () => map.unobserve(update);
  }, [map]);
  return values;
}

interface Props {
  room: Room;
  provider: YProvider;
  online: boolean;
  /** 이 기기의 저장소가 준비됐는지 */
  savedHere: boolean;
  me: Author;
  onRename: (name: string) => void;
  /** 새 방을 만들고 그 ID를 돌려준다. */
  onCreate: (snapshot?: ReportSnapshot) => string;
}

export function Workspace({ room, provider, online, savedHere, me, onRename, onCreate }: Props) {
  const { doc } = room;
  const { awareness } = provider;
  const map = suggestionsOf(doc);
  const suggestions = useYMap(map);
  useYMap(metaOf(doc));
  const meta = readMeta(doc);
  const { others, tone } = useParticipants(awareness, me);

  const [selected, setSelected] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const drafts = useMemo(() => draftsOf(room.id), [room.id]);
  const isHost = me.id === meta.hostId;
  const github = useGitHub(room.id, doc);
  const [githubOpen, setGithubOpen] = useState(false);

  // 탭 이름이자 인쇄할 때의 PDF 파일 이름이다.
  useEffect(() => void (document.title = meta.title || "제목 없는 보고서"), [meta.title]);

  const editor = useEditor({
    extensions: useMemo(() => bodyExtensions(doc, provider), [doc, provider]),
    editorProps: { attributes: { "aria-label": "본문", role: "textbox", "aria-multiline": "true" } },
  });
  const body = useEditorState({ editor, selector: ({ editor }) => editor.state.doc, equalityFn: (a, b) => a === b });
  const chunks = useMemo(() => indexChunks(body), [body]);

  const myChunk = useEditorState({
    editor,
    selector: ({ editor }) => (editor.isFocused ? suggestableChunkAt(editor.state.selection.$from) : null),
  });
  useEffect(() => awareness.setLocalStateField("chunk", myChunk), [awareness, myChunk]);

  const show = (chunkId: string, compose: boolean) => {
    setSelected(chunkId);
    setComposing(compose);
    setPanelOpen(true);
  };

  const apply = (suggestion: Suggestion) => {
    if (!replaceChunk(editor, suggestion.chunkId, suggestion.proposed)) return;
    setStatus(map, suggestion.id, "applied");
    github.save("제안 반영");
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("링크를 복사하지 못했습니다. 주소창의 주소를 직접 복사해 주세요.");
    }
  };

  const openCount = suggestions.filter((s) => s.status === "open").length;
  const people = [...new Map(others.map((p) => [p.id, p])).values()];

  return (
    <div className="flex h-dvh flex-col">
      <header className="no-print flex flex-wrap items-center gap-2 border-b bg-card px-4 py-2">
        <input
          aria-label="문서 제목"
          placeholder="제목 없는 보고서"
          value={meta.title}
          onChange={(e) => metaOf(doc).set("title", e.target.value)}
          className="min-w-40 flex-1 rounded-lg px-2 py-1 font-semibold outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        />
        <span role="status" className="text-xs text-muted-foreground">
          {online ? "저장됨" : savedHere ? "오프라인 · 이 기기에 저장 중" : "오프라인 · 저장되지 않음"}
        </span>
        <People people={people} />
        <input
          key={me.name}
          aria-label="내 이름"
          defaultValue={me.name}
          maxLength={30}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name) onRename(name);
            else e.target.value = me.name;
          }}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.currentTarget.blur()}
          className="w-28 rounded-full border-2 bg-card px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ borderColor: toneColor(tone) }}
        />
        <Button variant="ghost" size="sm" onClick={copyLink}>
          <Link /> {copied ? "복사했습니다" : "링크 복사"}
        </Button>
        {isHost && <GitHubButton github={github} onSettings={() => setGithubOpen(true)} />}
        <DocumentMenu doc={doc} onCreate={onCreate} onError={setError} onGitHub={isHost ? () => setGithubOpen(true) : undefined} />
        <Button variant="outline" size="sm" aria-expanded={panelOpen} onClick={() => setPanelOpen(!panelOpen)}>
          <PanelRight /> 제안 {openCount}
        </Button>
      </header>
      {error && <Notice message={error} action="닫기" onAction={() => setError("")} />}
      {github.state.kind === "failed" && (
        <Notice message={`GitHub에 저장하지 못했습니다. ${github.state.message}`} action="확인" onAction={() => setGithubOpen(true)} />
      )}
      {githubOpen && (
        <GitHubDialog github={github} title={fileName(meta.title)} onOpenRemote={onCreate} onClose={() => setGithubOpen(false)} />
      )}
      <div className="flex min-h-0 flex-1">
        <BodyEditor
          editor={editor}
          font={meta.font}
          onFont={(font) => metaOf(doc).set("font", font)}
          chunks={chunks}
          suggestions={suggestions}
          selected={panelOpen ? selected : null}
          onOpen={(id) => show(id, false)}
          onSuggest={(id) => show(id, true)}
        />
        {panelOpen && (
          <SuggestionPanel
            me={me}
            isHost={isHost}
            chunkId={selected}
            current={selected && chunks.has(selected) ? inlineOf(chunks.get(selected)!.node) : null}
            suggestions={suggestions}
            orphans={suggestions.filter((s) => s.status === "open" && !chunks.has(s.chunkId))}
            editing={people.filter((p) => p.chunk !== null && p.chunk === selected).map((p) => p.name)}
            composing={composing}
            drafts={drafts}
            onCompose={setComposing}
            onSubmit={(chunkId, draft) => submit(map, { chunkId, author: me, ...draft })}
            onApply={apply}
            onStatus={(s, status) => setStatus(map, s.id, status)}
            onClose={() => setPanelOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

const Notice = ({ message, action, onAction }: { message: string; action: string; onAction: () => void }) => (
  <div role="alert" className="no-print flex items-center justify-between gap-3 border-b bg-accent px-4 py-2 text-sm">
    {message}
    <Button variant="outline" size="xs" onClick={onAction}>
      {action}
    </Button>
  </div>
);

const People = ({ people }: { people: Participant[] }) => (
  <ul aria-label="접속한 사람" className="flex -space-x-1">
    {people.map((p) => (
      <li
        key={p.id}
        title={p.name}
        className="grid size-7 place-items-center rounded-full border-2 border-card text-xs font-semibold text-white"
        style={{ background: toneColor(p.tone) }}
      >
        <span aria-hidden>{[...p.name][0]}</span>
        <span className="sr-only">{p.name}</span>
      </li>
    ))}
  </ul>
);
