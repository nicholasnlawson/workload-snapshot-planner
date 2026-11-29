// Reads the WorkloadSnapshotConfig SharePoint list exported as CSV (Export > Export
// to CSV) back into the planner's lists. Each list is saved there as one or
// more rows (Title = list, Seq = chunk number, Parts = number of chunks,
// Chunk = part of the list's JSON); see src/hosts/pcf/sharepoint.ts.
import { LIST_KINDS, LISTS, type ListKind } from "../src/core";

// RFC 4180 CSV: quoted fields may contain commas, line breaks and "" quotes
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') field += s[++i];
      else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw new Error("The CSV file ends in the middle of a value.");
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((f) => f.trim()));
}

// A Seq or Parts value: a whole number, otherwise NaN (Number("") would be 0)
const whole = (v: string | undefined): number =>
  /^\d+$/.test((v ?? "").trim()) ? Number(v) : NaN;

export interface PulledList {
  kind: ListKind;
  items: unknown[];
  savedBy: string;
}

// The lists in the CSV (only those saved in the app at least once). Throws
// if anything is missing or unreadable, so no file is written from a bad export.
export function listsFromCsv(text: string): PulledList[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error("The CSV file is empty.");
  const col = (name: string) => {
    const i = header.findIndex((h) => h.trim() === name);
    if (i < 0)
      throw new Error(
        `The CSV file has no "${name}" column. Export the WorkloadSnapshotConfig list (not WorkloadReports) and don't edit the file.`,
      );
    return i;
  };
  const [title, seq, parts, chunk] = ["Title", "Seq", "Parts", "Chunk"].map(
    col,
  );
  const savedBy = header.findIndex((h) => h.trim() === "SavedBy");
  const groups = new Map<ListKind, string[][]>();
  rows.forEach((r, n) => {
    const kind = (r[title] ?? "").trim() as ListKind;
    if (!LIST_KINDS.includes(kind))
      throw new Error(
        `Row ${n + 2} of the CSV file is for an unknown list ("${r[title] ?? ""}").`,
      );
    groups.set(kind, [...(groups.get(kind) ?? []), r]);
  });
  return LIST_KINDS.filter((k) => groups.has(k)).map((kind) => {
    const g = groups.get(kind) as string[][];
    const name = LISTS[kind].title;
    const again = `Save the ${name} again in the app, then download the CSV again.`;
    const total = whole(g[0][parts]);
    if (
      !Number.isInteger(total) ||
      total < 1 ||
      g.some((r) => whole(r[parts]) !== total)
    )
      throw new Error(`The ${name} has inconsistent Parts values. ${again}`);
    const chunks: (string | undefined)[] = Array(total).fill(undefined);
    for (const r of g) {
      const i = whole(r[seq]);
      if (!Number.isInteger(i) || i < 0 || i >= total)
        throw new Error(
          `The ${name} has a bad Seq value ("${r[seq]}"). ${again}`,
        );
      if (chunks[i] !== undefined)
        throw new Error(`The ${name} is saved twice (part ${i}). ${again}`);
      chunks[i] = r[chunk] ?? "";
    }
    const missing = chunks.findIndex((c) => c === undefined);
    if (missing >= 0)
      throw new Error(`Part ${missing} of the ${name} is missing. ${again}`);
    let items: unknown;
    try {
      items = JSON.parse(chunks.join(""));
    } catch {
      throw new Error(
        `The ${name} in the CSV file couldn't be read (it may have been cut short). Download the CSV again without opening it in Excel. If it still fails: ${again}`,
      );
    }
    if (!Array.isArray(items))
      throw new Error(`The ${name} in the CSV file isn't a list. ${again}`);
    return { kind, items, savedBy: savedBy >= 0 ? (g[0][savedBy] ?? "") : "" };
  });
}
