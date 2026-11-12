import { describe, expect, it } from "vitest";
import {
  albumDetails,
  artworkAt,
  cleanAppleUrl,
  parseAppleMusicId,
  searchResults,
  songDetails,
  withoutCleanTwins,
  type AppleCollection,
  type AppleTrack,
} from "./apple-music";

const ART = "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/e3/6a/03/884977122039.jpg/100x100bb.jpg";

const album = (over: Partial<AppleCollection> = {}): AppleCollection => ({
  wrapperType: "collection",
  collectionId: 400312651,
  collectionName: "Duman II",
  artistName: "Duman",
  artworkUrl100: ART,
  releaseDate: "2009-03-18T07:00:00Z",
  collectionViewUrl: "https://music.apple.com/tr/album/duman-ii/400312651?uo=4",
  collectionExplicitness: "notExplicit",
  trackCount: 10,
  primaryGenreName: "Turkish Rock",
  ...over,
});

const song = (over: Partial<AppleTrack> = {}): AppleTrack => ({
  wrapperType: "track",
  kind: "song",
  trackId: 400312675,
  trackName: "Senden Daha Güzel",
  collectionName: "Duman II",
  artistName: "Duman",
  artworkUrl100: ART,
  releaseDate: "2009-03-18T07:00:00Z",
  trackViewUrl: "https://music.apple.com/tr/album/senden-daha-g%C3%BCzel/400312651?i=400312675&uo=4",
  trackExplicitness: "notExplicit",
  trackTimeMillis: 239093,
  primaryGenreName: "Turkish Rock",
  ...over,
});

describe("parseAppleMusicId", () => {
  it("reads albums and songs", () => {
    expect(parseAppleMusicId("album:1078283663")).toEqual({ kind: "album", id: "1078283663" });
    expect(parseAppleMusicId("song:400312675")).toEqual({ kind: "song", id: "400312675" });
  });

  it("rejects podcasts' bare ids and anything else", () => {
    for (const id of ["1078283663", "album:", "song:abc", "artist:14420857", "album:1:2"]) expect(parseAppleMusicId(id)).toBeNull();
  });
});

describe("artwork and links", () => {
  it("asks Apple for a bigger cover", () => {
    expect(artworkAt(ART, 600)).toBe(ART.replace("100x100bb", "600x600bb"));
    expect(artworkAt(undefined, 600)).toBeNull();
  });

  it("drops the referral parameter and keeps the song", () => {
    expect(cleanAppleUrl("https://music.apple.com/tr/album/kalben/1078283663?uo=4")).toBe("https://music.apple.com/tr/album/kalben/1078283663");
    expect(cleanAppleUrl(song().trackViewUrl)).toBe("https://music.apple.com/tr/album/senden-daha-g%C3%BCzel/400312651?i=400312675");
    expect(cleanAppleUrl("not a url")).toBeNull();
  });
});

describe("withoutCleanTwins", () => {
  it("leaves out a censored copy only when the original is there", () => {
    const items = [
      { name: "DAMN.", clean: false },
      { name: "DAMN.", clean: true },
      { name: "Only Clean", clean: true },
    ];
    expect(withoutCleanTwins(items, (item) => item.name, (item) => item.clean)).toEqual([items[0], items[2]]);
  });
});

describe("searchResults", () => {
  it("lists albums, EPs and singles under their Apple names, with the track count", () => {
    const results = searchResults(
      [{ wrapperType: "artist" }, album(), album({ collectionId: 595183830, collectionName: "Bien fait pour toi - EP", trackCount: 4 }), song()],
      "album",
    );
    expect(results.map((row) => [row.externalId, row.title, row.detail])).toEqual([
      ["album:400312651", "Duman II", "10 şarkı"],
      ["album:595183830", "Bien fait pour toi - EP", "4 şarkı"],
    ]);
    expect(results[0]).toMatchObject({ provider: "apple_music", mediaType: "album", year: 2009, creators: ["Duman"], imageUrl: ART });
  });

  it("lists songs with their album, without music videos or censored twins", () => {
    const results = searchResults(
      [
        song(),
        song({ trackId: 1, trackExplicitness: "cleaned" }),
        song({ trackId: 659544538, collectionName: "Canlı" }),
        { ...song({ trackId: 2 }), kind: "music-video" },
        album(),
      ],
      "song",
    );
    expect(results.map((row) => [row.externalId, row.detail])).toEqual([
      ["song:400312675", "Duman II"],
      ["song:659544538", "Canlı"],
    ]);
  });

  it("knows only albums and songs", () => {
    expect(searchResults([album(), song()], "podcast")).toEqual([]);
  });
});

describe("details", () => {
  it("keeps an album with its big cover, clean link, track count and running time", () => {
    const tracks = [song({ trackTimeMillis: 1_500_000 }), song({ trackId: 2, trackTimeMillis: 1_020_000 })];
    expect(albumDetails(album(), tracks)).toMatchObject({
      mediaType: "album",
      title: "Duman II",
      externalId: "album:400312651",
      externalUrl: "https://music.apple.com/tr/album/duman-ii/400312651",
      imageUrl: ART.replace("100x100bb", "600x600bb"),
      metadata: { tracks: 10, runtimeMinutes: 42, genres: ["Turkish Rock"] },
    });
    expect(albumDetails(album({ primaryGenreName: "Music" }), []).metadata).toEqual({ tracks: 10, runtimeMinutes: undefined, genres: undefined });
  });

  it("keeps a song with its album and length", () => {
    expect(songDetails(song())).toMatchObject({
      mediaType: "song",
      title: "Senden Daha Güzel",
      creators: ["Duman"],
      year: 2009,
      externalId: "song:400312675",
      metadata: { album: "Duman II", durationSeconds: 239, genres: ["Turkish Rock"] },
    });
  });
});
