import { describe, expect, it } from "vitest";
import {
  busiestDay,
  dayMonth,
  dayRange,
  doneVerb,
  groupYear,
  longestStreak,
  storyKey,
  storyPush,
  storySlides,
  storyYear,
  typeLine,
  yearIsRunning,
} from "./domain";

describe("storyYear", () => {
  it("opens on 30 December for the year that ends", () => {
    expect(storyYear("2026-12-29")).toBeNull();
    expect(storyYear("2026-12-30")).toBe("2026");
    expect(storyYear("2026-12-31")).toBe("2026");
  });

  it("stays through 15 January for the year before", () => {
    expect(storyYear("2027-01-01")).toBe("2026");
    expect(storyYear("2027-01-15")).toBe("2026");
    expect(storyYear("2027-01-16")).toBeNull();
  });

  it("is closed the rest of the year, every year", () => {
    expect(storyYear("2026-12-16")).toBeNull();
    expect(storyYear("2027-06-01")).toBeNull();
    expect(storyYear("2030-12-30")).toBe("2030");
  });

  it("knows when the year is still running", () => {
    expect(yearIsRunning("2026", "2026-12-31")).toBe(true);
    expect(yearIsRunning("2026", "2027-01-02")).toBe(false);
  });
});

describe("the story's notification", () => {
  it("leads to the story and says nothing of it", () => {
    expect(storyPush("2026")).toEqual({
      title: "2026 hikâyen hazır",
      body: "Bir yılın kısa bir özeti seni bekliyor. 15 Ocak'a kadar burada.",
      url: "/story",
      tag: "story",
    });
    expect(storyKey("2026")).toBe("story:2026");
  });
});

describe("longestStreak", () => {
  it("finds the longest run of days in a row", () => {
    expect(longestStreak(["2026-03-12", "2026-03-13", "2026-03-13", "2026-03-14", "2026-05-01", "2026-05-02"])).toEqual({
      days: 3,
      from: "2026-03-12",
      to: "2026-03-14",
    });
  });

  it("crosses months and keeps the earliest of a tie", () => {
    expect(longestStreak(["2026-03-01", "2026-02-28", "2026-07-01", "2026-07-02"])).toEqual({ days: 2, from: "2026-02-28", to: "2026-03-01" });
  });

  it("says nothing of single days", () => {
    expect(longestStreak(["2026-01-01", "2026-01-03"])).toBeNull();
    expect(longestStreak([])).toBeNull();
  });
});

describe("busiestDay", () => {
  it("is the day with the most, the earliest of a tie", () => {
    expect(busiestDay(["2026-04-02", "2026-04-02", "2026-01-05", "2026-01-05", "2026-03-01"])).toEqual({ day: "2026-01-05", count: 2 });
  });

  it("needs two on one day", () => {
    expect(busiestDay(["2026-01-01", "2026-01-02"])).toBeNull();
  });
});

describe("words", () => {
  it("names days and runs of days", () => {
    expect(dayMonth("2026-03-12")).toBe("12 Mart");
    expect(dayRange("2026-03-12", "2026-03-17")).toBe("12–17 Mart");
    expect(dayRange("2026-02-28", "2026-03-03")).toBe("28 Şubat – 3 Mart");
  });

  it("says what was done per type", () => {
    expect(doneVerb("movie")).toBe("izledin");
    expect(doneVerb("book")).toBe("okudun");
    expect(doneVerb("album")).toBe("dinledin");
    expect(doneVerb("game")).toBe("bitirdin");
    expect(typeLine({ slug: "movie", label: "Film", count: 38 })).toBe("38 film izledin");
    expect(typeLine({ slug: "tv", label: "Dizi", count: 3 })).toBe("3 dizi izledin");
    expect(typeLine({ slug: "comic", label: "Çizgi Roman", count: 2 })).toBe("2 çizgi roman bitirdin");
  });
});

describe("groupYear", () => {
  const members = [
    { id: "ali", name: "Ali" },
    { id: "ayse", name: "Ayşe" },
    { id: "can", name: "Can" },
  ];
  const finish = (userId: string, mediaId: string, day: string, rating: number | null = null, listId = "l1") => ({ userId, listId, mediaId, day, rating });

  it("sums up the members' year in the group's lists", () => {
    const year = groupYear({
      year: "2026",
      viewerId: "ayse",
      members,
      finishes: [
        finish("ali", "m1", "2026-02-01", 8),
        finish("ayse", "m1", "2026-02-02", 10),
        finish("can", "m1", "2026-02-03"),
        finish("ali", "m2", "2026-03-01", 9, "l2"),
        finish("ayse", "m2", "2026-03-02", 10, "l2"),
        finish("ali", "m3", "2026-04-01"),
        // Another year, and someone no longer in the group: left out.
        finish("ali", "m4", "2025-12-31"),
        finish("eski", "m3", "2026-04-02"),
      ],
      suggestions: [
        { userId: "ayse", day: "2026-01-10" },
        { userId: "ayse", day: "2026-01-11" },
        { userId: "ali", day: "2026-01-12" },
        { userId: "ali", day: "2025-06-01" },
      ],
    });
    expect(year).toEqual({
      finishes: 6,
      lists: 2,
      together: 2,
      mine: 2,
      top: { mediaId: "m1", people: 3 },
      favourite: { mediaId: "m2", average: 9.5, ratings: 2 },
      finisher: { userId: "ali", count: 3 },
      suggester: { userId: "ayse", count: 2 },
    });
  });

  it("breaks ties by name and by rating", () => {
    const year = groupYear({
      year: "2026",
      viewerId: "ali",
      members,
      finishes: [
        finish("can", "m1", "2026-01-01", 6),
        finish("ayse", "m1", "2026-01-02", 6),
        finish("can", "m2", "2026-02-01", 9),
        finish("ayse", "m2", "2026-02-02", 9),
      ],
      suggestions: [],
    });
    expect(year?.finisher).toEqual({ userId: "ayse", count: 2 });
    expect(year?.top).toEqual({ mediaId: "m2", people: 2 });
    expect(year?.suggester).toBeNull();
    expect(year?.mine).toBe(0);
  });

  it("is nothing without a finish that year", () => {
    expect(groupYear({ year: "2026", viewerId: "ali", members, finishes: [finish("ali", "m1", "2025-05-05")], suggestions: [] })).toBeNull();
  });

  it("has no top item when nobody shared one", () => {
    const year = groupYear({ year: "2026", viewerId: "ali", members, finishes: [finish("ali", "m1", "2026-05-05", 7)], suggestions: [] });
    expect(year?.top).toBeNull();
    expect(year?.favourite).toBeNull();
    expect(year?.together).toBe(0);
  });
});

describe("storySlides", () => {
  const personal = { watches: 12, months: [3, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0], rhythm: true, topRated: 3, topCreators: 1 };

  it("shows every card with something to say", () => {
    expect(storySlides({ personal, groups: [{ id: "g1", finishes: 4 }] }).map((slide) => slide.kind)).toEqual([
      "cover",
      "count",
      "months",
      "rhythm",
      "firstLast",
      "favourites",
      "creators",
      "group",
      "end",
    ]);
  });

  it("leaves out what is empty", () => {
    const one = { watches: 1, months: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], rhythm: false, topRated: 0, topCreators: 0 };
    expect(storySlides({ personal: one, groups: [] }).map((slide) => slide.kind)).toEqual(["cover", "count", "end"]);
    expect(storySlides({ personal: null, groups: [] }).map((slide) => slide.kind)).toEqual(["cover", "end"]);
  });

  it("gives the busiest groups a card, three at most", () => {
    const slides = storySlides({
      personal: null,
      groups: [
        { id: "a", finishes: 1 },
        { id: "b", finishes: 9 },
        { id: "c", finishes: 0 },
        { id: "d", finishes: 5 },
        { id: "e", finishes: 3 },
      ],
    });
    expect(slides).toEqual([{ kind: "cover" }, { kind: "group", groupId: "b" }, { kind: "group", groupId: "d" }, { kind: "group", groupId: "e" }, { kind: "end" }]);
  });
});
