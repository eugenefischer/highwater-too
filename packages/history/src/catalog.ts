import type { Form } from "./history.ts";

/**
 * The catalog on `main`: what every computer may know about every work without holding its
 * writing. One folder per work, so two computers changing it at once rarely touch the same files,
 * and fixed rules for when they do, so merging never needs a person:
 *
 *   works/<name>-<id8>/info.json   ID, branch, title (and when it was set), form, file name, last save, latest text hash
 *   works/<name>-<id8>/texts       the text hash of every save, one per line, sorted (union on merge)
 *   works/<name>-<id8>/labels.json the writer's labels on saves, by commit (per save, the later label wins)
 *   deleted/<name>-<id8>.json      a deletion record (union on merge; removes the work's folder)
 *   README.md                      written from the catalog, never merged as text
 */
export interface CatalogInfo {
  id: string;
  branch: string;
  title: string;
  /**
   * ISO time the title was set: the work's first save, or its latest rename. The title with the
   * later time wins whatever the other fields do (an ordinary save made on a computer that has not
   * heard of a rename yet keeps the rename's title). Absent on works recorded before titles were
   * kept (their title is the branch's name).
   */
  titleAt?: string;
  form: Form | null;
  file: string | null;
  /** ISO time of the latest save. */
  lastSave: string | null;
  /** The text hash of the latest save. */
  latestText: string | null;
}

export interface CatalogEntry extends CatalogInfo {
  texts: string[];
  /** Labels on its saves, by commit hash, cleared ones included (see SaveLabel). */
  labels: SaveLabels;
}

/**
 * The writer's label on one save (EJ, 2026-12-05: "Sent to agent", "Draft 2"). A save is a commit,
 * which never changes, so its label is kept here. A cleared label stays, as null, so the clearing
 * reaches other computers instead of being brought back by their copy.
 */
export interface SaveLabel {
  label: string | null;
  /** ISO time the label was set or cleared: the later one wins, on every computer. */
  at: string;
  /** ISO time of the save, for lists that don't hold the work's saves (the README). */
  saved: string;
}

export type SaveLabels = Record<string, SaveLabel>;

/** Of two labels on one save, the one set later; the same one on every computer when both say the same time. */
export function laterLabel(a: SaveLabel, b: SaveLabel): SaveLabel {
  if (a.at !== b.at) return b.at > a.at ? b : a;
  return JSON.stringify(b) > JSON.stringify(a) ? b : a;
}

/** The labels still set (not cleared), newest save first. */
export function liveLabels(labels: SaveLabels): { hash: string; label: string; saved: string }[] {
  return Object.entries(labels)
    .flatMap(([hash, l]) => (l.label ? [{ hash, label: l.label, saved: l.saved }] : []))
    .sort((a, b) => (a.saved < b.saved ? 1 : a.saved > b.saved ? -1 : a.hash.localeCompare(b.hash)));
}

/** Two sets of labels as one: per save, the later label. Written with its keys in order, so two computers write the same file. */
function mergeLabels(a: SaveLabels, b: SaveLabels): SaveLabels {
  const out: SaveLabels = {};
  for (const hash of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[hash];
    const y = b[hash];
    out[hash] = x && y ? laterLabel(x, y) : (x ?? y)!;
  }
  return out;
}

/** Sets labels on a work's saves (not on a deleted work: its folder is gone for good). */
export function addLabels(files: MainFiles, branch: string, labels: SaveLabels): void {
  const slug = slugOf(branch);
  if (files.has(`deleted/${slug}.json`) || !Object.keys(labels).length) return;
  const path = `works/${slug}/labels.json`;
  files.set(path, stringify(mergeLabels(parse<SaveLabels>(files.get(path) ?? "") ?? {}, labels)));
}

export interface DeletedEntry {
  id: string;
  branch: string;
  deleted: string;
}

/** main's files, by path, as text. */
export type MainFiles = Map<string, string>;

export const slugOf = (branch: string): string => branch.replace(/^works\//, "");

export function readCatalog(files: MainFiles): { works: CatalogEntry[]; deleted: DeletedEntry[] } {
  const works: CatalogEntry[] = [];
  const deleted: DeletedEntry[] = [];
  for (const [path, text] of files) {
    let m = /^works\/([^/]+)\/info\.json$/.exec(path);
    if (m) {
      const info = parse<CatalogInfo>(text);
      if (!info?.id || !info.branch) continue;
      works.push({ ...info, texts: lines(files.get(`works/${m[1]}/texts`) ?? ""), labels: parse<SaveLabels>(files.get(`works/${m[1]}/labels.json`) ?? "") ?? {} });
      continue;
    }
    m = /^deleted\/([^/]+)\.json$/.exec(path);
    if (m) {
      const d = parse<DeletedEntry>(text);
      if (d?.branch) deleted.push(d);
    }
  }
  const gone = new Set(deleted.map((d) => d.branch));
  return { works: works.filter((w) => !gone.has(w.branch)), deleted };
}

/**
 * `base` with the title of whichever of `a` and `b` was set later (`a`'s when neither says, or
 * both say the same time).
 */
export function withTitle<T extends CatalogInfo>(base: T, a: CatalogInfo, b: CatalogInfo): T {
  const from = (b.titleAt ?? "") > (a.titleAt ?? "") ? b : a;
  const out: T = { ...base, title: from.title };
  if (from.titleAt) out.titleAt = from.titleAt;
  else delete out.titleAt;
  return out;
}

/** Adds a save to a work's entry (or creates it). */
export function addSave(files: MainFiles, info: CatalogInfo, textHash: string): void {
  const slug = slugOf(info.branch);
  const old = parse<CatalogInfo>(files.get(`works/${slug}/info.json`) ?? "");
  const newer = !old?.lastSave || !info.lastSave || info.lastSave >= old.lastSave;
  const chosen = newer ? info : old!;
  // An ordinary save carries no title time: the title already recorded stays.
  files.set(`works/${slug}/info.json`, stringify(old ? withTitle(chosen, old, info) : chosen));
  files.set(`works/${slug}/texts`, joinLines([...lines(files.get(`works/${slug}/texts`) ?? ""), textHash]));
}

/** Records a deletion: the work's folder goes, the record stays. */
export function addDeletion(files: MainFiles, entry: DeletedEntry): void {
  const slug = slugOf(entry.branch);
  files.set(`deleted/${slug}.json`, stringify(entry));
  for (const p of [...files.keys()]) if (p.startsWith(`works/${slug}/`)) files.delete(p);
}

/** Merges two computers' main files by the catalog's rules (the README is left to the caller). */
export function mergeMain(mine: MainFiles, theirs: MainFiles): MainFiles {
  const out: MainFiles = new Map(mine);
  for (const [path, text] of theirs) {
    const here = out.get(path);
    if (here === undefined) out.set(path, text);
    else if (here === text) continue;
    else if (/^works\/[^/]+\/texts$/.test(path)) out.set(path, joinLines([...lines(here), ...lines(text)]));
    else if (/^works\/[^/]+\/labels\.json$/.test(path)) out.set(path, stringify(mergeLabels(parse<SaveLabels>(here) ?? {}, parse<SaveLabels>(text) ?? {})));
    else if (/^works\/[^/]+\/info\.json$/.test(path)) {
      const a = parse<CatalogInfo>(here);
      const b = parse<CatalogInfo>(text);
      if (!a) out.set(path, text);
      else if (b) {
        const theirsNewer = (b.lastSave ?? "") > (a.lastSave ?? "");
        const winner = theirsNewer ? b : a;
        const titled = withTitle(winner, a, b);
        // The newer entry as written, unless the other one's title is the later one.
        if (titled.title === winner.title && titled.titleAt === winner.titleAt) out.set(path, theirsNewer ? text : here);
        else out.set(path, stringify(titled));
      }
    }
    // deleted/ records are kept as either computer wrote them; anything else stays this computer's.
  }
  // A deletion record removes the work's folder.
  for (const path of [...out.keys()]) {
    const m = /^deleted\/([^/]+)\.json$/.exec(path);
    if (m) for (const p of [...out.keys()]) if (p.startsWith(`works/${m[1]}/`)) out.delete(p);
  }
  return out;
}

function lines(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean);
}

function joinLines(items: string[]): string {
  return `${[...new Set(items)].sort().join("\n")}\n`;
}

function parse<T>(text: string): T | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" ? (v as T) : null;
  } catch {
    return null;
  }
}

function stringify(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
