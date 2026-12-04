import type { HistoryMessage, HistorySave, MenuItem } from "../messages.ts";
import { $, button, dayHeading, loadOlderAtEnd, olderRow, openHelp, openMenu, shortWhen, type SidebarDeps } from "./ui.ts";
import { COMPARE_ICON, LABEL_ICON, REVERT_ICON } from "./icons.ts";
import { HISTORY_HELP } from "./help.ts";

// ---------------------------------------------------------------------------------------------
// Writing History (Highwater's, not Highland's): this document's saves, newest first, under a
// heading for each day. A click selects a save, which shows Label, Compare and Revert where its word
// change was; Escape, a click beside the saves or leaving the panel lets go of it. A save's label
// ("Sent to agent") shows under it; Label… edits it in place (Enter keeps it, Escape or clicking
// away leaves it as it was, and an empty label removes it). The gear menu can list only labelled saves. The foot says when the
// document was last saved and when the mirror last synced, beside Export and the More (⋯) menu (the rest,
// including turning the history off or on for this document).

export class HistoryPanel {
  readonly #list = $("histlist");
  readonly #note = $("histnote");
  #saves: HistorySave[] = [];
  #selected: string | null = null;
  /** The save being compared in the page, if any (outlined). */
  #compared: string | null = null;
  #menu: MenuItem[] = [];
  /** The list is read a page at a time: scrolled to its end, it asks for older saves. */
  readonly #older: { reset(more: boolean): void };
  /** The save whose label is being edited, and what has been typed (kept if the list is drawn again meanwhile). */
  #editing: { hash: string; text: string; from?: number; to?: number } | null = null;
  /** The list is being drawn again: a label box losing the focus as it goes is not the writer leaving it. */
  #redrawing = false;

  constructor(private readonly deps: SidebarDeps) {
    this.#older = loadOlderAtEnd($("histscroll"), () => deps.post({ type: "historyOlder" }));
    const run = (command: string) => deps.post({ type: "historyCommand", command });
    $("histexport").onclick = () => run("highwater.exportHistory");
    const help = $("histhelp");
    help.onclick = () => openHelp(help, HISTORY_HELP);
    const gear = $("histgear");
    gear.onclick = () => openMenu(gear, this.#menu, run);
    $("histmirror").onclick = () => {
      if ($("histmirror").classList.contains("attention")) run("highwater.signInHistoryMirror");
    };
    this.#list.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement).closest("input")) return;
      const i = this.#saves.findIndex((x) => x.hash === this.#selected);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = this.#saves[Math.max(0, Math.min(this.#saves.length - 1, i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1)))];
        if (next) this.#select(next.hash, true);
      } else if (e.key === "Escape" && this.#selected) {
        e.preventDefault();
        this.deselect();
      }
    });
    // A click in the list but not on a save lets go of the selection.
    $("histscroll").addEventListener("mousedown", (e) => {
      if (!(e.target as HTMLElement).closest(".hist-row")) this.deselect();
    });
  }

  show(msg: HistoryMessage): void {
    const editing = this.#editing;
    $("histtitle").textContent = msg.title;
    this.#note.classList.remove("sb-loading");
    this.#note.textContent = msg.note;
    this.#note.hidden = !msg.note;
    this.#saves = msg.saves;
    this.#menu = msg.menu;
    if (!this.#saves.some((x) => x.hash === this.#selected)) this.#selected = null;
    this.#foot(msg);
    const rows: HTMLElement[] = [];
    if (msg.labelledOnly && msg.saves.length) {
      // Says the list is narrowed, with the way back.
      const bar = document.createElement("div");
      bar.className = "hist-filter";
      const what = document.createElement("span");
      what.textContent = "Labelled saves only";
      const all = document.createElement("button");
      all.className = "hist-filter-all";
      all.textContent = "Show All";
      all.onclick = () => this.deps.post({ type: "historyCommand", command: "allSaves" });
      bar.append(what, all);
      rows.push(bar);
    }
    let day = "";
    for (const save of msg.saves) {
      const date = new Date(save.at);
      const heading = dayHeading(date);
      if (heading !== day) {
        day = heading;
        const h = document.createElement("div");
        h.className = "sb-day";
        h.textContent = heading;
        rows.push(h);
      }
      const row = document.createElement("div");
      row.className = "sb-row hist-row";
      row.dataset.hash = save.hash;
      row.setAttribute("role", "option");
      row.dataset.tip = `${save.kind}, ${date.toLocaleString([], { dateStyle: "full", timeStyle: "short" })}${save.words ? `\n${save.words} words` : ""}`;
      const main = document.createElement("div");
      main.className = "sb-row-main";
      const time = document.createElement("span");
      time.className = "sb-row-when";
      time.textContent = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const kind = document.createElement("span");
      kind.className = "sb-row-kind";
      kind.textContent = save.kind;
      const delta = document.createElement("span");
      delta.className = "hist-delta";
      delta.textContent = save.delta;
      main.append(time, kind, delta);
      row.append(main);
      if (save.label) {
        const label = document.createElement("div");
        label.className = "hist-label";
        label.textContent = save.label;
        row.append(label);
      }
      if (save.note) {
        const note = document.createElement("div");
        note.className = "sb-row-detail";
        note.textContent = save.note;
        row.append(note);
      }
      const tools = document.createElement("div");
      tools.className = "sb-row-tools";
      tools.append(
        button(save.label ? "Change Label…" : "Label…", LABEL_ICON, () => this.#editLabel(save.hash, save.label ?? "")),
        button("Compare with Now", COMPARE_ICON, () => this.#compare(save.hash)),
        button("Revert to This Save…", REVERT_ICON, () => this.deps.post({ type: "historyRevert", hash: save.hash })),
      );
      row.append(tools);
      row.addEventListener("mousedown", (e) => {
        if ((e.target as HTMLElement).closest("button, input")) return;
        this.#select(save.hash, false);
      });
      rows.push(row);
    }
    if (msg.more) rows.push(olderRow());
    this.#redrawing = true;
    this.#list.replaceChildren(...rows);
    this.#redrawing = false;
    this.#mark();
    this.#older.reset(msg.more);
    // A label being edited stays open, with what was typed, if its save is still listed.
    this.#editing = null;
    if (editing && this.#saves.some((x) => x.hash === editing.hash)) this.#editLabel(editing.hash, editing.text, editing);
  }

  /** Label…: a box in place of the save's label. Enter keeps what is typed (empty removes the label); Escape or clicking away doesn't. */
  #editLabel(hash: string, text: string, caret?: { from?: number; to?: number }): void {
    const row = this.#list.querySelector<HTMLElement>(`.hist-row[data-hash="${CSS.escape(hash)}"]`);
    if (!row) return;
    this.#select(hash, false);
    const box = document.createElement("input");
    box.type = "text";
    box.className = "hist-label-edit";
    box.value = text;
    box.maxLength = 100;
    box.placeholder = "Label, e.g. Sent to agent";
    box.setAttribute("aria-label", "Label for this save");
    const shown = row.querySelector<HTMLElement>(".hist-label");
    shown?.replaceWith(box) ?? row.querySelector(".sb-row-main")!.after(box);
    this.#editing = { hash, text };
    let done = false;
    const finish = (keep: boolean) => {
      if (done || this.#redrawing) return;
      done = true;
      this.#editing = null;
      const value = box.value.replace(/\s+/g, " ").trim();
      if (keep && value !== (this.#saves.find((x) => x.hash === hash)?.label ?? "")) {
        // Shown at once; the extension's next list confirms it.
        const save = this.#saves.find((x) => x.hash === hash);
        if (save) {
          if (value) save.label = value;
          else delete save.label;
        }
        this.deps.post({ type: "historyLabel", hash, label: value || null });
      }
      const label = this.#saves.find((x) => x.hash === hash)?.label;
      if (label) {
        const line = document.createElement("div");
        line.className = "hist-label";
        line.textContent = label;
        box.replaceWith(line);
      } else box.remove();
      this.#list.focus({ preventScroll: true });
    };
    // What is typed and where the cursor is, to open it again as it was if the list is drawn again.
    const note = () => this.#editing && Object.assign(this.#editing, { text: box.value, from: box.selectionStart ?? undefined, to: box.selectionEnd ?? undefined });
    for (const type of ["input", "keyup", "mouseup", "select"]) box.addEventListener(type, note);
    box.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    box.addEventListener("blur", () => finish(false));
    box.focus();
    if (caret?.from !== undefined) box.setSelectionRange(caret.from, caret.to ?? caret.from);
    else box.select();
    note();
  }

  /** No save selected (on leaving the panel, Escape, or a click beside the saves). */
  deselect(): void {
    if (this.#selected === null) return;
    this.#selected = null;
    this.#mark();
  }

  #select(hash: string, scroll: boolean): void {
    this.#selected = hash;
    this.#mark();
    if (scroll) this.#list.querySelector<HTMLElement>(".hist-row.selected")?.scrollIntoView({ block: "nearest" });
  }

  #mark(): void {
    for (const r of this.#list.querySelectorAll<HTMLElement>(".hist-row")) {
      const on = r.dataset.hash === this.#selected;
      r.classList.toggle("selected", on);
      r.setAttribute("aria-selected", String(on));
      r.classList.toggle("compared", r.dataset.hash === this.#compared);
    }
  }

  /** The save the page is comparing with (null when it stops): its row is outlined. */
  compared(hash: string | null): void {
    this.#compared = hash;
    this.#mark();
  }

  #compare(hash: string): void {
    this.deps.post({ type: "historyCompare", hash });
  }

  /** The status line: the last save (or that the history is off for this document), and the mirror. */
  #foot(msg: HistoryMessage): void {
    const last = msg.saves[0] ? new Date(msg.saves[0].at) : null;
    const disabled = msg.document && msg.state === "paused";
    const state = $("histstate");
    state.classList.toggle("disabled", disabled);
    state.textContent = !msg.document
      ? "Not saved yet"
      : msg.state === "off"
        ? "Writing history is off"
        : disabled
          ? "History disabled for this document"
          : last
            ? `Last save ${shortWhen(last)}`
            : "Starts with the next save";
    const mirror = $("histmirror");
    const shown = !!msg.mirror && msg.state !== "off";
    mirror.hidden = !shown;
    $("histsep").hidden = !shown || !state.textContent;
    mirror.classList.toggle("attention", !!msg.mirror?.signIn && !msg.mirror.busy);
    if (msg.mirror?.error) mirror.dataset.tip = msg.mirror.error;
    else if (msg.mirror?.signIn) mirror.dataset.tip = "Click to sign in to the history mirror";
    else delete mirror.dataset.tip;
    mirror.classList.toggle("busy", !!msg.mirror?.busy);
    mirror.textContent = !msg.mirror
      ? ""
      : msg.mirror.busy
        ? "syncing with mirror…"
        : msg.mirror.signIn
          ? "mirror needs sign-in"
          : msg.mirror.error
            ? "not mirrored yet"
            : msg.mirror.at
              ? `synced with mirror ${shortWhen(new Date(msg.mirror.at))}`
              : "not synced with mirror yet";
  }
}
