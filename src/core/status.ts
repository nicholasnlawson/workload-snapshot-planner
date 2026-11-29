// =====================================================================
// THE STATUS BOX
// =====================================================================
// buildStatus() makes the status box under the file drop zone. It
// confirms whether the lists loaded, lists every report file loaded
// so far, and runs safety checks (warning if a report's printed total
// doesn't match the number of patients/items found, if a ward has no
// review list, if an Hx patient has no admission date, or if a ward code
// isn't in the directory). Snapshots keep no beds (except boarders'), so
// the checks give numbers of patients.
import { isStale, noRecordPages, staleWarning } from "./reports";
import type { ListKind, LoadedFile, State } from "./types";
import { esc, fmtDateTime } from "./util";
import { dirEntry, findsBoarders, wardStats } from "./wards";

// The parts of the status box that depend on where the planner runs
export interface StatusText {
  // Where a list came from, as HTML (e.g. "ward_directory.js" in quotes)
  listSource(label: string): string;
  // Plain-English explanation (HTML) when a list couldn't be loaded
  dataProblem(kind: ListKind): string;
  // Heading above the loaded reports
  reportsHeading: string;
  // Extra details after a report's kind (e.g. who uploaded it), as HTML
  fileMeta(f: LoadedFile): string;
  // Prefix of problems found in the directorate settings
  problemPrefix(kind: "dset"): string;
}

const patients = (n: number) => `${n} patient${n === 1 ? "" : "s"}`;

export function buildStatus(
  s: State,
  text: StatusText,
  logsOpen: boolean,
  errorsOpen = false,
): string {
  const out: string[] = [];
  out.push(
    s.dirFile
      ? `<div class="ok">Ward directory: ${text.listSource(s.dirFile)} (${s.directory.length} wards)</div>`
      : `<div class="err">No ward directory loaded. ${text.dataProblem("dir")} Specialties and directorates can't be shown.</div>`,
  );
  out.push(
    s.surgFile
      ? `<div class="ok">Surgeon mnemonics: ${text.listSource(s.surgFile)} (${s.surgeons.length} surgeons)</div>`
      : `<div class="err">No surgeon mnemonics list loaded. ${text.dataProblem("surg")} Medical boarders on Surgery wards won't be found.</div>`,
  );
  // Optional: without it the built-in columns and cut-offs are used
  const nSet = s.dirSettings.filter((d) => d.directorate !== "*").length;
  out.push(
    s.dsetFile
      ? `<div class="ok">Directorate settings: ${text.listSource(s.dsetFile)} (${nSet ? `${nSet} directorate${nSet === 1 ? "" : "s"}` : "default only"})</div>`
      : `<div class="warn">No directorate settings loaded. ${text.dataProblem("dset")} The built-in columns and time cut-offs are used.</div>`,
  );
  if (s.files.length) {
    out.push(
      `<div>${text.reportsHeading}</div><ul>` +
        s.files
          .map(
            (f) =>
              `<li>${esc(f.name)} (${f.kind}${text.fileMeta(f)}): ${
                [
                  ...f.wards.map(esc),
                  ...(f.noRecords
                    ? [
                        `${f.noRecords} &ldquo;No records found&rdquo; page${f.noRecords > 1 ? "s" : ""} (closed ward${f.noRecords > 1 ? "s" : ""})`,
                      ]
                    : []),
                ].join(", ") || '<span class="err">no wards found</span>'
              }</li>`,
          )
          .join("") +
        "</ul>",
    );
  }
  if (s.notUsed.length)
    out.push(
      "<div>Not used (a newer report of the same kind was uploaded):</div><ul>" +
        s.notUsed
          .map(
            (d) =>
              `<li>${esc(d.name)}${d.by ? ` (uploaded by ${esc(d.by)} ${fmtDateTime(new Date(d.at))})` : ""}</li>`,
          )
          .join("") +
        "</ul>",
    );
  const warns = [
    ...s.warnings,
    ...(s.dsetProblems || []).map((p) => `${text.problemPrefix("dset")}${p}`),
  ];
  if (s.wards.size && !s.reviews.size)
    warns.push(
      "No review list loaded: the Unreviewed items columns will show \u2013.",
    );
  const closed = s.directory.map((d) => d.ward).filter((c) => !s.wards.has(c));
  const noRecords = noRecordPages(s);
  if ((s.wards.size || noRecords) && closed.length !== noRecords)
    warns.push(
      `${closed.length} directory ward(s) have no ward list data and are shown as Closed${closed.length ? ` (${closed.join(", ")})` : ""}, but ${noRecords} \u201cNo records found\u201d page(s) were loaded. Check that a ward list was run for every ward.`,
    );
  for (const w of s.wards.values()) {
    const st = wardStats(s, w);
    const rv = s.reviews.get(w.code);
    if (rv && isStale(s, w.code, rv))
      warns.push(
        staleWarning(
          s,
          w.code,
          rv,
          "review list",
          "the Unreviewed items columns will show \u2013",
        ),
      );
    else if (s.reviews.size && !rv)
      warns.push(
        `${w.code}: no review list loaded (if this ward has no unreviewed items, its review list may not have been printed).`,
      );
    const hx = s.hxWards.get(w.code);
    if (hx && isStale(s, w.code, hx))
      warns.push(
        staleWarning(
          s,
          w.code,
          hx,
          "ward list with history",
          "it isn't used for this ward",
        ),
      );
    if (w.withHx)
      warns.push(
        `${w.code}: only a ward list with history was loaded. It has no admission times, so Hx hours are counted from midnight on the admission date; load the normal ward list too for exact times.`,
      );
    if (w.reportedTotal != null && w.reportedTotal !== st.pts)
      warns.push(
        `${w.code}: found ${st.pts} patients but the report total says ${w.reportedTotal}.`,
      );
    if (st.unknown.length)
      warns.push(
        `${w.code}: unrecognised status counted as Hx for ${patients(st.unknown.length)} (${[...new Set(st.unknown)].join(", ")}).`,
      );
    if (st.noAdmit.length)
      warns.push(
        `${w.code}: admission date not found for ${patients(st.noAdmit.length)} needing a history; not included in the Hx time columns.`,
      );
    const noCons = findsBoarders(s, w)
      ? w.patients.filter((p) => !p.consultant).length
      : 0;
    if (noCons)
      warns.push(
        `${w.code}: consultant not found for ${patients(noCons)}; not checked for medical boarders.`,
      );
    if (s.dirFile && !dirEntry(s, w.code))
      warns.push(
        `${w.code} is not in the ward directory; add it on the Ward directory page.`,
      );
  }
  if (warns.length)
    out.push(
      '<div class="warn">Check:</div><ul class="warn">' +
        warns.map((x) => `<li>${esc(x)}</li>`).join("") +
        "</ul>",
    );
  // Everything goes in a collapsed "Logs" list; a missing or broken
  // data file, and reports that couldn't be read or used, are also shown
  // outside it so they can't be missed
  const errs = out.filter((x) => x.startsWith('<div class="err">'));
  const problems = [...s.problems, ...unusedReports(s)];
  const top = [...errs];
  // A collapsed "Errors" list (like the Logs), so many problems don't
  // fill the screen
  if (problems.length)
    top.push(
      `<details id="errors" class="err"${errorsOpen ? " open" : ""}><summary>Errors &ndash; ${problems.length} problem${problems.length === 1 ? "" : "s"} with the reports (some couldn\u2019t be used)</summary><ul class="logs-body">` +
        problems.map((x) => `<li>${esc(x)}</li>`).join("") +
        "</ul></details>",
    );
  const n = s.files.length;
  const summary = [
    `${n} report${n === 1 ? "" : "s"} loaded`,
    ...(warns.length
      ? [
          `<span class="warn">${warns.length} check${warns.length === 1 ? "" : "s"}</span>`,
        ]
      : []),
    ...(errs.length
      ? [
          `<span class="err">${errs.length} list${errs.length === 1 ? "" : "s"} not loaded</span>`,
        ]
      : []),
  ].join(", ");
  return (
    top.join("") +
    `<details id="logs"${logsOpen ? " open" : ""}><summary>Logs &ndash; ${summary}</summary><div class="logs-body">${out.join("")}</div></details>`
  );
}

// Review lists and ward lists with history loaded but not used for some of
// their wards because they weren't run within 1 hr of the ward list (one
// line per file; the Check list has the details for each ward)
function unusedReports(s: State): string[] {
  const out: string[] = [];
  for (const f of s.files) {
    const map =
      f.kind === "review list"
        ? s.reviews
        : f.kind === "ward list with history"
          ? s.hxWards
          : null;
    if (!map) continue;
    const stale = f.wards.filter((c) => {
      const e = map.get(c);
      return e && e.file === f.name && s.wards.has(c) && isStale(s, c, e);
    });
    if (!stale.length) continue;
    const run = (map.get(stale[0]) as { reportDate?: Date | null }).reportDate;
    out.push(
      `"${f.name}" (${f.kind}, run ${fmtDateTime(run)}) wasn't used for ${stale.length} of its ${f.wards.length} ward${f.wards.length === 1 ? "" : "s"}: it wasn't run within 1 hr of their ward list. ${f.kind === "review list" ? "Upload a ward list and review list run at about the same time." : "Their ward list was used on its own."}`,
    );
  }
  for (const f of s.files)
    if (
      f.kind === "review list" &&
      f.wards.length &&
      !f.wards.some((c) => s.wards.has(c) || dirEntry(s, c))
    )
      out.push(
        `"${f.name}": its locations (${f.wards.join(", ")}) don't match any ward in the Ward directory or the loaded ward lists, so its items aren't counted for any ward.`,
      );
  return out;
}
