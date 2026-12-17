<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Claquette project notes

Stack: Next.js 16 (App Router, Cache Components + Partial Prefetching), React 19, TypeScript, Tailwind v4,
Drizzle ORM 0.45 + postgres.js (PostgreSQL), Better Auth (username + password), Zod 4, Vitest.
UI copy is Turkish; code, identifiers and comments are English. Docs live in `docs/` (Turkish).

Commands: `npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`,
`npm run db:generate` (after schema edits), `npm run db:migrate`.

Layout: `src/app` holds routing only; features live in `src/modules/<feature>/`:
`domain/` or `domain.ts` (pure, unit-tested), `service.ts` (writes), `queries.ts` (reads),
`actions.ts` (Server Actions), `components/`. Schema: `src/db/schema/*`, migrations: `drizzle/`.

Naming: a "challenge" in code is an "ortak liste" (shared list) in the UI; personal lists ("Listelerim")
are `lists` / `src/modules/lists`. Never write "etkinlik" in UI copy.

Rules that keep this codebase working:
- Every page renders its user-specific part inside `<Suspense>`; reading the session or the DB outside
  a boundary fails the Cache Components build.
- Authorize close to the data: pages and Server Actions call `requireUser()` and check membership via
  `getChallengeAccess` / `requireMembership`. The proxy is only an optimistic redirect. `getMembership` gives the
  site admin (`SITE_ADMINS`) owner rights in every group; ask `findMembership` when you mean "is a member".
- List settings go through `planSettingsChange` (`src/modules/challenges/domain/settings.ts`): a settings change never
  deletes or moves items; consequences are confirmed first, anything that would need it is blocked.
- Server Actions return `ActionState`; throw `AppError` for user-facing failures, call `refresh()` after
  mutations, `redirect()` after creates.
- Routes stay mounted (hidden) via React `<Activity>`: use `useFieldId()` for label/input ids and wrap
  create forms in `FreshAfterSubmit`. In browser tests, filter locators with `{ visible: true }`.
- In `sql` templates, outer columns of correlated subqueries must use `qualified(column)` from `src/db/sql.ts`
  (Drizzle renders columns unqualified in single-table queries). Prefer grouped queries merged in code.
- New suggestion rules implement `ChallengeStrategy` (`src/modules/challenges/domain/strategies`) and are
  registered in `STRATEGIES`; new metadata sources implement `MediaProvider` (`src/modules/media/providers`; people and their
  works through the optional `searchPeople` / `worksBy`) and get their attribution on the About page (`src/app/(app)/about/page.tsx`) and in the footer.
- The engine reasons about workflow state *categories* (pending/active/done/dropped), never state labels.
- Completion follows people, not dates (`src/modules/entries/tracking.ts`): an entry is done when everyone it is
  meant for has finished it, and "overdue" is derived from round dates on every read, never stored. Placing or
  moving an item never flips its state; a past round asks who finished it.
- "Tur dışı" (`src/modules/entries/placement.ts`) is an item with no round that the group took on (active or done):
  nothing stores it, `placeOf` reads it from the round and the state's category, so a pool candidate or a planning
  suggestion is "waiting" (pending). It exists on every kind of list, outside the strategy's rules, and is tracked like a
  round's item without a date (never overdue). A pool candidate someone settles alone leaves the pool for it, and one
  nobody will finish is dropped (`stateAfterProgress`). Moves return where the item was, for "Geri al" (`takeOffRound`,
  `returnFromOffRound`). "İzlemeyeceğim" (`skipped`) settles a person like finishing does.
- "Öneri kutusu" (strategy `box`, `roundless`; ask `isRoundless` / `ROUNDLESS_KEYS`) is a shared list without rounds:
  nothing makes a round for it (`syncRounds`, `createRoundsThrough`, `getCurrentRound`), a suggestion goes to one person
  picked on purpose (placement `direct`; an item once per person) and is never "Tur dışı" (`EntryCard.box`). Only the two
  people hear of it (`isNotifiable`) or move it (`canChangeState` `between`); home shows only what waits for an answer.
  The kind is the first question of a new list and never changes (`planSettingsChange`). Its page is `BoxBoard`
  (`domain/box.ts`: "Sana önerilenler" / "Senin önerdiklerin", person by person); "Listeme ekle" offers it ("Öner").
- Pages search and filter their items in place (`src/components/item-filter.tsx`): wrap item sections in
  `ItemFilterProvider` and show `ItemFilterBar`. Each item has a `FilterKey` (`mediaFilterKey`, `entryFilterKey`; text
  folded by `src/lib/search-text.ts`); `EntryCard` follows the filter itself, other item markup uses `FilterItem` or
  `FilterGroup`, folds and long lists take the keys (`Fold items`, `ShowMore items`), counts `FilteredCount`. A key's
  `id` is the item's `data-highlight-id`: showing an item (`useShowItem`) opens the folds and lengthens the long lists
  holding it (`useRevealListener`); a list page does the same for a link's `#item-<id>` (`ShowLinkedItem`).
  The diary also filters by day, rating and person (`Facets`; its keys carry `day`, `rating`, `people`; these open folds
  like a search) and orders its rows in up to three chained levels (`src/modules/diary/browse.ts`: a tie goes oldest day
  first, a missing value last); `DiaryBrowser` gets the rows rendered on the server and only picks and orders them.
- Every page with items offers "Bana bir şey seç" (`RandomPick`, `src/modules/lists/components/random-pick.tsx`) inside its
  `ItemFilterProvider`, given `local` candidates (`entryPickCandidates`, `diaryPickCandidates`, `finishPickCandidates`) with
  `finished` for what the viewer finished (`finishedAmong`); on a page of one's own finishes nothing is (a rewatch). Item
  markup keeps `data-highlight-id` for "Sayfada göster" (an item the page can't bring out opens its own place, `open`).
  Candidates of several types: the dialog asks the type first ("Tümü" too).
- On lists without planning an addition may name any round (`targets.ts`: past, current, or on a calendar ahead,
  created with `createRoundsThrough`); the strategy's own `suggestionOptions` is asked about that round
  (`roundOptions`). Group admins may add for another participant (`as`, `canAddAs`); the item is credited to them and
  a round's item starts accepted (`startingCategory`). Rounds ahead redraw their assignments when participants change.
- Planning (`planning()` on a strategy, `domain/plan.ts`, `planning.ts`) may create future rounds early.
  Rounds must stay contiguous from index 0 (use `createRoundsThrough`), and the current round is found by
  date (`getCurrentRound`), never as "the latest row".
- Only `/lists/<uuid>` bypasses the proxy (public personal lists); such pages use `getCurrentUser()` and
  `canViewList(visibility, viewer)`, and a list not open to the viewer must look exactly like a missing one. A personal
  list is private, "Kişilerim" (`contacts`: people sharing a group with the owner, signed in) or public; the viewer is
  `owner`, `contact` or `anyone` (`viewerOf`, `profileAccess`; the site admin outside the owner's groups is `anyone`).
  Anything shown from a list (diary marks, profile lists) asks the same rule.
- A page reused with different search params keeps its client state: key forms by those params (the URL's,
  not data derived from them, or a `refresh()` remounts the form and drops its action state).
- Forms that add media hold the picks with `useBasket` + `MediaPicker` and read them with `readMediaToAdd`;
  services add items one by one and return a `BatchResult`, so one failure doesn't block the rest. Give the picker
  `rememberAs` (per list, the diary, a shared list) so it opens on the type last picked there (`useRememberedType`). A
  form that stays open announces with `announceAdded`: it lights up the new rows where they are and never scrolls.
- Wherever an item shows, the viewer can put it on one of their lists ("Listeme ekle"): `EntryCard` offers it
  itself, other item markup ends its row with `AddToListMenu` (`src/modules/lists/components/add-to-list.tsx`,
  given the catalog item's id), and an existing menu takes `ListTargets`. The lists (archived ones left out, in the
  person's "Listelerim" order) come from `/api/lists/targets` each time the menu opens; pages load nothing for the menu. "Yeni liste" at its end makes a
  private, unranked list holding the item (`createListWithItemAction`); its "Geri al" deletes the list if left empty.
  The trigger is marked when the viewer's lists hold the item (`holding`): pages load it with their items in one query
  (`loadListsHolding`; `EntryCard.onMyLists` comes with the cards), never per item.
- A suggestion waiting for the viewer is answered on its card: `answerOf` (`src/modules/entries/answer.ts`) says
  what it asks of them, and the page passes `AnswerButtons` as the `EntryCard` footer ("Kabul et" / "Reddet"; a
  planning list's idea goes into a round there). Home and a list's item board do this; a planning list's "Öneriler"
  keeps its own footer.
- Adding to a shared list happens on its page (`?add=1`). Announce results with `toast()`; after a redirect,
  pass ids in the URL (`?added=`, `?removed=`), validate them on the page and render `FlashNotice`.
  Effects re-run when a hidden route is shown again: guard one-off side effects.
- Name media items with `formatTitle` / `MediaTitle` (`src/modules/media/titles.ts`): original first, Turkish in
  parentheses, season last ("Lost · 2. Sezon"). Select `...titleColumns` (`src/modules/media/columns.ts`) wherever
  a name is shown. A season of a series is its own catalog item (`season_number`, TMDB id `tv:<id>:s<n>`).
- Music is two media types, `album` (EPs and singles too, under Apple's "… - EP" / "… - Single" names) and `song`, from
  Apple Music (`apple-music.ts`, ids `album:<id>` / `song:<id>`). Where they play comes from `listenLinks`
  (`src/modules/media/music.ts`): Apple Music's page, and searches on Spotify and YouTube Music (their APIs are not used);
  show `ListenLinks` where other items show their source link. A new media type also needs its words in the per-type
  maps (`progressLabel`, `typeNoun`, `pickVerbs`, `finishedNotice`, `inProgressLabel`).
- Nothing may widen the page on a phone. A grid that sets its columns at a breakpoint starts from `grid-cols-1`, and a
  sidebar layout's main column is `minmax(0,1fr)`: an implicit or plain `1fr` column grows to its widest unbreakable
  line (a `truncate`d title, a pasted link). Long words break by default (`overflow-wrap` on `body`), except in a box
  sized by its content (`items-start`, `w-fit`): give free text there `wrap-anywhere`. Dropdown panels
  (`absolute right-0`) open leftwards from their trigger, so such triggers sit at the end of their row.
- Dropdown menus are `Menu` (`src/components/menu.tsx`, a `<details data-menu>`); `MenuBehavior` in the app layout
  closes them on a click or focus elsewhere, Escape, opening another menu, or picking an item; buttons that work
  inside the menu (opening a field) sit in a `data-menu-stay` element. Inside a box that clips (a dialog), it floats the
  panel over the box (`float`: fixed, beside the trigger, upwards when there is more room). A plain `<details>` is
  a disclosure (a spoiler, a settings section), not a menu.
- Sections fold (`Fold`, `src/components/fold.tsx`): what is on now starts open, what is over or still ahead starts
  folded, and the viewer's last choice per kind of section is kept in the browser (`remember`). Long lists show their
  first few with "Daha fazla göster" (`ShowMore`; logs five, card grids six); a search shows every match and opens folds.
- Profiles (`/people/<userId>`, `src/modules/people`) open to whoever shares a group with the person (`canViewProfile`)
  and show only what happened in the viewer's own groups (the site admin: every group); anyone else gets a 404, as if
  the person didn't exist. Link people with `PersonLink` / `profileHref`.
- People show as `Avatar`: pass `avatar`, the photo's version (`users.avatarVersion`), selected with the name in the
  same query. Never use Better Auth's `users.image` (the person can set it to any URL through its API). Photos are made
  square and small in the browser, checked by their bytes (`imageTypeOf`) and served only by `/api/avatars/<id>` to
  whoever may see the profile.
- "Listelerim" is in the person's order (`users.lists_order`, `orderLists`; the profile and "Listeme ekle" follow it).
  By hand, places are `lists.position`, written in one statement that leaves `updated_at` alone; a list without a
  place comes first. A personal list's layout (rows, compact, posters) is the owner's `lists.layout`, a signed-in
  visitor's `list_layout_choices` or `?layout=` (`layoutFor`). Item markup in every layout keeps `id="item-<id>"` and
  `data-highlight-id`; covers open the full row in a dialog and are not dragged.
- Notifications (`src/modules/notifications`) are the activity log read per person: nothing is copied per user, only
  what they read (`notification_state.read_before`, `notification_reads`). A new activity type notifies the group's
  members and the list's participants unless `isNotifiable` says otherwise; the bell asks `/api/notifications`.
- Phone notifications (`src/modules/push`, Web Push) follow the bell: `logActivity` hands each activity to
  `pushActivityLater`, which pushes after the response (`after()`) by the bell's rules; don't push activities from
  anywhere else. The server posts only to known push services (`isPushEndpoint`); a subscription belongs to the session
  it was made in (signing out deletes it). The daily reminder (`/api/cron/reminders`, Vercel Cron with `CRON_SECRET`)
  reads `getHome` and speaks only of what is new since the last one (`planReminder`). `public/sw.js` only shows
  notifications: it has no fetch handler, keep it that way. Without VAPID keys nothing is sent.
- "İzledim" on a personal list writes a row of the person's diary (`diary_entries`, `src/modules/diary`): the mark is
  the item having diary rows, a mark of the person on the catalog item, not of the list. It shows on every list of
  theirs holding the item and stays after the item leaves the list; watching again is another row ("Yeniden"). The
  diary (`/diary`) also takes items on no list. Shared lists keep their own progress (`entry_progress`); whatever says
  "finished" reads both (`itemFinish`, `loadFinishedShelf`, `loadDiary`, `src/modules/lists/finishes.ts`). In the diary a
  shared list's finish and a diary row of the same item at most 7 days apart (or a row without a day) are one watch: the
  row shows, naming the list (`pairSharedFinishes`, `SAME_WATCH_DAYS`); this is read that way, nothing is merged in the
  data, and the import pairs only with diary rows. Others see
  a diary row only if its list is open to them now, or it has no list and isn't kept private (`entryIsVisible`).
  `media_finishes` is legacy (migration 0012 copied it). The dialog may start from the list's remembered choice
  (`remove_when_finished`) but never acts on its own. The year's summary (`/people/<id>/year/<year>`, `diary/year.ts`)
  sums up exactly the rows the profile shows the viewer; one item on one day counts once (`watchesIn`). `?type=` narrows
  every number, chart and pick to one media type ("Tümü" by default); the image follows it.
- A personal list may take what its owner finishes off by itself (`lists.remove_watched`, "Günlüğüne eklenen bu listeden
  çıksın", per list, off by default): every way a watch is written ("İzledim", "Günlüğe ekle", finishing in a shared
  list, an import) calls `removeWatchedFromLists` (`src/modules/lists/watched.ts`), and only a watch on or after the day
  the item came onto the list counts (`watchedSince`; no day, no effect). What it took off comes back on "Geri al"
  (an import keeps it in `imports.effects`). Turning it on asks first about items already finished.
- A watch logged anywhere but a shared list ("İzledim" on a personal list, "Günlüğe ekle", an import, a connection)
  counts in the shared lists the person takes part in, as if they pressed "İzledim" there (`src/modules/entries/from-diary.ts`):
  only an item the group took on (category active: a round's item or "Tur dışı"; never a suggestion waiting for an answer
  or a pool candidate), meant for them (`suggestedFor` null or them), not finished by them yet, and watched on or after the
  day it came onto the list (`firstWatchSince`; an undated watch counts nowhere). `updateProgress` does the rest
  (`finishedOn`: the watch's day), so the group hears as usual; "Geri al" takes it back (an import keeps it in `effects`).
- The year's story (`/story`, `src/modules/story`) opens every year from 30 December to the end of 15 January (Turkey's
  days, `storyYear`); outside it the page and its picture are missing and nothing mentions it. Read today with
  `storyToday()` (tests set `STORY_TEST_TODAY`, never read on Vercel). Its cards come from the rows the year page counts
  and the groups' shared lists (`groupYear`; never an "Öneri kutusu", nor someone who left); `storySlides` drops cards with
  nothing to say. Home shows its banner and the daily reminder pushes it once a year (`storyKey` kept in `reminded_keys`)
  to whoever `hasStory`. The year page stays as it is all year.
- A diary row may have no day (`watched_on` null, shown under "Tarihsiz"): code reading days handles null (`compareDays`,
  `Dated`), the year summary skips such rows and "latest finish" orders them last.
- Importing (`src/modules/imports`, `/import`) opens a Letterboxd, Goodreads or Trakt export in the browser (only the rows
  to write reach the server) and writes only the person's diary and personal lists; in shared lists its new watches count
  like any other watch (below), it never adds to them. Each title's match
  is kept per person (`import_matches`; "missing" and seasons are asked again after a day), so a re-upload asks no source
  again, and a person's own pick is never overwritten. Every watch brought is linked to its row (`import_links`, no FK on
  purpose): a row the person deleted is never brought back, and `seen` (what the source said last time) lets a later export
  change only what changed there. Pairing (`planTitle`): link, same day, nearest row within 7 days that no other watch of
  the same source holds; a first dated watch takes an undated row. Where both sides have values the person picks per
  conflict (`keep`; default source, Trakt: Claquette). Rows and lists carry `import_key` (unique per person): a re-upload
  never duplicates and a closed page resumes. A list remembers what imports put on it (`imported_items`). Trakt
  (`trakt.ts`): films by TMDB id; series season by season, finished once TMDB's episode count is played; watches marked in
  a catch-up minute (`CATCH_UP_ITEMS`) go undated unless the person keeps the day. "Geri al" on an import restores what it
  changed (`imports.changes`, `imports.link_changes`) and deletes what it added.
- "Bağlantılar" (`src/modules/connections`, `/connections`) keep bringing what a person logs on Letterboxd (its public RSS
  feed) or Trakt (its API, OAuth with PKCE and no client secret through `/api/connections/trakt/start` and `/callback`) from the moment they connect on; the history comes with an import file ("önce bağla, sonra dosyayı al"). A sync
  is an import run of its own (`imports.automatic`) through the import's merge, so every watch rule applies; it leaves out
  what its links say was brought already (`changedOnly`), and its "Geri al" keeps those links (undone stays undone). On its
  own (`ConnectionSync` on opening the app, the daily cron; each connection at most every 15 minutes, one at a time by
  claiming `checked_at`) it holds back titles with conflicts (`pending`); "Şimdi eşitle" asks about them. Trakt's tokens are
  sealed (`secret.ts`; never sent to the browser) and revoked on disconnect; a sync reads only when `/sync/last_activities`
  changed (`cursor`) and reads the API's answers as the export (`traktFile`), keeping days of plays marked together.
- "Nerede izlenir" (`src/modules/watch`) shows JustWatch's offers from TMDB's `/watch/providers` (one request per item for
  every country, filtered on the server) and always credits JustWatch. The country is `users.country`, else Vercel's
  `x-vercel-ip-country` for that request (never stored), else TR (`resolveCountry`); every view offers "Ülkeyi
  değiştir". Item pages render it in their own `<Suspense>`; list rows open `WatchDialog`, which asks `/api/media/watch`.
- Dialogs are `Modal` (`src/components/ui/modal.tsx`, a native modal `<dialog>`); it closes itself when its route
  is hidden, or the page behind would stay inert. Its content mounts only while open unless `keepMounted` (a form whose
  picks should survive a click outside). A toast sits behind an open dialog: a dialog says its results (and "Geri al") itself.
- A personal list's owner page has no side column: "Öge ekle", "Paylaş" and "Ayarlar" are buttons opening dialogs
  (`ListActions`), so the items take the page's width.
- Every catalog item has its own page (`/items/<id>`, `src/modules/items`): `MediaHeader` (shared with the entry page) and
  the viewer's diary rows, lists and shared lists of it. Open it with `ItemPageLink` beside "İzledim" (never in a menu;
  `prefetch={false}`) or `itemHref`. An item typed in by hand (`source = 'manual'`) opens only to whoever meets it where
  they may look (`getItemPage`); anyone else gets a 404.
- Board notes (`board_notes`) are free text for people; the engine never reads them. Edits carry the version
  they started from and are refused if the note changed meanwhile.
- After signing in, navigate with a full load (`window.location`): links prefetched while signed out
  still hold the sign-in redirect in the client cache.
