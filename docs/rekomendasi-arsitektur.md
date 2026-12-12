# RMusic: arsitektur mesin rekomendasi

Status: Phase 5 selesai. Phase 6 sampai 9 masih rancangan.
Sudah terhubung ke app: pencatat aktivitas (Phase 3), profil selera (Phase 4), cache lagu dan permintaan radio (Phase 5).
Sudah ada tapi belum dipakai antrean: kemiripan lagu dan penilaian kandidat (Phase 5). Urutan putar belum berubah, itu mulai di Phase 6 dan 7.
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

Hasil `search` dan `home` baru masuk ke cache lagu di Phase 7. Sampai saat itu hanya radio yang mengisinya.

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
- Penilaian belum dipanggil dari antrean. Itu dimulai di Phase 6 dan 7.

## Anti-ulang (Phase 6)

Nilai awal (bisa diatur):

- Lagu yang diputar dalam 50 lagu terakhir atau 6 jam terakhir dilewati.
- Versi lain dari lagu yang sama dibuang, memakai `isSameSong` dari `similarity.ts` (aturan lengkap ada di bagian Kemiripan lagu dan versi lain).
- Artis yang sama minimal berjarak 3 lagu, dan paling banyak 2 lagu per 10 lagu.
- Lagu yang di-skip diberi jeda 24 jam sebelum boleh direkomendasikan lagi.
- Tidak ada lagu yang sama dua kali dalam satu antrean.

## Shuffle (Phase 6)

- **Acak biasa**: Fisher-Yates, tanpa duplikat, lagu yang sedang diputar tetap di depan. Tidak memakai selera.
- **Acak pintar**: urutan acak berbobot (Efraimidis-Spirakis), berat = `exp(skor / suhu)` dengan suhu 0.35,
  jadi lagu yang cocok lebih sering di depan tapi urutannya tidak bisa ditebak.
  Lalu jarak artis dirapikan dan lagu yang baru diputar dipindah ke belakang.
  Campuran target: sekitar 70% lagu yang sudah dikenal dan 30% lagu baru.

## Smart Queue (Phase 7)

1. Pemicu: sisa antrean 2 lagu atau kurang, sekali per lagu, berjalan 8 detik setelah lagu mulai.
2. Kandidat: radio dari lagu sekarang dan 2 lagu terakhir (dari cache, hanya yang belum ada yang diambil),
   ditambah lagu yang muncul bersama dengan artis favorit. Maksimal 150 kandidat.
3. Saring dengan anti-ulang, "Sembunyikan video", dan isi antrean.
4. Nilai, lalu pilih 10 lagu lewat sampling berbobot dengan jarak artis.
5. Tambahkan di belakang antrean dengan sumber `recommendation`. Baris antrean diberi label "Rekomendasi".
6. Lagu yang dipilih atau disisipkan pengguna tidak pernah digeser.
7. Kalau API gagal: tidak ada lagu contoh. Coba lagi sekali di lagu berikutnya.
   Kalau tetap gagal, pakai kandidat dari cache dan profil saja.

Antrean disimpan (`rmusic_queue_v1`, tertunda 1 detik) supaya tetap ada setelah app dibuka lagi.

## Rak Beranda (Phase 7, setelah preview disetujui)

| Rak | Isi |
|---|---|
| Rekomendasi untukmu | skor profil saja, kandidat dari cache radio lagu-lagu favorit |
| Mirip lagu terakhir | radio lagu terakhir, sudah disaring anti-ulang dan versi |
| Baru diputar | `buildKeepListening` yang sudah ada |
| Temukan musik | kandidat dengan nilai penemuan tinggi dari artis yang jarang didengar |

## Penyimpanan

| Tabel di prompt | Di RMusic | Kunci `localStorage` | Batas |
|---|---|---|---|
| users | satu profil lokal per HP | (tidak perlu) | - |
| listening_history | log aktivitas + riwayat lama | `rmusic_activity_v1`, `sonora_play_history_v1` | 3000 event, 500 lagu |
| user_preferences | profil turunan | `rmusic_profile_v1` | dibangun ulang dari log kalau rusak |
| liked_songs | sudah ada | `sonora_liked_tracks_v1` | - |
| playlists | sudah ada | `sonora_user_playlists_v1` | - |
| recommendation_history | lagu yang direkomendasikan + hasilnya | `rmusic_rec_history_v1` | 1000 |
| playback_queue | antrean terakhir | `rmusic_queue_v1` | 200 lagu |
| (cache) | metadata dan radio | `rmusic_track_cache_v1` | 1500 lagu, 24 jam untuk radio |

Ukuran cache lagu sudah diukur dengan 1452 lagu dan 300 daftar radio buatan yang bentuknya sama dengan data asli (sampul googleusercontent, artis berulang, 12 sampai 20 lagu per radio): 970 ribu karakter, rata-rata 448 karakter per lagu, 6,6 pasangan muncul-bersama per lagu.
Batas terburuk (1500 lagu, tiap lagu 30 pasangan) kira-kira 1,6 juta karakter, hitungan kasar. Batas `localStorage` sekitar 5 juta karakter untuk seluruh data aplikasi.
Ukuran gabungan semua kunci belum diukur, diukur di Phase 9. Kalau penuh, data tertua dipotong dulu.

- "Hapus riwayat putar" di Pengaturan menghapus riwayat lama, log aktivitas, profil, dan cache lagu. Riwayat rekomendasi dan antrean ikut dihapus setelah Phase 7 menambahkannya.
- Backup/Restore membawa log dan riwayat rekomendasi. Profil dan cache dibangun ulang.

## Performa

- Request API: paling banyak 1 request radio per pergantian lagu, hanya saat antrean hampir habis.
  Radio yang sudah diambil disimpan 24 jam. Request yang gagal diulang sekali (jadi paling banyak 2).
- Penilaian 150 kandidat: perkiraan di bawah 5 ms. Belum diukur, diukur di Phase 9.
- Simpan ke `localStorage` ditunda dan digabung (1-2 detik) supaya tidak menulis tiap detik.

## File per phase

| Phase | File |
|---|---|
| 2 | `docs/rekomendasi-arsitektur.md`, `lib/reco/types.ts`, `lib/reco/config.ts` |
| 3 | `lib/reco/activity.ts` (+ test), hook di `MusicProvider.tsx`, batas riwayat di `storage.ts` |
| 4 | `lib/reco/profile.ts` (+ test) |
| 5 | `lib/reco/similarity.ts`, `lib/reco/score.ts`, `lib/reco/trackCache.ts`, `lib/reco/radio.ts`, `lib/reco/noFakeData.test.ts` (+ test); fallback `SEED_TRACKS` dihapus dari `app/api/music/up-next` dan `home`; `ChartsView.tsx` dan `MusicProvider.tsx` disesuaikan |
| 6 | `lib/reco/antiRepeat.ts`, `lib/reco/shuffle.ts` (+ test); pilihan shuffle di pemutar |
| 7 | `lib/reco/smartQueue.ts`, `lib/reco/queueStore.ts`; label antrean; rak Beranda |
| 8 | test skenario di `lib/reco/*.test.ts`, klik-tes Playwright |
| 9 | pengukuran request, waktu hitung, ukuran penyimpanan |
