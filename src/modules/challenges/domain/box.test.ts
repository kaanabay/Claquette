import { describe, expect, it } from "vitest";
import type { StateCategory } from "@/modules/workflows/domain";
import { boxStage, sortBox } from "./box";

const kaan = { id: "kaan", name: "Kaan" };
const ayse = { id: "ayse", name: "Ayşe" };
const can = { id: "can", name: "Can" };

let clock = 0;
const item = (title: string, by: typeof kaan | null, to: typeof kaan | null, category: StateCategory) => ({
  title,
  suggestedBy: by,
  suggestedFor: to,
  state: { category },
  createdAt: new Date(2026, 11, 1, 0, 0, ++clock),
});
const titles = (items: readonly { title: string }[]) => items.map((entry) => entry.title);

describe("boxStage", () => {
  it("reads the stage from the state's category", () => {
    expect(boxStage("pending")).toBe("waiting");
    expect(boxStage("active")).toBe("toWatch");
    expect(boxStage("done")).toBe("done");
    expect(boxStage("dropped")).toBe("rejected");
  });
});

describe("sortBox", () => {
  it("splits what was suggested to the viewer from what they suggested, person by person", () => {
    const view = sortBox(
      [
        item("Pachinko", ayse, kaan, "pending"),
        item("Severance", ayse, kaan, "active"),
        item("Past Lives", ayse, kaan, "done"),
        item("Dune", kaan, ayse, "pending"),
        item("Tenet", kaan, ayse, "dropped"),
        item("Stoner", ayse, kaan, "active"),
      ],
      "kaan",
    );
    expect(view.received).toHaveLength(1);
    expect(view.received[0].person).toEqual(ayse);
    expect(view.received[0].total).toBe(4);
    expect(titles(view.received[0].stages.waiting)).toEqual(["Pachinko"]);
    // Newest first.
    expect(titles(view.received[0].stages.toWatch)).toEqual(["Stoner", "Severance"]);
    expect(titles(view.received[0].stages.done)).toEqual(["Past Lives"]);
    expect(view.sent).toHaveLength(1);
    expect(view.sent[0].person).toEqual(ayse);
    expect(titles(view.sent[0].stages.waiting)).toEqual(["Dune"]);
    expect(titles(view.sent[0].stages.rejected)).toEqual(["Tenet"]);
    expect(view.others).toEqual([]);
  });

  it("puts the person with the most suggestions waiting first, then the latest", () => {
    const view = sortBox(
      [
        item("A", ayse, kaan, "active"),
        item("B", can, kaan, "pending"),
        item("C", ayse, kaan, "done"),
        item("D", kaan, ayse, "active"),
        item("E", kaan, can, "active"),
      ],
      "kaan",
    );
    expect(view.received.map((group) => group.person.id)).toEqual(["can", "ayse"]);
    // Nothing waiting on either side: Can got the latest suggestion.
    expect(view.sent.map((group) => group.person.id)).toEqual(["can", "ayse"]);
  });

  it("keeps suggestions between other people, and those whose other side is gone, apart", () => {
    const view = sortBox([item("X", ayse, can, "pending"), item("Y", null, kaan, "pending"), item("Z", kaan, null, "active")], "kaan");
    expect(view.received).toEqual([]);
    expect(view.sent).toEqual([]);
    expect(titles(view.others)).toEqual(["Z", "Y", "X"]);
  });
});
