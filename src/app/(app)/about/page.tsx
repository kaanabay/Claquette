/* eslint-disable @next/next/no-img-element -- static attribution logos from /public, shown at their own size */
import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/misc";

export const metadata: Metadata = {
  title: "Hakkında",
  description: "Claquette'in kullandığı veri kaynakları, atıflar, açık kaynak bileşenler ve verilerin nereye gittiği.",
};

const OPEN_SOURCE = [
  ["Next.js", "MIT", "https://nextjs.org"],
  ["React", "MIT", "https://react.dev"],
  ["Tailwind CSS", "MIT", "https://tailwindcss.com"],
  ["Drizzle ORM", "Apache-2.0", "https://orm.drizzle.team"],
  ["postgres.js", "Unlicense", "https://github.com/porsager/postgres"],
  ["Better Auth", "MIT", "https://www.better-auth.com"],
  ["Zod", "MIT", "https://zod.dev"],
  ["date-fns", "MIT", "https://date-fns.org"],
  ["dnd kit", "MIT", "https://dndkit.com"],
  ["fflate", "MIT", "https://github.com/101arrowz/fflate"],
  ["web-push", "MPL-2.0", "https://github.com/web-push-libs/web-push"],
  ["Lucide ikonları", "ISC", "https://lucide.dev"],
  ["Geist yazı tipi", "SIL Open Font License 1.1", "https://vercel.com/font"],
] as const;

function Source({ name, href, logo, children }: { name: string; href: string; logo?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle>{name}</CardTitle>
        {logo}
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
        {children}
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="flex w-fit items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
        >
          <ExternalLink className="size-3.5" /> {href.replace(/^https:\/\/(www\.)?/, "")}
        </a>
      </CardContent>
    </Card>
  );
}

// Static page, open without an account (see proxy.ts): visitors of shared lists see the same credits.
export default function AboutPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hakkında</h1>
        <p className="text-muted-foreground">
          Claquette, arkadaş gruplarının birlikte okuduğu kitapları, izlediği film ve dizileri takip ettiği ticari olmayan
          bir uygulama. Kitap, film, dizi, müzik ve podcast bilgilerini aşağıdaki ücretsiz servislerden alıyor. Bu sayfa hangi bilginin
          nereden geldiğini ve verilerin nereye gittiğini anlatıyor.
        </p>
      </header>

      <section>
        <SectionTitle>Veri kaynakları ve atıflar</SectionTitle>
        <div className="flex flex-col gap-3">
          <Source
            name="TMDB (The Movie Database)"
            href="https://www.themoviedb.org"
            logo={<img src="/attribution/tmdb.svg" alt="TMDB logosu" width={110} height={14} className="h-3.5 w-auto" />}
          >
            <p>Film ve dizi bilgileri, özetler ve afişler.</p>
            <p className="font-medium text-foreground">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
            <p>Bu ürün TMDB API&apos;sini kullanır ancak TMDB tarafından onaylanmamış ya da sertifikalandırılmamıştır.</p>
          </Source>

          <Source
            name="Google Books"
            href="https://books.google.com"
            logo={
              <a href="https://www.google.com" target="_blank" rel="noreferrer" className="shrink-0 rounded bg-white px-1">
                <img src="/attribution/powered-by-google.png" alt="Powered by Google" width={62} height={30} />
              </a>
            }
          >
            <p>Kitap bilgileri ve kapakları; Türkçe baskılar için ana kaynak. Google Books&apos;tan gelen her kitabın sayfasında, Google Books&apos;taki sayfasına giden “Kaynakta aç” bağlantısı var.</p>
          </Source>

          <Source name="Open Library" href="https://openlibrary.org">
            <p>
              Kitap bilgileri ve kapakları; Internet Archive&apos;ın açık kütüphanesi. Google Books yanıt vermediğinde de sonuçlar
              buradan gelir.
            </p>
          </Source>

          <Source name="Apple Podcasts" href="https://podcasts.apple.com">
            <p>Podcast bilgileri ve kapakları, Apple&apos;ın iTunes Search API&apos;sinden. Her podcast Apple Podcasts&apos;taki sayfasına bağlanır.</p>
            <p>Apple Podcasts, Apple Inc.&apos;in ticari markasıdır.</p>
          </Source>

          <Source name="Apple Music" href="https://music.apple.com">
            <p>
              Albüm, EP, single ve şarkı bilgileri ve kapakları, Apple&apos;ın iTunes Search API&apos;sinden. Her albüm ve şarkı
              Apple Music&apos;teki sayfasına bağlanır.
            </p>
            <p>Apple Music, Apple Inc.&apos;in ticari markasıdır.</p>
          </Source>

          <Source name="JustWatch" href="https://www.justwatch.com">
            <p>
              Film ve dizilerin hangi platformda izlenebildiği (abonelikle, ücretsiz, kiralık ya da satılık), TMDB üzerinden
              JustWatch&apos;tan. “Nerede izlenir?” bölümü kaynağı her seferinde JustWatch olarak gösterir.
            </p>
          </Source>

          <Source name="Trakt" href="https://trakt.tv">
            <p>Trakt&apos;ı bağlayanların izleme geçmişi ve puanları, kendi izinleriyle Trakt API&apos;sinden (Bağlantılar).</p>
            <p className="font-medium text-foreground">Claquette uses Trakt but is not endorsed or certified by Trakt.</p>
            <p>Claquette Trakt&apos;ı kullanır ancak Trakt tarafından onaylanmamış ya da sertifikalandırılmamıştır.</p>
          </Source>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          Afiş, kapak ve açıklamaların hakları sahiplerine aittir. Elle eklenen içerik ve görsel adresleri kullanıcılardan gelir.
          Claquette bu servislerin hiçbiriyle bağlantılı değildir ve onlar tarafından onaylanmamıştır.
        </p>
      </section>

      <section>
        <SectionTitle>Verilerin nereye gidiyor?</SectionTitle>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-muted-foreground">
          <li>
            <span className="text-foreground">Aramalar:</span> yazdığın arama metni bu uygulamanın sunucusu üzerinden ilgili servise
            gönderilir. IP adresin ve hesap bilgilerin bu servislere gitmez.
          </li>
          <li>
            <span className="text-foreground">Kapaklar ve afişler:</span> görseller tarayıcın tarafından doğrudan servislerin
            sunucularından yüklenir (image.tmdb.org, books.google.com, covers.openlibrary.org, Apple). Bu sunucular görseli isteyen
            IP adresini görebilir.
          </li>
          <li>
            <span className="text-foreground">Dinleme bağlantıları:</span> albüm ve şarkılardaki Spotify ve YouTube Music
            bağlantıları o serviste sanatçıyı ve adı arar. Tıklayınca bu arama o servise gider; tıklamadıkça hiçbir şey
            gönderilmez ve bu servislerden veri alınmaz. Spotify ve YouTube Music sahiplerinin ticari markalarıdır.
          </li>
          <li>
            <span className="text-foreground">Nerede izlenir:</span> bir film ya da dizinin TMDB kimliği bu uygulamanın sunucusu
            üzerinden TMDB&apos;ye gider; cevap bütün ülkeleri içerir, senin ülkene göre süzme sunucuda yapılır, yani ülken TMDB&apos;ye
            gitmez. Ülkeyi Hesabım&apos;dan seçersen hesabında saklanır. Seçmezsen barındırma servisi Vercel&apos;in bağlantından
            çıkardığı ülke kodu (ör. TR) yalnız o istekte kullanılır ve saklanmaz; kod yoksa Türkiye seçilir. Platform logoları
            tarayıcın tarafından image.tmdb.org&apos;dan yüklenir.
          </li>
          <li>
            <span className="text-foreground">Telefon bildirimleri:</span> Hesabım&apos;dan bir cihazda açarsan tarayıcın kendi
            bildirim servisinden bir adres ve şifreleme anahtarları alır: Chrome, Samsung Internet ve Opera&apos;da Google (Firebase Cloud
            Messaging), Firefox&apos;ta Mozilla, Safari&apos;de Apple, Edge&apos;de Microsoft. Claquette bu adresi, anahtarları ve cihazın
            adını (ör. “Android · Chrome”) saklar; bildirimleri o servis üzerinden, yalnız senin tarayıcının açabileceği şekilde
            şifreli gönderir. Servis bildirimin içeriğini göremez, ne zaman geldiğini ve büyüklüğünü görür. Günlük hatırlatma sabahları
            barındırma servisi Vercel&apos;in zamanlanmış göreviyle çalışır. Cihazı kaldırınca, bildirimleri kapatınca ya da o cihazda
            çıkış yapınca adres silinir.
          </li>
          <li>
            <span className="text-foreground">İçe aktarma:</span> Letterboxd, Goodreads ya da Trakt&apos;tan indirdiğin dosya tarayıcında
            açılır; dosyanın kendisi sunucuya yüklenmez. Sunucuya yalnız günlüğüne ve listelerine yazılacaklar gider: başlıklar,
            yıllar, yazarlar, ISBN&apos;ler, TMDB numaraları, günler, puanlar, “Yeniden” işaretleri, incelemeler, listelerin adları ve notları.
            Başlıkları bulmak için film adı ve yılı (Trakt&apos;ta filmin ya da dizinin TMDB numarası) TMDB&apos;ye, kitap adı, yazarı ve
            ISBN&apos;i Google Books&apos;a ve Open Library&apos;ye bu uygulamanın sunucusu üzerinden gider; bir sezonun kaç bölümü olduğu da
            TMDB&apos;ye sorulur. Hangi başlığın ne çıktığı hesabında saklanır; aynı dosyayı yeniden yüklersen bu servislere yeniden sorulmaz.
            Sonraki bir dosyada yalnız yeni ve değişenleri getirmek için her kaydın hangi satıra gittiği ve sitede en son ne olduğu da saklanır
            (incelemenin kendisi değil, ondan üretilen kısa bir parmak izi). Dosyadaki profil bilgileri (ör. e-posta), Goodreads&apos;teki özel
            notların, Trakt&apos;taki notların, yorumların ve takip ettiklerin okunmaz. Her aktarımı İçe aktar sayfasından geri alabilirsin.
            Letterboxd, Goodreads ve Trakt sahiplerinin ticari markalarıdır.
          </li>
          <li>
            <span className="text-foreground">Bağlantılar:</span> Letterboxd&apos;ı bağlarsan kullanıcı adın saklanır ve profilinin herkese açık
            RSS akışı (letterboxd.com/ad/rss/) bu uygulamanın sunucusundan okunur: uygulamayı açtığında (en çok on beş dakikada bir), her sabah
            ve “Şimdi eşitle” deyince. Letterboxd&apos;a yalnız kullanıcı adın gider; şifre ya da izin istenmez. Akıştan yalnız bağladığın andan
            sonra yazdıkların alınır ve içe aktarma gibi günlüğüne yazılır; filmler akıştaki TMDB numarasıyla bulunur. Claquette&apos;tekinden farklı
            olan kayıtlar sen seçene kadar hesabında bekler. Bağlantıyı kaldırınca kullanıcı adın ve bekleyenler silinir; getirdikleri günlüğünde
            kalır. Trakt&apos;ı bağlarsan Trakt&apos;ın kendi sayfasında izin verirsin; Claquette&apos;e verilen anahtarlar şifrelenmiş olarak
            saklanır ve tarayıcına hiç gelmez. Bu anahtarla bu uygulamanın sunucusundan yalnız izleme geçmişin, puanların ve kullanıcı adın okunur
            (seçtiğin türler: filmler, diziler); Trakt&apos;a hiçbir şey yazılmaz. Dizilerin kaç bölümü olduğu TMDB&apos;ye sorulur. Bağlantıyı
            kaldırınca anahtarlar silinir ve izin Trakt&apos;ta da geri alınır.
          </li>
          <li>
            <span className="text-foreground">Hesap ve listeler:</span> yalnızca bu uygulamanın veritabanında tutulur, kimseyle
            paylaşılmaz. Reklam ya da kullanım takibi aracı yoktur; tek çerez oturum çerezidir (Trakt&apos;ı bağlarken, Trakt&apos;ın
            sayfasından dönene kadar on dakikalık bir çerez daha kullanılır).
          </li>
          <li>
            <span className="text-foreground">Profil fotoğrafı:</span> yüklediğin fotoğrafın ortası tarayıcında kare kesilip
            küçültülür (256 piksel); fotoğraf dosyasındaki konum gibi bilgiler bu sırada silinir. Bu küçük kopya bu uygulamanın
            veritabanında saklanır, başka bir servise gitmez. Onu yalnız seninle aynı grupta olanlar (ve site yöneticisi) görür;
            kaldırınca silinir.
          </li>
          <li>
            <span className="text-foreground">Kişisel listelerin görünürlüğü:</span> herkese açık bir listeyi linki olan herkes
            görebilir ama arama motorlarına kapalıdır. “Kişilerim” listesini yalnız seninle aynı grupta olanlar giriş yaparak görür;
            başka biri linki açarsa liste yokmuş gibi görünür, link önizlemesi de bir şey göstermez. Gizli listeleri yalnızca sahibi
            görür.
          </li>
          <li>
            <span className="text-foreground">Bitirdiklerin ve günlüğün:</span> ortak listelerde bitirdiklerin, kişisel listelerinde
            “İzledim” dediklerin ve günlüğüne eklediklerin profilinde ve yıl özetinde toplanır. Ortak gruplarındaki kişiler, gizli
            olmayan bir listede işaretlediklerini ve günlüğünde “Yalnız ben göreyim” demediğin listesiz kayıtları görür; gizli bir
            listede işaretlediklerin ve “Yalnız ben göreyim” dediklerin yalnız sana görünür (site yöneticisi dahil). Yıl özetinin
            görseli bu uygulamanın sunucusunda çizilir ve yalnız indirene verilir.
          </li>
          <li>
            <span className="text-foreground">Site yöneticisi:</span> uygulamayı işleten kişi, bakım ve destek için bütün grupları ve
            ortak listeleri görüp yönetebilir; unutulan bir şifreyi geçici bir şifreyle sıfırlayabilir. Yaptığı değişiklikler grubun
            akışında kendi adıyla görünür. Şifreler tek yönlü şifrelenmiş (hash) saklanır; yönetici dahil kimse göremez. Gizli
            kişisel listeler ve kişisel notlar bu yetkinin dışındadır.
          </li>
          <li>
            <span className="text-foreground">Grup yöneticileri:</span> ortak listelere bir üyenin önerisini ya da eklediği ögeyi onun
            adına girebilir (ör. geçmiş turları doldururken). Öge o üyenin olarak görünür; kimin girdiği grubun akışında yazar.
          </li>
        </ul>
      </section>

      <section>
        <SectionTitle>Açık kaynak</SectionTitle>
        <p className="mb-3 text-sm text-muted-foreground">Claquette şu açık kaynak projelerin üzerine kurulu:</p>
        <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {OPEN_SOURCE.map(([name, license, href]) => (
            <li key={name} className="flex items-baseline justify-between gap-3 border-b border-dashed py-1">
              <a href={href} target="_blank" rel="noreferrer" className="font-medium underline-offset-4 hover:underline">
                {name}
              </a>
              <span className="text-xs text-muted-foreground">{license}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
