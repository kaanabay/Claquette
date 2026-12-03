"use client";

import { CalendarPlus, Check, X } from "lucide-react";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { PlaceForm } from "@/modules/challenges/components/place-form";
import { answerSuggestionAction } from "../actions";
import { answeredNotice, type PlanChoice, type SuggestionAnswer } from "../answer";

/**
 * "Kabul et" / "Reddet" on the card of a suggestion that waits for the viewer, so it is answered
 * where it shows instead of on the item's page. A planning list's idea is accepted into a round
 * ("Plana ekle" with the round picker). The notice of a tap offers "Geri al".
 */
export function AnswerButtons({
  entryId,
  title,
  answer,
  plan = null,
}: {
  entryId: string;
  title: string;
  answer: SuggestionAnswer;
  plan?: PlanChoice | null;
}) {
  const [pending, startTransition] = useTransition();

  function move(stateId: string, kind: "accept" | "reject") {
    startTransition(async () => {
      const result = await answerSuggestionAction(entryId, stateId);
      if ("error" in result) {
        toast(result.error, { isError: true });
        return;
      }
      toast(answeredNotice(title, kind), {
        action: {
          label: "Geri al",
          onClick: async () => {
            const undone = await answerSuggestionAction(entryId, result.previous);
            if ("error" in undone) toast(undone.error, { isError: true });
          },
        },
      });
    });
  }

  const { rejectStateId } = answer;
  const reject = rejectStateId ? (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={pending}
      className="h-7 px-2.5 text-muted-foreground"
      onClick={() => move(rejectStateId, "reject")}
    >
      <X /> Reddet
    </Button>
  ) : null;

  if (answer.kind === "plan") {
    return (
      <div className="mt-1 flex flex-col items-start gap-2">
        {plan ? (
          <PlaceForm
            entryId={entryId}
            options={plan.options}
            defaultIndex={plan.defaultIndex}
            participantCount={plan.participantCount}
            label={
              <>
                <CalendarPlus /> Plana ekle
              </>
            }
          />
        ) : null}
        {reject}
      </div>
    );
  }
  const { acceptStateId } = answer;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {acceptStateId ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          className="h-7 px-2.5"
          onClick={() => move(acceptStateId, "accept")}
        >
          <Check /> Kabul et
        </Button>
      ) : null}
      {reject}
    </div>
  );
}
