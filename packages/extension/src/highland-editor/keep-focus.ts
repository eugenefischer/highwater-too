/**
 * Keyboard focus comes back to where it was when the page's window gets focus again (EJ, 2026-12-01:
 * after switching to another desktop and back, typing did nothing until a click, though the
 * selection still showed). The Focus Log showed why: the page's window regained focus, then VS Code
 * moved focus away and back again within a few milliseconds, and the second time the page had
 * focus with nothing in it focused (the body), so key presses reached the page but not the text.
 *
 * So: whatever element last had focus (the text, the Scratchpad, a filter box…) gets it back when
 * the window is focused again, or at the latest when a key is pressed, as long as nothing else in
 * the page has focus and that element is still there to be seen. Focusing it in the key press
 * itself sends that key's typing to it. Both pages use this (the Highwater Editor's, the Works view's).
 */
export function keepFocus(): void {
  let last: HTMLElement | null = null;
  const nothingFocused = () => {
    const a = document.activeElement;
    return !a || a === document.body || a === document.documentElement;
  };
  document.addEventListener(
    "focusin",
    (e) => {
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && t !== document.documentElement) last = t;
    },
    true,
  );
  const restore = () => {
    if (!nothingFocused() || !last || !last.isConnected || last.getClientRects().length === 0) return;
    last.focus({ preventScroll: true });
  };
  window.addEventListener("focus", restore);
  window.addEventListener("keydown", restore, true);
}
