"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/**
 * "Geri" on a page opened from many places (an item's own page): back where the viewer came from, the way the
 * browser goes back (the page behind keeps its state); a page opened first in its tab goes to `fallback`.
 */
export function BackButton({ fallback, children = "Geri" }: { fallback: string; children?: ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href={fallback}
      onClick={(event) => {
        if (window.history.length <= 1) return;
        event.preventDefault();
        router.back();
      }}
      className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" /> {children}
    </Link>
  );
}
