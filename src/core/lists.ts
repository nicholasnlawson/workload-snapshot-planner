// =====================================================================
// WARD DIRECTORY, SURGEONS AND DIRECTORATE SETTINGS
// =====================================================================
// Reading the editable lists into the planner.
import type { ListKind, State } from "./types";
import {
  DEFAULT_SURGICAL_WARDS,
  LISTS,
  SURGERY_DIRECTORATES,
} from "./constants";
import { setDirSettings } from "./settings";
import { clean, norm } from "./util";

// Entries of a list as saved (before they are read in)
export type RawEntry = Record<string, unknown>;

// Surgeons and the mnemonic shown in the ward list's Consultant column.
// On surgical wards, a patient whose consultant mnemonic isn't on this
// list is a medical boarder.
export function setSurgeons(
  s: State,
  list: RawEntry[] | null | undefined,
  label: string | null,
): void {
  s.surgeons = (list || [])
    .map((r) => ({
      name: clean(r.name),
      specialty: clean(r.specialty),
      mnemonic: norm(r.mnemonic),
    }))
    .filter((r) => r.mnemonic);
  s.surgMnemonics = new Set(s.surgeons.map((r) => r.mnemonic));
  s.surgFile = label;
}

export function setDirectory(
  s: State,
  list: RawEntry[] | null | undefined,
  label: string | null,
): void {
  s.directory = (list || [])
    .map((r) => {
      const ward = norm(r.ward),
        directorate = clean(r.directorate) || "Unassigned";
      return {
        ward,
        display: clean(r.display) || ward,
        specialty: clean(r.specialty),
        directorate,
        partOf: clean(r.partOf),
        // Saved before the Surgical ward tick box: see DEFAULT_SURGICAL_WARDS
        surgical:
          typeof r.surgical === "boolean"
            ? r.surgical
            : SURGERY_DIRECTORATES.includes(directorate.toLowerCase()) ||
              DEFAULT_SURGICAL_WARDS.includes(ward),
      };
    })
    .filter((r) => r.ward);
  s.dirFile = label;
}

// Reads one of the lists into the planner (label: where it came from,
// shown in the status box; null if it couldn't be read)
export function loadList(
  s: State,
  kind: ListKind,
  list: unknown[] | null | undefined,
  label: string | null,
): void {
  if (kind === "dir") setDirectory(s, list as RawEntry[], label);
  else if (kind === "dset") setDirSettings(s, list, label);
  else setSurgeons(s, list as RawEntry[], label);
}

// Formats a list back into the exact JavaScript file format needed for
// "ward_directory.js" etc. (one JSON entry per line), as kept in data/
export function dataFileText(kind: ListKind, items: unknown[]): string {
  const f = LISTS[kind];
  return (
    `// ${f.title} for the Pharmacy Workload Planner.\n` +
    `// Edit it on the "${f.page}" page of the Workload Snapshot Planner app. If editing by hand,\n` +
    `// keep the JSON format: double quotes, and a comma after every entry but the last.\n` +
    `window.${f.global} = {\n  "${f.key}": [\n` +
    items.map((i) => "    " + JSON.stringify(i)).join(",\n") +
    `\n  ]\n};\n`
  );
}
