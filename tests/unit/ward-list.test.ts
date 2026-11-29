// Reading Ward List reports (and ward lists with history), rule by rule,
// on small synthetic reports laid out like the EMR's, plus checks that the
// mock fixtures read completely.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createState,
  findMrn,
  isHxWardList,
  parseReport,
  RE_WARDLIST,
  setDirectory,
  type DirEntry,
} from "../../src/core";
import { MOCK_DIR } from "../support/paths.js";
import { at, dirEntry, wardListText } from "../support/reports.js";
import { MOCK } from "../support/scenarios.js";

const dir = (...codes: string[]): DirEntry[] => {
  const s = createState();
  setDirectory(
    s,
    codes.map((c) => dirEntry(c)),
    null,
  );
  return s.directory;
};
const read = (text: string, file = "report.txt", d: DirEntry[] = []) =>
  parseReport(text, file, d);

describe("ward list: wards and patients", () => {
  it("reads every patient's bed, name, hospital number, consultant and admission", () => {
    const [w] = read(
      wardListText([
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
            },
            {
              bed: "SR2",
              name: "O'NEILL,Darren",
              mrn: "x05331022",
              cons: "itd.mp",
              date: "01/11/26",
              time: "9:05",
            },
          ],
        },
      ]),
    );
    expect(w.code).toBe("DGC30");
    expect(w.reportedTotal).toBe(2);
    expect(w.withHx).toBe(false);
    expect(w.file).toBe("report.txt");
    expect(w.reportDate).toEqual(new Date(2026, 10, 2, 7, 35));
    expect(w.patients.map((p) => [p.bed, p.consultant, p.admitTime])).toEqual([
      ["1", "WALMAR", "10:42"],
      // Consultants are upper-cased
      ["SR2", "ITD.MP", "9:05"],
    ]);
    // Names and hospital numbers aren't kept
    expect(JSON.stringify(w)).not.toMatch(/ATKINSON|X05331011/);
    expect(w.patients[0].admitted).toEqual(new Date(2026, 9, 27, 10, 42));
    expect(w.patients[1].admitted).toEqual(new Date(2026, 10, 1, 9, 5));
  });

  it("a patient with no admission time is admitted at midnight", () => {
    const [w] = read(
      wardListText([
        { code: "DGC30", patients: [{ bed: "1", date: "27/10/26" }] },
      ]),
    );
    expect(w.patients[0].admitTime).toBeNull();
    expect(w.patients[0].admitted).toEqual(new Date(2026, 9, 27));
  });

  it("several wards, in report order, each with its own patients and total", () => {
    const wards = read(
      wardListText([
        { code: "DGC30", patients: [{ bed: "1", date: "27/10/26" }] },
        {
          code: "EAU:1-3",
          patients: [
            { bed: "1", date: "27/10/26" },
            { bed: "2", date: "28/10/26" },
          ],
        },
        { code: "EAU-SR", patients: [{ bed: "4.1", date: "29/10/26" }] },
      ]),
    );
    expect(
      wards.map((w) => [w.code, w.patients.length, w.reportedTotal]),
    ).toEqual([
      ["DGC30", 1, 1],
      ["EAU:1-3", 2, 2],
      ["EAU-SR", 1, 1],
    ]);
    expect(wards[2].patients[0].bed).toBe("4.1");
  });

  it("a ward carried onto a second page is one ward", () => {
    const one = wardListText([
      {
        code: "DGC30",
        patients: [{ bed: "1", date: "27/10/26" }],
        total: null,
      },
    ]);
    const two = wardListText([
      { code: "DGC30", patients: [{ bed: "2", date: "28/10/26" }], total: 2 },
    ]);
    const wards = read(one + "\n" + two);
    expect(wards).toHaveLength(1);
    expect(wards[0].patients.map((p) => p.bed)).toEqual(["1", "2"]);
    expect(wards[0].reportedTotal).toBe(2);
  });

  it("a patient's lines carried onto the next page stay with them", () => {
    const text = wardListText([
      {
        code: "DGC30",
        patients: [{ bed: "1", date: "27/10/26", time: "10:00" }],
        total: null,
      },
    ]);
    const next = wardListText([{ code: "DGC30", patients: [], total: 1 }])
      .split("\n")
      .flatMap((l) =>
        /Initial EDD/.test(l)
          ? [
              l,
              at([
                [1, "PRI"],
                [11, "01/11/26 09:00"],
                [48, "Carried over"],
              ]),
            ]
          : [l],
      )
      .join("\n");
    const [w] = read(text + "\n" + next);
    expect(w.patients).toHaveLength(1);
    expect(w.patients[0].status?.code).toBe("PRI");
  });

  it("an empty ward has no patients and its printed total", () => {
    const [w] = read(wardListText([{ code: "DGC30", patients: [], total: 0 }]));
    expect(w.patients).toEqual([]);
    expect(w.reportedTotal).toBe(0);
  });

  it("the printed total is read as printed, even when it disagrees", () => {
    const [w] = read(
      wardListText([
        { code: "DGC30", patients: [{ bed: "1", date: "27/10/26" }], total: 3 },
      ]),
    );
    expect(w.patients).toHaveLength(1);
    expect(w.reportedTotal).toBe(3);
  });

  it("Windows line breaks read the same", () => {
    const text = wardListText([
      {
        code: "DGC30",
        patients: [
          {
            bed: "1",
            mrn: "X05331011",
            cons: "WALMAR",
            date: "27/10/26",
            time: "10:42",
            status: [["PRC", "30/10/26", "11:20", "No queries"]],
          },
        ],
      },
    ]);
    expect(read(text.replace(/\n/g, "\r\n"))).toEqual(read(text));
  });
});

describe("ward list: ward code without a heading", () => {
  const noCode = (text: string) =>
    text
      .split("\n")
      .filter((l) => !/Initial EDD/.test(l))
      .join("\n");
  const text = noCode(
    wardListText([
      { code: "DGC30", patients: [{ bed: "1", date: "27/10/26" }] },
    ]),
  );
  it("comes from the file name", () => {
    expect(read(text, "DGC31 ward list.txt")[0].code).toBe("DGC31");
    expect(read(text, "dgc31_WardList.txt")[0].code).toBe("DGC31");
  });
  it("is UNKNOWN otherwise", () => {
    expect(read(text, "report.txt")[0].code).toBe("UNKNOWN");
  });
});

describe("ward list: pharmacy status", () => {
  const status = (st: [string, string, string, string][]) =>
    read(
      wardListText([
        {
          code: "DGC30",
          patients: [{ bed: "1", date: "27/10/26", status: st }],
        },
      ]),
    )[0].patients[0].status;

  it("reads the code, date/time and comment", () => {
    expect(status([["PRC", "30/10/26", "11:20", "No queries"]])).toEqual({
      code: "PRC",
      date: new Date(2026, 9, 30, 11, 20),
      comment: "No queries",
    });
  });
  it("no status line: null (needs a medicines history)", () => {
    expect(status([])).toBeNull();
  });
  it("keeps the most recent of several, whatever order they are printed in", () => {
    const lines: [string, string, string, string][] = [
      ["PRI", "29/10/26", "10:15", "first"],
      ["PRC", "31/10/26", "08:00", "latest"],
      ["Q", "30/10/26", "12:00", "middle"],
    ];
    expect(status(lines)?.comment).toBe("latest");
    expect(status([...lines].reverse())?.comment).toBe("latest");
  });
  it("on a tie, keeps the first printed", () => {
    expect(
      status([
        ["PRI", "29/10/26", "10:15", "a"],
        ["PRC", "29/10/26", "10:15", "b"],
      ])?.comment,
    ).toBe("a");
  });
  it("upper-cases the code and keeps unrecognised codes", () => {
    expect(status([["prc", "30/10/26", "11:20", ""]])?.code).toBe("PRC");
    expect(status([["XYZ", "30/10/26", "11:20", ""]])?.code).toBe("XYZ");
  });
  it("status lines before any patient are ignored", () => {
    const text = wardListText([{ code: "DGC30", patients: [] }]).replace(
      /( DGC30.*\n)/,
      `$1${at([
        [1, "PRC"],
        [11, "30/10/26 11:20"],
      ])}\n`,
    );
    expect(read(text)[0].patients).toEqual([]);
  });
});

describe("ward list: consultant", () => {
  const cons = (p: { cons?: string; consBelow?: string }) =>
    read(
      wardListText([
        {
          code: "DGC30",
          patients: [{ bed: "1", date: "27/10/26", time: "10:00", ...p }],
        },
      ]),
    )[0].patients[0];

  it("printed on the line below when missing from the patient line", () => {
    const p = cons({ consBelow: "JOIK" });
    expect(p.consultant).toBe("JOIK");
    expect(p.admitTime).toBe("10:00");
  });
  it("none printed: blank (not the sex, age or a time)", () => {
    expect(cons({}).consultant).toBe("");
  });
  it("a single letter or a number isn't a consultant", () => {
    expect(cons({ consBelow: "M" }).consultant).toBe("");
    expect(cons({ consBelow: "24d" }).consultant).toBe("");
  });
});

describe("ward list with history", () => {
  const hx = (history: string[], d: DirEntry[] = []) =>
    read(
      wardListText(
        [
          {
            code: "DGC30",
            patients: [
              {
                bed: "1",
                mrn: "X05331011",
                cons: "WALMAR",
                date: "27/10/26",
                status: [["PRC", "30/10/26", "11:20", "No queries"]],
                history,
              },
              {
                bed: "2",
                mrn: "X05331022",
                date: "28/10/26",
                history: ["COPD"],
              },
            ],
          },
        ],
        { hx: true },
      ),
      "hx.txt",
      d,
    )[0];

  it("is recognised by its Admit Date column without Admit Time", () => {
    expect(
      isHxWardList(wardListText([{ code: "A1", patients: [] }], { hx: true })),
    ).toBe(true);
    expect(isHxWardList(wardListText([{ code: "A1", patients: [] }]))).toBe(
      false,
    );
  });

  it("skips each patient's history lines (they aren't kept)", () => {
    const w = hx(["AF on apixaban", "CKD   stage\t3"]);
    expect(w.withHx).toBe(true);
    expect(w.patients).toHaveLength(2);
    expect(JSON.stringify(w)).not.toMatch(/apixaban|COPD/);
    expect(w.patients[0].status?.code).toBe("PRC");
    expect(w.patients[0].admitTime).toBeNull();
  });

  it('"[End]" and "No records found" under a patient are skipped', () => {
    expect(
      hx(["Asthma", "[ End ]", "No records found."]).patients,
    ).toHaveLength(2);
  });

  it("a one-word history line that looks like a ward code isn't a ward", () => {
    const w = hx(["Epilepsy", "COPD"]);
    expect(w.code).toBe("DGC30");
    expect(w.patients).toHaveLength(2);
  });

  it("a directory ward code at the left edge starts that ward", () => {
    const text = wardListText(
      [
        {
          code: "DGC30",
          patients: [{ bed: "1", date: "27/10/26", history: ["Asthma"] }],
          total: null,
        },
      ],
      { hx: true },
    ).replace(
      /Status Key/,
      [
        "DGC31",
        at([
          [1, "4"],
          [11, "SMITH,Jane"],
          [97, "01/01/1950"],
          [118, "76"],
          [130, "F"],
          [162, "29/10/26"],
        ]),
        "Gout",
        " Status Key",
      ].join("\n"),
    );
    const wards = read(text, "hx.txt", dir("DGC30", "DGC31"));
    expect(wards.map((w) => [w.code, w.patients.map((p) => p.bed)])).toEqual([
      ["DGC30", ["1"]],
      ["DGC31", ["4"]],
    ]);
  });
});

describe("ward list: recognising reports", () => {
  it("findMrn finds a hospital number among a line's words", () => {
    expect(findMrn(["1", "SMITH,John", "x05331011", "F"])).toBe("X05331011");
    expect(findMrn(["RXA1234567"])).toBe("RXA1234567");
    expect(findMrn(["1234"])).toBe("");
    expect(findMrn(["ABCD12345"])).toBe("");
  });
  it("Ward List text is recognised", () => {
    expect(RE_WARDLIST.test(wardListText([{ code: "A1", patients: [] }]))).toBe(
      true,
    );
    expect(RE_WARDLIST.test("Unit Number Location Medication Px Date")).toBe(
      false,
    );
  });
});

// The mock reports: every ward reads with the number of patients printed
// as its total, and every patient line in the text is read once
describe("mock ward lists read completely", () => {
  const all = (name: string) => readFileSync(join(MOCK_DIR, name), "utf8");
  for (const name of [MOCK.WL, MOCK.HX])
    it(name, () => {
      const text = all(name);
      const wards = read(text, name, dir());
      const printedTotals = [
        ...text.matchAll(/Total Patients on Ward:\s*(\d+)/g),
      ]
        .map((m) => Number(m[1]))
        .reduce((a, b) => a + b, 0);
      expect(wards.length).toBeGreaterThan(10);
      for (const w of wards) {
        expect(w.code).not.toBe("UNKNOWN");
        expect(w.patients.length, w.code).toBe(w.reportedTotal);
        // Beds are unique on a ward
        expect(new Set(w.patients.map((p) => p.bed)).size, w.code).toBe(
          w.patients.length,
        );
        for (const p of w.patients) {
          expect(p.consultant, `${w.code} bed ${p.bed}`).toMatch(
            /^[A-Z.]{2,}$/,
          );
          expect(Number.isNaN(Number(p.admitted))).toBe(false);
          if (name === MOCK.WL) expect(p.admitTime).toMatch(/^\d{1,2}:\d{2}$/);
          else expect(p.admitTime).toBeNull();
        }
      }
      expect(wards.reduce((a, w) => a + w.patients.length, 0)).toBe(
        printedTotals,
      );
      // Patient lines in the text (an X number with an admission date)
      const lines = text
        .split("\n")
        .filter((l) => /\sX\d{8}\s.*\d{2}\/\d{2}\/\d{2}\s*$/.test(l)).length;
      expect(lines).toBe(printedTotals);
    });

  it("the ward list and the ward list with history have the same wards and patients", () => {
    const a = read(all(MOCK.WL), MOCK.WL, dir());
    const b = read(all(MOCK.HX), MOCK.HX, dir());
    const key = (ws: typeof a) =>
      ws.map((w) => [
        w.code,
        w.patients
          .map((p) => [p.bed, p.admitDate, p.consultant, p.status])
          .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
      ]);
    expect(key(b)).toEqual(key(a));
  });
});
