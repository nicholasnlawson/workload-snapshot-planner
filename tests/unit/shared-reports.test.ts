// The Power App's shared snapshots: they read back exactly as saved,
// duplicated SharePoint rows are read once, unreadable ones are skipped
// with a problem, and only the most recent upload of each kind is used
import { describe, expect, it } from "vitest";
import {
  createState,
  latestOfEachKind,
  loadList,
  readReportFiles,
  snapshotReports,
  type Snapshot,
} from "../../src/core";
import {
  readSharedSnapshots,
  snapshotRows,
} from "../../src/hosts/pcf/sharepoint";
import { loadLists } from "../support/lists.js";
import { mockFile } from "../support/load.js";
import { MOCK } from "../support/scenarios.js";

async function upload(at: number): Promise<Snapshot[]> {
  const s = createState();
  const lists = await loadLists();
  for (const k of ["dir", "surg"] as const) loadList(s, k, lists.items[k], "x");
  const { docs } = await readReportFiles(
    [MOCK.WL, MOCK.RL, MOCK.HX].map((n) => mockFile(n)),
    { pdfjs: null },
  );
  let n = 0;
  return snapshotReports(s, docs, { user: "A User", now: () => at + n++ })
    .snaps;
}
// The rows as the host app passes them back (upload time from Created)
const saved = (snaps: Snapshot[]) =>
  snapshotRows(snaps).map((r, i) => ({
    ...r,
    UploadedBy: "A User",
    UploadedAt: new Date(snaps[0].at + i).toISOString(),
  }));

describe("shared snapshots", () => {
  it("read back as saved", async () => {
    const snaps = await upload(1e12);
    const rows = snapshotRows(snaps).map((r) => {
      const d = snaps.find((x) => x.key === r.ReportKey) as Snapshot;
      return {
        ...r,
        UploadedBy: d.by,
        UploadedAt: new Date(d.at).toISOString(),
      };
    });
    const back = readSharedSnapshots(JSON.stringify(rows));
    expect(back.problems).toEqual([]);
    expect(back.snaps).toEqual(snaps);
  });

  it("splits a large snapshot into chunks and joins them again", async () => {
    const [wl] = await upload(1e12);
    const big = { ...wl, wards: Array(400).fill(wl.wards?.[0]) };
    const rows = saved([big]);
    expect(rows.length).toBeGreaterThan(1);
    expect(readSharedSnapshots(JSON.stringify(rows)).snaps?.[0].wards).toEqual(
      big.wards,
    );
  });

  it("reads a snapshot saved twice in SharePoint once", async () => {
    const rows = saved(await upload(1e12));
    const once = readSharedSnapshots(JSON.stringify(rows)).snaps;
    const twice = readSharedSnapshots(JSON.stringify([...rows, ...rows])).snaps;
    expect(twice).toEqual(once);
  });

  it("skips an unreadable snapshot, saying which", async () => {
    const rows = saved(await upload(1e12));
    rows[0] = {
      ...rows[0],
      Chunk: '{"v":1,"kind":"ward","wards":[{}]}',
    } as (typeof rows)[0];
    const { snaps, problems } = readSharedSnapshots(JSON.stringify(rows));
    expect(snaps).toHaveLength(2);
    expect(problems).toEqual([
      expect.stringMatching(
        /^"surgicalwardlist.txt" \(uploaded by A User\) couldn't be read/,
      ),
    ]);
    expect(readSharedSnapshots("not json")).toMatchObject({ snaps: null });
  });

  it("uses the latest ward list, ward list with history and review list", async () => {
    const morning = await upload(1e12);
    const later = await upload(1e12 + 3600e3);
    const used = latestOfEachKind([...morning, ...later]);
    expect(used.map((d) => d.key)).toEqual(later.map((d) => d.key));
    // A kind not uploaded again keeps its earlier upload
    const hx = morning.find((d) => d.name === MOCK.HX) as Snapshot;
    const noHx = later.filter((d) => d.name !== MOCK.HX);
    expect(
      latestOfEachKind([...morning, ...noHx])
        .map((d) => d.name)
        .sort(),
    ).toEqual([...noHx, hx].map((d) => d.name).sort());
  });
});
