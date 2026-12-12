# RMusic: arsitektur mesin rekomendasi

Status: Phase 2 (rancangan). Belum terhubung ke app.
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
  |      trackCache.ts <---- hasil /api/music/up-next, search, home (cache 24 jam)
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

## Penilaian kandidat (Phase 5)

Bobot awal (bukan formula Spotify, hanya titik mulai):

| Faktor | Bobot | Sumber data nyata |
|---|---|---|
| Kemiripan genre (pengganti) | 25% | muncul bersama di radio dengan lagu terakhir, kesamaan label |
| Preferensi artis | 20% | skor artis di profil |
| Perilaku mendengar | 25% | skor lagu dikurangi penalti skip |
| Konteks lagu sekarang | 15% | artis sama atau muncul bersama dengan lagu yang sedang diputar |
| Penemuan / kesegaran | 15% | belum pernah diputar, atau lama tidak diputar |

`skor = jumlah(bobot x nilai) / jumlah(bobot faktor yang tidak null)`.
Semua nilai faktor dinormalkan ke 0..1.

## Anti-ulang (Phase 6)

Nilai awal (bisa diatur):

- Lagu yang diputar dalam 50 lagu terakhir atau 6 jam terakhir dilewati.
- Versi lain dari lagu yang sama dibuang. Judul inti dibuat dengan cara:
  huruf kecil, isi `(...)` dan `[...]` dibuang, akhiran setelah ` - ` yang berisi kata versi dibuang
  (live, remix, cover, acoustic, sped up, slowed, reverb, lyrics, lyric video, official video, audio,
  remaster, version, edit, instrumental, karaoke, nightcore, 8d), `feat./ft.` dibuang.
  Dua lagu dianggap versi sama kalau judul intinya sama dan ada artis yang sama,
  atau judul intinya sama dan salah satunya bertipe VIDEO.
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

Perkiraan total di bawah 1 MB (batas `localStorage` sekitar 5 MB). Kalau penuh, data tertua dipotong dulu.

- "Hapus riwayat" di Pengaturan juga menghapus log, profil, riwayat rekomendasi, dan antrean.
- Backup/Restore membawa log dan riwayat rekomendasi. Profil dan cache dibangun ulang.

## Performa

- Request API: paling banyak 1 request radio per pergantian lagu, hanya saat antrean hampir habis.
  Radio yang sudah diambil disimpan 24 jam.
- Penilaian 150 kandidat: perkiraan di bawah 5 ms. Belum diukur, diukur di Phase 9.
- Simpan ke `localStorage` ditunda dan digabung (1-2 detik) supaya tidak menulis tiap detik.

## File per phase

| Phase | File |
|---|---|
| 2 | `docs/rekomendasi-arsitektur.md`, `lib/reco/types.ts`, `lib/reco/config.ts` |
| 3 | `lib/reco/activity.ts` (+ test), hook di `MusicProvider.tsx`, batas riwayat di `storage.ts` |
| 4 | `lib/reco/profile.ts` (+ test) |
| 5 | `lib/reco/similarity.ts`, `lib/reco/score.ts`, `lib/reco/trackCache.ts` (+ test); hapus fallback `SEED_TRACKS` di `app/api/music/up-next` dan `home` |
| 6 | `lib/reco/antiRepeat.ts`, `lib/reco/shuffle.ts` (+ test); pilihan shuffle di pemutar |
| 7 | `lib/reco/smartQueue.ts`, `lib/reco/queueStore.ts`; label antrean; rak Beranda |
| 8 | test skenario di `lib/reco/*.test.ts`, klik-tes Playwright |
| 9 | pengukuran request, waktu hitung, ukuran penyimpanan |
