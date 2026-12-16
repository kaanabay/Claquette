import { Info } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A catalog item's own page. */
export const itemHref = (mediaItemId: string) => `/items/${mediaItemId}`;

/**
 * "Ayrıntılar": the item's own page, beside "İzledim" on a list's rows and in a cover's dialog (never inside a menu).
 * `compact`: only the icon, as "İzledim" is on compact rows. Not prefetched: a list shows dozens of them.
 */
export function ItemPageLink({
  mediaItemId,
  title,
  compact = false,
  className,
}: {
  mediaItemId: string;
  title: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={itemHref(mediaItemId)}
      prefetch={false}
      aria-label={`“${title}” ayrıntıları`}
      title={compact ? "Ayrıntılar" : undefined}
      className={cn(buttonVariants({ variant: "outline", size: compact ? "icon" : "sm" }), compact ? "size-8 shrink-0" : "h-7 px-2.5", className)}
    >
      <Info /> {compact ? null : "Ayrıntılar"}
    </Link>
  );
}
