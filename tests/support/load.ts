// Loads reports into a planner state the way the app does: each report is
// reduced to its de-identified snapshot, and the planner is rebuilt from the
// snapshots (only the latest upload of each kind, as in the Power App)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  rebuildReports,
  snapshotReports,
  type FileLike,
  type ReportDoc,
  type Snapshot,
  type State,
} from "../../src/core";
import { MOCK_DIR } from "./paths.js";

export function loadDocs(
  s: State,
  docs: ReportDoc[],
  opts: { latestOnly?: boolean; problems?: string[] } = {},
): Snapshot[] {
  let n = 0;
  const { snaps, problems } = snapshotReports(s, docs, {
    user: "Test User",
    now: () => 1e12 + n++,
  });
  rebuildReports(
    s,
    snaps,
    [...(opts.problems ?? []), ...problems],
    true,
    opts.latestOnly ?? true,
  );
  return snaps;
}

// A mock report file as the planner receives it
export function mockFile(name: string, edit?: (t: string) => string): FileLike {
  const b = readFileSync(join(MOCK_DIR, name));
  const text = edit ? edit(b.toString("utf8")) : b.toString("utf8");
  const buf = edit ? Buffer.from(text) : b;
  return {
    name,
    size: buf.length,
    arrayBuffer: async () =>
      buf.buffer.slice(
        buf.byteOffset,
        buf.byteOffset + buf.length,
      ) as ArrayBuffer,
    text: async () => text,
  };
}
