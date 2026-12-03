// =============================================================================
// PHARMACY WORKLOAD SNAPSHOT PLANNER: POWER APPS CODE COMPONENT
// =============================================================================
// Starts the planner inside the Power Apps code component (index.ts in
// pcf/WorkloadSnapshotPCF):
// - The page is drawn inside the control (root), and its styles are scoped
//   to .wp-root.
// - PDF.js is bundled into the control.
// - The lists (and directorate settings) are read from, and saved to, the
//   WorkloadSnapshotConfig SharePoint list (through the host app). The
//   built-in copies (from data/) are used until a list is first saved.
// - Uploaded reports are read here and only their de-identified snapshots
//   (src/core/snapshot.ts) are saved, in the WorkloadSnapshots SharePoint
//   list (through the host app), so that everyone who opens the app sees
//   the same table. Snapshots are cleared 12 hours after upload.
import * as pdfjsLib from "../../../lib/pdf.min.js";
import * as pdfjsWorker from "../../../lib/pdf.worker.min.js";
import {
  esc,
  fmtDateTime,
  LIST_KINDS,
  LISTS,
  type ListKind,
  type PdfJsLike,
} from "../../core";
import { mountPlanner } from "../../ui/app";
import type { PlannerHost } from "../../ui/host";
import { DEFAULT_LISTS } from "./defaults.generated";
import {
  configRows,
  isoTime,
  joinChunks,
  parseJsonArray,
  readSharedSnapshots,
  REPORT_TTL_MS,
  snapshotRows,
} from "./sharepoint";

// PDF.js reads PDFs on the page itself (no separate worker file), as it did
// when lib/pdf.worker.min.js was loaded with a script tag
(globalThis as Record<string, unknown>).pdfjsWorker = pdfjsWorker;

export interface PcfPlannerApi {
  setReports(json: string): void;
  setConfig(json: string): void;
  setSaveStatus(text: string): void;
  setUser(name: string): void;
  destroy(): void;
}

const SAVE_LABEL: Record<ListKind, string> = {
  dir: "Save ward directory",
  surg: "Save surgeon mnemonics",
  dset: "Save directorate settings",
};

// The planner in the code component. requestSave passes a save request
// (JSON) to the host app, which saves it in SharePoint (see docs/SETUP.md).
export function mountPcfPlanner(
  root: HTMLElement,
  out: { requestSave(json: string): void },
): PcfPlannerApi {
  let userName = "";
  let lastRequest: { op: string; kind?: ListKind; id: string } | null = null;
  let requestSeq = 0;
  // Sends a save request to the host app (see SETUP.md for the formulas)
  function requestSave(req: Record<string, unknown> & { op: string }) {
    lastRequest = { ...req, id: `${Date.now()}-${++requestSeq}` };
    out.requestSave(JSON.stringify(lastRequest));
  }
  // The lists from the WorkloadConfig SharePoint list. A list not
  // saved there yet uses its built-in copy.
  const listLabel = (by: unknown, at: number) =>
    `shared list, saved ${by ? `by ${by} ` : ""}${fmtDateTime(new Date(at))}`;
  // The JSON last loaded or saved for each list, so an unchanged list
  // isn't reloaded (which would throw away unsaved edits)
  const configSaved: Partial<Record<ListKind, string>> = {};
  let configBuilt = false;

  const host: PlannerHost = {
    template: {
      saveLabel: SAVE_LABEL,
      savedAs: {
        dir: "once saved.",
        surg: "once saved.",
        dset: "once saved.",
      },
      stepTwoNote:
        "\n      The reports are read on this computer and only de-identified numbers\n      (times, status codes, consultant mnemonics and medical boarders' beds)\n      are shared with everyone who opens the planner. They are cleared\n      automatically 12 hours after they were uploaded.",
      reportButtons:
        '      <button id="refreshBtn" class="btn">Refresh</button>\n      <button id="clearBtn" class="btn">Clear reports (for everyone)</button>',
      afterButtons: '    <div id="shareMsg" class="share-msg"></div>',
    },
    status: {
      listSource: (label) => esc(label),
      // Returns a plain-English explanation when a list failed to load
      dataProblem: (kind) =>
        `The saved <b>${LISTS[kind].title}</b> couldn't be read. Save it again from the ${LISTS[kind].page} page.`,
      reportsHeading:
        "Reports loaded (de-identified snapshots shared with everyone; each is cleared 12 hours after upload):",
      fileMeta: (f) =>
        f.meta
          ? `, uploaded ${f.meta.by ? `by ${esc(f.meta.by)} ` : ""}${fmtDateTime(new Date(f.meta.at))}`
          : "",
      problemPrefix: () => "Directorate settings: ",
    },
    pdfjs: pdfjsLib as unknown as PdfJsLike,
    dropTarget: "root",
    initialPage: "planner",
    user: () => userName,
    reportTtlMs: REPORT_TTL_MS,
    latestReportsOnly: true,
    withMeta: true,
    // Only the de-identified snapshots are saved in SharePoint
    publishSnapshots(snaps) {
      requestSave({ op: "addReports", rows: snapshotRows(snaps) });
      planner.showMessage(
        "share",
        `Saving ${snaps.length} report snapshot${snaps.length > 1 ? "s" : ""} for everyone\u2026`,
      );
    },
    clearConfirm:
      "Clear all the uploaded reports? This removes them for everyone using the planner, not just you.",
    // Clears the shared reports for everyone (the host app deletes them
    // from SharePoint)
    onClear() {
      requestSave({ op: "clearReports" });
      planner.showMessage("share", "Clearing the reports for everyone\u2026");
    },
    // Asks the host app to load the latest shared reports and lists
    onRefresh() {
      requestSave({ op: "refresh" });
      planner.showMessage("share", "Refreshing\u2026");
    },
    async saveList(kind, items) {
      const text = JSON.stringify(items);
      requestSave({ op: "saveConfig", kind, rows: configRows(kind, text) });
      configSaved[kind] = text;
      return {
        ok: true,
        label: listLabel(userName, Date.now()),
        text: "Saving for everyone\u2026",
        cls: "",
      };
    },
  };
  const planner = mountPlanner(root, host);

  function setSharedConfig(json: string) {
    let rows: Record<string, unknown>[] = [];
    try {
      rows = parseJsonArray(json);
    } catch (_) {
      // Unreadable: treated as no saved lists
    }
    const { items } = joinChunks(rows, (r) => r.Kind || r.Title);
    const byKind = new Map(items.map((i) => [i.key, i]));
    for (const kind of LIST_KINDS) {
      const saved = byKind.get(kind);
      let list: unknown = null,
        label: string | null = null;
      if (saved) {
        try {
          list = JSON.parse(saved.text);
          label = listLabel(saved.rows[0].SavedBy, isoTime(saved.rows[0].SavedAt));
        } catch (_) {
          list = null;
        }
      }
      const text = saved ? saved.text : "";
      if (configBuilt && configSaved[kind] === text) continue;
      configSaved[kind] = text;
      if (Array.isArray(list)) planner.setList(kind, list, label);
      else if (saved) planner.setList(kind, [], null);
      else
        planner.setList(
          kind,
          DEFAULT_LISTS[kind],
          "built-in list (not yet saved from this app)",
        );
    }
    configBuilt = true;
    // Ward codes affect how reports are read, so read them again
    planner.refresh();
  }

  // Shows the host app's answer to the last save request
  function setSaveStatus(text: string) {
    text = String(text || "").trim();
    if (!text) return;
    const cls = /^error/i.test(text) ? "err" : "ok";
    if (lastRequest && lastRequest.op === "saveConfig")
      planner.showMessage(lastRequest.kind as ListKind, text, cls);
    else planner.showMessage("share", text, cls);
  }

  // --- Initial startup when the planner first opens ---
  // Starts with the built-in lists and no reports; the host app then
  // passes in the shared lists and reports from SharePoint.
  setSharedConfig("");
  // Asks the host app to load the shared reports and lists, as the start
  // screen's OnVisible doesn't always run Select(btnLoad) when the app opens
  // (e.g. in Teams). The app's OnChange has no branch for "load", so it only
  // runs Select(btnLoad). Asked again a few times until the reports arrive
  // (an empty list of reports arrives as "[]").
  let reportsReceived = false;
  const loadTimers = [0, 3000, 10000, 30000].map((ms) =>
    setTimeout(() => {
      if (!reportsReceived) requestSave({ op: "load" });
    }, ms),
  );

  return {
    setReports(json) {
      if (String(json || "").trim()) reportsReceived = true;
      const { snaps, problems } = readSharedSnapshots(json);
      planner.setSharedSnapshots(snaps, problems);
    },
    setConfig: setSharedConfig,
    setSaveStatus,
    setUser: (name) => (userName = String(name || "")),
    destroy: () => {
      loadTimers.forEach(clearTimeout);
      planner.destroy();
    },
  };
}
