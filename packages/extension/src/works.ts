import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { formOf, type CommitInfo, type History, type WorkInfo } from "@highwater/history";
import * as vscode from "vscode";
import { ask } from "./ask.ts";
import { MAKE_WORKS_FILE, SEPARATE, type Connector } from "./connect.ts";
import { plainExtras } from "./extras.ts";
import type { HistoryMirror } from "./mirror.ts";
import type { BundleStore } from "./store.ts";
import { renameWork } from "./work-rename.ts";

export interface WorksHost {
  history(): History;
  mirror: HistoryMirror;
  connector: Connector;
  store: BundleStore;
  openFile(path: string): Promise<void>;
  restoreWork(work: WorkInfo): Promise<void>;
  /** A save's text, read only, beside the work's file if it is here. */
  /** The history changed: refresh the panels and the status bar. */
  changed(): void;
  /** Waits until the document's latest save is in its history. */
  settle(key: string): Promise<void>;
  /** Records the document as it is now, as this kind of save (one that is recorded even unchanged). */
  record(key: string, kind: "revert", note: string): Promise<void>;
}

export type WorkNode = Node;

type Node = { kind: "work"; work: WorkInfo; here: string | undefined } | { kind: "save"; work: WorkInfo; here: string | undefined; commit: CommitInfo };

/**
 * The works for the Highwater Editor's Works panel (Writing history 2): every work in the catalog, newest save first, and for works
 * on this computer their saves. From here a work is opened, restored, removed from this computer,
 * or its history deleted.
 */
export class Works {
  readonly #changed = new vscode.EventEmitter<void>();
  /** The catalog or a work's saves changed. */
  readonly onDidChange = this.#changed.event;
  readonly #host: WorksHost;

  constructor(host: WorksHost) {
    this.#host = host;
  }

  refresh(): void {
    this.#changed.fire();
  }

  /** Every work in the writing history. */
  async list(): Promise<Node[]> {
    const works = await this.#host.history().works({ wait: false }).catch(() => []);
    return works.map((work) => ({ kind: "work", work, here: work.paths.slice().reverse().find((p) => existsSync(p)) }));
  }

  /** A work's latest saves, newest first, at most `limit` (the Works panel reads them a page at a time), and whether older ones remain. */
  async savesOf(node: Node, limit: number): Promise<{ saves: Node[]; more: boolean }> {
    if (node.kind === "save" || !node.work.local) return { saves: [], more: false };
    const commits = await this.#host.history().branchLog(node.work.branch, limit + 1);
    return { saves: commits.slice(0, limit).map((commit) => ({ kind: "save", work: node.work, here: node.here, commit })), more: commits.length > limit };
  }

  // -------------------------------------------------------------------------------------------

  async open(node: Node): Promise<void> {
    if (node.here) await this.#host.openFile(node.here);
    else await this.restore(node);
  }

  async restore(node: Node): Promise<void> {
    await this.#host.restoreWork(node.work);
    this.#host.changed();
  }

  /** Rename…: a new title (an entry in the work's history), and the file's new name if given. Why it couldn't, or null. */
  async rename(node: Node, title: string, file?: string): Promise<string | null> {
    try {
      return await renameWork(this.#host, node.work, node.here, title, file);
    } catch (error) {
      return (error as Error).message;
    } finally {
      this.#host.changed();
    }
  }

  /** Remove from This Computer: the history goes from here (sent to the mirror first), and stays there. */
  async remove(node: Node): Promise<void> {
    const w = node.work;
    const { mirror } = this.#host;
    if (!w.local || !w.id) return;
    if (!mirror.url) {
      void vscode.window.showErrorMessage(`Without a history mirror, removing ${w.title} from this computer would lose its history. Delete Writing History… removes it for good.`);
      return;
    }
    const ok = await ask(
      "warning",
      `Remove the writing history of “${w.title}” from this computer?`,
      { modal: true, detail: `It is sent to the mirror first and stays there: you can restore it, or connect its file again, later. ${node.here ? `${basename(node.here)} itself is not touched.` : ""}`.trim() },
      "Remove",
    );
    if (ok !== "Remove") return;
    if (!(await mirror.push(true))) {
      void vscode.window.showErrorMessage(`Could not send ${w.title}'s latest saves to the mirror, so its history was not removed.`);
      return;
    }
    const h = this.#host.history();
    const paths = await h.remove({ id: w.id, branch: w.branch });
    await plainExtras().removeFor(w.id);
    this.#host.connector.forget(paths);
    this.#host.changed();
    void vscode.window.showInformationMessage(`${w.title}'s writing history is no longer on this computer. It is still on the mirror.`);
  }

  /** Delete Writing History…: permanent, here or everywhere; the file stays and starts a new history. */
  async delete(node: Node): Promise<void> {
    const w = node.work;
    if (!w.id) return;
    const h = this.#host.history();
    const { mirror } = this.#host;
    const count = w.local ? (await h.branchLog(w.branch, 100_000)).length : 0;
    const saves = count ? `All ${count.toLocaleString()} saves` : "Its saves";
    const first = await ask(
      "warning",
      `Delete the writing history of “${w.title}”?`,
      {
        modal: true,
        detail: `${saves} will be deleted permanently. This cannot be undone.\n\nThe file itself is not deleted. If you keep working on it, that is the beginning of a new history.`,
      },
      "Delete History",
    );
    if (first !== "Delete History") return;
    let everywhere = true;
    if (mirror.url) {
      const where = await ask(
        "warning",
        "Delete everywhere?",
        {
          modal: true,
          detail:
            "Delete Everywhere removes it from the mirror and from every computer linked to it, when each next syncs.\n\nOnly on This Computer deletes it here; the mirror and your other computers keep their copies, and this computer will not fetch it back.",
        },
        "Delete Everywhere",
        "Only on This Computer",
      );
      if (!where) return;
      everywhere = where === "Delete Everywhere";
    }
    // A plain file keeps its Bin, Scratchpad and settings for its new history.
    for (const p of w.paths) if (formOf(p) !== "highland") await plainExtras().keepForNewHistory(p, w.id);
    let paths: string[];
    if (everywhere) {
      paths = (await h.deleteWork({ id: w.id, branch: w.branch })).paths;
      if (mirror.url) {
        await mirror.deleteRemote(w.branch);
        await mirror.push(true);
      }
    } else if (w.local) paths = await h.remove({ id: w.id, branch: w.branch }, { exclude: true });
    else {
      await h.exclude({ id: w.id, branch: w.branch });
      paths = [];
    }
    this.#host.connector.forget(paths.length ? paths : w.paths);
    this.#host.changed();
    void vscode.window.showInformationMessage(`The writing history of ${w.title} was deleted${everywhere && mirror.url ? " everywhere" : mirror.url ? " on this computer" : ""}.`);
  }
}

/**
 * Works another computer deleted, just removed here by a pull, push or fetch: their plain files
 * keep their Bin and Scratchpad for a new history, and their files are looked at afresh.
 */
export async function deletedElsewhere(host: WorksHost, removed: { id: string; paths: string[] }[]): Promise<void> {
  for (const r of removed) {
    for (const p of r.paths) if (formOf(p) !== "highland") await plainExtras().keepForNewHistory(p, r.id);
    host.connector.forget(r.paths);
    if (r.paths.length) void vscode.window.showInformationMessage(`The writing history of ${basename(r.paths.at(-1)!)} was deleted on another computer. The file is untouched; if you keep working on it, it starts a new history.`);
  }
  host.changed();
}

/** After main came in: local works that began as a copy of another work's save are offered to join it. */
export async function afterPull(host: WorksHost, asked: Set<string>): Promise<void> {
  const h = host.history();
  if (!host.mirror.url) return;
  const works = await h.works();
  for (const c of await h.copyCandidates()) {
    const pair = `${c.branch}|${c.other.branch}`;
    if (asked.has(pair)) continue;
    asked.add(pair);
    const mine = works.find((w) => w.branch === c.branch);
    const path = mine?.paths.at(-1);
    if (!path) continue;
    const name = basename(path);
    const sameForm = !c.other.form || c.other.form === formOf(path);
    const title = c.other.title;
    // Worded as the recognition questions are (EJ, 2026-11-20): what happens to the file.
    const join = sameForm ? `Add to “${title}”` : MAKE_WORKS_FILE;
    const separate = SEPARATE;
    const kind = (form: string) => (form === "highland" ? "a .highland file" : `a .${form} file`);
    const choice = await ask(
      "warning",
      `${name} began as a copy of “${title}”, saved on another computer.`,
      {
        modal: true,
        detail: sameForm
          ? `${join}: this file joins that work, and its saves on this computer are added to the work's history. Nothing is lost.\n\n${SEPARATE}: this file keeps a writing history of its own.`
          : `“${title}” is kept as ${kind(c.other.form!)}, and ${name} is ${kind(formOf(path))}.\n\n${MAKE_WORKS_FILE}: “${title}” carries on in ${name} from now on, with this file's saves added to its history. Nothing is lost.\n\n${SEPARATE}: this file keeps a writing history of its own.`,
      },
      join,
      separate,
    );
    if (!choice) continue;
    if (choice === separate) {
      await h.notJoin(c.branch, c.other.branch);
      continue;
    }
    if (!(await host.mirror.fetchWork(c.other.branch))) continue;
    const id = await h.join(c.id, c.other, { form: formOf(path), file: name });
    // The work's ID moves with it: into .highland files, and a plain file's Bin and Scratchpad.
    for (const p of mine?.paths ?? []) {
      if (formOf(p) === "highland" && existsSync(p)) {
        await host.store.update(p, (b) => {
          b.setInfo({ ...b.info, highwaterToo: { ...((b.info.highwaterToo as object | undefined) ?? {}), documentId: id } });
          return ["info.json"];
        });
      }
    }
    await plainExtras().moveTo(c.id, id);
    host.connector.forget(mine?.paths ?? []);
    await host.mirror.push();
    host.changed();
  }
}

/**
 * Revert to This Save: the save's text, Bin and Scratchpad go back into the document, which is
 * saved at once, so the revert is recorded straight away (EJ, 0.6.16) and later edits are ordinary
 * saves. Unsaved changes are first saved (recorded), left out, or the revert is cancelled.
 * True once the document holds the save's text (false if cancelled or it failed).
 */
export async function revertTo(host: WorksHost, doc: vscode.TextDocument, key: string, commit: CommitInfo): Promise<boolean> {
  const h = host.history();
  const files = await h.filesAt(commit.hash);
  const when = commit.date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const note = `to the save of ${when}`;
  if (doc.isDirty) {
    const choice = await ask(
      "warning",
      `${basename(key)} has unsaved changes.`,
      {
        modal: true,
        detail: `Reverting to the save of ${when} replaces them. Save them first to keep them in the writing history, or revert without saving to leave them out.`,
      },
      "Save and Revert",
      "Revert Without Saving",
    );
    if (!choice) return false;
    if (choice === "Save and Revert") {
      if (!(await doc.save())) {
        void vscode.window.showErrorMessage(`${basename(key)} could not be saved, so it was not reverted.`);
        return false;
      }
      await host.settle(key);
    }
  } else {
    const ok = await ask(
      "warning",
      `Revert to the save of ${when}?`,
      { modal: true, detail: "Its text, Bin and Scratchpad replace the document's, and the document is saved." },
      "Revert",
    );
    if (ok !== "Revert") return false;
  }
  if (key.toLowerCase().endsWith(".highland")) {
    await host.store.update(key, (b) => {
      b.setBinItems(files.bin ?? []);
      if (files.scratchpad !== undefined) b.scratchpad = files.scratchpad;
      return b.paths.filter((p) => p.startsWith("bin/") || p === "scratchpad.txt");
    });
  } else {
    const folder = await plainExtras().folder(key, true);
    if (folder) {
      await folder.setBinItems(files.bin ?? []);
      if (files.scratchpad !== undefined) {
        await folder.ensureScratchpad();
        await writeFile(folder.scratchpadPath, files.scratchpad);
      }
      plainExtras().changed(key);
    }
  }
  if (doc.getText() !== files.script) {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), files.script);
    if (!(await vscode.workspace.applyEdit(edit))) {
      void vscode.window.showErrorMessage(`${basename(key)} could not be changed, so it was not reverted.`);
      return false;
    }
  }
  // The save that follows is recorded as the revert (or, with nothing to save, the revert alone).
  host.connector.setNext(key, { kind: "revert", note });
  if (doc.isDirty) {
    if (!(await doc.save())) {
      host.connector.takeNext(key);
      void vscode.window.showErrorMessage(`${basename(key)} could not be saved. Its text is the earlier save's, but the revert is not in the writing history until you save.`);
      return true;
    }
    await host.settle(key);
  } else {
    host.connector.takeNext(key);
    await host.record(key, "revert", note);
  }
  host.changed();
  return true;
}
