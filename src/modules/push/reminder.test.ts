import { describe, expect, it } from "vitest";
import { planReminder, reminderKey, timeLeft, type ReminderTask } from "./reminder";

const turn = (daysLeft: number | null): ReminderTask => ({ kind: "turn", listId: "c1", listTitle: "Haftanın filmi", roundIndex: 3, daysLeft });
const answer: ReminderTask = { kind: "answer", entryId: "e1", title: "Inception", listTitle: "Film gecesi" };
const due = (entryId: string, daysLeft: number | null, title = "Dune"): ReminderTask => ({
  kind: "due",
  entryId,
  title,
  listTitle: "Kitap kulübü",
  daysLeft,
});

describe("timeLeft", () => {
  it("counts down to the last day", () => {
    expect(timeLeft(2)).toBe("2 gün kaldı");
    expect(timeLeft(1)).toBe("yarın son gün");
    expect(timeLeft(0)).toBe("bugün son gün");
  });
});

describe("reminderKey", () => {
  it("changes when a task's time runs short, and on its last day", () => {
    expect(reminderKey(turn(null))).toBe("turn:c1:3:new");
    expect(reminderKey(turn(5))).toBe("turn:c1:3:new");
    expect(reminderKey(turn(2))).toBe("turn:c1:3:soon");
    expect(reminderKey(turn(1))).toBe("turn:c1:3:soon");
    expect(reminderKey(turn(0))).toBe("turn:c1:3:last");
    expect(reminderKey(answer)).toBe("answer:e1");
    expect(reminderKey(due("e2", 2))).toBe("due:e2:soon");
  });
});

describe("planReminder", () => {
  it("stays quiet with nothing waiting", () => {
    expect(planReminder([], [])).toEqual({ message: null, keys: [] });
  });

  it("speaks of a single task on its own", () => {
    expect(planReminder([turn(null)], []).message).toEqual({
      title: "Öneri sırası sende",
      body: "Haftanın filmi",
      url: "/challenges/c1?add=1",
      tag: "reminder",
    });
    expect(planReminder([turn(4)], []).message?.body).toBe("Haftanın filmi · 4 gün kaldı");
    expect(planReminder([answer], []).message).toEqual({
      title: "Bir öneri cevabını bekliyor",
      body: "“Inception” · Film gecesi",
      url: "/entries/e1",
      tag: "reminder",
    });
    expect(planReminder([due("e2", 2)], []).message).toEqual({ title: "2 gün kaldı", body: "“Dune” · Kitap kulübü", url: "/entries/e2", tag: "reminder" });
    expect(planReminder([due("e2", 0)], []).message?.title).toBe("Bugün son gün");
  });

  it("leaves out items with time to spare and open-ended turns", () => {
    expect(planReminder([due("e2", 3), due("e3", null)], [])).toEqual({ message: null, keys: [] });
  });

  it("says nothing new twice", () => {
    const first = planReminder([turn(5), answer], []);
    expect(first.message).not.toBeNull();
    expect(planReminder([turn(4), answer], first.keys)).toEqual({ message: null, keys: first.keys });
  });

  it("speaks again when time runs short, and lists the rest too, the new and most pressing first", () => {
    const yesterday = planReminder([turn(3), answer], []).keys;
    const today = planReminder([turn(2), answer, due("e2", 1)], yesterday);
    expect(today.message).toEqual({
      title: "Seni bekleyen 3 şey var",
      body: ["“Dune”: yarın son gün · Kitap kulübü", "Öneri sırası sende: Haftanın filmi · 2 gün kaldı", "“Inception” önerisi cevabını bekliyor · Film gecesi"].join(
        "\n",
      ),
      url: "/",
      tag: "reminder",
    });
    expect(today.keys).toEqual(["turn:c1:3:soon", "answer:e1", "due:e2:soon"]);
  });

  it("forgets what is no longer waiting", () => {
    const first = planReminder([answer], []);
    expect(planReminder([], first.keys)).toEqual({ message: null, keys: [] });
    // The same suggestion waiting again later is news again.
    expect(planReminder([answer], []).message).not.toBeNull();
  });

  it("shows three and counts the rest", () => {
    const plan = planReminder([due("a", 0, "A"), due("b", 1, "B"), due("c", 2, "C"), due("d", 2, "D"), due("e", 2, "E")], []);
    expect(plan.message?.title).toBe("Seni bekleyen 5 şey var");
    expect(plan.message?.body.split("\n")).toEqual([
      "“A”: bugün son gün · Kitap kulübü",
      "“B”: yarın son gün · Kitap kulübü",
      "“C”: 2 gün kaldı · Kitap kulübü",
      "ve 2 şey daha",
    ]);
  });

  it("names each task once", () => {
    expect(planReminder([due("e2", 2), due("e2", 2)], []).keys).toEqual(["due:e2:soon"]);
  });
});
