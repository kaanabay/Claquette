"use client";

import { useSyncExternalStore } from "react";

// The media type an add form starts on: the one last chosen in that form (a list, the diary, a
// shared list), else the one last chosen anywhere. Kept in the browser, like folds; the server
// renders the first type and the remembered one takes over once the page runs.

const PREFIX = "claquette:media-type:";
const LAST = `${PREFIX}last`;
const CHANGED = "claquette:media-type";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(PREFIX + key) ?? window.localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

/** The type last chosen for `key` (or anywhere); null on the server, without storage or without a key. */
export function useRememberedType(key: string | undefined): string | null {
  return useSyncExternalStore(
    subscribe,
    () => (key ? read(key) : null),
    () => null,
  );
}

/** Remembers a choice for `key` and as the last one anywhere. */
export function rememberType(key: string | undefined, slug: string) {
  if (!key) return;
  try {
    window.localStorage.setItem(PREFIX + key, slug);
    window.localStorage.setItem(LAST, slug);
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    // Storage blocked (private window): the choice lasts while the form is open.
  }
}
