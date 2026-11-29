// Reports that can't be read or used are explained above the Logs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildStatus,
  createState,
  LIST_KINDS,
  loadList,
  DATA_FILES,
  readReportFiles,
  type FileLike,
  type PdfJsLike,
  type Snapshot,
  type StatusText,
} from "../../src/core";
import { loadDocs } from "../support/load.js";
import { legacySurgical, loadLists, type Lists } from "../support/lists.js";
import { MOCK_DIR } from "../support/paths.js";
import { MOCK } from "../support/scenarios.js";

const file = (name: string, text: string, size = text.length): FileLike => ({
  name,
  size,
  arrayBuffer: async () => new TextEncoder().encode(text).buffer,
  text: async () => text,
});
const mock = (name: string, edit = (t: string) => t) =>
  file(name, edit(readFileSync(join(MOCK_DIR, name), "utf8")));
// A PDF with no text (e.g. a scanned copy)
const blankPdf: PdfJsLike = {
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({ getTextContent: async () => ({ items: [] }) }),
    }),
  }),
};

const TEXT: StatusText = {
  listSource: (label) => label,
  dataProblem: () => "",
  reportsHeading: "Reports loaded:",
  fileMeta: () => "",
  problemPrefix: () => "",
};

let lists: Lists;
beforeAll(async () => {
  lists = await loadLists();
});

async function load(files: FileLike[], latestOnly = false) {
  const s = createState();
  for (const kind of LIST_KINDS)
    loadList(
      s,
      kind,
      kind === "dir" ? legacySurgical(lists.items.dir) : lists.items[kind],
      DATA_FILES[kind],
    );
  const { docs, warnings } = await readReportFiles(files, {
    pdfjs: blankPdf,
  });
  loadDocs(s, docs, { latestOnly, problems: warnings });
  const html = buildStatus(s, TEXT, false);
  // The Errors list (above the Logs)
  const top = html.slice(0, html.indexOf('<details id="logs"'));
  return { s, top, html, docs };
}

describe("upload problems", () => {
  it("explains files that aren't reports", async () => {
    const { top } = await load([
      file("scan.pdf", "%PDF"),
      file("notes.txt", "Some notes about the ward"),
      file("email.msg", "x"),
      file("huge.pdf", "x", 25e6),
      file("Thumbs.db", "x"),
    ]);
    expect(top).toContain(
      '<details id="errors" class="err"><summary>Errors &ndash; 4 problems with the reports',
    );
    expect(top).toContain("&quot;scan.pdf&quot; has no readable text");
    expect(top).toContain(
      "&quot;notes.txt&quot; isn&#39;t recognised as a Ward List or Review List report",
    );
    expect(top).toContain(
      "&quot;Location&quot;, &quot;Medication&quot;, &quot;Px Date&quot;",
    );
    expect(top).toContain("Not read: &quot;email.msg&quot;");
    expect(top).toContain(
      "&quot;huge.pdf&quot; wasn&#39;t read: it is 25.0 MB",
    );
    expect(top).not.toContain("Thumbs.db");
  });

  it("explains a review list whose headings can't be found", async () => {
    const { top } = await load([
      file("review.txt", "Location\nMedication\nPx Date\n"),
    ]);
    expect(top).toContain(
      "&quot;review.txt&quot; looks like a Review List, but its column headings",
    );
  });

  it("explains a review list run too long after the ward list", async () => {
    const { top } = await load([
      mock(MOCK.WL),
      mock(MOCK.RL, (t) =>
        t.replace(/DATE: 02\/11\/26 @ 0745/g, "DATE: 02/11/26 @ 1215"),
      ),
    ]);
    expect(top).toMatch(
      /&quot;surgicalreviewlist.txt&quot; \(review list, run 02\/11\/26 12:15\) wasn&#39;t used for \d+ of its \d+ wards: it wasn&#39;t run within 1 hr of their ward list/,
    );
  });

  it("shows nothing above the Logs when the reports are fine", async () => {
    const { top } = await load([mock(MOCK.WL), mock(MOCK.RL), mock(MOCK.HX)]);
    expect(top).toBe("");
  });

  it("lists earlier uploads that a newer one replaced", async () => {
    const { html, s } = await load(
      [mock(MOCK.RL), mock(MOCK.WL), mock(MOCK.RL)],
      true,
    );
    expect(s.notUsed.map((d: Snapshot) => d.name)).toEqual([MOCK.RL]);
    expect(html).toContain(
      "Not used (a newer report of the same kind was uploaded):</div><ul><li>surgicalreviewlist.txt (uploaded by Test User",
    );
  });
});
