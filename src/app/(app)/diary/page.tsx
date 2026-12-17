import { NotebookPen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FilteredCount, ItemFilterProvider } from "@/components/item-filter";
import { PageSkeleton } from "@/components/page-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, SectionTitle } from "@/components/ui/misc";
import { requireUser } from "@/modules/auth/session";
import { DiaryAddForm } from "@/modules/diary/components/diary-add-form";
import { sortValues } from "@/modules/diary/browse";
import { DiaryBrowser } from "@/modules/diary/components/diary-browser";
import { DiaryRowItem } from "@/modules/diary/components/diary-rows";
import { countTypes } from "@/modules/diary/domain";
import { diaryPickCandidates } from "@/modules/diary/pick";
import { getDiaryPage } from "@/modules/diary/queries";
import { RandomPick } from "@/modules/lists/components/random-pick";

export const metadata: Metadata = { title: "Günlüğüm" };

export default function DiaryPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Diary />
    </Suspense>
  );
}

async function Diary() {
  const user = await requireUser();
  const { rows, mediaTypes, picks, holding, year, thisYear } = await getDiaryPage(user.id);
  const keys = rows.map((row) => row.filterKey);
  // Rendered here; the browser only filters and orders them.
  const browse = rows.map((row) => ({
    key: row.key,
    filterKey: row.filterKey,
    sort: sortValues(row),
    creators: row.media.creators,
    node: <DiaryRowItem key={row.key} row={row} editable holding={holding[row.media.id] ?? []} />,
  }));
  const creatorLabels = Object.fromEntries(mediaTypes.map((type) => [type.slug, type.creatorLabel]));

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Günlüğüm</h1>
        <p className="mt-1 text-muted-foreground">
          İzlediğin, okuduğun, dinlediğin her şey, günüyle. Bir listede olması gerekmez; yeniden izlediğin de ayrı bir kayıt olur. Listelerinde “İzledim”
          dediklerin ve ortak listelerde bitirdiklerin de burada.
        </p>
        <p className="mt-2 text-sm">
          {thisYear > 0 ? (
            <>
              {`${year} yılında ${thisYear} kayıt · `}
              <Link href={`/people/${user.id}/year/${year}`} className="font-medium text-primary underline-offset-4 hover:underline">
                {`${year} özetin`}
              </Link>
              {" · "}
            </>
          ) : null}
          <Link href="/import" className="font-medium text-primary underline-offset-4 hover:underline">
            Letterboxd, Goodreads ya da Trakt&apos;tan aktar
          </Link>
          {" · "}
          <Link href="/connections" className="font-medium text-primary underline-offset-4 hover:underline">
            Bağlantılar
          </Link>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* First on a phone (adding is what the page is for), beside the rows on a wide screen. */}
        <Card className="self-start lg:col-start-2 lg:row-start-1">
          <CardHeader>
            <CardTitle>Günlüğe ekle</CardTitle>
          </CardHeader>
          <CardContent>
            <DiaryAddForm mediaTypes={mediaTypes} picks={picks} />
          </CardContent>
        </Card>
        <ItemFilterProvider>
          <section className="min-w-0 lg:col-start-1 lg:row-start-1">
            <SectionTitle action={rows.length > 0 ? <RandomPick local={diaryPickCandidates(rows, new Set())} scope="page" /> : null}>
              Kayıtlar{" "}
              <span className="font-normal text-muted-foreground">
                (<FilteredCount items={keys} />)
              </span>
            </SectionTitle>
            {rows.length > 0 ? (
              <DiaryBrowser rows={browse} types={countTypes(rows)} creatorLabels={creatorLabels} />
            ) : (
              <EmptyState icon={<NotebookPen />} title="Günlüğün boş">
                Bitirdiğin bir şeyi yandan ekle; bir listede olması gerekmez.
              </EmptyState>
            )}
          </section>
        </ItemFilterProvider>
      </div>
    </div>
  );
}
