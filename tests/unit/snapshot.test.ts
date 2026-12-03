// De-identified snapshots: the workload table built from them (after the
// SharePoint round trip) is exactly the one the original Workload Planner
// built from the full reports, and they hold nothing that identifies a
// patient
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildCSV,
  buildHTML,
  buildText,
  createState,
  cutoffNote,
  directorateOptions,
  loadList,
  medicalBoarders,
  parseSnapshot,
  readReportFiles,
  rebuildReports,
  snapshotReports,
  snapshotText,
  visibleWards,
  type ReportDoc,
  type Snapshot,
  type State,
} from "../../src/core";
import {
  readSharedSnapshots,
  snapshotRows,
} from "../../src/hosts/pcf/sharepoint";
import { loadLists, type Lists } from "../support/lists.js";
import { mockFile } from "../support/load.js";
import { BASELINE_TABLES } from "../support/paths.js";
import { MOCK } from "../support/scenarios.js";

// The reports loaded in each scenario of tests/fixtures/baseline/tables.json
const SCENARIOS: Record<string, string[]> = {
  all: [MOCK.WL, MOCK.RL, MOCK.HX],
  "wl-rl": [MOCK.WL, MOCK.RL],
  "hx-only": [MOCK.HX],
  "hx-rl": [MOCK.HX, MOCK.RL],
  "wl-only": [MOCK.WL],
};
type Views = Record<string, Record<string, string>>;
const baseline = JSON.parse(readFileSync(BASELINE_TABLES, "utf8")) as Record<
  string,
  Views
>;

let lists: Lists;
beforeAll(async () => {
  lists = await loadLists();
});
const withLists = () => {
  const s = createState();
  for (const k of ["dir", "surg", "dset"] as const)
    loadList(s, k, lists.items[k], "fixture");
  return s;
};
const read = async (names: string[]): Promise<ReportDoc[]> =>
  (
    await readReportFiles(
      names.map((n) => mockFile(n)),
      { pdfjs: null },
    )
  ).docs;
const snapshot = (s: State, docs: ReportDoc[]) => {
  let n = 0;
  return snapshotReports(s, docs, { user: "U", now: () => 1e12 + n++ }).snaps;
};
// What everyone else's planner gets back from SharePoint
const roundTrip = (snaps: Snapshot[]): Snapshot[] => {
  const rows = snapshotRows(snaps).map((r) => {
    const d = snaps.find((x) => x.key === r.ReportKey) as Snapshot;
    return { ...r, UploadedBy: d.by, UploadedAt: new Date(d.at).toISOString() };
  });
  const { snaps: back, problems } = readSharedSnapshots(JSON.stringify(rows));
  expect(problems).toEqual([]);
  return back as Snapshot[];
};
const views = (s: State): Views => {
  const out: Views = {};
  for (const [sel] of directorateOptions(s))
    for (const includeStaff of [false, true]) {
      const v = { directorate: sel, includeStaff, columns: {} };
      out[`${sel}|${includeStaff}`] = {
        html: buildHTML(s, v, false),
        email: buildHTML(s, v, true),
        text: buildText(s, v),
        csv: buildCSV(s, v),
        note: cutoffNote(s, sel),
      };
    }
  return out;
};

describe("the table from snapshots", () => {
  for (const [name, files] of Object.entries(SCENARIOS))
    it(`is the original planner's table: ${name}`, async () => {
      const uploader = withLists();
      const snaps = snapshot(uploader, await read(files));
      const s = withLists();
      rebuildReports(s, roundTrip(snaps), [], true, true);
      expect(s.problems).toEqual([]);
      const got = views(s);
      expect(Object.keys(got)).toEqual(Object.keys(baseline[name]));
      for (const k of Object.keys(got))
        expect(got[k], `${name} ${k}`).toEqual(baseline[name][k]);
    });

  it("review lists uploaded after the ward lists give the same table", async () => {
    const s = withLists();
    const first = snapshot(s, await read([MOCK.WL]));
    rebuildReports(s, first, [], true, true);
    const later = snapshot(s, await read([MOCK.RL]));
    const t = withLists();
    rebuildReports(t, roundTrip([...first, ...later]), [], true, true);
    expect(views(t)).toEqual(baseline["wl-rl"]);
  });
});

describe("what a snapshot holds", () => {
  let raw: string;
  let saved: string;
  let snaps: Snapshot[];
  let s: State;
  beforeAll(async () => {
    const docs = await read([MOCK.WL, MOCK.RL, MOCK.HX]);
    raw = docs.map((d) => d.text).join("\n");
    s = withLists();
    snaps = snapshot(s, docs);
    saved = snaps.map(snapshotText).join("\n");
    rebuildReports(s, snaps, [], true, true);
  });

  it("no names, hospital numbers, birthdates, comments, medicines or history", () => {
    // Each is in the reports...
    for (const re of [
      /ATKINSON,Marjorie/,
      /X0\d{7}/,
      /14\/03\/1948/,
      /No queries/,
      /Paracetamol/i,
      /COPD/,
    ])
      expect(raw).toMatch(re);
    // ...but not in what is saved
    expect(saved).not.toMatch(
      /ATKINSON|Marjorie|X0\d{7}|\d{2}\/\d{2}\/\d{2,4}|queries|Paracetamol|COPD|apixaban/i,
    );
  });

  it("only the expected fields, and every text value is a code, mnemonic or bed", () => {
    const strings: string[] = [];
    const walk = (v: unknown, path: string) => {
      if (typeof v === "string") strings.push(`${path}=${v}`);
      else if (Array.isArray(v)) v.forEach((x) => walk(x, path + "[]"));
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    for (const t of saved.split("\n")) walk(JSON.parse(t), "");
    const allowed =
      /^(\.kind=(ward|hx|review)|\.wards\[\]\.code=\S+|\.wards\[\]\.pts\[\]\.(s=[A-Z]{1,5}|c=[A-Z.]+|b=\S+)|\.review\.wards\[\]=\S+|\.review\.items\[\]\[\]=\S+)$/;
    expect(strings.filter((x) => !allowed.test(x))).toEqual([]);
  });

  it("beds only for medical boarders, listed first; the rest in time order", () => {
    const boarders = visibleWards(s, "__all").flatMap((w) =>
      medicalBoarders(s, w),
    );
    const beds = snaps
      .filter((d) => d.kind === "ward")
      .flatMap((d) => d.wards ?? [])
      .flatMap((w) => w.pts.filter((p) => p.b !== undefined));
    expect(boarders.length).toBeGreaterThan(0);
    expect(beds).toHaveLength(boarders.length);
    for (const d of snaps)
      for (const w of d.wards ?? []) {
        const first = w.pts.findIndex((p) => p.b === undefined);
        const rest = first < 0 ? [] : w.pts.slice(first);
        expect(rest.every((p) => p.b === undefined)).toBe(true);
        const times = rest.map((p) => p.a ?? -1);
        expect(times).toEqual([...times].sort((x, y) => x - y));
      }
  });

  it("a patient who becomes a boarder later is counted, shown as ?", async () => {
    const t = withLists();
    loadList(t, "surg", [{ name: "Nobody", mnemonic: "NOBODY" }], "x");
    rebuildReports(t, snaps, [], true, true);
    const w = visibleWards(t, "__all").find(
      (w) => medicalBoarders(t, w).length > 0,
    );
    expect(w).toBeDefined();
    const html = buildHTML(
      t,
      { directorate: "__all", includeStaff: false, columns: {} },
      false,
    );
    expect(html).toMatch(/data-key="medBords" value="[^"]*\?/);
  });
});

describe("reading saved snapshots", () => {
  const head = { key: "k", name: "f.txt", by: "U", at: 1 };
  const ward = (pts: unknown[]) =>
    JSON.stringify({
      v: 1,
      kind: "ward",
      wards: [{ code: "A1", date: 5, total: pts.length, pts }],
    });

  it("keeps only the known fields", () => {
    const d = parseSnapshot(
      ward([{ a: 1, s: "PRC", t: 2, c: "ABC", name: "SMITH", mrn: "X1" }]),
      head,
    );
    expect(d.wards?.[0].pts).toEqual([{ a: 1, s: "PRC", t: 2, c: "ABC" }]);
  });

  it("refuses anything it can't read", () => {
    for (const bad of [
      "[]",
      JSON.stringify({ v: 2, kind: "ward", wards: [] }),
      JSON.stringify({ v: 1, kind: "other" }),
      ward([{ a: "yesterday" }]),
      ward([{ a: 1, b: 3 }]),
      JSON.stringify({
        v: 1,
        kind: "review",
        review: { date: 1, total: 1, wards: ["A1"], items: [["A1"]] },
      }),
    ])
      expect(() => parseSnapshot(bad, head), bad).toThrow();
  });
});
