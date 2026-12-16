"use client";

import { ChevronLeft, ChevronRight, Download, Pause, Play, RotateCcw, Star, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { MediaCover } from "@/modules/media/components/media-cover";
import type { Slide } from "../domain";
import type { GroupCard, StoryItem, StoryView } from "../queries";

// The year's story: full screen, one card at a time like a phone's stories. A card moves on by itself when
// its bar fills (not with reduced motion); a tap moves on, a tap near the left edge goes back, holding
// still pauses. The arrow keys and the buttons do the same.

/** How long each kind of card stays, in seconds; the last one stays until closed. */
const SECONDS: Record<Slide["kind"], number> = {
  cover: 5,
  count: 8,
  months: 8,
  rhythm: 7,
  firstLast: 9,
  favourites: 10,
  creators: 8,
  group: 11,
  end: 0,
};

const THEMES: Record<Slide["kind"], string> = {
  cover: "from-amber-600 via-orange-900 to-stone-950",
  count: "from-rose-600 via-fuchsia-950 to-stone-950",
  months: "from-sky-600 via-indigo-950 to-stone-950",
  rhythm: "from-emerald-600 via-teal-950 to-stone-950",
  firstLast: "from-violet-600 via-purple-950 to-stone-950",
  favourites: "from-amber-500 via-rose-900 to-stone-950",
  creators: "from-cyan-600 via-sky-950 to-stone-950",
  group: "from-orange-600 via-red-950 to-stone-950",
  end: "from-amber-600 via-orange-900 to-stone-950",
};

const isControl = (target: EventTarget | null) => target instanceof Element && target.closest("a, button") !== null;

export function StoryPlayer({ view, yearHref, imageHref }: { view: StoryView; yearHref: string; imageHref: string | null }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const leaving = useRef(false);
  const pressedAt = useRef<number | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const count = view.slides.length;
  const slide = view.slides[Math.min(index, count - 1)];
  const go = (next: number) => setIndex(Math.max(0, Math.min(count - 1, next)));

  // Shown as a modal over everything (the header too), so nothing behind takes focus. A route hidden by
  // <Activity> runs this cleanup: the dialog closes without leaving, and opens again when shown.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    leaving.current = false;
    if (!dialog.open) dialog.showModal();
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      leaving.current = true;
      dialog.close();
      root.style.overflow = overflow;
    };
  }, []);

  const leave = () => {
    if (window.history.length > 1) router.back();
    else router.replace("/");
  };

  const running = !paused && !held;
  return (
    <dialog
      ref={ref}
      aria-label={`${view.year} hikâyen`}
      onClose={() => {
        if (!leaving.current) leave();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") go(index + 1);
        else if (event.key === "ArrowLeft") go(index - 1);
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-stone-950 p-0 text-white backdrop:bg-black"
    >
      <div className="mx-auto flex h-full w-full max-w-md flex-col sm:py-4">
        <div className={cn("relative flex min-h-0 flex-1 flex-col overflow-hidden bg-linear-to-b sm:rounded-3xl", THEMES[slide.kind])}>
          <header className="relative z-10 flex flex-col gap-3 bg-linear-to-b from-black/45 to-transparent px-4 pt-4 pb-6">
            <div className="flex gap-1" aria-hidden>
              {view.slides.map((item, at) => (
                <span key={at} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                  {at < index || (at === index && item.kind === "end") ? (
                    <span className="block h-full w-full bg-white" />
                  ) : at === index ? (
                    <span
                      key={`run-${index}`}
                      className="story-progress block h-full bg-white"
                      style={{ "--story-duration": `${SECONDS[item.kind]}s`, animationPlayState: running ? "running" : "paused" } as CSSProperties}
                      onAnimationEnd={() => go(index + 1)}
                    />
                  ) : null}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">
                Claquette · {view.year}
              </span>
              <span className="sr-only" aria-live="polite">{`Kart ${index + 1} / ${count}`}</span>
              <span className="ml-auto flex items-center gap-1">
                {slide.kind !== "end" ? (
                  <button
                    type="button"
                    onClick={() => setPaused((value) => !value)}
                    aria-label={paused ? "Devam et" : "Durdur"}
                    className="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
                  >
                    {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => ref.current?.close()}
                  aria-label="Kapat"
                  className="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
                >
                  <X className="size-5" aria-hidden />
                </button>
              </span>
            </div>
          </header>

          <div
            data-story-stage
            className="relative z-0 flex min-h-0 flex-1 cursor-pointer flex-col overflow-y-auto px-6 pb-4 select-none"
            onPointerDown={(event) => {
              if (isControl(event.target)) return;
              pressedAt.current = Date.now();
              setHeld(true);
            }}
            onPointerUp={() => setHeld(false)}
            onPointerCancel={() => setHeld(false)}
            onPointerLeave={() => setHeld(false)}
            onClick={(event) => {
              if (isControl(event.target)) return;
              // Holding to read is a pause, not a tap.
              const long = pressedAt.current !== null && Date.now() - pressedAt.current > 400;
              pressedAt.current = null;
              if (long) return;
              const box = event.currentTarget.getBoundingClientRect();
              go(event.clientX - box.left < box.width * 0.3 ? index - 1 : index + 1);
            }}
          >
            <section key={index} aria-roledescription="kart" aria-label={`Kart ${index + 1} / ${count}`} data-story-card={slide.kind} className="my-auto flex flex-col gap-5 py-4">
              <SlideBody slide={slide} view={view} yearHref={yearHref} imageHref={imageHref} restart={() => setIndex(0)} />
            </section>
          </div>

          <footer className="relative z-10 flex items-center justify-between px-3 pb-3">
            <button
              type="button"
              onClick={() => go(index - 1)}
              disabled={index === 0}
              aria-label="Önceki kart"
              className="flex size-10 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-0"
            >
              <ChevronLeft className="size-5" aria-hidden />
            </button>
            <span className="text-xs tabular-nums text-white/70" aria-hidden>
              {index + 1} / {count}
            </span>
            <button
              type="button"
              onClick={() => go(index + 1)}
              disabled={index === count - 1}
              aria-label="Sonraki kart"
              className="flex size-10 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-0"
            >
              <ChevronRight className="size-5" aria-hidden />
            </button>
          </footer>
        </div>
      </div>
    </dialog>
  );
}

/** Comes in a moment after the card: `step` orders the parts of a card. */
function In({ step = 0, className, children }: { step?: number; className?: string; children: ReactNode }) {
  return (
    <div className={cn("motion-safe:animate-story-in", className)} style={{ animationDelay: `${step * 140}ms` }}>
      {children}
    </div>
  );
}

const Eyebrow = ({ children }: { children: ReactNode }) => <p className="text-sm font-medium tracking-wide text-white/75 uppercase">{children}</p>;

const Big = ({ children, label }: { children: ReactNode; label?: string }) => (
  <p className="flex items-baseline gap-3">
    <span className="text-7xl font-semibold tracking-tighter tabular-nums motion-safe:animate-story-pop sm:text-8xl">{children}</span>
    {label ? <span className="text-xl text-white/80">{label}</span> : null}
  </p>
);

function ItemRow({ item, caption, detail }: { item: StoryItem; caption?: string; detail?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <MediaCover src={item.imageUrl} title={item.title} icon={item.icon} className="w-14 ring-white/20" />
      <div className="flex min-w-0 flex-col gap-0.5">
        {caption ? <span className="text-xs text-white/70">{caption}</span> : null}
        <span className="font-medium leading-snug wrap-anywhere">{item.title}</span>
        {detail ? <span className="text-sm text-white/80">{detail}</span> : null}
      </div>
    </div>
  );
}

function PersonRow({ person, caption, detail }: { person: { id: string; name: string; avatar: string | null }; caption: string; detail: string }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar name={person.name} seed={person.id} avatar={person.avatar} className="size-11 text-sm ring-white/30" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs text-white/70">{caption}</span>
        <span className="font-medium wrap-anywhere">
          {person.name} <span className="font-normal text-white/80">· {detail}</span>
        </span>
      </div>
    </div>
  );
}

function SlideBody({
  slide,
  view,
  yearHref,
  imageHref,
  restart,
}: {
  slide: Slide;
  view: StoryView;
  yearHref: string;
  imageHref: string | null;
  restart: () => void;
}) {
  const { personal, person, year } = view;
  switch (slide.kind) {
    case "cover":
      return (
        <>
          <In>
            <Avatar name={person.name} seed={person.id} avatar={person.avatar} className="size-20 text-2xl ring-4 ring-white/30" />
          </In>
          <In step={1}>
            <h2 className="text-5xl leading-[1.05] font-semibold tracking-tight">
              {person.firstName}, {year} senin için nasıl geçti?
            </h2>
          </In>
          <In step={2}>
            <p className="text-lg text-white/85">
              {personal
                ? "Birkaç kartta bir yıl."
                : view.groups.length > 0
                  ? "Günlüğün bu yıl boş kalmış, ama grubun boş durmamış."
                  : "Bu yıl buraya pek bir şey yazılmamış. Yeni yıl seninle başlasın."}
            </p>
          </In>
          <In step={3}>
            <p className="text-sm text-white/65">Dokun: ileri · Sol kenar: geri · Basılı tut: dur</p>
          </In>
        </>
      );
    case "count":
      if (!personal) return null;
      return (
        <>
          <In>
            <Eyebrow>Bu yıl</Eyebrow>
          </In>
          <In step={1}>
            <Big label="kayıt">{personal.watches}</Big>
            <p className="mt-1 text-lg text-white/85">{personal.items === personal.watches ? "hepsi ayrı bir öge" : `${personal.items} farklı öge`}</p>
          </In>
          <In step={2}>
            <ul className="flex flex-col gap-2 text-xl">
              {personal.types.slice(0, 5).map((type) => (
                <li key={type.slug} className="flex items-center gap-3">
                  <span aria-hidden>{type.icon}</span>
                  {type.line}
                </li>
              ))}
            </ul>
          </In>
          {personal.rewatches > 0 ? (
            <In step={3}>
              <p className="flex items-center gap-2 text-white/85">
                <RotateCcw className="size-4" aria-hidden /> Bunlardan {personal.rewatches} tanesi yeniden.
              </p>
            </In>
          ) : null}
        </>
      );
    case "months": {
      if (!personal?.busiestMonth) return null;
      const most = Math.max(...personal.months, 1);
      return (
        <>
          <In>
            <Eyebrow>Yılın ritmi</Eyebrow>
          </In>
          <In step={1}>
            <h2 className="text-4xl leading-tight font-semibold tracking-tight">En yoğun ayın {personal.busiestMonth.name}</h2>
            <p className="mt-1 text-lg text-white/85">{personal.busiestMonth.count} kayıt</p>
          </In>
          <In step={2}>
            <ol className="flex items-end gap-1" aria-label="Aylara göre kayıtlar">
              {personal.months.map((value, at) => (
                <li key={at} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <span className="flex h-40 w-full items-end justify-center border-b border-white/30" aria-hidden>
                    {value > 0 ? (
                      <span
                        className={cn("w-full max-w-5 rounded-t", at === personal.busiestMonth?.index ? "bg-white" : "bg-white/45")}
                        style={{ height: `${(value / most) * 100}%` }}
                      />
                    ) : null}
                  </span>
                  <span className="text-[10px] text-white/70" aria-hidden>
                    {personal.monthShorts[at]}
                  </span>
                  <span className="sr-only">{`${personal.monthNames[at]}: ${value} kayıt`}</span>
                </li>
              ))}
            </ol>
          </In>
        </>
      );
    }
    case "rhythm":
      if (!personal) return null;
      return (
        <>
          <In>
            <Eyebrow>Seri</Eyebrow>
          </In>
          {personal.streak ? (
            <In step={1}>
              <Big label="gün üst üste">{personal.streak.days}</Big>
              <p className="mt-2 text-lg text-white/85">{personal.streak.range} arası her gün bir şey bitirdin.</p>
            </In>
          ) : null}
          {personal.busiestDay ? (
            <In step={2}>
              <p className="text-2xl leading-snug">
                En dolu günün <span className="font-semibold">{personal.busiestDay.day}</span>: {personal.busiestDay.count} kayıt.
              </p>
            </In>
          ) : null}
        </>
      );
    case "firstLast":
      if (!personal) return null;
      return (
        <>
          <In>
            <Eyebrow>Baştan sona</Eyebrow>
          </In>
          <In step={1}>
            <ItemRow item={personal.first} caption="Yıla bununla başladın" detail={personal.first.day} />
          </In>
          <In step={2}>
            <ItemRow item={personal.last} caption={view.running ? "Şimdilik son" : "Yılı bununla kapattın"} detail={personal.last.day} />
          </In>
        </>
      );
    case "favourites":
      if (!personal) return null;
      return (
        <>
          <In>
            <Eyebrow>En sevdiklerin</Eyebrow>
          </In>
          {personal.averageRating !== null ? (
            <In step={1}>
              <p className="text-2xl">
                Ortalama puanın <span className="font-semibold">{personal.averageRating}</span>
                <span className="text-white/75"> · {personal.ratingCount} puan</span>
              </p>
            </In>
          ) : null}
          <In step={2} className="flex flex-col gap-3">
            {personal.topRated.slice(0, 4).map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                detail={
                  <span className="flex items-center gap-1">
                    <Star className="size-3.5 fill-current" aria-hidden /> {item.rating}/10
                  </span>
                }
              />
            ))}
          </In>
        </>
      );
    case "creators":
      if (!personal) return null;
      return (
        <>
          <In>
            <Eyebrow>Dönüp durduğun isimler</Eyebrow>
          </In>
          <In step={1}>
            <ol className="flex flex-col gap-4">
              {personal.topCreators.map((creator, at) => (
                <li key={creator.name} className="flex items-baseline gap-3">
                  <span className="text-2xl text-white/60 tabular-nums">{at + 1}</span>
                  <span className={cn("font-semibold wrap-anywhere", at === 0 ? "text-4xl leading-tight" : "text-2xl")}>{creator.name}</span>
                  <span className="shrink-0 text-white/75">{creator.count} öge</span>
                </li>
              ))}
            </ol>
          </In>
        </>
      );
    case "group": {
      const group = view.groups.find((item) => item.id === slide.groupId);
      return group ? <GroupSlide group={group} /> : null;
    }
    case "end":
      return (
        <>
          <In>
            <Eyebrow>{year} bu kadar</Eyebrow>
          </In>
          <In step={1}>
            <h2 className="text-4xl leading-tight font-semibold tracking-tight">
              {view.running ? "Yıl bitmeden küçük bir bakış." : "Yeni yılda görüşmek üzere."}
            </h2>
          </In>
          <In step={2} className="flex flex-col gap-2.5">
            {imageHref ? (
              <a
                href={imageHref}
                download
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white px-4 font-medium text-stone-950 hover:bg-white/90"
              >
                <Download className="size-4" aria-hidden /> Görseli indir
              </a>
            ) : null}
            <Link
              href={yearHref}
              prefetch={false}
              className="flex h-11 items-center justify-center rounded-xl border border-white/40 px-4 font-medium hover:bg-white/10"
            >
              Yılın bütün sayıları
            </Link>
            <button type="button" onClick={restart} className="flex h-11 items-center justify-center gap-2 rounded-xl px-4 font-medium hover:bg-white/10">
              <RotateCcw className="size-4" aria-hidden /> Baştan izle
            </button>
          </In>
        </>
      );
  }
}

function GroupSlide({ group }: { group: GroupCard }) {
  let step = 2;
  return (
    <>
      <In>
        <Eyebrow>{group.name}</Eyebrow>
      </In>
      <In step={1}>
        <Big label="bitirme">{group.finishes}</Big>
        <p className="mt-1 text-lg text-white/85">
          {`${group.lists} ortak listede`}
          {group.together > 0 ? ` · ${group.together} ögeyi birden çok kişi bitirdi` : ""}
        </p>
      </In>
      {group.top ? (
        <In step={step++}>
          <ItemRow item={group.top} caption="En çok kişinin bitirdiği" detail={`${group.top.people} kişi`} />
        </In>
      ) : null}
      {group.favourite ? (
        <In step={step++}>
          <ItemRow item={group.favourite} caption="Grubun en sevdiği" detail={`ortalama ${group.favourite.average} · ${group.favourite.ratings} puan`} />
        </In>
      ) : null}
      {group.finisher ? (
        <In step={step++}>
          <PersonRow person={group.finisher} caption="En çok bitiren" detail={String(group.finisher.count)} />
        </In>
      ) : null}
      {group.suggester ? (
        <In step={step++}>
          <PersonRow person={group.suggester} caption="En çok öneren" detail={String(group.suggester.count)} />
        </In>
      ) : null}
      <In step={step}>
        <p className="text-white/85">{group.mine > 0 ? `Bunların ${group.mine} tanesi senden.` : "Bu yıl orada sen bir şey bitirmedin."}</p>
      </In>
    </>
  );
}
