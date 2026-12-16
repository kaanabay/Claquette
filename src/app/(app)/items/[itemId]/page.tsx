import { Archive, BookOpen, ListChecks, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackButton } from "@/components/back-button";
import { PageSkeleton } from "@/components/page-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/modules/auth/session";
import { DiaryLog } from "@/modules/diary/components/diary-rows";
import { progressLabel } from "@/modules/entries/labels";
import { getItemPage } from "@/modules/items/queries";
import { MediaHeader } from "@/modules/media/components/media-header";
import { WhereToWatch } from "@/modules/watch/components/where-to-watch";
import { isWatchable } from "@/modules/watch/domain";

export const metadata: Metadata = { title: "Öge" };

export default function ItemPage({ params }: PageProps<"/items/[itemId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Item params={params} />
    </Suspense>
  );
}

/**
 * A catalog item's own page, opened from a list's rows and covers, the diary and a shared list's item: what the
 * catalog knows of it, and what the viewer has of it (diary rows, their lists, their groups' shared lists).
 */
async function Item({ params }: Pick<PageProps<"/items/[itemId]">, "params">) {
  const { itemId } = await params;
  const user = await requireUser();
  const data = await getItemPage(user.id, itemId);
  // Missing, or typed in by someone and met nowhere the viewer may look: the same "no such page".
  if (!data) notFound();
  const { media, diary, lists, shared, holding } = data;

  return (
    <div className="flex flex-col gap-8">
      <BackButton fallback="/lists" />
      <MediaHeader media={media} type={media.type} holding={holding} genres={8} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="size-4 text-muted-foreground" aria-hidden /> Günlüğün
            </CardTitle>
          </CardHeader>
          <CardContent>
            {diary.length > 0 ? (
              <DiaryLog rows={diary} editable holding={{}} bare />
            ) : (
              <p className="text-sm text-muted-foreground">
                Günlüğünde henüz yok. Bir listende “{progressLabel("completed", media.mediaType)}” dediğinde ya da{" "}
                <Link href="/diary" className="font-medium text-primary underline-offset-4 hover:underline">
                  günlüğüne
                </Link>{" "}
                eklediğinde burada görünür.
              </p>
            )}
          </CardContent>
        </Card>

        <aside className="flex min-w-0 flex-col gap-6">
          {isWatchable(media) && media.externalId ? <WhereToWatch userId={user.id} externalId={media.externalId} /> : null}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ListChecks className="size-4 text-muted-foreground" aria-hidden /> Listelerin
              </CardTitle>
            </CardHeader>
            <CardContent>
              {lists.length > 0 ? (
                <ul className="flex flex-col gap-2 text-sm">
                  {lists.map((list) => (
                    <li key={list.itemId} className="flex items-center gap-2">
                      <Link href={`/lists/${list.id}#item-${list.itemId}`} className="min-w-0 font-medium wrap-anywhere hover:underline">
                        {list.title}
                      </Link>
                      {list.archived ? (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                          <Archive className="size-3" aria-hidden /> Arşivde
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Listelerinde yok. Yukarıdaki “Listeme ekle” ile birine koyabilirsin.</p>
              )}
            </CardContent>
          </Card>
          {shared.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="size-4 text-muted-foreground" aria-hidden /> Ortak listeler
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-2.5 text-sm">
                  {shared.map((entry) => (
                    <li key={entry.entryId} className="flex flex-col">
                      <Link href={`/entries/${entry.entryId}`} className="font-medium wrap-anywhere hover:underline">
                        {entry.challengeTitle}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {entry.groupName} · {entry.state}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
