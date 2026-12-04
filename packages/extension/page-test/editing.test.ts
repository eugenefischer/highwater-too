import { afterAll, describe, expect, it } from "vitest";
import { wordsOf } from "@highwater/parser";
import { closeBrowser, openEditor, openWorksView } from "./harness.ts";

/**
 * What the Highwater Editor's page does with typing, keys and messages, in Chromium. Offsets are
 * CodeMirror's (the page's text has "\n" line breaks only).
 */
afterAll(closeBrowser);

const mod = process.platform === "darwin" ? "Meta" : "Control";
// The page decides Mac or not from navigator.platform, which Chromium reports truthfully, so the
// keys follow the machine the tests run on.

describe("the text and the extension", () => {
  it("posts each edit as changes that rebuild the page's text from the document's", async () => {
    const start = "# Chapter\n\nThe first line.\n";
    const e = await openEditor(start, "markdown");
    await e.select(start.indexOf("first"), start.indexOf("first") + "first".length);
    await e.page.keyboard.type("only", { delay: 20 });
    await e.page.keyboard.press("End");
    await e.page.keyboard.press("Enter");
    await e.page.keyboard.type("More.", { delay: 20 });
    let text = start;
    for (const m of await e.posted()) if (m.type === "edit") for (const c of m.changes) text = text.slice(0, c.from) + c.insert + text.slice(c.to);
    expect(text).toBe(await e.text());
    expect(text).toBe("# Chapter\n\nThe only line.\nMore.\n");
    await e.close();
  });

  it("takes a change made elsewhere without posting it back", async () => {
    const e = await openEditor("One.\n\nTwo.\n", "markdown");
    await e.post({ type: "update", text: "One.\n\nTwo and a half.\n" });
    await e.page.waitForTimeout(50);
    expect(await e.text()).toBe("One.\n\nTwo and a half.\n");
    expect((await e.posted()).filter((m) => m.type === "edit")).toEqual([]);
    await e.close();
  });
});

describe("Highwater's commands (⌘B, markers, inserts)", () => {
  const apply = (id: number, changes: { from: number; to: number; insert: string }[], selections?: { anchor: number; head: number }[]) =>
    ({ type: "apply", id, changes, ...(selections ? { selections } : {}) }) as const;

  it("makes a command's change as the page's own edit: sent on, selected, one undo step", async () => {
    const e = await openEditor("Some words here.\n", "markdown");
    await e.select(16);
    await e.page.keyboard.type(" More", { delay: 20 });
    // ⌘B on "words": the extension works out the change and the selection inside the stars.
    await e.post(apply(1, [{ from: 5, to: 5, insert: "**" }, { from: 10, to: 10, insert: "**" }], [{ anchor: 7, head: 12 }]));
    await e.page.waitForFunction(() => (window as unknown as { highwaterTest: { posted: { type: string }[] } }).highwaterTest.posted.some((m) => m.type === "applied"));
    expect(await e.text()).toBe("Some **words** here. More\n");
    expect(await e.selection()).toMatchObject({ anchor: 7, head: 12 });
    const posted = await e.posted();
    expect(posted.find((m) => m.type === "applied")).toEqual({ type: "applied", id: 1, ok: true });
    const edits = posted.filter((m) => m.type === "edit");
    expect(edits.at(-1)).toEqual({ type: "edit", changes: [{ from: 5, to: 5, insert: "**" }, { from: 10, to: 10, insert: "**" }] });
    // Undo takes back the command alone, not the typing before it.
    await e.page.keyboard.press(`${mod}+z`);
    expect(await e.text()).toBe("Some words here. More\n");
    await e.close();
  });

  it("refuses a command's change while comparing, and says so", async () => {
    const e = await openEditor("The text now.\n", "markdown");
    await e.post({ type: "compare", base: "The text then.\n", hash: "0", at: 0 });
    await e.page.waitForTimeout(100);
    await e.post(apply(2, [{ from: 0, to: 0, insert: "X" }]));
    await e.page.waitForFunction(() => (window as unknown as { highwaterTest: { posted: { type: string }[] } }).highwaterTest.posted.some((m) => m.type === "applied"));
    expect(await e.text()).toBe("The text now.\n");
    expect((await e.posted()).find((m) => m.type === "applied")).toEqual({ type: "applied", id: 2, ok: false });
    await e.close();
  });

  it("keeps the hidden history line out of a command's reach", async () => {
    const id = "<!-- highwater: 0123456789abcdef -->";
    const text = `Text.\n\n${id}\n`;
    const e = await openEditor(text, "markdown", { settings: { backup: { linkPlainFiles: true } } });
    await e.post(apply(3, [{ from: 0, to: text.length, insert: "Replaced.\n" }]));
    await e.page.waitForTimeout(100);
    expect((await e.text()).endsWith(`${id}\n`)).toBe(true);
    await e.close();
  });
});

describe("undo and redo", () => {
  it("undoes typing over a selection in one step, and keeps the keys from VS Code", async () => {
    const start = "# Chapter\n\nThe first line.\n\nThe second line, to replace.\n";
    const e = await openEditor(start, "markdown");
    const from = start.indexOf("The second");
    await e.select(from, start.length - 1);
    await e.page.keyboard.type("New words", { delay: 30 });
    expect(await e.text()).toBe(start.replace("The second line, to replace.", "New words"));
    await e.page.keyboard.press(`${mod}+z`);
    expect(await e.text()).toBe(start);
    expect(await e.selection()).toMatchObject({ anchor: from, head: start.length - 1 });
    await e.page.keyboard.press(`${mod}+Shift+z`);
    expect(await e.text()).toBe(start.replace("The second line, to replace.", "New words"));
    // VS Code's own Undo would also undo the document's last edit (one key press).
    expect((await e.forwarded()).filter((k) => /\+(z|Z|y)$/.test(k))).toEqual([]);
    await e.close();
  });

  it("marks its undo and redo edits, so VS Code's own undo can be stepped to match", async () => {
    const e = await openEditor("Start.\n", "markdown");
    await e.select(6);
    await e.page.keyboard.type(" More", { delay: 20 });
    await e.page.keyboard.press(`${mod}+z`);
    await e.page.keyboard.press(`${mod}+Shift+z`);
    const edits = (await e.posted()).filter((m) => m.type === "edit");
    expect(edits.slice(-2).map((m) => (m as { history?: string }).history)).toEqual(["undo", "redo"]);
    expect(edits.slice(0, -2).every((m) => !(m as { history?: string }).history)).toBe(true);
    await e.close();
  });

  it("takes its own step for VS Code's Edit ▸ Undo and Redo, and says whether the text changed", async () => {
    const e = await openEditor("Start.\n", "markdown");
    await e.select(6);
    await e.page.keyboard.type(" More", { delay: 20 });
    await e.post({ type: "historyStep", dir: "undo" });
    await e.page.waitForTimeout(50);
    expect(await e.text()).toBe("Start.\n");
    await e.post({ type: "historyStep", dir: "undo" });
    await e.post({ type: "historyStep", dir: "redo" });
    await e.page.waitForTimeout(50);
    expect(await e.text()).toBe("Start. More\n");
    const done = (await e.posted()).filter((m) => m.type === "historyStepDone");
    expect(done).toEqual([
      { type: "historyStepDone", dir: "undo", changed: true },
      { type: "historyStepDone", dir: "undo", changed: false },
      { type: "historyStepDone", dir: "redo", changed: true },
    ]);
    await e.close();
  });

  it("leaves undo in a text box to the box, and still keeps the key from VS Code", async () => {
    const e = await openEditor("Text.\n", "markdown");
    await e.page.evaluate(() => {
      const t = document.querySelector("textarea")!;
      t.closest("[hidden]")?.removeAttribute("hidden");
      t.style.display = "block";
      t.value = "";
      t.focus();
    });
    // What happens in the box while typing is logged, and shown only if the test fails. It found
    // what split the typing in 0.6.95: the editor's caret taken out of the page as the box took the
    // focus (see "changes nothing in the page while something else has the focus").
    await e.page.evaluate(() => {
      const t = document.querySelector("textarea")!;
      const log: string[] = ((window as unknown as { boxLog: string[] }).boxLog = []);
      const at = () => `${Math.round(performance.now())}ms`;
      const where = () => `active=${(document.activeElement as HTMLElement | null)?.tagName ?? "none"} sel=${t.selectionStart}-${t.selectionEnd} value=${JSON.stringify(t.value)}`;
      window.addEventListener("keydown", (ev) => log.push(`${at()} keydown ${ev.metaKey ? "Meta+" : ""}${ev.ctrlKey ? "Ctrl+" : ""}${ev.key} ${where()}`), true);
      t.addEventListener("beforeinput", (ev) => log.push(`${at()} beforeinput ${ev.inputType} ${JSON.stringify(ev.data)} ${where()}`));
      t.addEventListener("input", (ev) => log.push(`${at()} input ${(ev as InputEvent).inputType} ${where()}`));
      for (const type of ["focus", "blur"]) t.addEventListener(type, () => log.push(`${at()} ${type} ${where()}`));
      for (const type of ["focusin", "focusout"]) document.addEventListener(type, (ev) => log.push(`${at()} ${type} ${(ev.target as HTMLElement).tagName}${(ev.target as HTMLElement).className ? "." + (ev.target as HTMLElement).className : ""}`), true);
      for (const type of ["blur", "focus"]) window.addEventListener(type, (ev) => ev.target === window && log.push(`${at()} window ${type}`));
      document.addEventListener("selectionchange", () => log.push(`${at()} selectionchange ${where()}`));
    });
    await e.page.keyboard.type("scratch", { delay: 20 });
    await e.page.keyboard.press(`${mod}+z`);
    const box = () => e.page.evaluate(() => document.querySelector("textarea")!.value);
    const afterUndo = await box();
    // What a second ⌘Z takes away, when the first didn't take it all.
    if (afterUndo !== "") await e.page.keyboard.press(`${mod}+z`);
    const report = [`after one undo: ${JSON.stringify(afterUndo)}, after two: ${JSON.stringify(await box())}`, ...(await e.page.evaluate(() => (window as unknown as { boxLog: string[] }).boxLog)), `posted: ${(await e.posted()).map((m) => m.type).join(", ")}`].join("\n");
    expect(afterUndo, report).toBe("");
    expect(await e.text()).toBe("Text.\n");
    expect((await e.forwarded()).filter((k) => /\+z$/.test(k))).toEqual([]);
    await e.close();
  });
});

describe("keys", () => {
  it("passes Highwater's own keys on to VS Code and does nothing with them itself", async () => {
    const e = await openEditor("Some words.\n", "markdown");
    await e.select(0, 4);
    const keys = [`${mod}+b`, `${mod}+i`, `${mod}+/`, `${mod}+e`, "Control+m", "Control+g", `${mod}+Alt+x`];
    for (const [i, k] of keys.entries()) {
      await e.page.keyboard.press(k);
      expect(await e.text(), k).toBe("Some words.\n");
      expect((await e.forwarded()).length, k).toBe(i + 1);
    }
    expect(await e.selection()).toMatchObject({ anchor: 0, head: 4 });
    await e.close();
  });

  it.skipIf(process.platform === "darwin")("keeps Ctrl+Y as redo away from Macs (Omit is ⌘Y on a Mac only)", async () => {
    const e = await openEditor("Words.\n", "markdown");
    await e.select(6);
    await e.page.keyboard.type(" More");
    await e.page.keyboard.press("Control+z");
    expect(await e.text()).toBe("Words.\n");
    await e.page.keyboard.press("Control+y");
    expect(await e.text()).toBe("Words. More\n");
    await e.close();
  });
});

describe("the caret where a paragraph wraps (caret-rules.ts)", () => {
  const para = "The person he spoke to first, he later recalled, was Diana Glampers. He hadn't put nametags in his ambient, like most did, he just remembered her introduction with a kind of startled pleasure that someone would bother to say her whole name aloud at a party like this one, where nobody did.";
  // Wraps after a dash or hyphen with no space (EJ's "a seat —whatever"), and inside a word too long for a line.
  const dashes = "In other people's it might have been a voice, or a change in the lighting, or a virtual butler escorting them to a seat —whatever they wanted the world to look and sound like—using only fabricator-scale hardware, well-known, self-evident, half-remembered, never-to-be-repeated, —and so on— Pneumonoultramicroscopicsilicovolcanoconiosispneumonoultramicroscopicsilicovolcanoconiosis ends it.";
  // One, two and three spaces hanging where the lines wrap.
  const text = `# Chapter\n\n${para}\n\n${para.replace(/ /g, "  ")}\n\n${para.replace(/ /g, "   ")}\n\n${dashes}\n`;

  /**
   * In the page: `press(key, n)` presses a key n times (as key events, through the editor's key
   * bindings) and returns where the caret is after each press: its place, side (-1 upstream, 1
   * downstream) and where it is drawn, from the top of the text, as caret.ts draws it.
   */
  const HELPERS = `const v = window.highwaterTest.view;
    const at = () => { const r = v.state.selection.main; const side = r.assoc < 0 ? -1 : 1; const c = v.coordsAtPos(r.head, side);
      return { head: r.head, anchor: r.anchor, side, x: Math.round(c.left), y: Math.round(c.top + v.scrollDOM.scrollTop) }; };
    const press = (key, n = 1, mods = {}) => { const out = []; for (let i = 0; i < n; i++) { v.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods })); out.push(at()); } return out; };
    const put = (head, side = 1) => { const S = v.state.selection.constructor; v.dispatch({ selection: S.create([S.cursor(head, side)]) }); };
    const d = v.state.doc.toString();
    const wraps = []; for (let p = 1; p < d.length; p++) { const a = v.coordsAtPos(p, -1), b = v.coordsAtPos(p, 1); if (a && b && b.top - a.top > 3 && d[p - 1] !== "\\n") wraps.push(p); }`;
  interface At {
    head: number;
    anchor: number;
    side: number;
    x: number;
    y: number;
  }
  const inPage = <T>(e: Awaited<ReturnType<typeof openEditor>>, body: string) => e.page.evaluate(`(() => { ${HELPERS}\n${body} })()`) as Promise<T>;
  const wrapsOf = (e: Awaited<ReturnType<typeof openEditor>>) => inPage<number[]>(e, "return wraps;");

  for (const columnWidth of ["narrow", "medium", "wide"]) {
    describe(`${columnWidth} column`, () => {
      it("→ visits every place once, shows each wrap at the start of the next line, and moves the drawn caret every time", async () => {
        const e = await openEditor(text, "markdown", { settings: { general: { columnWidth } } });
        const wraps = await wrapsOf(e);
        // Every kind of wrap is here: after one, two and three spaces, a dash or hyphen, inside a word.
        for (const kind of [/[^ ] $/, /[^ ]  $/, /   $/, /[—-]$/, /\w$/]) expect(wraps.some((n) => kind.test(text.slice(n - 3, n))), String(kind)).toBe(true);
        const walk = await inPage<At[]>(e, "put(0); return [at(), ...press('ArrowRight', d.length)];");
        expect(walk.map((a) => a.head)).toEqual(Array.from({ length: text.length + 1 }, (_, i) => i));
        for (const n of wraps) expect(walk[n]!.side, `wrap at ${n}`).toBe(1);
        for (let i = 1; i < walk.length; i++) expect([walk[i]!.x, walk[i]!.y], `place ${i} after ${JSON.stringify(text.slice(i - 3, i))}`).not.toEqual([walk[i - 1]!.x, walk[i - 1]!.y]);
        await e.close();
      });

      it("← walks back through every place the same way, and → then ← returns to where it began", async () => {
        const e = await openEditor(text, "markdown", { settings: { general: { columnWidth } } });
        const walk = await inPage<At[]>(e, "put(d.length); return [at(), ...press('ArrowLeft', d.length)];");
        expect(walk.map((a) => a.head)).toEqual(Array.from({ length: text.length + 1 }, (_, i) => text.length - i));
        for (let i = 1; i < walk.length; i++) expect([walk[i]!.x, walk[i]!.y]).not.toEqual([walk[i - 1]!.x, walk[i - 1]!.y]);
        // From every place around every wrap that the arrows reach, → ×k then ← ×k comes back to it.
        const trips = await inPage<[number, number, At, At][]>(e, `const out = [];
          for (const n of wraps) for (let p = n - 4; p <= n + 3; p++) for (let k = 1; k <= 4; k++) {
            put(p, -1); press("ArrowLeft"); press("ArrowRight"); const from = at();
            press("ArrowRight", k); press("ArrowLeft", k); out.push([p, k, from, at()]); }
          return out;`);
        // The side draws nothing different away from a wrap, so where the caret is drawn is compared.
        // (Drawn after one letter or before the next, a place can differ by a fraction of a pixel.)
        for (const [p, k, from, back] of trips) {
          expect([back.head, back.y], `from ${p}, ${k} each way`).toEqual([from.head, from.y]);
          expect(Math.abs(back.x - from.x)).toBeLessThanOrEqual(1);
        }
        await e.close();
      });

      it("⌘→ goes to the end of the line after its hanging spaces; → from there goes to the next line's start, and ← to the place before", async () => {
        const e = await openEditor(text, "markdown", { settings: { general: { columnWidth } } });
        const seen = await inPage<[number, At, At, At, At, At][]>(e, `const out = [];
          for (const n of wraps) {
            put(n - 3); const end = press("End")[0]; const again = press("End")[0]; const right = press("ArrowRight")[0];
            put(n - 3); press("End"); const left = press("ArrowLeft")[0];
            put(n + 2); const home = press("Home")[0];
            out.push([n, end, again, right, left, home]); }
          return out;`);
        for (const [n, end, again, right, left, home] of seen) {
          const line1 = (await inPage<At[]>(e, `put(${n - 3}); return [at()];`))[0]!;
          expect([end.head, end.side, end.y], `End at the wrap at ${n}`).toEqual([n, -1, line1.y]);
          expect(again, "End again stays").toEqual(end);
          expect([right.head, right.side], "→ from the line's end").toEqual([n, 1]);
          expect(right.y).toBeGreaterThan(end.y);
          expect(left.head, "← from the line's end").toBe(n - 1);
          expect([home.head, home.side], "Home").toEqual([n, 1]);
        }
        await e.close();
      });

      it("a click past the end of a line lands at its end, after the hanging spaces; a click at a line's start lands there", async () => {
        const e = await openEditor(text, "markdown", { settings: { general: { columnWidth } } });
        const wraps = await wrapsOf(e);
        for (const n of wraps) {
          await e.evaluate(`(v) => { v.dispatch({ effects: v.constructor.scrollIntoView(${n}, { y: "center" }) }); return null; }`);
          await e.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          const at = await e.evaluate<{ y: number; y2: number; right: number; left: number }>(`(v) => { const a = v.coordsAtPos(${n - 3}, 1), b = v.coordsAtPos(${n}, 1); const r = v.contentDOM.getBoundingClientRect(); return { y: (a.top + a.bottom) / 2, y2: (b.top + b.bottom) / 2, right: r.right - 2, left: b.left - 2 }; }`);
          await e.page.mouse.click(at.right, at.y);
          const s1 = await e.selection();
          expect([s1.head, s1.assoc], `click past the end of the line before the wrap at ${n}`).toEqual([n, -1]);
          await e.page.mouse.click(at.left, at.y2);
          const s2 = await e.selection();
          expect([s2.head, s2.assoc < 0 ? -1 : 1], `click at the start of the line after the wrap at ${n}`).toEqual([n, 1]);
        }
        await e.close();
      });
    });
  }

  /**
   * In the page: from the end of the last word before each wrap with hanging spaces, presses → to
   * the next line's start, and reads where the caret is drawn after each press (the drawn element,
   * as the writer sees it), where the text puts it, and the furthest right it can be drawn: the
   * scrolling area's visible edge. Nothing shows past that edge (EJ accepted this, 2026-12-05: with
   * pre-wrap, as in Highland 2, spaces at a line's end hang however many there are).
   */
  const walkHanging = (e: Awaited<ReturnType<typeof openEditor>>) =>
    e.page.evaluate(async () => {
      const v = (window as any).highwaterTest.view;
      const d: string = v.state.doc.toString();
      const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const S = v.state.selection.constructor;
      const steps: { at: number; drawn: [number, number]; want: [number, number]; limit: number; edge: number; past: boolean }[][] = [];
      for (let n = 1; n < d.length; n++) {
        const a = v.coordsAtPos(n, -1), b = v.coordsAtPos(n, 1);
        if (!a || !b || b.top - a.top <= 3 || d.slice(n - 2, n) !== "  ") continue;
        let s = n;
        while (d[s - 1] === " ") s--;
        v.dispatch({ selection: S.create([S.cursor(s, 1)]), scrollIntoView: true });
        const walk = [];
        for (let p = s; p <= n; p++) {
          if (p > s) v.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
          await frames();
          const r = v.state.selection.main;
          const c = document.querySelector(".hw-caret")!.getBoundingClientRect();
          const w = v.coordsAtPos(r.head, r.assoc < 0 ? -1 : 1);
          const box = v.scrollDOM.getBoundingClientRect();
          const edge = v.contentDOM.getBoundingClientRect().right - parseFloat(getComputedStyle(v.contentDOM).paddingRight);
          walk.push({ at: r.head, drawn: [c.left, c.top] as [number, number], want: [w.left, w.top] as [number, number], limit: box.left + v.scrollDOM.clientWidth - 2, edge, past: c.left > edge + 1 });
        }
        steps.push(walk);
      }
      return steps;
    });

  for (const width of [1600, 1100, 900]) {
    it(`draws the caret where the text puts it after every hanging space, and moves it every press where there is room (${width} pixels wide)`, async () => {
      // Six spaces between words as well: more than fit past the column in a narrow window, fewer than in a wide one.
      const e = await openEditor(`${text}\n${para.replace(/ /g, "      ")}\n`, "markdown", { width, settings: { general: { columnWidth: "narrow" } } });
      await e.page.locator(".cm-content").focus();
      const walks = await walkHanging(e);
      expect(walks.length).toBeGreaterThan(3);
      let past = 0;
      let held = 0;
      for (const walk of walks) {
        for (let i = 0; i < walk.length; i++) {
          const { at, drawn, want, limit } = walk[i]!;
          // Where the text puts it, or the visible edge when that is further right.
          expect(Math.abs(drawn[0] - Math.min(want[0], limit)), `place ${at}`).toBeLessThanOrEqual(1);
          expect(Math.abs(drawn[1] - want[1]), `place ${at}`).toBeLessThanOrEqual(1);
          if (walk[i]!.past) past++;
          if (i === 0) continue;
          const before = walk[i - 1]!;
          const bothBeyond = before.want[0] >= before.limit && want[0] >= limit;
          if (bothBeyond) held++;
          else expect(Math.abs(drawn[0] - before.drawn[0]) + Math.abs(drawn[1] - before.drawn[1]), `the press to ${at} moved the drawn caret`).toBeGreaterThan(2);
        }
      }
      // How much room there is past the column's edge, in pixels (it differs a little from browser to browser: Ubuntu CI has less than here).
      const room = Math.round(walks[0]![0]!.limit - walks[0]![0]!.edge);
      // With room on the right (24 spaces here, a little less on Ubuntu CI), hanging spaces past the
      // column's edge are shown there and nothing is held at the window's edge. With less than one
      // space of room, the six-space runs are held there (and there may be no room at all: CI, 0.6.99).
      if (width === 1600) {
        expect(past, `room ${room}px`).toBeGreaterThan(0);
        expect(held, `room ${room}px`).toBe(0);
      }
      if (width === 900) expect(held, `room ${room}px`).toBeGreaterThan(0);
      await e.close();
    });
  }

  it("hides the browser's caret, and the drawn one while another window is in front or something else has the focus", async () => {
    const e = await openEditor(text, "markdown", { settings: { general: { columnWidth: "narrow" } } });
    await e.page.locator(".cm-content").focus();
    expect(await e.page.evaluate(() => getComputedStyle(document.querySelector(".cm-content")!).caretColor)).toBe("rgba(0, 0, 0, 0)");
    await e.select(40);
    await e.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // Not while another window is in front.
    const hidden = () => e.page.evaluate(() => getComputedStyle(document.querySelector(".hw-carets")!).display === "none");
    expect(await hidden()).toBe(false);
    await e.page.evaluate(() => { document.hasFocus = () => false; window.dispatchEvent(new Event("blur")); });
    expect(await hidden()).toBe(true);
    await e.page.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(new Event("focus")); });
    expect(await hidden()).toBe(false);
    // Not while something else on the page has the focus.
    await e.page.evaluate(() => document.body.appendChild(document.createElement("input")).focus());
    await e.page.waitForFunction(() => getComputedStyle(document.querySelector(".hw-carets")!).display === "none", undefined, { timeout: 2000 });
    await e.close();
  });

  it("changes nothing in the page while something else has the focus (it ended the Scratchpad's undo step, 0.6.95)", async () => {
    const e = await openEditor(text, "markdown", { settings: { general: { columnWidth: "narrow" } } });
    await e.page.locator(".cm-content").focus();
    await e.select(40);
    await e.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const changes = await e.page.evaluate(async () => {
      const layer = document.querySelector(".hw-carets")!;
      const seen: string[] = [];
      new MutationObserver((ms) => ms.forEach((m) => seen.push(`${m.type} ${m.attributeName ?? ""} ${(m.target as HTMLElement).className}: ${m.oldValue} → ${(m.target as HTMLElement).getAttribute("style")}`))).observe(layer, { subtree: true, childList: true, attributes: true, attributeOldValue: true });
      const box = document.body.appendChild(document.createElement("textarea"));
      box.focus();
      const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await frames();
      // The text changes meanwhile (as from the extension), moving where the caret would be.
      const v = (window as unknown as { highwaterTest: { view: { dispatch(s: object): void } } }).highwaterTest.view;
      v.dispatch({ changes: { from: 0, insert: "More words. " } });
      await frames();
      await new Promise((r) => setTimeout(r, 100));
      return seen;
    });
    expect(changes).toEqual([]);
    // Back in the text, the caret shows again where the text now puts it.
    await e.page.locator(".cm-content").focus();
    await e.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const r = await e.page.evaluate(() => {
      const v = (window as unknown as { highwaterTest: { view: { state: { selection: { main: { head: number } } }; coordsAtPos(p: number, s: number): { left: number; top: number } } } }).highwaterTest.view;
      const c = v.coordsAtPos(v.state.selection.main.head, 1);
      const d = document.querySelector(".hw-caret")!.getBoundingClientRect();
      return { shown: getComputedStyle(document.querySelector(".hw-carets")!).display !== "none", dx: Math.abs(d.left - c.left), dy: Math.abs(d.top - c.top) };
    });
    expect(r.shown).toBe(true);
    expect(r.dx).toBeLessThanOrEqual(1);
    expect(r.dy).toBeLessThanOrEqual(1);
    await e.close();
  });

  it("⇧→ and ⇧← extend the selection one character a press across every wrap, taking in the hanging spaces", async () => {
    const e = await openEditor(text, "markdown", { settings: { general: { columnWidth: "narrow" } } });
    const seen = await inPage<[number, At[], At[]][]>(e, `const out = []; for (const n of wraps) { put(n - 4); const r = press("ArrowRight", 8, { shiftKey: true }); const l = press("ArrowLeft", 8, { shiftKey: true }); out.push([n, r, l]); } return out;`);
    for (const [n, r, l] of seen) {
      expect(r.map((a) => [a.anchor, a.head]), `across the wrap at ${n}`).toEqual(Array.from({ length: 8 }, (_, i) => [n - 4, n - 3 + i]));
      expect(l.map((a) => a.head)).toEqual(Array.from({ length: 8 }, (_, i) => n + 3 - i));
    }
    await e.close();
  });

  it("a word move that ends at a wrap lands at the start of the next line, as the arrows do", async () => {
    const e = await openEditor(text, "markdown", { settings: { general: { columnWidth: "narrow" } } });
    const wordMods = process.platform === "darwin" ? "{ altKey: true }" : "{ ctrlKey: true }";
    const seen = await inPage<[number, At][]>(e, `const out = []; for (const n of wraps) for (let p = n - 12; p < n; p++) { put(p); const a = press("ArrowRight", 1, ${wordMods})[0]; if (a.head === n) out.push([n, a]); } return out;`);
    // After a dash or hyphen, a word move ends right at the wrap.
    expect(seen.length).toBeGreaterThan(0);
    for (const [n, a] of seen) expect(a.side, `word move to the wrap at ${n}`).toBe(1);
    await e.close();
  });
});

describe("a title page in YAML front matter", () => {
  it("shows the front matter as the title page, and lines like Highland's after it as text", async () => {
    const text = "---\ntitle: A Story\nauthor: Someone\n---\n\nTitle: Not a title page\n\nText.\n";
    const e = await openEditor(text, "markdown");
    const classes = await e.page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((l) => [l.textContent, l.className]));
    const of = (t: string) => (classes.find(([c]) => c === t)?.[1] ?? "") as string;
    expect(of("title: A Story")).toContain("hl-title");
    expect(of("Title: Not a title page")).not.toContain("hl-title");
    await e.close();
  });
});

describe("completion", () => {
  it("offers the script's character names for a cue being typed", async () => {
    const text = "INT. KITCHEN - DAY\n\nBOBBY\nHi.\n\n";
    const e = await openEditor(text, "fountain");
    await e.select(text.length);
    await e.page.keyboard.type("BO", { delay: 40 });
    await e.page.waitForSelector(".cm-tooltip-autocomplete", { timeout: 5000 });
    expect(await e.page.locator(".cm-tooltip-autocomplete").innerText()).toContain("BOBBY");
    // CodeMirror ignores accepting for a moment after the list opens (interactionDelay, 75 ms).
    await e.page.waitForTimeout(150);
    await e.page.keyboard.press("Tab");
    expect(await e.text()).toBe(`${text}BOBBY`);
    await e.close();
  });
});

describe("edit rules", () => {
  it("puts a scene heading in capitals as it is typed", async () => {
    const e = await openEditor("INT. HALL - DAY\n\nAction.\n\n", "fountain");
    await e.page.keyboard.press(`${mod}+End`);
    await e.page.keyboard.type("int. kitchen - night", { delay: 20 });
    expect(await e.text()).toBe("INT. HALL - DAY\n\nAction.\n\nINT. KITCHEN - NIGHT");
    await e.close();
  });

  it("keeps a plain file's history line hidden and out of reach", async () => {
    const id = "<!-- highwater: 0123456789abcdef -->";
    const e = await openEditor(`Text.\n\n${id}\n`, "markdown", { settings: { backup: { linkPlainFiles: true } } });
    await e.page.keyboard.press(`${mod}+End`);
    await e.page.keyboard.type(" More.", { delay: 20 });
    const text = await e.text();
    expect(text.endsWith(`\n\n${id}\n`)).toBe(true);
    expect(text).toContain("More.");
    expect(await e.page.evaluate(() => document.querySelector(".cm-content")!.textContent!.includes("highwater:"))).toBe(false);
    await e.close();
  });

  it("refuses typing while comparing with a save", async () => {
    const e = await openEditor("The text now.\n", "markdown");
    await e.post({ type: "compare", base: "The text then.\n", hash: "0", at: 0 });
    await e.page.waitForTimeout(100);
    await e.select(4);
    await e.page.keyboard.type("x");
    expect(await e.text()).toBe("The text now.\n");
    await e.close();
  });
});

describe("Find", () => {
  it("shows how many matches there are, and which one is selected", async () => {
    const e = await openEditor("The cat sat.\n\nThe hat.\n\nThe end.\n", "markdown");
    await e.select(0);
    await e.page.keyboard.press(`${mod}+f`);
    await e.page.waitForSelector(".cm-search input[name=search]");
    const count = () => e.page.textContent(".cm-search .hl-search-count");
    await e.page.keyboard.type("the");
    await e.page.waitForFunction(() => document.querySelector(".hl-search-count")?.textContent === "3 matches");
    await e.page.keyboard.press("Enter");
    expect(await count()).toBe("1 of 3");
    await e.page.keyboard.press("Enter");
    expect(await count()).toBe("2 of 3");
    await e.page.keyboard.type("x");
    expect(await count()).toBe("No results");
    await e.close();
  });
});

describe("the end-to-end tests' typing", () => {
  it("types a burst letter by letter, each its own edit, and one undo takes it all back", async () => {
    const e = await openEditor("Start.\n", "markdown");
    await e.select(6);
    await e.post({ type: "testType", text: " One two" });
    await e.page.waitForFunction(() => (window as unknown as { highwaterTest: { posted: { type: string }[] } }).highwaterTest.posted.some((m) => m.type === "testTyped"));
    expect(await e.text()).toBe("Start. One two\n");
    expect((await e.posted()).filter((m) => m.type === "edit").length).toBe(8);
    await e.page.keyboard.press(`${mod}+z`);
    expect(await e.text()).toBe("Start.\n");
    await e.close();
  });
});

describe("words in the Highwater Editor", () => {
  // Highwater's one rule for words (@highwater/parser words.ts): apostrophes inside a word join it.
  const text = "Don’t say O'BRIEN's name, 'quoted' Jean-Luc—or naïve rock 'n' roll.\n";
  const wordMod = process.platform === "darwin" ? "Alt" : "Control";

  it("double-click selects the same word the rule finds, at every letter of every word", async () => {
    const e = await openEditor(text, "markdown");
    for (const w of wordsOf(text)) {
      for (let at = w.from; at < w.to; at++) {
        const box = await e.evaluate<{ x: number; y: number }>(`(v) => { const a = v.coordsAtPos(${at}, 1), b = v.coordsAtPos(${at + 1}, -1); return { x: (a.left + b.left) / 2, y: (a.top + a.bottom) / 2 }; }`);
        await e.page.mouse.dblclick(box.x, box.y);
        const s = await e.selection();
        expect([Math.min(s.anchor, s.head), Math.max(s.anchor, s.head)], `${w.text} at ${at}`).toEqual([w.from, w.to]);
      }
    }
    await e.close();
  });

  it("word moves and word deletion take a word with an apostrophe whole", async () => {
    const e = await openEditor(text, "markdown");
    await e.select(0);
    const stops: number[] = [];
    for (let k = 0; k < 6; k++) {
      await e.page.keyboard.press(`${wordMod}+ArrowRight`);
      stops.push((await e.selection()).head);
    }
    // Ends of "Don’t", "say", "O'BRIEN's", then the comma, "name"... as CodeMirror moves, with the rule's words.
    expect(stops.slice(0, 3)).toEqual([5, 9, 19]);
    await e.select(19);
    await e.page.keyboard.press(`${wordMod}+Backspace`);
    expect(await e.text()).toBe(text.replace("O'BRIEN's", ""));
    await e.close();
  });
});

describe("hidden elements", () => {
  // Every element with the hidden attribute is out of sight, whatever its own rules say (one rule, page.css).
  const shown = (page: import("playwright").Page) =>
    page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[hidden]")].filter((el) => getComputedStyle(el).display !== "none").map((el) => el.id || el.className || el.tagName));

  it("stay hidden in the editor, in every sidebar panel", async () => {
    const e = await openEditor("# Chapter\n\nText.\n", "markdown");
    expect(await e.page.locator("[hidden]").count()).toBeGreaterThan(5);
    expect(await shown(e.page)).toEqual([]);
    for (const panel of await e.page.$$eval("#sbicons [data-panel]", (b) => b.map((x) => (x as HTMLElement).dataset.panel!))) {
      await e.page.click(`#sbicons [data-panel="${panel}"]`);
      expect(await shown(e.page), panel).toEqual([]);
    }
    await e.close();
  });

  it("stay hidden in the Works view", async () => {
    const v = await openWorksView();
    await v.post({ type: "works", items: [], mirror: null, computer: "Desk", reveal: "Reveal in Finder" });
    await v.page.waitForFunction(() => !document.getElementById("worknote")!.classList.contains("sb-loading"));
    expect(await shown(v.page)).toEqual([]);
    await v.close();
  });
});

describe("the right-click menu", () => {
  const text = "She says don’t go, O'BRIEN.\n";
  const rightClick = async (e: Awaited<ReturnType<typeof openEditor>>, at: number) => {
    const box = await e.evaluate<{ x: number; y: number }>(`(v) => { const a = v.coordsAtPos(${at}, 1), b = v.coordsAtPos(${at + 1}, -1); return { x: (a.left + b.left) / 2, y: (a.top + a.bottom) / 2 }; }`);
    await e.page.mouse.click(box.x, box.y, { button: "right" });
  };
  const selected = async (e: Awaited<ReturnType<typeof openEditor>>) => {
    const s = await e.selection();
    return text.slice(Math.min(s.anchor, s.head), Math.max(s.anchor, s.head));
  };

  it("is shown over the text by VS Code, marked as the text's", async () => {
    const e = await openEditor(text, "markdown");
    expect(await e.page.evaluate(() => JSON.parse(document.getElementById("editor")!.dataset.vscodeContext!))).toEqual({ webviewSection: "text" });
    await e.close();
  });

  it("selects the word under the pointer first, by the word rule, as on a Mac, and keeps a selection clicked inside", async () => {
    const e = await openEditor(text, "markdown");
    await rightClick(e, text.indexOf("don’t") + 1);
    expect(await selected(e)).toBe("don’t");
    await rightClick(e, text.indexOf("O'BRIEN") + 3);
    expect(await selected(e)).toBe("O'BRIEN");
    await e.select(4, 14);
    await rightClick(e, 6);
    expect(await selected(e)).toBe("says don’t");
    await e.close();
  });

  it("still offers spelling guesses on a misspelled word", async () => {
    const e = await openEditor("The cat sat on teh mat.\n", "markdown");
    await e.post({ type: "spelling", on: true, words: [] });
    await e.page.waitForSelector(".hl-misspelled", { timeout: 15_000 });
    await rightClick(e, "The cat sat on teh mat.".indexOf("teh") + 1);
    await e.page.waitForSelector(".hl-spellmenu");
    await e.close();
  });
});

describe("the focus log (diagnostic)", () => {
  it("reports focus and the first key presses, by kind only, never the letters typed", async () => {
    const e = await openEditor("Text.\n", "markdown");
    await e.page.evaluate(() => { window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus")); });
    await e.page.keyboard.type("q");
    const lines = (await e.posted()).filter((m) => m.type === "focusLog").map((m) => (m as { text: string }).text);
    expect(lines.some((l) => l.startsWith("page window blur"))).toBe(true);
    expect(lines.some((l) => l.startsWith("page window focus"))).toBe(true);
    expect(lines.some((l) => l.startsWith("page keydown (a character)"))).toBe(true);
    expect(lines.join("\n")).not.toMatch(/\bq\b/);
    await e.close();
  });
});

describe("focus coming back", () => {
  // As the Focus Log showed after a desktop switch: the page's window has focus again, but nothing in it does.
  const loseElementFocus = (page: import("playwright").Page) =>
    page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.dispatchEvent(new Event("blur"));
    });

  it("returns to the text, with its selection, when the window is focused again", async () => {
    const e = await openEditor("The cat sat.\n", "markdown");
    await e.select(4, 7);
    await loseElementFocus(e.page);
    expect(await e.evaluate<boolean>("(v) => v.hasFocus")).toBe(false);
    await e.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(await e.evaluate<boolean>("(v) => v.hasFocus")).toBe(true);
    await e.page.keyboard.type("dog");
    expect(await e.text()).toBe("The dog sat.\n");
    await e.close();
  });

  it("returns to the text with the first key pressed, which goes into the text", async () => {
    const e = await openEditor("The cat sat.\n", "markdown");
    await e.select(4, 7);
    await loseElementFocus(e.page);
    await e.page.keyboard.type("dog");
    expect(await e.text()).toBe("The dog sat.\n");
    await e.close();
  });

  it("returns to the Scratchpad when that had it", async () => {
    const e = await openEditor("Text.\n", "markdown");
    await e.post({ type: "showPanel", panel: "scratchpad" });
    await e.page.click("#scratch");
    await e.page.keyboard.type("Note");
    await loseElementFocus(e.page);
    await e.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(await e.page.evaluate(() => document.activeElement?.id)).toBe("scratch");
    await e.close();
  });

  it("returns to the Works view's filter when that had it", async () => {
    const v = await openWorksView();
    await v.post({ type: "works", items: [], mirror: null, computer: "Desk", reveal: "Reveal in Finder" });
    await v.page.click("#workfilter");
    await loseElementFocus(v.page);
    await v.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(await v.page.evaluate(() => document.activeElement?.id)).toBe("workfilter");
    await v.close();
  });
});
