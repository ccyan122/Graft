import { useEditor, useEditorState } from "@tiptap/react";
import { FolderOpen, PanelRight, Save } from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { Button } from "./components/ui/button";
import { BodyEditor } from "./editor/BodyEditor";
import { indexChunks, inlineOf, replaceChunk } from "./editor/chunks";
import { BODY, bodyExtensions, bodySchema } from "./editor/schema";
import { createDoc, metaOf, parseSnapshot, readMeta, takeSnapshot } from "./model/snapshot";
import { setStatus, submit, suggestionsOf } from "./model/suggestions";
import type { Author, Suggestion } from "./model/types";
import { type Draft, SuggestionPanel } from "./panel/SuggestionPanel";

const HOST: Author = { id: "host", name: "방장" };
// Phase 1에는 접속이 없으므로 혼자서 여러 사람의 제안을 시험한다. Phase 2에서 실제 참여자로 바꾼다.
const PEOPLE: Author[] = [HOST, { id: "a", name: "팀원 A" }, { id: "b", name: "팀원 B" }];

const emptyDoc = () =>
  createDoc(bodySchema, BODY, {
    meta: { title: "", hostId: HOST.id, font: "gothic" },
    body: { type: "doc", content: [{ type: "paragraph", attrs: { chunkId: crypto.randomUUID() } }] },
    suggestions: [],
  });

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

export function App() {
  const [doc, setDoc] = useState(emptyDoc);
  return <Workspace key={doc.guid} doc={doc} onOpen={setDoc} />;
}

function Workspace({ doc, onOpen }: { doc: Y.Doc; onOpen: (doc: Y.Doc) => void }) {
  const map = suggestionsOf(doc);
  const suggestions = useYMap(map);
  useYMap(metaOf(doc));
  const meta = readMeta(doc);

  const [me, setMe] = useState(HOST);
  const [selected, setSelected] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [error, setError] = useState("");
  const drafts = useRef(new Map<string, Draft>());
  const dirty = useRef(false);

  const editor = useEditor({
    extensions: useMemo(() => bodyExtensions(doc), [doc]),
    editorProps: { attributes: { "aria-label": "본문", role: "textbox", "aria-multiline": "true" } },
  });
  const body = useEditorState({ editor, selector: ({ editor }) => editor.state.doc, equalityFn: (a, b) => a === b });
  const chunks = useMemo(() => indexChunks(body), [body]);

  // 이 단계에는 자동 저장이 없으므로 백업하지 않은 내용을 잃기 전에 알린다.
  useEffect(() => {
    const touch = () => void (dirty.current = true);
    const warn = (event: BeforeUnloadEvent) => dirty.current && event.preventDefault();
    doc.on("update", touch);
    window.addEventListener("beforeunload", warn);
    return () => {
      doc.off("update", touch);
      window.removeEventListener("beforeunload", warn);
    };
  }, [doc]);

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
      const snapshot = parseSnapshot(bodySchema, await file.text());
      if (dirty.current && !confirm("백업하지 않은 내용이 사라집니다. 그래도 열까요?")) return;
      // 스냅샷을 연 사람이 새 방의 방장이다.
      onOpen(createDoc(bodySchema, BODY, { ...snapshot, meta: { ...snapshot.meta, hostId: HOST.id } }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      input.value = "";
    }
  };

  const openCount = suggestions.filter((s) => s.status === "open").length;
  const fileInput = useRef<HTMLInputElement>(null);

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
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          작성자
          <select
            value={me.id}
            onChange={(e) => {
              setMe(PEOPLE.find((p) => p.id === e.target.value)!);
              setComposing(false);
            }}
            className="rounded-full border bg-card px-3 py-1.5 text-foreground"
          >
            {PEOPLE.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <input ref={fileInput} type="file" accept=".json" hidden onChange={openFile} />
        <Button variant="ghost" size="sm" onClick={() => fileInput.current!.click()}>
          <FolderOpen /> 열기
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            download(doc);
            dirty.current = false;
          }}
        >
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
            composing={composing}
            drafts={drafts.current}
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
