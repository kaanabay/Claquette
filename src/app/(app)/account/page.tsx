import { Download, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { BackLink, PageSkeleton } from "@/components/page-skeleton";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/dates";
import { ChangePasswordForm } from "@/modules/auth/components/change-password-form";
import { getProfile } from "@/modules/auth/queries";
import { requireUser } from "@/modules/auth/session";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { AvatarForm } from "@/modules/people/components/avatar-form";
import { profileHref } from "@/modules/people/components/person-link";
import { getAvatarVersion } from "@/modules/people/queries";
import { PushSettings } from "@/modules/push/components/push-settings";
import { getPushPanel } from "@/modules/push/queries";
import { CountryForm } from "@/modules/watch/components/country-form";
import { countryOptions } from "@/modules/watch/domain";
import { COUNTRY_HEADER, getCountrySetting } from "@/modules/watch/queries";

export const metadata: Metadata = { title: "Hesabım" };

export default function AccountPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Account />
    </Suspense>
  );
}

async function Account() {
  const user = await requireUser();
  const [profile, country, push, avatar] = await Promise.all([
    getProfile(user.id),
    getCountrySetting(user.id, (await headers()).get(COUNTRY_HEADER)),
    getPushPanel(user.id),
    getAvatarVersion(user.id),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <BackLink href="/">Ana sayfa</BackLink>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hesabım</h1>

      <Card>
        <CardHeader>
          <CardTitle>{user.name}</CardTitle>
          <CardDescription>
            {[user.username ? `@${user.username}` : null, profile?.email, profile ? `${formatDate(todayIn("Europe/Istanbul", profile.joinedAt))} tarihinden beri` : null]
              .filter(Boolean)
              .join(" · ")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <AvatarForm userId={user.id} name={user.name} avatar={avatar} />
          <p className="text-xs text-muted-foreground">
            Profil fotoğrafını gruplarındaki kişiler görür. Fotoğrafın ortası tarayıcında kare kesilip küçültülür (256 piksel), sonra
            Claquette’in veritabanında saklanır; fotoğraf dosyasındaki konum gibi bilgiler bu sırada silinir. Kaldırınca fotoğraf da silinir.
          </p>
          <Link href={profileHref(user.id)} className={buttonVariants({ variant: "outline", size: "sm", className: "self-start" })}>
            <UserRound /> Profilim
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Şifre değiştir</CardTitle>
          <CardDescription>Site yöneticisinden geçici şifre aldıysan buradan kendi şifreni belirle.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>

      <Card id="push" className="scroll-mt-20">
        <CardHeader>
          <CardTitle>Telefon bildirimleri</CardTitle>
          <CardDescription>Zildeki bildirimler ve günlük hatırlatma, Claquette kapalıyken de telefonuna ya da bilgisayarına gelsin.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <PushSettings panel={push} />
          {push.publicKey ? (
            <p className="text-xs text-muted-foreground">
              Açınca tarayıcın kendi bildirim servisinden (Chrome&apos;da Google, Firefox&apos;ta Mozilla, Safari&apos;de Apple, Edge&apos;de
              Microsoft) bir adres alır; Claquette bu adresi saklar ve bildirimleri şifreli olarak o servis üzerinden gönderir. Bir cihazda
              çıkış yapınca o cihazın bildirimleri de kapanır.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card id="country" className="scroll-mt-20">
        <CardHeader>
          <CardTitle>Ülke</CardTitle>
          <CardDescription>Film ve dizilerin “Nerede izlenir?” bölümü bu ülkeye göre gelir.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <CountryForm saved={country.saved} automatic={country.automatic} options={countryOptions()} />
          <p className="text-xs text-muted-foreground">
            “Otomatik”te ülke her seferinde bağlantından anlaşılır: barındırma servisi (Vercel) ülke kodunu bildirir, Claquette bunu
            saklamaz. Kod gelmezse ya da o ülke için veri yoksa Türkiye seçilir. Seçtiğin ülke hesabında saklanır.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Başka sitelerden aktar</CardTitle>
          <CardDescription>
            Letterboxd, Goodreads ve Trakt geçmişin dosyayla günlüğüne, istersen listelerin de kişisel listelerine. Bağlantılar bundan sonra
            yazdıklarını kendiliğinden getirir.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Link href="/import" className={buttonVariants({ variant: "outline" })}>
            İçe aktar
          </Link>
          <Link href="/connections" className={buttonVariants({ variant: "outline" })}>
            Bağlantılar
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Verilerimi indir</CardTitle>
          <CardDescription>Her şeyin tek bir ZIP dosyasında, istediğin zaman.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
            <li>Kişisel listelerin ve üyesi olduğun gruplardaki ortak listelerin, kendi durumun ve puanınla</li>
            <li>Ögelere yazdığın notlar (yalnız sana görünenler dahil) ve panolardaki notlar</li>
            <li>Profil fotoğrafın, yüklediysen</li>
            <li>Hepsi tek bir Excel çalışma kitabında (her liste ayrı sayfada), ayrıca liste liste CSV ve metin dosyaları ile programların okuyabileceği bir JSON</li>
          </ul>
          <a href="/account/export" download className={buttonVariants({ className: "self-start" })}>
            <Download /> Verilerimi indir (.zip)
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
