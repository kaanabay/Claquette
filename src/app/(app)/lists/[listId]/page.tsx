import { Archive, ListOrdered, Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FilteredCount, ItemFilterBar, ItemFilterProvider, ShowLinkedItem, type TypeCount } from "@/components/item-filter";
import { BackLink, PageSkeleton } from "@/components/page-skeleton";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, SectionTitle } from "@/components/ui/misc";
import { getCurrentUser } from "@/modules/auth/session";
import { setListLayoutAction, setListSortAction } from "@/modules/lists/actions";
import { AddListItemForm } from "@/modules/lists/components/add-list-item-form";
import { VisibilityBadge } from "@/modules/lists/components/list-card";
import { LayoutToggle } from "@/modules/lists/components/layout-toggle";
import { ArchiveListButton, DeleteListButton, ListSettingsForm } from "@/modules/lists/components/list-forms";
import { RemoveWatchedSetting } from "@/modules/lists/components/remove-watched";
import { ListItemsEditor } from "@/modules/lists/components/list-items-editor";
import { ListView } from "@/modules/lists/components/list-view";
import { RandomPick, type LocalCandidate } from "@/modules/lists/components/random-pick";
import { SharePanel } from "@/modules/lists/components/share-panel";
import { ExportMenu } from "@/modules/exports/components/export-menu";
import { isListLayout } from "@/modules/lists/domain";
import { getListPage, getListTitle, getPublicListPreview } from "@/modules/lists/queries";
import { SortSelect } from "@/modules/media/components/sort-select";
import { mediaFilterKey } from "@/modules/media/filter-key";
import { listMediaTypes } from "@/modules/media/service";
import { isSortKey, SORTS } from "@/modules/media/sort";

// Personal lists aren't meant for search engines, even public ones (they carry the owner's name).
const robots = { index: false, follow: false };

export async function generateMetadata({ params }: PageProps<"/lists/[listId]">): Promise<Metadata> {
  const { listId } = await params;
  const preview = await getPublicListPreview(listId);
  if (preview) {
    const description = `Hazırlayan: ${preview.ownerName} · ${preview.countsLabel}`;
    return { title: preview.title, description, openGraph: { title: preview.title, description, type: "website" }, robots };
  }
  const user = await getCurrentUser();
  return { title: (await getListTitle(user?.id ?? null, listId)) ?? "Liste", robots };
}

export default function ListPage({ params, searchParams }: PageProps<"/lists/[listId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ListContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ListContent({ params, searchParams }: Pick<PageProps<"/lists/[listId]">, "params" | "searchParams">) {
  const [{ listId }, query] = await Promise.all([params, searchParams]);
  const user = await getCurrentUser();
  // ?sort= and ?layout= are a viewer's one-off picks; without them the list shows as its owner saved it (or,
  // for the layout, as a signed-in visitor keeps it).
  const data = await getListPage(user?.id ?? null, listId, {
    sort: isSortKey(query.sort) ? query.sort : undefined,
    layout: isListLayout(query.layout) ? query.layout : undefined,
  });
  if (!data) notFound();
  const { list, items, isOwner, sort, layout } = data;
  const saveLayout = user ? setListLayoutAction.bind(null, list.id) : undefined;
  const typeCounts = countTypes(items);
  const filterKeys = items.map((item) => mediaFilterKey(item.media));
  // "Bana bir şey seç" draws from what the page shows, none of it finished by the viewer (the owner's marks, a visitor's own).
  const candidates: LocalCandidate[] = items.map((item) => ({
    key: item.id,
    media: item.media,
    type: item.type,
    open: null,
    listTitle: null,
    externalUrl: item.media.externalUrl,
    filterKey: mediaFilterKey(item.media),
    finished: data.viewerFinished.has(item.media.id),
  }));

  if (!isOwner) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{list.title}</h1>
            <ExportMenu base={`/lists/${list.id}`} />
          </div>
          <p className="text-sm text-muted-foreground">
            Hazırlayan: <span className="font-medium text-foreground">{list.ownerName}</span> · {data.countsLabel}
            {list.isRanked ? " · sıralı" : ""}
          </p>
          {list.description ? <p className="max-w-2xl whitespace-pre-line text-muted-foreground">{list.description}</p> : null}
        </header>
        <ItemFilterProvider>
          {items.length > 0 ? (
            <div className="flex flex-wrap items-start gap-3">
              {items.length > 1 ? <ItemFilterBar items={filterKeys} types={typeCounts} className="min-w-0 flex-1" /> : null}
              {/* On a phone the layout buttons go under the others rather than widening the page. */}
              <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                <RandomPick local={candidates} showLabel="Listede göster" />
                {items.length > 1 ? (
                  <>
                    <SortSelect value={sort} options={SORTS} />
                    <LayoutToggle value={layout} save={saveLayout} />
                  </>
                ) : null}
              </div>
            </div>
          ) : null}
          <ListView items={items} isRanked={list.isRanked} manual={sort === "manual"} canAdd={user !== null} layout={layout} />
          <ShowLinkedItem />
        </ItemFilterProvider>
        {!user ? (
          <Card>
            <CardContent className="flex flex-col items-start gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">Claquette’te arkadaşlarınla ortak kitap ve film listeleri tutabilir, kendi listeni paylaşabilirsin.</p>
              <Link href="/sign-up" className={buttonVariants({ size: "sm" })}>
                Hesap aç
              </Link>
            </CardContent>
          </Card>
        ) : null}
      </div>
    );
  }

  const mediaTypes = await listMediaTypes();
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <BackLink href="/lists">Listelerim</BackLink>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{list.title}</h1>
        {list.description ? <p className="max-w-2xl whitespace-pre-line text-muted-foreground">{list.description}</p> : null}
        <div className="flex flex-wrap items-center gap-1.5">
          <VisibilityBadge visibility={list.visibility} />
          {list.isRanked ? (
            <Badge>
              <ListOrdered /> Sıralı
            </Badge>
          ) : null}
          <Badge>{data.countsLabel}</Badge>
          {list.archivedAt ? (
            <Badge>
              <Archive /> Arşivde
            </Badge>
          ) : null}
          <span className="ml-auto flex items-center gap-1">
            <ArchiveListButton listId={list.id} title={list.title} archived={list.archivedAt !== null} />
            <ExportMenu base={`/lists/${list.id}`} />
          </span>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <aside className="flex min-w-0 flex-col gap-4 lg:order-2">
          <Card>
            <CardHeader>
              <CardTitle>Paylaş</CardTitle>
            </CardHeader>
            <CardContent>
              <SharePanel listId={list.id} title={list.title} visibility={list.visibility} />
            </CardContent>
          </Card>
          <details className="group rounded-xl border bg-card shadow-xs">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-5 font-semibold">
              <Settings className="size-4 text-muted-foreground" /> Liste ayarları
            </summary>
            <div className="flex flex-col gap-6 px-5 pb-5">
              <ListSettingsForm
                listId={list.id}
                values={{ title: list.title, description: list.description, visibility: list.visibility, isRanked: list.isRanked }}
              />
              <RemoveWatchedSetting listId={list.id} on={list.removeWatched} />
              <DeleteListButton listId={list.id} title={list.title} />
            </div>
          </details>
        </aside>

        <div className="flex min-w-0 flex-col gap-6 lg:order-1">
          <Card>
            <CardHeader>
              <CardTitle>Öge ekle</CardTitle>
            </CardHeader>
            <CardContent>
              <AddListItemForm listId={list.id} mediaTypes={mediaTypes} existing={data.existing} />
            </CardContent>
          </Card>
          <section>
            <ItemFilterProvider>
              <SectionTitle
                action={
                  items.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <RandomPick local={candidates} showLabel="Listede göster" />
                      {items.length > 1 ? <SortSelect value={sort} options={SORTS} save={setListSortAction.bind(null, list.id)} /> : null}
                    </div>
                  ) : null
                }
              >
                Ögeler{" "}
                <span className="font-normal text-muted-foreground">
                  (<FilteredCount items={filterKeys} />)
                </span>
              </SectionTitle>
              {items.length > 0 ? (
                <>
                  <div className="mb-3 flex items-start justify-end gap-3">
                    <ItemFilterBar items={filterKeys} types={typeCounts} className="min-w-0 flex-1" />
                    <LayoutToggle value={layout} save={saveLayout} />
                  </div>
                  <p className="mb-3 text-xs text-muted-foreground">
                    {sort !== "manual"
                      ? "Liste seçtiğin sıralamayla gösteriliyor; listeyi açan herkes böyle görür. Sürükleyerek sıralamak için “Elle”yi seç."
                      : layout === "posters"
                        ? "Afişler sürüklenmez: sırayı değiştirmek için Ayrıntılı ya da Kompakt görünüme geç. Sıralama ve görünüm seçimin listeyi açan herkes için geçerli olur."
                        : "Sırayı değiştirmek için soldaki tutamacı sürükle. Sıralama ve görünüm seçimin listeyi açan herkes için geçerli olur."}
                  </p>
                  <ListItemsEditor
                    listId={list.id}
                    isRanked={list.isRanked}
                    sort={sort}
                    layout={layout}
                    items={items}
                    shareTargets={data.shareTargets}
                    finishing={{ remembered: list.removeWhenFinished, automatic: list.removeWatched }}
                  />
                </>
              ) : (
                <EmptyState title="Liste boş">Yukarıdan ilk ögeyi ekle.</EmptyState>
              )}
              <ShowLinkedItem />
            </ItemFilterProvider>
          </section>
        </div>
      </div>
    </div>
  );
}

/** The media types a list holds, most common first, for its type filter. */
function countTypes(items: readonly { media: { mediaType: string }; type: { icon: string; label: string } }[]): TypeCount[] {
  const counts = new Map<string, TypeCount>();
  for (const item of items) {
    const known = counts.get(item.media.mediaType);
    if (known) known.count += 1;
    else counts.set(item.media.mediaType, { slug: item.media.mediaType, label: item.type.label, icon: item.type.icon, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}
