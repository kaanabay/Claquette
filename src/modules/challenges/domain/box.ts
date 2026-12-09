import type { StateCategory } from "@/modules/workflows/domain";

// "Öneri kutusu": a list without rounds where people suggest things to each other. Its page has two
// halves, what was suggested to the viewer and what they suggested, each person by person and split
// by where the suggestion stands. Suggestions between other people (a crowded group) are kept apart.

/** Where a suggestion in a box stands: waiting for an answer, accepted, finished, or rejected / given up. */
export type BoxStage = "waiting" | "toWatch" | "done" | "rejected";

export const BOX_STAGES: readonly BoxStage[] = ["waiting", "toWatch", "done", "rejected"];

export function boxStage(category: StateCategory): BoxStage {
  switch (category) {
    case "pending":
      return "waiting";
    case "active":
      return "toWatch";
    case "done":
      return "done";
    case "dropped":
      return "rejected";
  }
}

export type BoxPersonRef = { id: string; name: string };

export type BoxItem = {
  suggestedBy: BoxPersonRef | null;
  suggestedFor: BoxPersonRef | null;
  state: { category: StateCategory };
  createdAt: Date;
};

/** One person's suggestions (from them, or to them), by stage, newest first. */
export type BoxPerson<T extends BoxItem> = {
  person: BoxPersonRef;
  stages: Record<BoxStage, T[]>;
  total: number;
};

export type BoxView<T extends BoxItem> = {
  /** Suggested to the viewer, grouped by who suggested them. */
  received: BoxPerson<T>[];
  /** The viewer's own suggestions, grouped by whom they went to. */
  sent: BoxPerson<T>[];
  /** Between other people, newest first. */
  others: T[];
};

/**
 * Sorts a box's suggestions for `viewerId`. People come in the order that asks the most of the viewer:
 * the most suggestions waiting for an answer first, then the most recent suggestion, then by name.
 * A suggestion whose other side is gone (a deleted account) is left among the others.
 */
export function sortBox<T extends BoxItem>(items: readonly T[], viewerId: string): BoxView<T> {
  const newestFirst = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const received = new Map<string, BoxPerson<T>>();
  const sent = new Map<string, BoxPerson<T>>();
  const others: T[] = [];

  const add = (groups: Map<string, BoxPerson<T>>, person: BoxPersonRef, item: T) => {
    let group = groups.get(person.id);
    if (!group) {
      group = { person: { id: person.id, name: person.name }, stages: { waiting: [], toWatch: [], done: [], rejected: [] }, total: 0 };
      groups.set(person.id, group);
    }
    group.stages[boxStage(item.state.category)].push(item);
    group.total += 1;
  };

  for (const item of newestFirst) {
    const by = item.suggestedBy;
    const to = item.suggestedFor;
    if (to?.id === viewerId && by && by.id !== viewerId) add(received, by, item);
    else if (by?.id === viewerId && to && to.id !== viewerId) add(sent, to, item);
    else others.push(item);
  }

  return { received: ordered(received), sent: ordered(sent), others };
}

function ordered<T extends BoxItem>(groups: Map<string, BoxPerson<T>>): BoxPerson<T>[] {
  const latest = (group: BoxPerson<T>) => Math.max(...BOX_STAGES.flatMap((stage) => group.stages[stage].map((item) => item.createdAt.getTime())));
  return [...groups.values()].sort(
    (a, b) =>
      b.stages.waiting.length - a.stages.waiting.length ||
      latest(b) - latest(a) ||
      a.person.name.localeCompare(b.person.name, "tr"),
  );
}
