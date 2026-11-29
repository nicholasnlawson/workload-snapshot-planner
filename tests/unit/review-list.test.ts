// Reading Review List reports (unreviewed prescriptions), from text and
// from PDF-like rows, rule by rule, plus checks that the mock fixtures
// read completely.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isReviewText,
  parseReview,
  splitLoc,
  textPages,
  type Page,
} from "../../src/core";
import { MOCK_DIR, NEW_ROOT } from "../support/paths.js";
import { reviewListText, type ItemSpec } from "../support/reports.js";
import { MOCK } from "../support/scenarios.js";

const item = (o: Partial<ItemSpec> = {}): ItemSpec => ({
  loc: "DGC30-2",
  med: "Morphine Sulphate 10 MG/1 ML Ampoule",
  dose: "5 MG",
  directions: "AS REQUIRED EVERY 4 HR",
  px: "01/11/26-2330",
  type: "PRN",
  ...o,
});
const parse = (pages: Page[], file = "review.txt", known: string[] = []) =>
  parseReview(pages, file, known);
const fromText = (text: string, file?: string, known?: string[]) =>
  parse(textPages(text), file, known);

describe("splitLoc", () => {
  it("splits at the last hyphen", () => {
    expect(splitLoc("DGC30-2", [])).toEqual(["DGC30", "2"]);
    expect(splitLoc("EAU-SR-4", [])).toEqual(["EAU-SR", "4"]);
  });
  it("prefers the longest known ward code (codes may contain hyphens)", () => {
    expect(splitLoc("EAU:4-6-4.1", ["EAU:4-6"])).toEqual(["EAU:4-6", "4.1"]);
    for (const known of [
      ["EAU", "EAU-SR"],
      ["EAU-SR", "EAU"],
    ])
      expect(splitLoc("EAU-SR-4", known)).toEqual(["EAU-SR", "4"]);
    expect(splitLoc("eau-sr-12", ["EAU-SR"])).toEqual(["EAU-SR", "12"]);
  });
  it("a known code must be followed by a bed", () => {
    expect(splitLoc("DGC30-", ["DGC30"])).toBeNull();
  });
  it("not a location", () => {
    expect(splitLoc("DGC30", [])).toBeNull();
    expect(splitLoc("Morphine", [])).toBeNull();
    expect(splitLoc("-2", [])).toBeNull();
    expect(splitLoc("DG C30-2", [])).toBeNull();
  });
});

describe("review list: items", () => {
  it("reads each item's ward, bed, hospital number, drug, dose, directions, date and type", () => {
    const r = fromText(
      reviewListText([
        [
          item({ mrn: "X05331022" }),
          item({
            mrn: "x05331033",
            loc: "DGC31-10",
            med: "Enoxaparin 40 MG/0.4 ML Syringe",
            dose: "40 MG",
            directions: "ONCE A DAY AT 10pm",
            px: "02/11/26-0005",
            type: "SCH",
          }),
        ],
      ]),
    );
    expect(r.isReview).toBe(true);
    expect(r.reportDate).toEqual(new Date(2026, 10, 2, 7, 45));
    expect(r.grandTotal).toBe(2);
    expect(r.wards).toEqual(["DGC30", "DGC31"]);
    expect(r.items).toEqual([
      {
        ward: "DGC30",
        bed: "2",
        mrn: "X05331022",
        px: new Date(2026, 10, 1, 23, 30),
        type: "PRN",
        med: "Morphine Sulphate 10 MG/1 ML Ampoule",
        dose: "5 MG",
        directions: "AS REQUIRED EVERY 4 HR",
      },
      {
        ward: "DGC31",
        bed: "10",
        mrn: "X05331033",
        px: new Date(2026, 10, 2, 0, 5),
        type: "SCH",
        med: "Enoxaparin 40 MG/0.4 ML Syringe",
        dose: "40 MG",
        directions: "ONCE A DAY AT 10pm",
      },
    ]);
  });

  it("no dose: the text after the drug name is the directions", () => {
    const [it0] = fromText(
      reviewListText([[item({ dose: "", directions: "AS DIRECTED" })]]),
    ).items;
    expect([it0.med, it0.dose, it0.directions]).toEqual([
      "Morphine Sulphate 10 MG/1 ML Ampoule",
      "",
      "AS DIRECTED",
    ]);
  });

  it("decimal doses starting with a point count as doses", () => {
    expect(
      fromText(reviewListText([[item({ dose: ".5 MG", directions: "ONCE" })]]))
        .items[0].dose,
    ).toBe(".5 MG");
  });

  it("items over several pages are all read, and Grand Totals add up", () => {
    const text =
      reviewListText([[item()]], { grandTotal: 1 }) +
      "\f" +
      reviewListText([[item({ loc: "DGC31-1" }), item({ loc: "DGC31-2" })]], {
        grandTotal: 2,
      });
    const r = fromText(text);
    expect(r.items.map((i) => `${i.ward}-${i.bed}`)).toEqual([
      "DGC30-2",
      "DGC31-1",
      "DGC31-2",
    ]);
    expect(r.grandTotal).toBe(3);
  });

  it("no Grand Total printed: null", () => {
    expect(
      fromText(reviewListText([[item()]], { grandTotal: null })).grandTotal,
    ).toBeNull();
  });

  it("the second line of each item (the type's wrap) isn't an item", () => {
    expect(fromText(reviewListText([[item(), item()]])).items).toHaveLength(2);
  });

  it("known ward codes with hyphens are kept whole", () => {
    const r = fromText(
      reviewListText([[item({ loc: "EAU:4-6-4.1" })]]),
      "review.txt",
      ["EAU:4-6"],
    );
    expect([r.items[0].ward, r.items[0].bed]).toEqual(["EAU:4-6", "4.1"]);
  });

  it("four-digit years and type codes up to five letters", () => {
    const [i] = fromText(
      reviewListText([[item({ px: "01/11/2026-0705", type: "ONCE" })]]),
    ).items;
    expect(i.px).toEqual(new Date(2026, 10, 1, 7, 5));
    expect(i.type).toBe("ONCE");
  });

  it("a report with no items: no items, but it is a review list", () => {
    const r = fromText(reviewListText([[]], { grandTotal: 0 }));
    expect(r.isReview).toBe(true);
    expect(r.items).toEqual([]);
    expect(r.grandTotal).toBe(0);
  });

  it("a ward's review list with no items still covers the ward named in its file name", () => {
    const r = fromText(reviewListText([[]]), "DGC30 review list.txt");
    expect(r.wards).toEqual(["DGC30"]);
  });

  it("without column headings it isn't read as a review list", () => {
    const text = reviewListText([[item()]])
      .split("\n")
      .filter((l) => !/Medication/.test(l))
      .join("\n");
    expect(fromText(text).isReview).toBe(false);
  });

  it("isReviewText needs Location, Medication and Px Date", () => {
    expect(isReviewText(reviewListText([[]]))).toBe(true);
    expect(isReviewText("Location Medication")).toBe(false);
  });
});

describe("review list: PDF rows", () => {
  // The rows pdfPages() makes of the mock review list PDF (one item per
  // word, x in points), recorded once by the original Workload Planner
  const stored = JSON.parse(
    readFileSync(
      join(NEW_ROOT, "tests/fixtures/pdf-rows/surgicalreviewlist.pdf.json"),
      "utf8",
    ),
  ) as Page[];

  it("the PDF reads the same items as the text report", () => {
    const pdf = parse(stored, MOCK.RL_PDF);
    const text = fromText(
      readFileSync(join(MOCK_DIR, MOCK.RL), "utf8"),
      MOCK.RL,
    );
    expect(pdf.isReview).toBe(true);
    expect(pdf.items).toHaveLength(397);
    expect(pdf.grandTotal).toBe(text.grandTotal);
    expect(pdf.reportDate).toEqual(text.reportDate);
    expect(pdf.items).toEqual(text.items);
  });

  it("letter-spaced text is joined back together", () => {
    const spaced = stored.map((rows) =>
      rows.map((r) => ({
        parts: r.parts.map((q) =>
          /^X\d+$|^\d{2}\/\d{2}\/\d{2}-\d{4}$|^DGC\d+-\d+$/.test(q.s)
            ? { ...q, s: q.s.split("").join(" ") }
            : q,
        ),
      })),
    );
    expect(parse(spaced).items).toEqual(parse(stored).items);
  });
});

// The dose and directions columns are found from the column starts shared
// by most items (medColumns). Words inside drug names that line up from
// row to row (the same drug for several patients, or by chance) must not
// be taken for a column start.
describe("review list: dose and directions columns", () => {
  const same = (n: number, o: Partial<ItemSpec> = {}) =>
    Array.from({ length: n }, (_, k) =>
      item({
        loc: `DGC30-${k + 1}`,
        med: "Enoxaparin 40 MG/0.4 ML Syringe",
        dose: "40 MG",
        directions: "ONCE A DAY AT 10pm",
        type: "SCH",
        ...o,
      }),
    );
  const read = (items: ItemSpec[]) =>
    fromText(reviewListText([items])).items.map((i) => [
      i.med,
      i.dose,
      i.directions,
    ]);
  const right = [
    "Enoxaparin 40 MG/0.4 ML Syringe",
    "40 MG",
    "ONCE A DAY AT 10pm",
  ];

  it("two items of the same drug read correctly", () => {
    expect(read(same(2))).toEqual([right, right]);
  });
  it("three or more items of the same drug read correctly", () => {
    for (const n of [3, 4, 10])
      expect(read(same(n))).toEqual(Array(n).fill(right));
  });
  it("three different drugs whose strengths line up read correctly", () => {
    expect(
      read([
        item(),
        item({ med: "Chlordiazepoxide 10 MG Capsule", dose: "20 MG" }),
        item({ med: "Gliclazide 80 MG Tablet", dose: "160 MG" }),
      ]).map((r) => r[0]),
    ).toEqual([
      "Morphine Sulphate 10 MG/1 ML Ampoule",
      "Chlordiazepoxide 10 MG Capsule",
      "Gliclazide 80 MG Tablet",
    ]);
  });
  it("a drug name running up to the dose column still splits at the column", () => {
    // 58 characters: ends one space before the dose column
    const long = "Co-amoxiclav 500 MG/125 MG Tablets (Augmentin) film coated";
    expect(long).toHaveLength(58);
    const rows = read([
      ...same(3),
      item({
        loc: "DGC30-9",
        med: long,
        dose: "1 TABLET",
        directions: "THREE TIMES A DAY",
      }),
    ]);
    expect(rows[3]).toEqual([long, "1 TABLET", "THREE TIMES A DAY"]);
    expect(rows.slice(0, 3)).toEqual([right, right, right]);
  });
});

describe("mock review lists read completely", () => {
  for (const name of [MOCK.RL])
    it(name, () => {
      const text = readFileSync(join(MOCK_DIR, name), "utf8");
      const r = fromText(text, name);
      expect(r.isReview).toBe(true);
      expect(r.grandTotal).toBe(397);
      expect(r.items).toHaveLength(r.grandTotal as number);
      // One item per line with a Px date
      expect(
        text.split("\n").filter((l) => /\d{2}\/\d{2}\/\d{2}-\d{4}/.test(l)),
      ).toHaveLength(r.items.length);
      // The type counts printed beside the Grand Total
      const printed = Object.fromEntries(
        [...text.matchAll(/\b([A-Z]+) =\s+(\d+)/g)]
          .filter((m) => m[1] !== "Total")
          .map((m) => [m[1], Number(m[2])]),
      );
      const counts: Record<string, number> = {};
      for (const i of r.items) counts[i.type] = (counts[i.type] || 0) + 1;
      expect(counts).toEqual(printed);
      for (const i of r.items) {
        expect(i.mrn).toMatch(/^X\d{8}$/);
        expect(i.ward).toMatch(/^[A-Z0-9][A-Z0-9:./-]*$/);
        expect(i.bed).toMatch(/^[A-Z0-9.]+$/);
        expect(i.med.length).toBeGreaterThan(3);
        expect(i.directions.length).toBeGreaterThan(0);
        expect(Number.isNaN(Number(i.px))).toBe(false);
        expect(i.px <= (r.reportDate as Date)).toBe(true);
      }
    });
});
