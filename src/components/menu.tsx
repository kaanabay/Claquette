"use client";

import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A dropdown menu: a native `<details>` whose panel opens leftwards from its trigger, so it belongs at the
 * end of its row. It needs no state of its own; `MenuBehavior` (mounted once in the app layout) closes
 * every open menu when the viewer clicks or tabs elsewhere, presses Escape, opens another menu or picks
 * an item. A button that works inside the menu (opening a field in it, say) sits in a `data-menu-stay`
 * element, so it leaves the menu open. Inside a box that clips (a dialog that scrolls), the panel floats
 * over the box instead of being cut off by it. Plain `<details>` (a spoiler, a settings section) are not
 * menus and stay as they are.
 */
export function Menu({
  trigger,
  label,
  title,
  summaryClassName,
  panelClassName,
  className,
  children,
}: {
  trigger: ReactNode;
  /** Accessible name of the trigger when it is only an icon. */
  label?: string;
  /** Tooltip of an icon-only trigger. */
  title?: string;
  summaryClassName?: string;
  panelClassName?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details data-menu className={cn("relative", className)}>
      <summary className={cn("cursor-pointer list-none", summaryClassName)} aria-label={label} title={title}>
        {trigger}
      </summary>
      <div
        data-menu-panel
        className={cn(
          "absolute right-0 z-20 mt-2 flex w-56 flex-col gap-1 rounded-xl border bg-card p-2 text-sm shadow-lg",
          panelClassName,
        )}
      >
        {children}
      </div>
    </details>
  );
}

const OPEN_MENU = "details[data-menu][open]";
/** The least room kept between a floating panel and the window's edges. */
const EDGE = 8;

const panelOf = (menu: HTMLDetailsElement) => menu.querySelector<HTMLElement>(":scope > [data-menu-panel]");

/** Whether something around the menu cuts off what overflows it (a dialog that scrolls, say); the page itself doesn't. */
function insideClippingBox(menu: HTMLDetailsElement) {
  for (let box = menu.parentElement; box && box !== document.body && box !== document.documentElement; box = box.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(box);
    if (overflowX !== "visible" || overflowY !== "visible") return true;
  }
  return false;
}

/**
 * Floats an open menu's panel over the box that would cut it off: fixed coordinates beside its trigger, leftwards
 * as usual, below it, or above when there is more room there, and scrolling inside when even that is too little.
 */
function float(menu: HTMLDetailsElement) {
  const summary = menu.querySelector<HTMLElement>(":scope > summary");
  const panel = panelOf(menu);
  if (!summary || !panel) return;
  const style = panel.style;
  Object.assign(style, { position: "fixed", top: "0px", left: "0px", right: "auto", maxHeight: "", overflowY: "" });
  // Where (0, 0) lands (the window's corner, unless an ancestor makes its own frame) and the panel's own size.
  const origin = panel.getBoundingClientRect();
  const anchor = summary.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(panel).marginTop) || 0;
  const { clientWidth, clientHeight } = document.documentElement;
  const below = clientHeight - EDGE - anchor.bottom - gap;
  const above = anchor.top - gap - EDGE;
  const upwards = origin.height > below && above > below;
  const room = Math.max(upwards ? above : below, 0);
  const height = Math.min(origin.height, room);
  const top = upwards ? anchor.top - gap - height : anchor.bottom + gap;
  const left = Math.max(EDGE, Math.min(anchor.right - origin.width, clientWidth - EDGE - origin.width));
  style.top = `${top - origin.top}px`;
  style.left = `${left - origin.left}px`;
  if (origin.height > room) Object.assign(style, { maxHeight: `${room}px`, overflowY: "auto" });
}

/** Closes every open `Menu` except the one holding `keep`; `focus` returns focus to the closed menu's trigger. */
function closeMenus(keep: EventTarget | null, focus = false) {
  for (const menu of document.querySelectorAll<HTMLDetailsElement>(OPEN_MENU)) {
    if (keep instanceof Node && menu.contains(keep)) continue;
    menu.open = false;
    if (focus) menu.querySelector("summary")?.focus();
  }
}

/** Document-wide behaviour of every `Menu` on the page. Renders nothing; mount it once per layout. */
export function MenuBehavior() {
  useEffect(() => {
    // `toggle` does not bubble; the capture phase still sees it. Opening one menu closes the others.
    const onToggle = (event: Event) => {
      const menu = event.target;
      if (menu instanceof HTMLDetailsElement && menu.matches(OPEN_MENU)) closeMenus(menu);
    };
    // A click or a tab anywhere else closes the menu, even on a spot that takes no focus.
    const onPointerDown = (event: PointerEvent) => closeMenus(event.target);
    const onFocusIn = (event: FocusEvent) => closeMenus(event.target);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenus(null, true);
    };
    // Picking an item (a link, a button) closes the menu; the page may stay mounted after navigating.
    // Buttons in a `data-menu-stay` element work inside the menu and leave it open.
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const pick = event.target.closest("a[href], button");
      if (!pick || pick.closest("summary, [data-menu-stay]")) return;
      const menu = pick.closest<HTMLDetailsElement>(OPEN_MENU);
      if (menu) menu.open = false;
    };
    // A menu inside a box that clips floats over it (`float`): placed as it opens, before the browser paints (a
    // mutation observer runs before that; `toggle` may come after), and again when the page or the box scrolls,
    // the window changes size or the panel's content does (lists that load, a field that opens).
    let floating: HTMLDetailsElement | null = null;
    const settle = () => {
      if (floating?.isConnected && floating.open) float(floating);
    };
    const resized = new ResizeObserver(() => requestAnimationFrame(settle));
    const land = () => {
      const panel = floating && panelOf(floating);
      if (panel) {
        resized.unobserve(panel);
        panel.style.cssText = "";
      }
      floating = null;
    };
    const opened = new MutationObserver((records) => {
      for (const { target } of records) {
        if (!(target instanceof HTMLDetailsElement) || !target.matches("details[data-menu]")) continue;
        if (target === floating && !target.open) land();
        if (target.open && insideClippingBox(target)) {
          land();
          floating = target;
          float(target);
          const panel = panelOf(target);
          if (panel) resized.observe(panel);
        }
      }
    });
    const onScroll = (event: Event) => {
      // Scrolling inside the panel (a long list in it) moves nothing.
      const panel = floating && panelOf(floating);
      if (!(panel && event.target instanceof Node && panel.contains(event.target))) settle();
    };
    opened.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", settle);
    document.addEventListener("toggle", onToggle, true);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick);
    return () => {
      opened.disconnect();
      resized.disconnect();
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", settle);
      document.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick);
    };
  }, []);
  return null;
}
