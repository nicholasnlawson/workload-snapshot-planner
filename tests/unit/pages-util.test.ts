// Page handling (PDF.js items, text pages) and the date and
// text helpers every report reading depends on.
import { describe, expect, it } from "vitest";
import {
  fmtDate,
  fmtDateTime,
  norm,
  pagesToText,
  parseDate,
  parseReport,
  pdfPages,
  textPages,
  type PdfJsLike,
  type PdfTextItem,
} from "../../src/core";
import { wardListText } from "../support/reports.js";

const fakePdf = (pages: PdfTextItem[][]): PdfJsLike => ({
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: pages.length,
      getPage: async (n: number) => ({
        getTextContent: async () => ({ items: pages[n - 1] }),
      }),
    }),
  }),
});
const t = (
  str: string,
  x: number,
  y: number,
  width = str.length * 5,
): PdfTextItem => ({
  str,
  transform: [1, 0, 0, 1, x, y],
  width,
});

describe("parseDate and formatting", () => {
  it("UK dates with two- or four-digit years, with or without a time", () => {
    expect(parseDate("02/11/26", "07:35")).toEqual(
      new Date(2026, 10, 2, 7, 35),
    );
    expect(parseDate("02/11/2026", "7:05")).toEqual(
      new Date(2026, 10, 2, 7, 5),
    );
    expect(parseDate("29/02/24")).toEqual(new Date(2024, 1, 29));
    expect(parseDate("31/12/99", "23:59")).toEqual(
      new Date(2099, 11, 31, 23, 59),
    );
  });
  it("British summer time ending (the clocks go back) still reads wall-clock times", () => {
    expect(parseDate("25/10/26", "01:30").getHours()).toBe(1);
    expect(fmtDateTime(parseDate("25/10/26", "01:30"))).toBe("25/10/26 01:30");
  });
  it("round trips through the formatters", () => {
    const d = parseDate("02/11/26", "07:35");
    expect(fmtDate(d)).toBe("02/11/26");
    expect(fmtDateTime(d)).toBe("02/11/26 07:35");
    expect(fmtDate(null)).toBe("");
  });
  it("norm trims and upper-cases anything", () => {
    expect(norm("  dgc30 ")).toBe("DGC30");
    expect(norm(null)).toBe("");
  });
});

describe("text pages", () => {
  it("splits pages at form feeds and keeps each word's column", () => {
    const pages = textPages("a  bb\r\n   c\fd");
    expect(pages).toEqual([
      [
        {
          parts: [
            { x: 0, s: "a" },
            { x: 3, s: "bb" },
          ],
        },
        { parts: [{ x: 3, s: "c" }] },
      ],
      [{ parts: [{ x: 0, s: "d" }] }],
    ]);
  });
});

describe("PDF pages", () => {
  it("groups items into rows top to bottom, left to right, skipping blanks", async () => {
    const pages = await pdfPages(
      fakePdf([
        [
          t("right", 100, 500),
          t("low", 0, 400),
          t(" ", 50, 500),
          t("left", 0, 501.5),
        ],
      ]),
      new Uint8Array(),
    );
    expect(pages[0].map((r) => r.parts.map((q) => q.s))).toEqual([
      ["left", "right"],
      ["low"],
    ]);
  });
  it("items at the same spot keep their print order", async () => {
    const pages = await pdfPages(
      fakePdf([[t("B", 10, 500), t("A", 10.5, 500)]]),
      new Uint8Array(),
    );
    expect(pages[0][0].parts.map((q) => q.s)).toEqual(["B", "A"]);
  });
  it("several pages", async () => {
    const pages = await pdfPages(
      fakePdf([[t("p1", 0, 0)], [t("p2", 0, 0)]]),
      new Uint8Array(),
    );
    expect(pages.map((p) => p[0].parts[0].s)).toEqual(["p1", "p2"]);
  });

  it("a ward list rebuilt from PDF rows reads the same as its text", () => {
    const text = wardListText([
      {
        code: "DGC30",
        patients: [
          {
            bed: "1",
            name: "ATKINSON,Marjorie",
            mrn: "X05331011",
            cons: "WALMAR",
            date: "27/10/26",
            time: "10:42",
            status: [["PRC", "30/10/26", "11:20", "No queries"]],
          },
          {
            bed: "2",
            name: "SMITH,Jo",
            mrn: "X05331022",
            consBelow: "KIPM",
            date: "28/10/26",
            time: "06:50",
          },
        ],
      },
    ]);
    // Each word as a PDF item, 4.5 points to a character
    const cw = 4.5;
    const rows = textPages(text)[0].map((r, i) =>
      r.parts.map((q) => t(q.s, q.x * cw, 1000 - i * 8, q.s.length * cw)),
    );
    const pdfText = pagesToText([
      rows.flat().length
        ? rows.map((parts) => ({
            parts: parts.map((p) => ({
              x: p.transform[4],
              s: p.str,
              w: p.width,
            })),
          }))
        : [],
    ]);
    const strip = (w: ReturnType<typeof parseReport>) =>
      w.map((x) => ({ ...x, file: "" }));
    expect(strip(parseReport(pdfText, "a.pdf", []))).toEqual(
      strip(parseReport(text, "a.txt", [])),
    );
  });
});
