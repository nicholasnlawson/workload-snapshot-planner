// =====================================================================
// WARD DIRECTORY AND LIST EDITORS (THE DATA SIDE)
// =====================================================================
// Each editor works on a temporary copy ("drafts") of the list so staff
// can add, edit, reorder, or delete rows freely without affecting the
// planner until they click "Save". validateDraft() checks the draft
// before saving (for example, checking for blank or duplicate names,
// spaces in ward codes, or invalid exception values) and returns the
// cleaned list, or the rows with problems.
import { BUILTIN_DIRECTORATES } from "./constants";
import {
  BUILTIN_CUTOFFS,
  cleanStaff,
  CUTOFF_KINDS,
  CUTOFF_NAMES,
  cutoffSetProblem,
  DEFAULT_DIRECTORATE,
  describeCutoffs,
  hasOwnSettings,
  knownDirectorates,
  mergedCutoffs,
  staffProblem,
} from "./settings";
import type {
  CutoffKind,
  Cutoffs,
  CutoffSet,
  DirSettings,
  ListKind,
  StaffGrid,
  State,
} from "./types";
import { clean, norm, partKey } from "./util";

export interface EditorConfig {
  label: string;
  page: string;
  // [field, heading, wraps onto more lines (or "check": a tick box,
  // "cols": a button choosing the default columns, "staff": a button
  // laying out the staffing table, "cut": a kind's time cut-offs,
  // "select": a drop-down)]
  fields: [
    string,
    string,
    (boolean | "check" | "cols" | "staff" | "cut" | "select")?,
  ][];
  ordered?: boolean;
  // id of the search box
  search?: string;
  // Field suggestions: field -> datalist id
  lists?: Record<string, string>;
  // Hover text on column headings: field -> text
  tips?: Record<string, string>;
  sortable?: boolean;
}

export const ED: Record<ListKind, EditorConfig> = {
  dir: {
    label: "ward",
    page: "directory",
    fields: [
      ["ward", "Ward code"],
      ["display", "Display name"],
      ["specialty", "Specialty"],
      ["directorate", "Directorate", "select"],
      ["partOf", "Part of (combined ward)"],
      ["surgical", "Surgical ward", "check"],
    ],
    ordered: true,
    lists: { partOf: "dirParts" },
  },
  surg: {
    label: "surgeon",
    page: "surgeons",
    fields: [
      ["name", "Surgeon"],
      ["specialty", "Specialty"],
      ["mnemonic", "Mnemonic"],
    ],
    search: "surgSearch",
    lists: { specialty: "surgSpecialties" },
    sortable: true,
  },
  dset: {
    label: "directorate",
    page: "settings",
    fields: [
      ["directorate", "Directorate"],
      ...CUTOFF_KINDS.map((k): [string, string, "cut"] => [
        k,
        CUTOFF_NAMES[k],
        "cut",
      ]),
      ["columns", "Default columns", "cols"],
      ["staff", "Staffing table", "staff"],
    ],
    tips: {
      hx: "Patients needing a history: the time since admission at which each Hx column starts",
      uq: "Patients with status UQ, by how long ago the status was last updated (no time columns unless cut-offs are given)",
      q: "Patients with status Q, by how long ago the status was last updated (no time columns unless cut-offs are given)",
      pri: "Patients with status PRI, by how long ago the status was last updated (PRI >24 hrs column)",
      tmr: "Patients with status TMR, by how long ago the status was last updated (no time columns unless cut-offs are given)",
      notRv:
        "Patients by how long ago their status was last reviewed (Not r/v >1 week column)",
      unrev:
        "Unreviewed medicines (review list items), by how long before the review list was run they were prescribed (Unreviewed items >48 hrs and >7 days columns)",
      columns: "The workload table columns everyone sees by default",
      staff:
        "The boxes shown above the workload table when 'Include staffing & pharmacist allocation' is ticked, and where each goes",
    },
  },
};

// A row of an editor table (all fields as typed)
export interface DraftRow {
  [field: string]: unknown;
  _new?: boolean;
  // The directorate settings' default row (can't be renamed or deleted)
  _fixed?: boolean;
  // A directorate settings row for a built-in directorate or one the Ward
  // directory uses: always listed, so not saved unless it sets something
  _listed?: boolean;
}

// A directorate settings row's own cut-off sets (a kind it leaves out uses
// the Default row's)
const ownCutoffs = (r: DraftRow | undefined): Partial<Cutoffs> =>
  Object.fromEntries(
    CUTOFF_KINDS.filter((k) => r?.[k]).map((k) => [k, r?.[k]]),
  ) as Partial<Cutoffs>;
// The cut-offs a directorate settings row gives (then the Default row's,
// then built in)
export const draftCutoffs = (
  row: DraftRow,
  defaultRow: DraftRow | undefined,
): Cutoffs => mergedCutoffs(ownCutoffs(row), ownCutoffs(defaultRow));

// A kind's cut-offs in words with their style, e.g. "18-24 hrs, 24-48 hrs,
// >48 hrs (bands)", or "no cut-offs"
export const cutoffSummary = (kind: CutoffKind, set: CutoffSet): string =>
  set.at.length
    ? `${describeCutoffs(kind, set)} (${set.style === "bands" ? "bands" : "over each"})`
    : describeCutoffs(kind, set);
// Summaries of a row's default columns and staffing table
export function columnsSummary(c: unknown, fixed?: boolean): string {
  if (!c || typeof c !== "object")
    return fixed ? "Built-in" : "Same as Default";
  const hidden = Object.values(c).filter((v) => !v).length;
  return hidden ? `Chosen (${hidden} hidden)` : "Chosen (all shown)";
}
export function staffSummary(g: unknown, fixed?: boolean): string {
  if (!g || typeof g !== "object")
    return fixed ? "Built-in" : "Same as Default";
  const grid = g as StaffGrid;
  const n = grid.cells.filter((c) => !c.blank).length;
  return `${n} box${n === 1 ? "" : "es"}, ${grid.perRow} per row`;
}

// What saving the directorate settings (after: the cleaned list) changes,
// directorate by directorate
// (Default first), for the "Save" check: each changed setting as "old ->
// new", and the time cut-off column headings it gives
export function dsetChanges(
  s: State,
  after: Record<string, unknown>[],
): { directorate: string; lines: string[]; headings: string }[] {
  const before = s.dirSettings;
  // Listed anyway (built in or in the Ward directory), so never new
  const listed = new Set(
    [...BUILTIN_DIRECTORATES, ...s.directory.map((d) => d.directorate)].map(
      (n) => clean(n).toLowerCase(),
    ),
  );
  const find = (list: Partial<DirSettings>[], n: string) =>
    list.find((d) => clean(d.directorate).toLowerCase() === n.toLowerCase());
  const names = [
    ...new Map(
      [...before, ...(after as Partial<DirSettings>[])].map((d) => [
        clean(d.directorate).toLowerCase(),
        clean(d.directorate),
      ]),
    ).values(),
  ].sort(
    (a, b) =>
      Number(b === DEFAULT_DIRECTORATE) - Number(a === DEFAULT_DIRECTORATE) ||
      a.localeCompare(b, "en", { sensitivity: "base" }),
  );
  const defAfter = find(after as Partial<DirSettings>[], DEFAULT_DIRECTORATE);
  return names.flatMap((n) => {
    const fixed = n === DEFAULT_DIRECTORATE;
    const b = find(before, n),
      a = find(after as Partial<DirSettings>[], n);
    const lines: string[] = [];
    if (!b && a && !fixed && !listed.has(n.toLowerCase()))
      lines.push("New directorate.");
    if (b && !a && !fixed && hasOwnSettings(b))
      lines.push("Its own settings are removed (it uses the Default row's).");
    const same = (x: unknown, y: unknown) =>
      JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
    const set = (d: Partial<DirSettings> | undefined, k: CutoffKind) =>
      d?.[k]
        ? cutoffSummary(k, d[k] as CutoffSet)
        : fixed
          ? `built-in: ${cutoffSummary(k, BUILTIN_CUTOFFS[k])}`
          : "same as Default";
    let cutChanged = false;
    for (const k of CUTOFF_KINDS)
      if (!same(b?.[k], a?.[k])) {
        cutChanged = true;
        lines.push(`${CUTOFF_NAMES[k]}: ${set(b, k)} → ${set(a, k)}`);
      }
    if (!same(b?.columns, a?.columns))
      lines.push(
        `Default columns: ${columnsSummary(b?.columns, fixed)} → ${columnsSummary(a?.columns, fixed)}`,
      );
    if (!same(b?.staff, a?.staff))
      lines.push(
        `Staffing table: ${staffSummary(b?.staff, fixed)} → ${staffSummary(a?.staff, fixed)}`,
      );
    if (!lines.length) return [];
    const c = mergedCutoffs(a, fixed ? undefined : defAfter);
    return [
      {
        directorate: fixed ? "Default" : n,
        lines,
        headings: cutChanged
          ? CUTOFF_KINDS.map(
              (k) => `${CUTOFF_NAMES[k]}: ${describeCutoffs(k, c[k])}`,
            ).join("; ")
          : "",
      },
    ];
  });
}

// Names sort without their title (Mr, Mr., Miss / Mrs, Dr, ...)
const RE_TITLE =
  /^(?:(?:mr|mrs|miss|ms|mx|dr|prof|professor|sir|dame|lady)\.?\s*(?:\/\s*)?)+/i;
const sortKey = (f: string, v: unknown) =>
  f === "name" ? clean(v).replace(RE_TITLE, "") : clean(v);
// Column sort chosen by clicking a heading on the Surgeon mnemonics
// page ({ f, desc }); the display order only, not saved
export function applySort(
  rows: DraftRow[],
  sort: { f: string; desc: boolean } | null,
): void {
  if (!sort) return;
  rows.sort(
    (a, b) =>
      (sort.desc ? -1 : 1) *
      sortKey(sort.f, a[sort.f]).localeCompare(
        sortKey(sort.f, b[sort.f]),
        "en",
        {
          sensitivity: "base",
        },
      ),
  );
}

// A fresh draft of a list, from what the planner has loaded
export function draftOf(s: State, kind: ListKind): DraftRow[] {
  if (kind === "dset") {
    const entry = (n: string) =>
      s.dirSettings.find(
        (d) => d.directorate.toLowerCase() === n.toLowerCase(),
      );
    const row = (d: DirSettings | undefined, n: string): DraftRow => ({
      directorate: n,
      ...Object.fromEntries(
        CUTOFF_KINDS.filter((k) => d?.[k]).map((k) => [
          k,
          { ...(d?.[k] as CutoffSet), at: [...(d?.[k] as CutoffSet).at] },
        ]),
      ),
      columns: d?.columns ? { ...d.columns } : undefined,
      staff: d?.staff ? cleanStaff(d.staff) : undefined,
    });
    const listed = new Set(
      [...BUILTIN_DIRECTORATES, ...s.directory.map((d) => d.directorate)].map(
        (n) => clean(n).toLowerCase(),
      ),
    );
    return [
      {
        ...row(entry(DEFAULT_DIRECTORATE), DEFAULT_DIRECTORATE),
        _fixed: true,
      },
      ...knownDirectorates(s).map((n) => ({
        ...row(entry(n), n),
        ...(listed.has(n.toLowerCase()) ? { _listed: true } : {}),
      })),
    ];
  }
  return kind === "dir"
    ? s.directory.map((d) => ({ ...d }))
    : s.surgeons.map((r) => ({ ...r }));
}

// Check the draft; returns the cleaned list, or the problems found.
// dirDraft is the ward directory draft (Part of names mustn't be ward codes).
export function validateDraft(
  kind: ListKind,
  rows: DraftRow[],
  dirDraft: DraftRow[],
): { items: Record<string, unknown>[]; errors: string[]; bad: Set<number> } {
  const errors: string[] = [],
    bad = new Set<number>(),
    seen = new Map<string, number>(),
    items: Record<string, unknown>[] = [];
  const codes = new Set(dirDraft.map((r) => norm(r.ward)));
  rows.forEach((r, i) => {
    const fail = (msg: string) => {
      errors.push(`Row ${i + 1}: ${msg}`);
      bad.add(i);
    };
    if (ED[kind].fields.every(([f, , t]) => t === "check" || !clean(r[f])))
      return;
    let item: Record<string, unknown>, key: string;
    if (kind === "dir") {
      item = {
        ward: norm(r.ward),
        display: clean(r.display) || norm(r.ward),
        specialty: clean(r.specialty),
        directorate: clean(r.directorate) || "Unassigned",
      };
      const partOf = clean(r.partOf);
      if (partOf) item.partOf = partOf;
      item.surgical = r.surgical === true;
      key = item.ward as string;
      if (!key) return fail("the ward code is missing.");
      if (/\s/.test(key)) return fail(`ward code "${key}" contains a space.`);
      if (partOf && codes.has(partKey(partOf)))
        return fail(
          `"Part of" name "${partOf}" is the same as a ward code; use a different name.`,
        );
    } else if (kind === "surg") {
      // The same mnemonic may be listed under more than one name
      item = {
        name: clean(r.name),
        specialty: clean(r.specialty),
        mnemonic: norm(r.mnemonic),
      };
      if (!item.name) return fail("the surgeon's name is missing.");
      if (!item.mnemonic) return fail("the mnemonic is missing.");
      if (/\s/.test(item.mnemonic as string))
        return fail(`mnemonic "${item.mnemonic}" contains a space.`);
      key = `${(item.name as string).toLowerCase()}|${item.mnemonic}`;
    } else {
      const directorate = r._fixed ? DEFAULT_DIRECTORATE : clean(r.directorate);
      if (!directorate) return fail("the directorate is missing.");
      if (!r._fixed && directorate === DEFAULT_DIRECTORATE)
        return fail(
          `"${DEFAULT_DIRECTORATE}" is the default row's name; use the directorate's name.`,
        );
      item = { directorate };
      for (const k of CUTOFF_KINDS) {
        if (!r[k]) continue;
        const p = cutoffSetProblem(k, r[k]);
        if (p) return fail(`${CUTOFF_NAMES[k]}: ${p}.`);
        const set = r[k] as CutoffSet;
        item[k] = { at: [...set.at], unit: set.unit, style: set.style };
      }
      if (r.columns && typeof r.columns === "object")
        item.columns = { ...(r.columns as Record<string, boolean>) };
      if (r.staff && typeof r.staff === "object") {
        const p = staffProblem(r.staff);
        if (p) return fail(`staffing table: ${p}.`);
        item.staff = cleanStaff(r.staff as StaffGrid);
      }
      key = directorate.toLowerCase();
      // A directorate that is listed anyway needs no row of its own
      if (
        !r._fixed &&
        !hasOwnSettings(item) &&
        (r._listed ||
          BUILTIN_DIRECTORATES.some((n) => n.toLowerCase() === key) ||
          dirDraft.some((d) => clean(d.directorate).toLowerCase() === key))
      ) {
        if (seen.has(key))
          return fail(
            `"${directorate}" is already on row ${(seen.get(key) as number) + 1}.`,
          );
        seen.set(key, i);
        return;
      }
    }
    if (seen.has(key))
      return fail(
        `"${kind === "dir" ? key : kind === "surg" ? `${item.name} (${item.mnemonic})` : item.directorate}" is already on row ${(seen.get(key) as number) + 1}.`,
      );
    seen.set(key, i);
    items.push(item);
  });
  const az = (a: unknown, b: unknown) =>
    String(a).localeCompare(String(b), "en", { sensitivity: "base" });
  const isDefault = (r: Record<string, unknown>) =>
    Number(r.directorate === DEFAULT_DIRECTORATE);
  if (kind === "surg")
    items.sort((a, b) => az(a.specialty, b.specialty) || az(a.name, b.name));
  else if (kind === "dset")
    items.sort(
      (a, b) => isDefault(b) - isDefault(a) || az(a.directorate, b.directorate),
    );
  return { items, errors, bad };
}
