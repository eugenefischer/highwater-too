import { afterAll, describe, expect, it } from "vitest";
import type { HistorySave, ToPage, WorkRow, WorkSaveRow } from "../src/highland-editor/messages.ts";
import { closeBrowser, openEditor, openWorksView } from "./harness.ts";

/** The Writing History and a work's saves are read a page at a time: scrolled to the end, each asks for older saves. */
afterAll(closeBrowser);

const saves = (n: number): HistorySave[] => Array.from({ length: n }, (_, k) => ({ hash: `h${k}`, at: Date.now() - k * 60_000, kind: "Autosave", note: "", delta: "+1", words: "100" }));
const history = (n: number, more: boolean): ToPage => ({ type: "history", title: "Doc.fountain", note: "", saves: saves(n), more, state: "on", document: true, mirror: null, menu: [] });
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
