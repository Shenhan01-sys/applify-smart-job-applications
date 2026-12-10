# Peta Kode Frontend Applify

Dokumen ini membantu membaca repo `applify-smart-job-applications` (frontend React + Supabase Edge Function) dengan cepat.
Semua isinya sudah dicocokkan dengan kode. Bila ragu, buka file yang disebut; tiap file besar punya komentar header yang
menjelaskan peran, alur, dan pertanyaan penguji yang mungkin muncul.

Latar belakang singkat: frontend ini ibarat gabungan `resources/views` dan `Controller` di Laravel, tetapi berjalan di
browser. Tidak ada server PHP di sini. Browser bicara ke dua tempat: (1) Supabase (basis data Postgres, login, dan Edge
Function) dan (2) backend Fastify (proyek `backend/`, mirip `routes/api.php` + Controller) yang mengurus persetujuan dan
antrean lamaran untuk worker dan ekstensi.

## 1. Peta folder

```
applify-smart-job-applications/
  index.html              pintu masuk HTML (memuat src/main.tsx)
  vite.config.ts          konfigurasi Vite + plugin TanStack Router (routing berbasis file) + alias "@" = src
  package.json            skrip: dev, build, test (node --test), typecheck
  src/
    main.tsx              titik mulai React: AuthProvider + RouterProvider
    router.tsx            pembuat router (opsi 404 dan galat umum)
    routeTree.gen.ts      DAFTAR RUTE HASIL GENERATOR. Jangan diedit; ditimpa otomatis dari isi src/routes
    styles.css            gaya global (Tailwind)
    routes/               satu file = satu halaman/URL (26 file). Lihat bagian 2
    components/           komponen tampilan yang dipakai banyak halaman (31 file) + 4 subfolder:
      app/                kerangka aplikasi: AppShell (menu samping), NextStepBar, lonceng notifikasi, ExtensionKeeper
      help/               komponen halaman bantuan
      profile/            editor profil: ProfileEditors, LinkedInImportCard, ProfileDocumentsCard
      ui/                 komponen dasar gaya shadcn/ui (tombol, dialog, input, toast "sonner", dst.; 46 file)
    contexts/             AuthContext.tsx: sesi login (siapa pengguna sekarang) untuk seluruh aplikasi
    hooks/                useAutomation, useSubscription, useSavedAnswers, use-mobile
    lib/                  logika murni tanpa React (110 file): aturan, parser, label, penentuan status. Ini yang paling
                          banyak dites dengan `node --test` karena tidak butuh browser
    services/             akses data: supabase-js dan panggilan HTTP ke backend (17 file). Lihat bagian 3
    mocks/                data demo untuk mode VITE_MOCK_MODE
  supabase/
    functions/
      generate-application/    Edge Function: membuat draf surat lamaran dengan AI (kuota, rantai model, penjaga klaim)
      green-career-assessment/ Edge Function: asesmen kesiapan Karier Hijau
      _shared/                 kode bersama kedua fungsi (penyedia model, kuota, BYOK, penjaga keluaran AI)
  tests/                  tes node:test (tests/*.test.ts) dan tes Playwright (tests/e2e)
  docs/                   dokumen arsitektur, panduan uji, desain
  public/                 aset statis (ikon, manifest, unduhan ekstensi)
  srcFE/                  folder berstruktur mirip src; tidak dirujuk vite.config.ts, tsconfig.json, atau package.json
                          (tsconfig hanya memuat src/**), jadi bukan bagian aplikasi yang berjalan
```

Catatan Edge Function: Edge Function adalah fungsi server kecil milik Supabase yang berjalan di runtime Deno (mesin
TypeScript seperti Node.js, tetapi impor lewat URL atau path berekstensi `.ts`, tanpa `node_modules`). Frontend memanggilnya
lewat `supabase.functions.invoke("<nama>")`. Hanya ada dua pemanggil di frontend:

| Fungsi | Dipanggil dari | Kapan |
| --- | --- | --- |
| `generate-application` | `src/services/aiApplicationService.ts` (`invokeGenerate`), dipakai `src/components/AIApplyModal.tsx` | pengguna menekan "Lamar dengan AI" (mode `generate`) atau membuka analisis lowongan (mode `analyze`) |
| `green-career-assessment` | `src/services/greenCareerService.ts`, dipakai `src/routes/green-career.tsx` | pengguna membuat atau mengirim asesmen Karier Hijau (mode `generate` dan `score`) |

Alasan pasti logika AI draf ada di Edge Function dan bukan di backend Fastify tidak tercatat di kode. Yang terlihat dari
kode: fungsi itu memegang kunci model sebagai secret server, memaksa kuota bulanan, dan menulis draf langsung ke Postgres.
Dugaan (bukan fakta tercatat): fungsi ini berasal dari tahap awal aplikasi yang hanya frontend + Supabase. Modul murni
tertentu di `_shared` punya salinan di `backend/services` (dijaga tes agar tetap sama), karena Deno dan Node tidak bisa
saling mengimpor kode.

## 2. Daftar halaman (URL ke file)

Routing berbasis file: nama file di `src/routes` menjadi URL (titik di nama file = garis miring di URL). Daftar rute dibuat
otomatis ke `src/routeTree.gen.ts`. `__root.tsx` bukan URL, melainkan pembungkus semua halaman (tempat `<Outlet />` dan toast).

| URL | File | Isi singkat |
| --- | --- | --- |
| `/` | `src/routes/index.tsx` | beranda publik (landing page) |
| `/login` | `src/routes/login.tsx` | masuk dan daftar (email, Google, LinkedIn) |
| `/auth/callback` | `src/routes/auth.callback.tsx` | tujuan balik sesudah OAuth atau klik tautan email |
| `/forgot-password` | `src/routes/forgot-password.tsx` | minta tautan reset kata sandi |
| `/reset-password` | `src/routes/reset-password.tsx` | membuat kata sandi baru |
| `/dashboard` | `src/routes/dashboard.tsx` | beranda setelah login: ringkasan, kuota, hal mendesak |
| `/profile` | `src/routes/profile.tsx` | profil, pengalaman, pendidikan, skill, unggah CV, impor PDF LinkedIn/CV |
| `/jobs` | `src/routes/jobs.tsx` | cari, saring, simpan lowongan, tombol Lamar dengan AI |
| `/approvals` | `src/routes/approvals.tsx` | antrean persetujuan manusia dan pemantauan status agen |
| `/applications` | `src/routes/applications.tsx` | "Lamaran Saya": papan Kanban dan riwayat lamaran |
| `/automation-settings` | `src/routes/automation-settings.tsx` | pengaturan agen otomasi, kunci LLM sendiri (BYOK), notifikasi |
| `/settings` | `src/routes/settings.tsx` | pengaturan akun |
| `/skill-radar` | `src/routes/skill-radar.tsx` | peta skill (grafik radar) |
| `/green-career` | `src/routes/green-career.tsx` | asesmen Karier Hijau (memakai Edge Function) |
| `/linkedin-session` | `src/routes/linkedin-session.tsx` | sesi LinkedIn lanjutan |
| `/subscription` | `src/routes/subscription.tsx` | pilih paket (Free, Pro, Kampus) |
| `/payment` | `src/routes/payment.tsx` | pembayaran simulasi paket Pro |
| `/payment/success` | `src/routes/payment.success.tsx` | struk pembayaran berhasil |
| `/waitinglist` | `src/routes/waitinglist.tsx` | daftar tunggu pengguna baru |
| `/admin/waitinglist` | `src/routes/admin.waitinglist.tsx` | halaman admin daftar tunggu |
| `/bantuan` | `src/routes/bantuan.tsx` | pusat bantuan |
| `/blind-mode` | `src/routes/blind-mode.tsx` | pratinjau mode anonim |
| `/terms` | `src/routes/terms.tsx` | ketentuan dan ringkasan privasi |
| `/privacy` | `src/routes/privacy.tsx` | kebijakan privasi |
| `/uji-portal` | `src/routes/uji-portal.tsx` | portal uji: formulir lamaran tiruan untuk menguji agen |

## 3. Pintu akses data

| File | Fungsi |
| --- | --- |
| `src/lib/supabase.ts` | membuat satu klien Supabase (login, tabel, storage, Edge Function) untuk seluruh frontend |
| `src/contexts/AuthContext.tsx` | menyimpan sesi login dan memberi `useAuth()` ke semua halaman |
| `src/services/automationApi.ts` | pembungkus semua panggilan HTTP ke backend Fastify (`${VITE_API_URL}/api/...`) |
| `src/services/aiApplicationService.ts` | tabel `ai_applications` dan pemanggil Edge Function `generate-application` |
| `src/services/approvalService.ts`, `automationQueue.ts` | mengajukan persetujuan dan memasukkan tugas ke antrean lewat backend |
| `src/services/profileService.ts`, `resumeService.ts`, `linkedinImportService.ts` | profil, unggah CV (Supabase Storage), impor PDF |
| `src/services/greenCareerService.ts` | pemanggil Edge Function `green-career-assessment` |

## 4. Alur utama pengguna

Prinsip yang menjadi inti: lamaran TIDAK PERNAH terkirim tanpa persetujuan pengguna di `/approvals` (human-in-the-loop).

### Langkah 1. Login
Pengguna membuka `/login`, mengisi email dan kata sandi (atau memilih Google/LinkedIn). `supabase.auth.signInWithPassword`
(atau `signInWithOAuth`) dipanggil; jalur OAuth kembali lewat `/auth/callback`. Sesi disimpan di `AuthContext`. Halaman
yang butuh login memakai `beforeLoad` + `redirect({ to: "/login" })` bila tidak ada sesi, dengan parameter `redirect` agar
pengguna dikembalikan ke halaman asal. Tujuan akhir: `/profile?welcome=1` untuk pengguna baru, atau `/dashboard`.
- File: `src/routes/login.tsx`, `src/routes/auth.callback.tsx`, `src/contexts/AuthContext.tsx`, `src/lib/supabase.ts`,
  `src/lib/authRedirect.ts`, `src/lib/authSession.ts`, `src/lib/authErrors.ts`.

### Langkah 2. Impor dan lengkapi profil
Di `/profile`, pengguna mengisi data diri, pengalaman, pendidikan, skill, dan dapat mengunggah CV. Unggahan CV disimpan di
Supabase Storage dan jalurnya dicatat di `profiles.resume_url`. Kartu "Impor dari PDF LinkedIn" (atau CV biasa) mengirim PDF
ke backend (`automationApi.importLinkedInPdf`), menampilkan pratinjau, lalu pengguna mencentang bagian yang ingin ditulis
ke profil. Profil yang lengkap dipakai AI sebagai satu-satunya sumber fakta surat lamaran.
- File: `src/routes/profile.tsx`, `src/components/profile/ProfileEditors.tsx`, `src/components/profile/LinkedInImportCard.tsx`,
  `src/components/profile/ProfileDocumentsCard.tsx`, `src/services/profileService.ts`, `src/services/resumeService.ts`,
  `src/services/linkedinImportService.ts`, `src/lib/linkedinImport.ts`, `src/lib/resumeUpload.ts`, `src/lib/profileForms.ts`.

### Langkah 3. Cari lowongan di /jobs
`/jobs` membaca tabel `jobs` dari Supabase (hanya baris aktif), menyaringnya (kata kunci, lokasi, tipe, skor kecocokan), dan
memungkinkan menyimpan lowongan (`saved_jobs`). Pemindai AI (`AIJobScanner`, dibuka dari halaman ini) mencari lowongan baru lewat
backend (`POST /api/automation/search` lewat `useJobSearch` di `src/hooks/useAutomation.ts`). Penanda "sudah dilamar" per lowongan
datang dari backend (`automationApi.getAppliedStatus`).
- File: `src/routes/jobs.tsx`, `src/components/JobCard.tsx`, `src/components/AIJobScanner.tsx`,
  `src/components/AppliedMarkers.tsx`, `src/hooks/useAutomation.ts`, `src/lib/jobFilters.ts`, `src/lib/matchScore.ts`,
  `src/lib/appliedStatus.ts`, `src/lib/applyChannel.ts`, `src/services/automationApi.ts`.

### Langkah 4. Lamar dengan AI
Tombol "Lamar dengan AI" di kartu lowongan membuka `AIApplyModal`. Modal ini memeriksa kelengkapan profil dan sisa kuota
(`get_quota_status`), lalu `aiApplicationService.createDraftWithAnalysis` memanggil Edge Function `generate-application`.
Fungsi itu memeriksa pengguna lewat JWT, memotong kuota bulanan, memilih rantai model menurut paket (Free atau Pro, atau
kunci milik pengguna bila BYOK), memanggil penyedia model dengan kunci yang disimpan di server, menjalankan penjaga klaim
(pengalaman, jabatan, perusahaan, bahasa, IPK) terhadap surat, dan menyimpan draf ke `ai_applications`. Pengguna dapat
menyunting surat, lalu mengajukannya ke antrean persetujuan lewat backend (`/api/approvals`). Modal ini tidak pernah
mengirim lamaran.
- File: `src/components/AIApplyModal.tsx`, `src/services/aiApplicationService.ts`, `src/services/approvalService.ts`,
  `src/lib/draftProgress.ts`, `src/lib/quotaStatus.ts` (memakai `supabase/functions/_shared/quota.ts`),
  `supabase/functions/generate-application/index.ts` dan modul `_shared` yang diimpornya (`providers.ts`, `byok.ts`,
  `quota-reservation.ts`, `output-guard.ts`, `letter-claims.ts`, `experience-facts.ts`, `tailored-skills.ts`, `json-salvage.ts`).

### Langkah 5. Setujui di /approvals
`/approvals` memuat persetujuan tertunda dan riwayat dari backend (`GET /api/approvals/pending` dan riwayatnya). Pengguna
membuka `ApprovalReviewModal`, memeriksa surat dan jawaban formulir, lalu menekan Setujui. `automationApi.approveApplication`
memanggil `POST /api/approvals/:id/approve`. Di backend: penjaga lamaran ganda (409 bila sudah dilamar), kedaluwarsa 24 jam,
penentuan kanal kirim (`worker` Playwright di server, `extension` browser, `manual` untuk LinkedIn, atau `email_direct`),
lalu tugas dimasukkan ke `automation_queue` untuk kanal worker dan ekstensi. Worker hanya menekan Submit bila server
menyalakan `ALLOW_REAL_SUBMIT`; ekstensi menunggu pengguna menekan Kirim Sekarang.
- File: `src/routes/approvals.tsx`, `src/components/ApprovalReviewModal.tsx`, `src/components/EmailApplyPanel.tsx`,
  `src/services/automationApi.ts`, `src/lib/approvalTabs.ts`, `src/lib/approveOutcome.ts`, `src/lib/approvalExpiry.ts`,
  `src/lib/reviewDeepLink.ts`.

### Langkah 6. Pantau status
Sesudah disetujui, kartu pada `/approvals` menampilkan apa yang dilakukan agen (menunggu, bekerja, siap, terkirim, perlu
dicek, atau gagal) lewat `AgentApplyStatus`, yang menerjemahkan data antrean dan log percobaan dengan fungsi murni di
`src/lib/agentApplyStatus.ts`. Bila agen butuh jawaban atau kode keamanan, komponen `AgentQuestions` dan `AgentSecurityCode`
muncul di kartu yang sama; `OutcomeActions` mencatat hasil akhir. `/applications` ("Lamaran Saya") menampilkan papan
Kanban semua lamaran (`ai_applications`), dan `/dashboard` merangkum jumlah, kuota, dan hal yang mendesak.
- File: `src/routes/approvals.tsx`, `src/components/AgentApplyStatus.tsx`, `src/components/AgentQuestions.tsx`,
  `src/components/AgentSecurityCode.tsx`, `src/components/AgentManualSubmit.tsx`, `src/components/OutcomeActions.tsx`,
  `src/lib/agentApplyStatus.ts`, `src/lib/agentApplyRows.ts`, `src/lib/outcomeActions.ts`, `src/routes/applications.tsx`,
  `src/services/aiApplicationService.ts`, `src/routes/dashboard.tsx`, `src/lib/dashboardStats.ts`.

## 5. Cara cepat menemukan sesuatu
- Mau tahu apa yang terjadi saat sebuah halaman dibuka: buka file di `src/routes/` dengan nama yang sama dengan URL-nya;
  header file menyebut siapa yang menautkannya dan apa yang dipanggilnya.
- Mau tahu dari mana sebuah angka atau label berasal: cari fungsi murninya di `src/lib/` (nama file biasanya sama dengan
  topiknya, misalnya `approvalTabs.ts`, `agentApplyStatus.ts`) dan tes pasangannya di `tests/<nama>.test.ts`.
- Mau tahu ke mana sebuah tombol mengirim data: cari `automationApi.` (backend Fastify), `supabase.from(` (basis data
  langsung), atau `supabase.functions.invoke(` (Edge Function).
- Mau menjalankan tes: `node --test "tests/*.test.ts"`. Pemeriksaan tipe: `npm run typecheck`.
