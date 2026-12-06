// The daily reminder (pure, no I/O): what is waiting for someone on their shared lists, as one push.
// It speaks only when something is new since the last one: a turn to suggest, a suggestion for them,
// or a round's item they haven't finished that ends within two days (and again on its last day).

import type { PushMessage } from "./domain";

export type ReminderTask =
  /** "Öneri sırası sende": the current round gives them a pick. */
  | { kind: "turn"; listId: string; listTitle: string; roundIndex: number; daysLeft: number | null }
  /** A suggestion made for them, waiting for "Kabul et" / "Reddet". */
  | { kind: "answer"; entryId: string; title: string; listTitle: string }
  /** A running round's item they haven't finished. */
  | { kind: "due"; entryId: string; title: string; listTitle: string; daysLeft: number | null };

/** A round's item is mentioned from this many days before its round ends. */
export const SOON_DAYS = 2;

type Stage = "new" | "soon" | "last";
const stageOf = (daysLeft: number | null): Stage =>
  daysLeft === null || daysLeft > SOON_DAYS ? "new" : daysLeft === 0 ? "last" : "soon";

/** What the reminder remembers having said about a task; a task in a new stage is news again. */
export function reminderKey(task: ReminderTask): string {
  switch (task.kind) {
    case "turn":
      return `turn:${task.listId}:${task.roundIndex}:${stageOf(task.daysLeft)}`;
    case "answer":
      return `answer:${task.entryId}`;
    case "due":
      return `due:${task.entryId}:${stageOf(task.daysLeft)}`;
  }
}

/** "2 gün kaldı", "yarın son gün", "bugün son gün". */
export function timeLeft(daysLeft: number): string {
  return daysLeft === 0 ? "bugün son gün" : daysLeft === 1 ? "yarın son gün" : `${daysLeft} gün kaldı`;
}

const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase("tr-TR") + text.slice(1);

function line(task: ReminderTask): string {
  switch (task.kind) {
    case "turn":
      return `Öneri sırası sende: ${task.listTitle}${task.daysLeft === null ? "" : ` · ${timeLeft(task.daysLeft)}`}`;
    case "answer":
      return `“${task.title}” önerisi cevabını bekliyor · ${task.listTitle}`;
    case "due":
      return `“${task.title}”: ${timeLeft(task.daysLeft ?? 0)} · ${task.listTitle}`;
  }
}

function single(task: ReminderTask): PushMessage {
  switch (task.kind) {
    case "turn":
      return {
        title: "Öneri sırası sende",
        body: `${task.listTitle}${task.daysLeft === null ? "" : ` · ${timeLeft(task.daysLeft)}`}`,
        url: `/challenges/${task.listId}?add=1`,
        tag: "reminder",
      };
    case "answer":
      return { title: "Bir öneri cevabını bekliyor", body: `“${task.title}” · ${task.listTitle}`, url: `/entries/${task.entryId}`, tag: "reminder" };
    case "due":
      return {
        title: capitalized(timeLeft(task.daysLeft ?? 0)),
        body: `“${task.title}” · ${task.listTitle}`,
        url: `/entries/${task.entryId}`,
        tag: "reminder",
      };
  }
}

// The most pressing first: fewest days left, then suggestions, then turns with time to spare.
const urgency = (task: ReminderTask) => (task.kind === "answer" ? SOON_DAYS + 0.5 : (task.daysLeft ?? 99));

const SHOWN = 3;

/**
 * Today's reminder for someone: `message` is null when nothing is new since the last reminder
 * (`remembered`, its keys); `keys` is what to remember now. Items with more than two days left are
 * left out: they are on the home page, and the reminder speaks of them when their time runs short.
 */
export function planReminder(tasks: readonly ReminderTask[], remembered: readonly string[]): { message: PushMessage | null; keys: string[] } {
  const current = tasks
    .filter((task) => task.kind !== "due" || (task.daysLeft !== null && task.daysLeft <= SOON_DAYS))
    .map((task) => ({ task, key: reminderKey(task) }))
    .filter((item, index, all) => all.findIndex((other) => other.key === item.key) === index);
  const keys = current.map((item) => item.key);
  const seen = new Set(remembered);
  const fresh = current.filter((item) => !seen.has(item.key));
  if (fresh.length === 0) return { message: null, keys };

  const byUrgency = (a: (typeof current)[number], b: (typeof current)[number]) => urgency(a.task) - urgency(b.task);
  const ordered = [...fresh.sort(byUrgency), ...current.filter((item) => seen.has(item.key)).sort(byUrgency)].map((item) => item.task);
  if (ordered.length === 1) return { message: single(ordered[0]), keys };
  const lines = ordered.slice(0, SHOWN).map(line);
  const rest = ordered.length - SHOWN;
  return {
    message: {
      title: `Seni bekleyen ${ordered.length} şey var`,
      body: [...lines, ...(rest > 0 ? [`ve ${rest} şey daha`] : [])].join("\n"),
      url: "/",
      tag: "reminder",
    },
    keys,
  };
}
