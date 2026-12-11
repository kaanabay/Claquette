import { describe, expect, it } from "vitest";
import { entryPickCandidates, typeLookup } from "./pick";
import type { EntryCard } from "./queries";

const typeOf = typeLookup([
  { slug: "movie", icon: "🎬", label: "Film" },
  { slug: "tv", icon: "📺", label: "Dizi" },
]);

const card = (id: string, options: { mediaId?: string; type?: string; category?: string; status?: string } = {}) =>
  ({
    id,
    challengeTitle: "Sinema Kulübü",
    state: { category: options.category ?? "active" },
    mine: options.status ? { status: options.status, rating: null, completedAt: null } : null,
    suggestedBy: { id: "ali", name: "Ali", avatar: null },
    media: {
      id: options.mediaId ?? `media-${id}`,
      title: id,
      originalTitle: null,
      internationalTitle: null,
      seasonNumber: null,
      mediaType: options.type ?? "movie",
      icon: "🎬",
      year: 2001,
      creators: [],
      imageUrl: null,
    },
  }) as unknown as EntryCard;

describe("entryPickCandidates", () => {
  it("leaves out what the viewer finished anywhere, finished or skipped here, and what was dropped", () => {
    const picks = entryPickCandidates(
      [
        card("open"),
        card("seen-elsewhere", { mediaId: "seen" }),
        card("done-here", { status: "completed" }),
        card("skipped", { status: "skipped" }),
        card("dropped", { category: "dropped" }),
        card("watching", { status: "in_progress" }),
      ],
      new Set(["seen"]),
      typeOf,
    );
    expect(picks.filter((pick) => !pick.finished).map((pick) => pick.key)).toEqual(["open", "watching"]);
  });

  it("takes each card once, opens it on its own page and names its type", () => {
    const picks = entryPickCandidates([card("dark", { type: "tv" }), card("dark", { type: "tv" })], new Set(), typeOf, true);
    expect(picks).toHaveLength(1);
    expect(picks[0]).toMatchObject({ open: { href: "/entries/dark" }, type: { icon: "📺", label: "Dizi" }, listTitle: "Sinema Kulübü" });
  });

  it("names a type the catalog doesn't know plainly", () => {
    expect(typeLookup([])("zine")).toEqual({ icon: "✨", label: "zine" });
  });
});
