"use client";

import { Dices, ExternalLink, ListChecks } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { matchesFilter, useItemFilter, useShowItem } from "@/components/item-filter";
import { Button, buttonVariants } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { ListenLinks } from "@/modules/media/components/listen-links";
import { MediaCover } from "@/modules/media/components/media-cover";
import { MediaTitle } from "@/modules/media/components/media-title";
import { isMusic } from "@/modules/media/music";
import { formatTitle } from "@/modules/media/titles";
import {
  ALONE_LINE,
  drawPick,
  emptyPickMessage,
  pickButtonLabel,
  pickKinds,
  pickLine,
  SPIN_LINES,
  type LocalCandidate,
  type PickCandidate,
  type PickKind,
  type PickScope,
} from "../random-pick";

export type { LocalCandidate };

/** What the dialog draws from: the candidates (all of them, or a sample from the server), how many there are by type, and `total` with finished ones. */
type Loaded = { total: number; candidates: PickCandidate[]; kinds: PickKind[] };

type Phase =
  | { kind: "loading" }
  | { kind: "choose" }
  | { kind: "empty"; message: string }
  | { kind: "error" }
  | { kind: "spinning"; reel: PickCandidate[]; frame: number }
  | { kind: "landed"; pick: PickCandidate; line: string };

/** The choice of every type at once. */
const ALL = "all";

const CONFETTI: Record<string, string[]> = {
  movie: ["🎬", "🍿", "⭐", "✨"],
  tv: ["📺", "🍿", "⭐", "✨"],
  book: ["📚", "🔖", "⭐", "✨"],
  album: ["💿", "🎶", "⭐", "✨"],
  song: ["🎵", "🎶", "🎤", "✨"],
  podcast: ["🎧", "🎙️", "⭐", "✨"],
};

/** How long each frame of the reel stays: quick at first, slowing down before it lands (about two seconds in all). */
const frameDelay = (frame: number, frames: number) => 45 + Math.pow(frame / frames, 3) * 420;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * "Bana bir şey seç": draws an item, turns a reel of covers and lands on it with a line from the stars.
 * With `local` it picks from the page's items (what its search and type filter show, none the viewer
 * finished); without, from all of the viewer's lists outside the archive (`/api/lists/pick`, the type filter
 * of "Listelerim" applies). Candidates of more than one type: it asks which type first, or all of them.
 */
export function RandomPick({
  local,
  scope = local ? "list" : "all",
  showLabel = "Sayfada göster",
  className,
}: {
  local?: LocalCandidate[];
  scope?: PickScope;
  /** The button that shows the pick on the page (opening the fold or the long list it is in) and lights it up. */
  showLabel?: string;
  className?: string;
}) {
  const filter = useItemFilter();
  const type = filter?.type ?? null;
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const label = pickButtonLabel(type);

  // `kind`: one type only (asked after the first load); null for what the page shows.
  const load = async (kind: string | null): Promise<Loaded> => {
    if (local) {
      const shown = local.filter((candidate) => matchesFilter(filter, candidate.filterKey));
      const unfinished = shown.filter((candidate) => !candidate.finished);
      return {
        total: shown.length,
        candidates: kind ? unfinished.filter((candidate) => candidate.media.mediaType === kind) : unfinished,
        kinds: pickKinds(unfinished),
      };
    }
    const wanted = kind ?? type;
    const response = await fetch(`/api/lists/pick${wanted ? `?type=${encodeURIComponent(wanted)}` : ""}`, { cache: "no-store" });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()) as Loaded;
  };

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} aria-label={label} title={label} className={className}>
        <Dices /> <span className="hidden sm:inline">{label}</span>
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy={headingId} className="w-[min(24rem,calc(100vw-2rem))]">
        <PickStage headingId={headingId} type={type} load={load} scope={scope} onPage={local !== undefined} showLabel={showLabel} close={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function PickStage({
  headingId,
  type,
  load,
  scope,
  onPage,
  showLabel,
  close,
}: {
  headingId: string;
  type: string | null;
  load: (kind: string | null) => Promise<Loaded>;
  scope: PickScope;
  /** The candidates are the page's own items: shown there; otherwise opened where they live. */
  onPage: boolean;
  showLabel: string;
  close: () => void;
}) {
  const showItem = useShowItem();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [kinds, setKinds] = useState<PickKind[]>([]);
  // The type drawn from: a slug or ALL; null until known.
  const [chosen, setChosen] = useState<string | null>(null);
  const [spin, setSpin] = useState(0);
  const [spinLine] = useState(() => SPIN_LINES[Math.floor(Math.random() * SPIN_LINES.length)]);
  // Every candidate of the first load, and the ones of the type chosen (what "Bir daha çevir" draws from).
  const everything = useRef<PickCandidate[]>([]);
  const pool = useRef<PickCandidate[]>([]);
  const last = useRef<{ pick?: number; line?: number }>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  function draw() {
    const candidates = pool.current;
    const { index, reel } = drawPick(candidates, Math.random, { avoid: last.current.pick });
    const pick = candidates[index];
    const line = candidates.length === 1 ? { index: last.current.line ?? -1, text: ALONE_LINE } : pickLine(pick.media.mediaType, Math.random, last.current.line);
    last.current = { pick: index, line: line.index };
    setSpin((count) => count + 1);
    const land = () => setPhase({ kind: "landed", pick, line: line.text });
    if (reducedMotion() || reel.length <= 1) {
      land();
      return;
    }
    const turn = (frame: number) => {
      if (frame >= reel.length - 1) {
        land();
        return;
      }
      setPhase({ kind: "spinning", reel, frame });
      timer.current = setTimeout(() => turn(frame + 1), frameDelay(frame, reel.length));
    };
    turn(0);
  }

  /** Draws from one type, or from all of them; a type the first load holds only part of is asked for again. */
  function choose(slug: string) {
    setChosen(slug);
    last.current = {};
    const kind = kinds.find((candidate) => candidate.slug === slug);
    const held = slug === ALL ? everything.current : everything.current.filter((candidate) => candidate.media.mediaType === slug);
    if (slug === ALL || (kind && held.length >= kind.count)) {
      pool.current = held;
      draw();
      return;
    }
    setPhase({ kind: "loading" });
    load(slug).then(
      (result) => {
        if (!alive.current) return;
        pool.current = result.candidates;
        if (result.candidates.length === 0) setPhase({ kind: "empty", message: emptyPickMessage(slug, 0, scope) });
        else draw();
      },
      () => {
        if (alive.current) setPhase({ kind: "error" });
      },
    );
  }

  // The candidates come once per opening; "Bir daha çevir" draws again from them.
  useEffect(() => {
    alive.current = true;
    load(null).then(
      (result) => {
        if (!alive.current) return;
        everything.current = result.candidates;
        setKinds(result.kinds);
        if (result.candidates.length === 0) {
          setPhase({ kind: "empty", message: emptyPickMessage(type, result.total, scope) });
        } else if (result.kinds.length > 1) {
          setPhase({ kind: "choose" });
        } else {
          setChosen(result.kinds[0]?.slug ?? null);
          pool.current = result.candidates;
          draw();
        }
      },
      () => {
        if (alive.current) setPhase({ kind: "error" });
      },
    );
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
    // Once per opening: the dialog renders this only while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const landed = phase.kind === "landed" ? phase.pick : null;
  const shown = phase.kind === "spinning" ? phase.reel[phase.frame] : landed;
  const chosenKind = kinds.find((kind) => kind.slug === chosen);
  const drawingFrom = chosen === ALL ? "🎲 Tümü" : chosenKind ? `${chosenKind.icon} ${chosenKind.label}` : null;

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <div className="flex flex-col items-center gap-1">
        <p id={headingId} className="text-sm font-medium text-muted-foreground">
          {phase.kind === "landed"
            ? "Bugünün seçimi"
            : phase.kind === "choose"
              ? "Hangi türden seçeyim?"
              : phase.kind === "empty" || phase.kind === "error"
                ? "Bana bir şey seç"
                : spinLine}
        </p>
        {drawingFrom && (phase.kind === "spinning" || phase.kind === "landed") ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{drawingFrom}</span>
            {kinds.length > 1 && phase.kind === "landed" ? (
              <button type="button" onClick={() => setPhase({ kind: "choose" })} className="font-medium text-primary underline-offset-4 hover:underline">
                Türü değiştir
              </button>
            ) : null}
          </p>
        ) : null}
      </div>

      <div className="relative flex min-h-56 w-full items-center justify-center">
        {phase.kind === "choose" ? (
          <div className="flex w-full flex-col gap-2">
            {[...kinds, { slug: ALL, label: "Tümü", icon: "🎲", count: kinds.reduce((sum, kind) => sum + kind.count, 0) }].map((kind) => (
              <Button key={kind.slug} type="button" variant="outline" onClick={() => choose(kind.slug)} className="w-full justify-between">
                <span>
                  {kind.icon} {kind.label}
                </span>
                <span className="tabular-nums text-muted-foreground">{kind.count}</span>
              </Button>
            ))}
          </div>
        ) : shown ? (
          <div key={phase.kind === "spinning" ? `frame-${phase.frame}` : `pick-${spin}`} className="flex w-full flex-col items-center gap-2">
            {landed ? <Confetti type={landed.media.mediaType} /> : null}
            <MediaCover
              src={shown.media.imageUrl}
              title={formatTitle(shown.media)}
              icon={shown.type.icon}
              className={cn(
                "w-32 shadow-lg",
                phase.kind === "spinning" ? "opacity-80 motion-safe:animate-pick-flip" : "ring-4 ring-primary/70 motion-safe:animate-pick-pop",
              )}
            />
            {phase.kind === "spinning" ? <p className="max-w-full truncate text-sm text-muted-foreground">{formatTitle(shown.media)}</p> : null}
          </div>
        ) : phase.kind === "loading" ? (
          <Dices className="size-12 text-muted-foreground motion-safe:animate-spin" aria-hidden />
        ) : (
          <p className="text-sm text-muted-foreground">
            {phase.kind === "empty" ? phase.message : "Şu an seçilemedi. Biraz sonra yeniden dene."}
          </p>
        )}
      </div>

      {phase.kind === "landed" ? (
        <div role="status" className="flex w-full flex-col items-center gap-3 motion-safe:animate-pick-in">
          <p className="text-lg font-semibold text-balance">{phase.line}</p>
          <div className="min-w-0 max-w-full">
            <p data-pick-title className="font-medium leading-snug wrap-anywhere">
              <MediaTitle media={phase.pick.media} />
            </p>
            <p className="text-xs text-muted-foreground wrap-anywhere">
              {[phase.pick.media.year, phase.pick.media.creators.slice(0, 2).join(", "), phase.pick.listTitle].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" size="sm" onClick={draw}>
              <Dices /> Bir daha çevir
            </Button>
            {onPage ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const { key, open } = phase.pick;
                  close();
                  // Folds open and long lists show more to bring it out; should none hold it, its own page opens.
                  showItem(key, open ? () => router.push(open.href) : undefined);
                }}
              >
                <ListChecks /> {showLabel}
              </Button>
            ) : phase.pick.open ? (
              <Link href={phase.pick.open.href} onClick={close} className={buttonVariants({ size: "sm", variant: "outline" })}>
                <ListChecks /> {phase.pick.open.label}
              </Link>
            ) : null}
            {phase.pick.externalUrl && !isMusic(phase.pick.media.mediaType) ? (
              <a href={phase.pick.externalUrl} target="_blank" rel="noreferrer" className={buttonVariants({ size: "sm", variant: "ghost" })}>
                <ExternalLink /> Kaynakta aç
              </a>
            ) : null}
          </div>
          {/* An album or a song: where to put it on right away. */}
          <ListenLinks media={{ ...phase.pick.media, externalUrl: phase.pick.externalUrl }} className="justify-center text-sm" />
        </div>
      ) : null}

      <Button type="button" size="sm" variant="ghost" onClick={close} className="text-muted-foreground">
        Kapat
      </Button>
    </div>
  );
}

/** A burst of the type's emoji around the cover as the pick lands (left out when motion is reduced). */
function Confetti({ type }: { type: string }) {
  const [pieces] = useState(() => {
    if (reducedMotion()) return [];
    const emoji = CONFETTI[type] ?? ["✨", "🎉", "⭐"];
    return Array.from({ length: 14 }, (_, i) => {
      const angle = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
      const distance = 80 + Math.random() * 60;
      return {
        emoji: emoji[i % emoji.length],
        style: {
          "--x": `${Math.round(Math.cos(angle) * distance)}px`,
          "--y": `${Math.round(Math.sin(angle) * distance * 0.8)}px`,
          "--r": `${Math.round(Math.random() * 120 - 60)}deg`,
          animationDelay: `${Math.round(Math.random() * 120)}ms`,
        } as CSSProperties,
      };
    });
  });
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {pieces.map((piece, i) => (
        <span key={i} className="pick-confetti absolute top-1/2 left-1/2 text-xl" style={piece.style}>
          {piece.emoji}
        </span>
      ))}
    </div>
  );
}
