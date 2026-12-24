import { inflateRawSync } from "node:zlib";
import type { JSONContent } from "@tiptap/core";
import { expect, test } from "vitest";
import { bodySchema } from "../editor/schema";
import { toDocx } from "./docx";
import { fromMarkdown } from "./markdown";

/** ZIP 중앙 목록에서 파일 하나를 찾아 푼다. */
function unzip(zip: Buffer, name: string): string {
  let at = zip.readUInt32LE(zip.lastIndexOf(Buffer.from("PK\x05\x06")) + 16);
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const [nameLength, extra, comment] = [28, 30, 32].map((offset) => zip.readUInt16LE(at + offset));
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      return (zip.readUInt16LE(at + 10) ? inflateRawSync(data) : data).toString("utf8");
    }
    at += 46 + nameLength + extra + comment;
  }
  throw new Error(`${name}이 없습니다`);
}

const read = (blob: Blob) =>
  new Promise<Buffer>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(Buffer.from(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });

test("제목, 목록 번호, 표, 폰트를 Word 서식으로 옮긴다", async () => {
  const body: JSONContent = await fromMarkdown(
    bodySchema,
    "## 배경\n\n가 **나**\\\n다\n\n1. 하나\n   1. 안쪽\n2. 둘\n\n<!-- -->\n\n1. 새 목록\n\n<!-- -->\n\n5. 다섯\n\n| 구분 |\n| --- |\n| 값 |\n\n> 인용",
  );
  const zip = await read(await toDocx(body, { title: "보고서", hostId: "h", font: "latin-serif" }));
  const xml = unzip(zip, "word/document.xml");
  const styles = unzip(zip, "word/styles.xml");
  const numbering = unzip(zip, "word/numbering.xml");

  expect(xml.replace(/<w:br\/>/g, "↵").replace(/<\/w:p>/g, "|").replace(/<[^>]+>/g, "")).toBe("배경|가 나↵다|하나|안쪽|둘|새 목록|다섯|구분|값||인용|");
  expect(xml).toContain('<w:pStyle w:val="Heading2"/>');
  expect(xml).toMatch(/<w:b\/><w:bCs\/><\/w:rPr><w:t[^>]*>나</);
  expect(xml).toMatch(/<w:b\/><w:bCs\/><\/w:rPr><w:t[^>]*>구분</);
  expect(xml).toContain("<w:tblHeader/>");
  expect(styles).toMatch(/w:ascii="Times New Roman"[^>]*w:eastAsia="Batang"/);

  // 하나·둘은 같은 목록이고, 안쪽 목록과 새 목록은 번호를 새로 시작한다.
  const ids = [...xml.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]);
  expect(ids).toEqual([ids[0], ids[1], ids[0], ids[3], ids[4]]);
  expect(new Set(ids).size).toBe(4);
  expect(numbering).toContain('<w:start w:val="5"/>');
});
