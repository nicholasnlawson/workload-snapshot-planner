// Builders for small synthetic reports laid out like the EMR's fixed-width
// text (same columns as tests/fixtures/mock), so parser rules can be tested
// one at a time.
import type { DirEntry, Page } from "../../src/core";

// Text placed at character columns: [[column, text], ...]
export const at = (cols: [number, string][]): string =>
  cols.reduce((line, [x, s]) => line.padEnd(x) + s, "").trimEnd();

export interface PatientSpec {
  bed: string;
  name?: string;
  mrn?: string;
  cons?: string;
  // Consultant printed on the line below instead (as the EMR sometimes does)
  consBelow?: string;
  date: string;
  time?: string;
  // Lines under the patient line (community pharmacy etc.)
  under?: string[];
  status?: [code: string, date: string, time: string, comment: string][];
  history?: string[];
}

const pageHeader = (date: string, hx: boolean, page: number) => [
  at([
    [0, "South Tyneside and Sunderland"],
    [76, "Pharmacy - Ward List"],
    [137, `Page:    ${page}`],
  ]),
  at([
    [0, "NHS Foundation Trust"],
    [137, `Date:    ${date}`],
  ]),
  at([[137, "User:    Test,User"]]),
  "",
  hx
    ? at([
        [0, "Bed"],
        [10, "Patient Name"],
        [70, "Med Rec Num"],
        [97, "Birthdate"],
        [117, "Age"],
        [129, "Sex"],
        [138, "Consultant"],
        [159, "Admit Date"],
      ])
    : at([
        [1, "Bed"],
        [10, "Patient Name"],
        [70, "Med Rec Num"],
        [98, "Birthdate"],
        [117, "Age"],
        [129, "Sex"],
        [138, "Consultant"],
        [161, "Admit Date"],
      ]),
  ...(hx ? [] : [at([[161, "Admit Time"]])]),
];

function patientLines(p: PatientSpec, hx: boolean): string[] {
  const out = [
    at([
      [1, p.bed],
      [11, p.name ?? "SMITH,John"],
      [70, p.mrn ?? ""],
      [97, "14/03/1948"],
      [118, "78"],
      [130, "F"],
      [139, p.cons ?? ""],
      [hx ? 162 : 160, p.date],
    ]),
  ];
  const under = [...(p.under ?? [])];
  if (!hx || p.consBelow) {
    const first = under.shift() ?? "";
    out.push(
      at([
        [11, first],
        [139, p.consBelow ?? ""],
        [159, hx ? "" : (p.time ?? "")],
      ]),
    );
  }
  out.push(...under.map((u) => at([[11, u]])), "");
  for (const [code, d, t, c] of p.status ?? [])
    out.push(
      at([
        [1, code],
        [11, `${d} ${t}`],
        [48, c],
      ]),
    );
  if (hx) out.push(...(p.history ?? []));
  out.push("");
  return out;
}

export interface WardSpec {
  code: string;
  patients: PatientSpec[];
  // Printed total (defaults to the number of patients; null: none printed)
  total?: number | null;
}

// A Ward List (or, with hx, a ward list with history): one page per ward
export function wardListText(
  wards: WardSpec[],
  opts: { date?: string; hx?: boolean } = {},
): string {
  const date = opts.date ?? "02/11/26 07:35";
  const hx = !!opts.hx;
  return wards
    .flatMap((w, i) => [
      ...pageHeader(date, hx, i + 1),
      hx
        ? w.code
        : at([
            [1, w.code],
            [161, "Initial EDD"],
          ]),
      "",
      ...w.patients.flatMap((p) => patientLines(p, hx)),
      ...(w.total === null
        ? []
        : [
            at([
              [1, "Total Patients on Ward:"],
              [40, String(w.total ?? w.patients.length)],
            ]),
          ]),
      " Status Key: PRC - Review Complete; PRI - Review Incomplete; Q - Outstanding Queries",
      "                       UQ - Urgent Queries; TMR - Tech Meds Rec",
      "",
    ])
    .join("\n");
}

export interface ItemSpec {
  mrn?: string;
  name?: string;
  loc: string;
  med: string;
  dose?: string;
  directions?: string;
  px: string;
  type?: string;
}

// A Review List as text (one page; pass pages to split it)
export function reviewListText(
  pages: ItemSpec[][],
  opts: { date?: string; grandTotal?: number | null } = {},
): string {
  const date = opts.date ?? "02/11/26 @ 0745";
  const all = pages.flat();
  return pages
    .map((items, i) =>
      [
        at([
          [0, `DATE: ${date}`],
          [80, "South Tyneside&Sunderland NHS PHA *LIVE*"],
          [178, `PAGE ${i + 1}`],
        ]),
        at([
          [0, "USER: TESTUSER"],
          [94, "BACKUPSRHV6"],
        ]),
        at([
          [0, "Unit Number"],
          [19, "Patient Name"],
          [42, "Patients Location Medication"],
          [169, "Px Date"],
          [182, "Type"],
        ]),
        ...items.flatMap((it) => [
          at([
            [0, it.mrn ?? "X05331022"],
            [18, it.name ?? "SMITH,JOHN"],
            [42, it.loc],
            [56, it.med],
            [115, it.dose ?? ""],
            [134, it.directions ?? ""],
            [171, it.px],
            [194, `${it.type ?? "SCH"} US`],
          ]),
          at([[198, "RN"]]),
        ]),
        ...(i === pages.length - 1 && opts.grandTotal !== null
          ? [
              "",
              `PRN =    0 SCH =   ${all.length} Grand Total =   ${opts.grandTotal ?? all.length}`,
            ]
          : []),
      ].join("\n"),
    )
    .join("\n\n");
}

export const dirEntry = (
  ward: string,
  directorate = "Surgery",
  extra: Partial<DirEntry> = {},
): Record<string, unknown> => ({
  ward,
  display: ward,
  specialty: "",
  directorate,
  ...extra,
});

// A text page's rows as a PDF would give them (x in points, with widths)
export const asPdf = (pages: Page[], cw = 5): Page[] =>
  pages.map((rows) =>
    rows.map((r) => ({
      parts: r.parts.map((q) => ({ x: q.x * cw, s: q.s, w: q.s.length * cw })),
    })),
  );
