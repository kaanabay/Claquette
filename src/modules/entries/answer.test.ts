import { describe, expect, it } from "vitest";
import { answeredNotice, answerOf } from "./answer";

const states = [
  { id: "suggested", category: "pending", position: 0 },
  { id: "reading", category: "active", position: 2 },
  { id: "accepted", category: "active", position: 1 },
  { id: "done", category: "done", position: 3 },
  { id: "rejected", category: "dropped", position: 4 },
] as const;

const base = {
  viewerId: "ayse",
  entry: { category: "pending", roundId: "r1", suggestedBy: "kaan", suggestedFor: "ayse" },
  states,
  planning: false,
  isParticipant: true,
  participantCount: 2,
} as const;

describe("answerOf", () => {
  it("lets the recipient of a personal suggestion accept it into the first active step, or reject it", () => {
    expect(answerOf(base)).toEqual({ kind: "state", acceptStateId: "accepted", rejectStateId: "rejected" });
  });

  it("asks nothing of anyone else, nor once the suggestion is answered", () => {
    expect(answerOf({ ...base, viewerId: "kaan" })).toBeNull();
    expect(answerOf({ ...base, viewerId: "deniz" })).toBeNull();
    expect(answerOf({ ...base, entry: { ...base.entry, category: "active" } })).toBeNull();
    expect(answerOf({ ...base, entry: { ...base.entry, category: "dropped" } })).toBeNull();
  });

  it("leaves pool candidates and group-wide items to the pool", () => {
    expect(answerOf({ ...base, entry: { ...base.entry, roundId: null, suggestedFor: null } })).toBeNull();
  });

  it("offers only the steps the workflow has", () => {
    const noDropped = states.filter((state) => state.category !== "dropped");
    expect(answerOf({ ...base, states: noDropped })).toEqual({ kind: "state", acceptStateId: "accepted", rejectStateId: null });
    expect(answerOf({ ...base, states: states.filter((state) => state.category === "pending") })).toBeNull();
  });

  it("puts an idea in a planning list to the others, who accept it into a round", () => {
    const idea = { ...base, planning: true, entry: { ...base.entry, roundId: null, suggestedFor: null } };
    expect(answerOf(idea)).toEqual({ kind: "plan", rejectStateId: "rejected" });
    expect(answerOf({ ...idea, viewerId: "kaan" })).toBeNull();
    expect(answerOf({ ...idea, viewerId: "kaan", participantCount: 1 })).toEqual({ kind: "plan", rejectStateId: "rejected" });
    expect(answerOf({ ...idea, isParticipant: false })).toBeNull();
    expect(answerOf({ ...idea, entry: { ...idea.entry, roundId: "r1" } })).toBeNull();
  });

  it("says what happened, for the notice", () => {
    expect(answeredNotice("Persona", "accept")).toBe("“Persona” kabul edildi.");
    expect(answeredNotice("Persona", "reject")).toBe("“Persona” reddedildi.");
  });
});
