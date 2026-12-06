import { Tv } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { countrySourceNote, noOffersNote } from "../domain";
import type { WatchInfo } from "../queries";

/**
 * "Nerede izlenir?": the offers in the viewer's country by kind (logo and name), the country with a way
 * to change it, and JustWatch credited as the source. Shared by the item page and the list rows' dialog.
 */
export function WatchOffers({ info, className }: { info: WatchInfo; className?: string }) {
  const note = countrySourceNote(info.country.source);
  return (
    <div className={cn("flex flex-col gap-3 text-sm", className)}>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground">
        <Tv className="size-4 shrink-0" aria-hidden />
        <span>
          <span className="font-medium text-foreground">{info.country.name}</span>
          {note ? ` (${note})` : null}
        </span>
        <span aria-hidden>·</span>
        <Link href="/account#country" className="font-medium text-foreground underline-offset-4 hover:underline">
          Ülkeyi değiştir
        </Link>
      </p>
      {info.status === "ok" && info.providers ? (
        <div className="flex flex-col gap-3">
          {info.providers.groups.map((group) => (
            <div key={group.kind} className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">{group.label}</p>
              <ul className="flex flex-wrap gap-2">
                {group.offers.map((offer) => (
                  <li key={offer.id} className="flex items-center gap-2 rounded-lg border bg-card py-1 pr-2.5 pl-1">
                    {offer.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a small logo from TMDB's image server
                      <img src={offer.logoUrl} alt="" width={24} height={24} className="size-6 rounded" loading="lazy" />
                    ) : (
                      <span className="size-6 rounded bg-muted" aria-hidden />
                    )}
                    <span>{offer.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">
          {info.status === "none" ? noOffersNote(info.country.code) : "Şu an bilgi alınamadı; biraz sonra yeniden dene."}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Kaynak:{" "}
        <a href="https://www.justwatch.com" target="_blank" rel="noreferrer" className="font-medium text-foreground underline-offset-4 hover:underline">
          JustWatch
        </a>
        {info.providers?.link ? (
          <>
            {" · "}
            <a href={info.providers.link} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
              Fiyatlar ve bağlantılar (TMDB)
            </a>
          </>
        ) : null}
      </p>
    </div>
  );
}
