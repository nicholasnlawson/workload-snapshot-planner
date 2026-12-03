# Pharmacy Workload Snapshot Planner

Builds the daily directorate workload table from Pharmacy **Ward List** and
**Review List** reports, and finds medical boarders on surgical wards. It
runs as a Power Apps / Teams code component (PCF control). Reports are read
in the uploader's browser, and **only de-identified snapshots** (times, status
codes, consultant mnemonics, counts and medical boarders' beds) are saved in
SharePoint and shared with everyone.

It began as a copy of the Workload Planner (the
`Daily workload tracker refactor` project, commit 4aec927) and differs from it as
described under "Differences" below. Power App setup: `docs/SETUP.md`.

| Product                           | Built with      | Output                                                                  |
| --------------------------------- | --------------- | ----------------------------------------------------------------------- |
| Power Apps / Teams code component | `npm run build` | `pcf/WorkloadSnapshotSolution/bin/Release/WorkloadSnapshotSolution.zip` |

## How the code is organised

```
src/
  core/            the logic, with no page code (testable on its own)
    wardList.ts      reading Ward List reports (incl. ward list with history)
    reviewList.ts    reading Review List reports (unreviewed prescriptions)
    pages.ts         PDF/text page handling (PDF.js rows <-> fixed-width text)
    snapshot.ts      reports -> de-identified snapshots, and snapshots -> wards
    reports.ts       reading uploaded files, newest-report rules, rebuilding from snapshots
    lists.ts         reading the lists (ward directory, surgeons, directorate settings)
    settings.ts      directorate settings: default columns and time cut-offs
    wards.ts         workload statistics, combined wards, directorates, boarders
    table.ts         the workload table (screen, email, text, CSV)
    tracker.ts       "Copy for Workload Tracker"
    status.ts        the status box and its checks
    editors.ts       list editor fields and the checks made before saving
  ui/              the page (template, buttons, editors)
    host.ts          what the host must provide (PlannerHost)
  hosts/pcf/       Power App: SharePoint round trip, built-in lists
  styles/planner.css
data/              the lists and directorate settings (the app's built-in copies)
lib/               PDF.js 3.11.174 (pinned by checksum)
pcf/               the PCF project and the solution that packages it
scripts/           build, network check and list scripts
tests/             unit tests, synthetic fixtures, baseline tables
```

## What a snapshot holds

See `Snapshot` in `src/core/types.ts`. For each ward on a ward list: its code,
when the report was run and its printed total, and for each patient: admission
time (`a`, with `d: 1` when only the date was printed), status code and time
(`s`, `t`), consultant mnemonic (`c`) and, **for medical boarders only**, the
bed (`b`). Boarders are listed first; the other patients are sorted by time, so
their order says nothing about their beds. For a review list: when it was run,
its Grand Total, the wards it covers and `[ward, prescribed time]` for each
item. Times are milliseconds since 1970 (UTC). Snapshots are saved as JSON
(`snapshotText`, with a version number) and read back with `parseSnapshot`,
which keeps only these fields and refuses anything else.

The directorate cut-offs (Hx bands, UQ, Q, PRI, TMR, Not r/v, Unreviewed items;
any kind may have none) are applied
when the table is drawn, so changing them changes the table for snapshots
already saved. Boarders are worked out again from the consultant mnemonics
each time, so a change to the surgeon list or the Surgical ward ticks counts
for saved snapshots too; a patient who has only just become a boarder has no
saved bed and is shown as `?` in the Boarders box.

## Commands

```bash
npm ci                                    # once (root tooling)
npm ci --prefix pcf/WorkloadSnapshotPCF   # once (Power Apps tooling)

npm run check        # typecheck, lint, format check, unit tests
npm run build:pcf    # the control bundle only (development build)
npm run build        # control bundle + solution zip (needs the .NET SDK)
npm run pull-lists   # copy the live app's lists into data/ (see below)
```

### Releasing

- Bump `version` in `pcf/WorkloadSnapshotPCF/WorkloadSnapshotPlanner/ControlManifest.Input.xml`
  and `<Version>` in `pcf/WorkloadSnapshotSolution/src/Other/Solution.xml`, then
  follow `docs/SETUP.md` step 1.
- The app's built-in lists are generated from `data/*.js` on every build
  (`scripts/prepare-pcf.mjs`).
- Before changing the code, copy the lists edited in the live app into `data/`:
  in SharePoint open **WorkloadSnapshotConfig** → **Export** → **Export to CSV**,
  put the file in `Downloaded Power App lists (WorkloadSnapshotConfig CSV)/`, run
  `npm run pull-lists` (`-- --dry-run` to preview) and check `git diff data/`.

## Tests

- `tests/unit/snapshot.test.ts` reads the synthetic mock reports, makes their
  snapshots, passes them through the SharePoint rows and back, and checks every
  workload table (screen, email, text, CSV, for every directorate, with and
  without staffing) is exactly what the original Workload Planner made from the
  full reports (`tests/fixtures/baseline/tables.json`, captured from commit
  4aec927 with the frozen lists in `tests/fixtures/lists/`). It also checks the
  saved snapshots hold no names, hospital numbers, dates of birth, comments,
  medicines or history, and only boarders' beds.
- Parser, statistics, settings, tracker and status tests build small synthetic
  reports with `tests/support/reports.ts`; `tests/support/load.ts` loads reports
  through their snapshots as the app does.
- `tests/unit/check-no-network.test.ts` checks the network guard still catches
  problems.

## Differences from the Workload Planner

1. Power App only: the browser (HTML) version, its host code and the legacy
   parity harness and goldens are not included.
2. No critical medicines or high-risk conditions: their lists, editors, data
   files, matching and status lines are gone. A ward list with history is read
   as a plain ward list (its medical history lines are skipped); it is still
   used for the counts only when no plain ward list is loaded for a ward.
3. No Patient details section and no printing of ward lists: the page ends
   with the workload table and its key.
4. Reports are never saved. Each upload is reduced to a snapshot (above) in the
   uploader's browser, and the snapshots are saved in the **WorkloadSnapshots**
   SharePoint list (same chunked rows as the old WorkloadReports list, with
   `Kind` = `ward`, `hx` or `review`), deleted after 12 hours by the
   `WSPExpireSnapshots` / `WSPDeleteSnapshots` flows. The status checks that
   listed beds now give numbers of patients (unrecognised status codes, no
   admission date, no consultant). The check for unreviewed items not matched to
   a patient is gone (snapshots keep no hospital numbers).
5. **Copy for Workload Tracker** copies all loaded wards, whichever
   directorate is shown, and fills the columns a snapshot doesn't keep with
   `~~~~~`: bed (except medical boarders'), surname, forename, x_number, dob,
   age, sex and status_comment; notes are blank. Ward, consultant, admission
   time and status code and time are kept.
6. New names so both apps can be installed side by side: control
   `WorkloadTools.WorkloadSnapshotPlanner` (version 0.0.1), solution
   `WorkloadSnapshotSolution` (1.0.0.1), SharePoint lists **WorkloadSnapshots**
   and **WorkloadSnapshotConfig** (Title `dir`, `surg` or `dset`), flows
   `WSPExpireSnapshots` and `WSPDeleteSnapshots`. The control's properties are
   unchanged (`reportsData` now carries the snapshot rows).
