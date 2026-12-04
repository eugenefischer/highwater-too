/**
 * Every message between the extension and the Highwater Editor's page, in both directions. The
 * extension side (provider.ts, sidebar-host.ts) and the page side (webview.ts, sidebar.ts, pages.ts,
 * template-window.ts, spelling.ts) both type their messages from here, so a renamed field or a
 * misspelled type is a compile error. No VS Code or DOM imports, since both sides use it.
 * The extension sends with `postTo`; the page with its `acquireVsCodeApi()` handle, typed `FromPage`.
 */
import type { Mode } from "@highwater/parser";
import type { NavigatorFilters } from "../syntax/navigator.ts";
import type { CustomTheme } from "./themes.ts";
import type { GeneralSettings } from "./general-settings.ts";
import type { DocumentSettings } from "./document-settings.ts";
import type { InternationalSettings } from "./international-settings.ts";
import type { BackupInfo, BackupSettings } from "./backup-settings.ts";

export const PANELS = ["navigator", "bin", "stats", "assets", "scratchpad", "history", "works"] as const;
export type PanelName = (typeof PANELS)[number];

export interface SidebarState {
  open: boolean;
  panel: PanelName;
  width: number;
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface SelectionRange {
  anchor: number;
  head: number;
}

/** A change to the Bin that undo can reverse: an item added or removed at an index, or moved. */
export type BinOp = { kind: "add" | "remove"; index: number; text: string } | { kind: "move"; from: number; to: number };

export interface BinCard {
  text: string;
  label: string;
  detail: string;
}

export interface AssetCard {
  name: string;
  label: string;
  detail: string;
  reference: string;
  thumb: string | null;
}

export interface HistorySave {
  hash: string;
  /** Milliseconds since 1970. */
  at: number;
  kind: string;
  note: string;
  delta: string;
  words: string;
  /** The writer's label on it ("Sent to agent"), if any. */
  label?: string;
}

export interface MenuItem {
  label: string;
  command: string;
  sep?: boolean;
  /** Shown in the error colour (deleting). */
  danger?: boolean;
}

export interface MirrorStatus {
  at: number | null;
  error: string | null;
  signIn: boolean;
  busy: boolean;
}

export interface HistoryMessage {
  type: "history";
  title: string;
  note: string;
  saves: HistorySave[];
  /** Older saves remain: the list shows the latest, a page at a time (SAVES_PAGE). */
  more: boolean;
  /** Only the labelled saves are listed (the gear menu's Show Only Labelled Saves). */
  labelledOnly: boolean;
  state: "on" | "paused" | "off" | "none";
  document: boolean;
  mirror: MirrorStatus | null;
  menu: MenuItem[];
}

export interface WorkRow {
  i: number;
  title: string;
  file: string;
  /** Last save, milliseconds since 1970. */
  at: number | null;
  words: string;
  kind: "here" | "local" | "remote";
}

export interface WorkSaveRow {
  at: number;
  kind: string;
  note: string;
  delta: string;
  words: string;
  label?: string;
}

export interface PdfMessage {
  type: "pdf";
  data: Uint8Array;
  template: string;
  templates: readonly string[];
  anchors: number[];
  problems: string[];
  print: Record<string, boolean>;
  /** The offset the pages should open at. */
  at: number | null;
}

/** The template window's option values: template name → option key → value. */
export type OptionValues = Record<string, Record<string, string | boolean>>;

/** From the extension to the page. */
export type ToPage =
  // The text and how to show it.
  | { type: "init"; text: string; mode: Mode }
  | { type: "update"; text: string }
  /** A change one of Highwater's commands makes (⌘B, a marker, an insert): the page makes it as its own edit. */
  | { type: "apply"; id: number; changes: { from: number; to: number; insert: string }[]; selections?: { anchor: number; head: number }[] }
  /** VS Code's Edit ▸ Undo or Redo (or the tests): the page takes its own undo or redo step. */
  | { type: "historyStep"; dir: "undo" | "redo" }
  /** The end-to-end tests: types text as key presses would (one undo step, an edit per letter). */
  | { type: "testType"; text: string }
  | { type: "reveal"; offset: number; how: "top" | "center"; select: boolean }
  | { type: "theme"; vars: Record<string, string> | null }
  /** The theme in use (highwater.theme) and your own themes, for the theme menu and window. */
  | { type: "themes"; current: string; customs: CustomTheme[]; darkPagesSetting: boolean; darkPages: { background: string; text: string } | null }
  /** Choose Theme… from the Command Palette: the theme menu drops down. */
  | { type: "showThemePane" }
  /** The General settings (Settings window, and how the page and sidebar look). */
  | { type: "settings"; general: GeneralSettings; document: DocumentSettings; international: InternationalSettings; backup: BackupSettings }
  /** Settings → Backup: where the history is kept, and the mirror (sent again when either changes). */
  | { type: "backupInfo"; info: BackupInfo }
  /** Settings… from the Command Palette or the editor's menu: the Settings window opens at a tab. */
  | { type: "showSettings"; tab: "general" | "document" | "international" | "themes" | "backup" }
  | { type: "fontSize"; px: number | null }
  | { type: "numbers"; on: boolean }
  /** Typewriter Scrolling (highwater.typewriterScrolling). */
  | { type: "typewriter"; on: boolean }
  /** Show Page Breaks: where each page starts, as [page offset, page number] pairs (none when off). */
  | { type: "pageBreaks"; starts: number[] }
  | { type: "invisibles"; on: boolean }
  | { type: "spelling"; on: boolean; words: string[] }
  | { type: "nextMisspelling" }
  | { type: "counts"; characters: number; words: number; pages: number | null }
  /** Compare with a save: its text as the page holds text, and when it was saved (ms). */
  | { type: "compare"; base: string; hash: string; at: number; label?: string }
  /** An edit from the extension (a writing key, a Bin item) was refused while comparing. */
  | { type: "compareRefused" }
  /** Back to the text (a revert from the comparison went through). */
  | { type: "compareEnd" }
  // The pages (preview mode) and the template window.
  | { type: "togglePreview" }
  | PdfMessage
  | { type: "previewEmpty"; message: string }
  | { type: "template"; template: string; templates: readonly string[] }
  | { type: "templateValues"; values: OptionValues }
  | { type: "templateThumb"; template: string; data: Uint8Array | null; message: string }
  // The sidebar.
  | { type: "sidebar"; state: Partial<SidebarState> }
  | { type: "showPanel"; panel: PanelName }
  | { type: "toggleSidebar" }
  | { type: "navFilters"; json: string | undefined; filters: NavigatorFilters | undefined }
  | { type: "scratchpad"; text: string; force: boolean }
  | { type: "scratchpadSaved"; text: string }
  | { type: "bin"; items: BinCard[]; available: boolean }
  | { type: "toBin"; cut: boolean }
  | { type: "binRefused" }
  | { type: "assets"; items: AssetCard[]; available: boolean }
  | HistoryMessage
  | { type: "works"; items: WorkRow[]; mirror: MirrorStatus | null; computer: string; reveal: string }
  | { type: "workSaves"; i: number; saves: WorkSaveRow[]; more: boolean }
  | { type: "workRenamed"; i: number; error?: string };

/** From the page to the extension. */
export type FromPage =
  // The text.
  | { type: "ready" }
  | { type: "pageFocus" }
  /** DIAGNOSTIC (focus-log-page.ts): a line for the Focus Log. */
  | { type: "focusLog"; text: string }
  /** An edit the page made; `history` when it was the page's undo or redo (VS Code's own undo is stepped to match). */
  | { type: "edit"; changes: TextChange[]; history?: "undo" | "redo" }
  /** The page's answer to "historyStep": whether its undo or redo changed the text. */
  | { type: "historyStepDone"; dir: "undo" | "redo"; changed: boolean }
  /** The end-to-end tests: what "testType" did (for the test's log). */
  | { type: "testTyped"; typed: number; text: string; error?: string }
  /** The page made (ok) or refused (comparing) an "apply" change. */
  | { type: "applied"; id: number; ok: boolean }
  | { type: "selection"; ranges: SelectionRange[] }
  | { type: "scroll"; top: number }
  // The theme menu: opened (remember the theme there was), a theme tried, closed keeping it or not.
  | { type: "themePaneOpen" }
  | { type: "themePreview"; id: string }
  | { type: "themePaneClose"; keep: boolean }
  // The theme window: your own themes saved, one deleted (after asking), a theme link copied.
  | { type: "customThemesSave"; themes: CustomTheme[] }
  | { type: "customThemeDelete"; id: string }
  | { type: "darkPagesSet"; on: boolean }
  // The Settings window: a General setting changed, or a tab's Restore Defaults.
  | { type: "settingSet"; key: string; value: string | number | boolean | string[] }
  | { type: "settingsRestore"; tab: "general" | "document" | "international" | "backup" }
  /** Settings → Backup's buttons: the history folder and the mirror. */
  | { type: "backupAction"; action: BackupAction }
  | { type: "copyText"; text: string; note: string }
  | { type: "learnWord"; word: string }
  /** A comparison started or ended: the text can't be changed meanwhile. */
  | { type: "comparing"; on: boolean }
  // The pages and the template window.
  | { type: "preview"; at: number | null }
  | { type: "previewClosed" }
  | { type: "previewSave"; kind: "pdf" | "docx" }
  | { type: "printOption"; key: string; value: boolean }
  | { type: "templateWindow" }
  | { type: "previewTemplate"; template: string }
  | { type: "templateOption"; template: string; key: string; value: string | boolean }
  | { type: "templateThumb"; template: string }
  // The sidebar.
  | { type: "sidebarState"; state: SidebarState }
  | { type: "navFiltersSet"; filters: NavigatorFilters }
  | { type: "scratchpadSave"; text: string }
  | { type: "scratchpadExport"; text: string }
  | { type: "binOp"; op: BinOp }
  | { type: "binEdit"; index: number; text: string }
  | { type: "binExport" }
  | { type: "assetsAdd" }
  | { type: "assetsImport"; files: { name: string; data: Uint8Array }[] }
  | { type: "assetDelete"; name: string }
  | { type: "assetOpen"; name: string }
  | { type: "historyCommand"; command: string }
  | { type: "historyCompare"; hash: string }
  | { type: "historyRevert"; hash: string }
  /** Label… on a save: its new label, or null (or blank) to remove it. */
  | { type: "historyLabel"; hash: string; label: string | null }
  /** The Writing History was scrolled to its end: the next page of older saves. */
  | { type: "historyOlder" }
  | { type: "worksRefresh" }
  | { type: "workAction"; i: number; action: string }
  | { type: "workRename"; i: number; title: string; file?: string }
  /** A work's saves; with `older`, the next page of older ones too (its list was scrolled to the end). */
  | { type: "workSaves"; i: number; older?: boolean }
  /** The Works view's Open Document… and New Document… (works-view.ts). */
  | { type: "worksViewCommand"; command: "highwater.open" | "highwater.newDocument" };

/** How many saves the Writing History and the Works panel list at first, and add each time they are scrolled to the end. */
export const SAVES_PAGE = 200;

/**
 * Whether a panel is still open, for code that touches it after an await: once it is closed, VS
 * Code throws "Webview is disposed" from its webview, title, viewColumn, active, visible and
 * reveal (VS Code source: extHostWebviewPanels.ts, assertNotDisposed).
 */
export function whileOpen(panel: { onDidDispose(listener: () => void): unknown }): () => boolean {
  let open = true;
  panel.onDidDispose(() => (open = false));
  return () => open;
}

/**
 * Sends a message to a page (the Highwater Editor's, or the Works view's), typed. Every message the
 * extension sends to a page goes through here. The page may be gone: messages often go out after an
 * await (a layout, a file read), and its tab or view may have closed meanwhile. VS Code then throws
 * "Webview is disposed", synchronously from `.webview` or as a rejected promise (CI, 2026-11-27: an
 * unhandled rejection from sendTemplate); a message to a closed page is dropped instead.
 */
export function postTo(panel: { readonly webview: { postMessage(message: unknown): PromiseLike<boolean> } }, msg: ToPage): void {
  try {
    void Promise.resolve(panel.webview.postMessage(msg)).then(undefined, () => undefined);
  } catch {
    // The page is gone.
  }
}

export type BackupAction = "setFolder" | "revealFolder" | "setUpMirror" | "signIn" | "forgetSignIn" | "syncNow";
