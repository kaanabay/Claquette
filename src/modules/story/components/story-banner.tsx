import { ChevronRight, Sparkles } from "lucide-react";
import Link from "next/link";

/** The home page's door to the year's story, while it is open and has something to tell. */
export function StoryBanner({ year }: { year: string }) {
  return (
    <Link
      href="/story"
      prefetch={false}
      className="group flex items-center gap-4 rounded-2xl bg-linear-to-br from-amber-600 via-orange-800 to-stone-900 p-5 text-white shadow-sm transition-shadow hover:shadow-md"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-white/15">
        <Sparkles className="size-6" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-lg font-semibold">{year} hikâyen hazır</span>
        <span className="text-sm text-white/85">Bir yıl, birkaç kartta. 15 Ocak&apos;a kadar burada.</span>
      </span>
      <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}
