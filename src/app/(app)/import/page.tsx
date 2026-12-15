import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BackLink, PageSkeleton } from "@/components/page-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/modules/auth/session";
import { ImportFlow } from "@/modules/imports/components/import-flow";
import { ImportHistory } from "@/modules/imports/components/import-history";
import { getImportRuns } from "@/modules/imports/queries";

export const metadata: Metadata = { title: "İçe aktar" };

export default function ImportPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ImportContent />
    </Suspense>
  );
}

async function ImportContent() {
  const user = await requireUser();
  const runs = await getImportRuns(user.id);
  return (
    <div className="flex flex-col gap-8">
      <div>
        <BackLink href="/diary">Günlüğüm</BackLink>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Letterboxd, Goodreads ve Trakt&apos;tan aktar</h1>
        <p className="mt-1 text-muted-foreground">
          Geçmişini getir: izlediğin filmler, bitirdiğin sezonlar ve okuduğun kitaplar günleriyle günlüğüne, puanların ve incelemelerinle; istersen
          listelerin de kişisel listelerine. Ortak listelere öge eklenmez; orada bekleyen bir şeyi izlediysen “İzledim” sayılır. Aylar sonra yeni dosyayı yüklersen yalnız yeni ve değişenler gelir; burada
          sildiklerin geri gelmez.
        </p>
        <p className="mt-3 rounded-lg border bg-muted/40 p-3 text-sm">
          Bundan sonrası için{" "}
          <Link href="/connections" className="font-medium text-primary underline-offset-4 hover:underline">
            Bağlantılar
          </Link>
          : Letterboxd&apos;da ve Trakt&apos;ta işaretlediklerin kendiliğinden gelir.{" "}
          <span className="font-medium">Bağlantı kuracaksan önce onu kur, sonra dosyayı al; arada kayıt kaçmaz.</span>
        </p>
      </div>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Dosyanı yükle</CardTitle>
            <CardDescription>Sitenin sana verdiği dışa aktarma dosyası.</CardDescription>
          </CardHeader>
          <CardContent>
            <ImportFlow />
          </CardContent>
        </Card>
        <section className="flex min-w-0 flex-col gap-3">
          <h2 className="text-lg font-semibold">Önceki aktarımlar</h2>
          <ImportHistory runs={runs} />
        </section>
      </div>
    </div>
  );
}
