import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Fold } from "@/components/fold";
import { FilteredCount, ItemFilterBar, ItemFilterProvider } from "@/components/item-filter";
import { PageSkeleton } from "@/components/page-skeleton";
import { FlashNotice } from "@/components/ui/flash-notice";
import { isUuid } from "@/lib/utils";
import { requireUser } from "@/modules/auth/session";
import { Board } from "@/modules/boards/components/board";
import { listBoardNotes } from "@/modules/boards/queries";
import { AddPanel } from "@/modules/challenges/components/add-panel";
import { BoxBoard } from "@/modules/challenges/components/box-board";
import { ChallengeHeader } from "@/modules/challenges/components/challenge-header";
import { EntryBoard } from "@/modules/challenges/components/entry-board";
import { OffRoundPanel } from "@/modules/challenges/components/off-round-panel";
import { DroppedPanel, PlanPanel, SuggestionsPanel } from "@/modules/challenges/components/plan-panel";
import { entryPickCandidates, typeLookup } from "@/modules/entries/pick";
import { RandomPick } from "@/modules/lists/components/random-pick";
import { finishedAmong } from "@/modules/lists/queries";
import { PoolPanel } from "@/modules/challenges/components/pool-panel";
import { RoundPanel } from "@/modules/challenges/components/round-panel";
import { RoundsPanel } from "@/modules/challenges/components/rounds-panel";
import { getChallengePage, getSuggestPageData } from "@/modules/challenges/queries";
import { SortSelect } from "@/modules/media/components/sort-select";
import { listMediaTypes } from "@/modules/media/service";
import { isSortKey, type SortKey, sortRows } from "@/modules/media/sort";

export const metadata: Metadata = { title: "Ortak liste" };

export default function ChallengePage({ params, searchParams }: PageProps<"/challenges/[challengeId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Challenge params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const single = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const BOARD_SORTS: readonly SortKey[] = ["newest", "oldest", "title", "year"];

async function Challenge({ params, searchParams }: Pick<PageProps<"/challenges/[challengeId]">, "params" | "searchParams">) {
  const [{ challengeId }, query] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  // ?add=1 opens the add panel; round / mode / media come from the plan's and rounds' links and
  // personal lists, as (whom a group admin adds for) from "Adına ekle".
  const link = { round: single(query.round), mode: single(query.mode), media: single(query.media), as: single(query.as) };
  const [data, types, adder] = await Promise.all([
    getChallengePage(user.id, challengeId),
    listMediaTypes(),
    query.add !== undefined ? getSuggestPageData(user.id, challengeId, link) : null,
  ]);
  if (!data) notFound();
  // Every item of the list: the board's columns, and the pool's candidates it leaves out.
  const cards = [...data.board.flatMap((column) => column.entries), ...(data.pool?.candidates ?? [])];
  const [notes, finished] = await Promise.all([
    listBoardNotes({ challengeId: data.challenge.id }, { id: user.id, canManage: data.access.canManage }),
    finishedAmong(user.id, cards.map((card) => card.media.id)),
  ]);
  const pick = entryPickCandidates(cards, finished, typeLookup(types));

  const typeLabels = Object.fromEntries(types.map((type) => [type.slug, `${type.icon} ${type.label}`]));
  // The type filter offers the types the list holds; the search box is there once there are two items.
  const typeCounts = data.mediaTypeCounts.map(({ slug, count }) => {
    const type = types.find((candidate) => candidate.slug === slug);
    return { slug, count, label: type?.label ?? slug, icon: type?.icon ?? "✨" };
  });
  // Notices after a redirect: only ids of items that are really here count.
  const added = (single(query.added) ?? "").split(",").filter((id) => isUuid(id) && Object.hasOwn(data.titles, id));
  const removed = single(query.removed);
  const saved = single(query.saved);
  // Lists without a plan can be ordered by date, name or year (planned rounds keep their dates).
  const requestedSort = single(query.sort);
  const boardSort = isSortKey(requestedSort) && requestedSort !== "manual" ? requestedSort : "newest";

  return (
    <div className="flex flex-col gap-8">
      <ChallengeHeader data={data} typeLabels={typeLabels} adding={adder !== null} boardCount={notes.length} />
      {adder ? <AddPanel data={adder} link={link} closeHref={`/challenges/${data.challenge.id}`} /> : null}
      {added.length > 0 ? (
        <FlashNotice
          id={`added:${added.join(",")}`}
          message={added.length === 1 ? `“${data.titles[added[0]]}” eklendi.` : `${added.length} öge eklendi.`}
          highlightIds={added}
          params={["added"]}
        />
      ) : null}
      {saved && /^\d+$/.test(saved) ? <FlashNotice id={`saved:${saved}`} message="Liste ayarları kaydedildi." params={["saved"]} /> : null}
      {removed && isUuid(removed) && !Object.hasOwn(data.titles, removed) ? (
        <FlashNotice id={`removed:${removed}`} message="Öge listeden silindi." params={["removed"]} />
      ) : null}
      <ItemFilterProvider>
        {cards.length > 0 ? (
          <div className="flex flex-wrap items-start gap-3">
            <ItemFilterBar items={data.filterKeys} types={typeCounts} className="min-w-0 flex-1" />
            <RandomPick local={pick} scope="list" showLabel="Listede göster" className="ml-auto" />
          </div>
        ) : null}
        {data.box ? (
          <BoxBoard data={data} />
        ) : data.plan ? (
          <>
            <PlanPanel data={data} />
            <SuggestionsPanel data={data} />
            <OffRoundPanel data={data} />
            <DroppedPanel data={data} />
          </>
        ) : (
          <>
            <RoundPanel data={data} />
            <RoundsPanel data={data} kind="upcoming" />
            <RoundsPanel data={data} kind="past" />
            <PoolPanel data={data} />
            <OffRoundPanel data={data} />
            <Fold
              remember="board"
              title={
                <>
                  Ögeler{" "}
                  <span className="font-normal text-muted-foreground">
                    (<FilteredCount items={data.filterKeys} />)
                  </span>
                </>
              }
              action={data.entryCount > 1 ? <SortSelect value={boardSort} options={BOARD_SORTS} /> : null}
            >
              <EntryBoard
                board={data.board.map((column) => ({
                  ...column,
                  entries: sortRows(column.entries, boardSort, (card) => ({ addedAt: card.createdAt, media: card.media })),
                }))}
                answers={data.answers}
              />
            </Fold>
          </>
        )}
      </ItemFilterProvider>
      <Board
        notes={notes}
        board={{ challengeId: data.challenge.id }}
        hint="Bu listeyle ilgili notlar: aralarından seçeceğiniz yönetmenler, bağlantılar, fikirler. Herkes ekleyip düzenleyebilir; işaretlenebilir liste de olur."
      />
    </div>
  );
}
