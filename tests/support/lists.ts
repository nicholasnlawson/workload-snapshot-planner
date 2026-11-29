import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { LISTS_DIR } from "./paths.js";
import { FROZEN_ISO, HOST_USER } from "./time.js";

export type ListKind = "dir" | "surg" | "dset";

// Same keys the legacy page reads from each data file's global object
const LISTS: { kind: ListKind; file: string; global: string; key: string }[] = [
  {
    kind: "dir",
    file: "ward_directory.js",
    global: "WARD_DIRECTORY",
    key: "wards",
  },
  {
    kind: "surg",
    file: "surgeon_mnemonics.js",
    global: "SURGEON_MNEMONICS",
    key: "surgeons",
  },
  {
    kind: "dset",
    file: "directorate_settings.js",
    global: "DIRECTORATE_SETTINGS",
    key: "directorates",
  },
];

export interface ConfigRow {
  Kind: ListKind;
  Seq: number;
  Parts: number;
  Chunk: string;
  SavedBy: string;
  SavedAt: string;
}

export interface Lists {
  items: Record<ListKind, unknown[]>;
  configRows: ConfigRow[];
}

// Same limit the PCF planner uses to split saved text into SharePoint columns
const CHUNK_CHARS = 30000;

function chunkRows(kind: ListKind, list: unknown[]): ConfigRow[] {
  const text = JSON.stringify(list);
  const chunks: string[] = [];
  for (let i = 0; i < text.length || chunks.length === 0; i += CHUNK_CHARS) {
    chunks.push(text.slice(i, i + CHUNK_CHARS));
  }
  return chunks.map((Chunk, Seq) => ({
    Kind: kind,
    Seq,
    Parts: chunks.length,
    Chunk,
    SavedBy: HOST_USER,
    SavedAt: FROZEN_ISO,
  }));
}

export const LIST_FILE_NAMES = LISTS.map((l) => l.file);

// The lists in dir (by default the frozen copies the baseline tables were captured with)
export async function loadLists(dir = LISTS_DIR): Promise<Lists> {
  const items = {} as Record<ListKind, unknown[]>;
  const configRows: ConfigRow[] = [];
  for (const l of LISTS) {
    const source = await readFile(join(dir, l.file), "utf8");
    const sandbox: { window: Record<string, unknown> } = { window: {} };
    runInNewContext(source, sandbox, { filename: l.file });
    const holder = sandbox.window[l.global] as
      Record<string, unknown> | undefined;
    const list = holder?.[l.key];
    if (!Array.isArray(list))
      throw new Error(`${l.file}: ${l.global}.${l.key} is not an array`);
    items[l.kind] = list;
    configRows.push(...chunkRows(l.kind, list));
  }
  return { items, configRows };
}

// Intentional difference: medical boarders are found on wards ticked
// Surgical ward; the legacy tools found them on Surgery directorate wards
// only. Ticking exactly those wards gives the legacy output.
export const legacySurgical = (wards: unknown[]): unknown[] =>
  (wards as { directorate?: string }[]).map((w) => ({
    ...w,
    surgical:
      String(w.directorate ?? "")
        .trim()
        .toLowerCase() === "surgery",
  }));

export function withLegacySurgical(lists: Lists): Lists {
  const dir = legacySurgical(lists.items.dir);
  return {
    items: { ...lists.items, dir },
    configRows: [
      ...lists.configRows.filter((r) => r.Kind !== "dir"),
      ...chunkRows("dir", dir),
    ],
  };
}
