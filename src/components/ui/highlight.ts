// Lights up what was just added: cards and rows carry `data-highlight-id`, and the matching ones
// get `data-just-added` (animated in globals.css) for a moment. Client-only (touches the DOM).

import { toast } from "./toaster";

const VISIBLE_FOR_MS = 3000;
const WAIT_FOR_MS = 3000;

const isShown = (element: HTMLElement) => element.checkVisibility?.() ?? element.offsetParent !== null;

/** How often a hidden item is asked for again while the sections holding it open, one inside another. */
const REVEAL_EVERY_MS = 100;

/**
 * Marks the elements for these ids and scrolls the first one into view (unless `scroll` is false). The
 * page may still be rendering them (after a redirect or a refresh), so it waits up to a few seconds
 * (`wait`). Meanwhile `reveal` asks the page to bring them out (`useShowItem`); `onMissing` runs if
 * none shows in time.
 */
export function highlight(
  ids: readonly string[],
  { scroll = true, wait = WAIT_FOR_MS, reveal, onMissing }: { scroll?: boolean; wait?: number; reveal?: () => void; onMissing?: () => void } = {},
) {
  if (ids.length === 0 || typeof document === "undefined") return;
  const started = performance.now();
  let revealed = -Infinity;

  const tick = () => {
    const found = ids.flatMap((id) =>
      [...document.querySelectorAll<HTMLElement>(`[data-highlight-id="${CSS.escape(id)}"]`)].filter(isShown),
    );
    if (found.length === 0) {
      const now = performance.now();
      if (now - started >= wait) {
        onMissing?.();
        return;
      }
      if (reveal && now - revealed >= REVEAL_EVERY_MS) {
        revealed = now;
        reveal();
      }
      requestAnimationFrame(tick);
      return;
    }
    for (const element of found) {
      element.dataset.justAdded = "";
      setTimeout(() => delete element.dataset.justAdded, VISIBLE_FOR_MS);
    }
    if (!scroll) return;
    const first = found[0].getBoundingClientRect();
    if (first.top < 80 || first.bottom > window.innerHeight) found[0].scrollIntoView({ behavior: "smooth", block: "center" });
  };
  requestAnimationFrame(tick);
}

/**
 * After adding from a form that stays open: says so and lights up the new rows where they are, without
 * moving the page; the notice's "Göster" goes to them.
 */
export function announceAdded(message: string, ids: readonly string[]) {
  highlight(ids, { scroll: false });
  toast(message, ids.length > 0 ? { action: { label: "Göster", onClick: () => highlight(ids) } } : {});
}
