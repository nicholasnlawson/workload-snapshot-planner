// Small helper functions used throughout the planner:
// - esc(s): makes text safe to insert into HTML (turns <, >, &, ", ' into codes)
// - norm(s): trims spaces and converts text to UPPERCASE for reliable matching
// - parseDate / fmtDate / fmtDateTime: converts UK dates (DD/MM/YY) and times
//   to and from JavaScript Date objects
export const esc = (s: unknown): string =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c as "&" | "<" | ">" | '"' | "'"
      ],
  );
export const norm = (s: unknown): string =>
  String(s || "")
    .trim()
    .toUpperCase();

export function parseDate(d: string, t?: string | null): Date {
  const [dd, mm, yy] = d.split("/").map(Number);
  const [h, m] = (t || "00:00").split(":").map(Number);
  return new Date(yy < 100 ? 2000 + yy : yy, mm - 1, dd, h, m);
}
export const fmtDate = (d: Date | null | undefined): string =>
  d
    ? d.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
      })
    : "";
export const fmtDateTime = (d: Date | null | undefined): string =>
  d ? fmtDate(d) + " " + d.toTimeString().slice(0, 5) : "";

export const clean = (s: unknown): string => String(s ?? "").trim();

// Name of a combined ward ("Part of"), compared ignoring case and spacing
export const partKey = (s: unknown): string =>
  clean(s).toUpperCase().replace(/\s+/g, " ");

// Milliseconds of a date (0 for none), for date arithmetic
export const ms = (d: Date | number | null | undefined): number => Number(d);
