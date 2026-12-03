import { canAcceptSuggestion } from "@/modules/challenges/domain/plan";
import type { SlotOption } from "@/modules/challenges/planning";
import { firstStateIn, type StateCategory } from "@/modules/workflows/domain";

/**
 * How the viewer answers a suggestion on its card. "state": the recipient of a personal suggestion
 * accepts it (the workflow's first "active" state) or rejects it (its first "dropped" state).
 * "plan": an idea in a planning list is accepted into a round of the viewer's choice, or rejected.
 * A missing state id means the workflow has no such step, so that button is left out.
 */
export type SuggestionAnswer =
  | { kind: "state"; acceptStateId: string | null; rejectStateId: string | null }
  | { kind: "plan"; rejectStateId: string | null };

/**
 * What a suggestion asks of the viewer, or null when it asks nothing: it isn't waiting any more,
 * it was put to someone else, it is the viewer's own idea, or it is a pool candidate (the pool
 * picks those). Group admins' extra powers stay on the item's page; the card answers for the
 * people the suggestion was put to. Callers ask only about lists that are active.
 */
export function answerOf(input: {
  viewerId: string;
  entry: { category: StateCategory; roundId: string | null; suggestedBy: string | null; suggestedFor: string | null };
  states: readonly { id: string; category: StateCategory; position: number }[];
  /** The list plans its rounds by hand: a suggestion is accepted by placing it in a round. */
  planning: boolean;
  isParticipant: boolean;
  /** Active participants: a lone one may accept their own idea. */
  participantCount: number;
}): SuggestionAnswer | null {
  const { viewerId, entry, states } = input;
  if (entry.category !== "pending") return null;
  if (entry.suggestedFor !== null && entry.suggestedFor !== viewerId) return null;
  const rejectStateId = firstStateIn(states, "dropped")?.id ?? null;

  if (input.planning) {
    const asked =
      entry.roundId === null &&
      canAcceptSuggestion({
        actorId: viewerId,
        suggestedBy: entry.suggestedBy,
        isParticipant: input.isParticipant,
        isGroupAdmin: false,
        participantCount: input.participantCount,
      });
    return asked ? { kind: "plan", rejectStateId } : null;
  }

  if (entry.suggestedFor !== viewerId) return null;
  const acceptStateId = firstStateIn(states, "active")?.id ?? null;
  return acceptStateId || rejectStateId ? { kind: "state", acceptStateId, rejectStateId } : null;
}

/** The rounds a planning list's idea can be accepted into (as on the list's "Öneriler"). */
export type PlanChoice = { options: SlotOption[]; defaultIndex: number | null; participantCount: number };

/** The notice after answering on a card; its "Geri al" puts the suggestion back. */
export const answeredNotice = (title: string, answer: "accept" | "reject") =>
  `“${title}” ${answer === "accept" ? "kabul edildi" : "reddedildi"}.`;
