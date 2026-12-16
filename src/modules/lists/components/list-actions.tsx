"use client";

import { Plus, Settings, Share2 } from "lucide-react";
import { useCallback, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { ExistingMedia } from "@/modules/media/keys";
import type { MediaTypeOption } from "@/modules/media/types";
import type { ListVisibility } from "../domain";
import { AddListItemForm } from "./add-list-item-form";
import { DeleteListButton, ListSettingsForm } from "./list-forms";
import { RemoveWatchedSetting } from "./remove-watched";
import { SharePanel } from "./share-panel";

/**
 * The owner's buttons over a personal list: adding, sharing and the settings open in a dialog, so the page
 * spends its room on the items.
 */
export function ListActions({
  list,
  mediaTypes,
  existing,
}: {
  list: {
    id: string;
    title: string;
    description: string | null;
    visibility: ListVisibility;
    isRanked: boolean;
    removeWatched: boolean;
  };
  mediaTypes: MediaTypeOption[];
  existing: ExistingMedia;
}) {
  return (
    <>
      <AddDialog listId={list.id} mediaTypes={mediaTypes} existing={existing} />
      <DialogButton label="Paylaş" icon={<Share2 />} title="Paylaş">
        <SharePanel listId={list.id} title={list.title} visibility={list.visibility} />
      </DialogButton>
      <DialogButton label="Ayarlar" icon={<Settings />} title="Liste ayarları">
        <div className="flex flex-col gap-6">
          <ListSettingsForm
            listId={list.id}
            values={{ title: list.title, description: list.description, visibility: list.visibility, isRanked: list.isRanked }}
          />
          <RemoveWatchedSetting listId={list.id} on={list.removeWatched} />
          <DeleteListButton listId={list.id} title={list.title} />
        </div>
      </DialogButton>
    </>
  );
}

function AddDialog({ listId, mediaTypes, existing }: { listId: string; mediaTypes: MediaTypeOption[]; existing: ExistingMedia }) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus /> Öge ekle
      </Button>
      {/* Kept while closed: picks waiting in the basket survive a click outside. */}
      <Modal open={open} onClose={close} labelledBy={headingId} keepMounted className="w-[min(40rem,calc(100vw-2rem))]">
        <div className="flex flex-col gap-4">
          <DialogHeading id={headingId} onClose={close}>
            Öge ekle
          </DialogHeading>
          <AddListItemForm listId={listId} mediaTypes={mediaTypes} existing={existing} onAdded={close} />
        </div>
      </Modal>
    </>
  );
}

function DialogButton({ label, icon, title, children }: { label: string; icon: ReactNode; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const close = () => setOpen(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {icon} {label}
      </Button>
      <Modal open={open} onClose={close} labelledBy={headingId}>
        <div className="flex flex-col gap-4">
          <DialogHeading id={headingId} onClose={close}>
            {title}
          </DialogHeading>
          {children}
        </div>
      </Modal>
    </>
  );
}

function DialogHeading({ id, onClose, children }: { id: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 id={id} className="text-lg font-semibold leading-snug">
        {children}
      </h2>
      <Button size="sm" variant="ghost" onClick={onClose}>
        Kapat
      </Button>
    </div>
  );
}
