/**
 * Where the caret lands where a paragraph wraps: the rules EJ approved on 2026-12-01
 * (claude/caret-design.md). No layout and no DOM here, so every rule is tested on its own
 * (test/caret-rules.test.ts); caret.ts reads the layout and runs these.
 *
 * A place in the text where a paragraph wraps shows in two spots: at the end of the upper line
 * ("upstream", side -1) and at the start of the lower one ("downstream", side 1). Everywhere else
 * the side changes nothing that is drawn. The caret is a place plus a side (CodeMirror's `assoc`;
 * 0, which typing and deleting leave, is drawn downstream).
 */
export type Side = -1 | 1;

/** The kinds of move that land at a place, each with the side it lands on at a wrap. */
export type Move = "char" | "word" | "lineStart" | "lineEnd";

/**
 * Rules 1, 4 and 7: arrows, word moves and ⌘← land at a wrap downstream, at the start of the lower
 * line; ⌘→ lands upstream, at the end of the upper line after any spaces hanging there. A later
 * change from Highland's behaviour is a change to this table.
 */
export const LANDING: Readonly<Record<Move, Side>> = { char: 1, word: 1, lineStart: 1, lineEnd: -1 };

/** The side a CodeMirror `assoc` draws on: only -1 draws upstream. */
export const sideOf = (assoc: number): Side => (assoc < 0 ? -1 : 1);

export interface Caret {
  head: number;
  side: Side;
}

/**
 * The side for a caret a move from `from` lands at `pos` with: the move's side at a wrap. Elsewhere
 * the side draws nothing different, and it is CodeMirror's own: the caret keeps to the text it came
 * past (it matters next to things drawn in place of text).
 */
export function landing(pos: number, from: number, move: Move, isWrap: (pos: number) => boolean): Side {
  if (isWrap(pos)) return LANDING[move];
  return pos > from ? -1 : 1;
}

/**
 * A move of the caret by one character (→ ←, rules 1 and 2). `target` is the next place in the text
 * in the move's direction, as CodeMirror finds it (whole letters with their accents, line breaks).
 * From upstream at a wrap, a move on goes to the same place downstream, never past it, so the
 * start of the next line is never skipped. Null when there is nowhere to go.
 */
export function charMove(from: Caret, target: number, isWrap: (pos: number) => boolean): Caret | null {
  if (target > from.head && from.side < 0 && isWrap(from.head)) return { head: from.head, side: 1 };
  if (target === from.head) return null;
  return { head: target, side: landing(target, from.head, "char", isWrap) };
}

/**
 * Where a click near a wrap lands (rule 5): on the lower line at the wrap, at its start,
 * downstream; past the column's edge on the upper line (where spaces hang), at its end after all
 * of them, upstream. `at` is where CodeMirror put the click; `wrap` the wrap at `at` or after the
 * spaces `at` is among (null otherwise); `lower` whether the click was on the lower line; `pastEdge`
 * whether it was past the column's edge. Null leaves CodeMirror's place.
 */
export function clickLanding(at: number, wrap: number | null, lower: boolean, pastEdge: boolean): Caret | null {
  if (wrap === null) return null;
  if (lower) return at === wrap ? { head: wrap, side: 1 } : null;
  if (pastEdge || at === wrap) return { head: wrap, side: -1 };
  return null;
}
