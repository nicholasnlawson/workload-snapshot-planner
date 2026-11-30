// =====================================================================
// CALCULATING WARD WORKLOAD STATISTICS
// =====================================================================
// For each ward, wardStats() counts:
// - Total patients on the ward ("pts").
// - Patients needing a medicines history ("hx"): those with no status
//   code or an unrecognised status code, broken down by how long ago
//   they were admitted (by default 18-24 hrs, 24-48 hrs, >48 hrs; Total
//   also includes <18 hrs).
// - Patients with each recognised status: UQ (Urgent Queries),
//   Q (Outstanding Queries), PRI (Review Incomplete, plus how many are
//   >24 hrs old), TMR (Tech Meds Rec), and PRC (Review Complete). UQ, Q
//   and TMR can also be split by the age of the status (no cut-offs by
//   default).
// - Patients whose status has not been updated for >1 week ("notRv").
// - Unreviewed prescription items from the Review List ("unrev"), plus
//   how many were prescribed >48 hrs and >7 days before the report ran.
// - Wards with "No directorate" in the Ward directory are only shown in
//   All loaded wards.
// The time cut-offs can be changed for each directorate (see settings.ts).
import {
  NO_DIRECTORATE,
  PALETTE,
  DEFAULT_STAFF_LAYOUT,
  SURGERY_DIRECTORATES,
  VALID,
  type LayoutName,
  type StaffLayout,
} from "./constants";
import { fresh } from "./reports";
import {
  BUILTIN_CUTOFFS,
  columnDefaultsFor,
  CUTOFF_KINDS,
  cutoffHrs,
  cutoffRanges,
  DEFAULT_DIRECTORATE,
  staffGridFor,
} from "./settings";
import type {
  ColumnPrefs,
  CutoffKind,
  Cutoffs,
  CutoffSet,
  DirEntry,
  StaffCell,
  StaffGrid,
  Patient,
  Review,
  ShownWard,
  State,
  Ward,
  WardEdit,
} from "./types";
import { esc, ms, partKey } from "./util";

export const hoursIn = (p: Patient, w: Ward): number | null =>
  p.admitted && !isNaN(ms(p.admitted)) && w.reportDate
    ? (ms(w.reportDate) - ms(p.admitted)) / 3600e3
    : null;

export interface StatCol {
  key: string;
  label: string;
  text: string;
  group: string;
  zero?: boolean;
  rev?: boolean;
}
// Column key of the Hx time band starting at h hours
export const hxBandKey = (h: number): string => `hx${h}`;
// Keys of the PRI, Not r/v and Unreviewed items columns: the legacy keys
// for the first ones (whatever their cut-off is, so "Columns..." choices
// carry over), then the kind and its number
const AGE_KEYS: Record<Exclude<CutoffKind, "hx">, string[]> = {
  uq: [],
  q: [],
  pri: ["pri24"],
  tmr: [],
  notRv: ["notRv"],
  unrev: ["unrev48", "unrev7"],
};
export function cutoffKey(kind: CutoffKind, set: CutoffSet, i: number): string {
  if (kind === "hx")
    return (
      hxBandKey(set.at[i]) +
      (set.unit === "days" ? "d" : "") +
      (set.style === "over" ? "o" : "")
    );
  return AGE_KEYS[kind][i] ?? `${kind}${i + 1}`;
}
// Columns of a kind that an age falls in (age in hrs for Hx, which counts
// from the cut-off on; in ms for the others, which count strictly over it)
function cutoffHits(kind: CutoffKind, set: CutoffSet, age: number): number[] {
  const scale = kind === "hx" ? 1 : 3600e3;
  const over = (i: number) =>
    kind === "hx"
      ? age >= cutoffHrs(set, i) * scale
      : age > cutoffHrs(set, i) * scale;
  const all = set.at.map((_, i) => i).filter(over);
  return set.style === "over" ? all : all.slice(-1);
}
// Defines the statistical columns shown after "Pts." in the workload table.
// Columns with the same "group" share a merged top header cell. The Hx
// time bands and the age columns follow the directorate's cut-offs.
export function statCols(c: Cutoffs = BUILTIN_CUTOFFS): StatCol[] {
  const H = "Hx.",
    R = "Review status",
    U = "Unreviewed items";
  const cols = (
    kind: CutoffKind,
    group: string,
    html: (r: string, word: string) => string,
    text: string,
    rev?: boolean,
  ): StatCol[] =>
    cutoffRanges(kind, c[kind]).map((r, i) => ({
      key: cutoffKey(kind, c[kind], i),
      label: html(r.html, r.word),
      text: `${text} ${r.text} ${r.word}`,
      group,
      ...(rev ? { rev } : {}),
    }));
  const status = (key: string): StatCol => ({
    key,
    label: key,
    text: key,
    group: R,
  });
  return [
    { key: "hx", label: "Total", text: "Hx", group: H, zero: true },
    ...cols("hx", H, (r, w) => `${r}<br>${w}`, "Hx"),
    status("UQ"),
    ...cols("uq", R, (r, w) => `UQ<br>${r} ${w}`, "UQ"),
    status("Q"),
    ...cols("q", R, (r, w) => `Q<br>${r} ${w}`, "Q"),
    status("PRI"),
    ...cols("pri", R, (r, w) => `PRI<br>${r} ${w}`, "PRI"),
    status("TMR"),
    ...cols("tmr", R, (r, w) => `TMR<br>${r} ${w}`, "TMR"),
    status("PRC"),
    ...cols("notRv", R, (r, w) => `Not r/v<br>${r} ${w}`, "Not r/v"),
    { key: "unrev", label: "Total", text: "Unreviewed", group: U, rev: true },
    ...cols("unrev", U, (r, w) => `${r}<br>${w}`, "Unreviewed", true),
  ];
}

// Statuses with time columns of their own (by the age of the status; PRC
// has none, as its initial review is done)
const STATUS_KINDS: Record<string, CutoffKind | undefined> = {
  UQ: "uq",
  Q: "q",
  PRI: "pri",
  TMR: "tmr",
};

export interface WardStats {
  pts: number;
  unknown: string[];
  noAdmit: string[];
  revMissing: boolean;
  [key: string]: number | string[] | boolean;
}
export function wardStats(
  s: State,
  w: Ward,
  c: Cutoffs = BUILTIN_CUTOFFS,
): WardStats {
  const keys = (k: CutoffKind) => c[k].at.map((_, i) => cutoffKey(k, c[k], i));
  const count = (k: CutoffKind, age: number) => {
    for (const i of cutoffHits(k, c[k], age)) st[keys(k)[i]]++;
  };
  const st: Record<string, number> & {
    unknown: string[];
    noAdmit: string[];
  } = {
    pts: w.patients.length,
    hx: 0,
    ...Object.fromEntries(
      CUTOFF_KINDS.filter((k) => k !== "unrev")
        .flatMap(keys)
        .map((k) => [k, 0]),
    ),
    unknown: [],
    noAdmit: [],
  } as never;
  VALID.forEach((c) => (st[c] = 0));
  for (const p of w.patients) {
    const code = p.status && p.status.code;
    if (!code || !VALID.includes(code)) {
      st.hx++;
      if (code) st.unknown.push(code);
      const hrs = hoursIn(p, w);
      if (hrs == null) st.noAdmit.push(p.bed);
      else count("hx", hrs);
      continue;
    }
    const status = p.status as NonNullable<Patient["status"]>;
    st[code]++;
    const age = ms(w.reportDate) - ms(status.date);
    const kind = STATUS_KINDS[code];
    if (kind) count(kind, age);
    if (w.reportDate) count("notRv", age);
  }
  const out = st as unknown as WardStats & Record<string, number>;
  const rv = combined(s).reviews.get(w.code);
  out.revMissing = !rv;
  out.unrev = 0;
  for (const k of keys("unrev")) out[k] = 0;
  if (rv)
    for (const it of rv.items) {
      out.unrev++;
      count("unrev", ms(it.rd || rv.reportDate || w.reportDate) - ms(it.px));
    }
  return out;
}

export const colColor = (c: StatCol): string =>
  c.key === "UQ" ? "color:#d5281b;" : "";

export const cellValue = (
  c: StatCol,
  s: Record<string, unknown>,
  dash: string,
): unknown =>
  c.rev && s.revMissing ? dash : c.zero ? s[c.key] : s[c.key] || "";

// =====================================================================
// COMBINED WARDS, FILTERING BY DIRECTORATE, AND ORDERING
// =====================================================================
// Some hospital wards are split across several separate EMR reports
// (for example, EAU-SR, EAU:1-3, and EAU:4-6). If their entries in the
// Ward Directory share the same "Part of" name (e.g. "EAU"), the
// functions below merge their patients and unreviewed prescriptions so
// they appear as a single combined row in the workload table.
//
// This section also works out which wards are closed (wards in the
// directory that had no patients in the loaded reports) and filters/sorts
// the ward list for whichever directorate is currently selected.
export function wardGroups(
  s: State,
): Map<string, { name: string; parts: DirEntry[] }> {
  const groups = new Map<string, { name: string; parts: DirEntry[] }>();
  for (const d of s.directory) {
    if (!d.partOf) continue;
    const k = partKey(d.partOf);
    if (!groups.has(k)) groups.set(k, { name: d.partOf, parts: [] });
    (groups.get(k) as { parts: DirEntry[] }).parts.push(d);
  }
  return groups;
}
// Code a directory ward is shown under (its combined ward, or itself)
const shownCode = (
  d: DirEntry,
  groups: Map<string, { name: string; parts: DirEntry[] }>,
) =>
  d.partOf ? (groups.get(partKey(d.partOf)) as { name: string }).name : d.ward;

// Ward lists and review lists with the parts of each combined ward merged
export function combined(s: State): {
  wards: Map<string, Ward>;
  reviews: Map<string, Review>;
} {
  const groups = wardGroups(s);
  const nameOf = new Map<string, string>();
  for (const g of groups.values())
    g.parts.forEach((d) => nameOf.set(d.ward, g.name));
  const later = (a: Date | null | undefined, b: Date | null | undefined) =>
    !a || (b && b > a) ? b : a;
  const merge = <T extends { file: string; reportDate?: Date | null }>(
    src: Map<string, T>,
    add: (c: T, x: T, code: string) => void,
  ): Map<string, T> => {
    const out = new Map<string, T>();
    for (const [code, x] of src) {
      const name = nameOf.get(code);
      if (!name) {
        out.set(code, x);
        continue;
      }
      if (!out.has(name))
        out.set(name, { code: name, parts: [], files: [] } as unknown as T);
      const c = out.get(name) as T & { parts: string[]; files: string[] };
      c.parts.push(code);
      if (!c.files.includes(x.file)) c.files.push(x.file);
      c.file = c.files.join(", ");
      c.reportDate = later(c.reportDate, x.reportDate);
      add(c, x, code);
    }
    return out;
  };
  const wards = merge(s.wards, (c, w, code) => {
    w.patients.forEach((p) => (p.part = code));
    c.patients = [...(c.patients || []), ...w.patients];
    c.reportedTotal =
      c.reportedTotal === null || w.reportedTotal == null
        ? null
        : (c.reportedTotal || 0) + w.reportedTotal;
  });
  // Patients in directory order of their part
  for (const c of wards.values())
    if (c.parts) {
      const order = (
        groups.get(partKey(c.code)) as { parts: DirEntry[] }
      ).parts.map((d) => d.ward);
      c.patients.sort(
        (a, b) =>
          order.indexOf(a.part as string) - order.indexOf(b.part as string),
      );
    }
  const reviews = merge(fresh(s, s.reviews), (c, rv) => {
    rv.items.forEach((it) => (it.rd = rv.reportDate));
    c.items = [...(c.items || []), ...rv.items];
  });
  return { wards, reviews };
}

// Directory entry for a ward code, or a made-up entry for a combined ward
// (directorate of its first part; the parts' specialties, each once)
export function dirEntry(s: State, code: string): DirEntry | undefined {
  const d = s.directory.find((d) => d.ward === code);
  if (d) return d;
  const g = wardGroups(s).get(partKey(code));
  if (!g) return undefined;
  const sp = [
    ...new Map(
      g.parts
        .filter((p) => p.specialty)
        .map((p) => [partKey(p.specialty), p.specialty]),
    ).values(),
  ];
  return {
    ward: g.name,
    display: g.name,
    specialty: sp.join(", "),
    directorate: g.parts[0].directorate,
    surgical: g.parts.some((p) => p.surgical),
    parts: g.parts,
  } as DirEntry;
}

// Directory wards (or combined wards) with no ward list data (closed
// wards print "No records found.")
function closedCodes(
  s: State,
  view: { wards: Map<string, Ward> } = combined(s),
): string[] {
  const groups = wardGroups(s);
  return [...new Set(s.directory.map((d) => shownCode(d, groups)))].filter(
    (c) => !view.wards.has(c),
  );
}

// Wards shown for the selected directorate (a directorate name, "__all"
// or "__none"), in directory order
export function visibleWards(s: State, sel: string): ShownWard[] {
  const view = combined(s);
  const groups = wardGroups(s);
  const codes = [...view.wards.keys(), ...closedCodes(s, view)];
  const order = (c: string) => {
    const i = s.directory.findIndex((d) => shownCode(d, groups) === c);
    return i < 0 ? 1e6 : i;
  };
  return codes
    .filter((c) => {
      const d = dirEntry(s, c);
      if (sel === "__all") return true;
      if (sel === "__none") return !d;
      return d && d.directorate === sel && sel !== NO_DIRECTORATE;
    })
    .sort(
      (a, b) =>
        order(a) - order(b) || a.localeCompare(b, undefined, { numeric: true }),
    )
    .map((c) => view.wards.get(c) || { code: c, closed: true as const });
}

// medBords is null until typed in, so the Boarders box shows the
// medical boarders found automatically (see boarderText)
export const editOf = (s: State, code: string): WardEdit =>
  s.edits[code] ||
  (s.edits[code] = { medBords: null, am: "", pm: "", comment: "" });

// Medical boarders: on wards ticked as surgical in the ward directory
// (once the surgeon mnemonics list is loaded), patients whose consultant
// mnemonic isn't on the list. Patients with no consultant found aren't
// counted. A combined ward is surgical if any of its parts is.
export const isSurgicalWard = (s: State, code: string): boolean =>
  !!dirEntry(s, code)?.surgical;
export const findsBoarders = (s: State, w: ShownWard): w is Ward =>
  !w.closed && s.surgMnemonics.size > 0 && isSurgicalWard(s, w.code);
export const medicalBoarders = (s: State, w: ShownWard): Patient[] =>
  findsBoarders(s, w)
    ? w.patients.filter(
        (p) => p.consultant && !s.surgMnemonics.has(p.consultant),
      )
    : [];
// Boarders box: the typed text, or else the medical boarders' beds ("?"
// for a patient who wasn't a boarder when the report was uploaded, so
// whose bed wasn't saved, e.g. after the surgeon mnemonics changed)
export const boarderText = (s: State, w: ShownWard): string =>
  editOf(s, w.code).medBords ??
  medicalBoarders(s, w)
    .map((p) => p.bed || "?")
    .join(", ");
// Number of boarders: the beds listed on wards where they are found
// automatically, otherwise the number typed in
export const boarderCount = (s: State, w: ShownWard): number => {
  if (w.closed) return 0;
  const v = boarderText(s, w);
  return findsBoarders(s, w)
    ? v.split(/[\s,;]+/).filter(Boolean).length
    : parseInt(v, 10) || 0;
};
export const boarderWidth = (v: unknown): string =>
  Math.min(30, Math.max(3, String(v).length + 1)) + "ch";

// Assigns each pharmacist name typed into the AM/PM columns a distinct
// pastel colour from PALETTE so it is easy to see at a glance which
// wards are covered by the same person.
export function pharmacistColours(
  s: State,
  wards: ShownWard[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const w of wards)
    for (const k of ["am", "pm"] as const) {
      const n = editOf(s, w.code)[k].trim().toLowerCase();
      if (n && n !== "n/a" && !map.has(n))
        map.set(n, PALETTE[map.size % PALETTE.length]);
    }
  return map;
}

// Surgery or other directorate (for column defaults)
export const layoutName = (sel: string): LayoutName =>
  SURGERY_DIRECTORATES.includes(String(sel).trim().toLowerCase())
    ? "surgery"
    : "general";
// A staffing table from the directorate settings, as a layout: each
// label as HTML (its note on a second line, in italics)
export const gridLayout = (g: StaffGrid): StaffLayout => ({
  perRow: g.perRow,
  fields: g.cells.map((c): [string | null, string] =>
    c.blank
      ? [null, ""]
      : [
          c.key as string,
          esc(c.label) +
            (c.note
              ? `<br><i style="font-weight:normal">${esc(c.note)}</i>`
              : ""),
        ],
  ),
});
// A built-in layout as a staffing table (for editing)
export const layoutGrid = (l: StaffLayout): StaffGrid => ({
  perRow: l.perRow,
  cells: l.fields.map(([key, html]): StaffCell => {
    if (!key) return { blank: true };
    const [label, ...rest] = html.split("<br>");
    const note = rest
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    return { key, label, ...(note ? { note } : {}) };
  }),
});
// The staffing table for the directorate drop-down value: its
// directorate settings (then the Default row's), else the built-in table
export const staffLayoutFor = (s: State, sel: string): StaffLayout => {
  const g = staffGridFor(s, sel);
  return g ? gridLayout(g) : DEFAULT_STAFF_LAYOUT;
};

// Column visibility (from the "Columns..." button), separately for the
// Surgery layout and the General layout. Every column is shown by
// default except "Boarders", which is shown for Surgery and wherever the
// wards shown include a surgical ward (surgical).
const colDefaults = (
  l: LayoutName,
  surgical: boolean,
): Record<string, boolean> => ({
  medBords: l === "surgery" || surgical,
});
export const shown = (
  prefs: ColumnPrefs,
  key: string,
  l: LayoutName,
  surgical = false,
): boolean => (prefs[l] || {})[key] ?? colDefaults(l, surgical)[key] ?? true;
// Whether the selected directorate's wards include a surgical ward
export const hasSurgicalWard = (s: State, sel: string): boolean =>
  visibleWards(s, sel).some((w) => isSurgicalWard(s, w.code));

// Where this computer's "Columns..." choices for a directorate are kept
// in ColumnPrefs
export const localColumnsKey = (sel: string): string => "dir:" + sel;
// Whether each column is shown for the selected directorate:
// 1. the choice made on this computer for it ("Columns..."),
// 2. its directorate settings (then the default directorate settings),
// 3. a choice made on this computer before directorate settings existed
//    (kept per staffing layout),
// 4. the built-in default.
export function columnShown(
  s: State,
  prefs: ColumnPrefs,
  sel: string,
): (key: string) => boolean {
  const local = prefs[localColumnsKey(sel)] || {};
  const shared = columnDefaultsFor(s, sel);
  const l = layoutName(sel),
    surg = hasSurgicalWard(s, sel);
  return (key) => local[key] ?? shared[key] ?? shown(prefs, key, l, surg);
}
// The built-in default for a column in a directorate (or the default
// directorate settings, "*", which cover All loaded wards)
export const builtinColumnShown = (
  s: State,
  key: string,
  directorate: string,
): boolean => {
  const sel = directorate === DEFAULT_DIRECTORATE ? "__all" : directorate;
  return shown({}, key, layoutName(sel), hasSurgicalWard(s, sel));
};

// The column chooser's groups: [heading, [[key, label], ...]]
export function colGroups(
  c: Cutoffs = BUILTIN_CUTOFFS,
): [string, [string, string][]][] {
  const sc = statCols(c);
  const plain = (s: string) => s.replace(/<br>/g, " ");
  return [
    [
      "Ward details",
      [
        ["specialty", "Specialty"],
        ["pts", "Pts."],
      ],
    ],
    ...["Hx.", "Review status", "Unreviewed items"].map(
      (g): [string, [string, string][]] => [
        g,
        sc
          .filter((c) => c.group === g)
          .map((c): [string, string] => [c.key, plain(c.label)]),
      ],
    ),
    ["Other", [["medBords", "Boarders"]]],
    [
      "Staffing (when staffing &amp; allocation is included)",
      [
        ["pharm", "Pharmacist AM / PM"],
        ["comment", "Comments"],
      ],
    ],
  ];
}

// Options for the "Directorate:" drop-down: every directorate in the
// loaded reports, then "Not in directory" and "All loaded wards" (wards
// with "No directorate" are only in All loaded wards)
export function directorateOptions(s: State): [string, string][] {
  const dirs: string[] = [];
  let unlisted = false;
  for (const code of combined(s).wards.keys()) {
    const d = dirEntry(s, code);
    if (d) {
      if (d.directorate !== NO_DIRECTORATE && !dirs.includes(d.directorate))
        dirs.push(d.directorate);
    } else unlisted = true;
  }
  dirs.sort();
  const opts: [string, string][] = dirs.map((d) => [d, d]);
  if (unlisted) opts.push(["__none", "Not in directory"]);
  opts.push(["__all", "All loaded wards"]);
  return opts;
}
