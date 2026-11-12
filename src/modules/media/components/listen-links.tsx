import { Headphones } from "lucide-react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";
import { listenLinks, type Listenable } from "../music";

/** "Dinle: Apple Music · Spotify · YouTube Music" for an album or a song; nothing for other types. */
export function ListenLinks({ media, className }: { media: Listenable; className?: string }) {
  const links = listenLinks(media);
  if (links.length === 0) return null;
  return (
    <p className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-1", className)}>
      <Headphones className="size-[1.1em] shrink-0 text-muted-foreground" aria-hidden />
      <span className="text-muted-foreground">Dinle:</span>
      {links.map((link, index) => (
        <Fragment key={link.service}>
          {index > 0 ? (
            <span aria-hidden className="text-muted-foreground">
              ·
            </span>
          ) : null}
          <a
            href={link.href}
            target="_blank"
            rel="noreferrer"
            title={link.hint}
            aria-label={link.hint}
            className="font-medium underline-offset-4 hover:underline"
          >
            {link.service}
          </a>
        </Fragment>
      ))}
    </p>
  );
}
