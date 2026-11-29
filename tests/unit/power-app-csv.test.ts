// npm run pull-lists: reading the WorkloadConfig CSV export back into lists
import { describe, expect, it } from "vitest";
import { configRows } from "../../src/hosts/pcf/sharepoint";
import { listsFromCsv, parseCsv } from "../../scripts/power-app-csv";

const q = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
// A CSV laid out like SharePoint's Export to CSV (BOM, CRLF, all quoted)
const csv = (rows: Record<string, unknown>[]) =>
  "\uFEFF" +
  ['"Title","Seq","Parts","Chunk","SavedBy"']
    .concat(
      rows.map((r) =>
        [r.Kind, r.Seq, r.Parts, r.Chunk, r.SavedBy ?? "A User"]
          .map(q)
          .join(","),
      ),
    )
    .join("\r\n") +
  "\r\n";

describe("parseCsv", () => {
  it("handles quotes, commas and line breaks inside values", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n')).toEqual([
      ["a", "b"],
      ['x, "y"', "1\n2"],
    ]);
  });

  it("keeps a quote in the middle of an unquoted value as it is", () => {
    expect(parseCsv('a"b,c\r\n')).toEqual([['a"b', "c"]]);
  });
});

describe("listsFromCsv", () => {
  const surgeons = [
    { name: 'Mr "Quoted", Name', specialty: "General Surgery", mnemonic: "QN" },
  ];

  it("reads back what the app saves, in any row order", () => {
    // Long enough to be saved in several chunks
    const wards = Array.from({ length: 1000 }, (_, i) => ({
      ward: `W${i}`,
      display: `Ward, "${i}"`,
    }));
    const rows = [
      ...configRows("dir", JSON.stringify(wards)).reverse(),
      ...configRows("surg", JSON.stringify(surgeons)),
    ];
    expect(rows.filter((r) => r.Kind === "dir").length).toBeGreaterThan(1);
    expect(listsFromCsv(csv(rows))).toEqual([
      { kind: "dir", items: wards, savedBy: "A User" },
      { kind: "surg", items: surgeons, savedBy: "A User" },
    ]);
  });

  it("refuses a list with a missing or repeated chunk", () => {
    const rows = configRows("dir", "x".repeat(70000));
    expect(() => listsFromCsv(csv(rows.slice(1)))).toThrow(/Part 0 .* missing/);
    expect(() => listsFromCsv(csv([...rows, rows[0]]))).toThrow(/saved twice/);
  });

  it("refuses a blank or non-whole-number Seq or Parts", () => {
    const [row] = configRows("surg", JSON.stringify(surgeons));
    for (const bad of [
      { Seq: "" },
      { Seq: "0.5" },
      { Parts: "" },
      { Parts: "1x" },
    ])
      expect(() => listsFromCsv(csv([{ ...row, ...bad }]))).toThrow(
        /bad Seq|Parts/,
      );
  });

  it("refuses a cut-short list and the wrong export", () => {
    const [row] = configRows("surg", JSON.stringify(surgeons));
    expect(() =>
      listsFromCsv(csv([{ ...row, Chunk: String(row.Chunk).slice(0, 20) }])),
    ).toThrow(/couldn't be read/);
    expect(() => listsFromCsv('"Title","FileName","Kind"\r\n')).toThrow(
      /no "Seq" column/,
    );
  });
});
