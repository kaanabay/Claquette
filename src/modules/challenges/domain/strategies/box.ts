import { z } from "zod";
import { defineStrategy } from "./types";

const configSchema = z.object({});

export type BoxConfig = z.infer<typeof configSchema>;

/** How a box reads wherever a list's kind and rule are named. */
export const BOX_LABEL = "Öneri kutusu · tursuz";

/**
 * "Öneri kutusu": a list with no rounds. Anyone taking part suggests an item to one other person, who
 * accepts or rejects it; what they accept is theirs to finish whenever they like. No dates, order,
 * limits or turns, and it never ends.
 */
export const boxStrategy = defineStrategy<BoxConfig>({
  key: "box",
  label: "Öneri kutusu",
  summary: "Tur yok. Herkes istediği kişiye öneri yapar; o kabul eder ya da reddeder, kabul ettiğini istediği zaman bitirir.",
  configSchema,
  configFields: [],
  roundless: true,

  planRound() {
    return [];
  },

  suggestionOptions({ userId, participants }) {
    const targets = participants.filter((participant) => participant.userId !== userId).map((participant) => participant.userId);
    if (targets.length === 0) return { allowed: false, reason: "Öneri yapabileceğin başka katılımcı yok." };
    return { allowed: true, placement: "direct", targets, remaining: null, initialCategory: "pending" };
  },

  describeConfig() {
    return BOX_LABEL;
  },
});
