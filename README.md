# Jago Cart Allocation

Starter project untuk Jago Cart Allocation & Monitoring System.

## Scope starter

- Satu depot.
- Cart `BKS-001` sampai `BKS-140`.
- Role `REGULAR`, `DAILY`, dan `ADMIN`.
- Dashboard preview memakai dummy data.
- Schema Supabase dan seed data awal sudah disiapkan.

## Menjalankan preview lokal

```bash
pnpm install
pnpm dev
```

Buka `http://localhost:3000`.

Untuk mengecek koneksi ke Supabase setelah schema dan seed sudah dijalankan, buka `http://localhost:3000/supabase-check`.

Login tersedia di `http://localhost:3000/login`. Akun lama/dummy masih dapat memakai Employee ID; user baru mendaftar melalui `http://localhost:3000/signup` memakai email aktif dan password.

## Supabase

Copy `.env.example` menjadi `.env.local`, isi credentials dari project development, lalu jalankan migration dan seed menggunakan Supabase CLI.

```bash
supabase init
supabase start
supabase db reset
```

RLS dasar untuk role `REGULAR`, `DAILY`, dan `ADMIN` tersedia di migration `0002_auth_rls.sql`. Flow allocation atomik tersedia di migration `0003_allocation_flow.sql`; perbaikan response RPC tersedia di `0004_fix_allocate_cart_return.sql`; kontrol Admin cart tersedia di `0005_admin_cart_controls.sql`; tampilan cart unavailable tersedia di `0006_show_unavailable_carts.sql`; automatic cycle dan logout tersedia setelah `0007_automatic_allocation_cycle.sql`; kontrol manual window Admin tersedia di `0008_admin_cycle_controls.sql`; custom window Regular/Daily tersedia di `0009_admin_custom_cycle_window.sql`; rollover cycle jam 15:00 tersedia di `0010_rollover_cycle_at_1500.sql`; perbaikan RLS allocation dan Supabase Realtime tersedia di `0011_security_realtime.sql`; perbaikan agar rollover tidak memakai ulang cycle terpakai tersedia di `0012_fix_rollover_used_cycle.sql`; reset manual tersedia di `0013_admin_manual_cycle_reset.sql` dan `0014_reset_current_cycle_allocations.sql`; riwayat allocation tersedia di `0015_allocation_history_view.sql`; signup email dan onboarding role tersedia di `0016_email_signup_onboarding.sql`.

Signup user baru memakai email verification Supabase. Setelah email diverifikasi, user memilih `REGULAR` atau `DAILY`; role `ADMIN` tidak tersedia di halaman signup. Tambahkan `http://localhost:3000/onboarding` dan URL deployment `/onboarding` ke Supabase Auth **Redirect URLs**.

Dashboard transparan untuk semua user yang sudah login: Regular dan Daily dapat melihat cart yang sudah dipilih beserta nama pemilihnya. Email, Employee ID, dan Talenta ID tidak dikembalikan melalui view transparency dashboard; data tersebut tetap tersedia hanya untuk kebutuhan Admin.

Penghapusan user dari dashboard Admin bersifat revoke access: profile dan riwayat allocation dipertahankan untuk konsistensi audit, status menjadi `INACTIVE`, dan akun Auth dihapus setelah akses database berhasil dicabut.

Setelah migration `0007_automatic_allocation_cycle.sql` (dan pembaruan jadwal di `0039_default_schedule_1800_2130.sql`) dijalankan, dashboard otomatis memastikan satu cycle untuk tanggal berikutnya tersedia. Jadwal operasional standar:

- `REGULAR`: 18:00–21:00 WIB.
- `REPLACEMENT` (otomatis bila ada cart terdampak): 21:00–21:30 WIB.
- `DAILY`: 21:30–23:00 WIB.
- Setelah tersimpan, user tidak bisa mengganti cart pada cycle yang sama.

Untuk menjalankan migration secara manual di Supabase, buka SQL Editor, pilih **New query**, paste isi migration secara berurutan, lalu klik **Run**. Setelah itu refresh dashboard lokal. Migration `0013_admin_manual_cycle_reset.sql` dan `0014_reset_current_cycle_allocations.sql` menambahkan tombol Admin untuk mengosongkan allocation pada cycle yang sama; snapshot allocation lama tetap disimpan di audit log. Migration `0015_allocation_history_view.sql` menambahkan riwayat allocation Admin.

Deployment Vercel memiliki cron harian pada 08:00 UTC (15:00 WIB) melalui `/api/cron/cycle-rollover`. Tambahkan environment variable `CRON_SECRET` di Vercel pada environment Production dengan nilai acak yang hanya diketahui project. Cron ini melengkapi trigger rollover saat dashboard dibuka. Migration `0018_keep_manually_closed_cycle_date.sql` memastikan tombol Close hanya menutup allocation tanpa melompat ke tanggal berikutnya, dan `0020_next_operating_day_schedule.sql` memakai tanggal operasional besok dengan window pada malam sebelumnya.

## Sinkronisasi jadwal replacement

Migration `0037_sync_replacement_schedule.sql` membuat replacement yang masih
berstatus `OPEN` dan belum mendapatkan cart mengikuti perubahan jam selesai
Regular. Urutan memasukkan replacement dan mengubah jadwal tidak lagi berpengaruh.
Window berlangsung maksimal 30 menit, dibatasi waktu finalisasi cycle.

Sesi `OPEN` yang sedang berjalan juga mengikuti jam baru. Sesi `COMPLETED`,
`CANCELLED`, dan `EXPIRED`, serta allocation yang sudah tersimpan, dipertahankan.
Cycle yang ditutup atau sudah melewati finalisasi tidak disinkronkan. Setiap
perubahan jadwal sesi dicatat di audit log dan memakai broadcast replacement
yang sudah tersedia.

Terapkan migration ini setelah `0036` pada database target. Saat diterapkan,
migration juga menyesuaikan sesi `OPEN` yang tertinggal dari jadwal cycle aktif,
tanpa mengubah jadwal cycle yang sudah dipilih Admin. Refresh dashboard setelah
migration untuk memuat data hasil penyesuaian. Deploy aplikasi saja tidak
menerapkan migration database.

Jalankan `npm run test:replacement` untuk menguji kedua urutan tindakan,
penyesuaian data lama, audit/broadcast, batas finalisasi, serta perlindungan
history dan akses. Tes memakai PostgreSQL dalam memori melalui PGlite dan
tidak membaca credentials atau mengakses Supabase production.

## Maintenance mode

Untuk menutup akses sementara tanpa menghapus deployment, tambahkan environment variable Production di Vercel:

```text
MAINTENANCE_MODE=true
MAINTENANCE_ALLOWED_EMAILS=email-admin@example.com,email-dev@example.com
# Optional: exact Dev/Ops emails allowed to create/promote ADMIN users.
ADMIN_ROLE_ALLOWED_EMAILS=email-admin@example.com,email-dev@example.com
```

Email yang tercantum tetap bisa login dan mengakses dashboard. User lain diarahkan ke halaman maintenance dan endpoint API diblokir. Setelah selesai, ubah `MAINTENANCE_MODE` menjadi `false`, lalu deploy ulang agar perubahan environment aktif.

## Security dan operasional

- Endpoint mutasi memvalidasi origin browser dan membatasi ukuran body JSON; endpoint import Talenta memiliki batas 128 KB.
- Response yang berisi data user atau hasil mutasi memakai `Cache-Control: no-store`. Detail error database tidak ditampilkan ke browser dan hanya dicatat di log server.
- Deployment menambahkan header `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, dan HSTS.
- Allocation tetap harus dilakukan melalui RPC Supabase yang atomik. Jangan memberi `SUPABASE_SERVICE_ROLE_KEY` ke client atau memasukkannya ke `NEXT_PUBLIC_*`.
- Sebelum deploy, jalankan `npm run lint`, `npx tsc --noEmit`, dan `npm run build`. Migration Supabase harus diterapkan berurutan pada environment target.
