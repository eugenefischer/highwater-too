import { afterAll, describe, expect, it } from "vitest";
import type { HistorySave, ToPage, WorkRow, WorkSaveRow } from "../src/highland-editor/messages.ts";
import { closeBrowser, openEditor, openWorksView } from "./harness.ts";

/** The Writing History and a work's saves are read a page at a time: scrolled to the end, each asks for older saves. */
afterAll(closeBrowser);

const saves = (n: number): HistorySave[] => Array.from({ length: n }, (_, k) => ({ hash: `h${k}`, at: Date.now() - k * 60_000, kind: "Autosave", note: "", delta: "+1", words: "100" }));
const history = (n: number, more: boolean): ToPage => ({ type: "history", title: "Doc.fountain", note: "", saves: saves(n), more, labelledOnly: false, state: "on", document: true, mirror: null, menu: [] });
const count = (posted: { type: string }[], type: string, pred: (m: Record<string, unknown>) => boolean = () => true) => posted.filter((m) => m.type === type && pred(m as unknown as Record<string, unknown>)).length;

describe("the Writing History, a page at a time", () => {
  it("asks once for older saves when scrolled to its end, shows them where the reader was, and stops when there are no more", async () => {
    const e = await openEditor("Text.\n", "fountain");
    await e.post({ type: "showPanel", panel: "history" });
    await e.post(history(200, true));
    await e.page.waitForSelector(".sb-older");
    expect(count(await e.posted(), "historyOlder")).toBe(0); // not yet at the end
    await e.page.evaluate(() => { const s = document.getElementById("histscroll")!; s.scrollTop = s.scrollHeight; });
    await e.page.waitForFunction(() => (window as unknown as { highwaterTest: { posted: { type: string }[] } }).highwaterTest.posted.some((m) => m.type === "historyOlder"));
    await e.page.evaluate(() => { const s = document.getElementById("histscroll")!; s.scrollTop -= 50; s.scrollTop = s.scrollHeight; });
    await e.page.waitForTimeout(100);
    expect(count(await e.posted(), "historyOlder"), "asked once until the list is shown again").toBe(1);
    const top = await e.page.evaluate(() => document.getElementById("histscroll")!.scrollTop);
    await e.post(history(400, false));
    await e.page.waitForFunction(() => document.querySelectorAll(".hist-row").length === 400);
    expect(await e.page.evaluate(() => document.getElementById("histscroll")!.scrollTop)).toBe(top);
    expect(await e.page.locator(".sb-older").count()).toBe(0);
    await e.page.evaluate(() => { const s = document.getElementById("histscroll")!; s.scrollTop = s.scrollHeight; });
    await e.page.waitForTimeout(100);
    expect(count(await e.posted(), "historyOlder"), "no more to ask for").toBe(1);
    await e.close();
  });
});

describe("a work's saves in the Works panel, a page at a time", () => {
  const rows: WorkRow[] = [{ i: 0, title: "Long Work", file: "Long.highland", at: Date.now(), words: "9,000", kind: "here" }];
  const workSaves = (n: number, more: boolean): ToPage => ({ type: "workSaves", i: 0, saves: saves(n).map(({ hash: _h, ...s }) => s as WorkSaveRow), more });

  it("asks for older saves when its list is scrolled to the end, and keeps the list's place", async () => {
    const v = await openWorksView({ height: 700 });
    await v.post({ type: "works", items: rows, mirror: null, computer: "Desk", reveal: "Reveal in Finder" });
    await v.page.waitForSelector(".work-card");
    await v.page.click(".work-card .sb-row-title");
    await v.post(workSaves(200, true));
    await v.page.waitForSelector(".work-saves .sb-older");
    await v.page.evaluate(() => { const b = document.querySelector<HTMLElement>(".work-saves")!; b.scrollTop = b.scrollHeight; });
    await v.page.waitForFunction(() => (window as unknown as { highwaterTest: { posted: { type: string; older?: boolean }[] } }).highwaterTest.posted.some((m) => m.type === "workSaves" && m.older === true));
    const top = await v.page.evaluate(() => document.querySelector<HTMLElement>(".work-saves")!.scrollTop);
    expect(top).toBeGreaterThan(0);
    await v.post(workSaves(400, false));
    await v.page.waitForFunction(() => document.querySelectorAll(".work-save").length === 400);
    expect(await v.page.evaluate(() => document.querySelector<HTMLElement>(".work-saves")!.scrollTop)).toBe(top);
    expect(await v.page.locator(".sb-older").count()).toBe(0);
    await v.close();
  });
});

describe("labels on saves (Label… in the Writing History)", () => {
  const labelled = (labels: Record<number, string>, o: { labelledOnly?: boolean; n?: number } = {}): ToPage => {
    const list = saves(o.n ?? 5).map((s, k) => (labels[k] ? { ...s, label: labels[k] } : s));
    return { type: "history", title: "Doc.fountain", note: "", saves: o.labelledOnly ? list.filter((s) => s.label) : list, more: false, labelledOnly: o.labelledOnly ?? false, state: "on", document: true, mirror: null, menu: [] };
  };
  const posts = async (e: Awaited<ReturnType<typeof openEditor>>) => (await e.posted()).filter((m) => m.type === "historyLabel") as { hash: string; label: string | null }[];
  const open = async () => {
    const e = await openEditor("Text.\n", "fountain");
    await e.post({ type: "showPanel", panel: "history" });
    await e.post(labelled({ 1: "Sent to agent" }));
    await e.page.waitForSelector(".hist-row");
    return e;
  };
  const labelButton = (e: Awaited<ReturnType<typeof openEditor>>, hash: string) => e.page.locator(`.hist-row[data-hash="${hash}"] .sb-row-tools button`).first();
  const select = (e: Awaited<ReturnType<typeof openEditor>>, hash: string) => e.page.locator(`.hist-row[data-hash="${hash}"] .sb-row-when`).click();

  it("shows a save's label under it, in the Writing History", async () => {
    const e = await open();
    expect(await e.page.locator(".hist-row .hist-label").allTextContents()).toEqual(["Sent to agent"]);
    expect(await e.page.locator('.hist-row[data-hash="h1"] .hist-label').count()).toBe(1);
    await e.close();
  });

  it("labels a save in place: Enter keeps the label, and the save shows it at once", async () => {
    const e = await open();
    await select(e, "h0");
    await labelButton(e, "h0").click();
    const box = e.page.locator(".hist-label-edit");
    await expect.poll(() => box.evaluate((b) => b === document.activeElement)).toBe(true);
    await e.page.keyboard.type("Draft   2 ");
    await e.page.keyboard.press("Enter");
    expect(await posts(e)).toEqual([{ type: "historyLabel", hash: "h0", label: "Draft 2" }]);
    expect(await e.page.locator('.hist-row[data-hash="h0"] .hist-label').textContent()).toBe("Draft 2");
    expect(await box.count()).toBe(0);
    await e.close();
  });

  it("changes a label, removes it when emptied, and leaves it as it was on Escape or a click away", async () => {
    const e = await open();
    await select(e, "h1");
    await labelButton(e, "h1").click();
    expect(await e.page.locator(".hist-label-edit").inputValue()).toBe("Sent to agent");
    await e.page.keyboard.type("Escaped");
    await e.page.keyboard.press("Escape");
    expect(await e.page.locator('.hist-row[data-hash="h1"] .hist-label').textContent()).toBe("Sent to agent");
    // Escape in the box doesn't also let go of the save.
    expect(await e.page.locator('.hist-row[data-hash="h1"]').getAttribute("class")).toContain("selected");
    await labelButton(e, "h1").click();
    await e.page.keyboard.type("Clicked away");
    await e.page.locator("#histtitle").click();
    expect(await e.page.locator('.hist-row[data-hash="h1"] .hist-label').textContent()).toBe("Sent to agent");
    await select(e, "h1");
    await labelButton(e, "h1").click();
    await e.page.keyboard.press("Backspace");
    await e.page.keyboard.press("Enter");
    expect(await e.page.locator('.hist-row[data-hash="h1"] .hist-label').count()).toBe(0);
    expect(await posts(e)).toEqual([{ type: "historyLabel", hash: "h1", label: null }]);
    await e.close();
  });

  it("keeps a label being typed when the list is drawn again (a save comes in meanwhile)", async () => {
    const e = await open();
    await select(e, "h2");
    await labelButton(e, "h2").click();
    await e.page.keyboard.type("Half typed");
    await e.post(labelled({ 1: "Sent to agent" }, { n: 6 }));
    await e.page.waitForFunction(() => document.querySelectorAll(".hist-row").length === 6);
    expect(await e.page.locator('.hist-row[data-hash="h2"] .hist-label-edit').inputValue()).toBe("Half typed");
    await e.page.keyboard.type(", done");
    await e.page.keyboard.press("Enter");
    expect(await posts(e)).toEqual([{ type: "historyLabel", hash: "h2", label: "Half typed, done" }]);
    await e.close();
  });

  it("lists only labelled saves when asked, says so, and goes back to all with Show All", async () => {
    const e = await open();
    await e.post(labelled({ 1: "Sent to agent", 3: "Draft 1" }, { labelledOnly: true }));
    await e.page.waitForFunction(() => document.querySelectorAll(".hist-row").length === 2);
    expect(await e.page.locator(".hist-row .hist-label").allTextContents()).toEqual(["Sent to agent", "Draft 1"]);
    expect(await e.page.locator(".hist-filter").textContent()).toContain("Labelled saves only");
    await e.page.locator(".hist-filter-all").click();
    expect((await e.posted()).filter((m) => m.type === "historyCommand").at(-1)).toEqual({ type: "historyCommand", command: "allSaves" });
    await e.close();
  });

  it("explains labels in the Writing History's help", async () => {
    const e = await open();
    await e.page.locator("#histhelp").click();
    const help = e.page.locator("#sbhelp");
    await help.waitFor();
    const text = (await help.textContent()) ?? "";
    for (const part of ["A save you’ve labelled shows its label in bold beneath it.", "Label, compare or go back", "Label names the save", "Label Current Version", "Show Only Labelled Saves"]) expect(text).toContain(part);
    // The Label item has the tag the save's button shows.
    expect(await help.locator("li", { hasText: "Label names the save" }).locator("svg").count()).toBe(1);
    await e.close();
  });

  it("names the label in the Compare bar", async () => {
    const e = await openEditor("Text.\nMore.\n", "fountain");
    await e.post({ type: "compare", base: "Text.\n", hash: "h1", at: new Date(2026, 11, 3, 14, 2).getTime(), label: "Sent to agent" });
    await e.page.waitForSelector("#cmpbar:not([hidden])");
    expect(await e.page.locator("#cmpbar .cmp-what").textContent()).toMatch(/^Comparing with Sent to agent, Dec 3, 2:02/);
    await e.close();
  });
});

describe("labels in the Works panel", () => {
  it("shows a save's label under it in the selected work's saves", async () => {
    const v = await openWorksView({ height: 700 });
    await v.post({ type: "works", items: [{ i: 0, title: "Novel", file: "Novel.highland", at: Date.now(), words: "9,000", kind: "here" }], mirror: null, computer: "Desk", reveal: "Reveal in Finder" });
    await v.page.waitForSelector(".work-card");
    await v.page.click(".work-card .sb-row-title");
    await v.post({ type: "workSaves", i: 0, saves: saves(3).map(({ hash: _h, ...s }, k) => (k === 1 ? { ...s, label: "Sent to agent" } : s)), more: false });
    await v.page.waitForSelector(".work-save-label");
    expect(await v.page.locator(".work-save-label").allTextContents()).toEqual(["Sent to agent"]);
    await v.close();
  });
});
