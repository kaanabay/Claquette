import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BackLink, PageSkeleton } from "@/components/page-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/modules/auth/session";
import { ConnectionPanel, ConnectLetterboxd } from "@/modules/connections/components/connection-panel";
import { getConnections } from "@/modules/connections/queries";
import { ImportHistory } from "@/modules/imports/components/import-history";
import { getImportRuns } from "@/modules/imports/queries";

export const metadata: Metadata = { title: "Bağlantılar" };

export default function ConnectionsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ConnectionsContent />
    </Suspense>
  );
}

async function ConnectionsContent() {
  const user = await requireUser();
  const [connections, runs] = await Promise.all([getConnections(user.id), getImportRuns(user.id, true)]);
  const letterboxd = connections.get("letterboxd");
  return (
    <div className="flex flex-col gap-8">
      <div>
        <BackLink href="/diary">Günlüğüm</BackLink>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Bağlantılar</h1>
        <p className="mt-1 text-muted-foreground">
          Başka bir sitede günlüğüne yazdıkların Claquette günlüğüne kendiliğinden gelir; katıldığın ortak listelerde bekleyen bir şeyse orada da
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
      </div>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Letterboxd</CardTitle>
              <CardDescription>Günlüğüne yazdığın filmler, günleri, puanların ve incelemelerinle.</CardDescription>
            </CardHeader>
            <CardContent>{letterboxd ? <ConnectionPanel connection={letterboxd} /> : <ConnectLetterboxd />}</CardContent>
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
