// Surgical wards: ticked in the ward directory, they decide where medical
// boarders are found and where the Boarders column is shown by default.
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildHTML,
  createState,
  hasSurgicalWard,
  loadList,
  medicalBoarders,
  readReportFiles,
  setDirectory,
  validateDraft,
  visibleWards,
  type State,
} from "../../src/core";
import { loadLists, type Lists } from "../support/lists.js";
import { loadDocs, mockFile } from "../support/load.js";

let lists: Lists;
beforeAll(async () => {
  lists = await loadLists();
});

const ward = (code: string, directorate: string, surgical?: boolean) => ({
  ward: code,
  display: code,
  specialty: "",
  directorate,
  ...(surgical === undefined ? {} : { surgical }),
});

async function loaded(dir: Record<string, unknown>[]): Promise<State> {
  const s = createState();
  loadList(s, "dir", dir, "ward_directory.js");
  loadList(s, "surg", lists.items.surg, "surgeon_mnemonics.js");
  const { docs } = await readReportFiles([mockFile("surgicalwardlist.txt")], {
    pdfjs: null,
  });
  loadDocs(s, docs);
  return s;
}

const view = (directorate: string) => ({
  directorate,
  includeStaff: false,
  columns: {},
});
const boarderBox = (html: string, code: string) =>
  new RegExp(`data-ward="${code}" data-key="medBords" value="([^"]*)"`).exec(
    html,
  )?.[1];
const wardIn = (s: State, sel: string, code: string) =>
  visibleWards(s, sel).find((w) => w.code === code)!;

describe("surgical wards", () => {
  it("a directory saved without the tick box: Surgery wards, Ward 1 and SCIP", () => {
    const s = createState();
    setDirectory(
      s,
      [
        ward("DGC30", "Surgery"),
        ward("STWARD1", "STDH"),
        ward("STSURGIP", "STDH"),
        ward("STWARD2", "STDH"),
        ward("DGB26", "Medicine"),
      ],
      null,
    );
    expect(s.directory.map((d) => [d.ward, d.surgical])).toEqual([
      ["DGC30", true],
      ["STWARD1", true],
      ["STSURGIP", true],
      ["STWARD2", false],
      ["DGB26", false],
    ]);
  });

  it("the tick box wins over the directorate", () => {
    const s = createState();
    setDirectory(
      s,
      [
        ward("DGC30", "Surgery", false),
        ward("STWARD1", "STDH", false),
        ward("STWARD2", "STDH", true),
      ],
      null,
    );
    expect(s.directory.map((d) => d.surgical)).toEqual([false, false, true]);
  });

  it("the built-in directory ticks Surgery wards, Ward 1 and SCIP", () => {
    const s = createState();
    loadList(s, "dir", lists.items.dir, null);
    const ticked = s.directory.filter((d) => d.surgical);
    expect(ticked.map((d) => d.ward)).toContain("STWARD1");
    expect(ticked.map((d) => d.ward)).toContain("STSURGIP");
    expect(
      s.directory
        .filter((d) => d.directorate === "Surgery")
        .every((d) => d.surgical),
    ).toBe(true);
    expect(
      ticked.every((d) => d.directorate === "Surgery" || /^ST/.test(d.ward)),
    ).toBe(true);
  });

  it("saving writes the tick box for every ward", () => {
    const rows = [
      { ...ward("A1", "STDH"), surgical: true },
      { ...ward("A2", "STDH"), surgical: false },
      { ...ward("A3", "STDH"), surgical: "" },
      {
        ward: "",
        display: "",
        specialty: "",
        directorate: "",
        partOf: "",
        surgical: false,
      },
    ];
    const { items, errors } = validateDraft("dir", rows, rows);
    expect(errors).toEqual([]);
    expect(items.map((i) => i.surgical)).toEqual([true, false, false]);
  });

  it("finds boarders on surgical wards outside Surgery, and shows the column", async () => {
    const s = await loaded([
      ward("DGC36", "STDH", true),
      ward("DGC30", "STDH", false),
      ward("DGD47", "Surgery", false),
      ward("DGC33", "Medicine"),
    ]);
    expect(hasSurgicalWard(s, "STDH")).toBe(true);
    expect(
      medicalBoarders(s, wardIn(s, "STDH", "DGC36")).length,
    ).toBeGreaterThan(0);
    const stdh = buildHTML(s, view("STDH"), false);
    expect(stdh).toContain(">Boarders</th>");
    expect(boarderBox(stdh, "DGC36")).toBe("5");
    // Not surgical: a box to type in, nothing found automatically
    expect(boarderBox(stdh, "DGC30")).toBe("");

    // Unticked ward in the Surgery directorate: no boarders found
    expect(medicalBoarders(s, wardIn(s, "Surgery", "DGD47"))).toEqual([]);
    expect(boarderBox(buildHTML(s, view("Surgery"), false), "DGD47")).toBe("");

    // No surgical ward shown: Boarders hidden unless chosen
    expect(hasSurgicalWard(s, "Medicine")).toBe(false);
    expect(buildHTML(s, view("Medicine"), false)).not.toContain(
      ">Boarders</th>",
    );
    expect(
      buildHTML(
        s,
        { ...view("Medicine"), columns: { general: { medBords: true } } },
        false,
      ),
    ).toContain(">Boarders</th>");
    // Switched off with Columns...
    expect(
      buildHTML(
        s,
        { ...view("STDH"), columns: { general: { medBords: false } } },
        false,
      ),
    ).not.toContain(">Boarders</th>");
    expect(buildHTML(s, view("__all"), false)).toContain(">Boarders</th>");
  });

  it("a combined ward is surgical if any part is", async () => {
    const s = await loaded([
      { ...ward("DGC36", "STDH", true), partOf: "Combined" },
      { ...ward("DGC30", "STDH", false), partOf: "Combined" },
    ]);
    const w = wardIn(s, "STDH", "Combined");
    expect(w).toBeDefined();
    expect(medicalBoarders(s, w).length).toBeGreaterThan(0);
  });
});
