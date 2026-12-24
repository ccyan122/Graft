import { ChevronDown, CloudUpload, FileDown, FilePlus, FolderOpen, Moon, Printer, Save, Sun } from "lucide-react";
import { type ChangeEvent, useRef } from "react";
import type * as Y from "yjs";
import { Button } from "./components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { BODY, bodySchema } from "./editor/schema";
import { fromMarkdown, toMarkdown } from "./export/markdown";
import { parseSnapshot, takeSnapshot } from "./model/snapshot";
import type { ReportSnapshot } from "./model/types";
import { isDark, toggleTheme } from "./theme";

export const fileName = (title: string) => title.replace(/[\\/:*?"<>|]/g, "_").trim() || "제목 없음";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

interface Props {
  doc: Y.Doc;
  onCreate: (snapshot?: ReportSnapshot) => void;
  onError: (message: string) => void;
  /** 방장에게만 있다. */
  onGitHub?: () => void;
}

export function DocumentMenu({ doc, onCreate, onError, onGitHub }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);

  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const open = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    attempt(async () => {
      const text = await file.text();
      const markdown = file.name.match(/^(.*)\.(?:md|markdown)$/i);
      if (!markdown) return onCreate(parseSnapshot(bodySchema, text));
      onCreate({
        schemaVersion: 1,
        savedAt: Date.now(),
        meta: { title: markdown[1], hostId: "", font: "gothic" },
        body: await fromMarkdown(bodySchema, text),
        suggestions: [],
      });
    });
  };

  const save = (extension: string, convert: (snapshot: ReportSnapshot) => BlobPart | Promise<Blob>) =>
    attempt(async () => {
      const snapshot = takeSnapshot(doc, BODY);
      download(fileName(snapshot.meta.title) + extension, new Blob([await convert(snapshot)]));
    });

  return (
    <>
      <input ref={fileInput} type="file" aria-label="문서 파일" accept=".json,.md,.markdown" hidden onChange={open} />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm">
            문서 <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={() => onCreate()}>
            <FilePlus /> 새 문서
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => fileInput.current!.click()}>
            <FolderOpen /> 열기 (.json, .md)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => save(".graft.json", (s) => JSON.stringify(s, null, 2))}>
            <Save /> 백업 (.json)
          </DropdownMenuItem>
          {onGitHub && (
            <DropdownMenuItem onSelect={onGitHub}>
              <CloudUpload /> GitHub 연결 설정
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>내보내기</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setTimeout(() => window.print(), 200)}>
            <Printer /> PDF로 인쇄
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => save(".docx", async ({ body, meta }) => (await import("./export/docx")).toDocx(body, meta))}
          >
            <FileDown /> Word (.docx)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => save(".md", ({ body }) => toMarkdown(body))}>
            <FileDown /> 마크다운 (.md)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={toggleTheme}>
            {isDark() ? <Sun /> : <Moon />} {isDark() ? "밝은 화면" : "어두운 화면"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
