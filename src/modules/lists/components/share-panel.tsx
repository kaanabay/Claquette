"use client";

import { Check, Copy, Globe, Lock, MessageCircle, Share2, Users } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { setListVisibilityAction } from "../actions";
import type { ListVisibility } from "../domain";

const subscribe = () => () => {};

const SAYS: Record<ListVisibility, { icon: typeof Lock; text: string; className?: string }> = {
  private: { icon: Lock, text: "Bu liste gizli; yalnızca sen görüyorsun." },
  contacts: {
    icon: Users,
    text: "Kişilerine açık: seninle aynı grupta olanlar giriş yapınca görür. Linki başka biri açarsa liste yokmuş gibi görünür.",
    className: "text-sky-600 dark:text-sky-400",
  },
  public: { icon: Globe, text: "Herkese açık: linki olan herkes görebilir, giriş yapması gerekmez.", className: "text-success" },
};

const MOVES: Record<ListVisibility, { to: ListVisibility; label: string; icon: typeof Lock; main: boolean }[]> = {
  private: [
    { to: "contacts", label: "Kişilerime aç", icon: Users, main: true },
    { to: "public", label: "Herkese aç", icon: Globe, main: false },
  ],
  contacts: [
    { to: "public", label: "Herkese aç", icon: Globe, main: false },
    { to: "private", label: "Gizli yap", icon: Lock, main: false },
  ],
  public: [
    { to: "contacts", label: "Yalnız kişilerime aç", icon: Users, main: false },
    { to: "private", label: "Gizli yap", icon: Lock, main: false },
  ],
};

/**
 * Who sees the list, its link (copy, WhatsApp, the phone's share sheet) once someone else may open it,
 * and the switches to the other two levels.
 */
export function SharePanel({ listId, title, visibility }: { listId: string; title: string; visibility: ListVisibility }) {
  const origin = useSyncExternalStore(subscribe, () => window.location.origin, () => "");
  const canShare = useSyncExternalStore(subscribe, () => typeof navigator.share === "function", () => false);
  const [copied, setCopied] = useState(false);
  const url = `${origin}/lists/${listId}`;
  const says = SAYS[visibility];

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <says.icon className={`mt-0.5 size-4 shrink-0 ${says.className ?? ""}`} /> {says.text}
      </p>
      {visibility !== "private" ? (
        <>
          <code className="block min-w-0 truncate rounded-lg bg-muted px-3 py-2 text-xs">{origin ? url : `/lists/${listId}`}</code>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}>
              {copied ? <Check /> : <Copy />} {copied ? "Kopyalandı" : "Bağlantıyı kopyala"}
            </Button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-2 rounded-md border bg-card px-3 text-xs font-medium transition-colors hover:bg-muted [&_svg]:size-4"
            >
              <MessageCircle /> WhatsApp
            </a>
            {canShare ? (
              <Button variant="outline" size="sm" onClick={() => navigator.share({ title, url }).catch(() => {})}>
                <Share2 /> Paylaş
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
      <ActionForm action={setListVisibilityAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="listId" value={listId} />
        {MOVES[visibility].map((move) => (
          <SubmitButton
            key={move.to}
            name="visibility"
            value={move.to}
            size="sm"
            variant={move.main ? "default" : "ghost"}
            className={move.main ? undefined : "text-muted-foreground"}
          >
            <move.icon /> {move.label}
          </SubmitButton>
        ))}
      </ActionForm>
    </div>
  );
}
