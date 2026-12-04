/**
 * The extension's side of the Highwater Editor's sidebar (sidebar.ts is the page's): where
 * it was left (for every document), the Navigator's kinds to list, and the Scratchpad, read from
 * and saved to the .highland file or a plain file's extras.
 */
import { basename } from "node:path";
import * as vscode from "vscode";
import { parseSave } from "../save-message.ts";
import { plainExtras } from "../extras.ts";
import { bundleOf } from "../render-document.ts";
import { extrasApi } from "../bin-assets.ts";
import type { AssetItem, Owner } from "../document-extras.ts";
import { historyApi } from "../history.ts";
import { worksHost } from "./works-host.ts";
import { assetMarkdown, binDetail, binLabel } from "../syntax/workspace.ts";
import type { BundleStore } from "../store.ts";
import { pageForm } from "./offsets.ts";
import { postTo, SAVES_PAGE, type FromPage, type ToPage } from "./messages.ts";
import { NAVIGATOR_TYPES, type NavigatorFilters } from "../syntax/navigator.ts";
import { debounce } from "../debounce.ts";

const STATE_KEY = "highwater.sidebar";

/** The gear menu's Show Only Labelled Saves and Show All Saves: the panel's own, not VS Code commands. */
const LABELLED_ONLY = "labelledOnly";
const LABELLED_ALL = "allSaves";

/** What the Writing History panel's buttons and gear menu may run. */
const HISTORY_COMMANDS = new Set([
  "highwater.toggleDocumentHistory",
  "highwater.labelCurrentVersion",
  "highwater.exportHistory",
  "highwater.connectToWork",
  "highwater.linkHistoryToFile",
  "highwater.setUpHistoryMirror",
  "highwater.pushHistoryNow",
  "highwater.signInHistoryMirror",
  "highwater.forgetHistoryMirrorSignIn",
  "highwater.openHistoryFolder",
  "highwater.changeHistoryLocation",
  "highwater.manageWritingHistory",
]);


/** The views the sidebar's not-yet-moved panels point to, in VS Code's sidebar. */

/** Images small enough to show in the Assets panel, by extension. */
const THUMB_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

export interface SidebarHost {
  /** Handles a message from the page; false if it isn't the sidebar's. */
  handle(msg: FromPage): boolean;
  /** The page is ready (again): send it everything. */
  ready(): void;
  /** Compares the text with a save (Compare in the Writing History, or the catalog's latest save). */
  compare(hash: string, at: Date): void;
  dispose(): void;
}

export function sidebarHost(context: vscode.ExtensionContext, store: () => BundleStore, panel: vscode.WebviewPanel, document: () => vscode.TextDocument): SidebarHost {
  let disposed = false;
  // Lists are read asynchronously, so the tab may have closed by the time one is ready.
  const post = (msg: ToPage) => {
    if (!disposed) postTo(panel, msg);
  };
  const bundle = () => bundleOf(document());
  const plain = () => (!bundle() && document().uri.scheme === "file" ? document().uri.fsPath : undefined);
  const key = () => bundle() ?? plain() ?? document().uri.toString();
  const owner = (): Owner | null => {
    const b = bundle();
    if (b) return { bundle: b };
    const p = plain();
    return p ? { plain: p } : null;
  };

  // The Bin: Highland's cards, edited in place; text dragged in from the page becomes a new one.
  const sendBin = async () => {
    const o = owner();
    const items = o && extrasApi ? await extrasApi.bin.items(o).catch(() => []) : [];
    post({ type: "bin", items: items.map((i) => ({ text: i.text, label: binLabel(i.text, 80), detail: binDetail(i.text) })), available: !!o });
  };
  const binTask = (f: (o: Owner) => Promise<unknown>) => {
    const o = owner();
    if (!o || !extrasApi) return;
    void f(o).then(
      () => sendBin(),
      (e: unknown) => {
        void vscode.window.showErrorMessage(`Could not change the Bin: ${(e as Error).message}`);
        void sendBin();
      },
    );
  };

  // Assets: the document's images, with a small picture of each; dragged into the page as references.
  let assetItems: AssetItem[] = [];
  const sendAssets = async () => {
    const o = owner();
    assetItems = o && extrasApi ? await extrasApi.assets.list(o).catch(() => []) : [];
    const items = await Promise.all(
      assetItems.map(async (a) => {
        const dot = a.name.lastIndexOf(".");
        const ext = dot > 0 ? a.name.slice(dot + 1).toLowerCase() : "";
        const info = extrasApi!.assets.info(a);
        const mime = THUMB_TYPES[ext];
        const bytes = mime ? await extrasApi!.assets.read(a) : null;
        const thumb = bytes && bytes.length <= 3 * 1024 * 1024 ? `data:${mime};base64,${Buffer.from(bytes).toString("base64")}` : null;
        return { name: a.name, label: dot > 0 ? a.name.slice(0, dot) : a.name, detail: [ext, info?.dimensions, info?.size].filter(Boolean).join(" · "), reference: assetMarkdown(a.name, a.folder), thumb };
      }),
    );
    post({ type: "assets", items, available: !!o });
  };
  const assetTask = (f: (o: Owner) => Promise<unknown>) => {
    const o = owner();
    if (!o || !extrasApi) return;
    void f(o).then(
      () => sendAssets(),
      (e: unknown) => void vscode.window.showErrorMessage(`Could not change the assets: ${(e as Error).message}`),
    );
  };

  const readScratchpad = async (): Promise<string> => {
    const o = owner();
    return (o && extrasApi ? await extrasApi.of(o).scratchpad() : undefined) ?? "";
  };
  const sendScratchpad = async (force = false) => post({ type: "scratchpad", text: await readScratchpad().catch(() => ""), force });

  /** Saves the Scratchpad; for a plain file's first one, after the one-time note on where it is kept. */
  const saveScratchpad = async (text: string): Promise<void> => {
    const o = owner();
    if (!o || !extrasApi) return;
    if (!(await extrasApi.of(o).saveScratchpad(text))) return sendScratchpad(true);
    post({ type: "scratchpadSaved", text });
  };

  // Highland's per-document Navigator kinds: chosen here (as before, in the workspace), else navigatorFilters.json.
  const filtersKey = () => `navigatorFilters:${key()}`;
  const sendFilters = async () => {
    const chosen = context.workspaceState.get<NavigatorFilters>(filtersKey());
    const b = bundle();
    const json = !chosen && b ? (await store().snapshot(b).catch(() => null))?.getText("navigatorFilters.json") : undefined;
    post({ type: "navFilters", json, filters: chosen });
  };
  /** The Navigator's eye popover changed what it lists: kept for this document (as before, in the workspace). */
  const setFilters = async (filters: NavigatorFilters) => {
    await context.workspaceState.update(filtersKey(), Object.fromEntries(NAVIGATOR_TYPES.map((t) => [t, filters[t] !== false])));
    await sendFilters();
  };


  // Writing History: this document's saves, newest first, with the state of its recording and the
  // mirror for the panel's foot, and the actions for its gear menu.
  // How many saves the list holds: a page more each time it is scrolled to the end.
  let historyShown = SAVES_PAGE;
  /** Show Only Labelled Saves (the gear menu), kept for every document and the next time VS Code starts. */
  const LABELLED_KEY = "highwater.historyLabelledOnly";
  const sendHistory = async () => {
    const labelledOnly = context.globalState.get<boolean>(LABELLED_KEY, false);
    const k = bundle() ?? plain();
    const name = k ? basename(k) : "";
    const config = vscode.workspace.getConfiguration("highwater");
    const remote = !!config.get<string>("historyRemote", "").trim();
    const mirror = historyApi?.mirror();
    const { state, commits, more } = historyApi && k ? await historyApi.saves(k, historyShown, labelledOnly).catch(() => ({ state: "none" as const, commits: [], more: false })) : { state: "none" as const, commits: [], more: false };
    const off = !config.get<boolean>("writingHistory", true);
    const note = !k
      ? "Save the document to start its writing history."
      : off
        ? "The writing history is off (highwater.writingHistory)."
        : commits.length
          ? ""
          : labelledOnly && state !== "none"
            ? "No labelled saves. To label one, select it and click Label…, or choose Label Current Version… in this menu."
            : state === "paused"
            ? "The writing history is off for this document."
            : "No saves yet: the history starts with the next save.";
    const saves = commits.map((c) => ({ hash: c.hash, at: c.date.getTime(), ...parseSave(c.message), ...(c.label ? { label: c.label } : {}) }));
    // EJ (2026-11-18): the mirror's set-up and sign-in and the folder's location are in Settings → Backup.
    const menu: { label: string; command: string; sep?: boolean }[] = [
      ...(remote ? [{ label: "Sync Writing History Now", command: "highwater.pushHistoryNow" }] : []),
      ...(k ? [{ label: "Connect to a Work's History…", command: "highwater.connectToWork" }] : []),
      { label: "Reveal Writing History Folder", command: "highwater.openHistoryFolder" },
      ...(k && !off ? [{ label: "Label Current Version…", command: "highwater.labelCurrentVersion", sep: true }] : []),
      // A pair, as the editor's on/off items are (EJ).
      ...(k && !off ? [labelledOnly ? { label: "Show All Saves", command: LABELLED_ALL } : { label: "Show Only Labelled Saves", command: LABELLED_ONLY }] : []),
      ...(k && !off ? [{ label: state === "paused" ? "Enable History for This Document" : "Disable History for This Document", command: "highwater.toggleDocumentHistory", sep: true }] : []),
      { label: "Manage Writing History…", command: "highwater.manageWritingHistory", sep: !(k && !off) },
    ];
    post({
      type: "history",
      title: name,
      note,
      saves,
      more,
      labelledOnly,
      state: off ? "off" : state,
      document: !!k,
      mirror: remote && mirror ? { at: mirror.at?.getTime() ?? null, error: mirror.error, signIn: mirror.signIn, busy: mirror.busy } : null,
      menu,
    });
  };
  // Works: every work in the writing history (works-host.ts).
  const works = worksHost(post);
  /** Compare: the save's text to the page, which marks what changed since (compare.ts). */
  const compareInPage = async (hash: string, at?: Date) => {
    const k = bundle() ?? plain();
    if (!k || !historyApi) return;
    try {
      const save = await historyApi.save(k, hash);
      const when = at ?? save?.date ?? new Date();
      post({ type: "compare", hash, at: when.getTime(), base: pageForm(await historyApi.saveText(hash)), ...(save?.label ? { label: save.label } : {}) });
    } catch (e) {
      void vscode.window.showErrorMessage(`Could not read that save: ${(e as Error).message}`);
    }
  };
  const historyChanged = debounce(200, () => void sendHistory());
  let historyWatch: vscode.Disposable | undefined;

  const subscriptions: vscode.Disposable[] = [
    { dispose: () => historyWatch?.dispose() },
    works,
    // The Scratchpad changed elsewhere (another window on the same file, a restored save).
    plainExtras().onDidChangeFile((events) => {
      const p = plain();
      if (p && events.some((e) => e.uri.fsPath.endsWith("scratchpad.txt"))) void sendScratchpad();
    }),
    {
      dispose: store().onExternalChange((b, entries) => {
        if (b !== bundle()) return;
        if (entries.includes("scratchpad.txt")) void sendScratchpad();
        void sendBin();
        void sendAssets();
      }),
    },
    // This extension's own writes: a Bin item cut or saved in its tab, a Revert, an image added in VS Code's sidebar.
    {
      dispose: store().onDidWrite((b, entries) => {
        if (b !== bundle()) return;
        if (entries.some((e) => e.startsWith("bin/"))) void sendBin();
        if (entries.some((e) => e.startsWith("assets/"))) void sendAssets();
      }),
    },
    plainExtras().onDidChange((p) => {
      if (p !== plain()) return;
      void sendBin();
      void sendAssets();
    }),
  ];

  return {
    compare: (hash, at) => void compareInPage(hash, at),
    handle(msg) {
      if (msg.type === "sidebarState") void context.globalState.update(STATE_KEY, msg.state);
      else if (msg.type === "scratchpadSave" && typeof msg.text === "string") {
        void saveScratchpad(msg.text).catch((e: unknown) => void vscode.window.showErrorMessage(`Could not save the Scratchpad: ${(e as Error).message}`));
      } else if (msg.type === "scratchpadExport" && typeof msg.text === "string") {
        // Highland: "Export Scratchpad contents to a new document": an untitled one in the same language.
        void vscode.workspace.openTextDocument({ content: msg.text, language: document().languageId }).then((d) => vscode.window.showTextDocument(d, { preview: false }));
      } else if (msg.type === "navFiltersSet" && msg.filters && typeof msg.filters === "object") void setFilters(msg.filters as NavigatorFilters);
      else if (msg.type === "binEdit" && typeof msg.index === "number" && typeof msg.text === "string") {
        const index = msg.index as number;
        const text = msg.text as string;
        binTask((o) => extrasApi!.bin.edit(o, index, text));
      } else if (msg.type === "binOp" && msg.op && typeof msg.op === "object") {
        // A Bin change from the page, done or undone there (see webview.ts): add, remove or move.
        const op = msg.op as { kind: string; index?: number; text?: string; from?: number; to?: number };
        binTask(async (o) => {
          // A plain file's first Bin item: the one-time note on where it is kept; declined, the page undoes it.
          if (op.kind === "add" && !(await extrasApi!.of(o).confirm())) {
            post({ type: "binRefused" });
            return;
          }
          await extrasApi!.bin.change(o, (items) => {
            const next = [...items];
            if (op.kind === "add" && typeof op.text === "string") next.splice(Math.min(op.index ?? next.length, next.length), 0, op.text);
            else if (op.kind === "remove" && typeof op.text === "string") {
              // The item at that place, or else the first one with that text (the Bin changed meanwhile).
              const at = next[op.index ?? -1] === op.text ? op.index! : next.indexOf(op.text);
              if (at >= 0) next.splice(at, 1);
            } else if (op.kind === "move" && typeof op.from === "number" && typeof op.to === "number" && op.from < next.length) {
              const [item] = next.splice(op.from, 1);
              next.splice(Math.min(op.to, next.length), 0, item!);
            }
            return next;
          });
        });
      } else if (msg.type === "binExport") {
        // Highland's "Export Bin contents to a new document": a new plain-text document with every item, in
        // order, a blank line, "---" and a blank line between; the Bin keeps its items.
        const o = owner();
        if (o && extrasApi)
          void extrasApi.bin.items(o).then((items) => vscode.workspace.openTextDocument({ content: items.map((i) => i.text).join("\n\n---\n\n"), language: "plaintext" }).then((d) => vscode.window.showTextDocument(d, { preview: false })));
      } else if (msg.type === "assetsAdd") assetTask((o) => extrasApi!.assets.add(o));
      else if (msg.type === "assetsImport" && Array.isArray(msg.files)) {
        const files = (msg.files as { name: unknown; data: unknown }[]).filter((f): f is { name: string; data: Uint8Array } => typeof f.name === "string" && f.data instanceof Uint8Array);
        assetTask((o) => extrasApi!.assets.importFiles(o, files));
      } else if (msg.type === "assetDelete" && typeof msg.name === "string") {
        const item = assetItems.find((a) => a.name === msg.name);
        if (item) assetTask(() => extrasApi!.assets.remove(item));
      } else if (msg.type === "assetOpen" && typeof msg.name === "string") {
        const item = assetItems.find((a) => a.name === msg.name);
        if (item) void vscode.commands.executeCommand("highwater.assets.open", item);
      }
      else if (msg.type === "historyCompare" && typeof msg.hash === "string") void compareInPage(msg.hash);
      else if (msg.type === "historyOlder") {
        historyShown += SAVES_PAGE;
        void sendHistory();
      } else if (msg.type === "historyRevert" && typeof msg.hash === "string") {
        const k = bundle() ?? plain();
        // Reverted (not cancelled): a comparison with that save ends, back to the text.
        if (k && historyApi) void historyApi.revert(k, msg.hash).then((done) => done && post({ type: "compareEnd" }));
      } else if (msg.type === "historyLabel" && typeof msg.hash === "string" && (typeof msg.label === "string" || msg.label === null)) {
        const k = bundle() ?? plain();
        if (k && historyApi) void historyApi.label(k, msg.hash, msg.label).then(() => sendHistory());
      } else if (msg.type === "historyCommand" && (msg.command === LABELLED_ONLY || msg.command === LABELLED_ALL)) {
        void context.globalState.update(LABELLED_KEY, msg.command === LABELLED_ONLY).then(() => sendHistory());
      } else if (msg.type === "historyCommand" && typeof msg.command === "string" && HISTORY_COMMANDS.has(msg.command)) {
        void vscode.commands.executeCommand(msg.command).then(() => sendHistory());
      } else if (!works.handle(msg)) return false;
      return true;
    },
    ready() {
      post({ type: "sidebar", state: context.globalState.get(STATE_KEY) ?? {} });
      void sendFilters();
      void sendScratchpad(true);
      void sendBin();
      void sendAssets();
      historyWatch ??= historyApi?.onDidChange(historyChanged);
      void sendHistory();
      works.ready();
    },
    dispose() {
      disposed = true;
      for (const s of subscriptions) s.dispose();
    },
  };
}
