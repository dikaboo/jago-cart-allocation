# Jago Cart · Panduan Sistem Desain & Interaksi Dashboard

**Usulan untuk Preview.** Saat pergantian sesi malam (`18.00–22.30 WIB`), admin Depot Bekasi Selatan perlu menjawab tiga pertanyaan dalam **3 detik pertama**:
1. **Siapa yang boleh memilih cart sekarang?** (Fase aktif & status jendela pemilihan)
2. **Kapan batas waktu berikutnya?** (Jam tutup sesi & sisa waktu hitung mundur)
3. **Siapa yang menunggu tindakan admin?** (Replacement terbuka, cart terdampak, atau verifikasi akun baru)

Dokumen ini menata ulang hierarki UI/UX, token visual, perilaku komponen kontekstual, serta spesifikasi **smooth animations & micro-interactions** agar dashboard terasa responsif, tenang, dan presisi layaknya alat operasional modern.

---

## 1. Prinsip Utama & Arah Visual

Mengadaptasi pola kerja **Shopify Polaris** yang disesuaikan dengan ritme operasional depot: navigasi kiri yang stabil, satu tindakan utama per layar, tabel/daftar yang mudah dipindai cepat, dan panel detail samping (*slide-over drawer*) yang mempertahankan posisi kerja admin.
Referensi pola dasar: [Polaris Page](https://shopify.dev/docs/api/app-home/latest/web-components/layout-and-structure/page) · [Polaris Web Components](https://shopify.dev/docs/api/app-home/latest/web-components)

### Evaluasi dari Preview Saat Ini → Target Perubahan
1. **Unifikasi Tema (Menghilangkan Tabrakan "Dua Dunia Visual"):** Di Preview saat ini, kerangka luar memakai warna hijau hutan (`#202620`), tetapi halaman `/login`, tombol logout, dan seluruh isi panel (`Jadwal`, `Cart`, `Pengguna`) masih memakai CSS lama biru terang (`#2563eb`) dengan *nested card* bertumpuk dan font `Arial`. **Solusi:** Satukan seluruh komponen—mulai dari `/login`, layar Mitra, hingga sub-panel Admin—ke satu sistem token dan font `Plus Jakarta Sans` + `JetBrains Mono`.
2. **Prioritas Hierarki Beranda:** Di tampilan lama, empat kartu angka cart memakan ruang terbesar di atas, sementara status fase dan jam sesi berada di bawah. Padahal saat mitra bertanya *"kok belum bisa pilih?"*, informasi jadwal adalah yang pertama dicari. **Solusi:** Naikkan **Banner Fase & Hitung Mundur** ke bagian paling atas Beranda.
3. **Kontekstualisasi Tindakan (Anti-Form Stacking):** Halaman `Cart & alokasi` dan `Pengguna` saat ini membungkus 3 komponen form lama sekaligus di dalam satu kartu besar (*box-in-box*). **Solusi:** Jadikan daftar/tabel bersih sebagai kanvas utama, lalu buka tindakan (ubah status, *manual assignment*, *reassign*, verifikasi) langsung dari **panel samping (*drawer*)** milik baris yang diklik.
4. **Ketenangan Visual pada Update Realtime:** Perubahan data *realtime* tidak boleh menggeser tata letak (*zero layout shift*), memutus ketikan form, atau memindahkan fokus keyboard—melainkan memberi umpan balik visual yang lembut (*subtle highlight & smooth counter*).

---

## 2. Tata Letak Beranda Admin

Susunan desktop (`1440 px`) dengan data ilustrasi operasional:

```text
Jago Cart  /  Depot Bekasi Selatan                    [● Preview]  Andika ▾
────────────────────────────────────────────────────────────────────────────
Beranda          Kamis, 3 Desember 2026 · Siklus Besok (4 Des)
Jadwal sesi      Beranda
Cart & alokasi
Replacement      ┌─────────────────────────────────────────────────────────┐
Pengguna   [1]   │ ● Sesi Regular berlangsung               [Ubah jadwal]  │
Riwayat          │ Ditutup pukul 21.00 WIB · sisa 24 menit                 │
                 │ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░  Regular → Replacement → Daily  │
                 └─────────────────────────────────────────────────────────┘

                 ┌──────────────────┐ ┌──────────────────┐ ┌───────────────┐
                 │ Cart tersedia    │ │ Terisi           │ │ Tidak tersedia│
                 │ 38 dari 140      │ │ 94 cart          │ │ 8 cart      › │
                 │ Siap dipilih     │ │ 67% kapasitas    │ │ Cek kendala   │
                 └──────────────────┘ └──────────────────┘ └───────────────┘

                 Perlu ditindaklanjuti              Jadwal pemilihan (WIB)
                 ┌───────────────────────────────┐  ┌──────────────────────┐
                 │ ● 2 replacement terbuka     › │  │ ● Regular 18.00–21.00│
                 │ ● 1 pendaftaran menunggu    › │  │ ○ Repl.   21.00–21.30│
                 │                               │  │ ○ Daily   21.30–23.00│
                 └───────────────────────────────┘  └──────────────────────┘
```

### Anatomi Beranda
- **Header & Penanda Environment:** Tampilkan identitas depot di kiri dan badge environment (**Preview** / **Testing**) di kanan atas agar admin tidak salah tab saat menguji skenario jadwal. Badge angka kecil di sidebar (mis. `Pengguna [1]`) memberi sinyal antrean tanpa mengganggu fokus.
- **Hero Status Siklus (Bagian Teratas):**
  - Menampilkan **fase aktif**, **tanggal alokasi** (dibuat eksplisit bila siklus untuk hari esok), **batas waktu berikutnya**, serta *stepper* progres singkat (`Regular → Replacement → Daily → Final`).
  - Saat waktu tersisa `< 15 menit` sebelum penutupan jendela, *tone* indikator berubah dari hijau aktif ke kuning pengingat (*amber*).
  - Jika belum ada siklus aktif, tampilkan *empty banner* **"Belum ada jadwal alokasi aktif"** dengan tombol utama **Buat / Atur jadwal**.
- **Kartu Metrik Interaktif (3 Kartu Utama):**
  - Mengutamakan **Cart tersedia (`38 dari 140`)** sebagai angka utama, diikuti **Terisi** dan **Tidak tersedia**.
  - Seluruh kartu bersifat *clickable filter shortcut*: klik **Tidak tersedia (`8 cart ›`)** langsung membuka halaman `Cart & alokasi` dengan filter `Status = Tidak tersedia` aktif. Tampilkan angka `0` secara eksplisit bila hasil memang nol.
- **Panel Antrean ("Perlu ditindaklanjuti"):**
  - Setiap baris adalah tautan tindakan langsung (klik *2 replacement terbuka* → membuka `Replacement` dengan filter sesi terbuka).
  - **Tiga keadaan yang wajib dibedakan tanpa mengandalkan warna saja:**
    1. *Ada antrean:* Ikon indikator + jumlah tebal + panah navigasi `›`.
    2. *Selesai semua:* Ikon centang `✓` + satu baris tenang *"Semua permintaan sudah ditangani."*
    3. *Gagal memuat:* Ikon peringatan `!` + pesan *"Antrean gagal dimuat"* + tombol **Coba lagi** (agar error jaringan tidak pernah disangka antrean kosong).

---

## 3. Arsitektur Halaman Kerja & Alur Kontekstual

| Halaman | Fokus Utama (Tampilan Awal) | Pola Interaksi & Panel Kontekstual |
| :--- | :--- | :--- |
| **Jadwal sesi** | Ringkasan tanggal alokasi, fase aktif, lini masa jam Regular, Replacement otomatis, Daily, dan batas Finalisasi (`WIB`). | Klik **Ubah jadwal** membuka mode edit bertahap yang terisi jam saat ini. Menampilkan *live impact preview* terhadap sesi replacement sebelum konfirmasi simpan. |
| **Cart & alokasi** | Bar pencarian nomor cart/nama, *segmented filter pills* (`Semua`, `Tersedia`, `Terisi`, `Tidak tersedia`, `Terdampak`) + pengalih tampilan **Tabel / Peta Grid**. | Klik baris/chip cart (mis. `BKS-017`) membuka **Slide-over Drawer** di kanan. Penugasan manual (*manual assign*), *reassign*, dan ubah status diletakkan kontekstual di dalam detail cart tersebut. |
| **Replacement** | Daftar sesi yang mengelompokkan **Sesi Terbuka** di bagian atas (dengan sisa waktu) dan riwayat sesi selesai/kedaluwarsa di bawah. | Tombol utama **Buat replacement** membuka *drawer* ringkas (pilih pengguna + cart asal + alasan). Pada sesi selesai, tampilkan cart pengganti yang berhasil diambil. |
| **Pengguna** | Tab *segmented* **Menunggu verifikasi (N)** dan **Semua pengguna**, pencarian nama/Talenta ID, serta tombol sekunder **Impor / Mapping Talenta**. | Klik baris pengguna membuka detail pencocokan (Nama, Email, Talenta ID, Peran, Status) berdampingan agar verifikasi cepat. Tombol tambah/kelola admin menyesuaikan izin akun. |
| **Riwayat** | Filter rentang tanggal cepat (*Hari ini*, *7 hari*, *Pilih tanggal*), pencarian kata kunci, tombol **Ekspor CSV**, dan tabel audit alokasi. | Mempertahankan seluruh parameter URL/state (rentang tanggal, kata kunci, dan posisi gulir) saat admin memeriksa detail baris lalu menutupnya kembali. |

### Skenario Kritis 1: Detail Cart (`Slide-over Drawer`)
Saat admin mengklik `BKS-017` dari tabel atau peta grid:
1. Panel samping bergeser masuk dari kanan (`420 px` di desktop) dengan judul kode monospace **`BKS-017`** dan badge status saat ini.
2. Urutan informasi di dalam panel: **Status & Catatan Kendala** → **Alokasi Aktif Saat Ini** (Nama, Talenta ID, Jenis alokasi) → **Tindakan yang Tersedia**.
3. Jika admin mengubah status dari *Tersedia/Terisi* menjadi **Tidak tersedia**, tampilkan pilihan alasan (*Maintenance*, *Rusak*, *Lainnya*), catatan opsional, dan kotak peringatan dampak bila cart sedang dipakai (*"Alokasi milik Budi akan ditandai terdampak dan siap dibuatkan sesi replacement"*).
4. Saat panel ditutup (`Esc`, tombol `×`, atau klik *backdrop*), fokus keyboard dan posisi gulir kembali tepat ke baris `BKS-017` dengan filter yang tetap terjaga.

### Skenario Kritis 2: Dampak Perubahan Jadwal pada Replacement
Misalkan terdapat sesi replacement terbuka pukul `21.00–21.30 WIB`. Jika admin memajukan akhir Regular ke `20.30` dan waktu finalisasi ke `20.50`:
- Sebelum tombol **Simpan jadwal** ditekan, tampilkan kotak ringkasan perubahan:
  > *"1 sesi replacement terbuka akan menyesuaikan jadwal baru: **20.30–20.50 WIB** (mengikuti akhir Regular, maks. 30 menit, dibatasi jam finalisasi)."*
- Sesi replacement yang sudah berstatus `COMPLETED` / `EXPIRED` tetap menampilkan jam historisnya dan tidak ikut berubah.
- Setelah simpan berhasil, baca ulang data tersimpan dari server sebelum menampilkan *toast* konfirmasi.

---

## 4. Bahasa Visual & Design Tokens

Palet warna dirancang menggunakan nuansa hangat khas identitas brand kopi **Warm Jago Roastery (Oat Crema, Roasted Espresso, & Terracotta)** agar hangat dari halaman kartu akses (`/login`) hingga workspace operasional, dengan warna status **Tersedia** tetap memakai hijau daun kopi kontras tinggi agar mudah dipindai cepat saat sesi malam.

### Token Warna (`CSS Variables`)

| Kategori | Token | Nilai Hex | Penggunaan |
| :--- | :--- | :--- | :--- |
| **Permukaan** | `--bg-canvas` | `#F6F1EA` | Latar belakang utama aplikasi (*Warm Oat Crema*) |
| | `--bg-sidebar` | `#EDE5DA` | Navigasi samping desktop (*Toasted Almond*) |
| | `--bg-surface` | `#FDFBF8` | Panel kartu, tabel, dan *slide-over drawer* (*Warm Ivory*) |
| | `--bg-subtle` | `#F8F3EC` | Hover baris tabel & latar sub-bagian form |
| | `--bg-header` | `#231A16` | Topbar identitas depot (*Roasted Espresso*) |
| | `--border-subtle` | `#E2D7C8` | Garis pemisah panel dan *divider* tabel |
| | `--border-strong` | `#C7B8A5` | Hover input dan batas kontrol aktif |
| **Tipografi** | `--text-primary` | `#231A16` | Judul, angka utama, nama pengguna |
| | `--text-secondary`| `#66554B` | Label kolom, metadata waktu, teks bantu |
| | `--text-muted` | `#8A776B` | Placeholder dan keterangan non-aktif |
| **Aksi** | `--action-primary`| `#231A16` | Tombol utama (teks `#FFFFFF`), hover `#382922` |
| | `--action-accent` | `#C85A32` | Aksen brand Jago Terracotta (kartu akses & sorotan aktif) |
| | `--action-link` | `#A64623` | Tautan aksi, indikator aktif, focus ring `rgba(200,90,50,0.24)` |
| **Semantik** | `--status-avail` | `#14533C` di `#E3F4EB` | Badge **Tersedia** / sesi sedang aktif (border `#ADDBC4`) |
| | `--status-alloc` | `#7A371D` di `#FBEEE7` | Badge **Terisi** / unit teralokasi (border `#ECC7B4`) |
| | `--status-wait` | `#7C4A0A` di `#FDF3E1` | Badge **Menunggu verifikasi** / pengingat `< 15 mnt` |
| | `--status-done` | `#594B42` di `#EFE8DF` | Badge **Selesai** / siklus lampau |
| | `--status-danger` | `#9E2828` di `#FCEEEE` | **Tidak tersedia**, cart terdampak, aksi hapus/berisiko |

### Tipografi, Spasi & Ukuran Komponen
- **Font Keluarga:** Gunakan `Plus Jakarta Sans` atau `Inter` (fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`) untuk antarmuka, dipadukan font monospace (`JetBrains Mono` / `ui-monospace`) khusus untuk nomor cart (`BKS-017`), Talenta ID, dan jam.
- **Angka Berlebar Tetap (Wajib):** Terapkan `font-variant-numeric: tabular-nums` pada seluruh metrik angka, jam `WIB`, tabel, dan hitung mundur agar angka tidak bergoyang saat berubah *realtime*.
- **Skala Tipografi:**
  - Judul Halaman (`h1`): `28px / 34px` (`font-weight: 700`, `letter-spacing: -0.025em`)
  - Angka Metrik Utama: `32px / 38px` (`font-weight: 700`, `tabular-nums`)
  - Judul Bagian (`h2`): `17px / 24px` (`font-weight: 650`)
  - Isi & Sel Tabel: `14px / 20px`
  - Label Kolom & Metadata: `12.5px / 18px` (`font-weight: 600` untuk header tabel)
- **Skala Spasi & Radius:**
  - Grid spasi: `4 / 8 / 12 / 16 / 24 / 32 px` (`24 px` antarbagian utama, jarak rapat `4–6 px` antara label dan nilai).
  - Radius sudut: Panel & Drawer `12 px`, Kartu Metrik `12 px`, Tombol & Input `8 px`, Badge Status `999 px` (pill).
  - Tinggi baris tabel standar: `48 px` (nyaman dipindai di desktop dan mudah disentuh).
  - Elevasi bayangan halus: Panel `0 1px 3px rgba(26, 35, 25, 0.04)`, Drawer & Dialog `0 20px 48px rgba(20, 28, 20, 0.16)`.

### Konsistensi Istilah & Format Waktu
- Gunakan istilah baku di seluruh layar: **Tersedia**, **Terisi**, **Tidak tersedia**, **Menunggu verifikasi**.
- Tampilkan label spesifik **"Maintenance"** atau **"Rusak"** hanya bila alasan tersimpan di data; jangan mengasumsikan semua cart tidak tersedia sedang *maintenance*.
- Format waktu selalu menggunakan titik dua digit dan zona eksplisit: **`20.30 WIB`**. Cantumkan tanggal eksplisit (mis. *Jumat, 4 Des 2026*) bila tanggal siklus berbeda dari hari kalender saat ini.
- Maksimal **satu tombol utama (`--action-primary`)** per konteks pandang, dengan kata kerja spesifik: **Simpan jadwal**, **Setujui pengguna**, **Tetapkan cart**, **Buat replacement**.

---

## 5. Smooth Animations & Micro-interactions

Animasi pada Jago Cart dirancang **fungsional, cepat, dan menenangkan (*purposeful & snappy*)**—bukan dekoratif yang memperlambat kerja admin saat jam sibuk.

### Kurva Easing & Durasi Standar
```css
:root {
  --ease-out-expo: cubic-bezier(0.22, 1, 0.36, 1); /* Masuk: drawer, modal, toast, transisi panel */
  --ease-in-out:   cubic-bezier(0.4, 0, 0.2, 1);   /* Perpindahan state di tempat: pill aktif, hover */
  --ease-exit:     cubic-bezier(0.4, 0, 1, 1);     /* Keluar cepat: tutup drawer/modal */

  --dur-instant: 120ms; /* Hover, active press tombol & baris */
  --dur-fast:    180ms; /* Perpindahan tab pill, crossfade konten bagian */
  --dur-normal:  260ms; /* Slide-over drawer, bottom sheet, confirm dialog */
  --dur-pulse:   600ms; /* Highlight baris saat ada update realtime */
}
```

### Koreografi Interaksi Utama
1. **Perpindahan Halaman & Filter (`180ms`):**
   - Saat berpindah menu sidebar atau klik *filter pill* (`Tersedia`, `Tidak tersedia`), indikator aktif meluncur halus (*sliding active pill* / transisi background `150ms`) sementara area konten melakukan *subtle fade + micro-lift* (`opacity: 0 → 1`, `translateY(4px → 0)` selama `180ms var(--ease-out-expo)`).
2. **Slide-over Drawer & Mobile Bottom Sheet (`260ms`):**
   - **Desktop:** Panel detail cart/pengguna meluncur dari kanan (`translateX(100% → 0)`) bersamaan dengan *backdrop fade* (`rgba(20, 26, 20, 0) → rgba(20, 26, 20, 0.28)` + `backdrop-filter: blur(2px)`).
   - **Ponsel:** Terbuka dari bawah sebagai *Bottom Sheet* atau halaman penuh yang meluncur mulus (`translateY(24px → 0)`). Saat ditutup, keluar lebih cepat (`180ms var(--ease-exit)`) agar tidak terasa menghalangi.
3. **Micro-feedback Tombol & Pemilihan Cart (`120ms`):**
   - Tombol dan chip cart memiliki respons sentuh taktil halus saat ditekan (`transform: scale(0.98)`), lalu saat menyimpan berubah ke state *optimistic busy* dengan *inline spinner* tanpa mengubah lebar tombol.
4. **Update Realtime yang Tenang (Zero-Jank):**
   - **Indikator Sesi Aktif:** Titik hijau pada fase aktif menggunakan *breathing ring* lembut (`2.4s ease-in-out infinite`, hanya menganimasikan `opacity` dan `transform: scale` pada pseudo-element agar hemat GPU).
   - **Perubahan Status Baris / Cart Chip:** Ketika mitra mengambil cart secara *realtime*, chip/baris cart yang berubah melakukan *soft background flash* hijau/biru muda selama `600ms` lalu meluruh ke warna status baru—tanpa menggeser tinggi tabel atau mereset ketikan admin di form.
5. **Loading Skeleton Tanpa Lompatan Tata Letak:**
   - Saat memuat ulang filter atau riwayat, pertahankan tinggi area tabel sebelumnya dan gunakan *subtle shimmer* abu-hijau pucat (`#EEF1ED → #F7F9F6`) sebagai pengganti teks *"Loading..."* kosong.
6. **Aksesibilitas Gerak (`prefers-reduced-motion`):**
   - Wajib menghormati pengaturan sistem pengguna: bila `@media (prefers-reduced-motion: reduce)` aktif, matikan seluruh `transform` geser/denyut dan sisakan perubahan `opacity` instan (`<= 80ms`).

---

## 6. Halaman Auth, Pengalaman Mitra & Responsivitas Ponsel

### Halaman Auth & Kesan Pertama (`/login`, `/signup`, `/onboarding`)
Karena `/login` adalah pintu pertama saat membuka URL web:
- Gunakan kanvas hangat `--bg-canvas` (`#F6F7F5`), kartu berbingkai tipis `--border-subtle` dengan *brand mark* ikon Jago Cart dan label lokasi **Depot Bekasi Selatan**.
- Samakan warna tombol utama ke `--action-primary` (`#26372D`) dan *focus ring* hijau halus (`#23664933`) agar transisi visual dari halaman Login menuju Dashboard terasa menyatu utuh.

### Layar Mitra (Regular & Daily)
Mayoritas mitra membuka Jago Cart melalui ponsel pada pukul `18.00–22.30 WIB`. Tampilan utama mereka harus fokus pada **satu keputusan cepat**:
1. **Kartu Status Pribadi di Paling Atas ("Cart Kamu"):**
   - *Jika sudah mendapat cart:* Tampilkan kartu tiket menonjol dengan nomor besar **`BKS-017`**, jenis alokasi, tanggal pemakaian, dan badge konfirmasi hijau (dengan transisi *scale-in* halus saat pemilihan berhasil).
   - *Jika jendela sedang buka & belum memilih:* Tampilkan status **"Kesempatan Memilih Dibuka"**, sisa waktu hitung mundur, dan jumlah cart tersedia.
   - *Jika mendapat sesi Replacement:* Tampilkan banner prioritas kuning/hijau dengan **jam mulai–berakhir khusus miliknya** serta alasan pergantian cart asal.
2. **Peta Pilihan Cart yang Mudah Disentuh:**
   - Grid `4 kolom` di ponsel (`min-height: 48px` per chip), dilengkapi *filter toggle* **"Tampilkan yang tersedia saja"** agar mitra tidak perlu menggulir ratusan cart yang sudah terisi.
   - Ketuk chip cart membuka *Bottom Sheet* konfirmasi satu ketukan: **"Ambil Cart BKS-017 untuk Kamis, 4 Des?"** → tombol besar **Ya, ambil cart ini**.

### Responsivitas Admin di Ponsel (`390 px`) & Aksesibilitas
- **Navigasi:** Di desktop, sidebar tetap `212 px` di kiri. Di ponsel (`< 850px`), topbar menampilkan nama halaman aktif dan tombol **Menu** (`44 × 44 px`) yang membuka *drawer* navigasi vertikal (lebih terbaca daripada tab horizontal yang terpotong).
- **Susunan Kolom:** Di ponsel, Beranda tersusun satu kolom berurutan: **Banner Fase → Ringkasan Ketersediaan → Perlu Ditindaklanjuti → Jadwal Pemilihan**.
- **Daftar Cart Ponsel:** Baris utama tetap menampilkan **Nomor Cart**, **Badge Status**, dan **Nama Pengguna**. Ketuk baris membuka tampilan detail penuh dengan tombol **← Kembali** di atas dan aksi utama menempel (*sticky*) di bawah layar.
- **Standar Aksesibilitas & Ketahanan Form:**
  - Target sentuh minimal **`44 × 44 px`** pada semua tombol/baris interaktif di ponsel.
  - Seluruh kontrol wajib memiliki label terasosiasi, *focus-visible ring* `2px` yang jelas, dan urutan `Tab` mengikuti alur baca visual (termasuk *focus trap* saat *drawer*/dialog terbuka).
  - Saat pencarian tidak menemukan hasil, pertahankan kata kunci di kotak input dan tampilkan tombol **Hapus filter**. Saat simpan gagal, tampilkan pesan error tepat di dekat tombol aksi tanpa menghapus input yang sudah diketik admin.

---

## 7. Checklist Review di Preview & Urutan Implementasi

### Skenario Uji Terima (Acceptance Review)
1. **Uji 3 Detik Pertama (`390 px` & `1440 px`):** Dari Beranda, admin dapat langsung menyebutkan fase aktif saat ini, jam penutupan berikutnya, dan jumlah cart tersedia tanpa perlu menggulir layar.
2. **Alur Kontekstual Bolak-balik:** Dari Beranda, klik kartu **Tidak tersedia** → daftar `Cart & alokasi` terbuka dengan filter tersebut aktif → klik satu cart (mis. `BKS-017`) untuk membuka *drawer* detail → tutup *drawer* → posisi gulir, fokus baris, dan filter semula tetap utuh.
3. **Konsistensi Aturan Replacement:** Buat satu sesi replacement terbuka dan pastikan ada satu sesi replacement yang sudah selesai. Ubah jam akhir Regular di `Jadwal sesi`, periksa akurasi teks *impact preview* sebelum simpan, lalu verifikasi setelah simpan bahwa sesi terbuka mengikuti jam baru sementara sesi selesai tetap memegang jam historisnya.
4. **Ketahanan State & Motion:** Uji tiga kondisi antrean (*berisi tugas*, *kosong/selesai*, *gagal dimuat*) agar ketiganya jelas terbedakan tanpa mengandalkan warna. Pastikan animasi *drawer*, *filter pill*, dan *realtime refresh* berjalan mulus (`60fps`) serta patuh pada mode `prefers-reduced-motion`.

### Urutan Implementasi yang Direkomendasikan
1. **Tahap 1 — Fondasi Token & Shell (`Beranda Admin`):** Terapkan CSS variables warna/tipografi `tabular-nums`, sidebar responsif, Hero Status Siklus dengan hitung mundur, kartu metrik interaktif, dan panel antrean.
2. **Tahap 2 — Pola Master-Detail (`Cart & alokasi` + `Slide-over Drawer`):** Gabungkan pengelolaan status cart, *manual assignment*, dan *reassign* ke dalam satu tabel/grid terfilter dengan *drawer* detail per cart.
3. **Tahap 3 — Jadwal, Replacement, Pengguna & Riwayat:** Terapkan *live impact preview* pada form jadwal, tab verifikasi pengguna berdampingan, dan pelestarian filter URL pada riwayat.
4. **Tahap 4 — Poles Layar Mitra & Micro-interactions:** Sempurnakan kartu tiket milik mitra (`Regular/Daily`), *bottom sheet* konfirmasi di ponsel, dan transisi *realtime highlight*.
