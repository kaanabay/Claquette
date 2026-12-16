import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink, PageSkeleton } from "@/components/page-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/dates";
import { ActivityFeed } from "@/modules/activity/components/activity-feed";
import { requireUser } from "@/modules/auth/session";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { DeleteEntryButton } from "@/modules/entries/components/delete-entry-button";
import {
  NotesSection,
  OffRoundActions,
  PeopleProgress,
  PlanActions,
  ProgressPanel,
  StateActions,
  VotePanel,
} from "@/modules/entries/components/entry-panels";
import { OFF_ROUND } from "@/modules/entries/placement";
import { PersonLink } from "@/modules/people/components/person-link";
import { getEntryPage } from "@/modules/entries/queries";
import { listPeople } from "@/modules/entries/tracking";
import { ItemPageLink } from "@/modules/items/components/item-page-link";
import { MediaHeader } from "@/modules/media/components/media-header";
import { formatTitle } from "@/modules/media/titles";
import { WhereToWatch } from "@/modules/watch/components/where-to-watch";
import { isWatchable } from "@/modules/watch/domain";

export const metadata: Metadata = { title: "Öge" };

export default function EntryPage({ params }: PageProps<"/entries/[entryId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Entry params={params} />
    </Suspense>
  );
}

async function Entry({ params }: Pick<PageProps<"/entries/[entryId]">, "params">) {
  const { entryId } = await params;
  const user = await requireUser();
  const data = await getEntryPage(user.id, entryId);
  if (!data) notFound();

  const { entry, access, current, transitions, plan, offRound, people, tracking, mine, notes, votes, votedByMe, activity, canDelete, onMyLists } =
    data;
  // A box's accepted item has no round either, but it is a suggestion to one person, not "Tur dışı".
  const isOffRound = offRound.place === "off" && !entry.box;
  const where = entry.box
    ? " · Öneri kutusu"
    : entry.roundLabel
      ? ` · ${entry.roundLabel}`
      : isOffRound
        ? ` · ${OFF_ROUND}`
        : plan?.isSuggestion
          ? " · Önerilerde"
          : entry.isPoolCandidate
            ? " · Havuzda"
            : "";
  const media = entry.media;

  return (
    <div className="flex flex-col gap-8">
      <BackLink href={`/challenges/${access.challenge.id}`}>{access.challenge.title}</BackLink>

      <MediaHeader media={media} type={entry.type} holding={onMyLists}>
        <ItemPageLink mediaItemId={media.id} title={formatTitle(media)} className="w-fit" />
      </MediaHeader>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{isOffRound ? OFF_ROUND : plan && !plan.isSuggestion ? "Plan" : "Öneri"}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <p className="flex flex-wrap items-center gap-1.5 text-sm">
                {entry.suggestedBy ? (
                  <PersonLink id={entry.suggestedBy.id} name={entry.suggestedBy.name} className="font-medium" />
                ) : (
                  <span className="font-medium">Silinmiş kullanıcı</span>
                )}
                {plan || isOffRound ? (
                  <span>{plan?.isSuggestion ? "önerdi" : "ekledi"}</span>
                ) : (
                  <>
                    <ArrowRight className="size-3.5 text-muted-foreground" />
                    {entry.suggestedFor ? (
                      <PersonLink id={entry.suggestedFor.id} name={entry.suggestedFor.name} className="font-medium" />
                    ) : (
                      <span className="font-medium">Tüm grup</span>
                    )}
                  </>
                )}
                <span className="text-muted-foreground">
                  · {formatDate(todayIn(access.challenge.timezone, entry.createdAt))}
                  {where}
                </span>
              </p>
              {entry.pitch ? (
                <blockquote className="border-l-2 border-primary pl-3 text-sm italic text-muted-foreground">“{entry.pitch}”</blockquote>
              ) : null}
              {plan ? <PlanActions entryId={entry.id} roundIndex={entry.roundIndex} plan={plan} dropped={current.category === "dropped"} /> : null}
              {entry.box ? null : <OffRoundActions entryId={entry.id} title={formatTitle(media)} offRound={offRound} />}
              <StateActions
                entryId={entry.id}
                current={current}
                transitions={transitions}
                waiting={tracking?.overdue ? listPeople(tracking.waiting, user.id) : null}
              />
              {canDelete ? (
                <div className="border-t pt-3">
                  <DeleteEntryButton entryId={entry.id} title={formatTitle(media)} />
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Notlar</CardTitle>
            </CardHeader>
            <CardContent>
              <NotesSection entryId={entry.id} notes={notes} userId={user.id} />
            </CardContent>
          </Card>
        </div>

        <aside className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Senin durumun</CardTitle>
            </CardHeader>
            <CardContent>
              <ProgressPanel entryId={entry.id} title={formatTitle(media)} mediaType={media.mediaType} mine={mine} />
            </CardContent>
          </Card>
          {isWatchable(media) && media.externalId ? <WhereToWatch userId={user.id} externalId={media.externalId} /> : null}
          {entry.isPoolCandidate && access.isParticipant ? (
            <Card>
              <CardHeader>
                <CardTitle>Oylama</CardTitle>
              </CardHeader>
              <CardContent>
                <VotePanel entryId={entry.id} votes={votes} votedByMe={votedByMe} />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Grup</CardTitle>
            </CardHeader>
            <CardContent>
              <PeopleProgress people={people} mediaType={media.mediaType} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Geçmiş</CardTitle>
            </CardHeader>
            <CardContent>
              <ActivityFeed items={activity} context="entry" />
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
