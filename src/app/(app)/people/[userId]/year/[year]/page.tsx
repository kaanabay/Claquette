import { CalendarDays, ChevronRight, Download, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink, PageSkeleton } from "@/components/page-skeleton";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, SectionTitle } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { getCurrentUser, requireUser } from "@/modules/auth/session";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { MonthChart, StatTile, TypeBars, YearItem } from "@/modules/diary/components/year-review";
import { monthName, parseYear, summaryLine } from "@/modules/diary/year";
import { formatRating } from "@/modules/entries/labels";
import { listMediaTypes } from "@/modules/media/service";
import { getProfileName, getYearInReview } from "@/modules/people/queries";

type Props = PageProps<"/people/[userId]/year/[year]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { userId, year } = await params;
  const user = await getCurrentUser();
  const name = user ? await getProfileName(user.id, userId) : null;
  return { title: name ? `${name} · ${year} özeti` : `${year} özeti` };
}

export default function YearPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <YearInReview params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function YearInReview({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ userId, year: raw }, query, mediaTypes] = await Promise.all([params, searchParams, listMediaTypes()]);
  const user = await requireUser();
  const thisYear = todayIn("Europe/Istanbul").slice(0, 4);
  const year = parseYear(raw, thisYear);
  if (!year) notFound();
  // ?type= narrows the page to one media type; anything else is "Tümü".
  const picked = mediaTypes.find((type) => type.slug === query.type) ?? null;
  const data = await getYearInReview(user.id, userId, year, picked?.slug ?? null);
  // Someone whose profile is closed to the viewer looks exactly like nobody.
  if (!data) notFound();
  const { person, isSelf, summary, types, years, holding } = data;
  const base = `/people/${person.id}/year`;
  const typeQuery = picked ? `?type=${picked.slug}` : "";
  // The year's types to pick from; a picked type the year doesn't have stays, so the empty page says what it shows.
  const typeChoices = picked && !types.some((type) => type.slug === picked.slug) ? [...types, { ...picked, count: 0 }] : types;

  return (
    <div className="flex flex-col gap-8">
      <BackLink href={`/people/${person.id}`}>{isSelf ? "Profilin" : person.name}</BackLink>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{isSelf ? `${year} özetin` : `${person.name}: ${year} özeti`}</h1>
        {summary ? <p className="text-muted-foreground">{summaryLine(summary)}</p> : null}
        {year === thisYear ? <p className="text-sm text-muted-foreground">Yıl sürüyor; sayılar bugüne kadar.</p> : null}
        {years.length > 1 ? (
          <nav aria-label="Yıllar" className="flex flex-wrap gap-2 text-sm">
            {years.map((other) => (
              <Link
                key={other}
                href={`${base}/${other}${typeQuery}`}
                aria-current={other === year ? "page" : undefined}
                className="rounded-md border px-2.5 py-1 hover:bg-muted aria-[current=page]:border-primary aria-[current=page]:bg-primary/15 aria-[current=page]:font-medium"
              >
                {other}
              </Link>
            ))}
          </nav>
        ) : null}
        {typeChoices.length > 1 || picked ? (
          <nav aria-label="İçerik türleri" className="flex flex-wrap gap-2 text-sm">
            {[{ slug: null, label: "Tümü", icon: null }, ...typeChoices].map((type) => (
              <Link
                key={type.slug ?? "all"}
                href={type.slug ? `${base}/${year}?type=${type.slug}` : `${base}/${year}`}
                aria-current={(picked?.slug ?? null) === type.slug ? "page" : undefined}
                className="rounded-full border px-3 py-1 hover:bg-muted aria-[current=page]:border-primary aria-[current=page]:bg-primary/15 aria-[current=page]:font-medium"
              >
                {type.icon ? `${type.icon} ${type.label}` : type.label}
              </Link>
            ))}
          </nav>
        ) : null}
      </header>

      {!summary ? (
        <EmptyState
          icon={<CalendarDays />}
          title={picked ? `${year} yılından ${picked.label.toLocaleLowerCase("tr-TR")} kaydı yok` : `${year} yılından kayıt yok`}
        >
          {picked ? (
            <Link href={`${base}/${year}`} className="font-medium text-primary underline-offset-4 hover:underline">
              Tümünü göster
            </Link>
          ) : isSelf ? (
            <>
              Bitirdiklerin günlüğüne gün gün yazılır; yıl özeti onlardan çıkar.{" "}
              <Link href="/diary" className="font-medium text-primary underline-offset-4 hover:underline">
                Günlüğüne git
              </Link>
            </>
          ) : (
            "Bu yıldan görünen bir kaydı yok."
          )}
        </EmptyState>
      ) : (
        <>
          {isSelf ? (
            <p className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              Gruplarındaki kişiler bu sayfada yalnız profilinde gördüklerini görür: gizli listelerinde işaretlediklerin ve “Yalnız ben göreyim”
              dediklerin onlara sayılmaz. İndirdiğin görsel ise bu sayfadaki sayıları taşır.
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="Kayıt" value={String(summary.watches)} detail="bir öge bir günde bir kez" />
            <StatTile label="Farklı öge" value={String(summary.items)} />
            <StatTile label="Yeniden" value={String(summary.rewatches)} detail="daha önce bitirilmiş" />
            <StatTile
              label="Ortalama puan"
              value={summary.averageRating !== null ? formatRating(summary.averageRating) : "–"}
              detail={summary.ratingCount > 0 ? `${summary.ratingCount} puan` : "puan yok"}
            />
          </div>

          {/* With one type picked, "Türlere göre" would be a single bar: the months take the row. */}
          <div className={cn("grid grid-cols-1 items-start gap-6", !picked && "lg:grid-cols-2")}>
            <Card>
              <CardHeader>
                <CardTitle>Aylara göre</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <MonthChart months={summary.months} busiest={summary.busiestMonth?.index ?? null} />
                {summary.busiestMonth ? (
                  <p className="text-sm text-muted-foreground">
                    {`En yoğun ay: ${monthName(summary.busiestMonth.index)} (${summary.busiestMonth.count} kayıt)`}
                  </p>
                ) : null}
              </CardContent>
            </Card>
            {!picked ? (
              <Card>
                <CardHeader>
                  <CardTitle>Türlere göre</CardTitle>
                </CardHeader>
                <CardContent>
                  <TypeBars types={summary.types} />
                </CardContent>
              </Card>
            ) : null}
          </div>

          {summary.topRated.length > 0 ? (
            <section>
              <SectionTitle>En yüksek puanlar</SectionTitle>
              <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {summary.topRated.map((row) => (
                  <li key={row.key}>
                    <YearItem row={row} holding={holding[row.media.id] ?? []} />
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {summary.topCreators.length > 0 ? (
            <section>
              <SectionTitle>{isSelf ? "En çok bitirdiğin isimler" : "En çok bitirdiği isimler"}</SectionTitle>
              <ol className="flex flex-col divide-y rounded-xl border bg-card shadow-xs">
                {summary.topCreators.map((creator) => (
                  <li key={creator.name}>
                    {/* A disclosure: the name opens its items of the year. */}
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm hover:bg-muted/60 [&::-webkit-details-marker]:hidden">
                        <span className="flex min-w-0 items-center gap-1.5 font-medium">
                          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
                          {creator.name}
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{`${creator.count} öge`}</span>
                      </summary>
                      <ol className="grid grid-cols-1 gap-3 px-3 pt-1 pb-3 md:grid-cols-2">
                        {creator.works.map(({ row, times }) => (
                          <li key={row.media.id}>
                            <YearItem row={row} holding={holding[row.media.id] ?? []}>
                              {times > 1 ? <span>{`Bu yıl ${times} kez`}</span> : null}
                            </YearItem>
                          </li>
                        ))}
                      </ol>
                    </details>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section>
            <SectionTitle>{summary.watches > 1 ? "Yılın ilki ve sonuncusu" : "Yılın ilki"}</SectionTitle>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <YearItem row={summary.first} holding={holding[summary.first.media.id] ?? []}>
                <span>İlk kayıt</span>
              </YearItem>
              {summary.watches > 1 ? (
                <YearItem row={summary.last} holding={holding[summary.last.media.id] ?? []}>
                  <span>{year === thisYear ? "Şimdilik son kayıt" : "Son kayıt"}</span>
                </YearItem>
              ) : null}
            </div>
          </section>

          <div>
            <a href={`${base}/${year}/image${typeQuery}`} download className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Download /> Görsel olarak indir
            </a>
          </div>
        </>
      )}
    </div>
  );
}
