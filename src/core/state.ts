import { DEFAULT_STAFF_LAYOUT } from "./constants";
import type { State } from "./types";

// Central store of everything currently loaded or typed into the page:
// - wards / reviews: patient lists and unreviewed prescription lists read from reports
// - directory / surgeons / dirSettings: the editable lists
// - files / warnings: list of loaded report files and any check messages to display
// - edits / staff: numbers and names typed by hand into the table's white boxes
export function createState(): State {
  return {
    wards: new Map(),
    reviews: new Map(),
    directory: [],
    dirFile: null,
    surgeons: [],
    surgMnemonics: new Set(),
    surgFile: null,
    dirSettings: [],
    dsetFile: null,
    hxWards: new Map(),
    files: [],
    warnings: [],
    problems: [],
    notUsed: [],
    edits: {},
    noRecords: 0,
    hxNoRecords: 0,
    staff: Object.fromEntries(
      DEFAULT_STAFF_LAYOUT.fields.filter((f) => f[0]).map((f) => [f[0], "n/a"]),
    ),
  };
}

// Forgets the loaded reports (the lists and typed-in boxes are kept)
export function resetReports(s: State, problems: string[] = []): void {
  Object.assign(s, {
    wards: new Map(),
    reviews: new Map(),
    hxWards: new Map(),
    files: [],
    warnings: [],
    problems,
    notUsed: [],
    noRecords: 0,
    hxNoRecords: 0,
  });
}
