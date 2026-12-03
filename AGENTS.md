# Workload Snapshot Planner – notes for agents

- One product: the Power Apps PCF control (`npm run build:pcf` for the bundle; `npm run build`
  also packages the solution with `dotnet build -c Release` in pcf/WorkloadSnapshotSolution).
  See README.md for the layout and docs/SETUP.md for the Power App side.
- `src/core` must stay free of page code (no document/window/localStorage). `src/ui` is the page;
  anything host-specific goes in `src/hosts/pcf` via `PlannerHost`.
- Verify: `npm run check` (typecheck, lint, format, unit tests), then `npm run build:pcf`
  (or `npm run build` when the .NET SDK is available).
- Privacy is the point of this project: uploaded reports are read in the browser and only the
  de-identified `Snapshot` (src/core/types.ts, src/core/snapshot.ts) is sent out via `saveRequest`.
  Never add names, hospital numbers, birthdates, ages, sex, status comments, medicines, doses,
  history or non-boarder beds to a snapshot, and never send report text out. `parseSnapshot` keeps
  only the known fields. tests/unit/snapshot.test.ts pins this. A snapshot format change must bump
  `SNAPSHOT_VERSION`.
- The workload table built from snapshots must equal the original Workload Planner's table from the
  full reports: tests/unit/snapshot.test.ts compares against `tests/fixtures/baseline/tables.json`
  (captured once from the original project, commit 4aec927, with the frozen lists in
  `tests/fixtures/lists/`). An intentional table change must update that file and be listed in
  README.md "Differences". Don't edit the frozen lists unless re-capturing the baseline.
- `scripts/check-no-network.mjs` runs before every PCF build and follows the control's imports from
  `index.ts`. Don't weaken it to get a build through – the control must only send data out via
  `saveRequest`. Snapshots are hard-deleted by the WSPExpireSnapshots / WSPDeleteSnapshots flows
  (docs/SETUP.md step 4) – never use `RemoveIf` on WorkloadSnapshots.
- `check-no-network.mjs` reads `from "..."` / `import "..."` anywhere in a file as an import (the
  space is optional), so avoid the word "from" directly before a quote in strings and comments.
  It also rejects any mention of `fetch` and `context` other than `context.parameters`, even in
  comments: reword such text. It pins `pcf/WorkloadSnapshotPCF/webpack.config.js` and
  `featureconfig.json` by hash (update `PINNED_BUILD` after a reviewed change) and allows only
  the manifest's current elements and five properties. Its cases are in
  tests/unit/check-no-network.test.ts.
- Releases: bump the control version in `ControlManifest.Input.xml` and the solution version in
  `src/Other/Solution.xml`. The built-in lists are generated from `data/*.js` by
  `scripts/prepare-pcf.mjs`.
- Lists are `ListKind`s (`dir`, `surg`, `dset` = directorate settings); adding one touches
  `LISTS`/`LIST_KINDS`/`DATA_FILES`, `ED`, the pcf host's labels, the template, `prepare-pcf.mjs`
  and `tests/support/lists.ts`. Time cut-offs come from `cutoffsFor` (src/core/settings.ts) and are
  applied when the table is drawn, so they don't belong in snapshots.
- Medical boarders: consultant mnemonics are in every snapshot so boarders are recalculated live;
  beds are saved only for patients who were boarders at upload (`snapWard`), others show `?`.
  `findsBoardersOn` in snapshot.ts must follow the same rule as `findsBoarders` in wards.ts.
- "Copy for Workload Tracker" (`src/core/tracker.ts`) must mask (`~~~~~`) every field a snapshot
  doesn't keep (pinned by tests/unit/tracker.test.ts). The workbook (`Workload Tracker.xlsx`,
  git-ignored) holds staff and patient details – never commit it.
- New dependencies: exact versions published at least 7 days ago.
- Never commit report files (`Ward Reports/`, `tests/private/`) – they contain patient data. Only the
  synthetic fixtures in `tests/fixtures/` may be committed.
- `npm run pull-lists` copies the live app's lists (WorkloadSnapshotConfig exported as CSV into
  `Downloaded Power App lists (WorkloadSnapshotConfig CSV)/`, git-ignored) into `data/*.js`.
  Reader: `scripts/power-app-csv.ts` (tested in tests/unit/power-app-csv.test.ts).
