import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BackLink, PageSkeleton } from "@/components/page-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toneClass } from "@/lib/tones";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/session";
import { FlashNotice } from "@/components/ui/flash-notice";
import { ConnectionPanel, ConnectLetterboxd } from "@/modules/connections/components/connection-panel";
import { TraktConnect } from "@/modules/connections/components/trakt-connect";
import { getConnections } from "@/modules/connections/queries";
import { traktConfigured } from "@/modules/connections/trakt-api";
import { ImportHistory } from "@/modules/imports/components/import-history";
import { getImportRuns } from "@/modules/imports/queries";

export const metadata: Metadata = { title: "Bağlantılar" };

// What Trakt's page sent the person back with (/api/connections/trakt/callback).
const TRAKT_OUTCOME: Record<string, string> = {
  connected: "Trakt bağlandı. Bundan sonra Trakt'ta izlediklerin buraya da gelir.",
  denied: "Trakt'ta izin verilmedi; bağlantı kurulmadı.",
  failed: "Trakt'a bağlanılamadı; yeniden dene.",
  already: "Trakt zaten bağlıydı; izni yenilendi.",
  none: "Neler gelsin? Filmler ya da diziler, en az birini seç.",
  off: "Trakt bağlantısı bu sunucuda açık değil.",
};

type Props = { searchParams: Promise<{ trakt?: string }> };

export default function ConnectionsPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ConnectionsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ConnectionsContent({ searchParams }: Props) {
  const user = await requireUser();
  const [connections, runs, { trakt: outcome }] = await Promise.all([getConnections(user.id), getImportRuns(user.id, true), searchParams]);
  const letterboxd = connections.get("letterboxd");
  const trakt = connections.get("trakt");
  const said = outcome ? TRAKT_OUTCOME[outcome] : undefined;
  return (
    <div className="flex flex-col gap-8">
      <div>
        <BackLink href="/diary">Günlüğüm</BackLink>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Bağlantılar</h1>
        <p className="mt-1 text-muted-foreground">
          Letterboxd&apos;da günlüğüne yazdıkların ve Trakt&apos;ta izlediklerin Claquette günlüğüne kendiliğinden gelir; katıldığın ortak listelerde bekleyen bir şeyse orada da
          “İzledim” sayılır. Yalnız bağladığın andan sonra yazdıkların gelir: geçmişin buradan gelmez, onun için{" "}
          <Link href="/import" className="font-medium text-primary underline-offset-4 hover:underline">
            İçe aktar
          </Link>
          {"."}
        </p>
        <p className="mt-3 rounded-lg border bg-muted/40 p-3 text-sm">
          <span className="font-medium">Önce bağla, sonra geçmişini dosyayla getir.</span> Bağladığın andan sonrası buradan, öncesi dosyadan gelir;
          ikisinde de olan kayıt bir kez yazılır.
        </p>
        <p className={cn("mt-3 flex items-start gap-2 rounded-xl p-3 text-sm ring-1 ring-inset", toneClass("amber"))}>
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-medium">Kayıtların gelmesi bir günü bulabilir.</span> Kendiliğinden eşitleme her sabah bir kez yapılır; uygulamayı
            açtığında da bakılır. Birkaç saat içinde gelmeyen kayıt için bağlantıyı kaldırıp yeniden kurma: yeniden kurarsan yalnız o andan sonrası
            gelir. Bir gün geçtiyse ve kayıt hâlâ yoksa “Şimdi eşitle”ye bas.
          </span>
        </p>
      </div>
      {said ? <FlashNotice id={`trakt:${outcome}:${trakt?.since.getTime() ?? ""}`} message={said} params={["trakt"]} /> : null}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Letterboxd</CardTitle>
              <CardDescription>Günlüğüne yazdığın filmler, günleri, puanların ve incelemelerinle.</CardDescription>
            </CardHeader>
            <CardContent>{letterboxd ? <ConnectionPanel connection={letterboxd} /> : <ConnectLetterboxd />}</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Trakt</CardTitle>
              <CardDescription>İzlediğin filmler ve bitirdiğin sezonlar, günleri ve puanlarınla.</CardDescription>
            </CardHeader>
            <CardContent>
              {trakt ? (
                <ConnectionPanel connection={trakt} />
              ) : traktConfigured() ? (
                <TraktConnect />
              ) : (
                <p className="text-sm text-muted-foreground">Trakt bağlantısı bu sunucuda henüz açık değil.</p>
              )}
            </CardContent>
          </Card>
        </div>
        <section className="flex min-w-0 flex-col gap-3">
          <h2 className="text-lg font-semibold">Son eşitlemeler</h2>
          <p className="text-xs text-muted-foreground">Bir eşitlemeyi geri alırsan getirdikleri silinir ve sonraki eşitlemelerde yeniden gelmez.</p>
          <ImportHistory runs={runs} empty="Henüz bir şey gelmedi." />
        </section>
      </div>
    </div>
  );
}
