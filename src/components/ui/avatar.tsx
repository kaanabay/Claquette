import Link from "next/link";
import { avatarTone } from "@/lib/tones";
import { cn, initials } from "@/lib/utils";
import { avatarUrl } from "@/modules/people/avatar";

/**
 * A person's profile photo, or their initials on a color of their own. `seed` is their user id; `avatar`
 * the photo's version (`users.avatar_version`), empty without one. The initials stay under the photo, so a
 * photo that doesn't load leaves them showing.
 */
export function Avatar({ name, seed, avatar, className }: { name: string; seed: string; avatar?: string | null; className?: string }) {
  const src = avatarUrl(seed, avatar);
  return (
    <span
      title={name}
      className={cn(
        "relative inline-flex size-8 shrink-0 select-none items-center justify-center overflow-hidden rounded-full text-xs font-semibold ring-2 ring-background",
        avatarTone(seed),
        className,
      )}
    >
      {initials(name)}
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- our own small route, already sized; next/image adds nothing
        <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
      ) : null}
    </span>
  );
}

/** Overlapping avatars; with `hrefFor`, each one is a link (to the person's profile). */
export function AvatarStack({
  people,
  max = 5,
  hrefFor,
}: {
  people: { id: string; name: string; avatar?: string | null }[];
  max?: number;
  hrefFor?: (id: string) => string;
}) {
  const shown = people.slice(0, max);
  return (
    <span className="flex -space-x-2">
      {shown.map((person) =>
        hrefFor ? (
          <Link key={person.id} href={hrefFor(person.id)} className="rounded-full hover:z-10 hover:opacity-90">
            <Avatar name={person.name} seed={person.id} avatar={person.avatar} className="size-7 text-[10px]" />
            <span className="sr-only">{person.name}</span>
          </Link>
        ) : (
          <Avatar key={person.id} name={person.name} seed={person.id} avatar={person.avatar} className="size-7 text-[10px]" />
        ),
      )}
      {people.length > max ? (
        <span className="inline-flex size-7 items-center justify-center rounded-full bg-muted text-[10px] font-medium ring-2 ring-background">
          +{people.length - max}
        </span>
      ) : null}
    </span>
  );
}
