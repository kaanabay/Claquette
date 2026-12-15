import { describe, expect, it } from "vitest";
import { filmKey } from "@/modules/imports/domain";
import { feedTitles, readLetterboxdFeed, readUsername } from "./letterboxd";

const FEED = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
<title>Letterboxd - Deniz</title>
<item>
<title>Stalker, 1979 - ★★★★½</title>
<link>https://letterboxd.com/deniz/film/stalker/1/</link>
<guid isPermaLink="false">letterboxd-review-123456</guid>
<pubDate>Mon, 14 Dec 2026 20:15:00 +0300</pubDate>
<letterboxd:watchedDate>2026-12-14</letterboxd:watchedDate>
<letterboxd:rewatch>Yes</letterboxd:rewatch>
<letterboxd:filmTitle>Stalker</letterboxd:filmTitle>
<letterboxd:filmYear>1979</letterboxd:filmYear>
<letterboxd:memberRating>4.5</letterboxd:memberRating>
<tmdb:movieId>1398</tmdb:movieId>
<description><![CDATA[ <p><img src="https://a.ltrbxd.com/resized/x.jpg"/></p> <p><em>This review may contain spoilers.</em></p> <p>Bölge &amp; oda.<br />İkinci satır</p> ]]></description>
<dc:creator>Deniz</dc:creator>
</item>
<item>
<title>Amélie &amp; co, 2001</title>
<link>https://letterboxd.com/deniz/film/amelie/</link>
<guid isPermaLink="false">letterboxd-watch-789</guid>
<pubDate>Sun, 13 Dec 2026 10:00:00 +0300</pubDate>
<letterboxd:watchedDate>2026-12-12</letterboxd:watchedDate>
<letterboxd:rewatch>No</letterboxd:rewatch>
<letterboxd:filmTitle>Amélie &amp; co</letterboxd:filmTitle>
<letterboxd:filmYear>2001</letterboxd:filmYear>
<tmdb:movieId>194</tmdb:movieId>
<description><![CDATA[ <p><img src="https://a.ltrbxd.com/resized/y.jpg"/></p> <p>Watched on Saturday December 12, 2026.</p> ]]></description>
</item>
<item>
<title>Sevdiğim filmler</title>
<link>https://letterboxd.com/deniz/list/sevdigim-filmler/</link>
<guid isPermaLink="false">letterboxd-list-55</guid>
<pubDate>Sat, 12 Dec 2026 10:00:00 +0300</pubDate>
<description><![CDATA[ <p>Bir liste</p> ]]></description>
</item>
</channel>
</rss>`;

describe("a Letterboxd RSS feed", () => {
  it("reads each diary entry and leaves lists out", () => {
    const entries = readLetterboxdFeed(FEED);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({
      id: "123456",
      title: "Stalker",
      year: 1979,
      tmdb: 1398,
      day: "2026-12-14",
      rating: 9,
      rewatch: true,
      note: "Bölge & oda.\nİkinci satır",
      publishedAt: new Date("2026-12-14T17:15:00Z"),
    });
    expect(entries[1]).toMatchObject({ id: "789", title: "Amélie & co", year: 2001, tmdb: 194, day: "2026-12-12", rating: null, rewatch: false, note: null });
  });

  it("takes only what was logged since the connection, a title per film and a watch per entry", () => {
    const entries = readLetterboxdFeed(FEED);
    const since = new Date("2026-12-13T12:00:00+03:00");
    expect(feedTitles(entries, since)).toEqual([
      {
        key: filmKey("Stalker", 1979),
        mediaType: "movie",
        title: "Stalker",
        year: 1979,
        creators: [],
        isbns: [],
        tmdb: 1398,
        watches: [{ key: "letterboxd:rss:123456", day: "2026-12-14", rating: 9, rewatch: true, note: "Bölge & oda.\nİkinci satır" }],
      },
    ]);
    const twice = [entries[0], { ...entries[0], id: "123457", day: "2026-12-15", publishedAt: null }];
    const [title] = feedTitles(twice, since);
    expect(title.watches.map((watch) => watch.key)).toEqual(["letterboxd:rss:123456", "letterboxd:rss:123457"]);
    // Without the moment it was logged, the day it was watched decides.
    expect(feedTitles([{ ...entries[1], publishedAt: null }], since)).toEqual([]);
  });

  it("reads a username as typed, or none", () => {
    expect(readUsername("@Deniz_1")).toBe("deniz_1");
    expect(readUsername("https://letterboxd.com/deniz/films/")).toBe("deniz");
    expect(readUsername(" letterboxd.com/deniz ")).toBe("deniz");
    expect(readUsername("a")).toBeNull();
    expect(readUsername("iki kelime")).toBeNull();
  });
});
