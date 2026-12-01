import { describe, expect, it } from "vitest";
import { LANDING, charMove, clickLanding, landing, sideOf, type Caret } from "../src/highland-editor/caret-rules.ts";

/**
 * The caret rules on made-up paragraphs: `|` marks where a paragraph wraps (it isn't part of the
 * text). The page tests (page-test/editing.test.ts) run the same rules on real layouts.
 */
function layout(marked: string): { text: string; isWrap: (p: number) => boolean } {
  const wraps = new Set<number>();
  let text = "";
  for (const c of marked) c === "|" ? wraps.add(text.length) : (text += c);
  return { text, isWrap: (p) => wraps.has(p) };
}

/** Where the caret shows: a place at a wrap shows on the upper line (upstream) or the lower one. */
const shown = (c: Caret, isWrap: (p: number) => boolean) => (isWrap(c.head) ? `${c.head}${c.side < 0 ? "up" : "down"}` : `${c.head}`);

function walk(l: ReturnType<typeof layout>, from: Caret, forward: boolean, n: number): Caret[] {
  const out: Caret[] = [];
  let c = from;
  for (let i = 0; i < n; i++) {
    const next = charMove(c, Math.max(0, Math.min(l.text.length, c.head + (forward ? 1 : -1))), l.isWrap);
    if (!next) break;
    out.push((c = next));
  }
  return out;
}

const PARAGRAPHS = {
  "one space": "The person he spoke |to first, he later |recalled.",
  "two spaces": "The person he  |spoke to first.",
  "three spaces": "The   |person   |he.",
  dash: "a seat —|whatever they —|wanted",
  hyphen: "fabricator-|scale",
  "inside a word": "Pneumonoultra|microscopic|silico",
};

describe("caret rules", () => {
  it("land downstream at a wrap for arrows, word moves and ⌘←, and upstream for ⌘→", () => {
    expect(LANDING).toEqual({ char: 1, word: 1, lineStart: 1, lineEnd: -1 });
    const wrap = (p: number) => p === 5;
    expect([landing(5, 4, "char", wrap), landing(5, 6, "char", wrap), landing(5, 0, "word", wrap), landing(5, 9, "lineStart", wrap), landing(5, 0, "lineEnd", wrap)]).toEqual([1, 1, 1, 1, -1]);
    // Away from a wrap, CodeMirror's own side: keeping to the text passed.
    expect([landing(3, 2, "char", wrap), landing(3, 4, "char", wrap)]).toEqual([-1, 1]);
    expect([sideOf(-1), sideOf(0), sideOf(1)]).toEqual([-1, 1, 1]);
  });

  for (const [name, marked] of Object.entries(PARAGRAPHS)) {
    describe(`at a wrap ${name === "inside a word" ? name : `after ${name}`}`, () => {
      const l = layout(marked);
      const wraps = [...Array(l.text.length).keys()].filter(l.isWrap);

      it("→ visits every place once, each wrap shown at the start of the next line", () => {
        const seen = walk(l, { head: 0, side: 1 }, true, 1000);
        expect(seen.map((c) => c.head)).toEqual(Array.from({ length: l.text.length }, (_, i) => i + 1));
        for (const c of seen) if (l.isWrap(c.head)) expect(c.side).toBe(1);
      });

      it("← visits every place once, each wrap shown at the start of the next line", () => {
        const seen = walk(l, { head: l.text.length, side: 1 }, false, 1000);
        expect(seen.map((c) => c.head)).toEqual(Array.from({ length: l.text.length }, (_, i) => l.text.length - i - 1));
        for (const c of seen) if (l.isWrap(c.head)) expect(c.side).toBe(1);
      });

      it("→ ×k then ← ×k comes back to every place the arrows reach", () => {
        for (let p = 0; p <= l.text.length; p++)
          for (let k = 1; k <= 4; k++) {
            const from: Caret = { head: p, side: 1 };
            const there = walk(l, from, true, k);
            const back = walk(l, there.at(-1) ?? from, false, there.length).at(-1) ?? from;
            expect(shown(back, l.isWrap), `from ${p}, ${k} each way`).toBe(shown(from, l.isWrap));
          }
      });

      it("from upstream at a wrap, → goes to the same place downstream, and ← to the place before", () => {
        for (const n of wraps) {
          expect(charMove({ head: n, side: -1 }, n + 1, l.isWrap)).toEqual({ head: n, side: 1 });
          expect(charMove({ head: n, side: -1 }, n - 1, l.isWrap)?.head).toBe(n - 1);
        }
      });
    });
  }

  it("stop at the end and start of the text", () => {
    expect(charMove({ head: 0, side: 1 }, 0, () => false)).toBeNull();
    expect(charMove({ head: 9, side: -1 }, 9, () => false)).toBeNull();
  });

  it("land a click on the lower line at a wrap at its start, and a click past the end of the upper line after its hanging spaces", () => {
    // "he   |spoke": the spaces are 2, 3 and 4; the wrap is at 5.
    expect(clickLanding(5, 5, true, false)).toEqual({ head: 5, side: 1 });
    expect(clickLanding(5, 5, false, false)).toEqual({ head: 5, side: -1 });
    expect(clickLanding(3, 5, false, true)).toEqual({ head: 5, side: -1 });
    expect(clickLanding(2, 5, false, true)).toEqual({ head: 5, side: -1 });
    // On a hanging space still inside the column: where it was clicked.
    expect(clickLanding(3, 5, false, false)).toBeNull();
    // Not near a wrap: CodeMirror's place.
    expect(clickLanding(8, null, false, true)).toBeNull();
  });
});
