import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contextText } from "../src/context-menu.ts";

type Item = { command?: string; submenu?: string; when?: string; group?: string };
const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  contributes: { commands: { command: string }[]; submenus: { id: string; label: string }[]; menus: Record<string, Item[]> };
};

describe("the right-click menu's text", () => {
  const text = "She says don’t go, O'BRIEN.";
  it("is the selection, or the word at the cursor by Highwater's word rule", () => {
    expect(contextText(text, [{ anchor: 4, head: 8 }])).toBe("says");
    expect(contextText(text, [{ anchor: 12, head: 12 }])).toBe("don’t");
    expect(contextText(text, [{ anchor: 21, head: 21 }])).toBe("O'BRIEN");
    expect(contextText(text, [{ anchor: 18, head: 18 }])).toBe(""); // after the comma: no word touches it
    expect(contextText(text, [{ anchor: 0, head: 3 }, { anchor: 9, head: 14 }])).toBe("She don’t");
  });
});

describe("the right-click menu in package.json", () => {
  const { commands, submenus, menus } = manifest.contributes;
  const known = new Set(commands.map((c) => c.command));
  const items = menus["webview/context"] ?? [];

  it("shows only over the Highwater Editor's text, and every item is a command or submenu that exists", () => {
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.when, JSON.stringify(item)).toContain("webviewId == 'highwater.highlandEditor'");
      expect(item.when, JSON.stringify(item)).toContain("webviewSection == 'text'");
      if (item.command) expect(known.has(item.command), item.command).toBe(true);
      else expect(submenus.some((s) => s.id === item.submenu), item.submenu).toBe(true);
    }
    for (const s of submenus) for (const sub of menus[s.id] ?? []) expect(known.has(sub.command!), sub.command).toBe(true);
  });

  it("puts its items around VS Code's Cut, Copy and Paste (group 5_cutcopypaste)", () => {
    const groups = items.map((i) => i.group!.split("@")[0]!);
    expect(groups.every((g) => g !== "5_cutcopypaste")).toBe(true);
    expect(groups[0]! < "5_cutcopypaste" && groups.at(-1)! > "5_cutcopypaste").toBe(true);
  });
});
