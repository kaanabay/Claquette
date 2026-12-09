import { Inbox, Plus, Send, Users } from "lucide-react";
import Link from "next/link";
import { Fold, ShowMore } from "@/components/fold";
import { FilterEmpty, FilteredCount, FilterGroup } from "@/components/item-filter";
import { Avatar } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { AnswerButtons } from "@/modules/entries/components/answer-buttons";
import { EntryCard } from "@/modules/entries/components/entry-card";
import { entryFilterKey } from "@/modules/entries/filter-key";
import type { EntryCard as EntryCardData } from "@/modules/entries/queries";
import { formatTitle } from "@/modules/media/titles";
import { PersonLink } from "@/modules/people/components/person-link";
import { BOX_STAGES, type BoxPerson, type BoxStage } from "../domain/box";
import type { ChallengePageData } from "../queries";

type Half = "received" | "sent";

// The words are the same for every media type: a box may take films, books and music at once.
const STAGE_TITLES: Record<Half, Record<BoxStage, string>> = {
  received: { waiting: "Cevap bekliyor", toWatch: "Kabul ettiklerin", done: "Bitti", rejected: "Reddettiklerin" },
  sent: { waiting: "Cevap bekliyor", toWatch: "Kabul etti", done: "Bitti", rejected: "Reddetti" },
};

/**
 * The page of an "Öneri kutusu" (a list without rounds): what was suggested to the viewer and what
 * they suggested, each person by person and split by where the suggestion stands. What is still on
 * starts open; what is over (finished, rejected) starts folded. Suggestions between other people,
 * in a crowded group, are folded away at the end.
 */
export function BoxBoard({ data }: { data: ChallengePageData }) {
  if (!data.box) return null;
  const { received, sent, others } = data.box;
  const avatars = new Map(data.participants.map((participant) => [participant.userId, participant.avatar]));
  const canSuggest = data.suggestion.allowed;
  const suggestHref = `/challenges/${data.challenge.id}?add=1`;

  if (received.length + sent.length + others.length === 0) {
    return (
      <EmptyState icon={<Inbox />} title="Kutu boş">
        {canSuggest ? (
          <>
            Birine bir şey önerdiğinde burada görünür.{" "}
            <Link href={suggestHref} className="font-medium underline underline-offset-4">
              Öneri yap
            </Link>
          </>
        ) : (
          "Biri bir şey önerdiğinde burada görünür."
        )}
      </EmptyState>
    );
  }

  const otherKeys = others.map((card) => entryFilterKey(card));
  return (
    <>
      <BoxHalf half="received" groups={received} data={data} avatars={avatars} />
      <BoxHalf
        half="sent"
        groups={sent}
        data={data}
        avatars={avatars}
        action={
          canSuggest ? (
            <Link href={suggestHref} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Plus /> Öner
            </Link>
          ) : null
        }
      />
      {others.length > 0 ? (
        <Fold
          remember="box-others"
          defaultOpen={false}
          items={otherKeys}
          title={
            <>
              <Users className="size-5 text-muted-foreground" aria-hidden /> Diğer öneriler{" "}
              <span className="font-normal text-muted-foreground">
                (<FilteredCount items={otherKeys} />)
              </span>
            </>
          }
        >
          <p className="mb-4 text-sm text-muted-foreground">Gruptaki başka kişilerin birbirine yaptığı öneriler.</p>
          <ShowMore initial={6} items={otherKeys} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {others.map((card) => (
              <EntryCard key={card.id} card={card} showRound={false} />
            ))}
          </ShowMore>
        </Fold>
      ) : null}
    </>
  );
}

function BoxHalf({
  half,
  groups,
  data,
  avatars,
  action,
}: {
  half: Half;
  groups: BoxPerson<EntryCardData>[];
  data: ChallengePageData;
  avatars: ReadonlyMap<string, string | null>;
  action?: React.ReactNode;
}) {
  const keys = groups.flatMap((group) => BOX_STAGES.flatMap((stage) => group.stages[stage].map((card) => entryFilterKey(card))));
  const title = half === "received" ? "Sana önerilenler" : "Senin önerdiklerin";
  // With one other person (the usual pair), the heading names them and the person rows go.
  const only = groups.length === 1 ? groups[0].person : null;

  return (
    <Fold
      remember={`box-${half}`}
      label={title}
      items={keys.length > 0 ? keys : undefined}
      action={action}
      title={
        <>
          {half === "received" ? (
            <Inbox className="size-5 text-muted-foreground" aria-hidden />
          ) : (
            <Send className="size-5 text-muted-foreground" aria-hidden />
          )}{" "}
          {title}
          {only ? <span className="font-normal text-muted-foreground">· {only.name}</span> : null}
          <span className="font-normal text-muted-foreground">
            (<FilteredCount items={keys} />)
          </span>
        </>
      }
    >
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {half === "received" ? "Henüz sana bir şey önerilmedi." : "Henüz kimseye bir şey önermedin."}
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <PersonGroup key={group.person.id} half={half} group={group} data={data} avatar={avatars.get(group.person.id) ?? null} showPerson={!only} />
          ))}
          <FilterEmpty items={keys} />
        </div>
      )}
    </Fold>
  );
}

function PersonGroup({
  half,
  group,
  data,
  avatar,
  showPerson,
}: {
  half: Half;
  group: BoxPerson<EntryCardData>;
  data: ChallengePageData;
  avatar: string | null;
  showPerson: boolean;
}) {
  const keys = BOX_STAGES.flatMap((stage) => group.stages[stage].map((card) => entryFilterKey(card)));
  return (
    <FilterGroup items={keys}>
      <div className="flex flex-col gap-3">
        {showPerson ? (
          <p className="flex items-center gap-2 border-b pb-2 text-sm font-semibold">
            <Avatar name={group.person.name} seed={group.person.id} avatar={avatar} className="size-6 text-[10px]" />
            <PersonLink id={group.person.id} name={group.person.name} />
            <span className="font-normal text-muted-foreground">
              <FilteredCount items={keys} />
            </span>
          </p>
        ) : null}
        {BOX_STAGES.map((stage) => {
          const cards = group.stages[stage];
          if (cards.length === 0) return null;
          const stageKeys = cards.map((card) => entryFilterKey(card));
          return (
            <Fold
              key={stage}
              level={3}
              // What is over only grows: folded.
              defaultOpen={stage === "waiting" || stage === "toWatch"}
              remember={`box-${stage}`}
              items={stageKeys}
              title={
                <>
                  {STAGE_TITLES[half][stage]}{" "}
                  <span className="font-normal text-muted-foreground">
                    <FilteredCount items={stageKeys} />
                  </span>
                </>
              }
            >
              <ShowMore initial={6} items={stageKeys} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {cards.map((card) => {
                  const answer = data.answers[card.id];
                  return (
                    <EntryCard
                      key={card.id}
                      card={card}
                      showState={false}
                      showRound={false}
                      footer={answer ? <AnswerButtons entryId={card.id} title={formatTitle(card.media)} answer={answer} /> : null}
                    />
                  );
                })}
              </ShowMore>
            </Fold>
          );
        })}
      </div>
    </FilterGroup>
  );
}
