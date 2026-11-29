// =====================================================================
// READING "REVIEW LIST" REPORTS (UNREVIEWED PRESCRIPTIONS)
// =====================================================================
// A Review List report lists individual unreviewed prescriptions across
// one or more wards. Each prescription row contains a patient's unit
// number (hospital number), location ("WARD-BED", e.g. "DG06-22"),
// medication name, dose, directions, and prescription date/time ("Px Date")
// plus type (e.g. SCH, PRN, ONCE).
import type { Page, Part, ReviewItem, Row } from "./types";
import { findMrn } from "./wardList";
import { norm, parseDate } from "./util";

const RE_PX = /\b(\d{2}\/\d{2}\/\d{2,4})-(\d{2})(\d{2})(?:\s+([A-Z]{2,5})\b)?/;
const RE_LOC = /^[A-Za-z0-9][A-Za-z0-9:\/.\-]*-[^\s-]+$/;
// Splits a location like "DG06-22" or "EAU:4-6-4.1" into [ward, bed].
// Because some ward codes contain hyphens themselves, it first checks
// for a known ward code (from loaded ward lists or the ward directory),
// and otherwise splits at the final hyphen.
export function splitLoc(
  s: string,
  knownCodes: string[],
): [string, string] | null {
  if (!RE_LOC.test(s)) return null;
  const u = norm(s);
  const known = knownCodes
    .filter((c) => u.startsWith(c + "-") && u.length > c.length + 1)
    .sort((a, b) => b.length - a.length)[0];
  if (known) return [known, s.slice(known.length + 1)];
  const i = s.lastIndexOf("-");
  return [s.slice(0, i), s.slice(i + 1)];
}
export const isReviewText = (t: string): boolean =>
  /Location/.test(t) && /Medication/.test(t) && /Px\s+Date/.test(t);
// Some review list PDFs print text letter-spaced ("X 0 0 8 2", "M G",
// "2 9 / 1 0 / 2 6 - 1 1 3 2"); join such text back together
const unspace = (s: string) => (/^\S( \S)+$/.test(s) ? s.replace(/ /g, "") : s);
const unspacePages = (pages: Page[]): Page[] =>
  pages.map((rows) =>
    rows.map((r) => ({
      ...r,
      parts: r.parts.map((q) => ({ ...q, s: unspace(q.s) })),
    })),
  );
// Position of a header word, which may sit inside a longer piece of
// text (e.g. "Patients Location Medication" printed as one item)
function wordAt(row: Row, re: RegExp): { q: Part; x: number } | null {
  for (const q of row.parts) {
    const m = q.s.match(re);
    if (m)
      return {
        q,
        x: q.x + (m.index as number) * (q.w ? q.w / q.s.length : 1),
      };
  }
  return null;
}

// Drug name, dose and directions from the medication text segments
function splitMed(name: string, rest: string[]) {
  const hasDose = rest.length && /^\d|^\.\d/.test(rest[0]);
  return {
    med: name.replace(/^~/, "").trim(),
    dose: hasDose ? rest[0] : "",
    directions: rest.slice(hasDose ? 1 : 0).join(" "),
  };
}
// The dose and directions columns start at the same x on every row of
// a report. Finds the two start positions shared by the most rows, or
// null if they aren't clear. Only text after a wide gap can start a
// column (starts: each row's text starts after a wide gap, not counting
// its drug name), so words inside drug names that line up from row to
// row (e.g. the same drug for several patients) aren't taken for one.
// Needed because letter-spaced PDF drug names can fill their column,
// leaving no wide gap before the dose on those rows.
function medColumns(
  medRows: [ReviewItem, Part[], number[]][],
): number[] | null {
  if (medRows.length < 3) return null;
  const counts = new Map<number, number>();
  for (const [, , starts] of medRows)
    new Set(starts.map((x) => Math.round(x / 2))).forEach((k) =>
      counts.set(k, (counts.get(k) || 0) + 1),
    );
  const top = [...counts]
    .filter(([, n]) => n >= medRows.length * 0.4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([k]) => k * 2)
    .sort((a, b) => a - b);
  return top.length === 2 ? top : null;
}

export interface ParsedReview {
  items: ReviewItem[];
  reportDate: Date | null;
  grandTotal: number | null;
  isReview: boolean;
  wards: string[];
}

// Extracts all unreviewed prescription items, the report run date/time,
// and the printed "Grand Total" (used to double-check nothing was missed).
// knownCodes are the ward codes from loaded ward lists and the directory.
export function parseReview(
  pages: Page[],
  fileName: string,
  knownCodes: string[],
): ParsedReview {
  const fileWard = (fileName.match(/^([A-Za-z0-9]+?)[ _-]*review[ _-]*list/i) ||
    [])[1];
  const out: ParsedReview = {
    items: [],
    reportDate: null,
    grandTotal: null,
    isReview: false,
    wards: [],
  };
  pages = unspacePages(pages);
  // Each item with its medication-area parts and where its dose or
  // directions text starts after a wide gap, for the column check below
  const medRows: [ReviewItem, Part[], number[]][] = [];
  for (const rows of pages) {
    let locX: number | null = null,
      medX: number | null = null,
      medEnd = Infinity;
    // Character width: points for PDFs, 1 column for text reports
    const all = rows.flatMap((r) => r.parts);
    const cw =
      all.reduce((a, q) => a + (q.w || 0), 0) /
        all.reduce((a, q) => a + q.s.length, 0) || 1;
    for (const r of rows) {
      const text = r.parts.map((q) => q.s).join(" ");
      let m: RegExpMatchArray | null;
      if (
        !out.reportDate &&
        (m = text.match(/DATE:\s*(\d{2}\/\d{2}\/\d{2,4})\s*@\s*(\d{2})(\d{2})/))
      )
        out.reportDate = parseDate(m[1], `${m[2]}:${m[3]}`);
      if ((m = text.match(/Grand\s+Total\s*=\s*(\d+)/i)))
        out.grandTotal = (out.grandTotal || 0) + Number(m[1]);
      const hLoc = wordAt(r, /\bLocation\b/);
      const hMed = wordAt(r, /\bMedication\b/);
      if (hLoc && hMed) {
        const hPts = wordAt(r, /\bPatients\b/);
        locX = Math.min(hLoc.x, hPts ? hPts.x : hLoc.x);
        const mx = hMed.x;
        medX = mx;
        // The medication column ends at the next header (Admit Date or Px Date)
        medEnd = Math.min(
          Infinity,
          ...r.parts.filter((q) => q.x > mx + 1).map((q) => q.x),
        );
        out.isReview = true;
        continue;
      }
      const px = text.match(RE_PX);
      if (!px) continue;
      const lx = locX,
        mxx = medX;
      const locPart =
        lx != null
          ? r.parts.find((q) => q.x >= lx - 2 && q.x < (mxx as number) - 1)
          : r.parts.find((q) => RE_LOC.test(q.s));
      const locText = (locPart || { s: "" }).s || "";
      const loc = splitLoc(locText, knownCodes);
      const ward = loc ? loc[0] : fileWard;
      if (!ward) continue;
      // Medication text runs from after the location (text reports don't
      // line up with the Medication header) to the end of the column. It
      // holds the drug name, dose and directions, separated by wide gaps.
      const segs: string[][] = [],
        starts: number[] = [];
      const end0 = medEnd;
      const medParts =
        mxx != null
          ? r.parts.filter(
              (q) =>
                (locPart ? q.x > locPart.x : q.x >= mxx - 2) &&
                q.x < end0 - 2 &&
                !RE_PX.test(q.s),
            )
          : [];
      if (mxx != null) {
        let end: number | null = null;
        for (const q of medParts) {
          if (end == null || q.x - end > 4 * cw) {
            if (end != null) starts.push(q.x);
            segs.push([]);
          }
          segs[segs.length - 1].push(q.s);
          end = q.x + (q.w || q.s.length * cw);
        }
      } else segs.push([text.slice(0, px.index)]);
      const [name = "", ...rest] = segs.map((s) => s.join(" ").trim());
      out.items.push({
        ward: norm(ward),
        bed: loc ? loc[1] : "",
        mrn: findMrn(r.parts.slice(0, 1).map((q) => q.s)),
        px: parseDate(px[1], `${px[2]}:${px[3]}`),
        type: px[4] || "",
        ...splitMed(name, rest),
      });
      medRows.push([out.items[out.items.length - 1], medParts, starts]);
    }
  }
  const cols = medColumns(medRows);
  if (cols)
    for (const [it, parts] of medRows) {
      const col = (q: Part) =>
        q.x < cols[0] - 2 ? 0 : q.x < cols[1] - 2 ? 1 : 2;
      const txt = (n: number) =>
        parts
          .filter((q) => col(q) === n)
          .map((q) => q.s)
          .join(" ");
      Object.assign(it, splitMed(txt(0), [txt(1), txt(2)].filter(Boolean)));
    }
  out.wards = [...new Set(out.items.map((i) => i.ward))];
  if (fileWard && !out.wards.includes(norm(fileWard)) && out.isReview)
    out.wards.push(norm(fileWard));
  return out;
}
