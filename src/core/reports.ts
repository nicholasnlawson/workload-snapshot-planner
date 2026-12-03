// =====================================================================
// LOADING REPORTS INTO THE PLANNER
// =====================================================================
// Uploaded report files are read here (readReportFiles), reduced to
// de-identified snapshots (snapshot.ts), and only the snapshots are kept and
// shared. The planner is rebuilt from all the snapshots, ward lists first
// and review lists after them, whatever order they were uploaded in.
import type {
  LoadedFile,
  Page,
  ReportDoc,
  Review,
  Snapshot,
  State,
  Ward,
} from "./types";
import { RE_WARDLIST } from "./wardList";
import { isReviewText } from "./reviewList";
import { pageText, pagesToText, pdfPages, type PdfJsLike } from "./pages";
import { restoreReview, restoreWards } from "./snapshot";
import { fmtDateTime, ms } from "./util";
import { resetReports } from "./state";

// If the user accidentally loads two reports for the same ward, keep the
// one with the newer report timestamp and add a note to the status box.
function mergeLatest<T extends { reportDate?: Date | null; file: string }>(
  s: State,
  map: Map<string, T>,
  code: string,
  entry: T,
  label: string,
): void {
  const prev = map.get(code);
  if (
    prev &&
    prev.reportDate &&
    entry.reportDate &&
    prev.reportDate > entry.reportDate
  ) {
    s.warnings.push(
      `${code} ${label} in "${entry.file}" ignored: older than "${prev.file}".`,
    );
    return;
  }
  if (prev)
    s.warnings.push(
      `${code} ${label} found in "${prev.file}" and "${entry.file}"; using "${entry.file}".`,
    );
  map.set(code, entry);
}

// Ward lists with history are kept separately (state.hxWards). Plain ward
// lists have admission times, so they are used for the counts when both
// kinds are loaded for a ward; a ward list with history is only used for
// the counts when it is the only ward list for that ward.
export function addWards(
  s: State,
  wards: Ward[],
  f: { name: string; withHx: boolean; noRecords: number },
  meta?: LoadedFile["meta"],
): void {
  const { withHx, noRecords } = f;
  // Closed wards print a page with only "No records found." and no ward code
  s[withHx ? "hxNoRecords" : "noRecords"] += noRecords;
  const file: LoadedFile = {
    name: f.name,
    wards: wards.map((w) => w.code),
    kind: withHx ? "ward list with history" : "ward list",
    noRecords,
  };
  if (meta !== undefined) file.meta = meta;
  s.files.push(file);
  for (const w of wards) {
    const prev = s.wards.get(w.code);
    if (!withHx) {
      if (prev && prev.withHx) s.wards.set(w.code, w);
      else mergeLatest(s, s.wards, w.code, w, "ward list");
      continue;
    }
    mergeLatest(s, s.hxWards, w.code, w, "ward list with history");
    if (!prev || prev.withHx)
      s.wards.set(w.code, s.hxWards.get(w.code) as Ward);
  }
}
// A review list or ward list with history is only used for a ward if it
// was run within an hour of that ward's ward list; otherwise the ward's
// numbers come from its ward list alone. (Checked when used, so files
// can be loaded in any order.)
const MAX_REPORT_GAP_MS = 3600 * 1000;
export const isStale = (
  s: State,
  code: string,
  entry: { reportDate?: Date | null },
): boolean => {
  const w = s.wards.get(code);
  return !!(
    w &&
    w !== entry &&
    w.reportDate &&
    entry.reportDate &&
    Math.abs(ms(w.reportDate) - ms(entry.reportDate)) > MAX_REPORT_GAP_MS
  );
};
export const fresh = <T extends { reportDate?: Date | null }>(
  s: State,
  map: Map<string, T>,
): Map<string, T> =>
  new Map([...map].filter(([code, x]) => !isStale(s, code, x)));
export const staleIn = <T extends { reportDate?: Date | null }>(
  s: State,
  map: Map<string, T>,
  codes: string[],
): string[] =>
  codes.filter((c) => map.has(c) && isStale(s, c, map.get(c) as T));
export const staleWarning = (
  s: State,
  code: string,
  entry: { reportDate?: Date | null; file: string },
  label: string,
  effect: string,
): string => {
  const w = s.wards.get(code) as Ward;
  return `${code}: ${label} "${entry.file}" (run ${fmtDateTime(entry.reportDate)}) ignored: not within 1 hr of the ward list "${w.file}" (run ${fmtDateTime(w.reportDate)}); ${effect}.`;
};

// "No records found" pages: from plain ward lists if any were loaded
export const noRecordPages = (s: State): number =>
  s.files.some((f) => f.kind === "ward list") ? s.noRecords : s.hxNoRecords;

// A review list's unreviewed items, by ward
export interface ReviewData {
  items: Review["items"];
  reportDate: Date | null;
  grandTotal: number | null;
  wards: string[];
}
export function addReview(
  s: State,
  r: ReviewData,
  name: string,
  meta?: LoadedFile["meta"],
): void {
  const file: LoadedFile = { name, wards: r.wards, kind: "review list" };
  if (meta !== undefined) file.meta = meta;
  s.files.push(file);
  if (r.grandTotal != null && r.grandTotal !== r.items.length)
    s.warnings.push(
      `"${name}": found ${r.items.length} unreviewed items but the report Grand Total says ${r.grandTotal}.`,
    );
  for (const code of r.wards)
    mergeLatest<Review>(
      s,
      s.reviews,
      code,
      {
        items: r.items.filter((i) => i.ward === code),
        reportDate: r.reportDate,
        file: name,
      },
      "review list",
    );
}

// A dropped or chosen file (the browser's File, or anything like it)
export interface FileLike {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

const SKIP_EXT = /\.(html?|xlsx?|docx?|png|jpe?g|gif|zip|js|css)$/i;
const SKIP_NAME = /^(~\$|thumbs\.db$|desktop\.ini$)/i;
const MAX_BYTES = 20e6;

// Why a file wasn't read as a report (no patient data: names and headings only)
function notReportReason(name: string, text: string, pdf: boolean): string {
  if (!text.trim())
    return `"${name}" has no readable text${pdf ? " (it may be a scanned or printed-to-image copy)" : ""}. Save the report from the EMR again (as a PDF) and upload that.`;
  const missing = [
    ["Location", /Location/],
    ["Medication", /Medication/],
    ["Px Date", /Px\s+Date/],
  ]
    .filter(([, re]) => !(re as RegExp).test(text))
    .map(([h]) => `"${h as string}"`);
  return `"${name}" isn't recognised as a Ward List or Review List report: it has no "Pharmacy - Ward List" title, and the Review List heading${missing.length > 1 ? "s" : ""} ${missing.join(", ")} ${missing.length > 1 ? "weren't" : "wasn't"} found. Check it is the right report, saved straight from the EMR.`;
}

// Reads dropped or selected files. Skips unrelated files (images, Word
// docs, etc.), works out whether each PDF or text file is a Ward List or
// a Review List, and returns them as ReportDocs (kept in memory only), plus
// warnings about files that couldn't be read. pdfjs is null if the PDF
// reader is missing.
export async function readReportFiles(
  files: FileLike[],
  opts: { pdfjs: PdfJsLike | null },
): Promise<{ docs: ReportDoc[]; warnings: string[] }> {
  const docs: ReportDoc[] = [],
    warnings: string[] = [],
    other: string[] = [];
  const report = (
    name: string,
    kind: ReportDoc["kind"],
    text: string,
    pages?: Page[],
  ) => docs.push({ name, kind, text, ...(pages ? { pages } : {}) });
  for (const f of files) {
    if (
      f.name.startsWith(".") ||
      SKIP_EXT.test(f.name) ||
      SKIP_NAME.test(f.name)
    )
      continue;
    if (f.size > MAX_BYTES) {
      warnings.push(
        `"${f.name}" wasn't read: it is ${(f.size / 1e6).toFixed(1)} MB (the limit is ${MAX_BYTES / 1e6} MB).`,
      );
      continue;
    }
    if (/\.pdf$/i.test(f.name)) {
      if (!opts.pdfjs) {
        warnings.push(
          `Cannot read "${f.name}": the lib folder (PDF reader) is missing from next to this page.`,
        );
        continue;
      }
      let pages: Page[];
      try {
        pages = await pdfPages(
          opts.pdfjs,
          new Uint8Array(await f.arrayBuffer()),
        );
      } catch (err) {
        warnings.push(
          `Could not read "${f.name}" as a PDF (${(err as Error).message}).`,
        );
        continue;
      }
      const plain = pageText(pages);
      if (RE_WARDLIST.test(plain)) report(f.name, "ward", pagesToText(pages));
      else if (isReviewText(plain)) report(f.name, "review", "", pages);
      else warnings.push(notReportReason(f.name, plain, true));
      continue;
    }
    if (/\.(csv|json)$/i.test(f.name)) continue;
    let text: string;
    try {
      text = await f.text();
    } catch (_) {
      // A dropped folder can arrive as an unreadable "file"
      warnings.push(
        `Could not read "${f.name}". If it is a folder, use "Choose folder..." or drag the files inside it instead.`,
      );
      continue;
    }
    if (RE_WARDLIST.test(text)) report(f.name, "ward", text);
    else if (isReviewText(text)) report(f.name, "reviewText", text);
    else if (/\.txt$/i.test(f.name))
      warnings.push(notReportReason(f.name, text, false));
    else other.push(f.name);
  }
  if (other.length)
    warnings.push(
      `Not read: ${other.map((n) => `"${n}"`).join(", ")}. Only PDF or text (.txt) report files can be loaded.`,
    );
  return { docs, warnings };
}

// The most recent upload of each kind of report (ward list, ward list with
// history, review list), so reports uploaded earlier the same day aren't
// used once newer ones are in. snaps are in upload (key) order.
export function latestOfEachKind(snaps: Snapshot[]): Snapshot[] {
  const latest = new Map<string, Snapshot>();
  for (const d of snaps) latest.set(d.kind, d);
  const keep = new Set(latest.values());
  return snaps.filter((d) => keep.has(d));
}

// Rebuilds all the loaded-report state from the given snapshots (in key
// order): ward lists first, then review lists. Typed-in boxes (edits,
// staff) and the lists are kept. problems (files that couldn't be read)
// are shown above the Logs. withMeta: loaded files show who uploaded them.
// latestOnly: use only the latest upload of each kind of report.
export function rebuildReports(
  s: State,
  snaps: Snapshot[],
  problems: string[],
  withMeta: boolean,
  latestOnly = false,
): void {
  resetReports(s, [...problems]);
  if (latestOnly) {
    const used = latestOfEachKind(snaps);
    s.notUsed = snaps.filter((d) => !used.includes(d));
    snaps = used;
  }
  const meta = (d: Snapshot) => (withMeta ? { by: d.by, at: d.at } : undefined);
  for (const d of snaps)
    if (d.kind !== "review")
      addWards(
        s,
        restoreWards(d),
        { name: d.name, withHx: d.kind === "hx", noRecords: d.noRecords || 0 },
        meta(d),
      );
  for (const d of snaps)
    if (d.kind === "review" && d.review)
      addReview(s, restoreReview(d.review), d.name, meta(d));
}
