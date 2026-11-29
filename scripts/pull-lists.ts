// Copies the lists saved in the Power App (the WorkloadSnapshotConfig SharePoint
// list) into data/*.js, so the next build starts with the live lists:
//   1. SharePoint > WorkloadSnapshotConfig > Export > Export to CSV
//   2. Put the downloaded file in the "Downloaded Power App lists (WorkloadSnapshotConfig CSV)" folder
//   3. npm run pull-lists                (npm run pull-lists -- --dry-run only shows what would change)
// Nothing is written unless every list in the CSV can be read.
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import {
  createState,
  DATA_FILES,
  dataFileText,
  LISTS,
  loadList,
} from "../src/core";
import { listsFromCsv } from "./power-app-csv";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CSV_FOLDER =
  "Downloaded Power App lists (WorkloadSnapshotConfig CSV)";
const dryRun = process.argv.includes("--dry-run");

// The newest .csv file in the folder
async function findCsv(): Promise<{ file: string; others: number }> {
  const dir = join(ROOT, CSV_FOLDER);
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) =>
    n.toLowerCase().endsWith(".csv"),
  );
  if (!names.length)
    throw new Error(
      `No CSV file in "${CSV_FOLDER}". In SharePoint open the WorkloadSnapshotConfig list, choose Export > Export to CSV, and put the downloaded file in that folder.`,
    );
  const dated = await Promise.all(
    names.map(async (n) => ({
      file: join(dir, n),
      at: (await stat(join(dir, n))).mtimeMs,
    })),
  );
  dated.sort((a, b) => b.at - a.at);
  return { file: dated[0].file, others: names.length - 1 };
}

// Number of entries in the current data file (null if it can't be read)
function countIn(text: string, kind: keyof typeof LISTS): number | null {
  try {
    const sandbox: { window: Record<string, Record<string, unknown>> } = {
      window: {},
    };
    runInNewContext(text, sandbox);
    const list = sandbox.window[LISTS[kind].global]?.[LISTS[kind].key];
    return Array.isArray(list) ? list.length : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const { file, others } = await findCsv();
  const when = new Date((await stat(file)).mtimeMs).toLocaleString("en-GB");
  console.log(`Reading "${file.slice(ROOT.length + 1)}" (downloaded ${when})`);
  if (others)
    console.log(
      `  (${others} older CSV file${others > 1 ? "s" : ""} in the folder ignored)`,
    );
  const lists = listsFromCsv(await readFile(file, "utf8"));

  const writes: { path: string; text: string }[] = [];
  for (const { kind, items, savedBy } of lists) {
    const path = join(ROOT, "data", DATA_FILES[kind]);
    const old = await readFile(path, "utf8").catch(() => "");
    const text = dataFileText(kind, items);
    const s = createState();
    loadList(s, kind, items, DATA_FILES[kind]);
    const warnings = kind === "dset" ? s.dsetProblems : [];
    const before = countIn(old, kind);
    const by = savedBy ? `, last saved by ${savedBy}` : "";
    if (text === old)
      console.log(
        `  ${DATA_FILES[kind]}: unchanged (${items.length} entries${by})`,
      );
    else {
      console.log(
        `  ${DATA_FILES[kind]}: ${dryRun ? "would be updated" : "updated"} (${before ?? "?"} -> ${items.length} entries${by})`,
      );
      writes.push({ path, text });
    }
    for (const w of warnings ?? [])
      console.log(`    warning (the app shows it too): ${w}`);
  }
  for (const k of Object.keys(DATA_FILES) as (keyof typeof DATA_FILES)[])
    if (!lists.some((l) => l.kind === k))
      console.log(
        `  ${DATA_FILES[k]}: not saved in the app yet, left as it is`,
      );

  if (dryRun) console.log("Dry run: nothing written.");
  else {
    for (const w of writes) await writeFile(w.path, w.text);
    if (writes.length)
      console.log(
        "Next: check the changes (git diff data/), then npm run check && npm run build",
      );
  }
}

main().catch((err: unknown) => {
  console.error(
    `Nothing was written. ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exitCode = 1;
});
