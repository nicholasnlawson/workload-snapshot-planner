// =====================================================================
// THE PLANNER PAGE
// =====================================================================
// Draws the planner inside root and connects every button, box and
// drop-down to the logic in src/core. What depends on the host (the Power
// App, src/hosts/pcf) comes from it (see host.ts).
import {
  boarderWidth,
  buildHTML,
  buildStatus,
  buildText,
  colGroups,
  columnShown,
  createState,
  cutoffNote,
  cutoffsFor,
  directorateOptions,
  editOf,
  esc,
  LIST_KINDS,
  trackerRows,
  trackerText,
  layoutName,
  loadList,
  localColumnsKey,
  noRecordPages,
  ORDER_TYPES,
  PAGES,
  readReportFiles,
  rebuildReports,
  snapshotReports,
  type ColumnPrefs,
  type FileLike,
  type ListKind,
  type Snapshot,
  type ViewOptions,
} from "../core";
import { setupEditors } from "./editors";
import type { MsgClass, PlannerApi, PlannerHost } from "./host";
import { buildTemplate } from "./template";

export function mountPlanner(root: HTMLElement, host: PlannerHost): PlannerApi {
  root.classList.add("wp-root");
  root.innerHTML = buildTemplate(host.template);
  const state = createState();
  const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
    root.querySelector("#" + CSS.escape(id)) as T;
  const dirSel = $<HTMLSelectElement>("dirSel");
  const optStaff = $<HTMLInputElement>("optStaff");

  // Column visibility preferences (from the "Columns..." button).
  // Saved in the browser's local storage on this computer, for each
  // directorate (older copies kept them for the Surgery layout and the
  // General layout; see columnShown).
  const COL_KEY = "workloadPlanner.columns";
  let colPrefs: ColumnPrefs = {};
  try {
    colPrefs = JSON.parse(localStorage.getItem(COL_KEY) || "{}") || {};
  } catch (_) {
    // Unreadable preferences: start from the defaults
  }
  const saveColPrefs = () => {
    try {
      localStorage.setItem(COL_KEY, JSON.stringify(colPrefs));
    } catch (_) {
      // Storage unavailable: the choice lasts until the page is closed
    }
  };
  const view = (): ViewOptions => ({
    directorate: String(dirSel.value),
    includeStaff: optStaff.checked,
    columns: colPrefs,
  });

  // Confirm box drawn in the page (Teams can block the browser's confirm())
  function askConfirm(text: string): Promise<boolean> {
    return new Promise((resolve) => {
      const d = $<HTMLDialogElement>("askDialog");
      $("askText").textContent = text;
      d.returnValue = "";
      d.addEventListener("close", () => resolve(d.returnValue === "ok"), {
        once: true,
      });
      d.showModal();
    });
  }

  // =====================================================================
  // UPDATING THE SCREEN (STATUS BOX, DROP-DOWN, AND TABLES)
  // =====================================================================
  // Whether the Logs and Errors lists are expanded (kept open across
  // re-renders)
  let logsOpen = false,
    errorsOpen = false;
  $("status").addEventListener(
    "toggle",
    (e) => {
      const t = e.target as HTMLDetailsElement;
      if (t.id === "logs") logsOpen = t.open;
      if (t.id === "errors") errorsOpen = t.open;
    },
    true,
  );
  const renderStatus = () =>
    ($("status").innerHTML = buildStatus(
      state,
      host.status,
      logsOpen,
      errorsOpen,
    ));

  function renderDirSelect() {
    const prev = dirSel.value;
    const opts = directorateOptions(state);
    dirSel.innerHTML = opts
      .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`)
      .join("");
    dirSel.value = opts.some((o) => o[0] === prev) ? prev : opts[0][0];
  }

  function renderTable() {
    $("tableWrap").innerHTML = buildHTML(state, view(), false);
    $("cutoffNote").innerHTML = cutoffNote(state, String(dirSel.value));
  }

  function render() {
    renderStatus();
    const has = state.wards.size > 0 || noRecordPages(state) > 0;
    $("controls").hidden = $("output").hidden = !has;
    if (!has) return;
    renderDirSelect();
    renderTable();
  }

  const editors = setupEditors({ root, $, state, host, render, askConfirm });

  // =====================================================================
  // LOADED REPORTS
  // =====================================================================
  // Snapshots of the reports uploaded here (pending) and those shared by
  // everyone (shared). The planner is rebuilt from all of them whenever
  // they change.
  let shared: Snapshot[] = [];
  let pending: Snapshot[] = [];
  let sharedProblems: string[] = [];
  let uploadWarnings: string[] = [];
  const liveReports = () => {
    const ttl = host.reportTtlMs;
    const cutoff = ttl == null ? -Infinity : Date.now() - ttl;
    return [...shared, ...pending]
      .filter((r) => r.at > cutoff)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  };
  let builtFrom = "";
  function rebuild() {
    const reports = liveReports();
    builtFrom = reports.map((r) => r.key).join();
    rebuildReports(
      state,
      reports,
      [...sharedProblems, ...uploadWarnings],
      host.withMeta,
      host.latestReportsOnly,
    );
    render();
  }
  // Reports pass their time limit while the planner is open: drop them then
  const expiryTimer =
    host.reportTtlMs == null
      ? null
      : setInterval(() => {
          if (
            liveReports()
              .map((r) => r.key)
              .join() !== builtFrom
          )
            rebuild();
        }, 60 * 1000);

  // Main entry point when the user drops or selects files/folders. The
  // drop box says the files are being read (large PDFs take a few
  // seconds), and anything that goes wrong is shown above the Logs.
  async function handleFiles(files: FileLike[]) {
    const dropText = drop.textContent;
    drop.textContent = `Reading ${files.length} file${files.length === 1 ? "" : "s"}\u2026`;
    try {
      const read = await readReportFiles(files, { pdfjs: host.pdfjs });
      // Only the anonymised snapshots are kept; the reports are dropped here
      const { snaps, problems } = snapshotReports(state, read.docs, {
        user: host.user(),
      });
      uploadWarnings = [...read.warnings, ...problems];
      if (snaps.length) {
        pending.push(...snaps);
        host.publishSnapshots?.(snaps);
      }
    } catch (err) {
      uploadWarnings = [
        `Something went wrong loading ${files.map((f) => `"${f.name}"`).join(", ")} (${(err as Error).message}). Try again; if it keeps happening, send this message to whoever looks after the planner.`,
      ];
    } finally {
      drop.textContent = dropText;
    }
    rebuild();
  }

  function showMessage(
    target: ListKind | "share",
    text: string,
    cls: MsgClass = "",
  ) {
    if (target !== "share") return editors.edMsg(target, text, cls);
    const el = $("shareMsg");
    if (!el) return;
    el.className = "share-msg " + cls;
    el.textContent = text;
  }

  // =====================================================================
  // COPYING WARD CODES / ORDER TYPES FOR EMR REPORTS & PAGE NAVIGATION
  // =====================================================================
  // Copies both rich formatted HTML (for pasting into Outlook/Word with
  // colours and borders intact) and plain text.
  async function copyRich(html: string, text: string): Promise<boolean> {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
      return true;
    } catch (_) {
      // Copies both formats through a copy event (keeps the Windows line
      // breaks in the plain text, which the EMR needs)
      const onCopy = (e: ClipboardEvent) => {
        e.preventDefault();
        e.clipboardData?.setData("text/html", html);
        e.clipboardData?.setData("text/plain", text);
      };
      const ta = document.createElement("textarea");
      ta.value = text || " ";
      ta.setAttribute("readonly", "");
      ta.style.cssText =
        "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      root.appendChild(ta);
      ta.focus();
      ta.select();
      document.addEventListener("copy", onCopy, true);
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } finally {
        document.removeEventListener("copy", onCopy, true);
        ta.remove();
      }
      return ok;
    }
  }

  // Copies a list one item per line in the same way Microsoft Word does:
  // plain text with every line (including the last) ending in a Windows
  // line break (\r\n), plus Word-style HTML with one paragraph per line.
  // The EMR only accepts pasted lists copied this way.
  function copyWordList(lines: string[]) {
    const text = lines.map((l) => `${l}\r\n`).join("");
    const html =
      '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><meta name="ProgId" content="Word.Document"><meta name="Generator" content="Microsoft Word 15"></head><body lang="EN-GB">' +
      lines.map((l) => `<p class="MsoNormal">${esc(l)}</p>`).join("") +
      "</body></html>";
    return copyRich(html, text);
  }

  async function emrCopyList(lines: string[], label: string) {
    const msg = $("emrMsg");
    if (!lines.length) {
      msg.className = "err";
      msg.textContent = `Nothing to copy: ${label}.`;
      return;
    }
    const ok = await copyWordList(lines);
    msg.className = ok ? "ok" : "err";
    msg.textContent = ok
      ? `Copied ${label}. Paste into the EMR (Ctrl+V).`
      : `Copy failed for ${label}.`;
    setTimeout(() => (msg.textContent = ""), 6000);
  }

  function showPage(page: string) {
    root.dataset.page = page;
    root
      .querySelectorAll<HTMLElement>("header nav button")
      .forEach((b) =>
        b.dataset.page === page
          ? b.setAttribute("aria-current", "page")
          : b.removeAttribute("aria-current"),
      );
    root
      .querySelectorAll<HTMLElement>("main > section[data-page]")
      .forEach((s) => s.classList.toggle("current", s.dataset.page === page));
    host.onPage?.(page);
  }

  // =====================================================================
  // USER INTERACTIONS, BUTTON CLICKS, AND STARTUP
  // =====================================================================
  // --- Drag-and-drop and file selection for reports ---
  const drop = $("drop");
  const dropTarget: EventTarget =
    host.dropTarget === "document" ? document : root;
  // Dropping anywhere on the page loads the files. The browser only
  // allows a drop if dragover is cancelled and marked as a copy.
  const onDragOver = (e: Event) => {
    const de = e as DragEvent;
    de.preventDefault();
    de.stopPropagation();
    if (de.dataTransfer) de.dataTransfer.dropEffect = "copy";
    drop.classList.add("over");
  };
  const onDragLeave = (e: Event) => {
    const de = e as DragEvent;
    de.preventDefault();
    if (de.target === drop || de.relatedTarget === null)
      drop.classList.remove("over");
  };
  const onDrop = (e: Event) => {
    const de = e as DragEvent;
    de.preventDefault();
    de.stopPropagation();
    drop.classList.remove("over");
    const files = [...((de.dataTransfer && de.dataTransfer.files) || [])];
    if (!files.length) {
      uploadWarnings = [
        'Nothing was loaded from the drop. Drag the PDF or text report files themselves, or use "Choose folder..." / "Choose files...".',
      ];
      rebuild();
      return;
    }
    void handleFiles(files);
  };
  dropTarget.addEventListener("dragenter", onDragOver);
  dropTarget.addEventListener("dragover", onDragOver);
  dropTarget.addEventListener("dragleave", onDragLeave);
  dropTarget.addEventListener("drop", onDrop);
  for (const id of ["pickFolder", "pickFiles"])
    $<HTMLInputElement>(id).addEventListener("change", (e) => {
      const input = e.target as HTMLInputElement;
      void handleFiles([...(input.files || [])]);
      input.value = "";
    });

  $("clearBtn").addEventListener("click", async () => {
    if (host.clearConfirm && !(await askConfirm(host.clearConfirm))) return;
    shared = [];
    pending = [];
    sharedProblems = [];
    uploadWarnings = [];
    state.edits = {};
    host.onClear?.();
    rebuild();
  });
  $("refreshBtn")?.addEventListener("click", () => host.onRefresh?.());
  root
    .querySelectorAll<HTMLElement>("header nav button")
    .forEach((b) =>
      b.addEventListener("click", () => showPage(b.dataset.page as string)),
    );
  showPage(PAGES.includes(host.initialPage) ? host.initialPage : "planner");
  $("copyWards").addEventListener("click", () => {
    const codes = state.directory.map((d) => d.ward);
    void emrCopyList(
      codes,
      codes.length
        ? `all ${codes.length} ward codes`
        : "no ward directory loaded",
    );
  });
  $("copyOrders").addEventListener("click", () =>
    emrCopyList(ORDER_TYPES, `order types (${ORDER_TYPES.join(", ")})`),
  );
  dirSel.addEventListener("change", renderTable);
  optStaff.addEventListener("change", renderTable);

  // --- Column chooser pop-up dialog ("Columns..." button) ---
  // Choices are kept on this computer for the selected directorate; until
  // one is made, the directorate settings' default columns are used.
  function renderColList() {
    const sel = String(dirSel.value);
    const name =
      dirSel.selectedOptions[0]?.textContent ||
      (sel === "__all" ? "All loaded wards" : sel);
    const isShown = columnShown(state, colPrefs, sel);
    $("colFor").textContent =
      `These choices apply to ${name} and are remembered on this computer. ` +
      '"Reset to defaults" goes back to the columns set for it on the Directorate settings page.';
    $("colList").innerHTML = colGroups(cutoffsFor(state, sel))
      .map(
        ([g, items]) =>
          `<fieldset><legend>${g}</legend>${items
            .map(
              ([k, lab]) =>
                `<label><input type="checkbox" data-col="${k}"${isShown(k) ? " checked" : ""}> ${lab}</label>`,
            )
            .join("")}</fieldset>`,
      )
      .join("");
  }
  $("colBtn").addEventListener("click", () => {
    renderColList();
    $<HTMLDialogElement>("colDialog").showModal();
  });
  $("colList").addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    const k = t.dataset.col;
    if (!k) return;
    const key = localColumnsKey(String(dirSel.value));
    colPrefs[key] = { ...(colPrefs[key] || {}), [k]: t.checked };
    saveColPrefs();
    renderTable();
  });
  // Also forgets choices made before directorate settings existed (kept
  // per staffing layout), so the directorate's default columns apply
  $("colReset").addEventListener("click", () => {
    const sel = String(dirSel.value);
    delete colPrefs[localColumnsKey(sel)];
    delete colPrefs[layoutName(sel)];
    saveColPrefs();
    renderColList();
    renderTable();
  });

  // --- Typing into the workload table's white boxes (staffing, boarders, AM/PM, comments) ---
  // Saves typed text into "state", redraws when a pharmacist name or
  // boarder count changes (so pharmacist colours/counts and total boarders
  // update), and lets the user press Enter in a single-line box (such as
  // Boarders) to move straight down to the next ward's box.
  const tableWrap = $("tableWrap");
  tableWrap.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.staff) state.staff[t.dataset.staff] = t.value;
    else if (t.dataset.ward)
      (editOf(state, t.dataset.ward) as unknown as Record<string, string>)[
        t.dataset.key as string
      ] = t.value;
    if (t.dataset.key === "medBords") t.style.width = boarderWidth(t.value);
    const parent = t.parentNode as HTMLElement;
    if (parent.classList.contains("grow")) parent.dataset.val = t.value;
  });
  tableWrap.addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (!t.dataset.ward || t.dataset.key === "comment") return;
    const sel = `[data-ward="${CSS.escape(t.dataset.ward)}"][data-key="${t.dataset.key}"]`;
    renderTable();
    const next = document.activeElement;
    if (next === document.body || !root.contains(next)) {
      const el = tableWrap.querySelector<HTMLElement>(sel);
      if (el) el.focus();
    }
  });
  tableWrap.addEventListener("keydown", (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key !== "Enter" || !t.dataset.ward || t.tagName !== "INPUT") return;
    const inputs = [
      ...tableWrap.querySelectorAll(`input[data-key="${t.dataset.key}"]`),
    ];
    const i = inputs.indexOf(t);
    t.blur();
    const target = [
      ...tableWrap.querySelectorAll<HTMLElement>(
        `input[data-key="${t.dataset.key}"]`,
      ),
    ][i + 1];
    if (target) target.focus();
  });

  // --- Copying the table for email ---
  $("copyBtn").addEventListener("click", async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const ok = await copyRich(
      buildHTML(state, view(), true),
      buildText(state, view()),
    );
    const msg = $("copyMsg");
    msg.className = ok ? "ok" : "err";
    msg.textContent = ok
      ? "Copied. Paste into your email (Ctrl+V)."
      : "Copy failed. Select the table and press Ctrl+C.";
    setTimeout(() => (msg.textContent = ""), 4000);
  });

  // --- Copying patient rows for the Workload Tracker spreadsheet ---
  $("trackerBtn").addEventListener("click", async () => {
    const sel = view().directorate;
    const rows = trackerRows(state, sel);
    const msg = $("copyMsg");
    if (rows.length < 2) {
      msg.className = "err";
      msg.textContent = "Nothing to copy: no patients in these wards.";
      setTimeout(() => (msg.textContent = ""), 4000);
      return;
    }
    const html =
      "<table>" +
      rows
        .map(
          (r) => "<tr>" + r.map((v) => `<td>${esc(v)}</td>`).join("") + "</tr>",
        )
        .join("") +
      "</table>";
    const ok = await copyRich(html, trackerText(state, sel));
    msg.className = ok ? "ok" : "err";
    msg.textContent = ok
      ? `Copied ${rows.length - 1} patients (details that aren't saved are shown as ~~~~~). Paste into cell A1 of the tracker's Import sheet.`
      : "Copy failed.";
    setTimeout(() => (msg.textContent = ""), 6000);
  });

  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (Object.values(editors.dirty).some(Boolean)) e.preventDefault();
  };
  addEventListener("beforeunload", onBeforeUnload);

  // --- Initial startup ---
  // Starts with no lists and no reports; the host then passes in the lists
  // (and, in the Power App, the shared reports).
  for (const kind of LIST_KINDS) editors.edReset(kind);
  render();

  return {
    setList(kind, list, label) {
      loadList(state, kind, list, label);
      if (!editors.dirty[kind]) editors.edReset(kind);
    },
    isDirty: (kind) => editors.dirty[kind],
    setSharedSnapshots(snaps, problems) {
      sharedProblems = problems;
      if (snaps) {
        shared = snaps;
        const keys = new Set(snaps.map((r) => r.key));
        pending = pending.filter((r) => !keys.has(r.key));
      }
      rebuild();
    },
    refresh: rebuild,
    showMessage,
    destroy() {
      if (expiryTimer) clearInterval(expiryTimer);
      removeEventListener("beforeunload", onBeforeUnload);
      dropTarget.removeEventListener("dragenter", onDragOver);
      dropTarget.removeEventListener("dragover", onDragOver);
      dropTarget.removeEventListener("dragleave", onDragLeave);
      dropTarget.removeEventListener("drop", onDrop);
      root.innerHTML = "";
    },
  };
}
