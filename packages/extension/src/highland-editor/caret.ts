/**
 * The caret where paragraphs wrap, by the rules in caret-rules.ts. This file reads the layout
 * (where the paragraph wraps, where spaces hang past the column's edge) and does three things:
 *
 * - replaces CodeMirror's character and line-boundary commands, whatever keys they are on (as
 *   word-moves.ts does for word commands, which land by the same rule);
 * - moves a click among the spaces hanging past the end of a line to the line's end;
 * - draws the caret itself. The browser's own caret can't show the side (it is drawn wherever the
 *   browser decides) and stops at the column's edge, so a caret after a hanging space didn't move
 *   (EJ, 2026-11-30). This one is drawn where the place and side show, past the edge if need be.
 */
import { EditorSelection, EditorState, type SelectionRange } from "@codemirror/state";
import { EditorView, RectangleMarker, ViewPlugin, layer, type Command, type KeyBinding } from "@codemirror/view";
import { cursorCharBackward, cursorCharForward, cursorCharLeft, cursorCharRight, cursorLineBoundaryBackward, cursorLineBoundaryForward, cursorLineBoundaryLeft, cursorLineBoundaryRight } from "@codemirror/commands";
import { charMove, clickLanding, landing, sideOf, type Move } from "./caret-rules.ts";

/**
 * A place where the paragraph wraps onto another line: the same place shows at the end of one line
 * and the start of the next. Not the start or end of a paragraph, only a wrap inside one.
 */
export function isWrap(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  if (pos <= line.from || pos >= line.to) return false;
  const a = view.coordsAtPos(pos, -1);
  const b = view.coordsAtPos(pos, 1);
  return !!a && !!b && b.top - a.top > view.defaultLineHeight / 2;
}

const HANGS = /[ \t]/;

/** For a place among the spaces at the end of a wrapped line, the wrap they hang before; otherwise null. */
export function hangingWrap(view: EditorView, pos: number): number | null {
  const line = view.state.doc.lineAt(pos);
  let n = pos;
  while (n < line.to && HANGS.test(view.state.sliceDoc(n, n + 1))) n++;
  if (n === pos && !(pos > line.from && HANGS.test(view.state.sliceDoc(pos - 1, pos)))) return null;
  return isWrap(view, n) ? n : null;
}

/** The right edge of the column the text is set in. */
function columnRight(view: EditorView): number {
  const r = view.contentDOM.getBoundingClientRect();
  return r.right - parseFloat(getComputedStyle(view.contentDOM).paddingRight || "0");
}

/** A caret at `pos` landed on by a move of this kind from `from`, with the side the rules give it. */
export function landAt(view: EditorView, pos: number, from: number, move: Move): SelectionRange {
  return EditorSelection.cursor(pos, landing(pos, from, move, (p) => isWrap(view, p)));
}

const ltr = (view: EditorView, pos: number) => view.textDirectionAt(pos) === 0; // Direction.LTR

function moveCarets(view: EditorView, how: (r: SelectionRange) => SelectionRange | null): boolean {
  const sel = view.state.selection;
  const next = EditorSelection.create(
    sel.ranges.map((r) => how(r) ?? r),
    sel.mainIndex,
  );
  if (next.eq(sel, true)) return false;
  view.dispatch({ selection: next, scrollIntoView: true, userEvent: "select" });
  return true;
}

/** → and ← (and their forward/backward forms): one character, landing by rules 1 and 2. */
const byChar = (forward: (view: EditorView) => boolean): Command => (view) => {
  const dir = forward(view);
  return moveCarets(view, (r) => {
    if (!r.empty) return EditorSelection.cursor(dir ? r.to : r.from);
    const target = view.moveByChar(r, dir).head;
    const c = charMove({ head: r.head, side: sideOf(r.assoc) }, target, (p) => isWrap(view, p));
    return c && EditorSelection.cursor(c.head, c.side);
  });
};

/**
 * ⌘→ and ⌘← (End and Home elsewhere): to the end or start of the line as it shows (rule 4). At its
 * end already, ⌘→ stays (CodeMirror's own went on to the end of the paragraph).
 */
const byLineBoundary = (forward: (view: EditorView) => boolean): Command => (view) => {
  const dir = forward(view);
  return moveCarets(view, (r) => {
    const start = r.empty ? r : EditorSelection.cursor(dir ? r.to : r.from, dir ? -1 : 1);
    const moved = view.moveToLineBoundary(start, dir).head;
    const end = dir; // moveToLineBoundary's forward is toward the line's end, whatever the direction of its text
    // CodeMirror's end can stop among spaces hanging past the column's edge; the line ends after them.
    const pos = end ? (hangingWrap(view, moved) ?? moved) : moved;
    return landAt(view, pos, start.head, end ? "lineEnd" : "lineStart");
  });
};

const REPLACE = new Map<Command, Command>([
  [cursorCharLeft, byChar((v) => !ltr(v, v.state.selection.main.head))],
  [cursorCharRight, byChar((v) => ltr(v, v.state.selection.main.head))],
  [cursorCharBackward, byChar(() => false)],
  [cursorCharForward, byChar(() => true)],
  [cursorLineBoundaryLeft, byLineBoundary((v) => !ltr(v, v.state.selection.main.head))],
  [cursorLineBoundaryRight, byLineBoundary((v) => ltr(v, v.state.selection.main.head))],
  [cursorLineBoundaryBackward, byLineBoundary(() => false)],
  [cursorLineBoundaryForward, byLineBoundary(() => true)],
]);

/** The key bindings with CodeMirror's character and line-boundary commands replaced by these, whatever keys they are on. */
export function withCaretRules(bindings: readonly KeyBinding[]): KeyBinding[] {
  return bindings.map((b) => (b.run && REPLACE.has(b.run) ? { ...b, run: REPLACE.get(b.run)! } : b));
}

/**
 * Rule 5: a click on the lower line at a wrap lands at its start; a click past the end of the upper
 * line lands at its end, after the spaces hanging there. CodeMirror decides the place; the side, and
 * a place among spaces drawn past the edge, depend on where the pointer was.
 */
function clickRule(getView: () => EditorView | null, pointer: () => { x: number; y: number } | null) {
  return EditorState.transactionFilter.of((tr) => {
    const view = getView();
    const p = pointer();
    if (!view || !p || !tr.selection || !tr.isUserEvent("select.pointer") || tr.docChanged) return tr;
    const sel = tr.selection;
    if (sel.ranges.length !== 1 || !sel.main.empty || view.state.doc !== tr.startState.doc) return tr;
    const at = sel.main.head;
    const wrap = hangingWrap(view, at);
    const lower = wrap !== null && p.y >= (view.coordsAtPos(wrap, 1)?.top ?? Infinity);
    const c = clickLanding(at, wrap, lower, p.x >= columnRight(view));
    if (!c || (c.head === at && c.side === sideOf(sel.main.assoc))) return tr;
    return [tr, { selection: EditorSelection.create([EditorSelection.cursor(c.head, c.side)]), userEvent: "select.pointer", sequential: true }];
  });
}

/** Where the scrolling part's markers are measured from (as CodeMirror's own layers). */
function base(view: EditorView): { left: number; top: number } {
  const rect = view.scrollDOM.getBoundingClientRect();
  return { left: rect.left - view.scrollDOM.scrollLeft * view.scaleX, top: rect.top - view.scrollDOM.scrollTop * view.scaleY };
}

/**
 * The caret, drawn at its place on its side: one for each empty selection. It blinks, starting again
 * at each move or edit. Without the focus (or with another window in front) it is hidden by the
 * stylesheet, and nothing here touches the page: taking the caret out when the Scratchpad took the
 * focus ended the Scratchpad's undo step after its first letter (CI, 0.6.95).
 */
const drawn = new WeakMap<EditorView, readonly RectangleMarker[]>();
const drawnCaret = layer({
  above: true,
  class: "hw-carets",
  markers(view) {
    // CodeMirror redraws layers whenever its layout changes; without the focus, the caret stays as it was.
    if (view.root.activeElement !== view.contentDOM) return drawn.get(view) ?? [];
    const b = base(view);
    const max = view.scrollDOM.scrollLeft + view.scrollDOM.clientWidth - 2;
    const out: RectangleMarker[] = [];
    for (const r of view.state.selection.ranges) {
      if (!r.empty) continue;
      const c = view.coordsAtPos(r.head, sideOf(r.assoc));
      if (!c) continue;
      out.push(new RectangleMarker("hw-caret", Math.min((c.left - b.left) / view.scaleX, max), (c.top - b.top) / view.scaleY, null, (c.bottom - c.top) / view.scaleY));
    }
    drawn.set(view, out);
    return out;
  },
  update(update, dom) {
    // Redrawn only while the text has the focus, and when it gets it back.
    if (update.view.root.activeElement !== update.view.contentDOM) return false;
    if (update.focusChanged || update.transactions.some((tr) => tr.selection || tr.docChanged)) dom.style.animationName = dom.style.animationName === "hw-blink" ? "hw-blink2" : "hw-blink";
    return update.focusChanged || update.docChanged || update.selectionSet || update.geometryChanged || update.viewportChanged;
  },
  mount(dom) {
    // The browser's caret hides while another window is in front; so does this one.
    const away = () => dom.classList.toggle("hw-away", !document.hasFocus());
    window.addEventListener("blur", away);
    window.addEventListener("focus", away);
    away();
    awayOf.set(dom, away);
  },
  destroy(dom) {
    const away = awayOf.get(dom);
    if (away) window.removeEventListener("blur", away), window.removeEventListener("focus", away);
  },
});
const awayOf = new WeakMap<HTMLElement, () => void>();

/** The caret rules for an editor: add with withCaretRules on its key bindings. */
export function caretRules() {
  let current: EditorView | null = null;
  let pointer: { x: number; y: number } | null = null;
  const track = (e: MouseEvent) => void (pointer = { x: e.clientX, y: e.clientY });
  return [
    ViewPlugin.define((view) => {
      current = view;
      // Where the pointer is while a click or drag selects (CodeMirror follows it on the document).
      document.addEventListener("mousedown", track, true);
      document.addEventListener("mousemove", track, true);
      return {
        destroy: () => {
          document.removeEventListener("mousedown", track, true);
          document.removeEventListener("mousemove", track, true);
          if (current === view) current = null;
        },
      };
    }),
    clickRule(
      () => current,
      () => pointer,
    ),
    drawnCaret,
    EditorView.editorAttributes.of({ class: "hw-drawn-caret" }),
  ];
}
