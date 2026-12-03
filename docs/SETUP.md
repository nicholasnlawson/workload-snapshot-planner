# Workload Snapshot Planner – Power App setup

The Workload Snapshot Planner is a **code component** (PCF control), packaged
as a solution and placed on a canvas app (built the same way as the GNCR
Processor Power App and the original Workload Planner). It uses its own
control, solution, SharePoint lists and flows, so it can be installed
alongside the original Workload Planner.

| What | Where |
| --- | --- |
| Lists (ward directory, surgeon mnemonics, directorate settings) | The **WorkloadSnapshotConfig** SharePoint list. Until a list is first saved from the app, the built-in copy (taken from the `data/*.js` files) is used |
| Uploaded reports | **Not saved.** Each report is read in the browser of the person who uploads it, and only a de-identified **snapshot** of it (numbers, times and codes, below) is saved in the **WorkloadSnapshots** SharePoint list, so **everyone who opens the app sees the same table**. Snapshots are **permanently deleted 12 hours after upload** (not sent to the recycle bin) |
| **Clear reports (for everyone)** | Permanently deletes the shared snapshots straight away |
| Typed-in boxes (pharmacists, comments, boarders) | Kept on your screen only |

Only standard connectors are used (SharePoint, and Power Automate with
SharePoint), and the control declares no external services, so a standard
Microsoft 365 Power Apps licence is enough.

> **Information governance.** A snapshot holds, for each ward on a ward
> list: the ward code, when the report was run and its printed patient
> total; and for each patient: when they were admitted, their pharmacy
> status code (UQ, Q, PRI, TMR, PRC or other) and when it was set, and
> their consultant's mnemonic. The **bed number is saved only for medical
> boarders** (patients on a ward ticked *Surgical ward* whose consultant
> isn't on the Surgeon mnemonics list), so their beds can be shown in the
> Boarders column. Other patients are saved in time order, so their order
> says nothing about their beds. For a review list it holds when it was run,
> its printed Grand Total, the wards it covers and, for each unreviewed
> item, its ward and when it was prescribed. **No names, hospital numbers,
> birthdates, ages, sex, status comments, medicines, doses or medical
> history are saved**, and the report text never leaves the uploader's
> computer. The file name of each report and the uploader's name are saved
> alongside, so don't put patient details in report file names. Data is
> stored for 12 hours only.
## Folder layout

```
src/                           the planner
  core/                          reading reports, snapshots, counting, building the tables
  ui/                            the page and its buttons
  hosts/pcf/                     Power App parts: SharePoint round trip, lists
  styles/planner.css             styles, scoped to .wp-root
data/                          the lists; the app's built-in copies are made from these
lib/                           PDF.js 3.11.174 (bundled into the control)
pcf/
  WorkloadSnapshotPCF/         code component (TypeScript)
    WorkloadSnapshotPlanner/
      ControlManifest.Input.xml   properties of the control
      index.ts                    passes data between the app and the planner
      css/                        copy of src/styles/planner.css (made by the build)
    featureconfig.json, webpack.config.js   let PDF.js be bundled
  WorkloadSnapshotSolution/    solution that packages the control for import
scripts/
  prepare-pcf.mjs              makes the built-in lists and stylesheet copy
  check-no-network.mjs         stops the build if the control could send data anywhere
```

## 1. Build the solution (developer PC)

Needs Node.js and the .NET SDK (as for the GNCR Processor).

```bash
cd pcf/WorkloadSnapshotPCF
npm ci
npm run build                       # quick check (development build)
cd ../WorkloadSnapshotSolution
dotnet build -c Release             # makes bin/Release/WorkloadSnapshotSolution.zip
```

(From the project root, `npm run build:pcf` does the quick check too, and
`npm run build` does both steps.)

When releasing a change, increase `version` in `ControlManifest.Input.xml`
(e.g. 0.0.1 → 0.0.2) and `<Version>` in `pcf/WorkloadSnapshotSolution/src/Other/Solution.xml`, or Power Apps
won't pick up the new control.

Every build first runs `scripts/check-no-network.mjs` (also on its own with
`npm run check:network`). The build scripts run it before anything else, and
`webpack.config.js` runs it again whenever the control is bundled, so it also
runs for `dotnet build` and when `pcf-scripts` is run directly. It checks every
file the control is built from, following the imports from `index.ts` into
`src/core`, `src/ui` and `src/hosts/pcf`. The build stops if the control's code:

- uses anything that can send or load data over the network (`fetch`,
  `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `postMessage`, `window.open`,
  `eval`, dynamic imports, images or other elements with a web address, CSS
  `url()` / `@import`, any `http(s)://` address),
- uses the Power Apps platform's own APIs (anything on `context` other than
  `context.parameters`, such as `context.webAPI` or `context.navigation`),
- keeps data on the computer (browser storage other than the column choices,
  or saving files),
- reaches browser features in ways the check can't read (globals by a
  computed name, `globalThis`, `Function()`, code held as text),
- imports any module other than its own files and PDF.js, or reaches code
  outside those folders,
- uses a PDF.js file other than the pinned, checked 3.11.174 copy,
- has a changed `webpack.config.js` or `featureconfig.json` (pinned by hash),
  a Babel configuration file, or a `"browser"` section in a `package.json`, or
- has anything in the manifest beyond the expected elements: it must declare
  `external-service-usage enabled="false"`, ask for no platform features
  (`feature-usage`), list no external domain or extra resource, and have
  exactly its five properties, `saveRequest` being the only output.

The check works by reading the text, so it also counts some harmless text
(for example a comment with "from" directly before a quote, or the word
"context"); reword such text rather than loosening the check.

The only data path out of the control is then its `saveRequest` output, which
the app writes to SharePoint; for reports it carries only the de-identified
snapshots. The check stops changes being built by mistake.
The runtime enforcement is the environment settings in step 7.

## 2. Create the SharePoint lists

In the Teams channel's SharePoint site (Teams → channel → **Files** → **Open in
SharePoint** → **New** → **List** → **Blank list**), create two lists. For every
**Chunk** column choose **Multiple lines of text**, **Plain text**, with
**Append changes to existing text** switched off.

**WorkloadSnapshots**

| Column | Type | Holds |
| --- | --- | --- |
| Title (existing) | Single line of text | Snapshot key |
| FileName | Single line of text | Original file name |
| Kind | Single line of text | `ward`, `hx` (ward list with history) or `review` |
| Seq | Number (0 decimal places) | Chunk number, from 0 |
| Parts | Number (0 decimal places) | Number of chunks for the snapshot |
| Chunk | Multiple lines of text (plain) | Up to 30,000 characters of the snapshot (JSON) |
| UploadedBy | Single line of text | Name of the person who uploaded it |

The upload time is the list's built-in **Created** column.

In **WorkloadSnapshots** → **Settings** (cog) → **List settings** →
**Advanced settings**, set **Allow items from this list to appear in search
results** to **No**.

**WorkloadSnapshotConfig**

| Column | Type | Holds |
| --- | --- | --- |
| Title (existing) | Single line of text | `dir`, `surg` or `dset` (directorate settings) |
| Seq | Number (0 decimal places) | Chunk number, from 0 |
| Parts | Number (0 decimal places) | Number of chunks |
| Chunk | Multiple lines of text (plain) | Up to 30,000 characters of the list (JSON) |
| SavedBy | Single line of text | Name of the person who saved it |

## 3. Import the code component

 make.powerapps.com → *same environment* → **Solutions** → **Import solution**
   → choose `WorkloadSnapshotSolution.zip` → **Import**.

## 4. Create the flows that permanently delete snapshots

The app's own deletions (Power Fx `Remove` / `RemoveIf`) and Power Automate's
**Delete item** action send items to the site recycle bin, where SharePoint
keeps them for up to 93 days. A SharePoint REST `DELETE` request removes them
permanently, skipping both the site and the site collection recycle bins. Both
flows below use only REST `DELETE` requests, so the app never deletes
snapshots itself. Only standard connectors are used.

Both flows only ever read the items' ID numbers, never the snapshots, so
nothing about patients is kept in the flows' run history.

### How to build a flow in Power Automate (read this first)

If you haven't built a flow before, these are the techniques both flows use:

- **Where**: go to make.powerautomate.com and check the environment name in the
  top right matches the one you imported the solution into (top right in
  make.powerapps.com). If it doesn't, click it and switch.
- **Adding a step**: in the designer, click **+ New step** (classic designer) or
  the **+** on the arrow below a step (new designer), search for the action
  (e.g. `SharePoint HTTP` to find *Send an HTTP request to SharePoint*), and
  click it. The first time you use a SharePoint action you'll be asked to sign
  in to create a connection.
- **Renaming a step**: click the step's `...` menu → **Rename**. Renaming
  matters: expressions such as `body('Get_snapshot_IDs')` use the step's name
  with spaces changed to underscores, so if you don't rename, or rename to
  something different, the expressions below won't work.
- **Site Address**: pick the team's SharePoint site from the dropdown. If it
  isn't listed, choose **Enter custom value** and paste the site's address
  (the address you see in the browser when you open the site, up to but not
  including `/Shared Documents` or anything after it).
- **Text with `@{...}` in it (expressions)**: anything starting with `@{` is a
  calculated *expression*, not literal text. In the classic designer, click in
  the box, then in the pop-up choose the **Expression** tab, paste the
  expression **without** the `@{` and `}` and click **OK/Update**. In the new
  designer, click in the box, click the **fx** (lightning/flash) icon, paste
  the expression without `@{` `}` and click **Add**. Text typed straight into
  the box stays literal — make sure the `@{...}` parts end up as blue/purple
  tokens, not plain text. Where the Uri has literal text mixed with an
  expression (the `$filter` and `DELETE` Uris below), type the literal parts
  and insert the expression where it appears.
- **Dynamic content**: simple values like `Status code` can be picked from the
  **dynamic content** / lightning-bolt panel instead of being typed as
  expressions — pick the one belonging to the right step (e.g. the DELETE
  action, not the GET).
- **Configure run after**: click a step's `...` menu → **Configure run after**
  to control when it runs if the previous step fails. This is how the flows
  carry on past expected errors.
- **Testing**: after saving, use **Test** (top right) → **Manually** → **Run
  flow** for the instant flow, or just wait for the scheduled one (or run it
  from the flow's page with **Run**). Open the run to see each step's inputs
  and outputs — the GET step's output should show `value` with the IDs.

> The expressions below are written for the **classic designer** names
> (`Apply_to_each`). The new designer calls the loop `For_each` — use the
> variant shown in brackets instead.

### Flow 1 – WSPExpireSnapshots

Deletes each snapshot 12 hours after upload, even when nobody opens the app.

1. make.powerautomate.com → **Create** (left-hand bar) → **Scheduled cloud
   flow**. In the dialog: name it `WSPExpireSnapshots`, set **Repeat every**
   to **15 minutes** (15 / Minute), click **Create**. The flow opens with the
   *Recurrence* trigger already in place.
2. Click **+ New step** / **+** below the trigger and add **SharePoint – Send
   an HTTP request to SharePoint**. Rename it to `Get snapshot IDs` and set:
   - Site Address: the team's site
   - Method: `GET`
   - Uri: type
     `_api/web/lists/getbytitle('WorkloadSnapshots')/items?$select=Id&$top=5000&$filter=Created lt datetime'`
     then insert the expression `formatDateTime(addHours(utcNow(), -12), 'yyyy-MM-ddTHH:mm:ssZ')`
     then type the closing `'`. (The whole thing reads:
     `_api/web/lists/getbytitle('WorkloadSnapshots')/items?$select=Id&$top=5000&$filter=Created lt datetime'@{formatDateTime(addHours(utcNow(), -12), 'yyyy-MM-ddTHH:mm:ssZ')}'`)
   - Headers: click the headers box / **Show advanced options**, add one entry
     with key `Accept` and value `application/json;odata=nometadata`
3. Add an **Apply to each** control (search `apply to each`; called **For
   each** in the new designer). In its *Select an output from previous steps*
   box, insert the expression `body('Get_snapshot_IDs')?['value']`.
4. Click **Add an action** **inside the loop** and add **SharePoint – Send an
   HTTP request to SharePoint**:
   - Site Address: the team's site
   - Method: `DELETE`
   - Uri: type
     `_api/web/lists/getbytitle('WorkloadSnapshots')/items(`
     then insert the expression `items('Apply_to_each')?['Id']`
     (use `items('For_each')` in the new designer), then type the closing
     `)`. Reading `Id` with `?` means a missing value deletes nothing rather
     than erroring.
   - Headers: key `IF-MATCH`, value `*` (required by SharePoint for DELETE)
5. **Save**. It now runs every 15 minutes; nothing else is needed. You can
   watch a run from the flow's page to confirm the GET finds IDs and the
   DELETEs succeed.

### Flow 2 – WSPDeleteSnapshots

Runs when the planner's **Clear reports (for everyone)** button is pressed.

1. **Create** → **Instant cloud flow**. In the dialog: name it
   `WSPDeleteSnapshots`, under *Choose how to trigger this flow* tick **When
   Power Apps calls a flow (V2)** (search `power apps` if it's not shown),
   click **Create**. No inputs are needed on the trigger.
2. Add **Initialize variable** (search `initialize variable`):
   - Name: `Failures`
   - Type: `Array`
   - Value: leave empty (an empty array)
3. Add **SharePoint – Send an HTTP request to SharePoint** and rename it
   `Get snapshot IDs` (same as Flow 1 but without the `$filter`, so it gets
   every snapshot):
   - Site Address: the team's site
   - Method: `GET`
   - Uri: `_api/web/lists/getbytitle('WorkloadSnapshots')/items?$select=Id&$top=5000`
   - Headers: `Accept` = `application/json;odata=nometadata`
4. Add an **Apply to each** / **For each** with input
   `body('Get_snapshot_IDs')?['value']` (as an expression). Inside the loop,
   add these two actions in order:
   1. **SharePoint – Send an HTTP request to SharePoint**:
      - Site Address: the team's site
      - Method: `DELETE`
      - Uri: `_api/web/lists/getbytitle('WorkloadSnapshots')/items(` +
        expression `items('Apply_to_each')?['Id']`
        (`items('For_each')` in the new designer) + `)`
      - Headers: `IF-MATCH` = `*`
   2. A **Condition** control (search `condition`). Before setting it up,
      click its `...` → **Configure run after** and **untick everything except
      "has failed"**, then **Done**. This makes the condition run only when
      the DELETE fails — a `404` is expected when the item was already
      deleted by WSPExpireSnapshots or another user, so only other failures
      count. In the condition:
      - Left box: pick **Status code** *of the DELETE action* from dynamic
        content (be careful not to pick the GET's)
      - Operator: **is not equal to**
      - Right box: `404`
      - In the **If yes** branch, add **Append to array variable**:
        Name `Failures`, Value: the DELETE's **Status code** from dynamic
        content. (The **If no** branch stays empty.)
5. Below the loop, add a second **Condition**. Click its `...` → **Configure
   run after** and tick **both "is successful" and "has failed"** — it must
   run whether or not the loop above ended in failure. In the condition:
   - Left box: expression `length(variables('Failures'))`
   - Operator: **is greater than**
   - Right box: `0`
   - In the **If yes** branch, add **Terminate** (search `terminate`):
     Status `Failed`, Message `One or more snapshots failed to delete`.
     (The **If no** branch stays empty.)
6. Below that condition, add **Respond to a Power App or flow** (search
   `respond`). Click **Add an output** → **Number**, name it `DELETED`, and
   set its value to the expression
   `length(body('Get_snapshot_IDs')?['value'])`. This makes the app wait
   until the deletion has finished. If any non-404 deletion fails, the flow
   terminates as failed before reaching this step, and the app shows an
   error.
7. **Save**, then test it: **Test** → **Manually** → **Run flow**. It should
   finish green even when there is nothing to delete (the loop just does
   nothing). If you build this flow **before** building the canvas app, step
   5's Power Automate pane will find it when you build the app.

Never delete snapshots with `Remove` / `RemoveIf` in the app.

The lists in **WorkloadSnapshotConfig** (ward directory, surgeon mnemonics,
directorate settings) contain no patient data. They are replaced with
`RemoveIf`, so old versions go to the recycle bin and can be restored.

## 5. Build the canvas app

1. **Create** → **Blank app** → **Blank canvas app**, format **Tablet**.
   Name it e.g. *Pharmacy Workload Snapshot Planner*.
2. **Settings** → **Display**: turn **off** *Scale to fit* and *Lock aspect
   ratio*. **Settings** → **General** → **Data row limit**: `2000`.
3. **Data** → **Add data** → **SharePoint** → the team's site → tick
   **WorkloadSnapshots** and **WorkloadSnapshotConfig**.
4. **Insert** → **Get more components** → **Code** → tick
   **WorkloadSnapshotPlanner** → **Import**. Then from **Insert** → **Code components** add it to the
   screen and rename it `wpPlanner`.
5. Add a **Button** named `btnLoad` (set **Visible** to `false`) and a
   **Timer** named `tmrRefresh` (**Visible** `false`).
6. Left-hand bar → **Power Automate** → **Add flow** → **WSPDeleteSnapshots**
   (from step 4).
7. Set the formulas below (copy and paste them into the formula bar).

**Screen1.OnVisible**

```
Select(btnLoad)
```

**btnLoad.OnSelect** – loads the shared data, leaving out snapshots more than
12 hours old (WSPExpireSnapshots deletes those)

```
ClearCollect(
    colReports,
    ForAll(
        Filter(WorkloadSnapshots, Created >= DateAdd(Now(), -12, TimeUnit.Hours)),
        {
            ReportKey: Title,
            FileName: FileName,
            Kind: Kind,
            Seq: Seq,
            Parts: Parts,
            Chunk: Chunk,
            UploadedBy: UploadedBy,
            UploadedAt: Created
        }
    )
);
ClearCollect(
    colConfig,
    ForAll(
        WorkloadSnapshotConfig,
        {Kind: Title, Seq: Seq, Parts: Parts, Chunk: Chunk, SavedBy: SavedBy, SavedAt: Created}
    )
);
Set(varReportsJson, JSON(colReports));
Set(varConfigJson, JSON(colConfig))
```

**tmrRefresh** – picks up colleagues' uploads every 5 minutes

| Property | Value |
| --- | --- |
| Duration | `300000` |
| Repeat | `true` |
| AutoStart | `true` |
| OnTimerEnd | `Select(btnLoad)` |

**wpPlanner** properties

| Property | Value |
| --- | --- |
| X / Y | `0` / `0` |
| Width / Height | `Parent.Width` / `Parent.Height` |
| reportsData | `varReportsJson` |
| configData | `varConfigJson` |
| userName | `User().FullName` |
| saveStatus | `varSaveStatus` |

**wpPlanner.OnChange** – saves what the planner asks for, then reloads

```
If(
    !IsBlank(Self.saveRequest),
    With(
        {req: ParseJSON(Self.saveRequest)},
        Switch(
            Text(req.op),
            "addReports",
            IfError(
                ForAll(
                    Table(req.rows),
                    Patch(
                        WorkloadSnapshots,
                        Defaults(WorkloadSnapshots),
                        {
                            Title: Text(ThisRecord.Value.ReportKey),
                            FileName: Text(ThisRecord.Value.FileName),
                            Kind: Text(ThisRecord.Value.Kind),
                            Seq: Value(ThisRecord.Value.Seq),
                            Parts: Value(ThisRecord.Value.Parts),
                            Chunk: Text(ThisRecord.Value.Chunk),
                            UploadedBy: User().FullName
                        }
                    )
                );
                Set(varSaveStatus, "Report snapshots saved for everyone at " & Text(Now(), "hh:mm:ss") & ". They are permanently deleted 12 hours after upload."),
                Set(varSaveStatus, "Error saving reports: " & FirstError.Message)
            ),
            "clearReports",
            IfError(
                WSPDeleteSnapshots.Run();
                Set(varSaveStatus, "Reports permanently deleted for everyone at " & Text(Now(), "hh:mm:ss") & "."),
                Set(varSaveStatus, "Error clearing reports: " & FirstError.Message)
            ),
            "saveConfig",
            IfError(
                RemoveIf(WorkloadSnapshotConfig, Title = Text(req.kind));
                ForAll(
                    Table(req.rows),
                    Patch(
                        WorkloadSnapshotConfig,
                        Defaults(WorkloadSnapshotConfig),
                        {
                            Title: Text(ThisRecord.Value.Kind),
                            Seq: Value(ThisRecord.Value.Seq),
                            Parts: Value(ThisRecord.Value.Parts),
                            Chunk: Text(ThisRecord.Value.Chunk),
                            SavedBy: User().FullName
                        }
                    )
                );
                Set(varSaveStatus, "Saved for everyone at " & Text(Now(), "hh:mm:ss") & "."),
                Set(varSaveStatus, "Error saving: " & FirstError.Message)
            ),
            "refresh",
            Set(varSaveStatus, "Refreshed at " & Text(Now(), "hh:mm:ss") & ".")
        )
    );
    Select(btnLoad)
)
```

Messages that start with "Error" are shown in red in the planner.

When it opens, the planner also sends `{"op": "load"}` (repeated a few times
until the reports arrive), because `Screen1.OnVisible` doesn't always run
`Select(btnLoad)` when the app starts (e.g. in Teams). No `Switch` branch is
needed for it: the `Select(btnLoad)` at the end does the loading.

8. **Save** and **Publish**. **Share** the app with the team's Microsoft 365
   group (the same people who can see the channel's SharePoint site). When
   prompted, share the WSPDeleteSnapshots flow's SharePoint connection as well, or
   have each user sign in to it.

## 6. Add the app to the Teams channel

In the channel, click **+** (Add a tab) → **Power Apps** → choose *Pharmacy
Workload Snapshot Planner* → **Save**. The Excel workload tracker already in the channel
is unaffected – paste the copied table into it as before.

## 7. Block external connections in the environment (admin)

The build check (step 1) stops the control being *built* with network access.
These environment settings make the platform itself block anything else. They
need a Power Platform admin and apply to every app in the environment, so
agree them with the admin first.

1. **Content security policy** – stops the browser connecting anywhere other
   than Microsoft's own Power Platform services. Power Platform admin centre →
   Environments → *your environment* → **Settings** → **Product** →
   **Privacy + Security** → **Content security policy** → **Canvas**. Leave
   **connect-src** (and the other directives) at their defaults, i.e. don't
   add any sources. Turn on **Enable reporting**, check the app still works,
   then turn on **Enforce content security policy**. The code component runs
   inside the app's page, so its requests are blocked as well.
   (CSP needs a Dataverse environment, which code components need anyway.)
2. **Data policy (DLP)** – stops the app or flows being given other connectors.
   Admin centre → **Policies** → **Data policies** → **New policy**, scoped to
   this environment: put **SharePoint** in **Business**, everything else
   (including **HTTP**, **HTTP with Microsoft Entra ID** and custom connectors)
   in **Blocked**, and set the default group for new connectors to
   **Blocked**. Microsoft's own non-blockable connectors, such as Dataverse and
   Approvals, stay available.

## Updating the lists or the code

- Lists: edit them on the app's Ward directory / Surgeon mnemonics /
  Directorate settings pages and click **Save**
  (directorate settings are saved like the other lists, with Title `dset`; the
  formulas above need no change) – the change applies to
  everyone straight away (others see it on their next refresh).
- Code: change the code in `src/` (see README.md), bump the versions
  (step 1), rebuild, re-import the
  solution, then in the canvas app accept the code component update and
  re-publish.
