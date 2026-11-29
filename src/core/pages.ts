// =====================================================================
// EXTRACTING TEXT FROM PDFs AND TEXT FILES
// =====================================================================
// Reports can be dropped onto the page as files (or selected via the
// folder / file picker buttons) in either PDF (.pdf) or plain text
// (.txt) format.
//
// - pdfPages(): uses the PDF.js library to read each page of a
//   PDF and group text fragments into horizontal rows based on their
//   (x, y) position on the page.
// - textPages() / pagesToText(): converts between row positions and
//   fixed-width text lines so both PDF and text reports can be read by
//   the same report parsers.
import type { Page, Part, Row } from "./types";

// The parts of PDF.js (version 3.11.174) the planner uses
export interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
}
export interface PdfJsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported: boolean }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getTextContent(): Promise<{ items: PdfTextItem[] }>;
      }>;
    }>;
  };
}

// ---------- PDF / text page handling ----------
// Both report types can arrive as PDF or text. Each page becomes a list of
// rows, and each row a list of parts {x, s, w}. x is in points for PDFs
// and in character columns for text files.
export async function pdfPages(
  pdfjsLib: PdfJsLike,
  data: Uint8Array,
): Promise<Page[]> {
  const doc = await pdfjsLib.getDocument({
    data,
    isEvalSupported: false,
  }).promise;
  const pages: Page[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const rows: (Row & { y: number })[] = [];
    tc.items.forEach((it, i) => {
      if (!it.str.trim()) return;
      const [x, y] = [it.transform[4], it.transform[5]];
      let row = rows.find((r) => Math.abs(r.y - y) < 2.5);
      if (!row) rows.push((row = { y, parts: [] }));
      row.parts.push({ x, s: it.str.trim(), w: it.width, i });
    });
    rows.sort((a, b) => b.y - a.y);
    // Items printed at the same spot keep their original print order
    rows.forEach((r) =>
      r.parts.sort((a, b) =>
        Math.abs(a.x - b.x) < 1 ? (a.i ?? 0) - (b.i ?? 0) : a.x - b.x,
      ),
    );
    pages.push(rows);
  }
  return pages;
}

export function textPages(text: string): Page[] {
  return text
    .replace(/\r/g, "")
    .split("\f")
    .map((page) =>
      page.split("\n").map((line) => ({
        parts: [...line.matchAll(/\S+/g)].map((m) => ({
          x: m.index,
          s: m[0],
        })),
      })),
    );
}

// Rebuild fixed-width text from PDF rows so the ward list text parser can be reused
export function pagesToText(pages: Page[]): string {
  const parts = pages.flat().flatMap((r) => r.parts);
  const chars = parts.reduce((a, q) => a + q.s.length, 0);
  const cw = parts.reduce((a, q) => a + (q.w || 0), 0) / chars || 5;
  const left = Math.min(...parts.map((q) => q.x));
  return pages
    .map((rows) =>
      rows
        .flatMap((r) => {
          // Overprinted text (overlapping an earlier item) goes on its own line
          const lines: string[] = [];
          let pending: Part[] = r.parts;
          while (pending.length) {
            let out = "",
              end: number | null = null,
              start: number | null = null;
            const rest: Part[] = [];
            for (const q of pending) {
              if (
                end != null &&
                q.x < end - 1 &&
                q.x - (start as number) < cw * 2
              ) {
                rest.push(q);
                continue;
              }
              const col = Math.round((q.x - left) / cw);
              // Separate columns get 2+ spaces, including text that runs into the next column
              const min =
                end == null ? 0 : q.x - end > cw * 1.5 || q.x < end - 1 ? 2 : 1;
              out += " ".repeat(Math.max(min, col - out.length)) + q.s;
              end = q.x + (q.w || q.s.length * cw);
              start = q.x;
            }
            lines.push(out);
            pending = rest;
          }
          return lines;
        })
        .join("\n"),
    )
    .join("\n");
}

export const pageText = (pages: Page[]): string =>
  pages
    .map((rows) =>
      rows.map((r) => r.parts.map((q) => q.s).join(" ")).join("\n"),
    )
    .join("\n");
