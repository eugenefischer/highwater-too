import type { HistoryMessage, HistorySave, MenuItem } from "../messages.ts";
import { $, button, dayHeading, loadOlderAtEnd, olderRow, openHelp, openMenu, shortWhen, type SidebarDeps } from "./ui.ts";
import { COMPARE_ICON, REVERT_ICON } from "./icons.ts";
import { HISTORY_HELP } from "./help.ts";

// ---------------------------------------------------------------------------------------------
// Writing History (Highwater's, not Highland's): this document's saves, newest first, under a
// heading for each day. A click selects a save, which shows Compare and Revert where its word change
// was; Escape, a click beside the saves or leaving the panel lets go of it. The foot says when the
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
    $("histtitle").textContent = msg.title;
    this.#note.classList.remove("sb-loading");
    this.#note.textContent = msg.note;
    this.#note.hidden = !msg.note;
    this.#saves = msg.saves;
    this.#menu = msg.menu;
    if (!this.#saves.some((x) => x.hash === this.#selected)) this.#selected = null;
    this.#foot(msg);
    const rows: HTMLElement[] = [];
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
      if (save.note) {
        const note = document.createElement("div");
        note.className = "sb-row-detail";
        note.textContent = save.note;
        row.append(note);
      }
      const tools = document.createElement("div");
      tools.className = "sb-row-tools";
      tools.append(
        button("Compare with Now", COMPARE_ICON, () => this.#compare(save.hash)),
        button("Revert to This Save…", REVERT_ICON, () => this.deps.post({ type: "historyRevert", hash: save.hash })),
      );
      row.append(tools);
      row.addEventListener("mousedown", (e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        this.#select(save.hash, false);
      });
      rows.push(row);
    }
    if (msg.more) rows.push(olderRow());
    this.#list.replaceChildren(...rows);
    this.#mark();
    this.#older.reset(msg.more);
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
