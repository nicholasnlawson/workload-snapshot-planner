// =====================================================================
// DIRECTORATE SETTINGS (DEFAULT COLUMNS AND TIME CUT-OFFS)
// =====================================================================
// Each directorate can have its own default columns for the workload
// table and its own time cut-offs for each kind of age column: the Hx
// time bands, UQ, Q, PRI, TMR, Not r/v and Unreviewed items (PRC has
// none: the initial review is done). Each kind has its cut-offs (one
// column each, or none for no time columns), a unit (hrs or days) and a
// style: bands
// (18, 24, 48 gives 18-24, 24-48 and >48) or "over" each cut-off (the
// counts overlap: 48 hrs and 7 days gives >48 hrs and >7 days). The entry
// for directorate "*" is the default: it is used for every directorate
// without its own entry, for any kind a directorate's entry leaves out,
// and for All loaded wards / Not in directory (whose wards can come from
// several directorates). Anything the default leaves out uses the
// built-in value, which is what the planner has always used.
import { BUILTIN_DIRECTORATES, NO_DIRECTORATE } from "./constants";
import type {
  CutoffKind,
  Cutoffs,
  CutoffSet,
  CutoffStyle,
  CutoffUnit,
  DirSettings,
  StaffCell,
  StaffGrid,
  State,
} from "./types";
import { clean, esc } from "./util";

export const DEFAULT_DIRECTORATE = "*";
// In workload table order
export const CUTOFF_KINDS: CutoffKind[] = [
  "hx",
  "uq",
  "q",
  "pri",
  "tmr",
  "notRv",
  "unrev",
];
// What each kind is called on the settings page and in messages
export const CUTOFF_NAMES: Record<CutoffKind, string> = {
  hx: "Hx time bands",
  uq: "UQ patients",
  q: "Q patients",
  pri: "PRI patients",
  tmr: "TMR patients",
  notRv: "Patients not r/v",
  unrev: "Unreviewed meds",
};
// Short names (the table's column headings)
export const CUTOFF_SHORT: Record<CutoffKind, string> = {
  hx: "Hx",
  uq: "UQ",
  q: "Q",
  pri: "PRI",
  tmr: "TMR",
  notRv: "Not r/v",
  unrev: "Unreviewed items",
};
// UQ, Q and TMR have no time columns unless a directorate gives them some
export const BUILTIN_CUTOFFS: Cutoffs = {
  hx: { at: [18, 24, 48], unit: "hrs", style: "bands" },
  uq: { at: [], unit: "hrs", style: "bands" },
  q: { at: [], unit: "hrs", style: "bands" },
  pri: { at: [24], unit: "hrs", style: "bands" },
  tmr: { at: [], unit: "hrs", style: "bands" },
  notRv: { at: [7], unit: "days", style: "bands" },
  // 168 hrs is shown as 7 days
  unrev: { at: [48, 168], unit: "hrs", style: "over" },
};
export const MAX_CUTOFFS = 8;
export const CUTOFF_UNITS: CutoffUnit[] = ["hrs", "days"];
export const CUTOFF_STYLES: [CutoffStyle, string][] = [
  ["bands", "Bands (each column up to the next cut-off)"],
  ["over", "Over each cut-off (counts overlap)"],
];

const isWhole = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 9999;
const obj = (x: unknown) =>
  (x && typeof x === "object" && !Array.isArray(x) ? x : {}) as Record<
    string,
    unknown
  >;

// Problem with a list of cut-offs, or "" if it can be used (none is
// allowed: no time columns; an Hx band may start at 0 hrs; the other
// kinds count ages over the cut-off)
export function cutoffsProblem(kind: CutoffKind, b: unknown): string {
  if (!Array.isArray(b)) return "give a list of numbers";
  if (b.length > MAX_CUTOFFS) return `give at most ${MAX_CUTOFFS} numbers`;
  if (!b.every(isWhole)) return "use whole numbers";
  if (kind !== "hx" && b.includes(0)) return "use whole numbers above 0";
  if (b.some((h, i) => i && h <= b[i - 1]))
    return "put the numbers in increasing order, each once";
  return "";
}
// Problem with a kind's cut-offs, unit and style, or "" if it can be used
export function cutoffSetProblem(kind: CutoffKind, x: unknown): string {
  const r = obj(x);
  if (!CUTOFF_UNITS.includes(r.unit as CutoffUnit))
    return 'the unit must be "hrs" or "days"';
  if (!CUTOFF_STYLES.some(([v]) => v === r.style))
    return 'the style must be "bands" or "over"';
  return cutoffsProblem(kind, r.at);
}
const copySet = (x: CutoffSet): CutoffSet => ({
  at: [...x.at],
  unit: x.unit,
  style: x.style,
});

// Hours of a kind's i-th cut-off
export const cutoffHrs = (set: CutoffSet, i: number): number =>
  set.at[i] * (set.unit === "days" ? 24 : 1);

// How cut-offs are shown: hours that are whole days of 7 days or more
// are shown in days, and Not r/v days that are whole weeks in weeks (so
// the built-in values read 48 hrs, 7 days and 1 week)
function shownAs(kind: CutoffKind, set: CutoffSet, vals: number[]) {
  let unit: string = set.unit;
  if (unit === "hrs" && vals.every((v) => v >= 168 && v % 24 === 0)) {
    vals = vals.map((v) => v / 24);
    unit = "days";
  }
  if (unit === "days" && kind === "notRv" && vals.every((v) => v % 7 === 0)) {
    vals = vals.map((v) => v / 7);
    unit = "weeks";
  }
  const one = vals[vals.length - 1] === 1;
  const word =
    unit === "hrs"
      ? "hrs"
      : unit === "days"
        ? one
          ? "day"
          : "days"
        : one
          ? "week"
          : "weeks";
  return { vals, word };
}
// Each column's range: html "18&ndash;24" / "&gt;48", text "18-24" / ">48",
// and its unit ("hrs", "days", "week", ...)
export function cutoffRanges(
  kind: CutoffKind,
  set: CutoffSet,
): { html: string; text: string; word: string }[] {
  return set.at.map((a, i) => {
    const b = set.style === "bands" ? set.at[i + 1] : undefined;
    const { vals, word } = shownAs(kind, set, b === undefined ? [a] : [a, b]);
    return b === undefined
      ? { html: `&gt;${vals[0]}`, text: `>${vals[0]}`, word }
      : {
          html: `${vals[0]}&ndash;${vals[1]}`,
          text: `${vals[0]}-${vals[1]}`,
          word,
        };
  });
}
// "over" the i-th cut-off, e.g. "48 hrs" or "1 week"
export function cutoffText(kind: CutoffKind, set: CutoffSet, i = 0): string {
  const { vals, word } = shownAs(kind, set, [set.at[i]]);
  return `${vals[0]} ${word}`;
}
// A kind's columns in words, e.g. "18-24 hrs, 24-48 hrs, >48 hrs" ("no
// cut-offs" when it has none)
export const describeCutoffs = (kind: CutoffKind, set: CutoffSet): string =>
  set.at.length
    ? cutoffRanges(kind, set)
        .map((r) => `${r.text} ${r.word}`)
        .join(", ")
    : "no cut-offs";

// Staffing table limits
export const MAX_STAFF_PER_ROW = 4;
export const MAX_STAFF_CELLS = 40;
const KEY_RE = /^[A-Za-z0-9:_-]+$/;
// Problem with a staffing table, or "" if it can be used
export function staffProblem(g: unknown): string {
  const grid = (g && typeof g === "object" ? g : {}) as Partial<StaffGrid>;
  const n = grid.perRow;
  if (!isWhole(n) || n < 1 || n > MAX_STAFF_PER_ROW)
    return `boxes per row must be 1 to ${MAX_STAFF_PER_ROW}`;
  const cells = grid.cells;
  if (!Array.isArray(cells) || !cells.length) return "it has no boxes";
  if (cells.length > MAX_STAFF_CELLS)
    return `it has more than ${MAX_STAFF_CELLS} cells`;
  const keys = new Set<string>();
  for (const c of cells as StaffCell[]) {
    if (c && c.blank === true) continue;
    if (!c || !clean(c.label)) return "a box has no label";
    if (typeof c.key !== "string" || !KEY_RE.test(c.key))
      return `box "${clean(c.label)}" has no usable key`;
    if (keys.has(c.key)) return `two boxes are both "${c.key}"`;
    keys.add(c.key);
  }
  if ((cells as StaffCell[]).every((c) => c.blank)) return "it has no boxes";
  return "";
}
// Just the parts of each cell that are used
export const cleanStaff = (g: StaffGrid): StaffGrid => ({
  perRow: g.perRow,
  cells: g.cells.map((c) =>
    c.blank
      ? { blank: true }
      : {
          key: c.key,
          label: clean(c.label),
          ...(clean(c.note) ? { note: clean(c.note) } : {}),
        },
  ),
});
// Key for a new box: from its label, so boxes with the same label in
// different directorates share their typed text
export const staffKeyFor = (label: string): string =>
  "box:" +
  (clean(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "box");

// The selected directorate's own staffing table, else the Default
// row's (undefined: the built-in table)
export function staffGridFor(s: State, sel: string): StaffGrid | undefined {
  const { def, own } = entries(s, sel);
  return own?.staff ?? def?.staff;
}

// "18, 24, 48" (commas or spaces) as numbers; null if any part isn't a
// whole number
export function parseBands(text: unknown): number[] | null {
  const parts = clean(text)
    .split(/[\s,;]+/)
    .filter(Boolean);
  return parts.every((p) => /^\d+$/.test(p)) ? parts.map(Number) : null;
}

// Files saved before each kind had its own cut-offs, unit and style:
// hxBands (hrs, bands), priHrs (hrs), notRvDays (days) and the two
// Unreviewed items cut-offs unrevHrs and unrevDays, read as one "over"
// set in hours (a directorate giving only one of them takes the other
// from the Default row, then the built-in value)
const LEGACY_SINGLE: [string, CutoffKind, CutoffUnit][] = [
  ["priHrs", "pri", "hrs"],
  ["notRvDays", "notRv", "days"],
];
const legacyOk = (n: unknown): n is number => isWhole(n) && n > 0;

// Reads the directorate settings list into the planner. Values that
// can't be used are left out (so the default is used instead) and
// listed in dsetProblems.
export function setDirSettings(
  s: State,
  list: unknown[] | null | undefined,
  label: string | null,
): void {
  const problems: string[] = [];
  const seen = new Set<string>();
  const def = obj(
    (list || []).find((x) => clean(obj(x).directorate) === DEFAULT_DIRECTORATE),
  );
  const defUnrev = [
    legacyOk(def.unrevHrs) ? def.unrevHrs : 48,
    (legacyOk(def.unrevDays) ? def.unrevDays : 7) * 24,
  ];
  s.dirSettings = (list || []).flatMap((x) => {
    const r = obj(x);
    const directorate = clean(r.directorate);
    const key = directorate.toLowerCase();
    if (!directorate || seen.has(key)) return [];
    seen.add(key);
    const name = directorate === DEFAULT_DIRECTORATE ? "Default" : directorate;
    const out: DirSettings = { directorate };
    if (r.hxBands !== undefined) {
      const p = cutoffsProblem("hx", r.hxBands);
      if (p)
        problems.push(
          `${name}: Hx time bands ${JSON.stringify(r.hxBands)} not understood (${p}), so ignored.`,
        );
      else
        out.hx = {
          at: [...(r.hxBands as number[])],
          unit: "hrs",
          style: "bands",
        };
    }
    for (const [f, kind, unit] of LEGACY_SINGLE) {
      if (r[f] === undefined) continue;
      if (!legacyOk(r[f]))
        problems.push(
          `${name}: ${f} ${JSON.stringify(r[f])} not understood, so ignored.`,
        );
      else out[kind] = { at: [r[f] as number], unit, style: "bands" };
    }
    const unrev = (["unrevHrs", "unrevDays"] as const).map((f, i) => {
      if (r[f] === undefined) return undefined;
      if (legacyOk(r[f])) return (r[f] as number) * (i ? 24 : 1);
      problems.push(
        `${name}: ${f} ${JSON.stringify(r[f])} not understood, so ignored.`,
      );
      return undefined;
    });
    if (unrev.some((v) => v !== undefined))
      out.unrev = {
        at: [
          ...new Set(
            unrev
              .map(
                (v, i) =>
                  v ??
                  (directorate === DEFAULT_DIRECTORATE ? [48, 168] : defUnrev)[
                    i
                  ],
              )
              .sort((a, b) => a - b),
          ),
        ],
        unit: "hrs",
        style: "over",
      };
    for (const kind of CUTOFF_KINDS) {
      if (r[kind] === undefined) continue;
      const p = cutoffSetProblem(kind, r[kind]);
      if (p)
        problems.push(
          `${name}: ${CUTOFF_NAMES[kind]} ${JSON.stringify(r[kind])} not understood (${p}), so ignored.`,
        );
      else out[kind] = copySet(r[kind] as CutoffSet);
    }
    if (r.staff !== undefined) {
      const p = staffProblem(r.staff);
      if (p)
        problems.push(
          `${name}: staffing table not understood (${p}), so ignored.`,
        );
      else out.staff = cleanStaff(r.staff as StaffGrid);
    }
    if (r.columns && typeof r.columns === "object" && !Array.isArray(r.columns))
      out.columns = Object.fromEntries(
        Object.entries(r.columns).filter(([, v]) => typeof v === "boolean"),
      );
    return [out];
  });
  s.dsetProblems = problems;
  s.dsetFile = label;
}

// Whether a settings entry sets anything (cut-offs, columns or staffing)
export const hasOwnSettings = (d: Partial<DirSettings>): boolean =>
  CUTOFF_KINDS.some((k) => d[k]) || !!d.columns || !!d.staff;

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
// Every directorate the planner knows: the built-in ones, those the Ward
// directory uses, those with directorate settings, and any extra names
// (e.g. unsaved ones), each once, A-Z
export function knownDirectorates(s: State, extra: string[] = []): string[] {
  const out: string[] = [];
  for (const n of [
    ...BUILTIN_DIRECTORATES,
    ...s.directory.map((d) => d.directorate),
    ...s.dirSettings.map((d) => d.directorate),
    ...extra,
  ].map(clean))
    if (
      n &&
      n !== DEFAULT_DIRECTORATE &&
      n !== NO_DIRECTORATE &&
      !out.some((o) => sameName(o, n))
    )
      out.push(n);
  return out.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
}

const entryFor = (s: State, directorate: string) =>
  s.dirSettings.find((d) => sameName(d.directorate, directorate));
// The default entry, and the selected directorate's own entry (none for
// All loaded wards / Not in directory)
function entries(s: State, sel: string) {
  const own =
    sel === "__all" || sel === "__none" || sel === DEFAULT_DIRECTORATE
      ? undefined
      : entryFor(s, sel);
  return { def: entryFor(s, DEFAULT_DIRECTORATE), own };
}

// Cut-offs given by a directorate's entry, then the default entry, then
// built in
export const mergedCutoffs = (
  own: Partial<Cutoffs> | undefined,
  def: Partial<Cutoffs> | undefined,
): Cutoffs =>
  Object.fromEntries(
    CUTOFF_KINDS.map((k) => [
      k,
      copySet(own?.[k] ?? def?.[k] ?? BUILTIN_CUTOFFS[k]),
    ]),
  ) as Cutoffs;
// Time cut-offs for the directorate drop-down value
export function cutoffsFor(s: State, sel: string): Cutoffs {
  const { def, own } = entries(s, sel);
  return mergedCutoffs(own, def);
}

// Sentence (HTML) under the table's key when the selected directorate's
// cut-offs aren't the built-in ones described there ("" otherwise)
export function cutoffNote(s: State, sel: string): string {
  const c = cutoffsFor(s, sel);
  if (JSON.stringify(c) === JSON.stringify(BUILTIN_CUTOFFS)) return "";
  return (
    `<b>Time cut-offs here</b> (set on the Directorate settings page): ` +
    CUTOFF_KINDS.map(
      (k) => `${CUTOFF_SHORT[k]} ${esc(describeCutoffs(k, c[k]))}`,
    ).join("; ") +
    "."
  );
}

// Columns shown or hidden for everyone in the directorate (its own
// choices, then the default's); columns not listed use the built-in
// defaults
export function columnDefaultsFor(
  s: State,
  sel: string,
): Record<string, boolean> {
  const { def, own } = entries(s, sel);
  return { ...def?.columns, ...own?.columns };
}
