import { useEditor, useEditorState } from "@tiptap/react";
import { FilePlus, FolderOpen, Link, PanelRight, Save } from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import type YProvider from "y-partyserver/provider";
import type * as Y from "yjs";
import { type Participant, toneColor, useParticipants } from "./collab/participants";
import type { Room } from "./collab/room";
import { Button } from "./components/ui/button";
import { BodyEditor } from "./editor/BodyEditor";
import { indexChunks, inlineOf, replaceChunk, suggestableChunkAt } from "./editor/chunks";
import { BODY, bodyExtensions, bodySchema } from "./editor/schema";
import { draftsOf } from "./model/drafts";
import { metaOf, parseSnapshot, readMeta, takeSnapshot } from "./model/snapshot";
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

function download(doc: Y.Doc) {
  const snapshot = takeSnapshot(doc, BODY);
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${snapshot.meta.title.replace(/[\\/:*?"<>|]/g, "_").trim() || "제목 없음"}.graft.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

interface Props {
  room: Room;
  provider: YProvider;
  online: boolean;
  /** 이 기기의 저장소가 준비됐는지 */
  savedHere: boolean;
  me: Author;
  onRename: (name: string) => void;
  onCreate: (snapshot?: ReportSnapshot) => void;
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
  const fileInput = useRef<HTMLInputElement>(null);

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
    if (replaceChunk(editor, suggestion.chunkId, suggestion.proposed)) setStatus(map, suggestion.id, "applied");
  };

  const openFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      onCreate(parseSnapshot(bodySchema, await file.text()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      input.value = "";
    }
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
      <header className="flex flex-wrap items-center gap-2 border-b bg-card px-4 py-2">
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
        <Button variant="ghost" size="sm" onClick={() => onCreate()}>
          <FilePlus /> 새 문서
        </Button>
        <input ref={fileInput} type="file" accept=".json" hidden onChange={openFile} />
        <Button variant="ghost" size="sm" onClick={() => fileInput.current!.click()}>
          <FolderOpen /> 열기
        </Button>
        <Button variant="ghost" size="sm" onClick={() => download(doc)}>
          <Save /> 백업
        </Button>
        <Button variant="outline" size="sm" aria-expanded={panelOpen} onClick={() => setPanelOpen(!panelOpen)}>
          <PanelRight /> 제안 {openCount}
        </Button>
      </header>
      {error && (
        <div role="alert" className="flex items-center justify-between border-b bg-accent px-4 py-2 text-sm">
          {error}
          <Button variant="ghost" size="xs" onClick={() => setError("")}>
            닫기
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <BodyEditor
          editor={editor}
          chunks={chunks}
          suggestions={suggestions}
          selected={panelOpen ? selected : null}
          onOpen={(id) => show(id, false)}
          onSuggest={(id) => show(id, true)}
        />
        {panelOpen && (
          <SuggestionPanel
            me={me}
            isHost={me.id === meta.hostId}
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
