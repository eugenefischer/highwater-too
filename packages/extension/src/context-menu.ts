/**
 * The Highwater Editor's right-click menu (EJ, 2026-12-01: "the standard Mac contextual menu
 * options"). macOS's own items belong to native text views, and VS Code shows its own menu over a
 * webview, so Highwater adds its commands to that menu (package.json `webview/context`, over the
 * text only: page-html.ts marks the editor `webviewSection: text`), beside VS Code's Cut, Copy and
 * Paste: Look Up and Search with Google; Cut and Copy to Bin; Format (Bold, Italic, Underline);
 * Transformations (Upper and Lower Case); Speech (Start and Stop Speaking). As on a Mac, a right-click
 * outside the selection first selects the word under the pointer (word-moves.ts), so every item acts
 * on what was clicked.
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import * as vscode from "vscode";
import { wordAt } from "@highwater/parser";
import { activeOffsets } from "./surface.ts";

/** What the menu's items act on: the selected text, or with nothing selected the word at the cursor (Highwater's word rule). */
export function contextText(text: string, selections: readonly { anchor: number; head: number }[]): string {
  const parts = selections.map((s) => {
    const from = Math.min(s.anchor, s.head);
    const to = Math.max(s.anchor, s.head);
    if (from !== to) return text.slice(from, to);
    const w = wordAt(text, from);
    return w ? text.slice(w.from, w.to) : "";
  });
  return parts.filter((p) => p.trim()).join(" ").trim();
}

const current = (): string => {
  const a = activeOffsets();
  return a ? contextText(a.document.getText(), a.selections) : "";
};

let speaking: ChildProcess | undefined;

function stopSpeaking(): void {
  speaking?.kill();
  speaking = undefined;
}

export function registerContextMenu(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    // The Dictionary app at the word (macOS's Look Up shows the same entry in a popover).
    vscode.commands.registerCommand("highwater.lookUp", () => {
      const text = current();
      if (text) execFile("open", [`dict://${encodeURIComponent(text)}`], () => undefined);
    }),
    vscode.commands.registerCommand("highwater.searchWeb", () => {
      const text = current();
      if (text) void vscode.env.openExternal(vscode.Uri.parse(`https://www.google.com/search?q=${encodeURIComponent(text)}`));
    }),
    // macOS's own voice (`say`), as Edit ▸ Speech does in Mac apps.
    vscode.commands.registerCommand("highwater.startSpeaking", () => {
      const text = current();
      if (!text) return;
      stopSpeaking();
      const p = spawn("say", [], { stdio: ["pipe", "ignore", "ignore"] });
      p.on("error", () => undefined);
      p.on("exit", () => {
        if (speaking === p) speaking = undefined;
      });
      p.stdin?.end(text);
      speaking = p;
    }),
    vscode.commands.registerCommand("highwater.stopSpeaking", stopSpeaking),
    { dispose: stopSpeaking },
  );
}
