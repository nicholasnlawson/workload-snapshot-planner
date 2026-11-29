// "Copy for Workload Tracker": the ward lists as one row per patient for
// the tracker's Import sheet, made from the snapshots, so everything a
// snapshot doesn't keep is masked
import { beforeAll, describe, expect, it } from "vitest";
import {
  createState,
  DATA_FILES,
  LIST_KINDS,
  loadList,
  medicalBoarders,
  readReportFiles,
  TRACKER_HEADERS,
  TRACKER_MASK,
  trackerRows,
  trackerText,
  visibleWards,
  type State,
} from "../../src/core";
import { loadLists } from "../support/lists.js";
import { loadDocs, mockFile } from "../support/load.js";
import { MOCK } from "../support/scenarios.js";

let s: State;
let raw: string;
beforeAll(async () => {
  const lists = await loadLists();
  s = createState();
  for (const kind of LIST_KINDS)
    loadList(s, kind, lists.items[kind], DATA_FILES[kind]);
  const { docs } = await readReportFiles([mockFile(MOCK.WL)], { pdfjs: null });
  raw = docs[0].text;
  loadDocs(s, docs);
});

describe("copy for Workload Tracker", () => {
  it("headers, then one row per patient on the selected directorate's wards", () => {
    const rows = trackerRows(s, "Surgery");
    expect(rows[0]).toEqual(TRACKER_HEADERS);
    expect(rows.slice(1).every((r) => r.length === 14)).toBe(true);
    expect(new Set(rows.slice(1).map((r) => r[0]))).toContain("DGC30");
    expect(rows.slice(1).some((r) => r[0] === "DGB20")).toBe(false);
    // DGC30 bed 1 in the report: bed and status comment aren't saved
    expect(
      rows.find((r) => r[0] === "DGC30" && r[9] === "2026-10-27 10:42"),
    ).toEqual([
      "DGC30",
      TRACKER_MASK,
      ...Array(6).fill(TRACKER_MASK),
      "WALMAR",
      "2026-10-27 10:42",
      "",
      "PRC",
      "2026-10-30 11:20",
      TRACKER_MASK,
    ]);
    const all = trackerRows(s, "__all").length - 1;
    expect(all).toBe(
      [...s.wards.values()].reduce((n, w) => n + w.patients.length, 0),
    );
  });

  it("only medical boarders keep their bed", () => {
    const beds = trackerRows(s, "__all")
      .slice(1)
      .filter((r) => r[1] !== TRACKER_MASK)
      .map((r) => `${r[0]} ${r[1]}`)
      .sort();
    const boarders = visibleWards(s, "__all")
      .flatMap((w) =>
        medicalBoarders(s, w).map((p) => `${p.part ?? w.code} ${p.bed}`),
      )
      .sort();
    expect(boarders.length).toBeGreaterThan(0);
    expect(beds).toEqual(boarders);
  });

  it("no names, hospital numbers, birthdates or comments", () => {
    const text = trackerText(s, "__all");
    expect(raw).toMatch(/ATKINSON,Marjorie/);
    expect(raw).toMatch(/No queries/);
    expect(text).not.toMatch(/ATKINSON|Marjorie|X0\d{7}|14\/03\/1948|queries/);
    // Notes (community pharmacy etc.) are left blank
    expect(
      trackerRows(s, "__all")
        .slice(1)
        .every((r) => r[10] === ""),
    ).toBe(true);
  });
});
