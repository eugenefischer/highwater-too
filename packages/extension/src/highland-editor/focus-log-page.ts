/**
 * DIAGNOSTIC, the page's half of focus-log.ts (0.6.93; to be removed once the problem is fixed):
 * the page's window gaining and losing focus, the document's visibility, which element has focus,
 * and the first few key presses after each of those, with whether they reach the text. Key
 * presses are recorded by kind only ("a letter"), never which letter.
 */
import type { EditorView } from "@codemirror/view";
import type { FromPage } from "./messages.ts";

const describe = (el: Element | null): string => {
  if (!el) return "nothing";
  const h = el as HTMLElement;
  const cls = typeof h.className === "string" && h.className ? `.${h.className.trim().split(/\s+/)[0]}` : "";
  return `${el.tagName.toLowerCase()}${h.id ? `#${h.id}` : ""}${cls}`;
};

export function installFocusLog(post: (msg: FromPage) => void, view: () => EditorView | null): void {
  const send = (event: string, extra = "") => {
    const v = view();
    const sel = v ? (v.state.selection.main.empty ? "cursor" : "selection") : "no editor";
    post({ type: "focusLog", text: `page ${event}${extra ? ` ${extra}` : ""} | document has focus: ${document.hasFocus()}, focused element: ${describe(document.activeElement)}, editor has focus: ${v?.hasFocus ?? false}, ${sel}` });
  };
  // The first few key presses after each focus event, to see whether typing reaches the page and the text.
  let keysLeft = 0;
  const watch = (event: string, extra = "") => {
    keysLeft = 3;
    send(event, extra);
  };
  window.addEventListener("focus", () => watch("window focus"));
  window.addEventListener("blur", () => watch("window blur"));
  document.addEventListener("visibilitychange", () => watch("visibility", document.visibilityState));
  document.addEventListener("focusin", (e) => send("focusin", describe(e.target as Element)), true);
  document.addEventListener("focusout", (e) => send("focusout", `${describe(e.target as Element)} → ${describe(e.relatedTarget as Element | null)}`), true);
  window.addEventListener(
    "keydown",
    (e) => {
      if (keysLeft <= 0) return;
      keysLeft--;
      send("keydown", e.key.length === 1 ? "(a character)" : `(${e.key})`);
    },
    true,
  );
  document.addEventListener(
    "beforeinput",
    (e) => {
      if (keysLeft <= 0) return;
      send("beforeinput", (e as InputEvent).inputType);
    },
    true,
  );
  send("loaded");
}
