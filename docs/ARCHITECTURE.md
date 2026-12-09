# Mimari

Claquette tek bir Next.js uygulaması: arayüz, sunucu mantığı ve API aynı kod tabanında, aynı deploy ile çalışıyor. İçeride **modüler monolit** olarak bölünmüş durumda. Her özellik kendi klasöründe, katmanları belli; ileride bir parçayı ayrı servise taşımak gerekirse sınırlar hazır.

```mermaid
flowchart LR
  B[Tarayıcı] -->|HTML + RSC akışı| N[Next.js 16 · Vercel]
  B -->|giriş isteği /api/auth| N
  N --> M[src/modules/*<br/>domain · service · queries · actions]
  M -->|Drizzle + postgres.js| DB[(PostgreSQL · Neon)]
  M -->|fetch, Next.js önbelleği| P[TMDB · Google Books<br/>Open Library · Apple Podcasts<br/>Apple Music · JustWatch]
```

## 1. Teknoloji seçimleri

| Katman | Seçim | Neden | Değerlendirilen alternatifler |
| --- | --- | --- | --- |
| Uygulama çatısı | **Next.js 16** (App Router), React 19, TypeScript | Arayüz ve sunucu tek projede. Server Components veriyi sunucuda okuyor, Server Actions ayrı bir REST katmanı yazmadan form gönderimlerini karşılıyor. Vercel'de sıfır ayarla çalışıyor. | Ayrı SPA + NestJS/Express API: iki deploy, iki kod tabanı. Render'ın ücretsiz katmanında API 15 dakika boşta kalınca uykuya geçiyor, ilk istek yavaş. |
| Veritabanı | **PostgreSQL** | Veri ilişkisel (grup → üye → ortak liste → tur → öge; kullanıcı → kişisel liste → öge). Kurala özgü ayarlar için JSONB, liste alanları için dizi tipleri var. Neon, Supabase, Railway gibi her yerde çalışıyor. | MongoDB: ilişkiler ve bütünlük kısıtları zayıf. SQLite/Turso: iyi bir seçenek ama Postgres'in JSONB ve kısmi index'leri burada işe yarıyor. |
| ORM | **Drizzle ORM** + drizzle-kit | TypeScript'te tanımlanan şema hem tipleri hem SQL migration'larını üretiyor. Hafif, ayrı bir motor süreci yok; serverless'ta hızlı açılıyor. SQL'e yakın olduğu için ne çalıştığı belli. | Prisma: olgun ama daha ağır; şema ayrı bir dilde. |
| Kimlik doğrulama | **Better Auth** (kullanıcı adı + şifre) | Tablolar kendi veritabanımızda, dış servise bağımlılık yok. Şifre hash'leme, oturum yönetimi, CSRF koruması ve giriş denemesi limiti hazır. İleride tek satırla Google ile giriş, passkey ya da şifre sıfırlama eklenebiliyor. Auth.js ekibi de 2025'te Better Auth'a katıldı. | Clerk ya da Supabase Auth: hazır ama dış servise ve kotalarına bağımlılık. Elle yazılmış oturum: küçük ama güvenlik yükü bize kalıyor. |
| Arayüz | Tailwind CSS v4, projede duran shadcn tarzı bileşenler | Bileşenler kütüphane değil kodun parçası, istediğin gibi değiştirebilirsin. Açık/koyu tema CSS değişkenleriyle. | Hazır bileşen kütüphaneleri: özelleştirmesi zor, paket boyutu büyük. |
| Doğrulama | **Zod 4** | Form girdileri, öneri kurallarının JSON ayarları ve ortam değişkenleri tek araçla doğrulanıyor. | — |
| Test | **Vitest** | Saf iş mantığı (tur hesabı, kurallar, yetki) veritabanı olmadan test ediliyor. | Jest: daha yavaş, ESM ayarı zahmetli. |
| Barındırma | **Vercel Hobby + Neon Free** | İkisi de kredi kartı istemiyor. Neon boşta 5 dakikada uyuyor ve yarım saniyenin altında uyanıyor; Supabase gibi bir hafta kullanılmayınca projeyi dondurmuyor. Bu, aylık ya da çeyreklik listelerde önemli. | Supabase (alternatif olarak destekleniyor), Render (ücretsiz Postgres'in süresi doluyor), Netlify. |

## 2. Kod düzeni ve katmanlar

```text
src/app/                rotalar: sayfa bileşenleri ince, veriyi modüllerden ister
src/modules/<özellik>/
  domain/ | domain.ts   saf mantık: veritabanı ya da Next.js bilmez, birim testli
  service.ts            yazma işlemleri (transaction, iş kuralları, olay kaydı)
  queries.ts            sayfaların ihtiyaç duyduğu okumalar (yetki kontrolüyle)
  actions.ts            Server Actions: girdiyi Zod ile doğrula → yetki → service → refresh/redirect
  components/           o özelliğe ait arayüz
src/db/schema/          tek gerçek kaynak; drizzle/ altındaki SQL bundan üretilir
src/components/ui/      ortak bileşenler
```

Bir isteğin yolu (örnek: öneri yapmak):

1. `suggest-form.tsx` (Client Component) formu `suggestEntryAction`'a gönderir.
2. Action `requireUser()` ile oturumu doğrular, girdiyi Zod ile şekillendirir.
3. `entries/service.ts › suggestEntry` listeye erişimi kontrol eder, eksik turları üretir (`syncRounds`), listenin **kuralına** "bu kişi şu an kime, kaç öneri yapabilir?" diye sorar, medya ögesini katalogdan bulur ya da API'den içe aktarır, ögeyi ve olay kaydını tek transaction'da yazar.
4. Action `redirect()` ile liste sayfasına döner; sayfa güncel veriyle sunucuda yeniden render edilir.

Yetki her zaman verinin yanında kontrol ediliyor: her sayfa ve her Server Action `requireUser()` + grup üyeliği kontrolünden geçiyor. `proxy.ts` sadece oturum çerezi olmayanları giriş sayfasına yönlendiren hızlı bir ön kontrol. Tek istisna herkese açık kişisel listeler (§6).

## 3. Ortak liste motoru

Arayüzde "ortak liste" denen şeyin kodda ve veritabanında adı **challenge**. Bir ortak listenin davranışını üç bağımsız veri belirliyor: **sıklık**, **seçim kuralı** ve **durum akışı**. Yeni bir liste türü genellikle bu üçünün yeni bir kombinasyonu; kod değişikliği gerekmiyor.

### 3.1 Sıklık (cadence)

`cadence_unit` (`day | week | month | year | none`) × `cadence_interval`:

| Ön ayar | Değer |
| --- | --- |
| Haftalık / İki haftada bir | `week × 1` / `week × 2` |
| Aylık / Çeyreklik | `month × 1` / `month × 3` |
| Yıllık | `year × 1` |
| Özel | ör. `day × 10` → "10 günde bir" |
| Süresiz | `none`: turları katılımcılar "Sonraki tura geç" ile ilerletir |

Periyotlar başlangıç tarihine sabitlenir: k. tur = başlangıç + k × aralık. Hesap her zaman başlangıçtan yapıldığı için ay sonları kaymaz (31 Ocak → 28 Şubat → 31 Mart). "Bugün" grubun saat diliminde (varsayılan `Europe/Istanbul`) hesaplanır ve tarih matematiği saatsiz ISO tarihlerle yapılır; yaz saati geçişleri sınırları kaydırmaz. Kodu ve testleri: `src/modules/challenges/domain/cadence.ts`.

### 3.2 Turlar: cron yerine tembel üretim

Turlar (`rounds`) veritabanında tutulur ama zamanlayıcıyla üretilmez. Biri listeyi, grubu ya da ana sayfayı açtığında `syncRounds()` eksik periyotları bugüne kadar ekler ve her yeni tur için kuralın atamalarını (`round_assignments`, "kim kime önerecek") kaydeder.

- **Cron gerekmiyor.** Ücretsiz katmanda zamanlanmış görev sınırlı; burada hiç ihtiyaç yok.
- **Tekrar çalıştırmak güvenli.** `(challenge_id, index)` benzersiz index'i ve `ON CONFLICT DO NOTHING` sayesinde aynı anda iki istek gelse de tur bir kez oluşur.
- **Geçmiş bozulmaz.** Atamalar tur oluşurken saklanır; sonradan katılan biri eski turları değiştirmez, sıradaki turdan itibaren rotasyona girer.
- **Planlanan turlar önceden oluşabilir** (§3.5). Turlar her zaman 0'dan başlayıp boşluksuz ilerler: ileri bir tur gerektiğinde aradaki turlar da oluşturulur. Bu yüzden "en yüksek index" eksik turları bulmaya yetiyor; "şu anki tur" ise tarihe bakılarak bulunuyor (`getCurrentRound`), en son satıra değil.

### 3.3 Seçim kuralları (Strategy deseni)

Her kural aynı arayüzü uygulayan saf bir nesne (`src/modules/challenges/domain/strategies/types.ts`):

```ts
interface ChallengeStrategy<C> {
  key: string;                         // veritabanında saklanan anahtar
  label: string;
  configSchema: z.ZodType<C>;          // challenges.strategy_config (JSONB) bununla doğrulanır
  configFields: ConfigField[];         // formdaki ayarlar bu tanımdan otomatik çizilir
  planRound(ctx): AssignmentPlan[];    // tur başlarken: kim kime önerecek?
  suggestionOptions(ctx): SuggestionOptions; // bu turda kime, kaç öneri, hangi durumda başlar? (§3.7)
  poolRules?(config): PoolRules;       // havuz kullanan kurallar için
  planning?(config): PlanningRules;    // turları elle doldurmaya izin veren kurallar için (§3.5)
  describeConfig(config): string;      // rozet metni
  roundless?: boolean;                 // tursuz liste: Öneri kutusu (§3.10)
}
```

Hazır kurallar:

| Kural | Davranış | Ayarlar |
| --- | --- | --- |
| **Birlikte belirliyoruz** (`joint`) | Sıra yok. Ekleyen kişi seçer: *Anlaştık, plana ekle* (öge seçilen tura girer) ya da *Öneri olarak ekle* (öneriler bölümünde bekler). Turlar önceden ve geriye dönük doldurulur. Formdaki varsayılan kural. | tur başına öge sayısı (0 = sınırsız) |
| **Sırayla öneri** (`rotation`) | *Karşılıklı / zincir:* herkes sıradaki kişiye önerir, halka her tur kayar; n kişide n−1 turda herkes herkese önermiş olur, iki kişide karşılıklı takastır. *Tek seçici:* her tur sıradaki kişi tüm grup için seçer. | mod, tur başına öneri sayısı, kabul onayı |
| **Serbest öneri** (`open`) | Herkes istediği kişiye ya da tüm gruba önerir. | tur başına limit, gruba öneri, kabul onayı |
| **Ortak havuz** (`pool`) | Öneriler havuza aday olarak girer. Her tur adaylardan seçim yapılır. | seçim yöntemi (oy / kura / elle), tur başına seçim, otomatik seçim, kişi başı aday limiti |
| **Öneri kutusu** (`box`) | Tur yok (`roundless`). Herkes istediği kişiye önerir; o kabul eder ya da reddeder (§3.10). Kural seçicide görünmez, liste açarken tür olarak seçilir. | yok |

Yeni bir kural ("her ay temalı kura", "eleme turnuvası"…) için `ChallengeStrategy` uygulayan bir dosya yazıp `STRATEGIES` listesine eklemek yeterli. Veritabanı sadece anahtarı ve JSON ayarları sakladığı için migration gerekmez; formdaki ayar alanları `configFields`'tan kendiliğinden çizilir. Kurallar saf olduğu için veritabanı olmadan test ediliyor (`strategies.test.ts`).

### 3.4 Ortak havuz ve oylama

Havuzdaki aday, turu olmayan (`round_id IS NULL`) ve "Karar bekliyor" kategorisindeki bir ögedir. Seçim (`challenges/pool.ts`) tur satırını kilitler (`SELECT … FOR UPDATE`, aynı anda iki seçim yapılmasın diye), boş yer sayısını hesaplar, `pickFromPool` ile adayları seçer (en çok oy; eşitlikte kura) ve seçilenleri tura alıp ilk "Sürüyor" adımına taşır. "Otomatik seçim" açıksa bu, yeni tur oluştuğu anda yapılır. Tur birlikte yapılan şey için olduğundan, birinin tek başına bitirdiği (ya da yarım bıraktığı, pas geçtiği) aday havuzdan kendiliğinden çıkıp tur dışına geçer (§3.8).

### 3.5 Planlama

`planning()` döndüren kurallarda (bugün yalnızca *Birlikte belirliyoruz*) katılımcılar ögeyi istedikleri tura koyar. Saf mantık `challenges/domain/plan.ts`'te, veritabanı tarafı `challenges/planning.ts`'te.

- **Hangi turlar görünür?** Takvimli listede tur, sıklığın bir periyodudur; henüz satırı olmayan gelecek turlar da hesaplanıp gösterilir ve ilk doldurulduklarında oluşturulur. Başı sonu belli kısa bir liste (≤ 24 tur, ör. 2027'nin dört çeyreği) bütün olarak görünür. Süresiz takvimli listede şu anki turdan (ya da en ileri dolu turdan) sonra birkaç boş tur görünür, seçim kutusunda 24 tur daha sunulur. Plan ilerledikçe bu pencere de ilerler, yani sabit bir sınır yok. Takvimsiz (süresiz, elle ilerletilen) listede yalnızca başlamış turlar seçilebilir.
- **Geçmiş ve gelecek:** Tura eklenen öge ilk "Sürüyor" ("Kabul Edildi") adımına girer. Tur geçmişse form kimin bitirdiğini sorar: "Hepimiz bitirdik" (varsayılan), "Sadece ben bitirdim" ya da "Henüz bitmedi". Seçilenler için kişisel ilerleme turun son günüyle "bitirdi" olarak yazılır; herkes bitirmişse öge doğrudan "Tamamlandı" olur, değilse "Zamanı geçti" görünür (§4.1). Liste başlangıç tarihi geçmişte olabilir; geçmiş turlar sonradan doldurulur.
- **Tur kapasitesi:** "Tur başına öge" sınırı, tur satırı kilitlenerek (`SELECT … FOR UPDATE`) ve elenmemiş ögeler sayılarak uygulanır; aynı anda iki kişi aynı tura ekleyemez.
- **Birden çok öge:** Tek seferde plana eklenen ögeler seçilen turdan başlayarak boş yeri olan turlara sırayla yerleşir (`suggestEntries`: tur dolunca bir sonrakine geçer, en çok 240 tur ileri). Tur başına sınır yoksa hepsi seçilen tura girer. Örneğin "Ocak–Mart"tan başlayan üç kitap ilk üç boş çeyreğe dağılır.
- **Öneriler:** Turu olmayan öge öneridir; diğerlerine sorulmuş bir sorudur. Yazan kişi dışında bir katılımcı bir tur seçerek kabul eder (`canAcceptSuggestion`); grup yöneticisi de kendi önerisini kabul edemez, yalnızca listede tek kalan kişi kendi önerisini yerleştirebilir. Yazan kişi geri çekebilir, diğerleri reddedebilir. "Önerilere geri al" ile plandan çıkarılan öge de yeniden öneri olur ve diğerlerinin onayını bekler.
- **Durum değişiklikleri:** Planlı listede bir öneri "Kabul Edildi" yapılarak değil tura yerleştirilerek kabul edilir; turdaki öge de "Önerildi"ye çekilerek değil "Önerilere geri al" ile çıkarılır (`isPlanStateChangeAllowed`, hem arayüzde hem sunucuda). Öneri, herkes bitirse bile tura yerleşene kadar otomatik tamamlanmaz.
- **Taşıma:** Öge başka bir tura taşınabilir; taşımak ögenin tamamlanıp tamamlanmadığını değiştirmez. Henüz tamamlanmamış bir öge geçmiş bir tura taşınırken yine kimin bitirdiği sorulur.
- **Olay kaydı:** `entry.planned` (tura eklendi / öneri kabul edildi), `entry.moved`, `entry.unplanned`; hepsi turun adını ("Kasım 2026", "Ocak–Mart 2027") anlık kopya olarak saklar.
- **Tur özeti:** şu anki ve geçmiş turların yanında "1/2 bitti" yazar; tur bittiyse bitirmeyenler de ("1/2 bitti · bitirmeyen: Ali", `summarizeRound`, `describeRoundSummary`).

### 3.6 Ana sayfa ve kartlar

En üstte **Bana atananlar** durur (`home/assigned.ts`, saf ve birim testli): izleyenin ait olduğu, bir turdaki ve henüz bitirmediği ögeler. Kartlardaki takip bilgisini kullanır (§4.1), yani liste sayfalarıyla aynı sonucu verir. Turun zamanına göre üç başlık var: *Zamanı geçenler* (en eski önce, "12 gün önce bitti"), *Devam edenler* (en yakın biten önce, "3 gün kaldı"; süresiz listenin açık turu en sonda), *Sıradakiler* (her listenin yalnızca bir sonraki turu, "5 gün sonra başlıyor"; bir yıl önceden yapılan plan sayfayı doldurmasın diye). Tarihi olmayan tur dışı ögeler (§3.8) en sonda, kendiliğinden kapalı bir *Tur dışı* grubunda bekler; kolayca birikebildikleri için açmak bir dokunuş ister. Kişi orada "İzledim" ya da "İzlemeyeceğim" der; ikisi de ögeyi ana sayfasından kaldırır.

**Cevap bekleyen öneriler** kişiye sorulmuş önerilerdir: ona yapılmış ve hâlâ bekleyen öneriler, planlı listelerde başkasının not düştüğü öneriler. Kişi bunları kartın üstünde cevaplar (`entries/answer.ts`, saf ve birim testli; `AnswerButtons`). Kişiye yapılan öneride "Kabul et" akışın ilk "Sürüyor" adımına, "Reddet" ilk "Elendi" adımına götürür; akışta olmayan adımın düğmesi çıkmaz. Planlı listenin önerisinde liste sayfasındaki gibi tur seçilip "Plana ekle" denir, ilk boş tur seçili gelir (§3.5). "Kabul et" ve "Reddet"ten sonra bildirimdeki "Geri al" öneriyi yeniden bekletir. Düğmeler yalnızca önerinin sorulduğu kişiye çıkar; grup yöneticisinin ek yetkileri ögenin sayfasında kalır. Planlı olmayan bir listenin "Ögeler" bölümündeki kart da aynı düğmeleri taşır.

`challenges/summaries.ts` her ortak liste için bugünü hesaplar: şu anki tur (ad, kalan gün, ögeler ve izleyenin kendi durumu), planlı listelerde sıradaki iki tur, başlamamış ya da bitmiş listeler için tek satırlık durum. Az sayıda gruplanmış sorguyla çalışır; ana sayfa ve grup sayfası aynı kartı kullanır. Kişisel listeler ana sayfada yer almaz; "Listelerim" ayrı bir bölüm.

### 3.7 Başka turlar ve başkası adına

Planlaması olmayan listelerde (*Sırayla öneri*, *Serbest öneri*, *Ortak havuz*) öge şu anki turun yanında başka bir tura da girer: biten bir tura (sonradan doldurma) ya da takvimli listede henüz başlamamış bir tura. *Birlikte belirliyoruz* bunu planlamayla zaten yapar (§3.5). Saf mantık `challenges/domain/additions.ts`'te, veritabanı tarafı `challenges/targets.ts`'te, kayıt `suggestEntry`'de (`entries/service.ts`).

- **Kural her turda aynı:** kuralın `suggestionOptions`'ı şu anki tur yerine istenen turla sorulur: o turun atamaları (saklıysa satırları, henüz oluşmamışsa `planRound` ile hesaplanmış hâli) ve kişinin o turdaki ögeleri (`roundOptions`). Sırayla öneride kişi yalnızca kendi sırası olan turda, kendi alıcısına önerir; serbest öneride tur başına sınır her tur ayrı sayılır. Havuz listesinde bir tura doğrudan konan öge o turun seçimidir; turun seçim sayısı kadar yer var (`poolRoundOptions`), varsayılan yine havuzdur.
- **Hangi turlar?** Biten turlar (takvimli listede bitiş günü geçmiş, süresiz listede kapatılmış), şu anki tur ve takvimli listede ileridekiler (planlamadaki gibi 24 tur, bitiş tarihine kadar: `selectableRounds`). İlerideki tura bir şey girince o tura kadar bütün turlar oluşturulur (`createRoundsThrough`), turlar sıfırdan aralıksız kalır. Süresiz listenin ilerideki turu yok.
- **Görünüm:** liste sayfasında şu anki turun altında "Sıradaki turlar" ve "Geçmiş turlar" (`loadTimeline`, `RoundsPanel`): her tur, girilen ögeler, sırayla öneride atamalar (öneren → alıcı), biten turun özeti ve izleyenin ekleyebildiği yerde "Öner" / "Ekle" / "Doldur". Bir atamaya uymayan öge (ör. katılımcılar değişmeden önceki bir tur) yine gösterilir (`fillSlots`). Ekleme panelinde "Hangi tur?" seçimi panelin adresini değiştirir (`?add=1&round=…`); "Öneri yap" şu anki turda yer yoksa ileride yeri olan ilk tura açılır.
- **Durum:** biten tura giren öge onay beklemez, ilk "Sürüyor" adımında başlar ve kimin bitirdiği sorulur; alıcı tek kişiyse soru ona göredir ("Ayşe bitirdi" / "Henüz bitirmedi"). Bitirenler turun son günüyle yazılır; herkes bitirmişse öge "Tamamlandı" olur. İlerideki tura kişinin kendi önerisi kuralın dediği gibi başlar (onaylıysa "Önerildi", alıcı kabul eder).
- **Başkası adına:** grup yöneticileri (site yöneticisi dahil) her listede bir katılımcının ögesini onun adına ekler (`canAddAs`, birim testli): panelde "Kimin adına?" seçilir (`?as=…`), sırayla önerinin turlarında karşı tarafın satırında "Adına ekle" çıkar. Kural o kişi için sorulur; öge ona yazılır (`suggested_by`). Bir tura giren öge kabul edilmiş olarak başlar (`startingCategory`): o kişi eklemiş, alıcı kabul etmiş gibi. Havuz adayı ve planlamadaki öneri ise yine bekler. Kimin girdiği olay kaydında kalır ("(Ayşe Yılmaz adına)"). Herkes yalnızca kendi ögesini girer; panel başkalarına bu seçimi göstermez, sunucu da reddeder.
- **Katılımcılar değişince:** önceden oluşmuş ileri turların atamaları, biri katılınca, ayrılınca ya da ayarlar değişince yeniden çekilir (`replanUpcomingRounds`); başlamış turlar saklı atamalarını korur.
- **Olay kaydı:** kendi önerisi `entry.suggested` (ilerideki tur için "(«Kasım 2026» turu için)"); biten tura, başkası adına ya da havuz turuna giren öge `entry.recorded`, turun adı, öneren, alıcı ve kimin bitirdiğiyle ("«Eylül 2026» turuna “Paterson” ekledi (Ayşe Yılmaz → Kaan Abay) · Kaan Abay bitirmişti").

### 3.8 Tur dışı

Bazı ögeler listede kalmalı ama bir tura girmemeli: tur birlikte yapılan şey için, oysa ögeyi çoğu zaman yalnızca biri izlemiştir ve diğeri kendi zamanında izleyebilir. **Tur dışı** öge, turu olmayan (`round_id IS NULL`) ama grubun üstlendiği (`active` ya da `done`) ögedir. Ayrı bir alan saklanmaz; yer, tur ve durumun kategorisinden okunur (`placeOf`, `entries/placement.ts`, birim testli): turda, tur bekliyor (havuz adayı ya da planlı listenin önerisi: turu yok, `pending`), tur dışı, elendi. Migration gerekmedi.

- **Her liste türünde:** ekleme panelinin "Hangi tur?" seçiminde (planlı listede seçeneklerin yanında) "Tur dışı" var (`?round=off`). Form kimin bitirdiğini sorar: "Sadece ben bitirdim" (varsayılan; ögenin tura girmemesinin genelde sebebi budur), "Hepimiz bitirdik" ya da "Henüz kimse bitirmedi". Listenin kuralı (sıra, limitler, havuz) uygulanmaz, çünkü öge bir tura girmiyor; öge tüm katılımcılar içindir.
- **Taşıma:** havuzdaki aday, planlı listenin önerisi ve bir turdaki öge "Tur dışına al" ile çıkarılır (`takeOffRound`); bekleyen öge kabul edilmiş sayılır. Bildirimdeki "Geri al" ögeyi eski yerine koyar (`returnFromOffRound`, eski turu da dahil; yer dolduysa reddeder). Açık bir tur dışı öge havuz listesinde "Havuza geri al", planlı listede "Önerilere geri al" ile döner (ör. birlikte yeniden izlemeye karar verince); planlı listede "Tura al" ile bir tura da girer. İşaretler hep yerinde kalır.
- **Kendiliğinden:** havuz listesinde birinin tek başına bitirdiği aday havuzdan çıkıp tur dışına geçer (`stateAfterProgress`); ögenin sayfasındaki bildirimin "Geri al"ı işareti de ögeyi de geri koyar.
- **Takip:** tur ögeleri gibi, ama tarihsiz (§4.1): herkes bitirince ya da pas geçince tamamlanır, "Zamanı geçti" olmaz. Kimse bitirmeyecekse (herkes yarım bıraktı ya da pas geçti) öge elenir, çünkü onu kapatacak bir tur yok. Turdaki ögelerde bu karar gruba kalır.
- **Görünüm:** liste sayfasında havuzun (planlı listede önerilerin) altında kendi bölümü: izleyeni bekleyenler önde, bitenler katlı. Planı olmayan listelerin "Ögeler" bölümünde de durumlarına göre, "Tur dışı" rozetiyle görünürler. Dışa aktarmada ayrı bir grup.
- **Olay kaydı:** `entry.suggested` (`offRound`: "tur dışına “Dune” ekledi · kendisi bitirmişti"), `entry.off_round` (nereden: tur, havuz, öneriler; kendiliğinden: "havuzdan tur dışına geçti"), `entry.back_from_off_round`, `entry.moved` (`fromOffRound`), kimse bitirmeyecekse `entry.state_changed` (`gaveUp`).

### 3.9 Arama ve tür filtresi

Öge olan sayfalarda (ortak liste, kişisel liste, ana sayfa) "Bu sayfada ara" kutusu var; birden çok tür içeren listelerde yanında "Tümü · Dizi · Film" düğmeleri (`components/item-filter.tsx`). Süzme sunucuya gitmeden, sayfanın içinde, yazdıkça yapılır; kaç sonuç olduğu kutunun altında yazar, Esc aramayı siler.

- **Neyle bulunur:** her ögenin bir `FilterKey`'i var: türü ve katlanmış arama metni (`lib/search-text.ts`; büyük küçük harf, aksanlar ve Türkçe harfler fark etmez: "kurk" "Kürk"ü, "kieslowski" "Kieślowski"yi bulur). Metin ögenin bütün adları (gösterilen, Türkçe, özgün, Latin karşılığı, sezon), yönetmen ya da yazarı, yılı ve ortak listede ekleyen kişiden oluşur (`mediaFilterKey`, `entryFilterKey`); ana sayfada kartın listesinin adı da girer. Ana sayfadaki ortak liste kartları adlarıyla, gruplarıyla ve gösterdikleri ögelerle bulunur (`summaryFilterKey`). Yazılan her kelime metinde geçmeli.
- **Sayfa nasıl uyar:** sayfa öge bölümlerini `ItemFilterProvider` ile sarar ve `ItemFilterBar`'ı gösterir. `EntryCard` filtreye kendisi uyar; diğer öge satırları `FilterItem`, turlar, planın satırları ve ana sayfanın bölümleri `FilterGroup`, katlı bölümler (geçmiş turlar, bitenler, elenenler, ana sayfanın tur dışı grubu) `FilterDetails` kullanır: eşleşen yoksa gizlenir, arama içlerinde bir şey bulursa kendiliğinden açılır. Sayılar `FilteredCount` ile süzülene göre yazar; ögesi kalmayan bölüm "Aramaya uyan öge yok." ya da "Bu türde öge yok." der. Şu anki tur kartı süzülmez.
- **Kişisel listede** numaralar yerinde kalır; arama ya da filtre açıkken sürükleyerek sıralama durur (sıra tüm ögeleri kapsıyor).

### 3.10 Öneri kutusu

Turu olmayan ortak liste: biri birine bir şey önerir, o kabul eder ya da reddeder, kabul ettiğini istediği zaman bitirir.
Ayrı bir tablo yok; kural `box` (`domain/strategies/box.ts`, `roundless: true`), sorusu `isRoundless(key)` /
`ROUNDLESS_KEYS`. Migration gerekmedi.

- **Tür ilk soru:** yeni ortak liste formu önce "Turlu liste" mi "Öneri kutusu: TUR YOK" mu diye sorar, form seçimden sonra
  açılır. Kutuda "Zaman", "Seçim kuralı" ve "Durum akışı" sorulmaz (varsayılan akış). Kayıtta `cadence_unit = none`,
  `starts_on` grubun saatiyle oluşturulduğu gün, `ends_on` boş. Tür sonradan değişmez: ayarlarda salt okunur görünür,
  `planSettingsChange` iki yönde de engeller, kutuda zaman ve bitiş değişikliğini de.
- **Tur yok:** `syncRounds` kutuyu atlar (süresiz listenin ilk turu da açılmaz), `createRoundsThrough` hata verir,
  `getCurrentRound` boş döner. "Sonraki tura geç", oy, "Tur dışına al" ve geri alma kutuda yok (sunucu da reddeder).
- **Öneri:** kuralın cevabı `placement: "direct"`: hedefler kendisi dışındaki katılımcılar, sınır yok, öneri `pending`
  başlar. Formda kişi kendisi seçilir (önceden seçili kişi yok, seçmeden gönderilmez), not isteğe bağlı. Aynı öge
  aynı kişiye bir kez önerilir (`lockForAddition` kişi başına bakar), başka kişiye yine önerilebilir. Başkası adına
  öneri yok. Kartta ve ögenin sayfasında "Tur dışı" yazmaz (`EntryCard.box`); kabul edilen öge tarihsiz takip edilir,
  hiç "Zamanı geçti" olmaz.
- **Sayfa:** `BoxBoard` (`domain/box.ts`, saf ve birim testli `sortBox`): "Sana önerilenler" (önerene göre) ve "Senin
  önerdiklerin" (kime önerildiğine göre), her kişide Cevap bekliyor / Kabul ettiklerin (Kabul etti) / Bitti / Reddettiklerin
  (Reddetti). Tek kişi varsa adı başlıkta, birden çoksa her kişinin kendi satırı; en çok cevap bekleyen kişi önde. Bitenler
  ve reddedilenler katlı. Başkalarının birbirine önerileri en altta katlı "Diğer öneriler"de. Kelimeler türden bağımsız
  (kutu film, kitap, müziği bir arada alabilir).
- **Kim görür, kim duyar:** sayfa grubun üyelerine açık. Bildirim yalnız öneren ile önerilen kişiye gider
  (`isNotifiable`'a ögenin kendisi verilir; silinen ögede olayın `data.audience`'ı). Durumu da yalnız bu ikisi (ve grup
  yöneticisi) değiştirir (`canChangeState` `between`). Önerilen kişi cevap verince olay "önerisini kabul etti" /
  "önerisini reddetti" der (`data.answer`; bu, turlu listelerdeki kişisel önerilerde de geçerli).
- **Ana sayfa:** cevap bekleyen öneri "Cevap bekleyen öneriler"de durur; kabul edilen kutu ögesi "Bana atananlar"a
  girmez (zamanı yok, sayfayı doldurur). Liste kartında "Öneri kutusu · tursuz" ve "Tur yok · öneriler her zaman açık".
- **Her yerden "Öner":** "Listeme ekle" menüsü (§6.10) kişinin katıldığı aktif kutuları da getirir (`listAddTargets`
  → `boxes`), türü uyanlar "Öner" başlığı altında `/challenges/<id>?add=1&media=<id>`'ye götürür. Kişisel listenin satır
  menüsünde kutular "Ortak listeye öner"de zaten olduğu için bir daha gösterilmez.
- **Dışa aktarma:** gruplar tur değil, "Kimden → kime" çiftleri.

## 4. Durum akışı ve ilerleme

İki ayrı katman var:

1. **Grup düzeyinde durum** (`entries.state_id` → `workflow_states`): ögenin ortak yolculuğu. Adımlar veri: adı, rengi ve sırası grup tarafından belirlenir.
2. **Kişisel ilerleme** (`entry_progress`): her üyenin kendi durumu (`planned / in_progress / completed / dropped / skipped`) ve 1–10 puanı. `dropped` başlayıp yarım bırakmak ("Yarım bıraktım"), `skipped` hiç başlamamaya karar vermek ("İzlemeyeceğim", "Okumayacağım").

Motor adım adlarına hiç bakmaz, yalnızca adımın **kategorisini** bilir: `pending` (karar bekliyor), `active` (sürüyor), `done` (tamamlandı), `dropped` (elendi). Bu yüzden akışa "Okunuyor" ya da "Ertelendi" eklemek hiçbir kodu bozmaz:

- Yeni öneri, kurala göre ilk `pending` ya da ilk `active` adımında başlar.
- Havuzdan seçilen öge ilk `active` adımına geçer.
- Ögenin ait olduğu herkes bitirince öge ilk `done` adımına geçer (otomatik tamamlama, §4.1). Planlı listede henüz tura yerleşmemiş öneriler bunun dışında.
- Planlı listede tura eklenen öge ilk `active` adımında başlar; geçmiş bir turda kimin bitirdiği sorulur (§3.5).
- Atama doluluğu, tur kapasitesi ve limitler `dropped` dışındaki ögelerle hesaplanır.

### 4.1 Takip

Zaman çerçeveyi verir, tamamlanmayı kişiler belirler. Kurallar saf ve birim testli (`entries/tracking.ts`):

- **Ait olduğu kişiler:** ögenin alıcısı varsa o kişi, yoksa listenin aktif katılımcıları (`assigneesOf`).
- **Tamamlanma:** hepsi "bitirdi", "yarım bıraktı" ya da "pas geçti" dediğinde ve en az biri bitirdiğinde öge ilk `done` adımına geçer. Yarım bırakan ve pas geçen beklenmez; kimse bitirmediyse turdaki öge için karar gruba kalır, tur dışı öge elenir (§3.8).
- **Yeniden açılma:** ait olduğu kişilerden biri "bitirdi" işaretini geri alırsa `done` öge ilk `active` adımına döner. Başka birinin durum değişikliği, elle verilmiş bir "Tamamlandı" kararını bozmaz (`stateAfterProgress`).
- **Zamanı geçti:** turu bitmiş (takvimli listede bitiş günü geçmiş, süresiz listede tur kapatılmış) ama ait olduğu kişilerden biri henüz bitirmemiş `active` öge. Saklanmaz, her okumada tarihten ve ilerlemeden hesaplanır (`trackEntry`); son kişi bitirdiği an kendiliğinden kalkar, cron gerekmez.
- **Görünüm:** kartta "Zamanı geçti" rozeti, diğerlerinin durumu ve izleyenin tek dokunuşluk "İzledim/Okudum" düğmesi (bildirimde "Geri al"). Tur dışı ve zamanı geçmiş ögelerin kartında yanında "İzlemeyeceğim" de var: ögenin sürüp gittiği yerler bunlar. Planda bitirmeyeni olan geçmiş turlar katlanmaz.
- **Bitirme günü:** "bitirdi" işaretinin günü (`entry_progress.completed_at`) işaretlenen gündür; geçmiş bir tura eklerken turun son günü. Kişi kendi gününü ögenin sayfasından değiştirir (bugünden ileri olamaz); başlama günü bundan sonraysa onunla geri çekilir (`finishOnDay`). Grup listesinde ve kartlarda herkesin bitirdiği gün görünür.
- Takip yalnızca grubun üstlendiği ögeler içindir: bir turdakiler ve tur dışı olanlar (tarihsiz, `timing: "off"`). Öneriler, havuz adayları, cevap bekleyen kişisel öneriler ve elenenler takip edilmez.

Yetki kuralı (`canChangeState`, birim testli): kişiye özel ve hâlâ karar bekleyen bir öneriyi yalnızca alıcısı yanıtlar; öneren yalnızca geri çekebilir. Diğer durum değişiklikleri katılımcılara açık; grup yöneticileri her şeyi değiştirebilir.

**Silme:** Yanlışlıkla eklenen bir öge, ögenin sayfasındaki "Listeden sil" ile (sayfanın içinde onay sorularak) silinir; notları, puanları, oyları ve kendi olay geçmişi de gider. Yalnızca ekleyen kişi, listeyi kuran ve grup yöneticileri silebilir (`canDeleteEntry`, birim testli). Grup akışında başlığın kopyasıyla bir `entry.deleted` olayı kalır. Konuşulup vazgeçilen bir öge için silme değil "Reddedildi" (elendi) adımı kullanılır; böylece iz kalır.

## 5. Medya kaynakları ve elle ekleme

```ts
interface MediaProvider {
  id: string; label: string; mediaTypes: string[];
  isConfigured(): boolean;                     // API anahtarı yoksa sağlayıcı atlanır
  search(query, mediaType): Promise<MediaSearchResult[]>;
  getDetails(externalId, mediaType): Promise<MediaDetails | null>;
  getSeasons?(externalId): Promise<SeasonOption[]>;            // dizilerin sezonları
  searchPeople?(query, mediaType): Promise<PersonResult[]>;     // yönetmen, oyuncu, yazar
  worksBy?(person, mediaType): Promise<MediaSearchResult[]>;    // bir kişinin eserleri
}
```

| Tür | Sağlayıcı | Anahtar |
| --- | --- | --- |
| Film, dizi | TMDB (Türkçe başlık ve özet; özet yoksa İngilizcesi) | `TMDB_API_KEY` (v3 anahtarı ya da v4 token, ikisi de olur). Ücretsiz katman: günlük kota yok, saniyede yaklaşık 40 istek üst sınır |
| Kitap | Google Books + Open Library (paralel) | Google için önerilir (proje başına günlük kota). Open Library anahtarsız: saniyede 1 istek, uygulamayı tanıtan User-Agent ile 3 |
| Podcast | Apple Podcasts (iTunes Search API) | yok (dakikada yaklaşık 20 istek) |
| Albüm, şarkı | Apple Music (iTunes Search API) | yok (podcast'lerle ortak sınır) |
| Oyun, diğer | yok: elle ekleme | — |

- Arama tarayıcıdan doğrudan değil `/api/media/search` üzerinden yapılır; anahtarlar sunucuda kalır, istek oturum gerektirir.
- Sağlayıcılar paralel sorgulanır (`Promise.allSettled`); biri hata verirse (ör. Google Books kotası dolarsa) diğerlerinin sonuçları yine gelir ve arayüz hangisinin yanıt vermediğini söyler.
- **TMDB araması** Türkçe ve İngilizce sonuçları birleştirir: insanlar filmleri çoğu zaman İngilizce adıyla arıyor ve bazı filmlerin Türkçe adı farklı (Tarkovski'nin "Stalker"ı Türkçede "İz Sürücü"), yalnızca Türkçe arama onları kaçırıyordu. Öge her iki listedeki en iyi sırasını ve biliniyorsa Türkçe adını alır. Sonda yıl yazılırsa ("Stalker 1979") yıl filtresi uygulanır; sonuç çıkmazsa ("Wonder Woman 1984") düz aramaya dönülür. Yönetmen ve yaratıcı adları Türkçe veriden gelir; ama Türkçe adı girilmemiş kişileri TMDB özgün alfabesiyle döndürüyor ("Андрей Тарковский"), bu adlar İngilizce veriden alınır (`isLatinName`).
- Geçici sunucu hataları (500, 502, 503, 504) kısa beklemelerle yeniden denenir. Google Books ölçtüğümüzde isteklerin yaklaşık yarısına `503` dönüyordu ve bir an sonra aynı istek geçiyordu; onun için beş kez, artan beklemelerle denenir (`PATIENT_RETRIES`), diğerleri için iki kez. Zaman aşımı ve 4xx hataları (yanlış anahtar, kota) yeniden denenmez.
- **Aramayı normalleştirme:** sorgu sunucuda küçük harfe çevrilip boşlukları sadeleştirilir (`normalizeQuery`); "Usta ile" ile "usta ile" aynı önbellek kaydını kullanır.
- **Kitaplarda Türkçe baskılar:** Google Books sonuçlarında Türkçe baskılar öne alınır ve aynı kitabın baskıları (aynı başlık, ortak bir yazar adı) tek satırda toplanır; satır en iyi baskıyı (Türkçe, kapaklı) gösterir ve "7 baskı" der (`collapseEditions`). Open Library'de bir eser bütün dillerdeki kitaptır ("Мастер и Маргарита"); Türkçe istenince Türkçe baskısı da gelir ("Usta ile Margarita"). Gösterilen ve saklanan ad o baskının adıdır; kimlik eserle baskıyı birlikte taşır (`OL676009W:OL26461504M`), Türkçe baskı yoksa Latin alfabesindeki ad kullanılır.
- **Kişiye göre arama:** yazılan ad bir kişiye uyuyorsa ("tarkovski" ~ "Andrei Tarkovsky", farklı yazımlar dahil: `matchesPerson`) sonuçların üstünde en çok iki kişi çıkar; "Filmleri"/"Kitapları" eserlerini altında açar (`/api/media/works`), oradan da sepete seçilir. Filmde kişi TMDB'den gelir (adlar İngilizce veriden, çünkü Türkçe veride özgün alfabeyle dönüyorlar; en bilinen önce), eserleri bilindiği işe göre: yönetmenin yönettikleri, oyuncunun oynadıkları, eskiden yeniye. Kitapta yazar Open Library'den gelir (Latin alfabesindeki adıyla); kitaplarını Google Books adıyla (Türkçe baskılar), Open Library kimliğiyle listeler, aynı başlık bir kez yazılır.
- Yanıtlar Next.js `fetch` önbelleğinde tutulur (arama 1 gün, detay 1 hafta); API kotaları korunur. Next.js yalnızca başarılı (200) yanıtları önbelleğe alır.
- **Atıflar:** "Hakkında" sayfası (`/about`, oturumsuz açılır) her kaynağı ve koşulunu gösterir: TMDB logosu ve zorunlu "This product uses the TMDB API but is not endorsed or certified by TMDB." metni, Google Books için "Powered by Google" (Google'ın kuralı gereği arama sonuçlarının yanında da çıkar), Open Library, Apple Podcasts, Apple Music, JustWatch; ayrıca açık kaynak bileşenler ve verilerin nereye gittiği. Alt bilgi her sayfadan bu sayfaya bağlanır. Yeni bir kaynak eklenirse atfı da buraya eklenir.
- Seçilen sonuç bir kez içe aktarılır ve `(source, external_id)` ile tekilleştirilir. Aynı film iki grupta önerilse de katalogda tek satırdır.
- **Nerede izlenir:** TMDB'den gelen film, dizi ve sezonların hangi platformda izlendiği (abonelikle, ücretsiz, reklamlı, kiralık, satılık), JustWatch'ın verisi, TMDB'nin `/watch/providers` adresinden (`src/modules/watch`). TMDB öge başına bütün ülkeleri bir kerede döndürür (bir gün önbellekte); ülkeye göre süzme sunucuda yapılır (`readWatchProviders`), yani ülke TMDB'ye gitmez. Ülke: hesapta seçilen (`users.country`, Hesabım'daki "Ülke"), yoksa Vercel'in bağlantıdan bildirdiği `x-vercel-ip-country` (o istekte kullanılır, saklanmaz), o da yoksa ya da JustWatch o ülkeyi kapsamıyorsa Türkiye (`resolveCountry`; ülke listesi `WATCH_COUNTRIES`, TMDB'nin listesinden). Ortak listedeki ögenin sayfasında "Nerede izlenir?" kartı kendi `<Suspense>`'inde gelir; kişisel listenin satır menüsündeki "Nerede izlenir?" bir pencere açar ve `/api/media/watch`'a o an sorar, sayfalar bunun için bir şey yüklemez. Her gösterimde ülke ("Ülkeyi değiştir" Hesabım'a götürür), kaynak olarak JustWatch (TMDB'nin şartı) ve bütün seçeneklerin TMDB sayfası yazar. TMDB cevap vermezse bölüm bunu söyler, sayfa beklemez.
- **Sezonlar:** bir dizinin her sezonu ayrı bir katalog ögesidir ("Lost · 2. Sezon"): TMDB'de `tv:<id>:s<n>` kimliğiyle içe aktarılır, `season_number` sütununu taşır, yılı, afişi, özeti ve bölüm sayısı sezonun kendisinindir; adları ve yaratıcıları dizininkidir. Aramada dizi sonucunun yanındaki "Sezonlar" sezonları açar (`/api/media/seasons`, `MediaProvider.getSeasons`); dizinin kendisi de eklenebilir. Elle eklerken dizilerde "Sezon" alanı var. Aynı sezon bir listeye ikinci kez girmez, farklı sezonlar girer; "aynı adla" uyarısı sezonları ayrı tutar.
- **Müzik:** iki tür, "Albüm" (EP ve single'lar dahil) ve "Şarkı"; ikisi de Apple Music'ten gelir (`apple-music.ts`: iTunes Search API, anahtarsız, podcast'lerle aynı servis, Türkiye mağazası). Kimlik türü taşır: `album:<id>`, `song:<id>`. Apple EP ve single'ları "… - EP" ve "… - Single" diye adlandırır; adlar böyle kalır, böylece albüm ile aynı adlı single karışmaz. Albümün şarkı sayısı ve süresi, şarkının albümü ve süresi saklanır ve öge sayfasında görünür; arama sonuçlarında şarkının yanında albümü, albümün yanında şarkı sayısı yazar (`MediaSearchResult.detail`). Aynı albümün ya da şarkının sansürlü kopyası, özgünü de çıktıysa gösterilmez. MusicBrainz yedeği bilerek eklenmedi: denenen Türkçe albümlerin hepsi Apple'da vardı; MusicBrainz'in saniyede bir istek sınırı ve yavaş kapakları aramayı yavaşlatır, ikinci bir sonuç listesi de kalabalık yapardı. Bulunamayan için elle ekleme açık.
- **Dinleme bağlantıları:** albüm ve şarkıda kaynak bağlantısının yerinde "Dinle: Apple Music · Spotify · YouTube Music" var (`listenLinks`, `ListenLinks`; kişisel listede ögenin menüsünde, ziyaretçi sayfasında, öge sayfasında, rastgele seçimde). Apple Music ögenin kendi sayfasıdır (elle eklenende arama); Spotify ve YouTube Music sanatçıyla adı arar. Spotify'ın API'si bu ölçekteki uygulamalara kapalı, arama bağlantısı ise API istemez; tıklanana kadar hiçbir yere bir şey gitmez.
- **Kare kapaklar:** Apple'ın görselleri (albüm, şarkı, podcast) karedir. Kapak çerçevesi afiş biçiminde olduğu için kare görsel kesilmeden, kendi bulanık kopyasının üstünde gösterilir (`MediaCover`; `isSquareArt` adresten anlar: `…/600x600bb.jpg`).
- **İsimler:** her yerde özgün ad önde, Türkçe ad parantez içinde: "La dolce vita (Tatlı Hayat)" (`media/titles.ts`: `formatTitle`, arayüzde `MediaTitle`). Özgün ad Latin dışı bir alfabedeyse ("Сталкер", "東京物語") öne TMDB'nin İngilizce adı geçer ("Stalker (İz Sürücü)", "Tokyo Story (Tokyo Hikayesi)"); bu ad içe aktarırken `international_title` olarak saklanır, özgün yazım öge sayfasında ayrıca gösterilir. İki ad aynıysa tek ad yazılır. Uygulanamayan yerler: kitap ve podcast kaynakları tek ad veriyor (genellikle baskının adı), o ad olduğu gibi kalır; elle eklenen ögelerde "Orijinal başlık" doldurulursa kural işler. Olay akışındaki satırlar adı yazıldıkları andaki hâliyle saklar. "Listede aynı adla bir öge var" uyarısı ögenin bütün adlarına bakar ("Stalker" ile "İz Sürücü" aynı film).
- **Elle ekleme** her türde açık. API'de bulunamayan ya da kaynağı olmayan içerik için başlık, orijinal başlık, yıl, yaratıcılar, kapak adresi ve açıklama girilir; `source = 'manual'` olarak saklanır.
- **Katalogdan seçme:** Ekleme formları (`MediaPicker`) kullanıcının kişisel listelerindeki ögeleri "Listelerimden" sekmesinde sunar; seçilen öge katalogdaki satırı (`source: "catalog"`, `mediaItemId`) kullanır, yeniden içe aktarılmaz.
- **Çoklu seçim:** `MediaPicker` seçilenleri bir sepette tutar (`useBasket`): yeni bir arama sepeti boşaltmaz, her seçimin yanında çıkarmak için × var, form tek gönderimde hepsini ekler (en çok 20; serbest öneri gibi limitli kurallarda kalan hak kadar). Klavyeyle de çalışır: arama kutusunda Enter ilk sonucu seçip metni seçili bırakır (sıradaki başlık hemen yazılır), ↓ sonuçlara iner, Esc geri döner. Telefonda sepet doluyken ekle butonu ekranın altında sabit durur. Sepet `items` alanında JSON olarak, elle girilen öge düz alanlarla gelir; sunucu ikisini `readMediaToAdd` (`media/input.ts`) ile okur. Servisler ögeleri tek tek ekler ve `BatchResult` döner: biri eklenemezse diğerleri yine girer, form eklenenleri sepetten düşer, eklenemeyenleri nedeniyle gösterir. Birden çok öge seçiliyken not alanı kapanır; not tek ögeye yazılır.
- **Tekrar engeli:** Aynı katalog ögesi bir ortak listede (elenmiş olanlar hariç) ve bir kişisel listede yalnızca bir kez bulunabilir. Ortak listede kontrol, liste satırı kilitlenerek (`SELECT … FOR UPDATE`) yapılır, yani iki kişi aynı anda aynı ögeyi ekleyemez; kişisel listede tekil indeks var. Arayüz listede olanı "Listede" diye işaretler ve seçtirmez (`media/keys.ts`: sağlayıcı kimliği ya da katalog satırıyla eşleşir); etiket listedeki kopyaya götürür (ortak listede ögenin sayfası, kişisel listede satırı). Sayfa yenilenince listeye girmiş olan seçimler sepetten kendiliğinden düşer. Elle girilen ya da başka kaynaktan gelen aynı adlı öge için yalnızca uyarır, çünkü aynı adlı farklı eserler var ("Dune" 1984 ve 2021).
- Kapaklar `next/image` yerine düz `<img>` ile gösteriliyor: görseller birçok farklı alan adından geliyor (elle girilen adresler dahil) ve ücretsiz görsel optimizasyon kotası harcanmıyor. Yüklenemeyen kapakta tür emojisi gösteriliyor.

## 6. Kişisel listeler ve paylaşım

Kişisel listeler (`lists`, `list_items`; kod `src/modules/lists/`) ortak listelerden bilerek ayrı: tur, kural, durum ya da puan yok. Sahibi bir kullanıcı; sıra elle belirlenir, "sıralı" listelerde numara olarak görünür.

- **Görünürlük:** `private` (yalnızca sahibi), `contacts` ("Kişilerim": sahibiyle en az bir grupta olanlar, giriş yaparak) ya da `public` (linki olan herkes, giriş yapmadan). Kural tek bir saf fonksiyonda (`canViewList(görünürlük, izleyen)`); izleyen `owner`, `contact` ya da `anyone`dır (`viewerOf`: oturumsuz ziyaretçi ve ortak grubu olmayan, site yöneticisi dahil, `anyone`). Açık olmayan liste herkese "bulunamadı" der; var olduğu bile anlaşılmaz. Paylaş panelinde bağlantı "Kişilerim" ve herkese açık listelerde çıkar; listenin yanındaki işaretler (günlük satırları, profildeki listeler) aynı kuralı izler.
- **Oturumsuz erişim:** `proxy.ts` yalnızca `/lists/<uuid>` yollarını (sayfa, önizleme görseli, dışa aktarma ve yazdırma sayfası) oturumsuz geçirir; neyin gösterileceğine sayfa ya da route handler karar verir. `/lists` (Listelerim) ve her şey yine oturum ister. Sahibi düzenleme ekranını, diğerleri salt okunur görünümü görür.
- **Link önizlemesi:** `opengraph-image.tsx` başlık, hazırlayan ve ilk kapaklarla 1200×630 bir görsel üretir; yalnızca herkese açık listeler için içerik gösterir. Kapaklar kısa bir zaman aşımıyla indirilir, gelmeyen kapak önizlemeyi bozmaz. WhatsApp gibi JavaScript çalıştırmayan botlar için Next.js meta etiketlerini `<head>`'e yazar. Kişisel listeler arama motorlarına kapalı (`noindex`), çünkü sahibinin adını taşıyorlar.
- **Sıralama:** sürükle-bırak (`@dnd-kit`; tutamaçla, dokunmatikte de çalışır; klavyeyle Boşluk + ok tuşları). Yeni sıra iyimser olarak hemen gösterilir ve tek bir `UPDATE … FROM (VALUES …)` ile kaydedilir; istek listenin tam öge kümesini içermezse reddedilir (`isSameItemSet`) ve eski sıraya dönülür.
- **Tarih:** her ögenin eklendiği gün (`list_items.added_at`) satırında görünür. Sahibi tarihe tıklayıp başka bir güne taşıyabilir, ekleme formunda da gün seçebilir (boşsa bugün); böylece "İzlediklerim" gibi bir liste sonradan da tutulabilir. Seçilen gün Türkiye saatiyle öğlen olarak saklanır, saat dilimi onu başka güne kaydırmaz.
- **Sıralama:** elle (sürükle-bırak), tarihe göre (yeniden eskiye ya da eskiden yeniye), başlığa göre (öne geçen ad, Türkçe harf sırasıyla; sezonlar sırayla) ve yıla göre (`media/sort.ts`). Sahibinin seçimi listenin kendi sırası olur (`lists.sort`) ve listeyi açan herkes onu görür; ziyaretçi kendi görünümünü `?sort=` ile değiştirebilir. Sürükleme ve sıra numaraları yalnız elle sıralamada var. Dışa aktarma listenin kayıtlı sırasını izler.
- **Görünüm:** ayrıntılı satırlar (varsayılan), kompakt satırlar ya da afişler (`lists.layout`, sağ üstteki üç simge). Kompakt satır kapak, ad ve türü bir iki satırda gösterir; "İzledim" simge olur, not tek satırda görünür, notu ve tarihi düzenlemek ve çıkarmak ⋯ menüsüne geçer; sürükleme sürer. Afişler telefonda üç, genişledikçe altıya kadar sütunlu bir kapak ızgarasıdır (kutunun genişliğine göre, `@container`): kapağın üstüne gelince ya da odaklanınca adı ve yılı görünür, dokununca öge bir pencerede satırın her şeyiyle açılır; afişler sürüklenmez. Sahibinin seçimi listeyi açan herkesin önce gördüğüdür; giriş yapmış ziyaretçi kendi seçimini saklar (`list_layout_choices`, sahibinkini yeniden seçince silinir), oturumsuz ziyaretçi yalnız `?layout=` ile değiştirir (`layoutFor`). Görünüm değişikliği listeyi "değişmiş" saymaz (`updated_at` aynı kalır).
- **Çıkarma:** Her satırdaki çöp kutusu ögeyi hemen çıkarır; çıkan bildirimdeki "Geri al" onu notu, yeri ve eklenme tarihiyle geri koyar (`restoreListItem`). ⋯ menüsünde "Ortak listeye öner", "Başka listeme ekle" ve "Kaynakta aç" kalır.
- **Listelerim:** listeler adından ve açıklamasından aranır, içerdikleri türlere göre süzülür (bir kart tuttuğu her türde görünür: `FilterKey.types`; "Tümü" listeleri sayar). Sıra kişinin seçimidir (`users.lists_order`, `orderLists`): son değişen önce (varsayılan), elle, yeni açılan önce ya da başlığa göre (Türkçe, sayılar değerine göre). Elle sıralamada her kartın solunda tutamaç var (sürükle-bırak ya da klavye; `ListsBoard`); bütün listeler görünür, arama ya da filtre açıkken sürükleme durur. Yeni sıra `lists.position`'a tek sorguyla yazılır, listenin `updated_at`'ine dokunmaz; elle sıralamaya ilk geçişte o ana kadar görünen sıra kaydedilir, sonradan açılan liste (yeri boş) en başa gelir. Profil ve "Listeme ekle" menüsü de bu sırayı izler; arşiv hep en sonda.
- **Arşiv:** sahibi bir listeyi arşive kaldırabilir (`lists.archived_at`, listenin sayfasındaki "Arşivle"; bildirimde "Geri al"). Arşivdeki liste Listelerim'in en altında, kapalı gelen "Arşiv" bölümünde durur; arama oraya da ulaşır. Başka hiçbir şeyi değişmez: herkese açıksa linki çalışır, profilde görünür (en sonda), ögeleri düzenlenir.
- **Köprüler:** kişisel listedeki bir öge "Ortak listeye öner" ile ortak listenin ekleme formuna hazır seçili gider (`?media=<id>&mode=suggest`); öge o listede zaten varsa form bunu söyler ve seçmez. Ortak listeye eklerken de "Listelerimden" seçilebilir. Ters yönde "Listeme ekle" var (§6.10).

Ortak listelerde her kart eklendiği günü gösterir. Planı olmayan listelerde (havuz, serbest, sırayla öneri) "Ögeler" bölümü tarihe, başlığa ya da yıla göre sıralanabilir (`?sort=`); planlı listelerde sıra turların kendisidir, havuz adayları oy sırasında kalır. Listeler sayfanın içinde aranır, birden çok tür içerenler türe göre de süzülür (kişisel listeler dahil, §3.9).

## 6.1 Ekleme paneli ve bildirimler

- **Sayfa içinde ekleme:** Ortak listeye ekleme ayrı bir sayfada değil, listenin kendi sayfasında açılan panelde yapılır (`?add=1`; planın "Doldur" bağlantıları `round`, öneri bağlantıları `mode=suggest`, kişisel listeden gelenler `media` ekler). Liste panelin altında görünür kalır, geri dönülecek bir yer yok. Eski `/challenges/<id>/suggest` adresleri `next.config.ts` yönlendirmesiyle (parametreleriyle birlikte) panele gider.
- **Bildirim (toast):** `components/ui/toaster.tsx` küçük bir depo ve `toast()` fonksiyonu; bildirim sayfa değişse de kaybolmaz, isteğe bağlı bir eylem taşır ("Geri al").
- **Yönlendirmeden sonra:** Ekleme tamamlanınca Server Action listeye `?added=<öge kimlikleri>` ile, silme `?removed=<kimlik>` ile yönlendirir. Sayfa yalnızca gerçekten listede olan kimlikleri sayar (uydurma parametre metin enjekte edemez); `FlashNotice` bildirimi gösterir, yeni ögeleri kısa süre vurgular (`highlight()`, `data-highlight-id`) ve parametreleri `history.replaceState` ile adres çubuğundan siler. Kişisel listede ve günlükte form yönlendirmez ve sayfayı kaydırmaz: eklenenler yerinde vurgulanır, bildirim "Göster" ile onlara götürür (`announceAdded`).
- **Tür hatırlanır:** ekleme formları son seçilen türle açılır (`useRememberedType`, tarayıcıda; liste, günlük ve ortak liste başına ayrı, ilk açılışta en son seçilen). Sunucu ilk türle çizer, tarayıcı hatırlananı hidrasyondan sonra seçer.
- **Gizli sayfalar:** `<Activity>` gizlenen bir sayfa yeniden görününce etkilerini (effect) tekrar çalıştırır; bu yüzden bildirimler bir kez gösterildiklerini hatırlar.

## 6.2 Pano

Ortak listede ve grupta, grubun herkesin ekleyip düzenleyebildiği notlar (`board_notes`; kod `src/modules/boards/`). Amaç, listelerin yanında akılda tutulanları (aralarından seçilecek yönetmenler, bağlantılar, fikirler) Keep gibi ayrı bir uygulamaya gerek kalmadan aynı yerde tutmak. Motor notları okumaz; otomatik seçim yok.

- **Biçim:** düz metin. `[ ]` / `[x]` (ya da yapıştırılan `☐` / `☑`, `- [ ]`) ile başlayan satırlar işaretlenebilir; "Liste yap" düz satırları listeye çevirir, var olan işaretleri korur. Bağlantılar tıklanır olur. Uzun notlar kısaltılır ("Tümünü göster"), işaretliler gizlenebilir.
- **İşaretleme:** tek satırı değiştirir ve satırın hâlâ aynı metinle aynı yerde olduğunu doğrular (`setLineChecked`); iki kişi farklı satırları işaretlerse çakışmaz. Arayüz iyimser günceller.
- **Düzenleme:** düzenleyici, notun açıldığı andaki sürümünü (`updated_at`) taşır. Metne dokunulmadıkça başkalarının değişikliklerini izler; dokunulduysa ve not bu arada değiştiyse kayıt reddedilir (başkasının işaretini sessizce geri almamak için).
- **Yetki:** grubun her üyesi not ekler, düzenler, işaretler, sabitler. Silme yazan kişiye, listeyi kurana ve grup yöneticilerine açık (`canDeleteNote`). Silinen not gizlenir, silen kişi 10 dakika içinde "Geri al" ile geri getirir.
- **Olay kaydı:** yeni not `board.note_added` olarak grup akışına düşer; düzenleme ve işaretleme akışı kalabalık etmesin diye kaydedilmez.

## 6.3 Dışa aktarma

Hem kişisel hem ortak listeler "Dışa aktar" menüsünden indirilebilir (`src/modules/exports/`). Sorgular listeyi tek bir `ExportDoc` hâline getirir, yazıcılar saf fonksiyonlardır (birim testli).

- **Excel (.xlsx):** tek sayfalık, kalın başlık satırı sabitlenmiş, sayılar sayı olarak; `fflate` ile birkaç XML dosyası sıkıştırılarak üretilir (ağır bir Excel kütüphanesi yok).
- **CSV:** RFC 4180, Excel Türkçe harfleri doğru okusun diye BOM'lu. `=`, `+`, `-`, `@` ile başlayan hücrelerin başına `'` eklenir (tablo programları onları formül olarak çalıştırmasın).
- **Düz metin:** kişisel listede numaralı, ortak listede tur tur.
- **PDF:** yazdırma sayfası (`/lists/<id>/print`, `/challenges/<id>/print`); tarayıcının "PDF olarak kaydet"i kapakları ve Türkçe harfleri bir PDF kütüphanesi ve gömülü yazı tipi olmadan korur. Menüden açılınca yazdırma penceresi kendiliğinden gelir; ekran temasından bağımsız açık renkle basılır.
- **Erişim:** kişisel liste, sayfasını görebilen herkese iner (sahibi; herkese açıksa linki olan herkes); ortak liste yalnızca grubun üyelerine. İndirmeler önbelleğe alınmaz, arama motorlarına kapalı.
- **Sütunlar:** Başlık (öne geçen ad), Türkçe adı, Özgün yazımı (yalnız Latin dışı alfabelerde), Sezon; ortak listelerde ayrıca tur, durum, ekleyen, eklenme tarihi, ortalama puan ve indirenin kendi durumu ile puanı.
- **Tüm veriler** ("Hesabım" → "Verilerimi indir", `/account/export`): tek bir ZIP. İçinde her liste ayrı bir sayfada olan bir Excel çalışma kitabı (içindekiler, notlar ve pano sayfalarıyla), liste liste CSV ve metin dosyaları, panolar ve kişinin ögelere yazdığı notlar (yalnız kendine görünenler dahil) metin olarak ve hepsinin JSON kopyası (`veriler.json`). Kapsam: kişisel listeler, üyesi olunan gruplardaki ortak listeler ve panolar, kişinin kendi notları. Arşiv saf bir fonksiyonla kurulur (`exports/archive.ts`), veriyi `exports/account.ts` toplar.

## 6.4 Kişiler ve profiller

Arkadaş listesi yok: kişiler birbirini paylaştıkları gruplardan tanır (`src/modules/people`). **Kişiler** sayfası (`/people`) gruplarında birlikte olduğun herkesi gösterir: ortak gruplar, birlikte katıldığınız ortak liste sayısı, son hareket; sayfanın içinde aranır. Kişi adları ve avatarları (liste başlığındaki katılımcılar, grup üyeleri, kartlar, öge sayfası, olay akışı, site yönetimi) profile bağlanır (`PersonLink`).

- **Kim görür:** aynı gruptaki herkes, kişinin kendisi ve site yöneticisi (`canViewProfile`, birim testli). Ortak grubu olmayan biri için profil "bulunamadı" der; kişinin var olduğu bile anlaşılmaz.
- **Ne görünür:** yalnızca izleyenin üyesi olduğu gruplarda olanlar (site yöneticisi: hepsi). Kişinin bütün hareketleri olay kaydından, ay ay: türüne göre (Ekledi, Bitirdi, Puan verdi, Not yazdı, Diğer; `activityKind`) süzülür ve aranır, son 500 hareket. Ayrıca şu an devam ettikleri, bu yıl bitirdiklerinin türlere göre sayısı ve ortalama puanı, izleyene açık kişisel listeleri ("Kişilerim" ve herkese açık; site yöneticisi ortak grubu yoksa yalnız herkese açık olanları görür). Gizli listeler, kişisel notlar ve ortak olmayan gruplardaki hiçbir şey görünmez.
- **Yeni bir şey açılmıyor:** profildeki her bilgi o grupların kendi sayfalarında zaten görünüyor; profil onları bir araya getirir. Kendi profilin başkalarının gördüğü haliyle açılır ("Profilim", Hesabım'da ve Kişiler'de).
- **Profil fotoğrafı:** Hesabım'dan yüklenir. Tarayıcı fotoğrafın ortasını kare kesip 256 piksele çizer (WebP, yazamazsa JPEG; dosyadaki konum gibi bilgiler düşer), önce gösterir, "Kaydet"te gönderir. Sunucu boyutu ve baytlardan türünü doğrular (`imageTypeOf`: WebP, JPEG, PNG; SVG ve başkası değil) ve `avatars`'a yazar. `/api/avatars/<kişi>?v=<sürüm>` fotoğrafı profili görebilene verir (`canViewProfile`), başkasına 404, oturumsuza 401; adres her yüklemede değiştiği için yanıt `immutable` önbelleklenir. `Avatar` sürümü (`users.avatar_version`) alır ve baş harflerin üstüne resmi koyar; resim gelmezse baş harfler görünür. Avatar gösteren her sorgu sürümü adla birlikte seçer, ayrı istek yok. "Kaldır" satırı siler. "Verilerimi indir" fotoğrafı ayrı bir dosya olarak koyar.

## 6.5 Bildirimler

Başlıktaki zil, kişinin bildirimlerini gösterir (`src/modules/notifications`). Bildirimler olay kaydının (`activities`) kişiye göre okunuşudur: kişi başına kopya tutulmaz, yalnızca neyin okunduğu saklanır (`notification_state.read_before`, `notification_reads`; bkz. [DATA_MODEL.md](DATA_MODEL.md)).

- **Kimin için:** kişinin üyesi olduğu gruplarda ve katıldığı ortak listelerde, katıldığı andan sonra başkalarının (ya da uygulamanın kendisinin: otomatik tamamlama, havuzdan seçim, yeni tur) yaptıkları. Kendi yaptıkları bildirim olmaz; uygulamanın kişinin kendi değişikliği yüzünden yaptıkları da (otomatik tamamlama, havuzdan çıkma; olayda `by`). Ayar, durum akışı ve rol gibi kayıtlar ile "Sırada", "İzliyorum" işaretleri gürültü olmasın diye dışarıda (`isNotifiable`, birim testli). Kişiye yapılan öneri "sana önerdi" diye yazılır.
- **Zil:** okunmamışların sayısı kırmızı bir rozette (9'dan fazlası "9+"). Açılınca son 30 bildirim, kim yaptıysa onun avatarıyla; okunmamışlar renkli ve noktalı. Bildirime tıklamak onu okundu yapar ve ögeye (yoksa listeye, gruba) götürür; noktaya tıklamak yalnızca okundu yapar; "Tümünü okundu yap" hepsini. Daha eskileri "Daha eskiler" getirir.
- **Tazelik:** sayfa iskeleti statik kalsın diye zil sunucuya ayrıca sorar (`/api/notifications`): sayfa açılınca, sekme görünürken dakikada bir, sekmeye dönülünce ve zil açılınca. Sayaç son 200 olaya bakar; ötesi zaten "9+".
- **Telefonda:** panel zilin değil başlık satırının sağ kenarına göre açılır, ekrandan taşmaz. Panelin altındaki "Telefon bildirimleri" zildekilerin telefona da gelmesini açan ayara götürür (§6.13).

## 6.6 Aç-kapa bölümler ve uzun listeler

Sayfaların bölümleri katlanır (`components/fold.tsx`, `Fold`): başlığa tıklamak bölümü açar ya da kapatır, bölümün düğmesi (ör. "Kura çek", "Not ekle") başlığın yanında kalır.

- **Varsayılanlar:** şu an olan açık gelir: bu tur, ortak havuz, bekleyen tur dışı ögeler, "Önerildi" ve "Kabul Edildi", öneriler, planın bu turu ve bir sonraki turu, pano, ana sayfada zamanı geçenler, devam edenler ve cevap bekleyenler. Bitmiş ya da henüz gelmemiş olan kapalı gelir: "Tamamlandı", "Reddedildi" ve elenenler, bitenler, geçmiş turlar, sıradaki turlar ve planın sonraki turları, ana sayfada "Sıradakiler" ve tur dışı, grubun arşivi.
- **Hatırlama:** kişinin bir bölüm türü için son seçimi tarayıcıda kalır (`remember`; ör. "Tamamlandı"yı açık bırakan, her listede açık görür). Depolama kapalıysa seçim yalnız o sayfada geçerlidir.
- **Uzun listeler** ilk birkaçını gösterir, gerisi "Daha fazla göster" ile gelir (`ShowMore`): kart ızgaraları altı, olay kayıtları ve profilin geçmişi beş, kişisel listeler elli öge (elle sıralamada hepsi, çünkü sürüklemek hepsini ister), Kişiler yirmi, site yönetiminin listeleri on.
- **Arama ile:** arama ya da tür filtresi açıkken uzun listeler eşleşen her şeyi gösterir; içinde eşleşen olan kapalı bölüm kendiliğinden açılır, arama silinince eski haline döner; eşleşeni olmayan bölüm gizlenir.

## 6.7 Açılır menüler

Üç nokta, "Dışa aktar" ve "Yönet" gibi menüler tek bir bileşendir (`components/menu.tsx`, `Menu`): tarayıcının kendi `<details>` ögesi, paneli tetikleyicisinden sola doğru açılır (bu yüzden menüler satırın sonunda durur). Menünün kendi durumu yoktur; davranış sayfa düzenine bir kez konan `MenuBehavior`'da toplanır ve bütün menüler için geçerlidir:

- Başka bir yere tıklamak ya da klavyeyle menünün dışına çıkmak menüyü kapatır; Esc kapatıp odağı tetikleyiciye geri verir.
- Bir menü açılınca açık olan diğeri kapanır: sayfada aynı anda tek menü açık olur.
- Bir seçeneğe (bağlantı ya da düğme) tıklamak menüyü kapatır; sayfa `<Activity>` ile canlı kaldığı için geri dönüldüğünde menü açık kalmaz.

Düz `<details>` (spoiler, kişisel listenin "Liste ayarları" bölümü) menü değildir ve kendiliğinden kapanmaz. Bildirim paneli React durumuyla çalışır ve aynı kuralları kendi içinde uygular.

## 6.8 İzledim, okudum: bitirdiklerin

Kişisel listelerde her ögenin satırında "İzledim" (kitapta "Okudum", podcast'te, albümde ve şarkıda "Dinledim") var; liste Goodreads'teki raf gibi çalışır: izlediğini silmek zorunda değilsin.

- **İşaret kişinin, liste değil:** "İzledim" kişinin günlüğüne bir satır yazar (§6.11); işaret, ögenin günlükte satırı olmasıdır. Aynı öge kişinin hangi listesindeyse orada da işaretli görünür; öge listeden çıksa da işaret kalır. Düğme en son günü gösterir. Pencerede gün değiştirilirse son satırın günü değişir; "Yeniden izledim" seçilirse yeni bir satır eklenir.
- **Pencere:** düğme bir pencere açar (`Modal`, tarayıcının kendi `<dialog>` ögesi): gün (bugün gelir), "Listeden çıkar" ve "Bu liste için seçimimi hatırla". Hatırlanan seçim listede durur (`lists.remove_when_finished`: çıkar, bırak ya da hatırlanmıyor); bir dahaki sefere kutu ona göre işaretli gelir ama pencere yine açılır, kendiliğinden hiçbir şey olmaz. "Hatırla" boş bırakılırsa liste eski seçimi unutur. Kural saf fonksiyonlarda (`lists/finishes.ts`: `finishDefaults`, `rememberedChoice`).
- **Geri al:** bildirimdeki "Geri al" her şeyi eski haline koyar: günlüğü (eklenen satır gider, günü değişen satır eski gününe döner), listeden çıktıysa ögeyi yeriyle ve notuyla, listenin hatırladığı seçimi. İşaretli ögenin düğmesi günü gösterir; tıklayınca aynı pencere günü değiştirmeyi, "Yeniden izledim"i ve "İşareti kaldır"ı sunar. "İşareti kaldır" ögenin bütün günlük satırlarını siler ve kaç satır gittiğini söyler; "Geri al" hepsini geri koyar.
- **Ortak listelerle birlikte:** ortak listeler kendi ilerlemesini tutar (`entry_progress`); kişisel listedeki bir öge kişinin gruplarındaki bir ortak listede bitmişse satırı bunu gösterir ve o listedeki kartına götürür (`itemFinish`: kişinin kendi işareti önce gelir, çünkü onu değiştirebilir).
- **Profilde "Bitirdiklerin":** ortak listelerde bitirdikleri ve kişisel listelerde işaretledikleri tek rafta, öge başına bir satır ve en son bitirme günüyle, yeniden eskiye (`loadFinishedShelf`, `latestFinishes`); türe göre süzülür ve aranır. "Bu yıl … bitirdi" satırı da bu raftan sayılır.
- **Kim görür:** kişi hepsini görür. Başkası, ortak listelerden yalnız kendi de üye olduğu gruplardakini (site yöneticisi hepsini), günlük satırlarından yalnız `entryIsVisible`'ın izin verdiklerini görür: bir listede işaretlenen satır o listeyi izler (liste şu an izleyene açıksa görünür), listesiz satır kendi "Yalnız ben göreyim" seçimini. Gizli bir listede yapılan işaret yalnız kişiye görünür, site yöneticisine de. Listenin ziyaretçileri sahibinin işaretlerini görmez.
- **Verilerimi indir:** arşivde `bitirdiklerim.csv` ve çalışma kitabında "Bitirdiklerim" sayfası var.

## 6.9 Bana bir şey seç

Kişisel listelerden rastgele bir öneri: listenin sayfasında (sahibine) ve Listelerim'de "Bana bir şey seç" düğmesi. Tür filtresi açıksa düğme ona göre konuşur ("Bana bir dizi seç") ve yalnız o türden seçer.

- **Neyin içinden:** bitirilmemiş ögeler (kişisel işaretler ve ortak listelerde bitirilenler dışarıda, §6.8). Liste sayfasında o an görünenler, yani arama ve tür filtresine uyanlar (seçim tarayıcıda yapılır). Listelerim'de arşivde olmayan bütün listeler (`/api/lists/pick?type=`, `pickCandidates`): sunucu rastgele en çok 24 aday yollar, her katalog ögesi bir kez; pencere bunların içinden çeker ve "Bir daha çevir" aynı adaylardan yeniden çeker.
- **Gösteri:** kapaklar bir çark gibi döner (hızlı başlar, iki saniyede yavaşlayarak durur), seçilen kapak büyüyerek gelir, çevresine türün emojileri saçılır ve bir cümle çıkar ("Evren bugün bunu izlemeni istedi.", "Written in the stars. ✨"). Cümleler `lists/random-pick.ts`'te (40 tane, Türkçe ve İngilizce karışık); fiiller türe göre çekimlenir (izlemeni, okumanı, dinlemeni). Aynı cümle ve aynı öge arka arkaya gelmez; tek aday varsa "Rakipsiz kazandı."
- **Hareket azaltılmışsa** (`prefers-reduced-motion`) çark ve konfeti yok, seçim hemen görünür.
- **Sonra:** "Listede göster" ögeye götürür ve yakar; "Kaynakta aç" kaynağına. Albüm ve şarkıda onun yerine "Dinle: Apple Music · Spotify · YouTube Music" çıkar (§5). Seçecek bir şey yoksa pencere bunu söyler: hiç öge yok ya da hepsi bitmiş.

## 6.10 Listeme ekle

Kişisel listeye ekleme yalnız listenin kendi sayfasında değil, bir ögenin göründüğü her yerde var: ortak listelerin kartları (turdakiler, havuz, tur dışı, ana sayfa; kartın sağ üstündeki simge), ögenin sayfası (başlığın yanında) ve başkasının herkese açık listesi (oturum açmış ziyaretçiye). Kişinin kendi listesinde ögenin ⋯ menüsünde "Başka listeme ekle" olarak çıkar, o liste dışarıda kalır.

- **Hangi listeler:** kişinin arşivde olmayan listeleri, Listelerim'in sırasıyla (`listAddTargets`, `addTargetsOf`). Arşivdekiler, liste sayısı arttıkça menüyü şişirmesin diye çıkmaz; çok liste menünün içinde kayar. Hiç liste yoksa ya da hepsi arşivdeyse menü bunu söyler (`noTargetsNote`); arşivdekiler için Listelerim'e götürür. Ögeyi zaten tutan liste "Ekli" yazar ve ögenin oradaki yerine götürür.
- **Ne zaman sorulur:** menü açılınca (`/api/lists/targets?media=<id>`); fareyle üstüne gelince ya da odaklanınca önceden. Her açılış taze, sayfalar menünün listelerini yüklemez.
- **Listende işareti:** öge kişinin arşiv dışındaki bir listesindeyse menünün simgesi onay işaretli ve renkli olur (`ListCheck`); üstüne gelince hangi listelerde olduğunu söyler (`holdingNote`: "“İzlenecekler” listende", "“A” ve “B” listelerinde", üçten fazlasında "“A”, “B” ve 2 başka listende"). Öge sayfasındaki düğme "Listende" yazar. Sayfa bunu kendi sorgusuyla yükler: kartlar `loadEntryCards`'ta, ziyaretçi satırları `getListPage`'de, öge sayfası `getEntryPage`'de bütün ögeler için tek sorgu (`loadListsHolding`). Menüden ekleme, "Yeni liste" ve "Geri al" `refresh()` çağırdığı için işaret hemen güncellenir.
- **Ekleme:** katalog ögesi listenin sonuna girer (`addToMyListAction` → `addListItem`): listenin sahibi olmak şart, öge sınırı ve aynı ögenin ikinci kez girmemesi aynen geçerli. Bildirim "“Dune”, “İzlenecekler” listesine eklendi." der; "Geri al" ögeyi o listeden çıkarır. Ortak listede bitirilmiş bir öge kişisel listede de bitmiş görünür (§6.8).
- **Yeni liste:** menünün sonundaki "Yeni liste" menüde bir ad alanı açar; hiç liste yoksa alan hemen görünür. Enter ya da "Oluştur" gizli ve sırasız bir liste açar, ögeyi içine koyar ve menüyü kapatır (`createListWithItemAction` → `createListWithItem`, tek işlem). Liste menüde en üstte "Ekli" olarak görünür; ayarları listenin sayfasında değişir. Bildirim "“Dune”, yeni “Bakılacaklar” listesine eklendi." der; "Geri al" ögeyi çıkarır ve liste boş kaldıysa onu da siler (`undoNewList`). Alanın düğmeleri menüyü kapatmasın diye `data-menu-stay` içinde durur (`MenuBehavior`). Alan bir `<form>` değil, çünkü menü başka bir formun içinde olabilir.
- **Öner:** menünün en altında kişinin katıldığı aktif öneri kutuları (§3.10), ögenin türünü alanlar. Bağlantı kutunun ekleme panelini ögeyle açar; kişi orada seçilir.

## 6.11 Günlük

Letterboxd'daki günlük gibi: kişinin bitirdiği her şey gün gün (`/diary`, menüde "Günlük"; `src/modules/diary`). Bir satır bir izlemedir: aynı filmi iki kez izlemek iki satırdır.

- **Satır:** `diary_entries`: kişi, katalog ögesi, gün, isteğe bağlı puan (1–10), "Yeniden" (rewatch), not, işaretlendiği liste ve listesiz satır için "Yalnız ben göreyim". Kişisel listedeki "İzledim" de buraya yazar (§6.8); eski `media_finishes` satırlarını 0012 migration'ı buraya kopyaladı (görünürlük aynı kalır) (o tablo artık okunmuyor, sonra kaldırılacak).
- **Ekleme:** sayfadaki "Günlüğe ekle" formu (sepet ve `MediaPicker`, elle öge dahil), hiçbir listede olmayan bir şey için. Gün bugün gelir; puan ve not yalnız tek öge seçiliyken yazılır. Ögenin günlükte daha eski bir satırı varsa yeni satır kendiliğinden "Yeniden" sayılır (`isRewatch`).
- **Sayfa:** ortak listelerde bitirilenler de günlükte görünür (o listeye götürür, değiştirmek orada). Satırlar aylara göre katlanır (en yeni ay açık), aranır ve türe göre süzülür. Kişinin kendi satırlarında "⋯" menüsü: "Düzenle" (gün, puan, not, "Yeniden", listesizse görünürlük) ve "Sil" ("Geri al" ile).
- **Profilde "Günlüğü":** profil günlüğü de gösterir; kim neyi görür §6.8'deki kurala uyar.
- **Verilerimi indir:** arşivde `gunlugum.csv` ve çalışma kitabında "Günlüğüm" sayfası, her izleme ayrı satır.

## 6.12 Yıl özeti

Günlükten bir yılın özeti (`/people/<id>/year/<yıl>`; günlük sayfasından "2026 özetin", profilden "2026 özeti"). Hesap saf fonksiyonlarda (`diary/year.ts`: `yearSummary`, `watchesIn`), birim testli.

- **Ne sayılır:** profilin izleyene gösterdiği günlük satırları (§6.8'deki kural): kişi kendi sayfasında hepsini, başkası yalnız görebildiklerini sayar. Aynı öge aynı gün bir kez sayılır (kişisel listede "İzledim" ile ortak listede bitirme aynı günse tek kayıt; puanlı satır, sonra günlüğün satırı kalır).
- **Sayfa:** kayıt, farklı öge, yeniden ve ortalama puan; aylara göre sütunlar (en yoğun ayın sayısı üstünde, diğerleri üstüne gelince; ekran okuyucu her ayı okur), türlere göre çubuklar, en yüksek puanlı beş öge (öge başına en iyi puanı), en az iki farklı ögesi olan isimler (yönetmen, yazar, sanatçı), yılın ilk ve son kaydı. Grafik rengi `--chart`: amberin bir ton koyusu, kartın üstünde 3:1 kontrastı tutsun diye. Başka yıllar varsa üstte yıl bağlantıları.
- **Görsel:** "Görsel olarak indir" sayfanın sayılarını 1080×1350 bir PNG olarak verir (`year/[year]/image`, `next/og`). Yalnız yazı ve sütunlar var; kapak ya da emoji çekilmez, dışarıya istek gitmez. Görseli indiren, sayfada gördüğünü alır.
- **Erişim:** profil gibi: ortak grubu olmayan için yok (404); 2000'den önceki ya da gelecekteki yıl da yok.

## 6.13 Telefon bildirimleri

Zildeki bildirimler ve günlük bir hatırlatma, Claquette kapalıyken de telefona ya da bilgisayara gelir (Web Push; `src/modules/push`). Hesabım'daki "Telefon bildirimleri"nden cihaz cihaz açılır.

- **Uygulama olarak:** `app/manifest.ts` Claquette'i ana ekrana eklenebilir bir uygulama yapar (simgeler `public/icons` ve `app/apple-icon.png`; hepsi `icon.svg`'den çizildi). `public/sw.js` yalnız bildirimleri gösterir ve dokununca sayfasını açar; `fetch` dinleyicisi yok, sayfalar hep ağdan gelir. iPhone ve iPad'de Safari bildirimleri yalnız ana ekrana eklenen uygulamaya gönderir; ayar bunu söyler.
- **Açmak:** tarayıcı izin verince tarayıcının bildirim servisinden bir adres alınır ve oturuma bağlı saklanır (`push_subscriptions`, bkz. [DATA_MODEL.md](DATA_MODEL.md)). Sunucu yalnız bilinen servislere gönderir (`isPushEndpoint`: Google, Mozilla, Apple, Microsoft); başka bir adrese istek atmaz. İletiler `web-push` ile o tarayıcı için şifrelenir, VAPID anahtarlarıyla imzalanır.
- **Zildekiler:** `logActivity` her olayı yazınca, cevap gönderildikten sonra (`after`) zilin kuralıyla (`isNotifiable`, kim üye, kim katılımcı) kimin telefonuna gideceğini hesaplar. Geri alınan bir işlemin olayı bulunamaz, gitmez. Başlık listenin (ya da grubun) adı, metin zildeki cümle. Bir listenin bildirimleri aynı etiketi taşır: telefonda tek bildirim kalır ve kaç tane geldiğini söyler.
- **Günlük hatırlatma:** Vercel Cron her sabah (06:00 UTC, Türkiye'de 09:00) `/api/cron/reminders`'ı çağırır (`CRON_SECRET` ile). Ana sayfanın okuduğu işlerden "öneri sırası sende", "bir öneri cevabını bekliyor" ve bitmesine iki gün kalan turdaki bitirilmemiş ögeler tek bildirimde toplanır (`push/reminder.ts`, birim testli). Yalnız yeni bir şey varsa gider: aynı işten ikinci kez, ancak süresi azalınca (iki gün kala, son gün) söz edilir. Aynı gün ikinci çalışma bir şey göndermez.
- **Ayarlar ve gizlilik:** zildekiler ve hatırlatma ayrı ayrı kapatılır (`push_settings`); cihazlar adıyla listelenir ve kaldırılır; çıkış yapınca o cihazın satırı silinir. Anahtarlar yoksa (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) ayar "bu sunucuda henüz açılmadı" der ve hiçbir şey gönderilmez. Hakkında sayfası veri akışını anlatır.

## 6.14 İçe aktarma

Letterboxd ve Goodreads'teki geçmiş Claquette'e gelir (`/import`; Günlük'ten ve Hesabım'dan; `src/modules/imports`). Aktarma yalnız kişinin günlüğüne ve kişisel listelerine yazar; ortak listelere dokunmaz.

- **Dosya:** kişi sitenin dışa aktarma dosyasını seçer: Letterboxd'un ZIP'i (ya da içindeki CSV'ler), Goodreads'in `goodreads_library_export.csv`'si; en fazla 60 MB. Dosya tarayıcıda açılır (`archive.ts`, ZIP için `fflate`; `csv.ts` kendi CSV ayrıştırıcısı) ve yalnız gereken dosyalar okunur: Letterboxd'da `profile.csv`, `deleted/` ve `orphaned/` hiç açılmaz, Goodreads'te "Private Notes" okunmaz. Sunucuya yalnız yazılacaklar gider (başlık, yıl, yazar, ISBN, gün, puan, "Yeniden", inceleme, liste). Hakkında sayfası bu akışı anlatır.
- **Ne nereye:** Letterboxd'da `diary.csv`'nin her satırı günlüğe günüyle bir satırdır; `reviews.csv`'deki inceleme aynı izlemenin notu olur (aynı satır, ya da aynı film ve gün). Günlükte hiç izlemesi olmayan `watched.csv` filmi tarihsiz bir satırdır (`ratings.csv`'deki puanıyla). İzleme listesi, beğenilenler ve `lists/` altındaki listeler, kişi seçerse gizli ve sırasız kişisel listeler olur ("İzleme listem (Letterboxd)"); listedeki notlar korunur, sıra dosyadaki gibidir. Goodreads'te "read" rafındaki her kitap günlüğe gider (Date Read varsa günüyle; Read Count birden fazlaysa "Yeniden"), diğer raflar listelere. Puanlar 1–10'a çevrilir: Letterboxd yıldızı ×2, Goodreads 1–5 ×2. Kişi isterse eklenen satırlar "Yalnız ben göreyim" olur.
- **Tarihsiz satır:** `diary_entries.watched_on` boş olabilir (bitirildiği bilinir, günü bilinmez). Günlükte en sonda "Tarihsiz" grubunda durur; yıl özeti onu saymaz, "son bitirme" sıralaması onu en sona koyar; düzenleme formu günü yalnız günlü satırda zorunlu tutar.
- **Eşleştirme** (`match.ts`, seçim kuralları `pick.ts`, birim testli): önce katalogda (film adı ve yılı; kitap ISBN, sonra ad ve yazar), sonra kaynakta aranır. Film TMDB'de yılıyla, bulunamazsa yılsız; kitap Google Books'ta ve Open Library'de ISBN ile, sonra ad ve yazarla. Open Library'ye saniyede bir istek gider. Emin olunmayanlar (birden fazla yakın aday) ve bulunamayanlar kişiye gösterilir: adaylardan birini seçer, kendisi arar ya da atlar.
- **Hatırlama:** her başlığın neye çıktığı kişi başına saklanır (`import_matches`). Aynı dosya ikinci kez yüklenince kaynaklara gidilmez; yalnız bulunamayanlar bir günden eskiyse yeniden aranır. Kişinin kendi seçimini otomatik arama ezmez.
- **Birleştirme, kaynak esas:** önizleme (`previewTitles`, hiçbir şey yazmaz) kaç satırın ekleneceğini ve hangi satırın neyinin değişeceğini gösterir ("gün 3.3.2024 → 1.3.2024", "puan 3 → 4 yıldız"). Kaynaktaki izleme günlükteki satırla eşlenir (`planTitle`, birim testli): önce aynı aktarım anahtarı (önceki bir aktarımın yazdığı satır), sonra aynı gün, sonra yedi gün içindeki en yakın Claquette satırı. Eşlenen satırda çakışan her bilgi (gün, puan, not, "Yeniden") kaynaktaki olur; eşlenmeyen izleme yeni satırdır. Tarihsiz izleme, ögenin günlükte satırı varsa yeni satır açmaz, puanını ve notunu en son satıra verir.
- **Yazma ve yarıda kalma:** bir aktarım `imports`'ta bir kayıttır; başlıklar 20'şerlik partilerle yazılır. Her satır ve liste aktarım anahtarını taşır (`import_key`, kişi başına tekil): aynı dosyayı yeniden yüklemek çoğaltmaz, sayfa kapanırsa aynı dosya kaldığı yerden sürer (yarım aktarım yeniden kullanılır). Hiçbir şey yazmayan aktarım (aynı dosya, yeni bir şey yok) bitince silinir; geçmişte görünmez, geri alınacak bir şeyi yoktur.
- **Geri al:** "Önceki aktarımlar"da her aktarımın "Geri al"ı var: eklediği satırları ve açtığı listeleri siler, değiştirdiği satırları önceki hâline döndürür (`imports.changes`; satırı sonradan başka bir aktarım değiştirdiyse ona dokunmaz).
- **Sınır:** kişisel bir liste en fazla 5000 öge tutar (`MAX_LIST_ITEMS`): bütün bir izleme listesi sığar, sürükle-bırakın sıralama isteği Server Action'ın gövde sınırını aşmaz. Günlükte sınır yok.

## 7. Kimlik doğrulama ve güvenlik

- **Better Auth**: kullanıcı adı ya da e-posta ile giriş, en az 8 karakterlik şifre, 30 gün geçerli ve kullandıkça uzayan oturum. Oturum 5 dakikalık imzalı çerez önbelleğiyle okunuyor; çoğu istekte veritabanına gidilmiyor.
- **Kayıt kodu**: `REGISTRATION_CODE` doluysa kayıt formu kodu ister. Kayıt yalnızca bu kontrolü yapan Server Action üzerinden mümkün; Better Auth'un doğrudan HTTP kayıt uç noktası kapalı (`disabledPaths`), yani kod atlanamıyor.
- **Kaba kuvvete karşı**: giriş tarayıcıdan `/api/auth` üzerinden yapılıyor ve IP başına 10 saniyede 3 deneme ile sınırlı. Limit sayaçları veritabanında; serverless'ta her örnek kendi belleğini tuttuğu için bellek içi limit işe yaramazdı. PIN yerine şifre seçilmesinin sebebi bu: uygulama internete açık ve 4 haneli bir PIN günler içinde denenebilir.
- **Yetkilendirme**: rol sistemi bilerek küçük (`owner / admin / member`); yalnızca grup ve liste ayarlarını, üye yönetimini, ortak listeyi duraklatma ve arşivlemeyi ve davet kodunu yenilemeyi sınırlıyor. Diğer her şey grup üyeliğine bağlı ve her okuma ve yazmada sunucuda kontrol ediliyor. Kişisel listeyi yalnızca sahibi değiştirebilir.
- **Girdi doğrulama**: tüm form girdileri Zod'dan geçiyor. Rota parametreleri UUID değilse sayfa 404 dönüyor (Postgres'e hatalı UUID gitmiyor). Yönlendirme parametresi (`next`) yalnızca site içi göreli yolları kabul ediyor (açık yönlendirme yok).
- **Davet**: bağlantıyı açmak gruba katmaz, "Gruba katıl" butonu katar. Next.js bağlantıları önceden yüklediği (prefetch) için GET isteğinde yan etki olmamalı.
- **Giriş sonrası tam yükleme**: başarılı girişten sonra sayfa `router.replace` ile değil tam yüklemeyle açılır; oturum yokken önceden yüklenmiş bağlantılar (ör. logonun "/" bağlantısı) istemci önbelleğinde hâlâ giriş sayfasına yönlendirmeyi tutuyor.

### 7.1 Ayarlar ve site yöneticisi

- **Liste ayarları** (`/challenges/<id>/settings`, listeyi kuran ve grup yöneticileri): kayıt formuyla aynı form. Değişiklikler saf bir planlayıcıdan geçer (`challenges/domain/settings.ts`, birim testli); her alan için seviye *serbest*, *onaylı* ya da *kapalı*dır. Temel kural: ayar değişikliği hiçbir ögeyi silmez ya da taşımaz.
  - Serbest: başlık, açıklama, tür ekleme, bitişi uzatma, sınırı yükseltme ya da kaldırma, katılımcı ekleme.
  - Onaylı (sonuçları gösterilir, "Onayla ve kaydet" ister): sınırı düşürme (üstündeki turlar olduğu gibi kalır, yeni öge almaz), ögesi olan bir türü çıkarma (ögeler kalır), bitişi öne çekme (sonraki boş turlar silinir, son tur yeni tarihte biter), katılımcı çıkarma (ögeleri ve işaretleri kalır; geri kalan herkesin bitirdiği ögeler tamamlanır).
  - Kapalı: listede öge varken sıklık, başlangıç, öneri kuralı ve durum akışı (turların ve ögelerin anlamı bunlara bağlı); dolu bir turdan önceye bitiş tarihi. Boş listede bunlar serbesttir, turlar yeni ayarla yeniden kurulur.
  - Kurala özgü sonuçları kural kendisi anlatır (`describeConfigChange`, ör. "Birlikte belirliyoruz"un tur başına öge sınırı); anlatmayan kuralda ayar değişikliği serbesttir ve bundan sonrası için geçerlidir.
  - Planlama ve uygulama aynı işlemde, liste satırı kilitlenerek yapılır (eklemenin aldığı kilit). Onay, gösterilen sonuçların parmak izini taşır; arada sonuç değişirse (biri öge eklediyse) yeniden sorulur.
- **Grup ayarları** (`/groups/<id>/settings`, grup yöneticileri): ad, açıklama, üyeyi yönetici yapma ya da yöneticiliğini alma, gruptan çıkarma (`canManageMember`: kurucuya ve kişinin kendisine dokunulmaz). Çıkarılan üye listelerden de ayrılır; eklediği, yazdığı ve işaretlediği kalır.
- **Site yöneticisi**: `SITE_ADMINS` ortam değişkenindeki kullanıcı adları. Arayüzden verilemez. `getMembership` site yöneticisine her grupta kurucunun yetkisini verir (üye olmasa da), sayfalar bunu bir notla belirtir; "üye mi" soruları için `findMembership` kullanılır. `/admin` bütün grupları ve kullanıcıları listeler, unutulan şifreye geçici şifre üretir (oturumları kapatır; Better Auth'un şifre hash'iyle). Gizli kişisel listeler ve kişisel notlar bu yetkinin dışında. Hakkında sayfası bunu açıkça söyler.

## 8. Next.js 16'ya özgü kararlar

- **Cache Components + Partial Prefetching açık.** Bunlar yeni projelerde varsayılan ve bir sonraki ana sürümde zorunlu olacak. Her sayfanın statik bir iskeleti ön-render ediliyor; oturuma ya da veritabanına bağlı kısım `<Suspense>` içinde akıyor. Bu yüzden her sayfa aynı kalıbı izliyor: dış bileşen yalnızca `<Suspense fallback={…}>`, içerideki async bileşen `requireUser()` ve sorguları çağırıyor. Kullanıcıya özel hiçbir veri sunucuda önbelleğe alınmıyor; mutasyonlardan sonra `refresh()` çağrılıyor.
- **Ziyaret edilen sayfalar canlı kalıyor.** Next.js son 3 rotayı React `<Activity>` ile gizli tutuyor (form içerikleri ve kaydırma konumu korunuyor). İki sonucu var:
  - Aynı formun iki kopyası aynı anda DOM'da olabilir. Bu yüzden etiket/alan kimlikleri `useFieldId()` ile örneğe özel üretiliyor.
  - Gönderilmiş bir "oluştur" formu geri dönüldüğünde eski değerleriyle (ya da yazılmış şifreyle) görünmesin diye bu formlar `FreshAfterSubmit` ile sarılı. Gönderimden sonra gizlenince sıfırlanıyorlar; yarım bırakılmış taslaklar ise korunuyor.
  - Aynı sayfa farklı bir parametreyle açıldığında (ör. ekleme formu `?round=1` ile, sonra parametresiz) bileşen yeniden kullanılır; bu yüzden ekleme formu bu parametrelerden üretilen bir `key` ile her seferinde taze başlıyor. Anahtar veriden değil bağlantıdan üretiliyor: kısmen başarılı bir ekleme sayfayı yenilediğinde form, sepeti ve hata mesajı korunuyor. Açık bırakılan bir katlanır bölüm de geri dönüldüğünde açık kalıyor.
- **`middleware` → `proxy`**: Next.js 16'daki yeni adıyla `src/proxy.ts`.

## 9. Test

- **Birim testleri** (`npm test`, 402 test): tur hesabı (ay sonu, artık yıl, saat dilimi, sınır günleri), planlama (görünen turlar, tur adları, geçmiş/gelecek, öneri kabul ve durum kuralları), dört kuralın atama ve limit mantığı, havuz seçimi, akış yetki kuralları, silme yetkisi, takip (turun zamanı, ait olduğu kişiler, tamamlanma ve yeniden açılma, zamanı geçti), "Bana atananlar" gruplaması ve kalan/geçen gün metinleri, kartta öneriye cevap (kime sorulduğu, hangi adımlara gittiği, planlı listenin önerisi, bildirim metni), adım anahtarı üretimi, olay metinleri, kişisel liste kuralları (görünürlük, sıralama isteği, öge sayısı metni; "Listeme ekle"nin listeleri, boş menünün metni, bildirimi, yeni listenin bildirimi ve listende işaretinin metni), ekleme formunun okunması (sepet, elle öge, hatalı seçim) ve "listede" eşleştirmesi, pano notlarının okunması (işaretli satırlar, "Liste yap", bağlantılar, silme yetkisi), dışa aktarma biçimleri (CSV tırnaklama ve formül koruması, düz metin, XLSX paketinin içeriği, çok sayfalı çalışma kitabı ve sayfa adları, dosya adı), tüm veriler arşivi, isim kuralı (özgün ad önde, Latin dışı alfabeler, TMDB'nin İngilizce adı, sezonlar), sıralama (tarih, başlık, yıl; eşitlikte listenin kendi sırası), TMDB kimlikleri (sezonlar dahil), ayar değişikliği planlayıcısı (serbest, onaylı ve kapalı değişiklikler, onay parmak izi), üye yönetimi kuralları, site yöneticisi listesi ve geçici şifre, aramada kişi eşleştirmesi (farklı yazımlar, başka alfabeler), baskıların toplanması, Open Library'nin Türkçe baskıları ve bir kişinin eserlerinin seçimi, başka turlara ekleme (kuralın istenen turda sorulması, havuz turunun yeri, kimin kimin adına ekleyebileceği, başlangıç durumu, ögelerin atamalara eşleşmesi), tur özeti, "kim bitirdi" seçenekleri ve bitirme gününün taşınması, ögenin yeri (turda, tur bekliyor, tur dışı) ve tur dışına alma yetkisi, pas geçme ("İzlemeyeceğim") ve kimsenin bitirmeyeceği tur dışı öge, havuz adayının kendiliğinden tur dışına çıkması, tur dışı ögede "kim bitirdi" seçenekleri, ana sayfanın tur dışı grubu ve olay metinleri, sayfa içi arama (harf katlama, kelimelerin hepsinin aranması, ögenin bütün adları, kişileri, yılı ve sezonu; birden çok tür tutan kartın tür filtresi), kişisel listede "İzledim" (pencerenin başlangıç seçimi ve hatırlama, bildirim metni, ögenin bitmiş görünmesi, rafta öge başına son bitirme, işaretin kime görüneceği), türlere göre sayım, "Verilerimi indir"de bitirdiklerin ve günlük, günlük (kaydın kime görüneceği, kendiliğinden "Yeniden" sayılma, aylara bölme, bildirim metinleri, "Geri al" kaydının doğrulanması, türlere göre sayım), yıl özeti (aynı gün aynı ögenin bir kez sayılması, aylar ve en yoğun ay, ortalama puan ve öge başına en iyi puan, en az iki ögesi olan isimler, yılın ilki ve sonuncusu, adresteki yılın doğrulanması), nerede izlenir (ülkenin seçimi: kayıtlı, bağlantıdan tahmin, Türkiye; kapsanan ülkeler ve Türkçe adları, TMDB cevabının türlere ayrılması, sıralanması ve tekrarların ayıklanması, güvenli bağlantı, hangi ögelerde olduğu), rastgele seçim (aralık, son seçimden kaçınma, çark, cümleler ve türe göre fiiller, düğme ve boş durum metinleri), müzik (Apple Music sonuçları ve ayrıntıları, kimlikler, büyük kapak, sansürlü kopyaların ayıklanması, dinleme bağlantıları, şarkı süresi, kare kapak tanıma), profilin kime açık olduğu ve hareketlerin türleri, bildirimler (hangi olayların bildirim olduğu, cümleleri, kişiye öneri, nereye götürdüğü, rozet), telefon bildirimleri (yalnız bilinen bildirim servislerine gönderme, tarayıcının aboneliğinin denetlenmesi, cihaz adları, VAPID adresi, zildeki cümlenin bildirime dönüşmesi, günlük hatırlatmanın neyi ne zaman söylediği: iki gün kala ve son gün, yalnız yeni olan, en acil önce, üçten fazlası sayılarak), içe aktarma (Letterboxd ZIP'inin ve Goodreads CSV'sinin okunması, tırnaklı ve çok satırlı CSV, incelemenin doğru izlemeye bağlanması, tarihsiz izlemeler, listeler ve notları, özel notların okunmaması; puan çevirisi; adayların seçimi ve emin olunamayanlar; kaynak esas birleştirme: aynı anahtar, aynı gün, yedi gün içinde en yakın satır, değişikliklerin cümleleri), turun bitmesine kalan gün, öneri kutusu (kuralın hedefleri, tursuz kuralların ayrımı, türün değişmemesi, sayfanın kişi kişi ve aşama aşama sıralanması, bildirimin yalnız iki kişiye gitmesi, durumu yalnız ikisinin değiştirmesi, cevabın olay metni).
- **Uçtan uca doğrulama** (geliştirme sırasında gerçek bir PostgreSQL, üretim derlemesi ve headless tarayıcıyla, 614 kontrol): kayıt kodu, davet, rotasyon, kabul, otomatik tamamlama, puan, notlar, kitap araması, havuz, süresiz tur, özel akış; planlı liste (başlamadan dört çeyreği planlama, dolu tur engeli, öneri ve kabul, taşıma, önerilere geri alma, geçmiş tura ekleme), takip (geçmiş turda kimin bitirdiği, "Zamanı geçti" ve bitirmeyenler, karttan tek dokunuşla işaretleme, herkes bitirince tamamlanma, işareti geri alınca yeniden açılma ve "Geri al", olay kaydı), "Bana atananlar" (zamanı geçen, süren ve sıradaki tur, kapatılmış turdaki seçim, ana sayfadan işaretleyince listeden çıkma), kartta öneriye cevap (ana sayfada "Reddet" ve "Kabul et", ikisinde de "Geri al", kabul edilenin "Bana atananlar"a geçmesi, liste kartında yalnızca önerinin sorulduğu kişiye çıkması, planlı listenin önerisinde turlar ve ilk boş turun seçili gelmesi, ana sayfadan tura alma), liste ayarları (sınırı kaldırıp ikinci öge, sınırı düşürürken onay ve ögelerin kalması, reddedilen bitiş tarihi, katılımcı çıkarınca tamamlanma), başka turlar ("Sırayla öneri" listesini geç açıp biten turları doldurma, öneren adına yazılma ve kim bitirdi, tur özeti, dolu turun reddi, sıradaki tura öneri ve alıcının cevabı, üyenin yalnızca kendi ögesini girebilmesi, yöneticinin şu anki ve sıradaki turda "Adına ekle" ile kabul edilmiş öge girmesi; serbest öneride geçmiş tur, alıcıya göre "kim bitirdi", "Kimin adına?" seçimi ve sıradaki tura öneri; havuz listesinde geçmiş turun seçimi, dolu turun kapanması ve sıradaki turun önceden doldurulması; planlı listede başkası adına öge), bitirme günü (işaretlenen gün, değiştirme, grup listesinde görünmesi, geçmiş turda turun son günü), grup ayarları (bilgiler, yöneticilik, üye çıkarma), site yöneticisi (gizli sayfa, gruba bakış notu, geçici şifre) ve şifre değiştirme, ana sayfa kartları; kişisel liste (sıralı liste, ekleme, klavyeyle sıralama ve kalıcılığı, not, gizli/herkese açık, oturumsuz görüntüleme, link önizlemesi ve görseli), iki köprü; çoklu seçim (sepet, × ile çıkarma, boş turlara sırayla yerleşme), listede olanın işaretlenmesi, eski bir sekmeden gelen tekrarın sunucuda reddedilmesi, ögeyi silme (yetki ve olay kaydı), kişisel listede çöp kutusu ve "Geri al"; sayfa içi ekleme paneli, eski ekleme adreslerinin yönlendirilmesi, Enter ile seçme, ekleme ve silme bildirimleri, yeni ögenin vurgulanması; pano (not ekleme, "Liste yap", işaretleme, düzenleme, çakışan düzenlemenin reddedilmesi, sabitleme, yetki, silme ve geri alma, grup panosu, olay kaydı); dışa aktarma (CSV, XLSX, TXT, yazdırma sayfası, gizli listenin başkalarına inmemesi, ortak listenin oturum istemesi); isimlerin "Özgün ad (Türkçe ad)" gösterimi; "İzlediklerim" senaryosu (dizi sezonlarının ayrı öge olarak ve geçmiş tarihle eklenmesi, tarihe göre sıralama ve kaydedilmesi, tarihi değiştirince yeniden sıralanma, ziyaretçinin kendi sıralaması, dışa aktarmanın kayıtlı sırayı izlemesi), Listelerim (listelerin tuttukları türe göre süzülmesi, arşive kaldırma ve sayfasında "Arşivde", kapalı gelen Arşiv bölümü ve kapalı kalması, aramanın arşive ulaşması, arşivden çıkarma), kişisel listede "İzledim" (pencere ve varsayılan olarak ögenin kalması, gün seçme, listeden çıkarma ve "Geri al", geri almanın hatırlanan seçimi de geri alması, hatırlanan seçim ve "Vazgeç"in bir şey yapmaması, işareti kaldırma ve geri koyma, ortak listede bitirilenin kişisel listede bitmiş görünmesi), profilde Bitirdiklerin (kişisel işaretler, listeden çıkanlar, ortak listelerde bitirilenler, gizli listedeki işaretin başkasına görünmemesi ve liste herkese açılınca görünmesi), günlük (menüden açılması, listede işaretlenenin gününde ve listesiyle görünmesi, listeden çıkanın ve ortak listede bitirilenin de görünmesi, listesiz ögeyi gün, puan ve notla ekleme, listeden "Yeniden izledim" ile ikinci kayıt ve satırın son günü göstermesi, düzenleme ve "Yalnız ben göreyim", silme ve "Geri al", profilde kendi günlüğü ve başkasına yalnız görünen kayıtlar, işareti kaldırınca bütün kayıtların silinmesi ve "Geri al" ile dönmesi), yıl özeti (günlükten açılması, kayıt ve yeniden sayıları, kişinin gizli kaydının kendi özetinde sayılması, her ay için bir sütun ve ekran okuyucu metni, en çok bitirilen isim, yılın ilki ve son kaydı, PNG görselin inmesi ve dosya adı, profilden açılması, başkasının özetinde gizli kaydın görünmemesi, aralık dışındaki yılın ve ortak grubu olmayanın sayfayı ve görseli açamaması), nerede izlenir (Hesabım'da ülkenin bağlantıdan tahmini ve yoksa Türkiye, ülke seçip kaydetme ve otomatiğe dönme, elle eklenen ögede bölümün çıkmaması, API'nin girdi denetimi, oturum istemesi ve bilinmeyen öge, Hakkında ve alt bilgide JustWatch atfı), "Bana bir şey seç" (çarkın bir ögede durması ve cümlesi, bitirilmişin hiç seçilmemesi, aynı ögenin arka arkaya gelmemesi, "Listede göster"in ögeyi yakması, Listelerim'de tür filtresine uyma ve ögeye götürme, arşivdeki listelerin dışarıda kalması), müzik (türlerin sırası, albüm ve şarkıyı elle ekleme, aramanın Apple Music'e gitmesi, kare kapağın kesilmeden gösterilmesi, satırda türün yazması, "Dinledim", menüde Spotify, YouTube Music ve Apple Music aramaları, "Bana bir albüm seç" ve dinleme bağlantıları, ziyaretçi sayfası, profilde şarkı türü, Hakkında ve alt bilgide atıf), "Listeme ekle" (ortak listenin tur dışı kartından ekleme, arşivdeki listenin menüde çıkmaması, menünün kapanması, listenin "Ekli" yazıp ögeye götürmesi, "Geri al", listenin sonuna eklenme ve ortak listede bitirilenin bitmiş görünmesi, kendi listesinden "Başka listeme ekle" ve o listenin dışarıda kalması, öge sayfasında başlığın yanında, listende işareti (hiçbir listede olmayanın işaretsiz kalması, eklenince kartın işaretlenmesi ve listeyi adıyla söylemesi, birden çok listeyi sayması, "Geri al" sonrası güncellenmesi, öge sayfasında "Listende", ziyaretçi satırında yalnız kendi listesindekilerin işaretlenmesi), menüden "Yeni liste" (alanın menüyü açık tutması ve odaklanması, "Oluştur", yeni listenin menüde en üstte "Ekli" görünmesi, "Geri al"ın boş listeyi silmesi), başkasının herkese açık listesinde hiç listesi olmayanın alanı hemen görmesi ve Enter ile ilk listesini açıp ekleme, yeni listenin gizli başlaması, oturumsuz ziyaretçide olmaması, ana sayfa kartları), ortak listede kart tarihleri ve sıralama; "Verilerimi indir" arşivi ve oturum istemesi; tur dışı (havuz listesine doğrudan ekleme ve "kim bitirdi", diğer kişinin ana sayfasında kapalı grup, "İzlemeyeceğim" ile ana sayfadan kalkıp tamamlanma, adayı tek başına bitirince havuzdan kendiliğinden çıkma ve bildirimdeki "Geri al", "Havuza geri al", karttan ve turdan elle çıkarma ve eski yerine geri alma, olay kaydı, dışa aktarmada ayrı grup, planlı listede ve rotasyonda da seçilebilmesi), tür filtresi (ortak listede bölümlerin ve sayıların süzülmesi, "Bu türde öge yok", kişisel listede sahip ve ziyaretçi için), sayfa içi arama (sonuç sayısı, yazdıkça süzme, büyük küçük harf ve Türkçe harflerden bağımsızlık, "Aramaya uyan öge yok", katlı bölümün kendiliğinden açılması, Esc, kişisel liste, ana sayfada katlı tur dışı grubuna ulaşma, listeyi adından bulma), kişiler ve profiller (Kişiler'de ortak gruptakiler ve ortak liste sayısı, profilin açılması ve ortak grup, bütün hareketler, türe göre süzme ve arama, herkese açık listelerin görünüp gizlinin görünmemesi, kendi profilinin notu, grup sayfasından profile gitme, ortak grubu olmayanın profili açamaması), bildirimler (okunmamış sayısı, panelde kim ne yaptı, "Tümünü okundu yap", Esc ile kapanma, başkasının notunun zile düşmesi, bildirimden ögeye gidip okunmuş olması), aç-kapa bölümler (bitenlerin ve gelecek turların kapalı gelmesi, uzun bölümün ilk altısı ve gerisi, elle kapatılan bölümün sonraki girişte kapalı kalması, olay kaydının son beşi, profil geçmişinin son beşi), açılır menüler (başka yere tıklayınca ve Esc ile kapanma, biri açılınca diğerinin kapanması, telefonda dokununca kapanma); yeni cihazda giriş, telefon genişliğinde (390 ve 360 piksel) yatay kaydırma olmaması ve liste menülerinin ekranın içinde açılması, "İzledim" penceresinin ve rastgele seçimin 360 pikselde ekrana sığması, Esc ile kapanma, müzik listesinin ekleme paneliyle 360 pikselde taşmaması, kartın "Listeme ekle" menüsünün ve "Yeni liste" alanının 360 pikselde ekranın içinde açılması, ana sayfada öneriye cevap veren kartın 360 pikselde sığması, günlük, yıl özeti ve Hesabım sayfalarının 360 pikselde taşmaması; telefon bildirimleri (manifest, simgeler ve service worker oturumsuz açılıyor; bildirimleri açma, deneme bildirimi şifreli ve VAPID imzalı, Ayşe'nin notu Kaan'ın telefonuna listenin adıyla gidiyor, kendi yaptığı gitmiyor, zildekiler kapatılınca gitmiyor, günlük hatırlatma yalnız cron şifresiyle çalışıyor ve aynı şeyi iki kez söylemiyor, service worker bir listenin bildirimlerini tek bildirimde sayıyor, servisin tanımadığı cihaz siliniyor, çıkış yapan cihaz listeden düşüyor; bildirim servisi yerine yerel bir HTTPS sunucusu, tarayıcının aboneliği taklit). Telefon genişliği ayrıca uzun içerikle tarandı: uzun başlıklar, grup ve kişi adları, not ve açıklamalarda uzun bağlantılar olan bir veritabanında bütün sayfalar (oturumsuz ve site yöneticisi görünümleri dahil) 320 ile 430 piksel arasında yedi genişlikte açıldı; yana kayan sayfa, kutusundan taşan yazı ya da ekran dışında açılan menü kalmadı. "Nerede izlenir" ayrıca gerçek TMDB ile denendi (13 kontrol): Breaking Bad Türkiye'de Netflix'te, logosu ve TMDB bağlantısıyla; 2. sezonun kendi seçenekleri; Stalker için Türkiye'de "bilinmiyor", Almanya seçilince filmingo; ortak listedeki dizinin sayfasında seçilen ülkenin seçenekleri. Arama değişiklikleri ayrıca gerçek TMDB, Google Books ve Open Library ile denendi: "tarkovski" yönetmeni ve filmlerini, "usta ile" Türkçe "Usta ile Margarita"yı ilk sırada ve baskıları tek satırda, "bulgakov" yazarı ve Türkçe kitaplarını getiriyor. Üretilen XLSX ve ZIP dosyaları ayrıca Python'un zipfile ve openpyxl kütüphaneleriyle açılarak doğrulandı.
- **İçe aktarma denemesi** (aynı düzenekte, TMDB, Google Books ve Open Library yerine yerel bir sahte sunucuyla, 54 kontrol): Letterboxd ZIP'i tarayıcıda okunur, dışa aktarma olmayan dosya reddedilir; özet, listelerin seçimi, eşleştirme, emin olunamayan filmde aday seçme ve elle arama; önizlemede değişecek gün ve puan; Claquette'teki satırla Letterboxd izlemesinin tek satır olması (Letterboxd'un günü ve puanı, Claquette'in notu), yeniden izleme ve incelemesi, tarihsiz satırlar, `profile.csv`'nin sunucuya hiç gitmemesi, listelerin gizli açılması ve notları; aynı dosya ikinci kez: kaynaklara hiç istek yok, hiçbir şey çoğalmıyor, boş aktarım geçmişte kalmıyor; "Geri al" eklenenleri ve listeleri siler, değişen satırı eski hâline döndürür; Goodreads CSV'si (ISBN ile Google Books, ISBN'siz Open Library, özel notlar okunmaz, "Yalnız ben göreyim"), yıl özetinin tarihsiz satırları saymaması, 360 piksel telefon.
- **Görünüm ve öneri kutusu denemeleri** (aynı düzenekte, kendi kullanıcı ve gruplarıyla; 83 ve 73 kontrol): "Kişilerim" görünürlüğü (grup arkadaşı görür, yabancı ve oturumsuz ziyaretçi bulamaz), ekleme formunun türü hatırlaması ve sayfayı kaydırmaması, Listelerim'in sırası (elle sürükleme dahil), üç liste görünümü ve afiş penceresi, profil fotoğrafı (yükleme, kırpma, kimin gördüğü); öneri kutusu: türün ilk soru olması, kutuda zaman ve kural sorulmaması, hiç tur açılmaması, kişiyi seçmeden gönderilmemesi, aynı ögenin aynı kişiye ikinci kez gitmemesi, kabul, bitirme ve ret ile önerenin bildirimleri, üçüncü kişinin hiçbir şey duymaması, ana sayfada yalnız cevap bekleyenler, "Diğer öneriler", ögenin ve grubun sayfası, "Listeme ekle"deki "Öner" (liste satırında bir kez), ayarlar, dışa aktarma, 360 px telefon.
- **Canlı kaynak denemesi:** müzik kaynağı değişince gerçek Apple Music'le ayrı bir deneme çalıştırılır (uçtan uca düzeneğinde, yaklaşık altı istek, 14 kontrol): albüm ve şarkı arama, ortak listeye ve kişisel listeye içe aktarma, öge sayfasında şarkı sayısı, süre ve dinleme bağlantıları, single ve EP'lerin albümlerle gelmesi, saklanan ayrıntılar. Dış servise gittiği için her değişiklikte çalıştırılmaz.

## 10. Yol haritası (veri modeli hazır)

- **E-posta bildirimleri:** telefon bildirimleri var (§6.13); isteyene aynı hatırlatmalar e-postayla da (Resend ücretsiz katmanı) gidebilir.
- **Google ile giriş / passkey / şifre sıfırlama:** Better Auth eklentileriyle birkaç satır.
- **Kapak yükleme:** Vercel Blob ya da Supabase Storage. Şimdilik görsel adresi giriliyor.
- **Yönetim ekranları:** ortak listeyi düzenleme (kural ve kapasite dahil), katılımcı sırasını değiştirme, üye çıkarma.
- **Planlama:** süresiz (elle ilerletilen) listelerde ileriye planlama, tur teması (ör. "Aralık: Agnès Varda"), "yıl bitince aynı ayarlarla yeni yıl".
- **Kişisel listeler:** ikinizin de listesinde olanlar; IMDb'den içe aktarma.
- **İstatistikler:** yıllık özet, en yüksek puanlılar, kim kaç öneri yaptı. `activities` ve `entry_progress` bu sorgular için yeterli.
- **Çoklu dil:** arayüz metinleri `next-intl`'e taşınabilir.
