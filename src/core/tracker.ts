// =====================================================================
// COPYING PATIENT ROWS FOR THE SURGERY "WORKLOAD TRACKER" SPREADSHEET
// =====================================================================
// The Workload Tracker workbook's Import sheet takes the Ward List as a
// table, one row per patient, pasted into cell A1; its "Run AUTO Populate
// Tables" button works out the ward figures from it. trackerText() builds
// that table (tab-separated, headers first) for the wards in the selected
// directorate, from the snapshots. Fields a snapshot doesn't keep are
// masked: name, hospital number, birthdate, age, sex, the status comment
// and the bed (except a medical boarder's); notes are blank. Ward,
// consultant, admission and status code and time are kept.
import type { Patient, State, Ward } from "./types";
import { visibleWards } from "./wards";

export const TRACKER_HEADERS = [
  "ward",
  "bed",
  "surname",
  "forename",
  "x_number",
  "dob",
  "age",
  "sex",
  "consultant",
  "admit_datetime",
  "notes",
  "status_code",
  "status_datetime",
  "status_comment",
];

export const TRACKER_MASK = "~~~~~";

const two = (n: number) => String(n).padStart(2, "0");
// e.g. "2026-11-05 19:13" (date only when there is no time): the tracker's
// script reads this, and Excel turns it into a date whatever its region
const isoDate = (d: Date, time: boolean) =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` +
  (time ? ` ${two(d.getHours())}:${two(d.getMinutes())}` : "");
const okDate = (d: Date | undefined): d is Date =>
  Boolean(d) && !isNaN(Number(d));
// Tabs and line breaks would split a cell
const cell = (v: string) => v.replace(/[\t\r\n]+/g, " ").trim();

const trackerRow = (code: string, p: Patient): string[] => [
  code,
  p.bed || TRACKER_MASK,
  ...Array<string>(6).fill(TRACKER_MASK),
  p.consultant,
  okDate(p.admitted) ? isoDate(p.admitted, Boolean(p.admitTime)) : "",
  "",
  p.status?.code ?? "",
  p.status && okDate(p.status.date) ? isoDate(p.status.date, true) : "",
  p.status ? p.status.comment || TRACKER_MASK : "",
];

// Wards in the directorate's order, each under its code on the report
// (a combined ward gives each of its parts)
export function trackerRows(s: State, sel: string): string[][] {
  const rows = [TRACKER_HEADERS];
  for (const w of visibleWards(s, sel)) {
    if (w.closed) continue;
    const parts = (w.parts ?? [w.code])
      .map((c) => s.wards.get(c))
      .filter((x): x is Ward => Boolean(x));
    for (const part of parts)
      for (const p of part.patients)
        rows.push(trackerRow(part.code, p).map(cell));
  }
  return rows;
}

export const trackerText = (s: State, sel: string): string =>
  trackerRows(s, sel)
    .map((r) => r.join("\t"))
    .join("\r\n") + "\r\n";
