// Loading reports into the planner (through their snapshots): which report
// wins when several cover a ward, the checks and warnings, and which files
// are read.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  combined,
  createState,
  latestOfEachKind,
  loadList,
  readReportFiles,
  rebuildReports,
  snapshotReports,
  wardStats,
  type FileLike,
  type ReportDoc,
  type State,
  type Ward,
} from "../../src/core";
import { loadDocs } from "../support/load.js";
import { loadLists, type Lists } from "../support/lists.js";
import { MOCK_DIR } from "../support/paths.js";
import {
  dirEntry,
  reviewListText,
  wardListText,
  type ItemSpec,
} from "../support/reports.js";
import { MOCK } from "../support/scenarios.js";

const WL = (date: string, beds = ["1"]) =>
  wardListText(
    [
      {
        code: "DGC30",
        patients: beds.map((bed) => ({ bed, date: "27/10/26" })),
      },
    ],
    { date },
  );
const HX = (date: string, beds = ["1"]) =>
  wardListText(
    [
      {
        code: "DGC30",
        patients: beds.map((bed) => ({
          bed,
          date: "27/10/26",
          history: ["COPD"],
        })),
      },
    ],
    { date, hx: true },
  );
const item = (o: Partial<ItemSpec> = {}): ItemSpec => ({
  loc: "DGC30-1",
  med: "Paracetamol 500 MG Tablet",
  dose: "1 G",
  directions: "FOUR TIMES A DAY",
  px: "01/11/26-2330",
  ...o,
});
const RL = (
  items: ItemSpec[],
  o: { date?: string; grandTotal?: number } = {},
) => reviewListText([items], o);
const ward = (text: string, name: string): ReportDoc => ({
  name,
  kind: "ward",
  text,
});
const review = (text: string, name: string): ReportDoc => ({
  name,
  kind: "reviewText",
  text,
});
// The state built from the reports' snapshots (every upload used)
const load = (...docs: ReportDoc[]) => {
  const s = createState();
  loadDocs(s, docs, { latestOnly: false });
  return s;
};

describe("several ward lists for a ward", () => {
  it("the newer report is used, whichever is loaded first", () => {
    for (const order of [
      ["02/11/26 07:00", "02/11/26 08:00"],
      ["02/11/26 08:00", "02/11/26 07:00"],
    ]) {
      const s = load(
        ward(WL(order[0], order[0] < order[1] ? ["1", "2"] : ["1"]), "a.txt"),
        ward(WL(order[1], order[0] < order[1] ? ["1"] : ["1", "2"]), "b.txt"),
      );
      expect(s.wards.get("DGC30")?.patients).toHaveLength(1);
      expect(s.warnings).toHaveLength(1);
    }
  });

  it("the plain ward list is used for the counts when both are loaded", () => {
    for (const hxFirst of [true, false]) {
      const docs = [
        ward(HX("02/11/26 07:30", ["1", "2"]), "hx.txt"),
        ward(WL("02/11/26 07:35"), "wl.txt"),
      ];
      const s = load(...(hxFirst ? docs : [...docs].reverse()));
      expect(s.wards.get("DGC30")?.file).toBe("wl.txt");
      expect(s.hxWards.get("DGC30")?.file).toBe("hx.txt");
      expect(s.warnings).toEqual([]);
    }
  });

  it("a ward list with history alone is used for the counts", () => {
    const s = load(ward(HX("02/11/26 07:30", ["1", "2"]), "hx.txt"));
    expect(s.wards.get("DGC30")?.patients).toHaveLength(2);
    expect(s.files[0].kind).toBe("ward list with history");
  });

  it('"No records found" pages are counted (closed wards)', () => {
    const s = load(
      ward(
        WL("02/11/26 07:35") + "\n No records found.\n No records found.",
        "wl.txt",
      ),
    );
    expect(s.noRecords).toBe(2);
    expect(s.files[0].noRecords).toBe(2);
  });
});

describe("review lists", () => {
  it("a Grand Total that disagrees with the items read is warned about", () => {
    const s = load(review(RL([item(), item()], { grandTotal: 3 }), "r.txt"));
    expect(s.warnings).toEqual([
      '"r.txt": found 2 unreviewed items but the report Grand Total says 3.',
    ]);
  });
  it("a matching Grand Total: no warning", () => {
    const s = load(review(RL([item(), item()]), "r.txt"));
    expect(s.warnings).toEqual([]);
  });
  it("without its headings: a problem, nothing loaded", () => {
    const s = load(
      review(
        "DATE: 02/11/26 @ 0745\nX05331022 SMITH DGC30-1 01/11/26-2330",
        "r.txt",
      ),
    );
    expect(s.problems).toHaveLength(1);
    expect(s.files).toEqual([]);
    expect(s.reviews.size).toBe(0);
  });
  it("each ward gets only its own items", () => {
    const s = load(
      review(
        RL([item(), item({ loc: "DGC31-2" }), item({ loc: "DGC31-3" })]),
        "r.txt",
      ),
    );
    expect([...s.reviews].map(([k, r]) => [k, r.items.length])).toEqual([
      ["DGC30", 1],
      ["DGC31", 2],
    ]);
  });
  it("the newer of two review lists for a ward is used", () => {
    const s = load(
      review(RL([item(), item()], { date: "02/11/26 @ 0800" }), "new.txt"),
      review(RL([item()], { date: "02/11/26 @ 0700" }), "old.txt"),
    );
    expect(s.reviews.get("DGC30")?.file).toBe("new.txt");
    expect(s.warnings[0]).toMatch(/old\.txt.*ignored: older/);
  });
});

describe("rebuildReports", () => {
  // Snapshots of the reports, uploaded one after another
  const snap = (...docs: ReportDoc[]) => {
    let n = 0;
    return snapshotReports(createState(), docs, {
      user: "",
      now: () => ++n,
    }).snaps;
  };
  const eauDoc = ward(
    wardListText([
      { code: "EAU:4-6", patients: [{ bed: "1", date: "27/10/26" }] },
    ]),
    "eau.txt",
  );
  const [eauWl, wl, rl] = snap(
    eauDoc,
    ward(WL("02/11/26 07:35", ["1", "2"]), "wl.txt"),
    review(
      reviewListText([[item({ loc: "EAU:4-6-1" })]]),
      "EAU:4-6 review.txt",
    ),
  );

  it("reads ward lists before review lists, so the order of files doesn't matter", () => {
    const a = createState(),
      b = createState();
    rebuildReports(a, [eauWl, wl, rl], [], false);
    rebuildReports(b, [rl, wl, eauWl], [], false);
    // EAU:4-6-1 is split at the known ward code EAU:4-6, not at "EAU:4"
    expect([...a.reviews.keys()]).toEqual(["EAU:4-6"]);
    expect([...b.reviews.keys()]).toEqual(["EAU:4-6"]);
    expect(wardStats(b, b.wards.get("EAU:4-6") as Ward).unrev).toBe(1);
  });

  it("keeps typed-in boxes and lists, forgets earlier reports", () => {
    const s = createState();
    loadList(s, "dir", [dirEntry("DGC30")], "dir.js");
    s.edits.DGC30 = { medBords: "2", am: "Jo", pm: "", comment: "" };
    rebuildReports(s, [wl], ["earlier problem"], false);
    rebuildReports(s, [eauWl], [], false);
    expect([...s.wards.keys()]).toEqual(["EAU:4-6"]);
    expect(s.problems).toEqual([]);
    expect(s.edits.DGC30.am).toBe("Jo");
    expect(s.directory).toHaveLength(1);
  });

  it("latestOnly: only the newest upload of each kind is used", () => {
    const [wl2, hx] = snap(
      ward(WL("02/11/26 07:36", ["7", "8", "9"]), "wl2.txt"),
      ward(HX("02/11/26 07:30"), "hx.txt"),
    ).map((d, i) => ({ ...d, key: `z${i}` }));
    expect(latestOfEachKind([wl, rl, wl2, hx]).map((d) => d.name)).toEqual([
      "EAU:4-6 review.txt",
      "wl2.txt",
      "hx.txt",
    ]);
    const s = createState();
    rebuildReports(s, [wl, rl, wl2, hx], [], false, true);
    expect(s.notUsed.map((d) => d.name)).toEqual(["wl.txt"]);
    expect(s.wards.get("DGC30")?.patients).toHaveLength(3);
  });
});

describe("readReportFiles", () => {
  const file = (name: string, text: string, size = text.length): FileLike => ({
    name,
    size,
    arrayBuffer: async () =>
      new TextEncoder().encode(text).buffer as ArrayBuffer,
    text: async () => text,
  });
  const read = (files: FileLike[]) => readReportFiles(files, { pdfjs: null });

  it("tells ward lists and review lists apart by their content", async () => {
    const { docs, warnings } = await read([
      file("x.txt", WL("02/11/26 07:35")),
      file("y.txt", reviewListText([[item()]])),
    ]);
    expect(docs.map((d) => [d.name, d.kind])).toEqual([
      ["x.txt", "ward"],
      ["y.txt", "reviewText"],
    ]);
    expect(warnings).toEqual([]);
  });

  it("skips other files and explains the ones that can't be used", async () => {
    const { docs, warnings } = await read([
      file("a.png", "x"),
      file("~$book.xlsx", "x"),
      file(".hidden.txt", "x"),
      file("Thumbs.db", "x"),
      file("lists.csv", "x"),
      file("big.txt", "x", 21e6),
      file("scan.pdf", "x"),
      file("notes.txt", "hello"),
      file("empty.txt", "  "),
      file("readme.md", "hello"),
    ]);
    expect(docs).toEqual([]);
    expect(warnings).toEqual([
      expect.stringContaining('"big.txt" wasn\'t read: it is 21.0 MB'),
      expect.stringContaining('Cannot read "scan.pdf"'),
      expect.stringMatching(
        /"notes.txt" isn't recognised.*"Location", "Medication", "Px Date" weren't found/,
      ),
      expect.stringContaining('"empty.txt" has no readable text'),
      'Not read: "readme.md". Only PDF or text (.txt) report files can be loaded.',
    ]);
  });

  it("a file that can't be opened is explained", async () => {
    const bad: FileLike = {
      ...file("folder", ""),
      text: () => Promise.reject(new Error("x")),
    };
    expect((await read([bad])).warnings[0]).toMatch(/Could not read "folder"/);
  });
});

describe("mock reports together", () => {
  let lists: Lists;
  let s: State;
  beforeAll(async () => {
    lists = await loadLists();
    s = createState();
    loadList(s, "dir", lists.items.dir, null);
    const files = [MOCK.WL, MOCK.HX, MOCK.RL].map((name): FileLike => {
      const b = readFileSync(join(MOCK_DIR, name));
      return {
        name,
        size: b.length,
        arrayBuffer: async () => b.buffer as ArrayBuffer,
        text: async () => b.toString("utf8"),
      };
    });
    const { docs } = await readReportFiles(files, { pdfjs: null });
    loadDocs(s, docs, { latestOnly: false });
  });

  it("load with no warnings or problems", () => {
    expect(s.warnings).toEqual([]);
    expect(s.problems).toEqual([]);
  });

  it("every unreviewed item is counted against exactly one ward", () => {
    const view = combined(s);
    let counted = 0;
    for (const w of view.wards.values())
      counted += wardStats(s, w).unrev as number;
    const onLoadedWards = [...view.reviews]
      .filter(([code]) => view.wards.has(code))
      .reduce((a, [, r]) => a + r.items.length, 0);
    expect(counted).toBe(onLoadedWards);
    expect(onLoadedWards).toBeGreaterThan(300);
  });
});
