// =====================================================================
// WARD DIRECTORY AND LIST EDITORS (THE PAGES)
// =====================================================================
// Powers the "Ward directory", "Surgeon mnemonics" and "Directorate
// settings" pages.
// - Each editor works on a temporary copy ("drafts") of the list so
//   staff can add, edit, reorder, or delete rows freely without
//   affecting the planner until they click "Save".
// - If there are unsaved changes, a yellow dot appears on the page tab
//   and the browser warns before closing the window.
// - Save checks the draft first (see validateDraft) and highlights any
//   problem rows in red, then the host saves the list.
import {
  applySort,
  BUILTIN_DIRECTORATES,
  builtinColumnShown,
  clean,
  cleanStaff,
  colGroups,
  columnsSummary,
  CUTOFF_KINDS,
  CUTOFF_NAMES,
  CUTOFF_STYLES,
  CUTOFF_UNITS,
  cutoffSetProblem,
  cutoffSummary,
  DEFAULT_DIRECTORATE,
  draftCutoffs,
  draftOf,
  dsetChanges,
  ED,
  esc,
  gridLayout,
  hasOwnSettings,
  knownDirectorates,
  layoutGrid,
  LIST_KINDS,
  loadList,
  MAX_CUTOFFS,
  NO_DIRECTORATE,
  staffSummary,
  statCols,
  DEFAULT_STAFF_LAYOUT,
  staffHTML,
  staffKeyFor,
  staffProblem,
  validateDraft,
  type CutoffKind,
  type Cutoffs,
  type CutoffSet,
  type DirSettings,
  type DraftRow,
  type ListKind,
  type StaffCell,
  type StaffGrid,
  type State,
} from "../core";
import type { MsgClass, PlannerHost } from "./host";

export interface EditorDeps {
  root: HTMLElement;
  $: <T extends HTMLElement = HTMLElement>(id: string) => T;
  state: State;
  host: PlannerHost;
  render(): void;
  askConfirm(text: string): Promise<boolean>;
}

export function setupEditors(d: EditorDeps) {
  const { root, $, state, host } = d;
  const drafts: Record<ListKind, DraftRow[]> = {
    dir: [],
    surg: [],
    dset: [],
  };
  const dirty: Record<ListKind, boolean> = {
    dir: false,
    surg: false,
    dset: false,
  };
  // Column sort chosen by clicking a heading on the Surgeon mnemonics
  // page ({ f, desc }); the display order only, not saved
  const edSort: Partial<Record<ListKind, { f: string; desc: boolean } | null>> =
    { surg: null };

  // Text box that wraps onto more lines as the text grows (see .grow)
  const growBox = (attrs: string, val: unknown, label: string) =>
    `<div class="grow" data-val="${esc(val)}"><textarea rows="1" ${attrs} aria-label="${label}">${esc(val)}</textarea></div>`;
  function edSetDirty(kind: ListKind, on: boolean) {
    dirty[kind] = on;
    (
      root.querySelector(
        `header nav button[data-page="${ED[kind].page}"]`,
      ) as HTMLElement
    ).classList.toggle("unsaved", on);
    if (on) edMsg(kind, "Unsaved changes.", "warn");
  }

  function edMsg(kind: ListKind, text: string, cls: MsgClass = "") {
    const m = $(kind + "Msg");
    m.className = "ed-msg " + cls;
    m.textContent = text;
  }

  function edReset(kind: ListKind) {
    drafts[kind] = draftOf(state, kind);
    applySort(drafts[kind], edSort[kind] ?? null);
    edSetDirty(kind, false);
    $(kind + "Errs").innerHTML = "";
    edRender(kind);
    // Directorate settings list the ward directory's directorates, and
    // the ward directory offers the directorate settings' ones
    if (kind === "dir") {
      if (dirty.dset) syncDset();
      else edReset("dset");
    }
    if (kind === "dset") edRender("dir");
  }

  // Adds rows for directorates the Ward directory now uses (keeping the
  // unsaved changes on the Directorate settings page)
  function syncDset() {
    const listed = new Set(
      [
        ...BUILTIN_DIRECTORATES,
        ...state.directory.map((x) => x.directorate),
      ].map((n) => clean(n).toLowerCase()),
    );
    const have = new Set(drafts.dset.map((r) => dsetName(r).toLowerCase()));
    for (const r of drafts.dset)
      if (!r._fixed && listed.has(dsetName(r).toLowerCase())) r._listed = true;
    for (const n of knownDirectorates(state))
      if (!have.has(n.toLowerCase()))
        drafts.dset.push({
          directorate: n,
          _listed: listed.has(n.toLowerCase()),
        });
    edRender("dset");
  }

  // Directorate settings: the Default row, and what a blank box uses
  const dsetDefault = () => drafts.dset.find((r) => r._fixed);
  const dsetName = (r: DraftRow) =>
    r._fixed ? DEFAULT_DIRECTORATE : clean(r.directorate);
  // A row's own staffing table (a new row's box starts as "")
  const staffOf = (r: DraftRow | undefined): StaffGrid | undefined =>
    r?.staff && typeof r.staff === "object"
      ? (r.staff as StaffGrid)
      : undefined;
  const hasOwn = (r: DraftRow) => hasOwnSettings(r as Partial<DirSettings>);
  // The cut-offs a row uses (its own, the Default row's, built in)
  const rowCutoffs = (r: DraftRow) =>
    draftCutoffs(r, r._fixed ? undefined : dsetDefault());

  // Ward directory: the Directorate drop-down offers every known
  // directorate (including ones added on the Directorate settings page but
  // not saved yet) and "No directorate"
  function directorateSelect(v: unknown, label: string) {
    const cur = clean(v);
    const names = knownDirectorates(
      state,
      drafts.dset.filter((r) => !r._fixed).map(dsetName),
    );
    if (cur && cur !== NO_DIRECTORATE && !names.includes(cur)) names.push(cur);
    const opt = (value: string, text: string) =>
      `<option value="${esc(value)}"${value === cur ? " selected" : ""}>${esc(text)}</option>`;
    return `<select data-f="directorate" aria-label="${label}">${cur ? "" : '<option value="" selected>Choose&hellip;</option>'}${names
      .map((n) => opt(n, n))
      .join(
        "",
      )}${opt(NO_DIRECTORATE, "No directorate (All loaded wards only)")}</select>`;
  }

  // Directorate settings page: one row per directorate, with what it uses
  // (values from the Default row or built in in grey); a click opens the
  // directorate's pop-up
  function renderDset(bad: Set<number>) {
    const { fields, tips } = ED.dset;
    const rows = drafts.dset;
    const cell = (
      r: DraftRow,
      c: Cutoffs,
      [f, , t]: (typeof fields)[number],
    ) => {
      if (f === "directorate")
        return r._fixed
          ? `<td class="fixed" title="Used for directorates without settings of their own, and for All loaded wards">Default</td>`
          : `<td class="name">${esc(r.directorate)}</td>`;
      const own = !!r[f];
      const text =
        t === "cut"
          ? esc(cutoffSummary(f as CutoffKind, c[f as CutoffKind]))
          : t === "cols"
            ? columnsSummary(r.columns, r._fixed)
            : staffSummary(r.staff, r._fixed);
      return `<td${own ? "" : ' class="inherit"'}>${text}</td>`;
    };
    $("dsetEdit").innerHTML =
      `<thead><tr><th></th>${fields
        .map(
          ([f, l]) =>
            `<th class="c-${f}"${tips?.[f] ? ` title="${esc(tips[f])}"` : ""}>${l}</th>`,
        )
        .join("")}<th></th></tr></thead><tbody>` +
      rows
        .map((r, i) => {
          const c = rowCutoffs(r);
          const del = r._fixed
            ? ""
            : r._listed
              ? hasOwn(r)
                ? `<button type="button" class="icon del" data-act="clear" title="Remove ${esc(r.directorate)}'s own settings (it then uses the Default row's)">&times;</button>`
                : ""
              : `<button type="button" class="icon del" data-act="del" title="Delete this directorate">&times;</button>`;
          return `<tr data-i="${i}" class="${bad.has(i) ? "bad" : r._new ? "new" : ""}"><td class="n">${i + 1}</td>${fields
            .map((f) => cell(r, c, f))
            .join(
              "",
            )}<td class="act"><button type="button" class="link" data-act="edit" title="Change these settings">Edit</button>${del}</td></tr>`;
        })
        .join("") +
      "</tbody>";
  }

  function edRender(kind: ListKind, bad = new Set<number>()) {
    if (kind === "dset") return renderDset(bad);
    const { fields, ordered, label, sortable } = ED[kind];
    const lists = ED[kind].lists || {};
    const rows = drafts[kind];
    const last = rows.length - 1;
    const s = edSort[kind];
    const th = (f: string, l: string) =>
      sortable
        ? `<th class="c-${f} sortable" data-sort="${f}" title="Click to sort by ${l.toLowerCase()}">${l}<span class="arrow">${s && s.f === f ? (s.desc ? "&#9660;" : "&#9650;") : "&#8597;"}</span></th>`
        : `<th class="c-${f}"${ED[kind].tips?.[f] ? ` title="${esc(ED[kind].tips?.[f])}"` : ""}>${l}</th>`;
    const cell = (r: DraftRow, [f, l, wrap]: (typeof fields)[number]) => {
      if (wrap === "select") return `<td>${directorateSelect(r[f], l)}</td>`;
      if (wrap === "check")
        return `<td class="chk"><input type="checkbox" data-f="${f}"${r[f] === true ? " checked" : ""} aria-label="${l}"></td>`;
      if (wrap) return `<td>${growBox(`data-f="${f}"`, r[f], l)}</td>`;
      return `<td><input data-f="${f}" value="${esc(r[f])}" aria-label="${l}"${lists[f] ? ` list="${lists[f]}"` : ""}></td>`;
    };
    $(kind + "Edit").innerHTML =
      `<thead><tr><th></th>${fields.map(([f, l]) => th(f, l)).join("")}<th></th></tr></thead><tbody>` +
      rows
        .map(
          (r, i) =>
            `<tr data-i="${i}" class="${bad.has(i) ? "bad" : r._new ? "new" : ""}"><td class="n">${i + 1}</td>${fields
              .map((f) => cell(r, f))
              .join("")}<td class="act">${
              ordered
                ? `<button type="button" class="icon" data-act="up" title="Move up"${i ? "" : " disabled"}>&uarr;</button><button type="button" class="icon" data-act="down" title="Move down"${i < last ? "" : " disabled"}>&darr;</button>`
                : ""
            }${r._fixed ? "" : `<button type="button" class="icon del" data-act="del" title="Delete this ${label}">&times;</button>`}</td></tr>`,
        )
        .join("") +
      "</tbody>";
    edSuggestions(kind);
    if (ED[kind].search) listFilter(kind);
  }

  // Box suggestions (e.g. Part of, surgeon specialty): the values
  // already in use
  const edSuggestions = (kind: ListKind) =>
    Object.entries(ED[kind].lists || {}).forEach(
      ([f, id]) =>
        ($(id).innerHTML = [
          ...new Set(drafts[kind].map((r) => clean(r[f])).filter(Boolean)),
        ]
          .sort()
          .map((v) => `<option value="${esc(v)}">`)
          .join("")),
    );

  // --- A directorate's default columns (the "Default columns" pop-up) ---
  // Ticks start from the row's own choice, then the Default row's, then
  // the built-in columns. Done keeps every tick in the row; "Use the
  // defaults" removes the row's choice.
  function chooseColumns(r: DraftRow, after: () => void) {
    const def = dsetDefault();
    const name = dsetName(r);
    const own = (r.columns || {}) as Record<string, boolean>;
    const inherited = (r._fixed ? {} : def?.columns || {}) as Record<
      string,
      boolean
    >;
    const label = r._fixed ? "the Default row" : name || "this directorate";
    $("dsetColTitle").textContent =
      `Default columns: ${r._fixed ? "Default" : name || "new directorate"}`;
    $("dsetColFor").textContent =
      `The columns everyone sees for ${label} unless they choose otherwise with "Columns..." on their own computer. ` +
      (r._fixed
        ? '"Use the defaults" goes back to the built-in columns.'
        : '"Use the defaults" uses the Default row\'s columns.') +
      " Not saved until you click Save.";
    $("dsetColList").innerHTML = colGroups(
      draftCutoffs(r, r._fixed ? undefined : def),
    )
      .map(
        ([g, items]) =>
          `<fieldset><legend>${g}</legend>${items
            .map(
              ([k, lab]) =>
                `<label><input type="checkbox" data-col="${k}"${(own[k] ?? inherited[k] ?? builtinColumnShown(state, k, name)) ? " checked" : ""}> ${lab}</label>`,
            )
            .join("")}</fieldset>`,
      )
      .join("");
    const d = $<HTMLDialogElement>("dsetColDialog");
    d.returnValue = "";
    d.addEventListener(
      "close",
      () => {
        if (d.returnValue === "ok")
          r.columns = Object.fromEntries(
            [
              ...$("dsetColList").querySelectorAll<HTMLInputElement>(
                "input[data-col]",
              ),
            ].map((el) => [el.dataset.col as string, el.checked]),
          );
        else if (d.returnValue === "reset") delete r.columns;
        else return;
        after();
      },
      { once: true },
    );
    d.showModal();
  }
  $("dsetColReset").addEventListener("click", () =>
    $<HTMLDialogElement>("dsetColDialog").close("reset"),
  );

  // --- A directorate's staffing table (the "Staffing table" pop-up) ---
  // Works on a copy of the table the row uses now (its own, the Default
  // row's, or the built-in one). Done checks it and keeps it in the row;
  // "Use the defaults" removes the row's own table.
  // orig: a box's label when the pop-up opened. A box keeps its key (where
  // its typed text is kept) unless its label is changed; a new or renamed
  // box gets the key of a box elsewhere with the same label, or a new one.
  type WorkCell = StaffCell & { orig?: string };
  const staffDialog = $<HTMLDialogElement>("dsetStaffDialog");
  // The row being laid out (the directorate pop-up's copy), and what to do
  // when done
  let staffRow: DraftRow = {};
  let staffAfter = () => {};
  let staffWork: { perRow: number; cells: WorkCell[] } = {
    perRow: 1,
    cells: [],
  };
  const builtinGrid = () => layoutGrid(DEFAULT_STAFF_LAYOUT);
  const workCopy = (g: StaffGrid) => ({
    perRow: g.perRow,
    cells: g.cells.map((c) => ({ ...c, orig: c.label })),
  });
  // Label (lower case) -> key, for the built-in tables and every row's
  function knownKeys(): Map<string, { key: string; label: string }> {
    const m = new Map<string, { key: string; label: string }>();
    const add = (g?: StaffGrid) =>
      g?.cells.forEach((c) => {
        const label = clean(c.label);
        if (!c.blank && c.key && label && !m.has(label.toLowerCase()))
          m.set(label.toLowerCase(), { key: c.key, label });
      });
    add(builtinGrid());
    [staffRow, ...drafts.dset].forEach((r) => add(staffOf(r)));
    return m;
  }
  const withKeys = (known = knownKeys()): StaffGrid => ({
    perRow: staffWork.perRow,
    cells: staffWork.cells.map((c) => {
      if (c.blank) return { blank: true };
      const label = clean(c.label);
      const key =
        c.key && label === clean(c.orig)
          ? c.key
          : (known.get(label.toLowerCase())?.key ?? staffKeyFor(label));
      return { key, label, note: c.note };
    }),
  });
  function renderStaffPreview() {
    const g = withKeys();
    $("staffPreview").innerHTML = staffHTML(
      gridLayout({
        perRow: g.perRow,
        cells: g.cells.map((c) =>
          c.blank ? c : { ...c, label: c.label || "(no label)" },
        ),
      }),
      state.staff,
      true,
    );
  }
  function renderStaff() {
    const { perRow, cells } = staffWork;
    $<HTMLSelectElement>("staffPerRow").value = String(perRow);
    const last = cells.length - 1;
    $("staffCells").innerHTML =
      "<thead><tr><th>Position</th><th>Label</th><th>Second line (in italics, optional)</th><th></th></tr></thead><tbody>" +
      cells
        .map((c, j) => {
          const pos = `Row ${Math.floor(j / perRow) + 1}${perRow > 1 ? `, pair ${(j % perRow) + 1}` : ""}`;
          const body = c.blank
            ? '<td class="blank" colspan="2">Grey blank cell</td>'
            : `<td><input data-sf="label" value="${esc(c.label)}" list="staffLabels" aria-label="Label" placeholder="e.g. Co-ordinator"></td><td><input data-sf="note" value="${esc(c.note)}" aria-label="Second line"></td>`;
          return `<tr data-c="${j}"><td class="pos">${pos}</td>${body}<td class="act"><button type="button" class="icon" data-sact="up" title="Move up"${j ? "" : " disabled"}>&uarr;</button><button type="button" class="icon" data-sact="down" title="Move down"${j < last ? "" : " disabled"}>&darr;</button><button type="button" class="icon del" data-sact="del" title="Remove">&times;</button></td></tr>`;
        })
        .join("") +
      "</tbody>";
    $("staffLabels").innerHTML = [...knownKeys().values()]
      .map((v) => `<option value="${esc(v.label)}">`)
      .join("");
    renderStaffPreview();
  }
  // i: the row's number on the page (-1 for a new directorate)
  function chooseStaff(r: DraftRow, i: number, after: () => void) {
    const def = dsetDefault();
    const name = dsetName(r);
    staffRow = r;
    staffAfter = after;
    staffWork = workCopy(
      staffOf(r) ?? (r._fixed ? undefined : staffOf(def)) ?? builtinGrid(),
    );
    // The "Start again from..." drop-down: the built-in table, or any other row's table
    const cols = (g: StaffGrid) =>
      `${["two", "four", "six", "eight"][g.perRow - 1]} columns`;
    $("staffStart").innerHTML =
      '<option value="">&hellip;</option><option value="builtin">Two columns (built-in)</option>' +
      drafts.dset
        .map((d, j) => {
          const g = staffOf(d);
          return g && j !== i
            ? `<option value="${j}">${esc(d._fixed ? "Default" : dsetName(d) || "New directorate")} (${cols(g)})</option>`
            : "";
        })
        .join("");
    const label = r._fixed ? "the Default row" : name || "this directorate";
    $("staffTitle").textContent =
      `Staffing table: ${r._fixed ? "Default" : name || "new directorate"}`;
    $("staffFor").textContent =
      `The boxes shown above the workload table for ${label} when "Include staffing & pharmacist allocation" is ticked. ` +
      "Cells are placed row by row, with the chosen number of label and box pairs in each row; a grey blank cell takes the place of a pair. " +
      "Boxes with the same label share what is typed in them, across directorates. " +
      (r._fixed
        ? '"Use the defaults" goes back to the built-in two-column table.'
        : '"Use the defaults" uses the Default row\'s table.') +
      " Not saved until you click Save.";
    $("staffErr").innerHTML = "";
    renderStaff();
    staffDialog.showModal();
  }
  const finishStaff = (staff: StaffGrid | null) => {
    if (staff) staffRow.staff = staff;
    else delete staffRow.staff;
    staffDialog.close();
    staffAfter();
  };
  $("staffCells").addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    const j = Number(t.closest<HTMLElement>("tr[data-c]")?.dataset.c);
    const f = t.dataset.sf as "label" | "note" | undefined;
    if (!f || isNaN(j)) return;
    staffWork.cells[j][f] = t.value;
    renderStaffPreview();
  });
  $("staffCells").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(
      "button[data-sact]",
    );
    if (!b) return;
    const cells = staffWork.cells;
    const j = Number(b.closest<HTMLElement>("tr[data-c]")?.dataset.c);
    const act = b.dataset.sact;
    if (act === "del") cells.splice(j, 1);
    else {
      const k = act === "up" ? j - 1 : j + 1;
      [cells[j], cells[k]] = [cells[k], cells[j]];
    }
    renderStaff();
    const k =
      act === "del"
        ? Math.min(j, cells.length - 1)
        : act === "up"
          ? j - 1
          : j + 1;
    $("staffCells")
      .querySelector<HTMLElement>(
        `tr[data-c="${k}"] button[data-sact="${act}"]:not(:disabled)`,
      )
      ?.focus();
  });
  $("staffPerRow").addEventListener("change", (e) => {
    staffWork.perRow = Number((e.target as HTMLSelectElement).value);
    renderStaff();
  });
  $("staffStart").addEventListener("change", (e) => {
    const t = e.target as HTMLSelectElement;
    const g =
      t.value === "builtin"
        ? builtinGrid()
        : t.value && staffOf(drafts.dset[Number(t.value)]);
    if (g) staffWork = workCopy(g);
    t.value = "";
    renderStaff();
  });
  for (const [id, cell] of [
    ["staffAddBox", { label: "" }],
    ["staffAddBlank", { blank: true }],
  ] as [string, WorkCell][])
    $(id).addEventListener("click", () => {
      staffWork.cells.push({ ...cell });
      renderStaff();
      const tr = $("staffCells").querySelector<HTMLElement>(
        `tr[data-c="${staffWork.cells.length - 1}"]`,
      );
      tr?.scrollIntoView({ block: "nearest" });
      (tr?.querySelector("input") as HTMLElement | null)?.focus();
    });
  $("staffReset").addEventListener("click", () => finishStaff(null));
  $("staffDone").addEventListener("click", () => {
    const g = withKeys();
    const labels = new Map<string, number>();
    let problem = staffProblem(g);
    g.cells.forEach((c, j) => {
      if (c.blank || !c.key) return;
      const prev = labels.get(c.key);
      if (prev !== undefined)
        problem = `boxes ${prev + 1} and ${j + 1} have the same label; give each box its own label`;
      labels.set(c.key, j);
    });
    if (problem) {
      $("staffErr").innerHTML =
        `<ul class="err"><li>Not done: ${esc(problem)}.</li></ul>`;
      return;
    }
    finishStaff(cleanStaff(g));
  });

  // --- A directorate's settings (the directorate pop-up) ---
  // Works on a copy of the row: each kind of column either uses the
  // Default row's cut-offs (the built-in ones for the Default row) or has
  // its own number of cut-offs (none: no time columns), unit, style and
  // values. The preview shows
  // the workload table headings they give. Done checks them and puts the
  // copy back in the page (not saved until Save).
  const edDialog = $<HTMLDialogElement>("dsetEditDialog");
  let edIndex = -1; // -1: a new directorate
  let work: DraftRow = {};
  // The cut-off boxes as typed, for kinds with their own cut-offs
  let typed: Partial<Record<CutoffKind, string[]>> = {};
  const fromTyped = (k: CutoffKind) => {
    const set = work[k] as CutoffSet;
    const vals = typed[k] ?? [];
    const bad = vals.some((v) => !/^\d+$/.test(v.trim()));
    const out: CutoffSet = { ...set, at: vals.map((v) => Number(v)) };
    return {
      set: out,
      problem: bad
        ? "fill in every cut-off with a whole number"
        : cutoffSetProblem(k, out),
    };
  };
  // The row as it stands, leaving out kinds whose boxes can't be used yet
  const workRow = (): DraftRow => {
    const r: DraftRow = { ...work };
    for (const k of CUTOFF_KINDS)
      if (work[k]) {
        const { set, problem } = fromTyped(k);
        if (problem) delete r[k];
        else r[k] = set;
      }
    return r;
  };
  const inherited = (k: CutoffKind) => {
    const r = { ...work };
    delete r[k];
    return rowCutoffs(r)[k];
  };
  function headingsHTML(c: Cutoffs) {
    const cols = statCols(c);
    const groups: [string, number][] = [];
    for (const col of cols)
      if (groups.length && groups[groups.length - 1][0] === col.group)
        groups[groups.length - 1][1]++;
      else groups.push([col.group, 1]);
    return `<table class="dset-preview"><thead><tr>${groups
      .map(([g, n]) => `<th colspan="${n}">${g}</th>`)
      .join(
        "",
      )}</tr><tr>${cols.map((col) => `<th>${col.label}</th>`).join("")}</tr></thead></table>`;
  }
  function renderEdPreview() {
    $("dsetEdPreview").innerHTML = headingsHTML(rowCutoffs(workRow()));
    for (const k of CUTOFF_KINDS) {
      const el = $("dsetEdKinds").querySelector<HTMLElement>(
        `fieldset[data-k="${k}"] .err`,
      );
      if (el) el.textContent = work[k] ? fromTyped(k).problem : "";
    }
    $("dsetEdCols").textContent = columnsSummary(work.columns, work._fixed);
    $("dsetEdStaff").textContent = staffSummary(work.staff, work._fixed);
  }
  function renderEdKinds() {
    const tips = ED.dset.tips || {};
    const opts = (vals: [string, string][], cur: string, f: string) =>
      `<select data-cf="${f}">${vals
        .map(
          ([v, t]) =>
            `<option value="${v}"${v === cur ? " selected" : ""}>${t}</option>`,
        )
        .join("")}</select>`;
    $("dsetEdKinds").innerHTML = CUTOFF_KINDS.map((k) => {
      const own = work[k] as CutoffSet | undefined;
      const from = work._fixed ? "built-in" : "Default row's";
      const head = `<legend>${CUTOFF_NAMES[k]}</legend><p class="tip">${esc(tips[k])}</p><label><input type="checkbox" data-cf="inherit"${own ? "" : " checked"}> Use the ${from} cut-offs</label>`;
      if (!own)
        return `<fieldset data-k="${k}">${head} <span class="cut-inherit">(${esc(cutoffSummary(k, inherited(k)))})</span></fieldset>`;
      const vals = typed[k] ?? [];
      const count = `<label>Number of cut-offs: ${opts(
        Array.from({ length: MAX_CUTOFFS + 1 }, (_, j): [string, string] => [
          String(j),
          j ? String(j) : "None",
        ]),
        String(vals.length),
        "n",
      )}</label>`;
      if (!vals.length)
        return `<fieldset data-k="${k}">${head}<div class="cut-opts">${count}<span class="cut-inherit">No time columns</span></div><div class="err"></div></fieldset>`;
      return `<fieldset data-k="${k}">${head}<div class="cut-opts">${count}<label>Unit: ${opts(
        CUTOFF_UNITS.map((u): [string, string] => [u, u]),
        own.unit,
        "unit",
      )}</label><label>Style: ${opts(CUTOFF_STYLES, own.style, "style")}</label></div><div class="cut-opts">Cut-offs (${own.unit}, increasing): ${vals
        .map(
          (v, j) =>
            `<input type="number" min="0" step="1" data-cf="at" data-j="${j}" value="${esc(v)}" aria-label="${CUTOFF_NAMES[k]} cut-off ${j + 1}">`,
        )
        .join("")}</div><div class="err"></div></fieldset>`;
    }).join("");
    renderEdPreview();
  }
  function openDset(i: number) {
    edIndex = i;
    const r: DraftRow =
      i < 0 ? { directorate: "", _new: true } : drafts.dset[i];
    work = JSON.parse(JSON.stringify(r)) as DraftRow;
    typed = {};
    for (const k of CUTOFF_KINDS)
      if (work[k]) typed[k] = (work[k] as CutoffSet).at.map(String);
    const name = r._fixed
      ? "Default"
      : clean(r.directorate) || "New directorate";
    $("dsetEdTitle").textContent = `Directorate settings: ${name}`;
    $("dsetEdFor").textContent = r._fixed
      ? "Used for every directorate without settings of its own, and for All loaded wards and Not in directory. A kind of column left on the built-in cut-offs gives the table as it has always been."
      : `Settings for ${name}. Anything left on the Default row's settings follows any later change to the Default row.`;
    $("dsetEdNameRow").hidden = !r._new;
    $<HTMLInputElement>("dsetEdName").value = clean(r.directorate);
    $("dsetEdErr").innerHTML = "";
    renderEdKinds();
    edDialog.returnValue = "";
    edDialog.showModal();
    if (r._new) $("dsetEdName").focus();
  }
  $("dsetEdKinds").addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    const k = t.closest<HTMLElement>("fieldset[data-k]")?.dataset.k as
      CutoffKind | undefined;
    if (!k) return;
    const f = t.dataset.cf;
    if (f === "inherit") {
      if (t.checked) {
        delete work[k];
        delete typed[k];
      } else {
        const set = inherited(k);
        work[k] = { ...set, at: [...set.at] };
        typed[k] = set.at.map(String);
      }
      renderEdKinds();
      $("dsetEdKinds")
        .querySelector<HTMLElement>(
          `fieldset[data-k="${k}"] [data-cf="inherit"]`,
        )
        ?.focus();
      return;
    }
    const set = work[k] as CutoffSet;
    const vals = typed[k] ?? [];
    if (f === "at") vals[Number(t.dataset.j)] = t.value;
    else if (f === "n") {
      const n = Number(t.value);
      typed[k] = vals.slice(0, n);
      while ((typed[k] as string[]).length < n) (typed[k] as string[]).push("");
      renderEdKinds();
      $("dsetEdKinds")
        .querySelector<HTMLElement>(`fieldset[data-k="${k}"] [data-cf="n"]`)
        ?.focus();
      return;
    } else if (f === "unit" || f === "style") {
      (set as unknown as Record<string, string>)[f] = t.value;
      if (f === "unit") renderEdKinds();
    }
    renderEdPreview();
  });
  $("dsetEdColsBtn").addEventListener("click", () =>
    chooseColumns(work, renderEdPreview),
  );
  $("dsetEdStaffBtn").addEventListener("click", () =>
    chooseStaff(work, edIndex, renderEdPreview),
  );
  $("dsetEdDone").addEventListener("click", () => {
    const errors: string[] = [];
    if (work._new) {
      const name = clean($<HTMLInputElement>("dsetEdName").value);
      work.directorate = name;
      if (!name) errors.push("Give the directorate a name.");
      else if (name === DEFAULT_DIRECTORATE || name === NO_DIRECTORATE)
        errors.push(`"${name}" can't be used as a directorate name.`);
      else if (
        drafts.dset.some(
          (r, j) =>
            j !== edIndex && dsetName(r).toLowerCase() === name.toLowerCase(),
        )
      )
        errors.push(`"${name}" is already listed.`);
    }
    for (const k of CUTOFF_KINDS)
      if (work[k]) {
        const { set, problem } = fromTyped(k);
        if (problem) errors.push(`${CUTOFF_NAMES[k]}: ${problem}.`);
        else work[k] = set;
      }
    if (errors.length) {
      $("dsetEdErr").innerHTML =
        `<ul class="err">${errors.map((x) => `<li>Not done: ${esc(x)}</li>`).join("")}</ul>`;
      return;
    }
    if (edIndex < 0) drafts.dset.push(work);
    else drafts.dset[edIndex] = work;
    edDialog.close("done");
    edSetDirty("dset", true);
    edRender("dset");
    edRender("dir");
    const i = edIndex < 0 ? drafts.dset.length - 1 : edIndex;
    $("dsetEdit")
      .querySelector<HTMLElement>(`tr[data-i="${i}"] [data-act="edit"]`)
      ?.focus();
  });

  // Save on the Directorate settings page first shows every change
  function confirmDsetSave(changes: ReturnType<typeof dsetChanges>) {
    $("dsetSaveList").innerHTML = changes
      .map(
        (c) =>
          `<h4>${esc(c.directorate)}</h4><ul>${c.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>${
            c.headings
              ? `<p class="legend">Its time cut-off columns: ${esc(c.headings)}</p>`
              : ""
          }`,
      )
      .join("");
    const dlg = $<HTMLDialogElement>("dsetSaveDialog");
    dlg.returnValue = "";
    dlg.showModal();
    return new Promise<boolean>((resolve) =>
      dlg.addEventListener("close", () => resolve(dlg.returnValue === "save"), {
        once: true,
      }),
    );
  }

  // Surgeon mnemonics search: hide rows whose text (name, specialty,
  // mnemonic) doesn't match
  function listFilter(kind: ListKind) {
    const q = $<HTMLInputElement>(ED[kind].search as string)
      .value.trim()
      .toLowerCase();
    $(kind + "Edit")
      .querySelectorAll<HTMLTableRowElement>("tbody tr")
      .forEach((tr) => {
        const r = drafts[kind][Number(tr.dataset.i)];
        tr.hidden =
          !r._new &&
          !!q &&
          !ED[kind].fields
            .map(([f]) => r[f])
            .join(" ")
            .toLowerCase()
            .includes(q);
      });
  }

  async function edSave(kind: ListKind) {
    const { items, errors, bad } = validateDraft(
      kind,
      drafts[kind],
      drafts.dir,
    );
    $(kind + "Errs").innerHTML = errors.length
      ? `<ul class="err">${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`
      : "";
    if (errors.length) {
      edRender(kind, bad);
      edMsg(kind, "Not saved: fix the rows in red first.", "err");
      return;
    }
    if (kind === "dset") {
      const changes = dsetChanges(state, items);
      if (!changes.length) {
        edMsg(kind, "Nothing to save: no settings have changed.");
        return;
      }
      if (!(await confirmDsetSave(changes))) return;
    }
    const r = await host.saveList(kind, items);
    if (!r.ok) {
      edMsg(kind, r.text, "err");
      return;
    }
    loadList(state, kind, items, r.label);
    edReset(kind);
    d.render();
    edMsg(kind, r.text, r.cls);
  }

  // Connects typing, button clicks (Add, Delete, Move up/down, Save,
  // Discard), and search filtering inside
  // the editor tables.
  for (const kind of LIST_KINDS) {
    const table = $(kind + "Edit");
    table.addEventListener("input", (e) => {
      const t = e.target as HTMLInputElement;
      const tr = t.closest<HTMLElement>("tr[data-i]");
      const { f } = t.dataset;
      if (!tr || !f) return;
      const r = drafts[kind][Number(tr.dataset.i)];
      // Pasted line breaks become commas
      if (/\n/.test(t.value))
        t.value = t.value.replace(/\s*\n\s*/g, ", ").replace(/^, |, $/g, "");
      r[f] = t.type === "checkbox" ? t.checked : t.value;
      const parent = t.parentNode as HTMLElement;
      if (parent.classList.contains("grow")) parent.dataset.val = t.value;
      if (!dirty[kind]) edSetDirty(kind, true);
    });
    // The wrapping boxes hold one line of text: Enter doesn't add a new line
    table.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target as HTMLElement).tagName === "TEXTAREA")
        e.preventDefault();
    });
    table.addEventListener("change", (e) => {
      const f = (e.target as HTMLElement).dataset.f;
      if (f && (ED[kind].lists || {})[f]) edSuggestions(kind);
    });
    table.addEventListener("click", async (e) => {
      const target = e.target as HTMLElement;
      const h = target.closest<HTMLElement>("th[data-sort]");
      if (h) {
        const cur = edSort[kind];
        edSort[kind] = {
          f: h.dataset.sort as string,
          desc: !!cur && cur.f === h.dataset.sort && !cur.desc,
        };
        applySort(drafts[kind], edSort[kind] ?? null);
        edRender(kind);
        return;
      }
      const b = target.closest<HTMLElement>("button[data-act]");
      if (!b) {
        // Directorate settings: a click on a row opens it
        const tr = target.closest<HTMLElement>("tbody tr[data-i]");
        if (kind === "dset" && tr) openDset(Number(tr.dataset.i));
        return;
      }
      const i = Number((b.closest("tr") as HTMLElement).dataset.i);
      const rows = drafts[kind];
      const r = rows[i];
      if (b.dataset.act === "edit") return openDset(i);
      if (b.dataset.act === "clear") {
        if (
          !(await d.askConfirm(
            `Remove ${clean(r.directorate)}'s own settings? It then uses the Default row's. (Not saved until you click Save.)`,
          ))
        )
          return;
        for (const k of [...CUTOFF_KINDS, "columns", "staff"]) delete r[k];
        edSetDirty(kind, true);
        edRender(kind);
        return;
      }
      if (b.dataset.act === "del") {
        const name =
          kind === "dir" ? r.ward : kind === "dset" ? r.directorate : r.name;
        if (
          clean(name) &&
          !(await d.askConfirm(
            `Delete ${clean(name)}? (Not saved until you click Save.)`,
          ))
        )
          return;
        rows.splice(i, 1);
      } else {
        const j = b.dataset.act === "up" ? i - 1 : i + 1;
        [rows[i], rows[j]] = [rows[j], rows[i]];
      }
      edSetDirty(kind, true);
      edRender(kind);
      const moved = table.querySelector<HTMLElement>(
        `tr[data-i="${b.dataset.act === "del" ? Math.min(i, rows.length - 1) : b.dataset.act === "up" ? i - 1 : i + 1}"] button[data-act="${b.dataset.act}"]:not(:disabled)`,
      );
      if (moved) moved.focus();
    });
  }
  root.querySelectorAll<HTMLElement>("[data-ed-add]").forEach((b) =>
    b.addEventListener("click", () => {
      const kind = b.dataset.edAdd as ListKind;
      if (kind === "dset") return openDset(-1);
      const row: DraftRow = Object.fromEntries(
        ED[kind].fields.map(([f]) => [f, ""]),
      );
      row._new = true;
      // New wards go at the end (order matters); new surgeons at the top
      // (the list is sorted when saved)
      const atEnd = kind === "dir";
      if (atEnd) drafts[kind].push(row);
      else drafts[kind].unshift(row);
      edSetDirty(kind, true);
      edRender(kind);
      const tr = $(kind + "Edit").querySelector(
        `tr[data-i="${atEnd ? drafts[kind].length - 1 : 0}"]`,
      ) as HTMLElement;
      tr.scrollIntoView({ block: "nearest" });
      (tr.querySelector("input, textarea") as HTMLElement).focus();
    }),
  );
  root
    .querySelectorAll<HTMLElement>("[data-ed-save]")
    .forEach((b) =>
      b.addEventListener("click", () => edSave(b.dataset.edSave as ListKind)),
    );
  root.querySelectorAll<HTMLElement>("[data-ed-discard]").forEach((b) =>
    b.addEventListener("click", async () => {
      const kind = b.dataset.edDiscard as ListKind;
      if (dirty[kind] && !(await d.askConfirm("Discard all unsaved changes?")))
        return;
      edReset(kind);
      edMsg(kind, "Changes discarded.");
    }),
  );
  $(ED.surg.search as string).addEventListener("input", () =>
    listFilter("surg"),
  );

  return { dirty, edReset, edMsg };
}
