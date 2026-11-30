// Directorate settings: each directorate's default columns and time
// cut-offs, falling back to the Default row ("*") and then the built-in
// values (which give the legacy table unchanged).
import { describe, expect, it } from "vitest";
import { loadLists } from "../support/lists";
import { DATA_DIR } from "../support/paths";
import {
  buildHTML,
  buildText,
  BUILTIN_CUTOFFS,
  columnShown,
  createState,
  cutoffsFor,
  directorateOptions,
  draftOf,
  dsetChanges,
  knownDirectorates,
  NO_DIRECTORATE,
  visibleWards,
  gridLayout,
  layoutGrid,
  loadList,
  setDirSettings,
  DEFAULT_STAFF_LAYOUT,
  staffKeyFor,
  staffLayoutFor,
  staffProblem,
  statCols,
  validateDraft,
  wardStats,
  type Patient,
  type State,
} from "../../src/core";

const REPORT = new Date(2026, 9, 26, 12, 0);
const hoursAgo = (h: number) => new Date(REPORT.getTime() - h * 3600e3);
const patient = (
  bed: string,
  admittedHrsAgo: number,
  status: Patient["status"] = null,
): Patient => ({
  bed,
  status,
  admitDate: "",
  admitTime: null,
  consultant: "",
  admitted: hoursAgo(admittedHrsAgo),
});

// Two wards: A1 (Medicine) and S1 (Surgery)
function state(settings: unknown[] = []): State {
  const s = createState();
  loadList(
    s,
    "dir",
    [
      { ward: "A1", display: "A1", specialty: "", directorate: "Medicine" },
      { ward: "S1", display: "S1", specialty: "", directorate: "Surgery" },
    ],
    "ward_directory.js",
  );
  loadList(s, "dset", settings, "directorate_settings.js");
  const pri = (h: number) => ({ code: "PRI", date: hoursAgo(h), comment: "" });
  for (const code of ["A1", "S1"])
    s.wards.set(code, {
      code,
      file: "wl.txt",
      withHx: false,
      reportedTotal: null,
      reportDate: REPORT,
      patients: [
        patient("1", 2),
        patient("2", 8),
        patient("3", 14),
        patient("4", 20),
        patient("5", 30),
        patient("6", 60),
        patient("7", 100, pri(30)),
        patient("8", 100, pri(60)),
        patient("9", 400, {
          code: "PRC",
          date: hoursAgo(24 * 10),
          comment: "",
        }),
      ],
    });
  return s;
}
const view = (directorate: string, columns = {}) => ({
  directorate,
  includeStaff: false,
  columns,
});

describe("directorate settings", () => {
  it("built-in cut-offs give the legacy columns", () => {
    expect(statCols(BUILTIN_CUTOFFS).map((c) => [c.key, c.text])).toEqual(
      statCols().map((c) => [c.key, c.text]),
    );
    expect(statCols().map((c) => c.text)).toEqual([
      "Hx",
      "Hx 18-24 hrs",
      "Hx 24-48 hrs",
      "Hx >48 hrs",
      "UQ",
      "Q",
      "PRI",
      "PRI >24 hrs",
      "TMR",
      "PRC",
      "Not r/v >1 week",
      "Unreviewed",
      "Unreviewed >48 hrs",
      "Unreviewed >7 days",
    ]);
    const s = state();
    const st = wardStats(s, s.wards.get("A1")!);
    expect([st.hx, st.hx18, st.hx24, st.hx48, st.pri24, st.notRv]).toEqual([
      6, 1, 1, 1, 2, 1,
    ]);
  });

  it("a directorate's own cut-offs, then the Default row's, then built-in", () => {
    const s = state([
      { directorate: "*", priHrs: 48 },
      { directorate: "Surgery", hxBands: [6, 12, 18, 24, 48], notRvDays: 14 },
    ]);
    const pri48 = { at: [48], unit: "hrs", style: "bands" };
    expect(cutoffsFor(s, "Surgery")).toEqual({
      ...BUILTIN_CUTOFFS,
      hx: { at: [6, 12, 18, 24, 48], unit: "hrs", style: "bands" },
      pri: pri48,
      notRv: { at: [14], unit: "days", style: "bands" },
      unrev: BUILTIN_CUTOFFS.unrev,
    });
    expect(cutoffsFor(s, "Medicine")).toEqual({
      ...BUILTIN_CUTOFFS,
      pri: pri48,
    });
    // Directorate names are matched ignoring case; All loaded wards uses
    // the Default row
    expect(cutoffsFor(s, "surgery").notRv.at).toEqual([14]);
    expect(cutoffsFor(s, "__all")).toEqual(cutoffsFor(s, "Medicine"));

    const st = wardStats(s, s.wards.get("S1")!, cutoffsFor(s, "Surgery"));
    expect([st.hx6, st.hx12, st.hx18, st.hx24, st.hx48]).toEqual([
      1, 1, 1, 1, 1,
    ]);
    expect(st.pri24).toBe(1);
    expect(st.notRv).toBe(0);

    const html = buildHTML(s, view("Surgery"), false);
    expect(html).toContain("<th>6&ndash;12<br>hrs</th>");
    expect(html).toContain("<th>Not r/v<br>&gt;2 weeks</th>");
    expect(html).toContain("<th>PRI<br>&gt;48 hrs</th>");
    expect(buildText(s, view("Surgery")).split("\n")[0]).toContain(
      "Hx 6-12 hrs\tHx 12-18 hrs\tHx 18-24 hrs\tHx 24-48 hrs\tHx >48 hrs",
    );
    expect(buildHTML(s, view("Medicine"), false)).not.toContain("6&ndash;12");
  });

  it("columns: this computer, then directorate settings, then older choices, then built-in", () => {
    const s = state([
      { directorate: "*", columns: { pts: false } },
      { directorate: "Medicine", columns: { specialty: false, pts: true } },
    ]);
    const prefs = {
      general: { specialty: true, UQ: false, hx18: false },
      "dir:Medicine": { hx18: true },
    };
    const med = columnShown(s, prefs, "Medicine");
    expect(med("specialty")).toBe(false); // directorate settings beat older choices
    expect(med("pts")).toBe(true); // own row beats the Default row
    expect(med("hx18")).toBe(true); // this computer's choice for Medicine
    expect(med("UQ")).toBe(false); // older choice where settings say nothing
    expect(med("Q")).toBe(true); // built-in
    const all = columnShown(s, prefs, "__all");
    expect(all("pts")).toBe(false);
    expect(all("hx18")).toBe(false);
    expect(buildHTML(s, view("Medicine"), false)).not.toContain(
      '<th rowspan="2">Specialty</th>',
    );
  });

  it("values that can't be used are ignored and reported", () => {
    const s = createState();
    setDirSettings(
      s,
      [
        { directorate: "*", hxBands: [24, 18], priHrs: 0 },
        { directorate: "Medicine", unrevDays: 3, columns: { pts: "no" } },
        { directorate: "medicine", priHrs: 5 },
      ],
      "x",
    );
    // An older file's unrevDays is read with the built-in 48 hrs
    const unrev = { at: [48, 72], unit: "hrs", style: "over" };
    expect(s.dirSettings).toEqual([
      { directorate: "*" },
      { directorate: "Medicine", unrev, columns: {} },
    ]);
    expect(s.dsetProblems).toHaveLength(2);
    expect(cutoffsFor(s, "Medicine")).toEqual({ ...BUILTIN_CUTOFFS, unrev });
  });

  it("the built-in staffing table survives being edited unchanged", () => {
    expect(gridLayout(layoutGrid(DEFAULT_STAFF_LAYOUT))).toEqual(
      DEFAULT_STAFF_LAYOUT,
    );
  });

  it("the shipped settings give Surgery the legacy four-column table", async () => {
    const s = state((await loadLists(DATA_DIR)).items.dset);
    expect(s.dsetProblems).toEqual([]);
    // The layout the legacy tool (and earlier copies) built in for Surgery
    expect(staffLayoutFor(s, "Surgery")).toEqual({
      perRow: 2,
      fields: [
        ["coord", "Co-ordinator"],
        ["mrPharm", "Meds Rec Pharmacist"],
        ["latePharm", "Late pharmacists"],
        ["mrTech", "Meds Rec IMM Tech"],
        ["lateCover", "Late ward cover"],
        ["mrTrainee", "Meds Rec Trainee"],
        [null, ""],
        [
          "pmLong",
          'PM long stay reviews<br><i style="font-weight:normal">[from SSEH lunch cover]</i>',
        ],
      ],
    });
    // Everything else: the single built-in table
    expect(staffLayoutFor(s, "Medicine")).toEqual(DEFAULT_STAFF_LAYOUT);
    expect(staffLayoutFor(s, "__all")).toEqual(DEFAULT_STAFF_LAYOUT);
  });

  it("staffing table: own, then Default row's, then built-in", () => {
    const grid = {
      perRow: 3,
      cells: [
        { key: "coord", label: "Lead & co-ordinator" },
        { blank: true },
        { key: "box:ward-cover", label: "Ward cover", note: "until 5pm" },
      ],
    };
    const s = state([{ directorate: "Medicine", staff: grid }]);
    s.staff.coord = "Sam";
    const staffView = (d: string) => ({ ...view(d), includeStaff: true });
    const html = buildHTML(s, staffView("Medicine"), true);
    expect(html).toContain(">Lead &amp; co-ordinator</th>");
    expect(html).toContain(
      'Ward cover<br><i style="font-weight:normal">until 5pm</i></th>',
    );
    expect(html).toContain("background:#808080;");
    expect(html).toContain(">Sam</td>");
    // A new box starts as n/a, like the built-in ones
    expect(buildText(s, staffView("Medicine")).split("\n").slice(0, 2)).toEqual(
      ["Lead & co-ordinator\tSam", "Ward cover until 5pm\tn/a"],
    );
    // Surgery has no table of its own and the Default row none: built-in
    expect(staffLayoutFor(s, "Surgery")).toEqual(DEFAULT_STAFF_LAYOUT);
    // A Default row table is used wherever a directorate has none
    const s2 = state([{ directorate: "*", staff: grid }]);
    expect(staffLayoutFor(s2, "Surgery")).toEqual(gridLayout(grid));
    expect(staffLayoutFor(s2, "__all")).toEqual(gridLayout(grid));
  });

  it("staffing tables that can't be used are ignored and reported", () => {
    expect(
      staffProblem({ perRow: 5, cells: [{ key: "a", label: "A" }] }),
    ).not.toBe("");
    expect(staffProblem({ perRow: 2, cells: [{ blank: true }] })).not.toBe("");
    expect(
      staffProblem({
        perRow: 2,
        cells: [
          { key: "a", label: "A" },
          { key: "a", label: "B" },
        ],
      }),
    ).not.toBe("");
    expect(
      staffProblem({ perRow: 2, cells: [{ key: "a", label: " " }] }),
    ).not.toBe("");
    const s = createState();
    setDirSettings(
      s,
      [{ directorate: "Medicine", staff: { perRow: 0, cells: [] } }],
      "x",
    );
    expect(s.dirSettings).toEqual([{ directorate: "Medicine" }]);
    expect(s.dsetProblems?.[0]).toMatch(/staffing table/);
    expect(staffKeyFor("  Late Ward Cover! ")).toBe("box:late-ward-cover");
  });

  it("the editor lists the Default row, then every known directorate", () => {
    const s = state([
      { directorate: "Surgery", hxBands: [12, 24] },
      { directorate: "*", priHrs: 36 },
      { directorate: "Theatres" },
    ]);
    const draft = draftOf(s, "dset");
    expect(
      draft.map((r) => [r.directorate, r._fixed ?? false, r._listed ?? false]),
    ).toEqual([
      ["*", true, false],
      ["Care of the Elderly", false, true],
      ["Emergency Care", false, true],
      ["Medicine", false, true],
      ["Paediatrics", false, true],
      ["STDH", false, true],
      ["Surgery", false, true],
      // Added on the settings page: not built in or in the Ward directory
      ["Theatres", false, false],
    ]);
    expect(draft[6].hx).toEqual({ at: [12, 24], unit: "hrs", style: "bands" });
    expect(draft[3].hx).toBeUndefined();
  });

  it("the editor saves only the rows that set something, or are new names", () => {
    const s = state([{ directorate: "*", priHrs: 36 }]);
    const draft = draftOf(s, "dset");
    const row = (n: string) => draft.find((r) => r.directorate === n)!;
    row("Medicine").unrev = { at: [24, 72], unit: "hrs", style: "bands" };
    row("Emergency Care").columns = { pts: false };
    const rows = [...draft, { directorate: "Theatres", _new: true }];
    const ok = validateDraft("dset", rows, []);
    expect(ok.errors).toEqual([]);
    expect(ok.items).toEqual([
      { directorate: "*", pri: { at: [36], unit: "hrs", style: "bands" } },
      { directorate: "Emergency Care", columns: { pts: false } },
      {
        directorate: "Medicine",
        unrev: { at: [24, 72], unit: "hrs", style: "bands" },
      },
      { directorate: "Theatres" },
    ]);
    // A name only the (unsaved) ward directory uses needs no row either
    expect(
      validateDraft(
        "dset",
        [{ directorate: "Wards X" }],
        [{ directorate: "Wards X" }],
      ).items,
    ).toEqual([]);

    const set = (at: unknown, unit = "hrs", style = "bands") => ({
      at,
      unit,
      style,
    });
    const bad = validateDraft(
      "dset",
      [
        draft[0],
        { directorate: "A", hx: set([24, 18]) },
        { directorate: "B", pri: set([0]) },
        { directorate: "C", notRv: set([3], "weeks") },
        { directorate: "D", unrev: set([1, 2, 3, 4, 5, 6, 7, 8, 9]) },
        { directorate: "E", unrev: set([4], "hrs", "both") },
        { directorate: "F" },
        { directorate: "f" },
        { directorate: "*" },
      ],
      [],
    );
    expect([...bad.bad]).toEqual([1, 2, 3, 4, 5, 7, 8]);
    // An Hx band may start at 0 hrs
    expect(
      validateDraft("dset", [{ directorate: "A", hx: set([0, 24]) }], [])
        .errors,
    ).toEqual([]);
  });

  it("old files' Unreviewed cut-offs take the missing one from the Default row", () => {
    const s = state([
      { directorate: "*", unrevHrs: 36, unrevDays: 14 },
      { directorate: "Medicine", unrevHrs: 24 },
      { directorate: "Surgery", unrevDays: 2 },
    ]);
    const over = (at: number[]) => ({ at, unit: "hrs", style: "over" });
    expect(cutoffsFor(s, "__all").unrev).toEqual(over([36, 336]));
    expect(cutoffsFor(s, "Medicine").unrev).toEqual(over([24, 336]));
    expect(cutoffsFor(s, "Surgery").unrev).toEqual(over([36, 48]));
    expect(buildText(s, view("__all")).split("\n")[0]).toContain(
      "Unreviewed >36 hrs\tUnreviewed >14 days",
    );
  });

  it("each kind can have several cut-offs, as bands or as overlapping columns", () => {
    const s = state([
      {
        directorate: "Medicine",
        pri: { at: [24, 48], unit: "hrs", style: "bands" },
        notRv: { at: [3, 7], unit: "days", style: "bands" },
        hx: { at: [12, 24], unit: "hrs", style: "over" },
      },
      {
        directorate: "Surgery",
        notRv: { at: [7, 14], unit: "days", style: "over" },
        hx: { at: [1], unit: "days", style: "bands" },
      },
    ]);
    const med = statCols(cutoffsFor(s, "Medicine"));
    expect(med.map((c) => [c.key, c.text])).toEqual([
      ["hx", "Hx"],
      ["hx12o", "Hx >12 hrs"],
      ["hx24o", "Hx >24 hrs"],
      ["UQ", "UQ"],
      ["Q", "Q"],
      ["PRI", "PRI"],
      ["pri24", "PRI 24-48 hrs"],
      ["pri2", "PRI >48 hrs"],
      ["TMR", "TMR"],
      ["PRC", "PRC"],
      ["notRv", "Not r/v 3-7 days"],
      ["notRv2", "Not r/v >1 week"],
      ["unrev", "Unreviewed"],
      ["unrev48", "Unreviewed >48 hrs"],
      ["unrev7", "Unreviewed >7 days"],
    ]);
    // PRI patients 30 and 60 hrs old; PRC 10 days ago; Hx at 14, 20, 30
    // and 60 hrs (and 2 and 8, under every cut-off)
    const st = wardStats(s, s.wards.get("A1")!, cutoffsFor(s, "Medicine"));
    expect([st.hx12o, st.hx24o, st.pri24, st.pri2]).toEqual([4, 2, 1, 1]);
    // Statuses 30 hrs, 60 hrs and 10 days old: only the PRC is over 3 days
    expect([st.notRv, st.notRv2]).toEqual([0, 1]);

    const sur = statCols(cutoffsFor(s, "Surgery"));
    expect(
      sur.filter((c) => c.group !== "Unreviewed items").map((c) => c.label),
    ).toContain("Not r/v<br>&gt;2 weeks");
    expect(sur.find((c) => c.key === "hx1d")?.label).toBe("&gt;1<br>day");
    const st2 = wardStats(s, s.wards.get("S1")!, cutoffsFor(s, "Surgery"));
    expect([st2.hx1d, st2.notRv, st2.notRv2]).toEqual([2, 1, 0]);
  });

  it("UQ, Q and TMR can have cut-offs, and any kind can have none", () => {
    const s = state([
      {
        directorate: "Medicine",
        uq: { at: [24], unit: "hrs", style: "bands" },
        q: { at: [1, 2], unit: "days", style: "over" },
        tmr: { at: [12], unit: "hrs", style: "bands" },
        hx: { at: [], unit: "hrs", style: "bands" },
        pri: { at: [], unit: "hrs", style: "bands" },
        notRv: { at: [], unit: "days", style: "bands" },
        unrev: { at: [], unit: "hrs", style: "over" },
      },
    ]);
    expect(s.dsetProblems).toEqual([]);
    const c = cutoffsFor(s, "Medicine");
    expect(statCols(c).map((col) => [col.key, col.text])).toEqual([
      ["hx", "Hx"],
      ["UQ", "UQ"],
      ["uq1", "UQ >24 hrs"],
      ["Q", "Q"],
      ["q1", "Q >1 day"],
      ["q2", "Q >2 days"],
      ["PRI", "PRI"],
      ["TMR", "TMR"],
      ["tmr1", "TMR >12 hrs"],
      ["PRC", "PRC"],
      ["unrev", "Unreviewed"],
    ]);
    const status = (code: string, h: number) => ({
      code,
      date: hoursAgo(h),
      comment: "",
    });
    s.wards.get("A1")!.patients = [
      patient("1", 100, status("UQ", 10)),
      patient("2", 100, status("UQ", 30)),
      patient("3", 100, status("Q", 30)),
      patient("4", 100, status("Q", 50)),
      patient("5", 100, status("TMR", 20)),
      patient("6", 100, status("PRC", 50)),
      patient("7", 100),
    ];
    const st = wardStats(s, s.wards.get("A1")!, c);
    expect([st.hx, st.UQ, st.uq1, st.Q, st.q1, st.q2, st.TMR, st.tmr1]).toEqual(
      [1, 2, 1, 2, 2, 1, 1, 1],
    );
    expect(buildHTML(s, view("Medicine"), false)).toContain(
      "<th>UQ<br>&gt;24 hrs</th>",
    );
    // The Default row (and other directorates) keep the legacy columns
    expect(statCols(cutoffsFor(s, "Surgery")).map((col) => col.key)).toEqual(
      statCols().map((col) => col.key),
    );
    expect(
      validateDraft(
        "dset",
        [{ directorate: "A", uq: { at: [], unit: "hrs", style: "bands" } }],
        [],
      ).errors,
    ).toEqual([]);
  });

  it("dsetChanges lists each change, old and new, with the new headings", () => {
    const s = state([{ directorate: "*", priHrs: 36 }]);
    const changes = dsetChanges(s, [
      { directorate: "*" },
      {
        directorate: "Medicine",
        pri: { at: [24, 48], unit: "hrs", style: "bands" },
      },
      { directorate: "Theatres" },
    ]);
    expect(changes).toEqual([
      {
        directorate: "Default",
        lines: ["PRI patients: >36 hrs (bands) → built-in: >24 hrs (bands)"],
        headings:
          "Hx time bands: 18-24 hrs, 24-48 hrs, >48 hrs; UQ patients: no cut-offs; Q patients: no cut-offs; PRI patients: >24 hrs; TMR patients: no cut-offs; Patients not r/v: >1 week; Unreviewed meds: >48 hrs, >7 days",
      },
      {
        directorate: "Medicine",
        lines: ["PRI patients: same as Default → 24-48 hrs, >48 hrs (bands)"],
        headings:
          "Hx time bands: 18-24 hrs, 24-48 hrs, >48 hrs; UQ patients: no cut-offs; Q patients: no cut-offs; PRI patients: 24-48 hrs, >48 hrs; TMR patients: no cut-offs; Patients not r/v: >1 week; Unreviewed meds: >48 hrs, >7 days",
      },
      { directorate: "Theatres", lines: ["New directorate."], headings: "" },
    ]);
    expect(
      dsetChanges(s, [{ directorate: "*", pri: s.dirSettings[0].pri }]),
    ).toEqual([]);
  });

  it("wards with No directorate are only in All loaded wards", () => {
    const s = state();
    loadList(
      s,
      "dir",
      [
        { ward: "A1", display: "A1", specialty: "", directorate: "Medicine" },
        {
          ward: "S1",
          display: "S1",
          specialty: "",
          directorate: NO_DIRECTORATE,
        },
      ],
      "ward_directory.js",
    );
    expect(directorateOptions(s)).toEqual([
      ["Medicine", "Medicine"],
      ["__all", "All loaded wards"],
    ]);
    const codes = (sel: string) => visibleWards(s, sel).map((w) => w.code);
    expect(codes("__all")).toEqual(["A1", "S1"]);
    expect(codes("__none")).toEqual([]);
    expect(codes(NO_DIRECTORATE)).toEqual([]);
    expect(knownDirectorates(s, ["Theatres", "medicine"])).toEqual([
      "Care of the Elderly",
      "Emergency Care",
      "Medicine",
      "Paediatrics",
      "STDH",
      "Surgery",
      "Theatres",
    ]);
  });
});
