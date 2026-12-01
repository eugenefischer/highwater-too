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
    await e.page.keyboard.type("scratch", { delay: 20 });
    await e.page.keyboard.press(`${mod}+z`);
    expect(await e.page.evaluate(() => document.querySelector("textarea")!.value)).toBe("");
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

describe("the cursor at a wrapped line", () => {
  const para = "The person he spoke to first, he later recalled, was Diana Glampers. He hadn't put nametags in his ambient, like most did, he just remembered her introduction with a kind of startled pleasure that someone would bother to say her whole name aloud at a party like this one, where nobody did.";
  // Wraps after a dash or hyphen with no space (EJ's "a seat —whatever"), and inside a word too long for a line.
  const dashes = "In other people's it might have been a voice, or a change in the lighting, or a virtual butler escorting them to a seat —whatever they wanted the world to look and sound like—using only fabricator-scale hardware, well-known, self-evident, half-remembered, never-to-be-repeated, —and so on— Pneumonoultramicroscopicsilicovolcanoconiosispneumonoultramicroscopicsilicovolcanoconiosis ends it.";
  for (const columnWidth of ["narrow", "medium", "wide"]) {
    it(`stops at both sides of every wrap, after a space, a dash or a hyphen, or inside a word (${columnWidth} column)`, async () => {
      const e = await openEditor(`# Chapter\n\n${para}\n\n${para.replace(/ /g, "  ")}\n\n${dashes}\n`, "markdown", { settings: { general: { columnWidth } } });
      const wraps = await e.evaluate<number[]>(`(v) => { const d = v.state.doc.toString(); const out = [];
        for (let p = 1; p < d.length; p++) { const a = v.coordsAtPos(p, -1), b = v.coordsAtPos(p, 1); if (a && b && b.top - a.top > 3 && d[p - 1] !== "\\n") out.push(p); } return out; }`);
      const text = await e.text();
      expect(wraps.length).toBeGreaterThan(3);
      // The dash paragraph has wraps after something other than a space at every width.
      expect(wraps.some((n) => text[n - 1] !== " ")).toBe(true);
      for (const n of wraps) {
        await e.select(n - 1);
        const seen: [number, number][] = [];
        for (const k of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowLeft"]) {
          await e.page.keyboard.press(k);
          const s = await e.selection();
          seen.push([s.head, s.assoc]);
        }
        expect(seen, `wrap at ${n} after ${JSON.stringify(text.slice(n - 3, n))}`).toEqual([
          [n, -1],
          [n, 1],
          [n + 1, -1],
          [n, 1],
          [n, -1],
          [n - 1, 1],
        ]);
      }
      await e.close();
    });
  }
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
