import { headers } from "next/headers";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { COUNTRY_HEADER, loadWatchProviders, viewerCountry } from "../queries";
import { WatchOffers } from "./watch-offers";

/** "Nerede izlenir?" on an item's page; TMDB is asked in its own boundary so the page never waits for it. */
export function WhereToWatch({ userId, externalId }: { userId: string; externalId: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Nerede izlenir?</CardTitle>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<Skeleton className="h-16" />}>
          <Offers userId={userId} externalId={externalId} />
        </Suspense>
      </CardContent>
    </Card>
  );
}

async function Offers({ userId, externalId }: { userId: string; externalId: string }) {
  const guessed = (await headers()).get(COUNTRY_HEADER);
  return <WatchOffers info={await loadWatchProviders(externalId, await viewerCountry(userId, guessed))} />;
}
