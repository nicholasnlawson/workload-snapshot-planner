// =====================================================================
// SHARED SNAPSHOTS AND LISTS (SAVED IN SHAREPOINT BY THE HOST APP)
// =====================================================================
// Each uploaded report is reduced to a de-identified snapshot (see
// src/core/snapshot.ts). Only the snapshot is saved, in the
// WorkloadSnapshots SharePoint list (by the host app), split into chunks
// that fit in a SharePoint text column. Everyone who opens the app gets
// the saved snapshots back and the same table is built from them.
// Snapshots older than 12 hours are ignored here, and deleted by the
// clean-up flows (see docs/SETUP.md). The lists are saved the same way in
// the WorkloadSnapshotConfig SharePoint list.
import {
  parseSnapshot,
  snapshotText,
  type ListKind,
  type Snapshot,
} from "../../core";

export const REPORT_TTL_MS = 12 * 3600 * 1000;
const CHUNK_CHARS = 30000;

export const chunks = (text: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < text.length || !out.length; i += CHUNK_CHARS)
    out.push(text.slice(i, i + CHUNK_CHARS));
  return out;
};
export const parseJsonArray = (json: string): Record<string, unknown>[] => {
  if (!json || !String(json).trim()) return [];
  const v: unknown = JSON.parse(json);
  return Array.isArray(v) ? v : [];
};
type Row = Record<string, unknown>;
// Joins each item's chunks back together. Returns [{key, text, rows}]
// plus the keys of items with missing chunks.
export function joinChunks(
  rows: Row[],
  keyOf: (r: Row) => unknown,
): {
  items: { key: string; text: string; rows: Row[] }[];
  incomplete: { key: string; rows: Row[] }[];
} {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r) as string;
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    (groups.get(k) as Row[]).push(r);
  }
  const items: { key: string; text: string; rows: Row[] }[] = [],
    incomplete: { key: string; rows: Row[] }[] = [];
  for (const [key, all] of groups) {
    // A chunk saved twice (the host app handling a request again) is used
    // once, or the report would be read twice and every count doubled
    const g = [...new Map(all.map((r) => [Number(r.Seq), r])).values()];
    g.sort((a, b) => Number(a.Seq) - Number(b.Seq));
    const parts = Number(g[0].Parts) || g.length;
    const seqs = new Set(g.map((r) => Number(r.Seq)));
    if (g.length < parts || [...Array(parts).keys()].some((i) => !seqs.has(i))) {
      incomplete.push({ key, rows: g });
      continue;
    }
    items.push({ key, text: g.map((r) => r.Chunk || "").join(""), rows: g });
  }
  return { items, incomplete };
}
export const isoTime = (v: unknown): number => {
  const t = Date.parse(v as string);
  return isNaN(t) ? Date.now() : t;
};

// The shared snapshots from the WorkloadSnapshots rows (reportsData), and
// problems reading them (snaps is null if the rows couldn't be read at all)
export function readSharedSnapshots(json: string): {
  snaps: Snapshot[] | null;
  problems: string[];
} {
  let rows: Row[];
  try {
    rows = parseJsonArray(json);
  } catch (err) {
    return {
      snaps: null,
      problems: [
        `The shared reports couldn't be read (${(err as Error).message}).`,
      ],
    };
  }
  const { items, incomplete } = joinChunks(rows, (r) => r.ReportKey || r.Title);
  const who = (g: Row[]) =>
    `"${String(g[0].FileName)}" (uploaded by ${String(g[0].UploadedBy || "someone")})`;
  const problems = incomplete.map(
    ({ rows: g }) =>
      `${who(g)} is incomplete in SharePoint and was skipped; upload it again.`,
  );
  const snaps: Snapshot[] = [];
  for (const { key, text, rows: g } of items)
    try {
      snaps.push(
        parseSnapshot(text, {
          key,
          name: (g[0].FileName as string) || "report",
          by: (g[0].UploadedBy as string) || "",
          at: isoTime(g[0].UploadedAt),
        }),
      );
    } catch (err) {
      problems.push(
        `${who(g)} couldn't be read and was skipped (${(err as Error).message}); upload it again.`,
      );
    }
  return { problems, snaps };
}

// Rows to add to WorkloadSnapshots for newly uploaded reports
export const snapshotRows = (snaps: Snapshot[]): Row[] =>
  snaps.flatMap((r) => {
    const c = chunks(snapshotText(r));
    return c.map((Chunk, Seq) => ({
      ReportKey: r.key,
      FileName: r.name,
      Kind: r.kind,
      Seq,
      Parts: c.length,
      Chunk,
    }));
  });

// Rows to save in WorkloadSnapshotConfig for a list
export const configRows = (kind: ListKind, text: string): Row[] => {
  const c = chunks(text);
  return c.map((Chunk, Seq) => ({ Kind: kind, Seq, Parts: c.length, Chunk }));
};
