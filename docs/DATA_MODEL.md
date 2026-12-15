# Veri modeli

Şemanın tek gerçek kaynağı `src/db/schema/*.ts`. SQL migration'ları `drizzle/` altında ondan üretiliyor (`npm run db:generate`). 33 tablo var; 5'i Better Auth'a ait.

Adlandırma: arayüzdeki **ortak liste** kodda ve veritabanında `challenges`; **kişisel liste** `lists`.

## ER diyagramı

```mermaid
erDiagram
  users ||--o{ group_members : "üyelik"
  groups ||--o{ group_members : "üyeler"
  groups ||--o{ challenges : "ortak listeler"
  groups ||--o{ workflows : "özel akışlar"
  workflows ||--o{ workflow_states : "adımlar"
  workflows ||--o{ challenges : "kullanılır"
  challenges ||--o{ challenge_participants : "katılımcılar"
  users ||--o{ challenge_participants : "katılır"
  challenges ||--o{ rounds : "turlar"
  rounds ||--o{ round_assignments : "kim kime"
  challenges ||--o{ entries : "ögeler"
  rounds |o--o{ entries : "havuzdaysa boş"
  media_types ||--o{ media_items : "tür"
  media_items ||--o{ entries : "içerik"
  workflow_states ||--o{ entries : "durum"
  entries ||--o{ entry_progress : "kişisel durum ve puan"
  entries ||--o{ notes : "notlar"
  entries ||--o{ entry_votes : "oylar"
  groups ||--o{ activities : "olay günlüğü"
  users ||--o| notification_state : "neye kadar okudu"
  activities ||--o{ notification_reads : "tek tek okunanlar"
  users ||--o{ push_subscriptions : "bildirim alan cihazlar"
  sessions ||--o{ push_subscriptions : "açıldığı oturum"
  users ||--o| push_settings : "ne gelsin"
  users ||--o{ lists : "kişisel listeler"
  lists ||--o{ list_items : "ögeler"
  lists ||--o{ list_layout_choices : "ziyaretçinin görünümü"
  users ||--o{ list_layout_choices : "seçtiği görünüm"
  users ||--o| avatars : "profil fotoğrafı"
  media_items ||--o{ list_items : "içerik"
  users ||--o{ diary_entries : "günlüğü"
  media_items ||--o{ diary_entries : "içerik"
  lists |o--o{ diary_entries : "işaretlendiği liste"
  users ||--o{ imports : "aktarımları"
  imports |o--o{ diary_entries : "yazdığı satırlar"
  imports |o--o{ lists : "açtığı listeler"
  users ||--o{ import_matches : "başlıkların ne çıktığı"
  users ||--o{ connections : "bağlantıları"
  groups ||--o{ board_notes : "grup panosu"
  challenges |o--o{ board_notes : "liste panosu"

  groups {
    uuid id PK
    text name
    text invite_code UK
    text timezone
  }
  group_members {
    uuid group_id PK
    text user_id PK
    enum role "owner, admin, member"
  }
  challenges {
    uuid id PK
    uuid group_id FK
    text title
    text_list media_types "boş = tüm türler"
    enum cadence_unit "day, week, month, year, none"
    int cadence_interval
    date starts_on
    date ends_on "boş = süresiz"
    text strategy "joint, rotation, open, pool, box, ..."
    jsonb strategy_config
    uuid workflow_id FK
    enum status "active, paused, archived"
  }
  challenge_participants {
    uuid challenge_id PK
    text user_id PK
    int position "rotasyon sırası"
    bool is_active
  }
  rounds {
    uuid id PK
    uuid challenge_id FK
    int index UK
    date starts_on
    date ends_on
    timestamptz closed_at
  }
  round_assignments {
    uuid id PK
    uuid round_id FK
    text picker_id FK
    text recipient_id FK "boş = tüm grup"
  }
  workflows {
    uuid id PK
    text key UK "sistem akışları için"
    uuid group_id FK "boş = herkese açık şablon"
    text name
  }
  workflow_states {
    uuid id PK
    uuid workflow_id FK
    text key
    text label
    enum category "pending, active, done, dropped"
    text color
    int position
  }
  media_types {
    text slug PK
    text label
    text icon
    text creator_label
  }
  media_items {
    uuid id PK
    text media_type FK
    text title "Türkçe ad"
    text original_title
    text international_title "özgün ad Latin değilse"
    int season_number "dizinin sezonu; değilse boş"
    int year
    text_list creators
    text image_url
    text source "tmdb, google_books, ..., manual"
    text external_id "source ile birlikte tekil"
    jsonb metadata
  }
  entries {
    uuid id PK
    uuid challenge_id FK
    uuid round_id FK "boş = havuzda, öneri ya da tur dışı"
    uuid media_item_id FK
    uuid state_id FK
    text suggested_by FK
    text suggested_for FK "boş = tüm grup"
    text pitch
  }
  entry_progress {
    uuid entry_id PK
    text user_id PK
    enum status "planned, in_progress, completed, dropped, skipped"
    smallint rating "1-10"
  }
  notes {
    uuid id PK
    uuid entry_id FK
    text author_id FK
    enum visibility "private, shared"
    bool is_spoiler
    text body
  }
  entry_votes {
    uuid entry_id PK
    text user_id PK
  }
  activities {
    uuid id PK
    uuid group_id FK
    uuid challenge_id FK
    uuid entry_id FK
    text actor_id FK "boş = sistem"
    text type
    jsonb data "anlık kopya"
  }
  lists {
    uuid id PK
    text owner_id FK
    text title
    text description
    enum visibility "private, contacts, public"
    bool is_ranked
    enum sort "manual, newest, oldest, title, year"
    enum layout "rows, compact, posters"
    int position "Listelerim'de elle sıra; boş = sonradan açıldı"
    timestamptz archived_at "boş = arşivde değil"
    bool remove_when_finished "İzledim'de hatırlanan seçim; boş = yok"
    bool remove_watched "bitirilen kendiliğinden çıkar"
    uuid import_id FK "açan aktarım; boş = kişi açtı"
    text import_key "kaynaktaki listenin anahtarı; sahibiyle tekil"
    uuid_array imported_items "aktarımların koyduğu ögeler"
  }
  diary_entries {
    uuid id PK
    text user_id FK
    uuid media_item_id FK
    date watched_on "izlediği gün; boş = tarihsiz"
    smallint rating "1-10; boş = yok"
    bool rewatch "yeniden izleme"
    text note
    uuid list_id FK "işaretlendiği liste; silinirse boş"
    bool is_private "listesiz satır için Yalnız ben göreyim"
    uuid import_id FK "yazan ya da son değiştiren aktarım"
    text import_key "kaynaktaki izlemenin anahtarı; kişiyle tekil"
  }
  list_items {
    uuid id PK
    uuid list_id FK
    uuid media_item_id FK "list_id ile birlikte tekil"
    int position "elle sıra"
    text note
  }
  board_notes {
    uuid id PK
    uuid group_id FK
    uuid challenge_id FK "boşsa grubun panosu"
    text title
    text body "düz metin; [ ] satırları liste"
    bool is_pinned
    timestamptz deleted_at "geri alınabilir silme"
  }
  notification_state {
    text user_id PK
    timestamptz read_before "öncesi okunmuş sayılır"
  }
  notification_reads {
    text user_id PK
    uuid activity_id PK
    timestamptz read_at
  }
  push_subscriptions {
    uuid id PK
    text user_id FK
    text session_id FK "çıkış yapınca silinir"
    text endpoint UK "tarayıcının bildirim servisindeki adresi"
    text p256dh "şifreleme anahtarı"
    text auth
    text label "Android · Chrome"
  }
  push_settings {
    text user_id PK
    bool activity "zildekiler"
    bool reminders "günlük hatırlatma"
    text_array reminded_keys "son hatırlatmanın söyledikleri"
    timestamptz reminded_at
  }
  imports {
    uuid id PK
    text user_id FK
    enum source "letterboxd, goodreads, trakt"
    enum status "running, done, undone"
    bool automatic "bir bağlantının eşitlemesi"
    int added
    int updated
    int list_items
    jsonb changes "değiştirdiği satırların önceki hâli"
    jsonb link_changes "değiştirdiği bağların önceki hâli"
    jsonb effects "listelerden çıkardığı ögeler, ortak listelerde bitirdikleri"
  }
  connections {
    text user_id PK
    enum provider PK "letterboxd, trakt"
    text handle "sitedeki adı"
    text_array media_types "getirdikleri: movie, tv"
    bool is_private "yazdıkları yalnız kişiye"
    timestamptz since "bundan sonrası gelir"
    jsonb cursor "sitenin son durumu (Trakt)"
    text secret "şifreli anahtarlar (Trakt)"
    jsonb pending "bekleyen başlıklar"
    timestamptz checked_at
    timestamptz synced_at
    text error
  }
  import_links {
    text user_id PK
    text key PK "kaynaktaki izlemenin anahtarı"
    uuid entry_id "gittiği günlük satırı; FK değil"
    bool merged "puanı ve notu başka satıra gitti"
    jsonb seen "kaynağın son söylediği"
    uuid import_id FK
  }
  import_matches {
    text user_id PK
    enum source PK
    text source_key PK "dosyadaki başlığın anahtarı"
    enum status "matched, uncertain, missing, skipped"
    jsonb choice "bulunan aday"
    jsonb candidates "emin olunmayanın adayları"
    bool by_person "kişi seçti; otomatik arama ezmez"
  }
  list_layout_choices {
    text user_id PK
    uuid list_id PK
    enum layout "rows, compact, posters"
  }
  avatars {
    text user_id PK
    bytea image "256 px kare"
    text content_type "image/webp, image/jpeg, image/png"
  }
```

## Tablolar

### Kimlik (Better Auth)
`users`, `sessions`, `accounts` (şifre hash'i burada), `verifications`, `rate_limits`. Alan adları Better Auth'un beklediği şekilde; uygulama açılırken Better Auth şemayı kontrol ediyor ve eksik alan varsa açık bir hata yazıyor. Kimlikler Better Auth'un ürettiği metin ID'ler, uygulamanın kendi tabloları UUID kullanıyor. `users.country` uygulamanın kendi alanıdır (Better Auth okumaz): kişinin "Nerede izlenir" için seçtiği ülke (ISO 3166-1, ör. `DE`); boşsa ülke her istekte bağlantıdan tahmin edilir ve saklanmaz. `users.lists_order` Listelerim'in sırası (son değişen, elle, yeni açılan ya da başlığa göre; "Listeme ekle" menüsü de buna uyar). `users.avatar_version` profil fotoğrafının sürümü: fotoğrafın adresi bundan kurulur, sayfalar `avatars`'ı okumadan bağlar; boşsa baş harfler gösterilir. Better Auth'un `image` alanı kullanılmaz, çünkü kişi onu API'den istediği adrese çevirebilir.
- **avatars:** profil fotoğrafı, kişi başına bir satır. Tarayıcıda ortadan kare kesilip 256 piksele küçültülür (dosyadaki konum gibi bilgiler bu sırada düşer), sunucu baytlara bakıp türünü doğrular. `/api/avatars/<kişi>?v=<sürüm>` onu profili görebilene (aynı grupta olan, site yöneticisi) verir; adres her yüklemede değiştiği için tarayıcı her sürümü kalıcı saklar. Kaldırınca satır silinir; kullanıcı silinirse de.

### Gruplar
- **groups:** ad, açıklama, davet kodu (karıştırılabilecek harfler olmadan 8 karakter), saat dilimi ("bugün" ve tur sınırları buna göre).
- **group_members:** üyelik ve küçük bir rol alanı (`owner / admin / member`).

### Katalog
- **media_types:** enum değil, tablo. Yeni bir tür eklemek bir `INSERT`, elle ekleme hemen çalışıyor. Otomatik veri için ayrıca bir sağlayıcı adaptörü yazılıyor.
- **media_items:** tüm grupların paylaştığı katalog. API'den gelen öge `(source, external_id)` kısmi benzersiz index'iyle bir kez saklanıyor. Elle girilenler `source = 'manual'`. Türe özgü ayrıntılar (süre, sayfa, sezon, tür, ISBN…) `metadata` (JSONB) içinde; yeni bir bilgi eklemek migration gerektirmiyor. Üç ad var: `title` (TMDB'de Türkçe ad), `original_title` (özgün yazım, Türkçe addan farklıysa) ve `international_title` (özgün ad Latin dışı bir alfabedeyse TMDB'nin İngilizce adı: "Сталкер" için "Stalker"). Uygulama özgün adı (ya da Latin karşılığını) öne, Türkçe adı paranteze koyar. Bir dizinin sezonu ayrı bir satırdır (`season_number`, TMDB'de `tv:<id>:s<n>`), böylece "Lost · 1. Sezon" ile "2. Sezon" aynı listeye ayrı ayrı, kendi tarihleriyle girer.

### Durum akışları
- **workflows:** `group_id` boşsa herkesin kullanabildiği şablon (sistemin `default` akışı), doluysa o gruba özel akış.
- **workflow_states:** sıralı adımlar. `category` motorun anladığı tek şey; `label` ve `color` tamamen serbest.

### Ortak liste motoru
- **challenges:** davranış tamamen veriyle tanımlı: sıklık (`cadence_unit` × `cadence_interval`, `starts_on`, `ends_on`), kural (`strategy` + `strategy_config`), akış (`workflow_id`) ve izin verilen türler (`media_types`). `starts_on` geçmişte olabilir (geçmiş turlar sonradan doldurulur). Öneri kutusu (`strategy = 'box'`) turu olmayan listedir: `cadence_unit = 'none'`, `starts_on` oluşturulduğu gün, `ends_on` boş, hiç `rounds` satırı yok; ögeleri `suggested_for`'daki tek kişiye önerilir (bkz. [ARCHITECTURE.md §3.10](ARCHITECTURE.md#310-öneri-kutusu)).
- **challenge_participants:** grup üyelerinin hepsi her listeye katılmak zorunda değil. `position` rotasyon sırası; ayrılan kişi `is_active = false` olur, geçmişi korunur.
- **rounds:** periyotlar ihtiyaç anında üretilip saklanıyor (bkz. [ARCHITECTURE.md §3.2](ARCHITECTURE.md#32-turlar-cron-yerine-tembel-üretim)). Planlama gelecek bir turu önceden oluşturabilir; turlar her zaman 0'dan boşluksuz ilerler. Süresiz listelerde `ends_on` boş ve tur elle kapatılıyor (`closed_at`).
- **round_assignments:** kuralın `planRound()` çıktısı ("Kaan → Ayşe", ya da "Ayşe → tüm grup"). Saklandığı için katılımcılar değişse de geçmiş turlar doğru kalıyor.

### Ögeler ve etkileşim
- **entries:** bir medya ögesinin bir ortak listeye girmiş hali. İş akışında ilerleyen birim bu. `round_id` boşsa ve durumu "Karar bekliyor"daysa havuzda bekleyen aday ya da planlı listede tura yerleşmemiş öneri; grubun üstlendiği bir durumdaysa ("Sürüyor", "Tamamlandı") **tur dışı**: turlara girmez, herkes kendi zamanında bitirir. Bunun için ayrı bir alan yok; yer, tur ve durumun kategorisinden okunur (`placeOf`). `suggested_for` boşsa öneri tüm gruba.
- **entry_progress:** kişi başına bir satır: kendi durumu, 1–10 puan (`CHECK` kısıtıyla), başlama ve bitirme zamanı. `dropped` başlayıp yarım bırakmak, `skipped` hiç başlamamaya karar vermek ("İzlemeyeceğim"); ikisinde de o kişi artık beklenmez.
- **notes:** `private` (sadece yazan görür) ya da `shared` (grup görür, aynı zamanda sohbet akışı); spoiler işareti.
- **entry_votes:** havuz adaylarına oy.

### Olay günlüğü
- **activities:** sadece ekleme yapılan günlük. Grup akışını ve ögenin geçmişini besliyor. `data` alanı o anki başlık, durum ve tur adlarının kopyasını tutuyor; bir şey sonradan yeniden adlandırılsa da eski kayıtlar doğru okunuyor.

### Kişisel listeler
- **lists:** bir kullanıcının listesi: ad, açıklama, görünürlük (`private` yalnızca sahibi, `contacts` sahibiyle aynı grupta olanlar giriş yaparak, `public` linki olan herkes), `is_ranked` (numaralı gösterim), `sort` (listenin gösterildiği sıra: elle, tarihe, başlığa ya da yıla göre; sahibi seçer) ve `layout` (görünüm: ayrıntılı satırlar, kompakt satırlar ya da afişler; sahibi seçer, açan herkes önce bunu görür). `position` listenin Listelerim'deki elle sırası; boşsa liste sıra son kaydedildikten sonra açılmıştır ve başa gelir. `archived_at` doluysa liste sahibinin arşivindedir: Listelerim'in altında kapalı durur, başka hiçbir şeyi değişmez. `remove_when_finished` sahibin "İzledim" penceresinde hatırlattığı seçimdir (ögeyi çıkar ya da bırak; boşsa hatırlanmıyor). `remove_watched` açıksa ("Günlüğüne eklenen bu listeden çıksın") sahibin bitirdiği öge listeden kendiliğinden çıkar: günlüğe yeni bir satır ya da ortak listede bitirme, öge listeye girdiği gün ya da sonrasındaysa; arşivdeki liste ögelerini tutar. Kullanıcı silinirse listeleri de silinir.
- **list_layout_choices:** giriş yapmış bir ziyaretçinin başkasının listesi için seçtiği görünüm. Yalnız sahibininkinden farklıysa satır vardır; sahibinkini yeniden seçen ziyaretçinin satırı silinir, sahibini izler.
- **list_items:** listedeki ögeler. Aynı katalog ögesi bir listede bir kez bulunur; `position` elle belirlenen sıra (sürükle-bırak bütün sırayı tek sorguyla yeniden yazar), `note` ögeye düşülen kısa not, `added_at` ögenin günü (sahibi değiştirebilir; "İzlediklerim" gibi listelerde izleme günü). Katalog ortak olduğu için kişisel listedeki bir öge ortak listeye aynı satırla önerilebilir.
- **diary_entries:** kişinin günlüğü: her satır bir izleme (aynı öge iki kez izlenirse iki satır). `watched_on` izlediği gün (boşsa tarihsiz: bitirildiği bilinir, günü bilinmez; yalnız içe aktarma yazar), `rating` 1–10 puan, `rewatch` yeniden izleme, `note` serbest not. Kişisel listede "İzledim" bir satır yazar ve `list_id`'ye o listeyi koyar; günlük sayfasından eklenen satırın listesi yoktur. İşaret listeye değil kişiye ait: öge listeden çıksa da kalır, liste silinirse `list_id` boşalır. Başkaları bir satırı, listesi varsa liste şu an onlara açıkken (herkese açık ya da "Kişilerim"), listesi yoksa `is_private` boşken görür. Ortak listelerdeki ilerleme `entry_progress`'te kalır; günlük ve profil ikisini birlikte gösterir. İçe aktarmanın yazdığı satır `import_id` ve `import_key` taşır (aşağıda).
- **media_finishes (eski):** günlükten önce "İzledim" işaretleri (kişi ve öge başına bir satır). 0012 migration'ı satırlarını `diary_entries`'e kopyaladı (görünürlük aynı kalır: listesi silinmiş olan gizli); artık okunmuyor ve yazılmıyor, sonra kaldırılacak.

### İçe aktarma
- **imports:** bir Letterboxd, Goodreads ya da Trakt aktarımı: kimin, hangi kaynaktan, durumu (`running` yazılıyor ya da yarıda kaldı, `done`, `undone` geri alındı) ve kaç satır eklediği, değiştirdiği, listelere kaç öge koyduğu. `changes` aktarımın değiştirdiği günlük satırlarının önceki hâli (gün, puan, not, "Yeniden" ve önceki aktarım bilgisi), `link_changes` değiştirdiği bağların önceki hâli, `effects` yeni satırlarının yan etkileri: kişinin listelerinden çıkardığı ögeler (`remove_watched`) ve ortak listelerde bitirdiği ögeler (kişinin oradaki önceki durumuyla): "Geri al" bunları geri yazar, ögeleri listelerine geri koyar, ortak listedeki işaretleri eski hâline getirir, aktarımın eklediği satırları ve açtığı listeleri siler. Kullanıcı silinirse aktarımları da silinir; aktarım silinirse satırlarındaki `import_id` boşalır.
- **import_links:** kaynaktaki her izlemenin (`key`, ör. `trakt:history:<kimlik>`) gittiği günlük satırı. `entry_id` bilerek yabancı anahtar değil: satır yoksa kişi onu silmiştir ve izleme bir daha getirilmez. `merged` tarihsiz bir izlemenin puanı ve notu başka satıra gitti demek. `seen` kaynağın geçen sefer söylediği (gün, puan, "Yeniden", notun parmak izi): sonraki dosya yalnız kaynakta değişeni getirir, Claquette'te değişeni ezmez.
- **imports üstündeki `automatic`:** aktarımı bir dosya değil, bir bağlantının eşitlemesi yazdı. Dosya aktarımı yarım kalmış bir eşitlemeyi sürdürmez; böyle bir aktarımın "Geri al"ı açtığı bağları bırakır, geri alınan kayıt sonraki eşitlemede yeniden gelmez.
- **connections:** kişinin bir siteye bağlantısı (kişi ve site başına bir satır): sitedeki adı, neleri getirdiği, yazdıklarının gizli olup olmadığı, `since` (yalnız bundan sonra yazılanlar gelir), `pending` (kendiliğinden eşitlemenin Claquette'te farklı değeri olduğu için yazmadığı başlıklar, "Şimdi eşitle" sorana kadar), `checked_at` (son eşitlemenin başladığı an: aynı anda tek eşitleme, kendiliğinden en çok 15 dakikada bir), `synced_at`, `error` (son eşitlemenin neden olmadığı). Trakt için `cursor` sitenin son değişiklik zamanlarını (aynıysa geçmiş yeniden okunmaz), `secret` AES-256-GCM ile şifrelenmiş anahtarları tutar (tarayıcıya hiç gitmez; `CONNECTIONS_KEY` değişirse kişi yeniden bağlanır). Bağlantı kaldırılınca satır silinir; getirdikleri günlükte kalır. Kullanıcı silinirse bağlantıları da silinir.
- **import_matches:** kişinin dosyasındaki her başlığın neye çıktığı (anahtar dosyadaki başlık: Letterboxd'da ad ve yıl, Goodreads'te kitap kimliği). Aynı dosya yeniden yüklenince kaynaklara sorulmaz; yalnız `missing` bir günden eskiyse yeniden aranır. `by_person` kişinin kendi seçimi ya da "Atla"sı: otomatik arama onu ezmez.
- **lists üstündeki `imported_items`:** aktarımların listeye koyduğu (ya da orada bulduğu) ögeler: sahibin sonradan çıkardığı öge sonraki dosyayla geri konmaz.
- **diary_entries / lists üstündeki `import_key`:** kaynaktaki izlemenin ya da listenin kalıcı anahtarı (ör. `letterboxd:diary:<adres>`, `goodreads:read:<kimlik>`), kişi başına kısmi tekil index'le. Aynı dosyayı yeniden yüklemek satırı ya da listeyi çoğaltmaz, yarıda kalan aktarım kaldığı yerden sürer. Kişinin kendi yazdığı satırda boştur.

### Pano
- **board_notes:** bir ortak listenin (`challenge_id`) ya da grubun kendisinin (`challenge_id` boş) panosundaki notlar: isteğe bağlı başlık, düz metin gövde, sabitleme. Gövdede `[ ]` / `[x]` ile başlayan satırlar işaretlenebilir liste olarak okunur; ayrı bir satır tablosu yok, çünkü notlar elle yazılıyor ve olduğu gibi yapıştırılıyor. Silinen not `deleted_at` ile gizlenir, silen kişi 10 dakika içinde geri alabilir. `created_by` / `updated_by` kim yazdı, kim son düzenledi. Motor bu tabloyu hiç okumaz.

### Bildirimler
- **notification_state:** kişinin bildirimlerini neye kadar okuduğu (`read_before`); "Tümünü okundu yap" bunu ileri alır. Satırı olmayan kişi hesabını açtığı andan önceki her şeyi okumuş sayılır; bildirimler gelince var olan kullanıcılar için migration geçmişi okunmuş saydı.
- **notification_reads:** `read_before`'dan sonra tek tek okunan bildirimler. Bildirimlerin kendisi ayrı bir tabloda değil: kişinin gruplarındaki ve listelerindeki olay kaydı, kimin için olduğu okunurken hesaplanır (bkz. [ARCHITECTURE.md §6.5](ARCHITECTURE.md#65-bildirimler)).
- **push_subscriptions:** telefon bildirimlerini açan her tarayıcının bildirim servisindeki adresi (`endpoint`, Google, Mozilla, Apple ya da Microsoft'ta) ve iletileri o tarayıcı için şifreleyen anahtarlar. Satır açıldığı oturuma bağlı: çıkış yapınca ya da oturum kapatılınca silinir, süresi geçmiş oturumun cihazına bildirim gitmez. Servis "bu adres yok" derse (404, 410) satır silinir. Aynı tarayıcı yeniden açınca satır yeni oturuma geçer (`endpoint` tekil).
- **push_settings:** kişinin cihazlarına ne gelsin: zildeki bildirimler (`activity`), günlük hatırlatma (`reminders`); satırı yoksa ikisi de açık. `reminded_keys` son hatırlatmanın söz ettiği işler: ertesi gün yalnız yeni bir şey varsa hatırlatılır (bkz. [ARCHITECTURE.md §6.13](ARCHITECTURE.md#613-telefon-bildirimleri)).

## Tasarım kararları

| Karar | Neden |
| --- | --- |
| Kural ayarları JSONB, şeması kodda (Zod) | Her kuralın farklı ayarları var. Yeni bir ayar ya da yeni bir kural migration gerektirmiyor; okurken doğrulanıyor ve bilinmeyen ya da hatalı değerler varsayılanlara düşüyor. |
| Durumlar satır, kategoriler enum | Kullanıcılar adım ekler veya adını değiştirir; motorun kuralları (başlangıç adımı, otomatik tamamlama, limitler) dört sabit kategoriye bakar. |
| Grup durumu ile kişisel ilerleme ayrı | "Önerildi → Kabul Edildi" grubun kararı, "Okudum, 8/10" kişinin deneyimi. Biri okurken diğeri henüz başlamamış olabilir. |
| Turlar ve atamalar saklanıyor | Hesaplanabilirdi ama o zaman katılımcı değişince geçmiş turlar "yeniden yazılırdı". Ayrıca "bu turda kim kime önermedi" gibi sorgular basitleşiyor. |
| Katalog global ve tekil | Aynı film birden çok grupta önerilebilir; veri bir kez çekilir, bir kez saklanır. |
| Silme davranışları | Grup silinirse içindeki her şey silinir (`cascade`). Kullanıcı silinirse önerileri kalır, öneren alanı boşalır (`set null`). Kullanımdaki akış ya da katalog ögesi silinemez (`restrict`). |
| Saatsiz tarih (`date`) | Tur sınırları gün bazında; saat dilimi ve yaz saati sorunları ortadan kalkıyor. |
| Kişisel listeler ayrı tablolarda | Ortak listeler gruba ait ve tur, kural, durum, puan taşıyor; kişisel listeler kişiye ait ve yalnızca sıralı bir koleksiyon. Ortak alan neredeyse olmadığı için tek tabloda birleştirmek yerine ikisi ayrı tutuldu; katalog (`media_items`) ikisini bağlıyor. |

## Senaryolar: model nasıl karşılıyor?

| Senaryo | Kurulum |
| --- | --- |
| Aralıkta seçilen, 2027'de her çeyrek bir kitap; biri sonra seçilecek | `month × 3`, `starts_on = 2027-01-01`, `ends_on = 2027-12-31` + Birlikte belirliyoruz (tur başına 1). Üç çeyrek dolar, dördüncüsü boş kalır |
| Ay sonunda birlikte seçilen yönetmen ve filmi; bazen üç ay birden | `month × 1` + Birlikte belirliyoruz. Gelecek aylar önceden doldurulur |
| 2025'ten beri okuduklarımızı da girelim | `starts_on = 2025-01-01` + Birlikte belirliyoruz; geçmiş turlara "Hepimiz bitirdik" diye eklenenler "Tamamlandı" olur |
| İki kişi her hafta birbirine film öneriyor | `week × 1` + Sırayla öneri (karşılıklı) |
| Aylık kitap kulübü, her ay sıradaki kişi kitabı seçiyor | `month × 1` + Sırayla öneri (tek seçici) |
| Film gecesi: herkes aday ekler, oylamayla seçilir | Süresiz + Ortak havuz (oy). Her film gecesi "Sonraki tura geç" |
| Çeyreklik klasikler, havuzdan kurayla | `month × 3` + Ortak havuz (kura, otomatik seçim) |
| Ortak izleme listesi | Süresiz + Serbest öneri (limitsiz, gruba, onaysız) |
| Kişisel izleme listesi, yıl sonu Top 10 | Listelerim → yeni liste (sıralı ya da sırasız), gizli, kişilerime ya da herkese açık |
| Aralarından her ay birini seçtiğimiz 40 yönetmen | Ortak listenin panosunda bir not; Keep'ten yapıştırılır, "Liste yap" ile işaretlenebilir olur, kullanılan yönetmen işaretlenir |
| Birlikte izleyeceğimiz diziler | Süresiz + Ortak havuz (elle ya da oyla seçim); her dizi bitince "Sonraki tura geç". Yalnızca not olarak tutmak için grup panosu |
| Birimizin izlediği dizi listede kalsın ama tura girmesin | "Tur dışı" olarak ekle ("Sadece ben bitirdim") ya da havuzdaki adayı "Tur dışına al"; havuzdaki adayı tek başına bitiren kişi onu kendiliğinden tur dışına çıkarır. Diğeri kendi zamanında izler ya da "İzlemeyeceğim" der |
| Aynı havuzda dizi, film ve kitap | İçerik türlerinde hepsini seç, sayfadaki tür filtresiyle süz. Türler aynı anda ayrı hızlarda ilerliyorsa türe göre ayrı listeler (bir turdaki her şey aynı anda kapanır) |
| Üçüncü arkadaş katıldı | Davetle gruba girer, liste sayfasında "Listeye katıl"; bir sonraki turdan itibaren rotasyonda |
| Aynı kişilerle ayrı bir grup (ör. iş arkadaşları) | Yeni grup; kişi birden fazla grupta olabilir |
| "Okunuyor" ya da "Ertelendi" adımı | Grup sayfası → Durum akışları → Yeni akış |
| Çizgi roman türü | `INSERT INTO media_types (slug, label, icon, creator_label, sort_order) VALUES ('comic', 'Çizgi roman', '🦸', 'Yazar', 9);` |
| Oyunlar için otomatik veri (RAWG/IGDB) | Yeni bir `MediaProvider` dosyası; şema değişmez |
