/**
 * DIAGNOSTIC (0.6.93; to be removed once the problem is fixed). EJ, 2026-12-01: after switching to
 * another desktop and back, typing in the Highwater Editor does nothing until a click, though the
 * selection still shows. This records, in the Output panel's "Highwater Too: Focus Log", what VS
 * Code reports (the window's focus, which editor is active) and what the page reports
 * (focus-log-page.ts), so the cause is found from evidence rather than guessed. It never records the
 * text, or which letters were typed.
 */
import * as vscode from "vscode";

let channel: vscode.OutputChannel | undefined;

const stamp = () => {
  const d = new Date();
  return `${d.toTimeString().slice(0, 8)}.${String(d.getMilliseconds()).padStart(3, "0")}`;
};

export function focusLog(what: string): void {
  channel?.appendLine(`${stamp()}  ${what}`);
}

export function registerFocusLog(context: vscode.ExtensionContext): void {
  channel = vscode.window.createOutputChannel("Highwater Too: Focus Log");
  context.subscriptions.push(
    channel,
    vscode.window.onDidChangeWindowState((s) => focusLog(`VS Code window ${s.focused ? "focused" : "not focused"}${"active" in s ? `, ${(s as { active: boolean }).active ? "active" : "not active"}` : ""}`)),
    vscode.commands.registerCommand("highwater.showFocusLog", () => channel?.show(true)),
  );
  focusLog(`log started; VS Code window ${vscode.window.state.focused ? "focused" : "not focused"}`);
}

/** What one Highwater Editor tab does: active or not, visible or not, and what its page reports. */
export function watchPanelFocus(panel: vscode.WebviewPanel, name: () => string): vscode.Disposable {
  return panel.onDidChangeViewState(() => {
    try {
      focusLog(`editor ${name()}: ${panel.active ? "active" : "not active"}, ${panel.visible ? "visible" : "hidden"}`);
    } catch {
      // Closed.
    }
  });
}
