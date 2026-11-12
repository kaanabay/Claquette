import { describe, expect, it } from "vitest";
import { isSquareArt } from "./covers";
import { formatDuration, isMusic, listenLinks, releaseName } from "./music";

const song = {
  mediaType: "song",
  title: "Senden Daha Güzel",
  originalTitle: null,
  creators: ["Duman"],
  externalUrl: "https://music.apple.com/tr/album/senden-daha-g%C3%BCzel/400312651?i=400312675",
};

describe("listenLinks", () => {
  it("opens Apple Music's own page and searches Spotify and YouTube Music for artist and name", () => {
    expect(listenLinks(song)).toEqual([
      { service: "Apple Music", href: song.externalUrl, hint: "Apple Music’te aç" },
      { service: "Spotify", href: "https://open.spotify.com/search/Duman%20Senden%20Daha%20G%C3%BCzel", hint: "Spotify’da ara" },
      { service: "YouTube Music", href: "https://music.youtube.com/search?q=Duman%20Senden%20Daha%20G%C3%BCzel", hint: "YouTube Music’te ara" },
    ]);
  });

  it("searches Apple Music too for an album typed in, without Apple's EP or single suffix", () => {
    const links = listenLinks({ mediaType: "album", title: "Bien fait pour toi - EP", originalTitle: null, creators: ["Barış Manço"], externalUrl: null });
    expect(links.map((link) => link.href)).toEqual([
      "https://music.apple.com/tr/search?term=Bar%C4%B1%C5%9F%20Man%C3%A7o%20Bien%20fait%20pour%20toi",
      "https://open.spotify.com/search/Bar%C4%B1%C5%9F%20Man%C3%A7o%20Bien%20fait%20pour%20toi",
      "https://music.youtube.com/search?q=Bar%C4%B1%C5%9F%20Man%C3%A7o%20Bien%20fait%20pour%20toi",
    ]);
    expect(links[0].hint).toBe("Apple Music’te ara");
  });

  it("works without an artist and leaves other types alone", () => {
    expect(listenLinks({ ...song, creators: [], externalUrl: "https://example.com/x" })[1].href).toBe("https://open.spotify.com/search/Senden%20Daha%20G%C3%BCzel");
    expect(listenLinks({ ...song, mediaType: "podcast" })).toEqual([]);
    expect(isMusic("album") && isMusic("song") && !isMusic("movie")).toBe(true);
  });
});

describe("releaseName and formatDuration", () => {
  it("drops only Apple's suffixes", () => {
    expect(releaseName("Kuşlar (Remix) - Single")).toBe("Kuşlar (Remix)");
    expect(releaseName("Aşk Çeşmesi - EP")).toBe("Aşk Çeşmesi");
    expect(releaseName("Ten Years - EPIC")).toBe("Ten Years - EPIC");
  });

  it("writes minutes and seconds", () => {
    expect(formatDuration(239)).toBe("3:59");
    expect(formatDuration(361)).toBe("6:01");
    expect(formatDuration(45)).toBe("0:45");
  });
});

describe("isSquareArt", () => {
  it("knows Apple's square artwork from its address", () => {
    expect(isSquareArt("https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/e3/6a/03/884977122039.jpg/600x600bb.jpg")).toBe(true);
    expect(isSquareArt("https://is1-ssl.mzstatic.com/image/thumb/Podcasts/v4/aa/cover.png/100x100bb.png")).toBe(true);
  });

  it("leaves posters, book covers and anything unknown as they are", () => {
    for (const src of [
      "https://image.tmdb.org/t/p/w342/abc.jpg",
      "https://books.google.com/books/content?id=x&printsec=frontcover&img=1&zoom=1",
      "https://covers.openlibrary.org/b/id/123-M.jpg",
      "https://is1-ssl.mzstatic.com/image/thumb/x.jpg/600x900bb.jpg",
      null,
    ]) {
      expect(isSquareArt(src)).toBe(false);
    }
  });
});
