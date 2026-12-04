import { basename } from "node:path";
import { autoSaving } from "./auto-save.ts";
import { BACKUP_DEFAULTS, mirrorSyncInterval } from "./highland-editor/backup-settings.ts";
import { workTitle } from "./work-title.ts";
import { idForm, idLineAddition, noteId } from "./extras-folder.ts";
import { formOf, type CommitInfo, type SaveKind, type SaveMeta } from "@highwater/history";
import * as vscode from "vscode";
import { ask, askText } from "./ask.ts";
import { SCHEME } from "./fs-provider.ts";
import { HistoryMirror } from "./mirror.ts";
import { BundleStore, splitBundlePath } from "./store.ts";
import { EXTRAS_SCHEME, plainExtras } from "./extras.ts";
import { Connector } from "./connect.ts";
import { focusedDocument } from "./focus.ts";
import { deletedElsewhere, revertTo, Works, type WorksHost } from "./works.ts";
import { highwaterOpener } from "./surface.ts";
import { restoreCommands } from "./history-restore.ts";
import { offerFileRename } from "./work-rename.ts";
import { historyAt, historyRoot } from "./history-location.ts";
import { historyRecords, type Instead } from "./history-records.ts";
import { historyStatus } from "./history-status.ts";
import { registerHistoryCommands } from "./history-commands.ts";
import { modeFromFileName } from "@highwater/parser";

const NOTICE_KEY = "highwater.historyNoticeShown";

/** A save, with the writer's label on it if it has one. */
export type LabelledCommit = CommitInfo & { label?: string };

/** The writing history, for the Highwater Editor's sidebar (set by registerHistory). */
export let historyApi:
  | {
      /**
       * A document's latest saves, newest first (at most `limit`: the Writing History reads them a
       * page at a time, `more` saying older ones remain), and whether its history is on, paused,
       * off, or not begun.
       */
      saves(key: string, limit: number, labelledOnly?: boolean): Promise<{ state: "on" | "paused" | "off" | "none"; commits: LabelledCommit[]; more: boolean }>;
      /** Labels one of a document's saves, or clears its label (null or blank); false if it isn't one of its saves. */
      label(key: string, hash: string, label: string | null): Promise<boolean>;
      /** A work's labels, by commit hash. */
      labels(branch: string): Promise<Map<string, string>>;
      /** One of a document's saves by its hash, however old, with its label; null if it isn't one of them. */
      save(key: string, hash: string): Promise<LabelledCommit | null>;
      /** True once the document holds the save's text (false if cancelled or it failed). */
      revert(key: string, hash: string): Promise<boolean>;
      /** A save's text (the script), for comparing in the page. */
      saveText(hash: string): Promise<string>;
      works: Works;
      /** The mirror's last outcome (when it last synced, its error, whether it waits for a sign-in). */
      mirror(): { at: Date | null; error: string | null; signIn: boolean; busy: boolean };
      onDidChange(listener: () => void): vscode.Disposable;
    }
  | undefined;

/**
 * The writing history (M7): each save commits the script text, Bin and Scratchpad to the
 * document's branch in the history repository. Every save is recorded, ⌘S and autosaves alike (how
 * often autosaves come is the writer's choice), one at a time per document. A failed commit never
 * blocks a save.
 *
 * Here: the recording, the status bar and the events; the commands are in history-commands.ts,
 * reading what is recorded in history-records.ts, the folder in history-location.ts.
 */
export function registerHistory(context: vscode.ExtensionContext, store: BundleStore): void {
  const reasons = new Map<string, vscode.TextDocumentSaveReason>();
  const lastCommit = new Map<string, Date>();
  const failures = new Map<string, string>();

  const enabled = () => vscode.workspace.getConfiguration("highwater").get<boolean>("writingHistory", true);
  const history = () => historyAt(historyRoot());
  const extras = plainExtras();
  const focus = focusedDocument(context);

  /**
   * The file a document's history belongs to: the .highland file, or a plain .fountain/.md file
   * (also for that file's Bin items and Scratchpad).
   */
  const keyOf = (doc: vscode.TextDocument | undefined): string | null => {
    if (!doc) return null;
    if (doc.uri.scheme === SCHEME) return splitBundlePath(doc.uri.fsPath)?.bundle ?? null;
    if (doc.uri.scheme === EXTRAS_SCHEME) return extras.ownerOf(doc.uri) ?? null;
    if (doc.uri.scheme === "file" && doc.languageId.startsWith("highland-")) return doc.uri.fsPath;
    return null;
  };

  const records = historyRecords({ store, extras, history });
  const { resolve, lookup, peek, latest } = records;

  const mirror = new HistoryMirror(context, () => history());
  const connector = new Connector({
    history: () => history(),
    historyRoot,
    mirror,
    store,
    commit: (key, kind, note) => commitNow(key, kind, note),
    compare: async (key, commit) => (await highwaterOpener.open(await documentFor(key)))?.compareWith(commit.hash, commit.date),
    changed: () => void updateStatus(),
  });
  const status = historyStatus({ key: () => focus.key ?? null, enabled, connector, mirror, failures, lastCommit, latest });
  const updateStatus = status.update;
  mirror.onDidChange(() => void updateStatus());
  /** Commits in progress, per document, so a conversion can wait for them. */
  const inflight = new Map<string, Promise<void>>();
  /** Records a save, after any still being recorded for the same document (saves can come seconds apart). */
  const record = (key: string, kind: SaveKind): Promise<void> => {
    const run = (inflight.get(key) ?? Promise.resolve()).then(() => commitNow(key, kind));
    inflight.set(key, run);
    void run.finally(() => {
      if (inflight.get(key) === run) inflight.delete(key);
    });
    return run;
  };

  const linkPlainFiles = () => vscode.workspace.getConfiguration("highwater").get<boolean>("linkPlainFiles", BACKUP_DEFAULTS.linkPlainFiles);
  /**
   * The ID line for a plain file whose history already exists (a file's first save starts its
   * history, so its line comes with the next save). Read without waiting behind a mirror's sync:
   * VS Code gives a save only a moment.
   */
  async function idLineEdits(doc: vscode.TextDocument, key: string): Promise<vscode.TextEdit[]> {
    try {
      const text = doc.getText();
      const found = await history().find({ id: noteId(text), path: key, text }, { wait: false });
      if (!found || found.paused || found.copyOf || connector.undecided(key)) return [];
      return [vscode.TextEdit.insert(doc.positionAt(text.length), idLineAddition(text, found.id, idForm(key)))];
    } catch {
      return [];
    }
  }

  /** The kind of file and its name; for a work's first save, its title too (Settings → Backup). */
  async function metaOf(key: string, r: { id: string; files: { scriptName: string; script: string } }): Promise<SaveMeta> {
    const meta: SaveMeta = { form: formOf(key), file: basename(key) };
    if ((await history().log(r.id, 1)).length) return meta;
    const c = vscode.workspace.getConfiguration("highwater");
    const sources = { titlePage: c.get<boolean>("titleFromTitlePage", BACKUP_DEFAULTS.titleFromTitlePage), heading: c.get<boolean>("titleFromHeading", BACKUP_DEFAULTS.titleFromHeading) };
    return { ...meta, title: workTitle(r.files.script, r.files.scriptName, basename(key), sources) };
  }

  async function commitNow(key: string, kind: SaveKind, note?: string): Promise<void> {
    try {
      // A file this computer has no history for may belong to a work in the catalog: ask first.
      if (kind !== "convert" && kind !== "restore" && kind !== "connect") await connector.check(key);
      if (connector.undecided(key)) return; // its saves wait for the writer's choice
      const next = kind === "save" || kind === "autosave" || kind === "close" ? connector.takeNext(key) : undefined;
      const r = await resolve(key);
      if (r.paused) return;
      const c = await history().commit(r.id, r.files, next?.kind ?? kind, new Date(), next?.note ?? note, await metaOf(key, r));
      if (!key.toLowerCase().endsWith(".highland")) await extras.recorded(key, c?.hash ?? null);
      failures.delete(key);
      if (c) {
        lastCommit.set(key, c.date);
        // The catalog goes to main with the next push; with no mirror, now.
        if (mirror.url) mirror.afterSave();
        else await history().flushCatalog();
      }
      void showNotice();
      view.refresh();
      works.refresh();
    } catch (error) {
      failures.set(key, (error as Error).message);
    }
    void updateStatus();
  }

  /**
   * Keeps a version that lost a conflict with another application, as a save noting why. Not for
   * a file whose saves are held (undecided) or whose history is paused: false then, so the caller
   * keeps it in the backups instead.
   */
  async function keepVersion(key: string, note: string, instead?: Instead): Promise<boolean> {
    if (connector.undecided(key)) return false;
    try {
      const r = await resolve(key, instead);
      if (r.paused) return false;
      const c = await history().commit(r.id, r.files, "save", new Date(), note, await metaOf(key, r));
      if (c) {
        lastCommit.set(key, c.date);
        if (mirror.url) mirror.afterSave();
        else await history().flushCatalog();
      }
      view.refresh();
      return true; // recorded now, or identical to the last save (kept already)
    } catch (error) {
      failures.set(key, (error as Error).message);
      return false;
    }
  }

  /** Before a conversion: the file's last save is in the history, and nothing is still being recorded. */
  async function settle(key: string): Promise<void> {
    if (!enabled()) return;
    await record(key, "save");
    await history().idle();
  }
  /** Once ever: say that history is being kept, and where, with the ways to change that. */
  async function showNotice(): Promise<void> {
    if (context.globalState.get<boolean>(NOTICE_KEY)) return;
    await context.globalState.update(NOTICE_KEY, true);
    const choice = await ask(
      "info",
      `Highwater Too keeps a writing history of your scripts: each save is recorded in a git repository, one branch per script, in ${historyRoot()}. It stays on this computer.`,
      {},
      "Show History",
      "Change Location…",
      "Turn Off",
    );
    if (choice === "Show History") await vscode.commands.executeCommand("highwater.showHistory");
    else if (choice === "Change Location…") await vscode.commands.executeCommand("highwater.changeHistoryLocation");
    else if (choice === "Turn Off") await vscode.workspace.getConfiguration("highwater").update("writingHistory", false, vscode.ConfigurationTarget.Global);
  }

  /**
   * A document came into focus (or was in focus when the writing history started: VS Code starts
   * the extension for the file being opened, before anything here listens).
   */
  function focused(): void {
    void updateStatus();
    view.refresh();
    const key = focus.key;
    if (!key || !enabled()) return;
    // A file this computer has no history for: look it up in the catalog (asked once); one that
    // is an older save of its work: offer the latest.
    void connector
      .check(key)
      .then(() => connector.offerLatest(key))
      .then(async () => {
        // A rename on another computer that gave the file a new name: offered here once.
        const found = await lookup(key).catch(() => null);
        if (found && !found.paused && !found.copyOf) await offerFileRename(worksHost, key, found.id);
      })
      .catch(() => {})
      .then(() => view.refresh());
    // Opening a document: bring in other computers' saves, at most once a minute.
    if (mirror.url && mirror.mode !== "manual" && Date.now() - mirror.lastPull > 60_000) void pulled(mirror.pull());
  }

  // The saves changed (the Highwater Editor's Writing History panel listens).
  const changedSaves = new vscode.EventEmitter<void>();
  const view = { refresh: () => changedSaves.fire() };
  /** The document a save belongs to (opened if need be). */
  const documentFor = async (key: string): Promise<vscode.TextDocument> =>
    vscode.workspace.textDocuments.find((d) => keyOf(d) === key && !(d.uri.scheme === SCHEME && splitBundlePath(d.uri.fsPath)?.entry) && d.uri.scheme !== EXTRAS_SCHEME) ??
    vscode.workspace.openTextDocument(key.toLowerCase().endsWith(".highland") ? vscode.Uri.file(key).with({ scheme: SCHEME }) : vscode.Uri.file(key));

  // The Works panel: every work in the catalog, and what can be done with each.
  const askedJoins = new Set<string>();
  const worksHost: WorksHost = {
    history: () => history(),
    mirror,
    connector,
    store,
    openFile: (path) => openFile(path),
    restoreWork: (w) => restoreWork(w),
    settle: (key) => settle(key),
    record: async (key, kind, note) => {
      await inflight.get(key);
      await commitNow(key, kind, note);
    },
    changed: () => {
      view.refresh();
      works.refresh();
      void updateStatus();
    },
  };
  const works = new Works(worksHost);
  // Open Work, Connect, Restore and what follows a pull (history-restore.ts).
  const { openWork, connectToWork, restoreWork, openFile, pulled } = restoreCommands({ history, historyRoot, enabled, mirror, connector, store, extras, focus, settle, lookup, commitNow, updateStatus, view, works, worksHost, askedJoins });
  // For the Highwater Editor's sidebar (sidebar-host.ts): the same history, for one document.
  historyApi = {
    async saves(key, limit, labelledOnly = false) {
      if (!enabled()) return { state: "off", commits: [], more: false };
      const r = await peek(key).catch(() => null);
      const state = !r ? "none" : r.paused ? "paused" : "on";
      if (!r) return { state, commits: [], more: false };
      const labels = await history().labels(r.branch, { wait: false });
      const withLabel = (c: CommitInfo): LabelledCommit => (labels.has(c.hash) ? { ...c, label: labels.get(c.hash)! } : c);
      if (labelledOnly) {
        // Only the labelled saves, all of them: there are few, wherever they are in the history.
        const found = await Promise.all([...labels.keys()].map((hash) => history().save(r.id, hash)));
        const commits = found.filter((c): c is CommitInfo => c !== null).sort((a, b) => b.date.getTime() - a.date.getTime());
        return { state, commits: commits.map(withLabel), more: false };
      }
      // One more than asked for says whether older saves remain.
      const commits = await history().log(r.id, limit + 1);
      return { state, commits: commits.slice(0, limit).map(withLabel), more: commits.length > limit };
    },
    label: (key, hash, label) => labelSave(key, hash, label),
    labels: (branch) => history().labels(branch, { wait: false }),
    async save(key, hash) {
      const r = await peek(key).catch(() => null);
      const save = r ? await history().save(r.id, hash) : null;
      const label = save && (await history().labels(r!.branch, { wait: false })).get(save.hash);
      return save && label ? { ...save, label } : save;
    },
    async revert(key, hash) {
      const r = await lookup(key);
      const commit = r && (await history().save(r.id, hash));
      return commit ? revertTo(worksHost, await documentFor(key), key, commit) : false;
    },
    saveText: (hash) => history().scriptAt(hash),
    works,
    mirror: () => ({ ...mirror.state, busy: mirror.busy }),
    onDidChange: (listener) => {
      const a = changedSaves.event(listener);
      const b = works.onDidChange(listener);
      const c = mirror.onDidChange(listener);
      const d = vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("highwater") && listener());
      return { dispose: () => (a.dispose(), b.dispose(), c.dispose(), d.dispose()) };
    },
  };
  /**
   * Labels a save, or clears its label: kept in the catalog, which goes to main with the next push
   * (with no mirror, now), as a save's does. False if it isn't one of the document's saves.
   */
  async function labelSave(key: string, hash: string, label: string | null): Promise<boolean> {
    if (!enabled()) return false;
    const r = await lookup(key);
    if (!r || !(await history().label(r.id, hash, label))) return false;
    if (mirror.url) mirror.afterSave();
    else await history().flushCatalog();
    view.refresh();
    works.refresh();
    return true;
  }

  /** Label Current Version…: saves any changes first, then labels the latest save (the version just sent off, say). */
  async function labelCurrentVersion(): Promise<void> {
    const key = focus.key ?? null;
    if (!key) return void vscode.window.showInformationMessage("Open a document to label its current version.");
    if (!enabled()) return void vscode.window.showInformationMessage("Turn the writing history on to label saves.");
    if (connector.undecided(key)) return void vscode.window.showWarningMessage(`First choose how ${basename(key)} continues: click Choose in the status bar.`);
    const found = await lookup(key);
    if (found?.paused) return void vscode.window.showInformationMessage(`The writing history is off for ${basename(key)}, so its current version isn't recorded to label.`);
    const doc = await documentFor(key);
    if (doc.isDirty && !(await doc.save())) return void vscode.window.showErrorMessage(`${basename(key)} could not be saved, so its current version was not labelled.`);
    await settle(key);
    const r = await lookup(key);
    const latest = r ? (await history().log(r.id, 1))[0] : undefined;
    if (!r || !latest) return void vscode.window.showInformationMessage(`${basename(key)} has no saves to label yet.`);
    const current = (await history().labels(r.branch)).get(latest.hash);
    const label = await askText({ title: "Label Current Version", prompt: `A label for the save of ${latest.date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} (empty to remove it)`, placeHolder: "For example: Sent to agent", value: current ?? "" });
    if (label === undefined) return;
    await labelSave(key, latest.hash, label.trim() ? label : null);
  }
  context.subscriptions.push(vscode.commands.registerCommand("highwater.labelCurrentVersion", () => labelCurrentVersion()));

  // Works another computer deleted, removed here whenever main comes in (pull, push or fetch).
  context.subscriptions.push(mirror.onDidRemoveDeleted((removed) => void deletedElsewhere(worksHost, removed)));

  context.subscriptions.push(
    status.item,
    changedSaves,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("highwater.historyFolder") || e.affectsConfiguration("highwater.writingHistory")) {
        // One History per folder, kept: a second one for the same folder would race the first.
        extras.forget();
        view.refresh();
        void updateStatus();
      }
    }),
    focus.onDidChange(() => focused()),
    vscode.workspace.onWillSaveTextDocument((e) => {
      const key = keyOf(e.document);
      if (!key) return;
      reasons.set(e.document.uri.toString(), e.reason);
      // Settings → Backup's Link plain files: the save puts the ID line at the end if it's missing.
      if (enabled() && linkPlainFiles() && e.document.uri.scheme === "file" && modeFromFileName(key) !== "plain" && !noteId(e.document.getText())) e.waitUntil(idLineEdits(e.document, key));
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const key = keyOf(doc);
      if (!key || !enabled()) return;
      const reason = reasons.get(doc.uri.toString());
      reasons.delete(doc.uri.toString());
      const auto = autoSaving.has(doc.uri.toString()) || (reason !== undefined && reason !== vscode.TextDocumentSaveReason.Manual);
      void record(key, auto ? "autosave" : "save");
    }),
    mirror,
  );
  registerHistoryCommands(context, { enabled, history, focus, extras, mirror, connector, works, records, view, inflight, commitNow, keepVersion, settle, updateStatus, pulled, openWork, connectToWork });

  // The document already in focus (often the one whose opening started the extension).
  focused();

  // On start-up: bring in other computers' saves, then push what could not be pushed last time
  // (offline, say); and every ten minutes, pull again.
  // Settings → Backup's Sync with the mirror: after every save (other computers' saves are brought
  // in every ten minutes), every few minutes (both ways), or only when the writer clicks Sync.
  setTimeout(() => {
    if (enabled() && mirror.url && mirror.mode !== "manual") void pulled(mirror.sync());
  }, 15_000);
  let timer: NodeJS.Timeout | undefined;
  const startTimer = () => {
    clearInterval(timer);
    const mode = mirror.mode;
    if (mode === "manual") return;
    const every = mirrorSyncInterval(mode);
    timer = setInterval(() => {
      if (enabled() && mirror.url) void pulled(every === null ? mirror.pull() : mirror.sync());
    }, every ?? 10 * 60_000);
  };
  startTimer();
  context.subscriptions.push(
    { dispose: () => clearInterval(timer) },
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("highwater.mirrorSync")) startTimer();
    }),
  );
}
