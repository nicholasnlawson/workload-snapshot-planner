// =====================================================================
// CONSTANTS AND SETTINGS
// =====================================================================
// The fixed settings used across the tool:
// - Which patient status codes count as "recognised" (anything else is
//   counted as needing a medicines history, "Hx").
// - The pastel background colours used to highlight each pharmacist's
//   allocated wards in the AM/PM columns.
// - The default staffing table fields.
import type { ListKind } from "./types";

// Recognised pharmacy review status codes printed on Ward List reports
export const VALID = ["UQ", "Q", "PRI", "TMR", "PRC"];
// Number of milliseconds in 7 days (used to spot reviews or prescriptions over 1 week old)
export const WEEK_MS = 7 * 24 * 3600 * 1000;
export const DAY_MS = 24 * 3600 * 1000;
// Pastel colours assigned automatically to pharmacist names in the AM / PM columns
export const PALETTE = [
  "#d5e8d4",
  "#fff2cc",
  "#f8d9c4",
  "#e1dcf5",
  "#dae8fc",
  "#f5d0e0",
  "#d0f0ef",
  "#e6e6e6",
  "#fde3b6",
  "#cfe2c3",
];

// Column defaults (and "Columns..." choices saved before directorate
// settings existed) are kept separately for Surgery and other directorates
export type LayoutName = "surgery" | "general";
export interface StaffLayout {
  perRow: number;
  fields: [string | null, string][];
}
// Directorates whose wards count as Surgery (column defaults, surgical wards)
export const SURGERY_DIRECTORATES = ["surgery"];
// Directorates always listed on the Directorate settings page and in the
// Ward directory's Directorate drop-down (with any others the Ward
// directory uses or the settings page creates)
export const BUILTIN_DIRECTORATES = [
  "Care of the Elderly",
  "Emergency Care",
  "Medicine",
  "Paediatrics",
  "STDH",
  "Surgery",
];
// Ward directory "No directorate" (e.g. test wards): the ward is under no
// directorate, so it is shown only in All loaded wards
export const NO_DIRECTORATE = "(none)";
// Surgical wards (where medical boarders are found) are ticked on the Ward
// directory page. A ward directory saved before that tick box existed has
// no "surgical" values: then wards in SURGERY_DIRECTORATES and the ward
// codes below count as surgical.
export const DEFAULT_SURGICAL_WARDS = ["STWARD1", "STSURGIP"];
// The staffing boxes shown above the workload table when "Include staffing
// & pharmacist allocation" is ticked, for any directorate whose directorate
// settings (and the Default row's) have no staffing table of their own.
// Other tables (e.g. Surgery's) are set in data/directorate_settings.js.
// Boxes with the same key (e.g. "coord") keep their typed text when
// switching between tables.
export const DEFAULT_STAFF_LAYOUT: StaffLayout = {
  perRow: 1,
  fields: [
    ["coord", "Coordinator:"],
    ["helpPharm", "Help Pharmacist:"],
    ["mrTechnician", "Meds Rec Technician:"],
    ["latePharm", "Late Pharmacists:"],
  ],
};

// The editable lists. Each list's data has the same shape wherever it
// is kept (a .js file in data/, or the WorkloadSnapshotConfig SharePoint
// list in the Power App):
//   WARD_DIRECTORY = { "wards": [ {ward, display, specialty, directorate, partOf?, surgical?}, ... ] };
//   SURGEON_MNEMONICS = { "surgeons": [ {name, specialty, mnemonic}, ... ] };
//   DIRECTORATE_SETTINGS = { "directorates": [ {directorate, hx?, pri?, notRv?, unrev?
//                            (each {at: [...], unit: "hrs"/"days", style: "bands"/"over"};
//                            older files: hxBands, priHrs, notRvDays, unrevHrs, unrevDays),
//                            columns?: {key: true/false},
//                            staff?: {perRow, cells: [{key, label, note?} or {blank: true}, ...]}}, ... ] };
export const LISTS: Record<
  ListKind,
  { key: string; global: string; title: string; page: string }
> = {
  dir: {
    key: "wards",
    global: "WARD_DIRECTORY",
    title: "Ward directory",
    page: "Ward directory",
  },
  surg: {
    key: "surgeons",
    global: "SURGEON_MNEMONICS",
    title: "Surgeon mnemonics list",
    page: "Surgeon mnemonics",
  },
  dset: {
    key: "directorates",
    global: "DIRECTORATE_SETTINGS",
    title: "Directorate settings",
    page: "Directorate settings",
  },
};
export const LIST_KINDS: ListKind[] = ["dir", "surg", "dset"];
// The data/ file each list's built-in copy is made from
export const DATA_FILES: Record<ListKind, string> = {
  dir: "ward_directory.js",
  surg: "surgeon_mnemonics.js",
  dset: "directorate_settings.js",
};

// Order types for EMR reports ("Copy order types" button)
export const ORDER_TYPES = ["SCH", "PRN", "ONE", "STA"];

export const PAGES = ["planner", "directory", "surgeons", "settings"];
