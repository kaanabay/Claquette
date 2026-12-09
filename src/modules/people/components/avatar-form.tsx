"use client";

import { Camera } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { removeAvatarAction, uploadAvatarAction } from "../actions";
import { AVATAR_SIZE, centerSquare, MAX_AVATAR_BYTES } from "../avatar";

type Picked = { blob: Blob; preview: string };

/**
 * "Profil fotoğrafı" on "Hesabım". The picture never leaves the browser as it was: its middle square is
 * redrawn at 256 px (which also drops what the camera wrote in the file, like the place), shown, and only
 * sent on "Kaydet".
 */
export function AvatarForm({ userId, name, avatar }: { userId: string; name: string; avatar: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function pick(file: File) {
    setError(null);
    try {
      const blob = await squarePhoto(file);
      setPicked({ blob, preview: await dataUrl(blob) });
    } catch {
      setError("Bu dosya açılamadı. JPEG ya da PNG bir fotoğraf dene.");
    }
  }

  function save() {
    if (!picked) return;
    startTransition(async () => {
      const data = new FormData();
      data.set("photo", picked.blob, "avatar");
      const result = await uploadAvatarAction(data);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setPicked(null);
      toast("Profil fotoğrafın kaydedildi.");
    });
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await removeAvatarAction();
      if (result?.error) setError(result.error);
      else toast("Profil fotoğrafın kaldırıldı.");
    });
  }

  return (
    <div className="flex items-center gap-4">
      {picked ? (
        // eslint-disable-next-line @next/next/no-img-element -- a picture made in the browser (data URL)
        <img src={picked.preview} alt="Yeni profil fotoğrafın" className="size-20 shrink-0 rounded-full object-cover ring-2 ring-background" />
      ) : (
        <Avatar name={name} seed={userId} avatar={avatar} className="size-20 text-xl" />
      )}
      <div className="flex min-w-0 flex-col gap-2">
        {picked ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={save} disabled={pending}>
              Kaydet
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPicked(null)} disabled={pending}>
              Vazgeç
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={pending}>
              <Camera /> {avatar ? "Fotoğrafı değiştir" : "Fotoğraf yükle"}
            </Button>
            {avatar ? (
              <Button size="sm" variant="ghost" onClick={remove} disabled={pending}>
                Kaldır
              </Button>
            ) : null}
          </div>
        )}
        {picked ? <p className="text-xs text-muted-foreground">Fotoğrafın ortası kare olarak kullanılır.</p> : null}
        <input
          ref={input}
          type="file"
          accept="image/*"
          tabIndex={-1}
          aria-hidden
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void pick(file);
          }}
        />
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The picture's middle square at 256 px, as WebP (or JPEG where the browser can't write WebP). */
async function squarePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { x, y, size } = centerSquare(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  // A transparent picture gets a white background (JPEG has none of its own).
  context.fillStyle = "#fff";
  context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, x, y, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  const tries: [string, number][] = [
    ["image/webp", 0.85],
    ["image/jpeg", 0.85],
    ["image/jpeg", 0.6],
  ];
  for (const [type, quality] of tries) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (blob && blob.type === type && blob.size <= MAX_AVATAR_BYTES) return blob;
  }
  throw new Error("Could not encode");
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
