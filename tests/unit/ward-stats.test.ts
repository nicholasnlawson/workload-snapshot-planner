// The workload figures: each count in wardStats, exactly at and either
// side of every time cut-off, with built-in and directorate cut-offs;
// combined wards; review lists not run with the ward list; and the
// workload table's rows, totals, text and CSV.
import { describe, expect, it } from "vitest";
import {
  BUILTIN_CUTOFFS,
  buildCSV,
  buildHTML,
  buildRows,
  buildText,
  combined,
  createState,
  csvName,
  cutoffsFor,
  loadList,
  statCols,
  visibleWards,
  wardStats,
  type Cutoffs,
  type Patient,
  type Review,
  type ReviewItem,
  type State,
  type Ward,
} from "../../src/core";
import { dirEntry } from "../support/reports.js";

const H = 3600e3;
const REPORT = new Date(2026, 10, 2, 8, 0);
const ago = (hrs: number, from = REPORT) => new Date(+from - hrs * H);

let bed = 0;
const pt = (o: {
  inHrs?: number | null;
  code?: string;
  statusHrs?: number;
  bed?: string;
}): Patient => {
  const admitted = o.inHrs == null ? new Date(NaN) : ago(o.inHrs);
  return {
    bed: o.bed ?? String(++bed),
    status: o.code
      ? { code: o.code, date: ago(o.statusHrs ?? 1), comment: "" }
      : null,
    admitDate: "",
    admitTime: null,
    consultant: "",
    admitted,
  };
};
const ward = (
  code: string,
  patients: Patient[],
  reportDate = REPORT,
): Ward => ({
  code,
  patients,
  reportedTotal: patients.length,
  file: `${code}.txt`,
  withHx: false,
  reportDate,
});
const rxItem = (code: string, hrs: number, from = REPORT): ReviewItem => ({
  ward: code,
  bed: "1",
  mrn: "",
  px: ago(hrs, from),
  type: "SCH",
  med: "Paracetamol",
  dose: "1 G",
  directions: "",
});
const review = (
  code: string,
  hrsList: number[],
  reportDate = REPORT,
): Review => ({
  items: hrsList.map((h) => rxItem(code, h, reportDate)),
  reportDate,
  file: `${code} review.txt`,
});

function state(
  wards: Ward[],
  reviews: Review[] = [],
  dir?: Record<string, unknown>[],
): State {
  const s = createState();
  if (dir) loadList(s, "dir", dir, null);
  for (const w of wards) s.wards.set(w.code, w);
  for (const r of reviews) s.reviews.set(r.items[0]?.ward ?? r.code!, r);
  return s;
}
const stats = (patients: Patient[], c?: Cutoffs, rv?: number[]) => {
  const w = ward("W1", patients);
  return wardStats(state([w], rv ? [review("W1", rv)] : []), w, c);
};

describe("wardStats: patients needing a medicines history (Hx)", () => {
  it("no status, or an unrecognised one, counts as Hx", () => {
    const st = stats([
      pt({ inHrs: 1 }),
      pt({ inHrs: 1, code: "XYZ", bed: "7" }),
      pt({ inHrs: 1, code: "PRC" }),
    ]);
    expect(st.pts).toBe(3);
    expect(st.hx).toBe(2);
    expect(st.unknown).toEqual(["XYZ"]);
    expect(st.PRC).toBe(1);
  });

  it("time bands start at 18, 24 and 48 hrs (inclusive); under 18 hrs only in Total", () => {
    const hrs = [0, 17.99, 18, 23.99, 24, 47.99, 48, 500];
    const st = stats(hrs.map((h) => pt({ inHrs: h })));
    expect([st.hx, st.hx18, st.hx24, st.hx48]).toEqual([8, 2, 2, 2]);
  });

  it("admitted after the report was run: in Total only", () => {
    const st = stats([pt({ inHrs: -2 })]);
    expect([st.hx, st.hx18, st.hx24, st.hx48]).toEqual([1, 0, 0, 0]);
    expect(st.noAdmit).toEqual([]);
  });

  it("no admission date or no report date: listed in noAdmit, in Total only", () => {
    const st = stats([pt({ inHrs: null, bed: "3" })]);
    expect([st.hx, st.hx18, st.hx24, st.hx48]).toEqual([1, 0, 0, 0]);
    expect(st.noAdmit).toEqual(["3"]);
    const w = {
      ...ward("W1", [pt({ inHrs: 30, bed: "4" })]),
      reportDate: null,
    };
    expect(wardStats(state([w]), w).noAdmit).toEqual(["4"]);
  });

  it("recognised statuses are not Hx and have no admission band", () => {
    const st = stats(
      ["UQ", "Q", "PRI", "TMR", "PRC"].map((code) => pt({ inHrs: 30, code })),
    );
    expect([st.hx, st.hx24]).toEqual([0, 0]);
    expect([st.UQ, st.Q, st.PRI, st.TMR, st.PRC]).toEqual([1, 1, 1, 1, 1]);
  });

  it("every patient is counted exactly once: Hx plus each status adds up to Pts", () => {
    const codes = [undefined, "UQ", "Q", "PRI", "TMR", "PRC", "ABC", "uq"];
    const st = stats(codes.map((code, i) => pt({ inHrs: i * 10, code })));
    const sum = ["hx", "UQ", "Q", "PRI", "TMR", "PRC"].reduce(
      (a, k) => a + (st[k] as number),
      0,
    );
    expect(sum).toBe(st.pts);
  });

  it("custom bands", () => {
    const c = {
      ...BUILTIN_CUTOFFS,
      hx: { ...BUILTIN_CUTOFFS.hx, at: [6, 12] },
    };
    const st = stats(
      [5, 6, 11, 12, 100].map((h) => pt({ inHrs: h })),
      c,
    );
    expect([st.hx, st.hx6, st.hx12]).toEqual([5, 2, 2]);
    expect(st.hx18).toBeUndefined();
  });
});

describe("wardStats: review status ages", () => {
  it("PRI over 24 hrs: strictly more than the cut-off", () => {
    const st = stats(
      [23.9, 24, 24.01, 100].map((h) => pt({ code: "PRI", statusHrs: h })),
    );
    expect([st.PRI, st.pri24]).toEqual([4, 2]);
  });
  it("only PRI counts towards PRI >24 hrs", () => {
    expect(stats([pt({ code: "Q", statusHrs: 100 })]).pri24).toBe(0);
  });
  it("Not r/v over 1 week: any recognised status, strictly more than 7 days", () => {
    const st = stats([
      pt({ code: "PRC", statusHrs: 7 * 24 }),
      pt({ code: "PRC", statusHrs: 7 * 24 + 0.1 }),
      pt({ code: "UQ", statusHrs: 30 * 24 }),
      pt({ code: "XYZ", statusHrs: 30 * 24 }),
    ]);
    expect(st.notRv).toBe(2);
  });
  it("directorate cut-offs", () => {
    const c = {
      ...BUILTIN_CUTOFFS,
      pri: { ...BUILTIN_CUTOFFS.pri, at: [12] },
      notRv: { ...BUILTIN_CUTOFFS.notRv, at: [3] },
    };
    const st = stats(
      [
        pt({ code: "PRI", statusHrs: 12.5 }),
        pt({ code: "PRI", statusHrs: 11 }),
        pt({ code: "PRC", statusHrs: 3 * 24 + 1 }),
      ],
      c,
    );
    expect([st.pri24, st.notRv]).toEqual([1, 1]);
  });
});

describe("wardStats: unreviewed items", () => {
  it("no review list: marked missing, shown as a dash", () => {
    const st = stats([pt({})]);
    expect(st.revMissing).toBe(true);
    expect([st.unrev, st.unrev48, st.unrev7]).toEqual([0, 0, 0]);
  });
  it("ages from the review list's run time, strictly over 48 hrs and 7 days", () => {
    const st = stats(
      [pt({})],
      undefined,
      [0, 47.9, 48, 48.1, 168, 168.1, 1000],
    );
    expect(st.revMissing).toBe(false);
    expect([st.unrev, st.unrev48, st.unrev7]).toEqual([7, 4, 2]);
  });
  it("a review list with no items for the ward is not missing", () => {
    const w = ward("W1", [pt({})]);
    const s = state([w]);
    s.reviews.set("W1", { items: [], reportDate: REPORT, file: "r.txt" });
    const st = wardStats(s, w);
    expect([st.revMissing, st.unrev]).toEqual([false, 0]);
  });
  it("directorate cut-offs", () => {
    const st = stats(
      [pt({})],
      { ...BUILTIN_CUTOFFS, unrev: { ...BUILTIN_CUTOFFS.unrev, at: [12, 24] } },
      [11, 13, 25],
    );
    expect([st.unrev, st.unrev48, st.unrev7]).toEqual([3, 2, 1]);
  });
  it("a review list run more than 1 hr from the ward list is ignored", () => {
    const w = ward("W1", [pt({})]);
    const late = new Date(+REPORT + 61 * 60e3);
    const st = wardStats(state([w], [review("W1", [100], late)]), w);
    expect(st.revMissing).toBe(true);
    const ok = new Date(+REPORT + 60 * 60e3);
    expect(wardStats(state([w], [review("W1", [100], ok)]), w).unrev).toBe(1);
  });
});

describe("combined wards", () => {
  const dir = [
    dirEntry("EAU-SR", "Medicine", { partOf: "EAU" }),
    dirEntry("EAU:1-3", "Medicine", { partOf: "EAU" }),
    dirEntry("DGB26", "Medicine"),
  ];
  it("add up the parts' patients, totals and unreviewed items", () => {
    const a = ward("EAU:1-3", [pt({ inHrs: 30 }), pt({ code: "PRC" })]);
    const b = ward("EAU-SR", [pt({ inHrs: 50 })]);
    const s = state(
      [a, b, ward("DGB26", [])],
      [review("EAU-SR", [1]), review("EAU:1-3", [50, 200])],
      dir,
    );
    const v = combined(s);
    const eau = v.wards.get("EAU") as Ward;
    expect(v.wards.has("EAU-SR")).toBe(false);
    expect(eau.parts).toEqual(["EAU:1-3", "EAU-SR"]);
    expect(eau.reportedTotal).toBe(3);
    // Patients in directory order of their part
    expect(eau.patients.map((p) => p.part)).toEqual([
      "EAU-SR",
      "EAU:1-3",
      "EAU:1-3",
    ]);
    const st = wardStats(s, eau);
    expect([st.pts, st.hx, st.hx24, st.hx48, st.PRC]).toEqual([3, 2, 1, 1, 1]);
    expect([st.unrev, st.unrev48, st.unrev7]).toEqual([3, 2, 1]);
    expect(visibleWards(s, "Medicine").map((w) => w.code)).toEqual([
      "EAU",
      "DGB26",
    ]);
  });
  it("a part with no printed total leaves the combined total unknown", () => {
    const a = { ...ward("EAU:1-3", [pt({})]), reportedTotal: null };
    const s = state([a, ward("EAU-SR", [pt({})])], [], dir);
    expect((combined(s).wards.get("EAU") as Ward).reportedTotal).toBeNull();
  });
  it("directory wards with no ward list are shown closed", () => {
    const s = state([ward("DGB26", [pt({})])], [], dir);
    expect(visibleWards(s, "Medicine")).toEqual([
      { code: "EAU", closed: true },
      expect.objectContaining({ code: "DGB26" }),
    ]);
  });
});

describe("workload table", () => {
  const dir = [
    dirEntry("W1", "Medicine"),
    dirEntry("W2", "Medicine"),
    dirEntry("W3", "Medicine"),
  ];
  const make = () =>
    state(
      [
        ward("W1", [
          pt({ inHrs: 30 }),
          pt({ code: "PRI", statusHrs: 30 }),
          pt({ code: "UQ" }),
        ]),
        ward("W2", [
          pt({ inHrs: 5 }),
          pt({ inHrs: 60 }),
          pt({ code: "PRC", statusHrs: 200 }),
        ]),
      ],
      [review("W1", [1, 60, 200])],
      dir,
    );
  const view = { directorate: "Medicine", includeStaff: false, columns: {} };

  it("rows hold each ward's counts in column order, closed wards marked", () => {
    const rows = buildRows(make(), view);
    expect(rows[0]).toEqual([
      "Ward",
      "Specialty",
      "Pts",
      ...statCols().map((c) => c.text),
    ]);
    const col = (r: string[], text: string) => r[rows[0].indexOf(text)];
    const [w1, w2, w3] = rows.slice(1);
    expect([
      col(w1, "Pts"),
      col(w1, "Hx"),
      col(w1, "Hx 24-48 hrs"),
      col(w1, "UQ"),
      col(w1, "PRI"),
      col(w1, "PRI >24 hrs"),
    ]).toEqual(["3", "1", "1", "1", "1", "1"]);
    expect([
      col(w1, "Unreviewed"),
      col(w1, "Unreviewed >48 hrs"),
      col(w1, "Unreviewed >7 days"),
    ]).toEqual(["3", "2", "1"]);
    // Hx Total shows 0; other zeros are blank; no review list: "-"
    expect([
      col(w2, "Hx"),
      col(w2, "Hx >48 hrs"),
      col(w2, "UQ"),
      col(w2, "Not r/v >1 week"),
      col(w2, "Unreviewed"),
    ]).toEqual(["2", "1", "", "1", "-"]);
    expect(w3.slice(0, 4)).toEqual(["W3", "", "Closed", ""]);
    expect(rows).toHaveLength(4);
  });

  it("the Total row adds up every ward's figures", () => {
    const s = make();
    const html = buildHTML(s, view, true);
    const totalRow = html.slice(html.lastIndexOf("<tr>"));
    const cells = [...totalRow.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(
      (m) => m[1],
    );
    const rows = buildRows(s, view);
    const sums = rows[0]
      .slice(2)
      .map((_, i) =>
        rows.slice(1).reduce((a, r) => a + (Number(r[i + 2]) || 0), 0),
      );
    expect(cells[0]).toBe("Total");
    expect(cells.slice(1).map((c) => Number(c) || 0)).toEqual(sums);
    expect(cells[1]).toBe("6");
  });

  it("Total shows a dash for unreviewed items only when no ward has a review list", () => {
    const s = state([ward("W1", [pt({})]), ward("W2", [pt({})])], [], dir);
    const html = buildHTML(s, view, true);
    expect(html.slice(html.lastIndexOf("<tr>"))).toContain("&ndash;");
  });

  it("columns switched off are left out of every output", () => {
    const v = {
      ...view,
      columns: { "dir:Medicine": { UQ: false, specialty: false } },
    };
    const rows = buildRows(make(), v);
    expect(rows[0]).not.toContain("UQ");
    expect(rows[0]).not.toContain("Specialty");
    expect(buildHTML(make(), v, false)).not.toContain(">UQ</th>");
  });

  it("directorate cut-offs change the headings and the counts", () => {
    const s = make();
    loadList(
      s,
      "dset",
      [{ directorate: "Medicine", hxBands: [4, 24], unrevHrs: 12 }],
      null,
    );
    expect(cutoffsFor(s, "Medicine").hx.at).toEqual([4, 24]);
    const rows = buildRows(s, view);
    expect(rows[0]).toContain("Hx 4-24 hrs");
    expect(rows[0]).toContain("Unreviewed >12 hrs");
    const w2 = rows[2];
    expect(w2[rows[0].indexOf("Hx 4-24 hrs")]).toBe("1");
    expect(w2[rows[0].indexOf("Hx >24 hrs")]).toBe("1");
  });

  it("text is tab-separated rows; CSV is quoted, CRLF and starts with a BOM", () => {
    const s = make();
    s.edits.W1 = {
      medBords: null,
      am: 'Jo "AM", lead',
      pm: "",
      comment: "a\nb",
    };
    const v = { ...view, includeStaff: true };
    const rows = buildRows(s, v);
    expect(buildText(s, v)).toBe(rows.map((r) => r.join("\t")).join("\n"));
    const csv = buildCSV(s, v);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv).toContain('"Jo ""AM"", lead"');
    // Line breaks typed in a box become " / "
    expect(csv).toContain("a / b");
    expect(csv.slice(1).split("\r\n")).toHaveLength(rows.length + 1);
  });

  it("CSV file name: directorate and latest report date", () => {
    expect(csvName(make(), view)).toBe("Medicine_2026NOV02.csv");
    expect(csvName(make(), { ...view, directorate: "__all" })).toBe(
      "All wards_2026NOV02.csv",
    );
  });
});
