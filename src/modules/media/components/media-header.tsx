import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { MediaMetadata } from "@/db/schema";
import { AddToListMenu } from "@/modules/lists/components/add-to-list";
import { formatDuration, isMusic } from "../music";
import { formatTitle, nativeTitle, type Titled } from "../titles";
import { ListenLinks } from "./listen-links";
import { MediaCover } from "./media-cover";
import { MediaTitle } from "./media-title";

const SOURCE_LABELS: Record<string, string> = {
  tmdb: "TMDB",
  google_books: "Google Books",
  open_library: "Open Library",
  itunes: "Apple Podcasts",
  apple_music: "Apple Music",
};

export type HeaderMedia = Titled & {
  id: string;
  mediaType: string;
  year: number | null;
  creators: string[];
  description: string | null;
  imageUrl: string | null;
  source: string;
  externalId: string | null;
  externalUrl: string | null;
  metadata: MediaMetadata;
};

/** The facts a catalog item keeps about itself: runtime, pages, seasons, tracks... */
export function mediaFacts(metadata: MediaMetadata): string[] {
  return [
    metadata.runtimeMinutes ? `${metadata.runtimeMinutes} dk` : null,
    metadata.pageCount ? `${metadata.pageCount} sayfa` : null,
    metadata.seasons ? `${metadata.seasons} sezon` : null,
    metadata.episodes ? `${metadata.episodes} bölüm` : null,
    metadata.tracks ? `${metadata.tracks} şarkı` : null,
    metadata.durationSeconds ? formatDuration(metadata.durationSeconds) : null,
    metadata.album ? `Albüm: ${metadata.album}` : null,
    metadata.publisher ?? null,
  ].filter((fact): fact is string => fact !== null);
}

/**
 * A catalog item at the top of its page (a shared list's item, the item's own page): cover, names, what it is,
 * who made it, what it is about and where it comes from (or is played), and "Listeme ekle".
 */
export function MediaHeader({
  media,
  type,
  holding,
  genres = 4,
  children,
}: {
  media: HeaderMedia;
  type: { icon: string; label: string; creatorLabel: string };
  /** The viewer's lists holding it ("Listeme ekle" is marked). */
  holding: readonly string[];
  /** How many genres show. */
  genres?: number;
  /** More under the source link (the item page's link to it). */
  children?: ReactNode;
}) {
  const facts = mediaFacts(media.metadata);
  return (
    <section className="flex flex-col gap-6 sm:flex-row">
      <MediaCover src={media.imageUrl} title={formatTitle(media)} icon={type.icon} className="w-40 self-start shadow-md" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {/* "Listeme ekle" ends the title's row: its menu opens leftwards. */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              <MediaTitle media={media} />
            </h1>
            {nativeTitle(media) ? <p className="text-muted-foreground">{nativeTitle(media)}</p> : null}
          </div>
          <AddToListMenu
            button
            item={{ mediaItemId: media.id, mediaType: media.mediaType, title: formatTitle(media) }}
            holding={holding}
            className="mt-0.5"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge>
            {type.icon} {type.label}
          </Badge>
          {media.year ? <Badge>{media.year}</Badge> : null}
          {facts.map((fact) => (
            <Badge key={fact}>{fact}</Badge>
          ))}
          {(media.metadata.genres ?? []).slice(0, genres).map((genre) => (
            <Badge key={genre} tone="slate">
              {genre}
            </Badge>
          ))}
        </div>
        {media.creators.length > 0 ? (
          <p className="text-sm">
            <span className="text-muted-foreground">{type.creatorLabel}: </span>
            {media.creators.join(", ")}
          </p>
        ) : null}
        {media.description ? <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{media.description}</p> : null}
        {isMusic(media.mediaType) ? (
          // Apple Music is among them: an album's or a song's source is where it is played.
          <ListenLinks media={media} className="text-sm" />
        ) : media.externalUrl ? (
          <a href={media.externalUrl} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-1 text-sm underline-offset-4 hover:underline">
            <ExternalLink className="size-4" /> Kaynakta aç ({SOURCE_LABELS[media.source] ?? media.source})
          </a>
        ) : null}
        {children}
      </div>
    </section>
  );
}
