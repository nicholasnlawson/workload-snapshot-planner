// =====================================================================
// DE-IDENTIFIED SNAPSHOTS OF UPLOADED REPORTS
// =====================================================================
// A report is read on the computer it was uploaded from, and only its
// snapshot leaves that computer (saved in SharePoint by the Power App).
// A snapshot holds just what the workload table needs (see Snapshot in
// types.ts): for each ward, when the report was run, its printed total
// and, for each patient, when they were admitted, their pharmacy status
// code and when it was set, and their consultant mnemonic; for each
// review list, when it was run and when each unreviewed item was
// prescribed. Beds are kept only for medical boarders, so their beds can
// be shown in the Boarders column. No names, hospital numbers,
// birthdates, comments, medicines or medical history are kept.
//
// Everyone's planner rebuilds the same wards and review lists from the
// snapshots (restoreWards / restoreReview), so the workload table is the
// one the full reports would have given.
import { parseReport, isHxWardList } from "./wardList";
import { parseReview } from "./reviewList";
import { textPages } from "./pages";
import type { ReviewData } from "./reports";
import type {
  Patient,
  ReportDoc,
  ReviewItem,
  SnapPatient,
  SnapReview,
  SnapWard,
  Snapshot,
  State,
  Ward,
} from "./types";
import { fmtDate, partKey } from "./util";

// Saved with every snapshot, so a later version can tell old ones apart
export const SNAPSHOT_VERSION = 1;

// Snapshot keys sort in upload order: time, then position in the upload
export const newKey = (i: number, now: number = Date.now()): string =>
  now.toString(36).padStart(9, "0") +
  "-" +
  String(i).padStart(4, "0") +
  "-" +
  Math.random().toString(36).slice(2, 10);

const time = (d: Date | null | undefined): number | null =>
  d && !isNaN(Number(d)) ? Number(d) : null;
const date = (t: number | null | undefined): Date | null =>
  t == null ? null : new Date(t);

// Whether medical boarders are looked for on a ward (by its code on the
// report): the ward, or the combined ward it is part of, is ticked
// Surgical ward, and the surgeon mnemonics list is loaded (the same rule
// as findsBoarders in wards.ts)
function findsBoardersOn(s: State, code: string): boolean {
  if (!s.surgMnemonics.size) return false;
  const d = s.directory.find((d) => d.ward === code);
  if (!d) return false;
  if (!d.partOf) return d.surgical;
  const key = partKey(d.partOf);
  return s.directory.some((x) => x.surgical && partKey(x.partOf) === key);
}

const snapPatient = (p: Patient, boarder: boolean): SnapPatient => {
  const a = time(p.admitted);
  return {
    a,
    ...(a != null && !p.admitTime ? { d: 1 as const } : {}),
    ...(p.status ? { s: p.status.code, t: time(p.status.date) } : {}),
    ...(p.consultant ? { c: p.consultant } : {}),
    ...(boarder ? { b: p.bed } : {}),
  };
};
// Patients other than boarders in time order (then status and
// consultant), so their order says nothing about their beds
const sortKey = (p: SnapPatient) =>
  JSON.stringify([p.a ?? -1, p.t ?? -1, p.s ?? "", p.c ?? "", p.d ?? 0]);

export function snapWard(s: State, w: Ward): SnapWard {
  const finds = findsBoardersOn(s, w.code);
  const isBoarder = (p: Patient) =>
    finds && !!p.consultant && !s.surgMnemonics.has(p.consultant);
  const others = w.patients
    .filter((p) => !isBoarder(p))
    .map((p) => snapPatient(p, false))
    .sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  return {
    code: w.code,
    date: time(w.reportDate),
    total: w.reportedTotal,
    pts: [
      ...w.patients.filter(isBoarder).map((p) => snapPatient(p, true)),
      ...others,
    ],
  };
}

// Turns newly read reports into snapshots (with their key, uploader and
// upload time), plus problems with reports that couldn't be used. Ward
// lists are read first, so review list locations can be matched to their
// ward codes (and to those already loaded, s.wards, and in the directory).
export function snapshotReports(
  s: State,
  docs: ReportDoc[],
  opts: { user: string; now?: () => number },
): { snaps: Snapshot[]; problems: string[] } {
  const now = opts.now || Date.now;
  const problems: string[] = [];
  const known = new Set([...s.wards.keys(), ...s.directory.map((d) => d.ward)]);
  const failed = (d: ReportDoc, err: unknown) =>
    problems.push(`Could not read "${d.name}" (${(err as Error).message}).`);
  const wards = new Map<ReportDoc, Ward[]>();
  for (const d of docs)
    if (d.kind === "ward")
      try {
        const found = parseReport(d.text, d.name, s.directory);
        found.forEach((w) => known.add(w.code));
        wards.set(d, found);
      } catch (err) {
        failed(d, err);
      }
  const snaps: Snapshot[] = [];
  for (const d of docs) {
    const at = now();
    const head = {
      key: newKey(snaps.length, at),
      name: d.name,
      by: opts.user,
      at,
    };
    if (d.kind === "ward") {
      const found = wards.get(d);
      if (!found) continue;
      // Closed wards print a page with only "No records found." and no ward code
      const noRecords = (d.text.match(/No records found/gi) || []).length;
      snaps.push({
        ...head,
        kind: isHxWardList(d.text) ? "hx" : "ward",
        ...(noRecords ? { noRecords } : {}),
        wards: found.map((w) => snapWard(s, w)),
      });
      continue;
    }
    try {
      const r = parseReview(d.pages ?? textPages(d.text), d.name, [...known]);
      if (!r.isReview) {
        problems.push(
          `"${d.name}" looks like a Review List, but its column headings (Location, Medication) weren't found, so no unreviewed items were read.`,
        );
        continue;
      }
      snaps.push({
        ...head,
        kind: "review",
        review: {
          date: time(r.reportDate),
          total: r.grandTotal,
          wards: r.wards,
          items: r.items.map((i): [string, number] => [i.ward, Number(i.px)]),
        },
      });
    } catch (err) {
      failed(d, err);
    }
  }
  return { snaps, problems };
}

// The wards a ward list snapshot gives back
export function restoreWards(d: Snapshot): Ward[] {
  return (d.wards || []).map((w) => ({
    code: w.code,
    patients: w.pts.map((p): Patient => {
      const admitted = date(p.a);
      return {
        bed: p.b ?? "",
        status: p.s
          ? { code: p.s, date: date(p.t) ?? new Date(NaN), comment: "" }
          : null,
        admitDate: admitted ? fmtDate(admitted) : "",
        admitTime:
          admitted && !p.d ? admitted.toTimeString().slice(0, 5) : null,
        consultant: p.c ?? "",
        ...(admitted ? { admitted } : {}),
      };
    }),
    reportedTotal: w.total,
    file: d.name,
    withHx: d.kind === "hx",
    reportDate: date(w.date),
  }));
}

// The unreviewed items a review list snapshot gives back
export const restoreReview = (r: SnapReview): ReviewData => ({
  items: r.items.map(([ward, px]): ReviewItem => ({
    ward,
    bed: "",
    mrn: "",
    px: new Date(px),
    type: "",
    med: "",
    dose: "",
    directions: "",
  })),
  reportDate: date(r.date),
  grandTotal: r.total,
  wards: r.wards,
});

// =====================================================================
// SAVING AND READING SNAPSHOTS
// =====================================================================
// The text saved in SharePoint for a snapshot (its key, file name,
// uploader and upload time are saved in their own columns)
export const snapshotText = (d: Snapshot): string =>
  JSON.stringify({
    v: SNAPSHOT_VERSION,
    kind: d.kind,
    ...(d.noRecords ? { noRecords: d.noRecords } : {}),
    ...(d.wards ? { wards: d.wards } : {}),
    ...(d.review ? { review: d.review } : {}),
  });

const isNum = (v: unknown): v is number => typeof v === "number" && isFinite(v);
const isTime = (v: unknown): v is number | null => v === null || isNum(v);
const isStr = (v: unknown): v is string => typeof v === "string";
function need(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  !!v && typeof v === "object" && !Array.isArray(v);

// Only the known fields are kept, so nothing else saved alongside them is
// ever used
function readPatient(p: unknown): SnapPatient {
  need(isObj(p) && isTime(p.a), "a patient has no admission time field");
  need(p.d === undefined || p.d === 1, "a patient has a bad date-only flag");
  need(p.s === undefined || isStr(p.s), "a patient has a bad status");
  need(p.t === undefined || isTime(p.t), "a patient has a bad status time");
  need(p.c === undefined || isStr(p.c), "a patient has a bad consultant");
  need(p.b === undefined || isStr(p.b), "a patient has a bad bed");
  return {
    a: p.a,
    ...(p.d ? { d: 1 as const } : {}),
    ...(p.s !== undefined ? { s: p.s, t: p.t ?? null } : {}),
    ...(p.c !== undefined ? { c: p.c } : {}),
    ...(p.b !== undefined ? { b: p.b } : {}),
  };
}
function readWard(w: unknown): SnapWard {
  need(
    isObj(w) && isStr(w.code) && isTime(w.date) && isTime(w.total),
    "a ward is missing its code, date or total",
  );
  need(Array.isArray(w.pts), `ward ${w.code} has no patient list`);
  return {
    code: w.code,
    date: w.date,
    total: w.total,
    pts: w.pts.map(readPatient),
  };
}
function readReview(r: unknown): SnapReview {
  need(
    isObj(r) && isTime(r.date) && isTime(r.total),
    "the review list is missing its date or total",
  );
  need(
    Array.isArray(r.wards) && r.wards.every(isStr),
    "the review list has no ward list",
  );
  need(
    Array.isArray(r.items) &&
      r.items.every(
        (i) => Array.isArray(i) && i.length === 2 && isStr(i[0]) && isNum(i[1]),
      ),
    "the review list's items are unreadable",
  );
  return {
    date: r.date,
    total: r.total,
    wards: [...r.wards],
    items: r.items.map(([w, t]: [string, number]): [string, number] => [w, t]),
  };
}

// Reads a saved snapshot (throws if it isn't one this version can read)
export function parseSnapshot(
  text: string,
  head: Pick<Snapshot, "key" | "name" | "by" | "at">,
): Snapshot {
  const v: unknown = JSON.parse(text);
  need(isObj(v), "not a snapshot");
  need(
    v.v === SNAPSHOT_VERSION,
    `saved by a different version of the planner (snapshot version ${String(v.v)})`,
  );
  need(
    v.kind === "ward" || v.kind === "hx" || v.kind === "review",
    "unknown kind of report",
  );
  need(v.noRecords === undefined || isNum(v.noRecords), "bad No records count");
  const out: Snapshot = { ...head, kind: v.kind };
  if (v.noRecords) out.noRecords = v.noRecords;
  if (v.kind === "review") out.review = readReview(v.review);
  else {
    need(Array.isArray(v.wards), "no ward list");
    out.wards = v.wards.map(readWard);
  }
  return out;
}
