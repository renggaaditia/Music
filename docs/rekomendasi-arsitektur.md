# RMusic: arsitektur mesin rekomendasi

Status: Phase 7 selesai. Antrean pintar, riwayat rekomendasi, label asal lagu, judul "Rekomendasi" di antrean, rak Beranda "Rekomendasi untukmu", dan antrean tersimpan sudah terpasang. Phase 8 dan 9 masih rancangan.
Sudah terhubung ke app: pencatat aktivitas (Phase 3), profil selera (Phase 4), cache lagu dan permintaan radio (Phase 5), anti-ulang dan acak pintar pada tombol Acak (Phase 6), antrean pintar, riwayat rekomendasi, label asal lagu, judul di antrean, rak Beranda, dan antrean tersimpan (Phase 7).
Penilaian kandidat (Phase 5) dipakai acak pintar tanpa faktor penemuan, dan dipakai penuh oleh antrean pintar. Tombol Acak di pemutar tetap satu tombol tanpa pemilih mode, dan isinya acak pintar.
Tipe data: `lib/reco/types.ts`. Angka yang bisa diatur: `lib/reco/config.ts`.

## Prinsip

- Semua data tetap di HP masing-masing (`localStorage`). Tidak ada server, akun, atau API berbayar.
- Server Vercel hanya menerima `videoId` dan `gl`, sama seperti sekarang. Kata pencarian dan riwayat tidak dikirim.
- Tidak ada nilai karangan. Faktor tanpa data bernilai `null`, lalu bobotnya dibagi ke faktor lain.
- Genre tidak tersedia dari API. Penggantinya adalah sinyal nyata: lagu yang muncul bersama di radio YouTube dan label Vibes atau suasana tempat lagu ditemukan.
- Rekomendasi tidak boleh menunda pemutaran. Semua hitungan berjalan setelah lagu mulai, di waktu luang.

## Alur data

```
Pemutar (MusicProvider)
  |  play / selesai / skip / repeat / like / playlist / search
  v
activity.ts  ---- log event (maks 3000) ----> localStorage rmusic_activity_v1
  |
  v
profile.ts   ---- skor artis, lagu, label (meluruh) ----> rmusic_profile_v1
  |
  |      radio.ts + trackCache.ts <---- /api/music/up-next (cache 24 jam)
  |            |  metadata, judul inti, muncul-bersama, label
  v            v
smartQueue.ts: kumpulkan kandidat -> antiRepeat.ts (saring) -> score.ts (nilai)
  |                                                         -> sampling berbobot
  v
Antrean: lagu pilihan pengguna tetap di depan, rekomendasi ditambah di belakang
  |
  v
recommendation history (diputar / selesai / di-skip) ----> rmusic_rec_history_v1
```

Hasil Cari, Beranda, dan Jelajah masuk ke cache lagu sejak Phase 7, bersama label asalnya (lihat "Label asal lagu"). Sebelumnya hanya radio yang mengisinya.

## Pencatatan aktivitas (Phase 3)

| Event | Kapan dicatat |
|---|---|
| `play` | lagu mulai diputar |
| `complete` | lagu sampai 80% durasi, atau YouTube melapor ENDED |
| `skip` | pengguna pindah lagu sebelum 30 detik atau sebelum 50% durasi |
| `repeat` | lagu yang sama diputar lagi dalam 10 menit, atau repeat-one berputar |
| `like` / `unlike` | tombol suka |
| `playlist_add` | lagu masuk playlist |
| `search` | pencarian dikirim (kata kunci hanya disimpan di HP) |

Setiap event menyimpan waktu, `videoId`, kunci artis, dan sumber pemutaran:
`user`, `queue`, `radio`, `shuffle`, `smart_shuffle`, atau `recommendation`.

Riwayat lama (`sonora_play_history_v1`) tetap dipakai untuk Beranda. Batasnya naik dari 120 ke 500 lagu.

## Profil selera (Phase 4)

Nilai setiap sinyal (bisa diatur di `config.ts`):

| Sinyal | Lagu | Artis |
|---|---|---|
| complete | +1.0 | +0.5 |
| repeat | +1.5 | +0.5 |
| like | +3.0 | +1.0 |
| unlike | -3.0 | -1.0 |
| playlist_add | +2.0 | +0.7 |
| skip | penalti 0.6 | penalti 0.15 |

- Nilai positif meluruh setengahnya setiap 30 hari.
- Penalti skip meluruh setengahnya setiap 3 hari. Satu skip tidak pernah menghapus lagu atau artis secara permanen.
- Label (Vibes, suasana, mood Jelajah) diberi skor kalau lagu dari label itu selesai diputar.
- Profil diperbarui per event (O(1)), bukan dihitung ulang dari nol.

Pengguna baru (kurang dari 20 event): faktor perilaku dan artis masih `null`. Urutan memakai peringkat radio YouTube dan konteks lagu sekarang. Beranda tetap memakai data trending asli, bukan lagu contoh.

## Tanpa lagu contoh (Phase 5)

`/api/music/up-next` dan `/api/music/home` tidak lagi mengisi hasil dengan `SEED_TRACKS` saat YouTube Music gagal. Keduanya menjawab status 502 dengan daftar kosong dan `error: "upstream_unavailable"`.
Beranda dan Jelajah menampilkan pesan gagal dengan tombol "Muat ulang". Pemutar tidak menambah lagu apa pun ke antrean.
`SEED_TRACKS` tinggal di `lib/metrolist/seed.ts` hanya supaya data contoh lama di HP bisa dikenali dan dihapus. Tes `noFakeData.test.ts` menjaga hal ini.

## Kemiripan lagu dan versi lain (Phase 5)

Kode di `lib/reco/similarity.ts`. Menjawab dua pertanyaan: apakah dua lagu itu lagu yang sama (`isSameSong`), dan seberapa dekat dua lagu yang berbeda (`coSimilarity`, `tagSimilarity`).

Judul inti dibuat dengan cara:

1. Huruf kecil (NFKC), tanda hubung dan kutip diseragamkan, `&` jadi "and", `|` dianggap pemisah seperti ` - `.
2. Isi `(...)`, `[...]`, `{...}` dibuang. Pengecualian: nomor bagian seperti "(Part 2)", "pt", "vol", "chapter", "act" dipertahankan, karena itu lagu yang berbeda.
3. Dipecah di ` - `. Bagian akhir yang berisi kata versi dibuang. Nama artis di depan ("Artis - Judul") atau di belakang ("Judul - Artis") dibuang kalau cocok dengan nama artis lagu itu. Nama kanal seperti "VEVO" atau "Topic" ikut dikenali lewat kecocokan sebagian nama (minimal 4 huruf).
4. Ekor `feat.`, `ft.`, `featuring` dan sisa judul unggahan (official video, official audio, lyric video, lyrics, visualizer, video klip, lirik) dibuang.
5. Tanda baca dibuang. Kalau hasilnya kosong, dipakai huruf aslinya.

Dua lagu dianggap versi yang sama kalau `videoId` sama, atau judul intinya sama dan salah satu syarat ini terpenuhi:

- ada artis yang sama,
- salah satunya bertipe VIDEO,
- salah satunya bertanda turunan: cover, remix, karaoke, nightcore, sped up, slowed, reverb, 8d, lyrics, lyric video, lirik, video lirik.

"Live", "official video", dan "acoustic" bukan tanda turunan lintas artis, jadi "Stay (Live)" milik artis lain tetap lagu yang berbeda.
`ytmusic-api` selalu mengisi `type: 'SONG'` untuk hasil radio, jadi aturan VIDEO jarang bekerja di radio. Deteksi di radio bergantung pada judul dan artis.

Kemiripan dua lagu berbeda:

- `coSimilarity`: muncul bersama di radio. Hitungan langsung `1 - 0.5^jumlah`, ditambah tetangga bersama (Jaccard, dikecilkan), digabung dengan noisy-OR. `null` kalau tidak ada bukti.
- `tagSimilarity`: kosinus antar label. `null` kalau salah satu tidak punya label, `0` kalau tidak ada label yang sama.

## Cache lagu dan permintaan radio (Phase 5)

`lib/reco/trackCache.ts` menyimpan metadata lagu, hitungan muncul-bersama, label, dan daftar radio. `lib/reco/radio.ts` (`fetchRadio`) adalah satu-satunya jalan ke `/api/music/up-next`.

- Daftar radio yang berumur kurang dari 24 jam dipakai dari cache, tanpa request.
- Request gagal (status bukan 2xx, jaringan putus, isi rusak): coba lagi sekali setelah 0,8 detik. Kalau tetap gagal, dipakai daftar lama dari cache, kalau tidak ada hasilnya kosong. Tidak pernah ada lagu karangan.
- Jawaban 200 dengan daftar kosong tidak diulang dan tidak disimpan.
- Dua pemanggil untuk lagu yang sama berbagi satu request.
- Setiap daftar radio mencatat muncul-bersama dua arah antara lagu asal dan isi daftar. Tiap lagu menyimpan paling banyak 30 pasangan terkuat.
- Batas: 1500 lagu (dipotong ke 90%, yang paling lama dilihat dibuang dulu), 300 daftar radio, daftar radio paling lama 30 hari.
- Yang disimpan hanya data asli. `core` dan `artistKeys` dihitung ulang saat dibaca. Data rusak atau asing membuat cache mulai kosong.
- Simpan ditunda 2 detik dan digabung. Kalau `localStorage` penuh, cache dipotong ke separuh yang lebih baru lalu dicoba sekali lagi.

## Penilaian kandidat (Phase 5)

Kode di `lib/reco/score.ts`. Bobot awal (bukan formula Spotify, hanya titik mulai):

| Faktor | Bobot | Sumber data nyata |
|---|---|---|
| Kemiripan genre (pengganti) | 25% | muncul bersama di radio dengan lagu yang baru diputar (bobot 1, 0.7, 0.5 untuk tiga lagu terakhir), kesamaan label, dan label yang disukai pengguna |
| Preferensi artis | 20% | skor artis di profil, penuh di 3 |
| Perilaku mendengar | 25% | skor lagu dikurangi penalti skip, penuh di 3 |
| Konteks lagu sekarang | 15% | artis sama (0.7) atau muncul bersama dengan lagu yang sedang diputar |
| Penemuan / kesegaran | 15% | 1 kalau belum pernah diputar, selain itu naik mendekati 1 dengan paruh waktu 7 hari |

`skor = jumlah(bobot x nilai) / jumlah(bobot faktor yang tidak null)`.
Semua nilai faktor dinormalkan ke 0..1. Semua angka ada di `config.ts` (`weights`, `scoring`).

Aturan yang ditambahkan saat Phase 5:

- Faktor artis dan perilaku bernilai `null` untuk pengguna baru, dan untuk artis atau lagu yang belum pernah disentuh pengguna. "Belum tahu" tidak dianggap "tidak suka".
- Faktor konteks `null` kalau tidak ada lagu yang sedang diputar.
- Kandidat yang genre, artis, perilaku, dan konteksnya semua `null` (hanya faktor penemuan yang ada) mendapat skor 0. Lagu baru tanpa bukti kecocokan tidak boleh menjadi peringkat satu.
- Urutan: skor tertinggi dulu, lalu cakupan data lebih besar, lalu urutan asli.
- Penilaian sudah dipanggil dari layar oleh acak pintar lewat `lib/reco/shuffleTaste.ts`, tanpa faktor penemuan (lihat bagian Shuffle). Smart Queue memakainya penuh di Phase 7.

## Anti-ulang (Phase 6, sudah terpasang di radio)

Kode: `lib/reco/antiRepeat.ts`. Dipanggil lewat `screenRadio` oleh dua tempat di `MusicProvider.tsx`: radio otomatis saat antrean hampir habis, dan tombol mulai radio. Fungsinya diberikan ke `appendRadioContinuation` (`lib/metrolist/queue.ts`) lewat parameter `screen`. Urutan kerja: saring preferensi (sembunyikan video), buang `videoId` yang sudah ada di antrean, jalankan anti-ulang, baru potong sesuai batas jumlah.

Nilai awal, semuanya di `config.antiRepeat` dan bisa diatur:

- Lagu yang diputar dalam 50 lagu terakhir atau dalam 6 jam terakhir tidak boleh masuk lagi. Salah satu syarat sudah cukup.
- Versi lain dari lagu yang sama dibuang, memakai `isSameSong` dari `similarity.ts`. Ini berlaku terhadap lagu yang ada di antrean (termasuk yang sudah lewat), lagu yang baru diputar, dan lagu yang di-skip.
- Lagu yang di-skip dalam 24 jam terakhir, beserta semua versinya, tidak muncul lagi.
- Setiap lagu yang dibuang punya satu alasan: `in_queue`, `same_song_in_queue`, `recent_skip`, `recent_play`, `same_song_recent`, atau `duplicate`. Pemeriksaan berjalan dalam urutan itu, jadi alasan yang tercatat selalu yang paling kuat.
- Kalau setelah disaring tersisa kurang dari 3 lagu, lagu yang diputar cukup lama lalu boleh masuk lagi sampai genap 3. Hanya `recent_play` dan `same_song_recent` yang dilonggarkan. Lagu di antrean, lagu yang di-skip, dan duplikat tidak pernah dilonggarkan. Tujuannya supaya radio tidak kosong.
- Jarak artis (`spaceArtists`): artis yang sama berjarak minimal 3 posisi, artinya tidak boleh muncul di 2 posisi berikutnya, dan paling banyak 2 lagu dalam 10 posisi berurutan. Duet dan artis dengan id YouTube yang sama dihitung sebagai artis yang sama. Lagu-lagu terakhir di antrean ikut dihitung, jadi lagu pertama dari radio tidak berasal dari artis yang sama dengan lagu yang sedang diputar.

Cara kerja pengatur jarak artis:

- Tidak pernah membuang lagu. Urutan dari radio dipertahankan sebisa mungkin: setiap posisi diisi lagu pertama yang masih memenuhi aturan.
- Artis yang lagunya tidak akan muat lagi di sisa posisi diutamakan lebih dulu, supaya daftar tidak berakhir dengan artis yang sama dua kali.
- Kalau daftar memang tidak bisa memenuhi aturan, misalnya 6 lagu satu artis dari 12 lagu, aturan dilonggarkan bertahap: batas per 10 lagu dinaikkan dulu, lalu jarak dipendekkan, tidak pernah di bawah "tidak dua kali berurutan". Jarak tidak dipendekkan selama hitungan masih memungkinkannya.
- Kalau semua lagu dari satu artis, urutan asli dipertahankan.
- Untuk daftar yang artisnya tersebar secukupnya, hasilnya tidak pernah memuat artis yang sama berurutan. Ini diuji dengan 400 daftar acak berbenih di `antiRepeat.test.ts`.

## Shuffle (Phase 6)

Kode: `lib/reco/shuffle.ts` (mengurutkan) dan `lib/reco/shuffleTaste.ts` (menyambung ke selera). Dua mode, `standard` dan `smart` (tipe `ShuffleMode` di `types.ts`, nilai ketiganya `off`).

Tombol Acak di pemutar tetap satu tombol, tanpa pemilih mode. Mode yang dipakai saat Acak menyala diatur oleh satu nilai di `config.ts`, `defaultShuffleMode`, bawaannya `smart`. Kalau diubah ke `standard`, tombol Acak kembali ke acak biasa tanpa mengubah kode lain.

- **Acak biasa** (`standardShuffle`): Fisher-Yates, setiap lagu tepat sekali, lagu yang sedang diputar tetap di depan, selera tidak dipakai. Langkahnya sama persis dengan yang dulu ada di `queue.ts`; sekarang `queue.ts` memakai `fisherYates` dan `standardShuffle` dari `shuffle.ts`, jadi hanya ada satu sumber. Saat Acak dimatikan, urutan awal kembali.
- **Acak pintar** (`smartShuffle`, bawaan tombol Acak):
  1. Setiap lagu mendapat kunci acak berbobot (Efraimidis-Spirakis) dengan berat `exp(kecocokan / suhu)`, suhu 0.35, kecocokan dibatasi 0 sampai 1. Lagu yang cocok cenderung di depan, tapi urutannya tidak bisa ditebak. Suhu lebih rendah mengikuti selera lebih ketat, suhu lebih tinggi mendekati acak biasa.
  2. Lagu yang baru diputar dipindah ke belakang.
  3. Sisanya dicampur per jendela 10 posisi: sekitar 70% lagu yang sudah dikenal dan 30% lagu baru (`knownShare`). Porsi lagu baru dibatasi jumlah lagu baru yang benar-benar ada, jadi 2 lagu baru di antara 50 lagu tersebar dan tidak menumpuk di depan. Kalau isinya hanya satu jenis, tidak ada pencampuran paksa.
  4. Jarak artis dirapikan dengan `spaceArtists` yang sama seperti anti-ulang, dan lagu yang sedang diputar ikut dihitung.
  Mesin ini menerima `fit(lagu)` (0 sampai 1), `known(lagu)`, dan daftar lagu yang baru diputar sebagai masukan, jadi tidak menyimpan apa pun dan tidak menghitung selera sendiri.

### Penyambung selera (`shuffleTaste.ts`)

- `fit` adalah skor dari `score.ts` tanpa faktor penemuan: genre, artis, perilaku, dan konteks, dengan bobot dari `config.weights`. Faktor penemuan dibuang karena acak pintar sudah punya campuran lagu dikenal dan baru sendiri, dan "belum pernah diputar" tidak berkata apa pun soal cocok atau tidak. Lagu tanpa bukti kecocokan sama sekali bernilai 0.
- Untuk pengguna baru (kurang dari 20 kejadian), faktor artis dan perilaku belum dipercaya, jadi kecocokan hanya datang dari genre dan konteks. Tanpa data sama sekali, semua lagu bernilai 0 dan hasilnya acak biasa dengan artis yang disebar.
- Konteks memakai lagu yang sedang diputar dan dua lagu sebelumnya, dengan bobot 1, 0.7, dan 0.5 seperti penilaian kandidat.
- `known` berarti lagu itu pernah diputar atau dilewati: ada di riwayat putar, di 50 putaran terakhir profil, atau punya skor lagu atau skor skip di profil.
- `recent` memakai aturan yang sama dengan anti-ulang: 50 lagu terakhir atau 6 jam terakhir, dihitung dari riwayat putar.
- Data diambil dari profil (`getProfile()`), riwayat putar (`historyRef` di `MusicProvider`), dan cache lagu (`getTrackCache()`). Lagu yang belum ada di cache dibuatkan data kosong dari lagu itu sendiri, tanpa menebak apa pun.
- `queue.ts` tidak tahu soal selera. Ia menerima fungsi `ShuffleStrategy` sebagai parameter: `toggleShuffleQueue(state, rng, strategy)` dan `playTrackInQueue(state, track, context, rng, strategy)`. Tanpa strategi, perilakunya sama seperti sebelumnya, jadi `queue.ts` tetap bisa dites sendiri. `MusicProvider` memberikan `shuffleForQueue`.
- Lagu yang naik dari antrean saat Acak menyala dicatat dengan sumber `smart_shuffle` (atau `shuffle` kalau `defaultShuffleMode` diubah ke `standard`). Lagu dari radio tetap `radio`, dan lagu yang diketuk pengguna tetap `user`.
- Waktu hitung, diukur di mesin uji tanpa GPU: sekitar 9 ms untuk 500 lagu dan 29 ms untuk 1500 lagu. Pengukuran di HP dikerjakan di Phase 9.
- Tombol "Shuffle" di Jelajah, Disukai, playlist, dan album tidak diubah. Tombol itu memilih lagu awal secara acak lalu memutar berurutan. Kalau Acak di pemutar sedang menyala, daftarnya ikut diacak pintar.

## Smart Queue (Phase 7)

Kode: `lib/reco/smartQueue.ts` (memilih), `lib/reco/recHistory.ts` (riwayat), `appendToQueueEnd` di `lib/metrolist/queue.ts` (menambah), dan `runSmartQueue` di `MusicProvider.tsx` (menyambung semuanya). Blok radio otomatis lama di `syncTrackData` sudah diganti oleh ini. Tombol mulai radio (`startRadio`) tidak berubah.
Pengumpul kandidat (`gatherCandidates`) dan pemilih yang menyebar artis (`takeDiverse`) bisa dipakai di luar antrean: rak Beranda memakai keduanya. Tampilannya ada di bagian "Judul Rekomendasi di antrean", "Rak Beranda", dan "Antrean tersimpan" di bawah.

Kapan jalan:

1. Sisa antrean setelah lagu yang diputar 2 lagu atau kurang (`triggerRemaining`), sekali per lagu.
2. Kalau masih ada lagu yang menunggu, jalan 8 detik setelah lagu mulai (`delayAfterStartMs`). Pindah lagu sebelum itu membatalkan jadwalnya, jadi melewati lagu cepat-cepat tidak memakai request.
3. Kalau tidak ada lagu yang menunggu, jalan langsung, supaya "Berikutnya" tidak pernah buntu.
4. Tidak jalan kalau "Radio otomatis" di Pengaturan mati.
5. Kalau saat radio datang antrean sudah terisi lagi (pengguna menambah lagu atau memulai radio sendiri), tidak ada yang ditambahkan.

Kandidat:

- Radio lagu yang diputar. Satu request per pergantian lagu, disimpan 24 jam, diulang sekali kalau gagal.
- Radio 2 lagu sebelumnya, hanya dari cache. Tidak ada request tambahan.
- Lagu dari cache milik 5 artis teratas di profil (`favoriteArtists`), dan lagu yang muncul bersama lagu-lagu itu.
- Urutan masuk: radio dulu, lalu artis favorit. Maksimal 150 (`maxCandidates`). Lagu VIDEO dibuang kalau "Sembunyikan versi video" menyala.

Penyaringan memakai `screenCandidates` di `antiRepeat.ts`, aturan yang sama dengan radio (lihat bagian Anti-ulang): lagu yang sudah di antrean, versi lain darinya, lagu yang baru diputar, dan lagu yang di-skip dalam 24 jam dibuang. Kalau tersisa kurang dari 3, alasan yang lunak dilonggarkan supaya antrean tidak kosong.

Pemilihan:

1. Nilai lewat `score.ts` terhadap lagu sekarang dan 2 lagu sebelumnya (bobot 1, 0,7, 0,5).
2. Sampling berbobot `exp(skor / 0,3)` (`temperature`): lagu bernilai tinggi lebih sering terpilih, tapi hasilnya tidak selalu sama.
3. Maksimal 2 lagu per artis di antara 10 pilihan (`artistMaxPer10`).
4. Jarak artis (`spaceArtists`) dengan 9 lagu terakhir di antrean sebagai pembanding, jadi lagu pertama dari rekomendasi tidak berartis sama dengan lagu terakhir di antrean.

Hasilnya 10 lagu (`addCount`), ditambahkan di belakang antrean dan di belakang urutan aslinya (`appendToQueueEnd`). Lagu yang sudah ada tidak bergeser, termasuk yang dipilih atau disisipkan pengguna. Lagu yang naik dari rekomendasi dicatat dengan sumber `recommendation`.

Kalau API gagal: tidak ada lagu contoh. Radio diulang sekali. Kalau tetap gagal, antrean pintar memakai cache dan profil saja (kosong untuk pengguna baru) dan mencoba lagi di lagu berikutnya. Selama itu, di lagu terakhir tidak ada tujuan untuk "Berikutnya". Sifat ini sudah ada sebelum Phase 7.
Pengguna baru (kurang dari 20 event, `coldStartEvents`): skor hampir sama untuk semua kandidat, jadi hasilnya mendekati undian biasa dari radio.

## Riwayat rekomendasi (Phase 7)

Satu catatan per lagu yang ditambahkan antrean pintar: waktu, asal kandidat (`radio`, `co_occurrence`, `profile`, `home`), dan hasil. Hasil hanya maju: kosong, lalu `played`, lalu `completed` atau `skipped`. Hasil diambil dari event log aktivitas yang sumbernya `recommendation`, jadi lagu yang diketuk sendiri tidak pernah dihitung. Catatan yang sudah berakhir tidak ditulis ulang kalau lagunya diputar lagi nanti.
Disimpan di `rmusic_rec_history_v1`, 1000 catatan terbaru, simpan tertunda 1,5 detik dan langsung saat halaman disembunyikan.

## Label asal lagu (Phase 7)

Genre tidak ada di API, jadi penggantinya adalah label tempat lagu ditemukan (`lib/reco/labels.ts`):

- `vibe:<id>` untuk kartu Vibes di Cari: hiphop, pop, chill, electronic, rnb, party.
- `mood:<id>` untuk chip suasana di Beranda (relax, energize, focus, workout, commute, sad), "Suasana lain" di Cari, dan ubin Mood & Genre di Jelajah. Genre yang punya kartu Vibes memakai label `vibe:` yang sama di Jelajah, supaya sinyalnya tidak terbelah.

Hasil Cari, Beranda, dan Jelajah masuk ke cache lagu lewat `remember(tracks, { tag })`. Saat lagu diputar, label yang paling sering menempel di lagu itu (`topTag`) dicatat sebagai `ctx` sesi dengar. `profile.ts` menaikkan skor label itu kalau lagunya diselesaikan, diulang, atau disukai, dan faktor label di `score.ts` membacanya.

## Judul Rekomendasi di antrean (Phase 7)

Kode: `lib/reco/queueLabels.ts` (aturan, + test), `components/NowPlayingSheet.tsx` (tampilan), `MusicProvider.tsx` (daftar id).

Antrean pintar mengingat `videoId` lagu yang ditambahkannya (`recommendedIds`). Di panel antrean, setiap rangkaian tak terputus dari lagu-lagu itu diberi satu judul di atasnya: "Rekomendasi", dengan keterangan "Dipilih dari lagu yang sedang diputar dan seleramu". Baris lagu tidak diubah. Tidak ada garis warna atau lencana di tiap baris.

- Lagu pilihan pengguna di antara dua lagu rekomendasi memotong rangkaian, jadi rangkaian sesudahnya mendapat judulnya sendiri.
- Judul tidak tampil selama kolom cari antrean berisi teks, karena daftar yang disaring tidak berurutan lagi.
- Lagu yang keluar dari antrean ikut keluar dari daftar id (`pruneRecommended`).
- "Play Next" pada lagu rekomendasi melepas lagu itu (`releaseRecommended`): pengguna sudah memilihnya sendiri, jadi judul tidak lagi di atasnya.
- Mengetuk baris di dalam antrean hanya pindah lagu. Label tidak berubah.
- Memulai antrean sendiri (mengetuk lagu dari hasil Cari, rak, atau daftar) mengosongkan seluruh daftar id, karena isi antrean itu pilihan pengguna.
- Lagu yang ditandai tetap dicatat dengan sumber `recommendation` di log aktivitas, seperti sebelumnya.

## Rak Beranda (Phase 7)

Beranda punya tiga rak: "Sering kamu putar", "Rekomendasi untukmu", dan "Sedang tren". "Rekomendasi untukmu" menggantikan "Pilihan cepat". Kode: `lib/reco/homeShelves.ts` (+ test), dipanggil dari `HomeView.tsx`.

Rak ini memakai kandidat dan lima faktor penilaian yang sama dengan antrean pintar, untuk halaman yang dilihat dan bukan antrean yang terisi sendiri:

- Sumber: daftar radio dari cache untuk 3 lagu yang terakhir diputar dan 3 lagu dengan skor tertinggi di profil (`homeShelf.recentSeeds`, `favouriteSeeds`), daftar yang sudah lewat 24 jam boleh dipakai, ditambah lagu di cache milik artis favorit. Tidak ada request baru dan tidak ada lagu karangan.
- Urutan: skor tertinggi dulu, tanpa undian. Rak yang sama muncul di setiap kunjungan sampai riwayat, favorit, atau cache berubah.
- Disaring dengan aturan anti-ulang: tanpa lagu yang baru diputar atau di-skip dan tanpa versi lain dari lagu itu. Lagu yang sudah tampil di tempat lain di halaman yang sama (akses cepat, "Sering kamu putar", "Sedang tren") dan versi lainnya juga tidak masuk. Tidak ada pelonggaran: rak yang pendek tetap pendek.
- Paling banyak 12 lagu (`homeShelf.limit`), 2 per artis, artis disebar.
- Kurang dari 4 lagu (`homeShelf.minTracks`): rak disembunyikan. Pengguna baru atau cache yang masih kosong tidak melihat rak, bukan melihat rak karangan.
- Tanpa riwayat putar rak tidak dihitung. Ini juga membuat render pertama sama di server dan di HP.
- Mengetuk kartu memutar lagu itu dengan isi rak sebagai antrean, sumber `user`. Rak tidak mencatat riwayat rekomendasi, dan antrean dari rak tidak diberi judul "Rekomendasi".
- Kartu sorotan di atas dan kondisi halaman kosong tetap memakai `quickPicks`, jadi Beranda pengguna baru tidak berubah.

## Antrean tersimpan (Phase 7)

Kode: `lib/reco/queueStore.ts` (+ test), disambung di `MusicProvider.tsx`. Tujuannya: app yang ditutup atau dimatikan sistem terbuka lagi dengan daftar yang sama dan lagu terakhir sudah siap di mini player.

Yang disimpan di `rmusic_queue_v1`: antrean dalam urutan putar, urutan asli (untuk mematikan Acak), posisi lagu yang sedang diputar di daftar, Acak, Ulangi, dan id lagu yang ditambahkan antrean pintar (supaya judul "Rekomendasi" ikut kembali). Posisi detik di dalam lagu tidak disimpan.

Saat menyimpan:

- Paling banyak 200 lagu (`limits.storedQueue`). Antrean yang lebih panjang disimpan sebagai jendela di sekitar lagu yang diputar: 20 lagu di belakangnya, sisanya di depannya.
- Simpan ditunda 1 detik setelah perubahan terakhir, dan langsung saat halaman disembunyikan atau ditutup. Antrean kosong menghapus kuncinya.
- Kalau `localStorage` penuh, dicoba sekali lagi dengan 50 lagu di sekitar lagu yang diputar.

Saat app dibuka:

- Data dibaca dan diperiksa (`sanitizeQueue`): hanya versi 1, posisi harus bilangan bulat di dalam daftar dan menunjuk lagu yang sah. Lagu rusak atau dobel dibuang dan posisi disesuaikan. Mode Ulangi yang tidak dikenal menjadi mati, nilai Acak yang bukan benar atau salah menjadi mati. Data yang rusak seluruhnya diabaikan dan app terbuka seperti biasa.
- Pemulihan hanya jalan kalau antrean masih kosong.
- Lagu terakhir di-cue, tidak diputar: mini player tampil dalam keadaan jeda dan tidak ada suara. Lagu mulai dari awal saat pengguna menekan putar.
- Selama lagu itu belum diputar: tidak ada event `play`, tidak ada tambahan di riwayat putar atau riwayat rekomendasi, dan antrean pintar tidak meminta radio, walau tidak ada lagu yang menunggu. Saat pengguna menekan putar, lagu dihitung satu kali dengan sumbernya semula (`recommendation` kalau lagu itu memang hasil rekomendasi), dan antrean pintar bekerja seperti biasa.
- Kalau pengguna memilih lagu lain atau menekan "Berikutnya" sebelum menekan putar, lagu yang dipulihkan tidak pernah dihitung.
- Kalau pengguna menekan putar sebelum pemutar YouTube siap, lagu dimuat dan diputar begitu pemutar siap, dan dihitung satu kali.
- Lirik lagu itu tetap diambil saat app dibuka, satu request seperti saat lagu biasa mulai.

Batas pengujian: sandbox tidak bisa menjangkau YouTube, jadi alur ini diuji di browser dengan pemutar YouTube tiruan yang meniru `cueVideoById`, `loadVideoById`, `playVideo`, dan `pauseVideo`. Perilaku `cueVideoById` di pemutar asli di HP belum teramati. Phase 9 mengukurnya di HP.

## Penyimpanan

| Tabel di prompt | Di RMusic | Kunci `localStorage` | Batas |
|---|---|---|---|
| users | satu profil lokal per HP | (tidak perlu) | - |
| listening_history | log aktivitas + riwayat lama | `rmusic_activity_v1`, `sonora_play_history_v1` | 3000 event, 500 lagu |
| user_preferences | profil turunan | `rmusic_profile_v1` | dibangun ulang dari log kalau rusak |
| liked_songs | sudah ada | `sonora_liked_tracks_v1` | - |
| playlists | sudah ada | `sonora_user_playlists_v1` | - |
| recommendation_history | lagu yang direkomendasikan + hasilnya | `rmusic_rec_history_v1` | 1000 |
| playback_queue | antrean terakhir, dipulihkan saat app dibuka | `rmusic_queue_v1` | 200 lagu |
| (cache) | metadata dan radio | `rmusic_track_cache_v1` | 1500 lagu, 24 jam untuk radio |

Ukuran cache lagu sudah diukur dengan 1452 lagu dan 300 daftar radio buatan yang bentuknya sama dengan data asli (sampul googleusercontent, artis berulang, 12 sampai 20 lagu per radio): 970 ribu karakter, rata-rata 448 karakter per lagu, 6,6 pasangan muncul-bersama per lagu.
Batas terburuk (1500 lagu, tiap lagu 30 pasangan) kira-kira 1,6 juta karakter, hitungan kasar. Batas `localStorage` sekitar 5 juta karakter untuk seluruh data aplikasi.
Ukuran gabungan semua kunci belum diukur, diukur di Phase 9. Kalau penuh, data tertua dipotong dulu.

- "Hapus riwayat putar" di Pengaturan menghapus riwayat lama, log aktivitas, profil, cache lagu, riwayat rekomendasi, dan antrean tersimpan. Antrean yang sedang berjalan di layar tidak berhenti, dan disimpan lagi saat berubah.
- Backup/Restore membawa log aktivitas dan riwayat rekomendasi (`recommendations`). Profil dan cache dibangun ulang. Antrean tersimpan tidak ikut backup: ia hanya mengembalikan keadaan pemutar di HP yang sama.

## Performa

- Request API: paling banyak 1 request radio per pergantian lagu, hanya saat antrean hampir habis, dan 8 detik setelah lagu mulai kalau masih ada lagu yang menunggu.
  Radio yang sudah diambil disimpan 24 jam. Request yang gagal diulang sekali (jadi paling banyak 2).
- Satu putaran antrean pintar (`pickRecommendations`), diukur di mesin uji tanpa GPU dengan 1500 lagu di cache, 3 radio berisi 50 lagu, 1000 event, dan 300 riwayat putar: median 0,9 ms, persentil 95 sebesar 5,3 ms, terlama 9,5 ms dari 200 putaran. Pengukuran di HP dikerjakan di Phase 9.
- Simpan ke `localStorage` ditunda dan digabung (1-2 detik) supaya tidak menulis tiap detik.

## File per phase

| Phase | File |
|---|---|
| 2 | `docs/rekomendasi-arsitektur.md`, `lib/reco/types.ts`, `lib/reco/config.ts` |
| 3 | `lib/reco/activity.ts` (+ test), hook di `MusicProvider.tsx`, batas riwayat di `storage.ts` |
| 4 | `lib/reco/profile.ts` (+ test) |
| 5 | `lib/reco/similarity.ts`, `lib/reco/score.ts`, `lib/reco/trackCache.ts`, `lib/reco/radio.ts`, `lib/reco/noFakeData.test.ts` (+ test); fallback `SEED_TRACKS` dihapus dari `app/api/music/up-next` dan `home`; `ChartsView.tsx` dan `MusicProvider.tsx` disesuaikan |
| 6 | `lib/reco/antiRepeat.ts`, `lib/reco/shuffle.ts`, `lib/reco/shuffleTaste.ts` (+ test); `lib/metrolist/queue.ts` (parameter `screen` dan `ShuffleStrategy`, memakai `shuffle.ts`), `MusicProvider.tsx` (dua titik radio, tombol Acak, pemutaran saat Acak menyala); `defaultShuffleMode` di `config.ts` |
| 7 (bagian 1) | `lib/reco/smartQueue.ts`, `lib/reco/recHistory.ts`, `lib/reco/labels.ts` (+ test); `screenCandidates` di `antiRepeat.ts`, `weightedOrder` di `shuffle.ts`, `all()` dan `topTag` di `trackCache.ts`, `ctx` di `activity.ts`, `appendToQueueEnd` di `lib/metrolist/queue.ts`; `MusicProvider.tsx` (antrean pintar, sumber `recommendation`, backup dan hapus), `SearchView.tsx`, `HomeView.tsx`, `ChartsView.tsx` (hasil masuk cache dengan label) |
| 7 (bagian 2) | `lib/reco/queueLabels.ts`, `lib/reco/queueStore.ts`, `lib/reco/homeShelves.ts` (+ test); `homeShelf` di `config.ts`, `StoredQueue` di `types.ts`, `gatherCandidates` dan `takeDiverse` diekspor dari `smartQueue.ts`; `MusicProvider.tsx` (daftar id rekomendasi, simpan dan pulihkan antrean, lagu pulihan hanya di-cue), `NowPlayingSheet.tsx` (judul "Rekomendasi"), `HomeView.tsx` (rak "Rekomendasi untukmu" menggantikan "Pilihan cepat") |
| 8 | test skenario di `lib/reco/*.test.ts`, klik-tes Playwright |
| 9 | pengukuran request, waktu hitung, ukuran penyimpanan |
