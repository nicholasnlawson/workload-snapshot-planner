// =====================================================================
// BUILDING THE WORKLOAD TABLE (SCREEN, EMAIL, AND CSV)
// =====================================================================
// - buildHTML(email): creates the HTML for the staffing table and main
//   directorate workload table. When email=false, it includes editable
//   text boxes for screen use; when email=true, it bakes all borders,
//   colours, and typed values directly into the table so it pastes
//   cleanly into Microsoft Outlook or other email programs.
// - buildRows() / buildText() / buildCSV(): converts the same table
//   data into plain tab-separated text (fallback for clipboard copy)
//   and comma-separated values (for "Save as CSV...", with a UTF-8 mark
//   so Microsoft Excel opens it with the right symbols).
import { cutoffsFor } from "./settings";
import type { StaffLayout } from "./constants";
import type { State, ViewOptions } from "./types";
import { esc, fmtDateTime, ms } from "./util";
import {
  boarderCount,
  boarderText,
  boarderWidth,
  cellValue,
  colColor,
  columnShown,
  dirEntry,
  editOf,
  medicalBoarders,
  pharmacistColours,
  staffLayoutFor,
  statCols,
  visibleWards,
  wardStats,
} from "./wards";

const dirLabel = (sel: string) =>
  ({ __all: "All wards", __none: "Wards not in directory" })[
    sel as "__all" | "__none"
  ] || sel;

const B =
  "border:1px solid #000;padding:2px 6px;font-family:Arial,sans-serif;font-size:10pt;";
// Text typed into a staffing box ("n/a" until something is typed)
const staffValue = (values: Record<string, string>, key: string) =>
  values[key] ?? "n/a";

// The staffing table: the layout's cells row by row, perRow label/box
// pairs to a row (a blank cell is a grey cell the width of a pair). With
// one pair to a row the labels are left-aligned, otherwise centred.
export function staffHTML(
  layout: StaffLayout,
  values: Record<string, string>,
  email: boolean,
): string {
  const td = (extra = "") => (email ? ` style="${B}${extra}"` : "");
  const general = layout.perRow === 1;
  let html = `<table class="wl staff${general ? " general" : ""}" style="border-collapse:collapse;margin-bottom:12px;">`;
  for (let i = 0; i < layout.fields.length; i += layout.perRow) {
    html += "<tr>";
    for (const [key, label] of layout.fields.slice(i, i + layout.perRow)) {
      if (!key) {
        html += email
          ? `<td colspan="2" style="${B}background:#808080;"></td>`
          : '<td colspan="2" class="grey"></td>';
        continue;
      }
      const align = general ? "left" : "center";
      const v = staffValue(values, key);
      html += `<th${email ? ` style="${B}background:#dce6f1;font-weight:bold;text-align:${align};"` : ""}>${label}</th>`;
      html += `<td class="edit wide"${td(`text-align:${align};min-width:${general ? 240 : 140}px;`)}>${email ? esc(v) : `<input data-staff="${key}" value="${esc(v)}" size="1">`}</td>`;
    }
    html += "</tr>";
  }
  return html + "</table>";
}

export function buildHTML(s: State, view: ViewOptions, email: boolean): string {
  const sel = view.directorate;
  const cut = cutoffsFor(s, sel);
  const shown = columnShown(s, view.columns, sel);
  const wards = visibleWards(s, sel);
  const staff = view.includeStaff;
  const colours = pharmacistColours(s, wards);
  const cols = statCols(cut).filter((c) => shown(c.key));
  const show = {
    spec: shown("specialty"),
    pts: shown("pts"),
    mb: shown("medBords"),
    pharm: staff && shown("pharm"),
    comment: staff && shown("comment"),
  };
  const TH = email
    ? ` style="${B}background:#dce6f1;font-weight:bold;text-align:center;vertical-align:top;"`
    : "";
  const td = (extra = "") => (email ? ` style="${B}${extra}"` : "");
  const blank0 = (n: number) => (n ? n : "");
  const inp = (code: string, key: string, val: string, cls = "", attrs = "") =>
    email
      ? esc(val)
      : `<input data-ward="${esc(code)}" data-key="${key}" value="${esc(val)}" class="${cls}" size="1"${attrs}>`;
  // Pharmacist and comment boxes grow with their text (wider, then onto
  // more lines); Enter starts a new line
  const grow = (code: string, key: string, val: string) =>
    email
      ? esc(val).replace(/\n/g, "<br>")
      : `<div class="grow" data-val="${esc(val)}"><textarea rows="1" data-ward="${esc(code)}" data-key="${key}">${esc(val)}</textarea></div>`;

  let html = "";
  const dirName = dirLabel(sel);
  const repDate = wards
    .map((w) => (w.closed ? undefined : w.reportDate))
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => ms(b) - ms(a))[0];
  if (email)
    html += `<p style="font-family:Arial,sans-serif;font-size:11pt;font-weight:bold;margin:0 0 6px;">Pharmacy workload &ndash; ${esc(dirName)}${repDate ? " &ndash; " + fmtDateTime(repDate) : ""}</p>`;

  if (staff) html += staffHTML(staffLayoutFor(s, sel), s.staff, email);

  const amCount = new Set(
    wards
      .map((w) => editOf(s, w.code).am.trim().toLowerCase())
      .filter((n) => n && n !== "n/a"),
  ).size;
  const pmCount = new Set(
    wards
      .map((w) => editOf(s, w.code).pm.trim().toLowerCase())
      .filter((n) => n && n !== "n/a"),
  ).size;
  const twoRows = cols.some((c) => c.group) || show.pharm;
  const rs = twoRows ? ' rowspan="2"' : "";
  const lead = [
    "Ward",
    ...(show.spec ? ["Specialty"] : []),
    ...(show.pts ? ["Pts."] : []),
  ];

  html += `<table class="wl main${show.pharm || show.comment ? " full" : ""}" style="border-collapse:collapse;"><thead><tr>`;
  html += lead.map((l) => `<th${TH}${rs}>${l}</th>`).join("");
  for (let i = 0; i < cols.length; i++) {
    const g = cols[i].group;
    if (!g) {
      html += `<th${TH}${rs}>${cols[i].label}</th>`;
      continue;
    }
    let n = 1;
    while (cols[i + n] && cols[i + n].group === g) n++;
    html += `<th${TH} colspan="${n}">${g}</th>`;
    i += n - 1;
  }
  if (show.mb) html += `<th${TH}${rs}>Boarders</th>`;
  if (show.pharm) html += `<th${TH} colspan="2">Pharmacist</th>`;
  if (show.comment) html += `<th${TH}${rs}>Comments</th>`;
  if (twoRows) {
    html += "</tr><tr>";
    html += cols
      .filter((c) => c.group)
      .map((c) => `<th${TH}>${c.label}</th>`)
      .join("");
    if (show.pharm)
      html += `<th${TH}>AM (${amCount})</th><th${TH}>PM (${pmCount})</th>`;
  }
  html += "</tr></thead><tbody>";

  const totals: Record<string, number | boolean> = {
    pts: 0,
    revMissing: true,
  };
  cols.forEach((c) => (totals[c.key] = 0));
  for (const w of wards) {
    const st = w.closed ? null : wardStats(s, w, cut),
      d = dirEntry(s, w.code),
      e = editOf(s, w.code);
    if (st) {
      totals.pts = (totals.pts as number) + st.pts;
      if (!st.revMissing) totals.revMissing = false;
      cols.forEach(
        (c) =>
          (totals[c.key] = (totals[c.key] as number) + (st[c.key] as number)),
      );
    }
    const bg = (k: "am" | "pm") => {
      const c = colours.get(e[k].trim().toLowerCase());
      return c ? `background:${c};` : "";
    };
    html += "<tr>";
    // On screen, allow line breaks after : - / so long names wrap neatly
    const brk = (t: string) =>
      email ? esc(t) : esc(t).replace(/([:\-\/])/g, "$1<wbr>");
    html += `<td class="txt"${td()}>${brk(d ? d.display : w.code)}</td>`;
    if (show.spec)
      html += `<td class="txt"${td("text-align:center;")}>${brk(d ? d.specialty : "")}</td>`;
    const span = (show.pts ? 1 : 0) + cols.length + (show.mb ? 1 : 0);
    if (!st) {
      if (span)
        html += `<td class="closed" colspan="${span}"${td("text-align:center;color:#d5281b;")}>Closed</td>`;
    } else {
      if (show.pts)
        html += `<td class="num"${td("text-align:center;")}>${st.pts}</td>`;
      html += cols
        .map(
          (c) =>
            `<td class="num"${email ? td("text-align:center;" + colColor(c)) : colColor(c) ? ` style="${colColor(c)}"` : ""}>${cellValue(c, st, "&ndash;")}</td>`,
        )
        .join("");
      if (show.mb) {
        // Wide enough for the list of beds; hover shows each
        // boarder's consultant
        const v = boarderText(s, w);
        const tip = medicalBoarders(s, w)
          .map((p) => `Bed ${p.bed}: ${p.consultant}`)
          .join("\n");
        html += `<td class="edit num"${td("text-align:center;")}>${inp(w.code, "medBords", v, "", ` style="width:${boarderWidth(v)}"${tip ? ` title="Medical boarders (consultant not on the Surgeon mnemonics list):\n${esc(tip)}"` : ""}`)}</td>`;
      }
    }
    if (show.pharm) {
      const cs = (k: "am" | "pm") => (email ? td(bg(k)) : ` style="${bg(k)}"`);
      html += `<td class="edit wide pharm"${cs("am")}>${grow(w.code, "am", e.am)}</td>`;
      html += `<td class="edit wide pharm"${cs("pm")}>${grow(w.code, "pm", e.pm)}</td>`;
    }
    if (show.comment)
      html += `<td class="edit wide comment"${td("text-align:center;")}>${grow(w.code, "comment", e.comment)}</td>`;
    html += "</tr>";
  }
  if (wards.length > 1) {
    const TBc = (extra = "") =>
      email
        ? ` style="${B}font-weight:bold;text-align:center;background:#f2f2f2;${extra}"`
        : ` class="num" style="font-weight:bold;background:#f2f2f2;${extra}"`;
    const TB = TBc();
    html += `<tr><td${TB}${show.spec ? ' colspan="2"' : ""}>Total</td>`;
    if (show.pts) html += `<td${TB}>${totals.pts}</td>`;
    html += cols
      .map(
        (c) => `<td${TBc(colColor(c))}>${cellValue(c, totals, "&ndash;")}</td>`,
      )
      .join("");
    const mb = wards.reduce((a, w) => a + boarderCount(s, w), 0);
    if (show.mb) html += `<td${TB}>${blank0(mb)}</td>`;
    const sc = (show.pharm ? 2 : 0) + (show.comment ? 1 : 0);
    if (sc) html += `<td${TB} colspan="${sc}"></td>`;
    html += "</tr>";
  }
  html += "</tbody></table>";
  return html;
}

export function buildRows(s: State, view: ViewOptions): string[][] {
  const sel = view.directorate;
  const cut = cutoffsFor(s, sel);
  const shown = columnShown(s, view.columns, sel);
  const wards = visibleWards(s, sel),
    staff = view.includeStaff;
  const cols = statCols(cut).filter((c) => shown(c.key));
  const spec = shown("specialty"),
    pts = shown("pts"),
    mb = shown("medBords"),
    pharm = staff && shown("pharm"),
    comment = staff && shown("comment");
  const rows: string[][] = [];
  if (staff) {
    staffLayoutFor(s, sel)
      .fields.filter((f) => f[0])
      .forEach(([k, l]) =>
        rows.push([
          l
            .replace(/<[^>]+>/g, " ")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/\s+/g, " ")
            .trim(),
          staffValue(s.staff, k as string),
        ]),
      );
    rows.push([]);
  }
  rows.push([
    "Ward",
    ...(spec ? ["Specialty"] : []),
    ...(pts ? ["Pts"] : []),
    ...cols.map((c) => c.text),
    ...(mb ? ["Boarders"] : []),
    ...(pharm ? ["AM", "PM"] : []),
    ...(comment ? ["Comments"] : []),
  ]);
  for (const w of wards) {
    const st = w.closed ? null : wardStats(s, w, cut),
      d = dirEntry(s, w.code),
      e = editOf(s, w.code);
    const counts: unknown[] = st
      ? [
          ...(pts ? [st.pts] : []),
          ...cols.map((c) => cellValue(c, st, "-")),
          ...(mb ? [boarderText(s, w)] : []),
        ]
      : [...(pts ? [""] : []), ...cols.map(() => ""), ...(mb ? [""] : [])];
    if (!st && counts.length) counts[0] = "Closed";
    rows.push(
      [
        d ? d.display : w.code,
        ...(spec ? [d ? d.specialty : ""] : []),
        ...counts,
        ...(pharm ? [e.am, e.pm] : []),
        ...(comment ? [e.comment] : []),
      ].map((v) => String(v).replace(/\s*\n\s*/g, " / ")),
    );
  }
  return rows;
}
export const buildText = (s: State, view: ViewOptions): string =>
  buildRows(s, view)
    .map((r) => r.join("\t"))
    .join("\n");
// BOM so Excel reads the file as UTF-8
export const buildCSV = (s: State, view: ViewOptions): string =>
  "\uFEFF" +
  buildRows(s, view)
    .map((r) =>
      r
        .map((v) =>
          /[",\r\n]/.test(String(v))
            ? `"${String(v).replace(/"/g, '""')}"`
            : String(v),
        )
        .join(","),
    )
    .join("\r\n") +
  "\r\n";
// e.g. "Surgery_2026OCT26.csv": the selected directorate and the
// latest report date (today if no report dates)
export function csvName(
  s: State,
  view: ViewOptions,
  now: number = Date.now(),
): string {
  const dirName = dirLabel(view.directorate);
  const d = new Date(
    visibleWards(s, view.directorate)
      .map((w) => (w.closed ? undefined : w.reportDate))
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => ms(b) - ms(a))[0] || now,
  );
  const date =
    d.getFullYear() +
    "JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC".substr(d.getMonth() * 3, 3) +
    String(d.getDate()).padStart(2, "0");
  return `${dirName.replace(/[\\/:*?"<>|]+/g, "-").trim()}_${date}.csv`;
}
