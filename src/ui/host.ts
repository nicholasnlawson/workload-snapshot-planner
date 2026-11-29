// What the planner page needs from the host it runs in (the Power Apps
// code component, src/hosts/pcf)
import type { ListKind, PdfJsLike, Snapshot, StatusText } from "../core";
import type { TemplateText } from "./template";

export type MsgClass = "" | "ok" | "warn" | "err";

export type SaveResult =
  | { ok: false; text: string }
  // label: where the list now comes from (shown in the status box)
  | { ok: true; label: string; text: string; cls: MsgClass };

export interface PlannerHost {
  template: TemplateText;
  status: StatusText;
  // The PDF reader, or null if it is missing
  pdfjs: PdfJsLike | null;
  // Where dropped files are accepted: the whole document, or just the planner
  dropTarget: "document" | "root";
  // Page to show first, and a callback when the page changes
  initialPage: string;
  onPage?(page: string): void;
  // Name of the signed-in user, recorded against uploads
  user(): string;
  // Reports older than this are dropped (null: kept until cleared)
  reportTtlMs: number | null;
  // Use only the most recent upload of each kind of report
  latestReportsOnly: boolean;
  // Whether loaded files show who uploaded them and when
  withMeta: boolean;
  // Called with the snapshots of newly loaded reports (to save them for
  // everyone). The reports themselves never leave the planner.
  publishSnapshots?(snaps: Snapshot[]): void;
  // Asked before clearing the reports (null: clear straight away)
  clearConfirm: string | null;
  onClear?(): void;
  // The Refresh button (if the host has one)
  onRefresh?(): void;
  // Saves an edited list
  saveList(
    kind: ListKind,
    items: Record<string, unknown>[],
  ): Promise<SaveResult>;
}

// Used by the host to pass data in once the planner is on the page
export interface PlannerApi {
  // Reads a list into the planner (unsaved edits on its page are kept)
  setList(kind: ListKind, list: unknown[] | null, label: string | null): void;
  // Whether a list's page has unsaved changes
  isDirty(kind: ListKind): boolean;
  // Snapshots shared by others (and problems reading them); snaps null
  // keeps the snapshots already shared
  setSharedSnapshots(snaps: Snapshot[] | null, problems: string[]): void;
  // Re-reads the reports (e.g. after the lists change) and redraws
  refresh(): void;
  // Shows a message by an editor's Save button, or under the report buttons
  showMessage(target: ListKind | "share", text: string, cls?: MsgClass): void;
  destroy(): void;
}
