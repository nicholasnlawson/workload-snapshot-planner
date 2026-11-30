// Shapes of the data the planner works with. Everything here is plain data:
// the report parsers produce it, snapshots save and restore it, the editors
// change the lists, and the table builders read it.

// The editable lists, by their short name (dset: directorate settings)
export type ListKind = "dir" | "surg" | "dset";

// A pharmacy status line printed under a patient on a Ward List
export interface PatientStatus {
  code: string;
  date: Date;
  comment: string;
}

// A patient as read from a ward list, or restored from a snapshot (which
// keeps the bed of medical boarders only, and no status comment)
export interface Patient {
  bed: string;
  status: PatientStatus | null;
  admitDate: string;
  admitTime: string | null;
  consultant: string;
  admitted?: Date;
  // Code of the ward list it came from, when wards are combined
  part?: string;
}

// One ward read from a Ward List report
export interface Ward {
  code: string;
  patients: Patient[];
  reportedTotal: number | null;
  file: string;
  withHx: boolean;
  reportDate?: Date | null;
  // Set on a combined ward (several directory wards shown as one)
  parts?: string[];
  files?: string[];
  closed?: undefined;
}

// A directory ward with no ward list data
export interface ClosedWard {
  code: string;
  closed: true;
}

export type ShownWard = Ward | ClosedWard;

// One unreviewed prescription from a Review List report
export interface ReviewItem {
  ward: string;
  bed: string;
  mrn: string;
  px: Date;
  type: string;
  med: string;
  dose: string;
  directions: string;
  // Report date of the review list it came from (set when combining)
  rd?: Date | null;
}

export interface Review {
  items: ReviewItem[];
  reportDate: Date | null;
  file: string;
  parts?: string[];
  files?: string[];
  code?: string;
}

export interface DirEntry {
  ward: string;
  display: string;
  specialty: string;
  directorate: string;
  partOf: string;
  // Medical boarders are found on this ward (Surgical ward ticked)
  surgical: boolean;
  // Set on the made-up entry of a combined ward
  parts?: DirEntry[];
}

export interface Surgeon {
  name: string;
  specialty: string;
  mnemonic: string;
}

// The time cut-offs of one kind of workload table column: Hx (hours
// since admission), UQ, Q, PRI and TMR (hours since the status was set),
// Not r/v (days since the status was reviewed) or Unreviewed items (age
// of the prescription)
export type CutoffKind = "hx" | "uq" | "q" | "pri" | "tmr" | "notRv" | "unrev";
// "bands": each cut-off starts a column that ends at the next one (18, 24,
// 48 gives 18-24, 24-48 and >48); "over": each cut-off is its own "over"
// column, so the counts overlap (48 hrs, 7 days gives >48 hrs and >7 days)
export type CutoffStyle = "bands" | "over";
export type CutoffUnit = "hrs" | "days";
export interface CutoffSet {
  // The cut-offs, in increasing order (one column each; none: no time
  // columns for the kind)
  at: number[];
  unit: CutoffUnit;
  style: CutoffStyle;
}
// Time cut-offs used by the workload table's columns
export type Cutoffs = Record<CutoffKind, CutoffSet>;

// A directorate's saved settings (directorate "*" is the default used
// for every directorate without its own entry, and for All loaded wards).
// Cut-offs not given come from the default entry, then the built-in ones;
// columns not given come from the default entry, then the built-in ones.
export interface DirSettings extends Partial<Cutoffs> {
  directorate: string;
  columns?: Record<string, boolean>;
  staff?: StaffGrid;
}

// One cell of the staffing table: a labelled box (key: where its typed
// text is kept, shared by every directorate's box with the same key), or
// a grey blank cell
export interface StaffCell {
  key?: string;
  label?: string;
  // Second line under the label, in italics
  note?: string;
  blank?: boolean;
}
// The staffing table shown above the workload table ("Include staffing &
// pharmacist allocation"): its cells, filled in row by row, perRow
// label/box pairs to a row
export interface StaffGrid {
  perRow: number;
  cells: StaffCell[];
}

// A report file just read on this computer: the text of a ward list, or the
// rows of a review list. It is never saved: only its snapshot is.
export interface ReportDoc {
  name: string;
  // ward = ward list text, review = review list PDF rows, reviewText = review list text
  kind: "ward" | "review" | "reviewText";
  text: string;
  pages?: Page[];
}

// =====================================================================
// SNAPSHOTS: WHAT IS SAVED IN SHAREPOINT FOR EACH UPLOADED REPORT
// =====================================================================
// Only what the workload table needs: times as milliseconds since
// 1 Jan 1970 (UTC), status codes, consultant mnemonics and counts. No
// names, hospital numbers, birthdates, comments, medicines or history,
// and no beds except those of medical boarders.

// One patient on a ward list. Patients are saved boarders first (in bed
// order), then the rest in time order, so their order says nothing about
// their beds.
export interface SnapPatient {
  // Admitted (null: no admission date found)
  a: number | null;
  // 1: the report gave the admission date only (ward list with history)
  d?: 1;
  // Pharmacy status code and when it was set (none: no status)
  s?: string;
  t?: number | null;
  // Consultant mnemonic (none: not found)
  c?: string;
  // Bed: only for patients who were medical boarders when uploaded
  b?: string;
}
export interface SnapWard {
  code: string;
  // When the report was run
  date: number | null;
  // "Total Patients on Ward" printed on the report
  total: number | null;
  pts: SnapPatient[];
}
export interface SnapReview {
  date: number | null;
  // Printed Grand Total
  total: number | null;
  // Every ward the review list covers (including any with no items)
  wards: string[];
  // [ward code, prescribed time] for each unreviewed item
  items: [string, number][];
}
export interface Snapshot {
  // Report key (sorts in upload order), file name, uploader and time
  key: string;
  name: string;
  by: string;
  at: number;
  // ward list, ward list with history, or review list
  kind: "ward" | "hx" | "review";
  // "No records found" pages (closed wards) on a ward list
  noRecords?: number;
  wards?: SnapWard[];
  review?: SnapReview;
}

export interface LoadedFile {
  name: string;
  wards: string[];
  kind: "ward list" | "ward list with history" | "review list";
  noRecords?: number;
  // Who uploaded it and when (Power App)
  meta?: { by: string; at: number } | null;
}

// Numbers and names typed into a ward's row of the workload table
export interface WardEdit {
  medBords: string | null;
  am: string;
  pm: string;
  comment: string;
}

// Everything currently loaded or typed into the planner
export interface State {
  wards: Map<string, Ward>;
  reviews: Map<string, Review>;
  directory: DirEntry[];
  dirFile: string | null;
  surgeons: Surgeon[];
  surgMnemonics: Set<string>;
  surgFile: string | null;
  dirSettings: DirSettings[];
  dsetFile: string | null;
  dsetProblems?: string[];
  hxWards: Map<string, Ward>;
  files: LoadedFile[];
  warnings: string[];
  // Reports that couldn't be read or used, shown above the Logs so they
  // aren't missed
  problems: string[];
  // Earlier uploads left out because a newer report of the same kind was
  // uploaded (Power App)
  notUsed: Snapshot[];
  edits: Record<string, WardEdit>;
  noRecords: number;
  hxNoRecords: number;
  staff: Record<string, string>;
}

// Rows of a report page: each row a list of parts {x, s, w}. x is in points
// for PDFs and in character columns for text files.
export interface Part {
  x: number;
  s: string;
  w?: number;
  i?: number;
}
export interface Row {
  y?: number;
  parts: Part[];
}
export type Page = Row[];

// Column visibility choices ("Columns..." button) made on this computer:
// "dir:" + a directorate drop-down value for that directorate, or a
// staffing layout name ("surgery" / "general") for choices saved before
// directorate settings existed
export type ColumnPrefs = Partial<Record<string, Record<string, boolean>>>;

// How the workload table is being viewed
export interface ViewOptions {
  // Directorate drop-down value: a directorate name, "__all" or "__none"
  directorate: string;
  // "Include staffing & pharmacist allocation"
  includeStaff: boolean;
  columns: ColumnPrefs;
}
