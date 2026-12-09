import { describe, expect, it } from "vitest";
import { badgeLabel, describeNotification, isNotifiable, notificationHref, notifiedEntry } from "./domain";

describe("isNotifiable", () => {
  it("keeps a box's suggestions between the two people they are between", () => {
    const entry = notifiedEntry({ entryId: "e", strategy: "box", suggestedBy: "kaan", suggestedFor: "ayse" });
    expect(isNotifiable("entry.suggested", { title: "Dune" }, "ayse", entry)).toBe(true);
    expect(isNotifiable("entry.state_changed", { title: "Dune", to: "Reddedildi" }, "kaan", entry)).toBe(true);
    expect(isNotifiable("entry.suggested", { title: "Dune" }, "deniz", entry)).toBe(false);
    // The same in a list with rounds reaches everyone taking part.
    const round = notifiedEntry({ entryId: "e", strategy: "open", suggestedBy: "kaan", suggestedFor: "ayse" });
    expect(isNotifiable("entry.suggested", { title: "Dune" }, "deniz", round)).toBe(true);
    expect(notifiedEntry({ entryId: null, strategy: "box", suggestedBy: null, suggestedFor: null })).toBeNull();
  });

  it("reaches only the activity's own audience when it names one (a deleted box suggestion)", () => {
    const data = { title: "Dune", audience: ["kaan", "ayse"] };
    expect(isNotifiable("entry.deleted", data, "ayse")).toBe(true);
    expect(isNotifiable("entry.deleted", data, "deniz")).toBe(false);
  });

  it("passes on what others did with items, notes and lists", () => {
    expect(isNotifiable("entry.suggested", { title: "Dune" })).toBe(true);
    expect(isNotifiable("note.added", {})).toBe(true);
    expect(isNotifiable("board.note_added", {})).toBe(true);
    expect(isNotifiable("round.started", { index: 2 })).toBe(true);
    expect(isNotifiable("member.joined", {})).toBe(true);
  });

  it("doesn't tell people what the app did because of their own change", () => {
    const completed = { title: "Dune", to: "Tamamlandı", automatic: true, by: "kaan" };
    expect(isNotifiable("entry.state_changed", completed, "kaan")).toBe(false);
    expect(isNotifiable("entry.state_changed", completed, "ayse")).toBe(true);
  });

  it("keeps quiet about settings and housekeeping", () => {
    expect(isNotifiable("challenge.updated", {})).toBe(false);
    expect(isNotifiable("workflow.created", {})).toBe(false);
    expect(isNotifiable("member.role_changed", {})).toBe(false);
  });

  it("tells finishing, giving up, passing and ratings, not starting", () => {
    expect(isNotifiable("progress.updated", { status: "completed", rating: null })).toBe(true);
    expect(isNotifiable("progress.updated", { status: "skipped", rating: null })).toBe(true);
    expect(isNotifiable("progress.updated", { status: "dropped", rating: null })).toBe(true);
    expect(isNotifiable("progress.updated", { status: null, rating: 8 })).toBe(true);
    expect(isNotifiable("progress.updated", { status: "in_progress", rating: null })).toBe(false);
    expect(isNotifiable("progress.updated", { status: "planned", rating: null })).toBe(false);
    expect(isNotifiable("progress.updated", { status: null, rating: null })).toBe(false);
  });
});

describe("describeNotification", () => {
  it("names the person by first name and says what they did", () => {
    expect(
      describeNotification({ type: "progress.updated", data: { title: "Dune", status: "completed" }, actorName: "Ayşe Yılmaz", forViewer: false }),
    ).toEqual({ actor: "Ayşe", text: "“Dune” ögesini bitirdi" });
  });

  it("speaks to the viewer about a suggestion meant for them", () => {
    expect(
      describeNotification({ type: "entry.suggested", data: { title: "Inception", recipientName: "Kaan" }, actorName: "Ayşe", forViewer: true }),
    ).toEqual({ actor: "Ayşe", text: "sana “Inception” önerdi" });
  });

  it("writes what the app did by itself as a sentence of its own", () => {
    expect(
      describeNotification({
        type: "entry.state_changed",
        data: { title: "Dune", to: "Tamamlandı", automatic: true },
        actorName: null,
        forViewer: false,
      }),
    ).toEqual({ actor: null, text: "“Dune” herkes bitirdiği için «Tamamlandı» oldu" });
  });
});

describe("notificationHref and badgeLabel", () => {
  it("leads to the item, else the list, else the group", () => {
    expect(notificationHref({ entryId: "e", challengeId: "c", groupId: "g" })).toBe("/entries/e");
    expect(notificationHref({ entryId: null, challengeId: "c", groupId: "g" })).toBe("/challenges/c");
    expect(notificationHref({ entryId: null, challengeId: null, groupId: "g" })).toBe("/groups/g");
  });

  it("caps the badge at 9+", () => {
    expect(badgeLabel(3)).toBe("3");
    expect(badgeLabel(12)).toBe("9+");
  });
});
