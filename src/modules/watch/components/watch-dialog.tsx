"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import type { WatchInfo } from "../queries";
import { WatchOffers } from "./watch-offers";

/**
 * "Nerede izlenir?" for a list row, in a dialog. It asks `/api/media/watch` each time it opens (the
 * dialog's content mounts only while open), so pages load nothing for it.
 */
export function WatchDialog({ open, onClose, mediaItemId, title }: { open: boolean; onClose: () => void; mediaItemId: string; title: string }) {
  const headingId = useId();
  return (
    <Modal open={open} onClose={onClose} labelledBy={headingId}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 id={headingId} className="text-lg font-semibold leading-snug">
            Nerede izlenir?
          </h2>
          <p className="text-sm text-muted-foreground wrap-anywhere">{title}</p>
        </div>
        <Offers mediaItemId={mediaItemId} />
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Kapat
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Offers({ mediaItemId }: { mediaItemId: string }) {
  const [state, setState] = useState<{ info: WatchInfo | null } | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/media/watch?media=${encodeURIComponent(mediaItemId)}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as WatchInfo) : null))
      // Offline or a deploy in progress: the dialog says so.
      .catch(() => null)
      .then((info) => {
        if (live) setState({ info });
      });
    return () => {
      live = false;
    };
  }, [mediaItemId]);

  if (!state) return <Skeleton className="h-16" aria-label="Yükleniyor" />;
  if (!state.info) return <p className="text-sm text-muted-foreground">Şu an bilgi alınamadı; biraz sonra yeniden dene.</p>;
  return <WatchOffers info={state.info} />;
}
