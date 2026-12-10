/**
 * useAutomation.ts : kumpulan hook React yang menjembatani layar Applify dengan server otomasi (backend Fastify).
 *
 * PERAN
 * Setiap hook di file ini membungkus satu kelompok panggilan API di `src/services/automationApi.ts` dan
 * mengurus tiga hal yang selalu berulang di antarmuka: (1) menyimpan hasil di state React, (2) menandai
 * "sedang memuat" (`loading`), (3) menampilkan pesan sukses/galat sebagai toast (notifikasi kecil yang muncul
 * sebentar di layar). Komponen yang memakainya cukup memanggil fungsi seperti `searchJobs(...)` atau
 * `approve(id)` tanpa mengulang kode `try/catch` dan `toast`.
 *
 * POSISI DI ALUR APPLIFY
 * Pemanggil (komponen yang memakai hook) -> hook di file ini -> `automationApi` -> `fetch` ke backend Fastify
 * (`/api/automation/...`, `/api/approvals/...`, `/api/ai/...`, `/api/rate-limits/...`, `/api/linkedin/...`).
 * - `useJobSearch`          : dipakai `src/components/AIJobScanner.tsx` (tombol "Cari lowongan baru" di /jobs).
 * - `useApprovalQueue`      : dipakai `src/components/AutomationStatusCard.tsx` (ringkasan antrean persetujuan).
 * - `useRateLimits`         : dipakai `src/components/RateLimitStatus.tsx` dan `AutomationStatusCard.tsx`.
 * - `useLinkedInSession`    : dipakai `src/routes/linkedin-session.tsx` (impor dan verifikasi sesi LinkedIn).
 * - `useAutomationSettings` dan `useAIPipeline`: pada pencarian di `src/` dan `tests/` tidak ditemukan
 *   komponen yang memanggilnya (hanya definisinya di file ini). Kemungkinan sisa dari versi awal; status
 *   sebenarnya perlu dipastikan dulu sebelum dihapus.
 * Halaman /approvals sendiri tidak memakai `useApprovalQueue`; ia memakai service lain (`approvalService`) dan
 * aturan penyegaran di `src/lib/approvalsRefresh.ts`. Prinsip human-in-the-loop (lamaran tidak terkirim tanpa
 * persetujuan pengguna) ditegakkan di server; hook di sini hanya meneruskan klik pengguna.
 *
 * ANALOGI LARAVEL / MYSQL
 * Satu hook ibarat satu kelas Service/Controller kecil di sisi tampilan: ia memanggil API (seperti `Http::post()`),
 * menyimpan hasil di properti (state), dan memberi pesan lewat `session()->flash('success', ...)` (di sini: toast).
 * `loading` setara variabel penanda "proses sedang berjalan" yang menonaktifkan tombol.
 *
 * DAFTAR ISI
 * - `AutomationSettings` (re-export tipe)  : bentuk pengaturan agen, aslinya di services/automationApi.ts.
 * - `useAutomationSettings()`              : baca dan simpan pengaturan agen (GET dan PUT /api/automation/settings).
 * - `JobSearchSourceStat`, `useJobSearch()`: cari lowongan (POST /api/automation/search) dan rapikan hasilnya.
 * - `useAIPipeline()`                      : surat lamaran, analisis kecocokan, ekstraksi skill (POST /api/ai/*).
 * - `useApprovalQueue()`                   : daftar persetujuan menunggu, riwayat, setujui, tolak, tulis ulang surat.
 * - `useRateLimits()`                      : status batas lamaran per situs (GET /api/rate-limits/status).
 * - `useLinkedInSession()`                 : status, impor, dan verifikasi sesi LinkedIn.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa fungsi hook mengembalikan `true`/`false`/`null`/string kosong, bukan melempar galat?"
 *    Jawab: galat sudah ditangkap di dalam hook dan diubah menjadi toast berbahasa Indonesia, jadi komponen
 *    cukup melihat nilai kembalian (mis. `if (await approve(id))`) tanpa try/catch sendiri.
 * 2. "Untuk apa blok `finally`?"
 *    Jawab: `finally` selalu dijalankan, baik sukses maupun gagal. Di sini dipakai untuk mematikan `loading`
 *    supaya tombol tidak terkunci selamanya bila terjadi galat.
 * 3. "Kenapa `searchJobs` punya cabang `cancelled` dan `failed`?"
 *    Jawab: pengguna bisa membatalkan pencarian (AbortController), dan "permintaan gagal" berbeda dari
 *    "pencarian jalan tetapi hasilnya nol". Pemanggil memerlukan pembedaan itu untuk teks yang ditampilkan.
 * 4. "Kenapa tipe `any` dipakai di beberapa tempat?"
 *    Jawab: bentuk jawaban backend belum dibuatkan tipe yang ketat di sisi frontend (alasan pastinya tidak
 *    tercatat di kode; kemungkinan demi kecepatan). Kelemahannya: TypeScript tidak akan menangkap salah ketik nama properti.
 */

// Hook bawaan React.
// - useState: "kotak ingatan" komponen; memanggil setter-nya memicu render ulang.
// - useEffect: kode yang berjalan sesudah render; dijalankan ulang hanya bila nilai di array dependensinya berubah.
// - useCallback: menjaga identitas sebuah fungsi tetap sama di antara render (berguna bila fungsi jadi dependensi).
// Aturan hook: hanya dipanggil di tingkat paling atas komponen atau hook lain, tidak di dalam if, loop, atau fungsi biasa.
// React: useState = variabel state komponen, useEffect = kode yang jalan sesudah tampil, useCallback = menjaga fungsi tetap sama antar render.
import { useState, useEffect, useCallback } from 'react'
// `automationApi` = objek berisi semua fungsi pemanggil API server otomasi (seperti kumpulan method pada kelas HTTP client).
// `type AutomationSettings` = impor khusus tipe (dihapus saat dikompilasi). `@/` = alias folder `src/`.
import { automationApi, type AutomationSettings } from '@/services/automationApi'
// sonner = pustaka notifikasi toast. `toast.success(...)` dan `toast.error(...)` memunculkan kotak kecil di layar.
// Padanan Laravel: flash message pada sesi.
import { toast } from 'sonner'
// describeApiError: mengubah galat dari server menjadi kalimat Indonesia yang bisa ditindaklanjuti pengguna.
// parseApiError: membongkar galat menjadi bagian-bagiannya (status HTTP, kode, dsb.); di sini dipakai untuk mengambil `code`.
import { describeApiError, parseApiError } from '@/lib/apiErrors'
// normalizeSearchHints: merapikan daftar petunjuk pencarian dari backend (bentuk salah menjadi daftar kosong).
import { normalizeSearchHints, type SearchHint } from '@/lib/searchHints'
// normalizeSearchQuery: merapikan objek `{ keywords, location, platforms }` yang menyatakan kata kunci yang benar-benar dipakai server.
import { normalizeSearchQuery, type SearchQueryUsed } from '@/lib/scanKeywords'

// `export type { ... }` = ekspor ulang khusus tipe (tidak ada kode runtime). Berkas lain cukup mengimpor tipe ini dari hook.
// Satu definisi saja, di services/automationApi.ts.
export type { AutomationSettings }

/**
 * Hook: membaca dan menyimpan pengaturan agen pengguna (nama, kota, kata kunci pencarian, dan sejenisnya).
 *
 * Nilai kembali: `{ settings, loading, saving, loadSettings, updateSettings, updateField }`.
 * - `settings`       : objek pengaturan terkini (awalnya `{}`).
 * - `loading/saving` : penanda sedang membaca / sedang menyimpan.
 * - `loadSettings()` : baca ulang dari server.
 * - `updateSettings(partial)`: kirim pengaturan ke server; mengembalikan `true` bila berhasil.
 * - `updateField(field, value)`: ubah satu isian di state saja (belum ke server), untuk form yang sedang diketik.
 *
 * Langkah kerja: (1) saat dipasang, efek memanggil `loadSettings()` sekali; (2) form mengubah isian lewat
 * `updateField`; (3) tombol simpan memanggil `updateSettings`, yang menggabungkan state saat ini dengan perubahan
 * dan mengirimnya lewat PUT.
 * Catatan: pencarian di `src/` tidak menemukan komponen yang memanggil hook ini (lihat header file).
 * Kalau diubah: mengganti `[]` pada `useEffect` dengan dependensi lain membuat pemuatan terulang; menghapus
 * `finally` membuat `loading` bisa menyangkut `true` saat galat.
 */
export function useAutomationSettings() {
  // Pola `const [nilai, setNilai] = useState(awal)`. `<AutomationSettings>` = generic TypeScript yang menyatakan tipe nilai.
  // `{}` = objek kosong (semua properti opsional).
  const [settings, setSettings] = useState<AutomationSettings>({})
  // Awal `true`: halaman langsung dalam keadaan "memuat" karena efek di bawah segera mengambil data.
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false) // true selama pengaturan sedang disimpan (dipakai untuk menonaktifkan tombol Simpan)

  // Efek dengan array dependensi kosong `[]` di akhir: dijalankan sekali saat komponen dipasang. Di sini memuat pengaturan
  // pertama kali. (Aturan lint `exhaustive-deps` biasanya meminta `loadSettings` masuk daftar; dengan `[]` ia tidak pernah diulang.)
  useEffect(() => {
    loadSettings() // ambil pengaturan dari server sekali, saat komponen dipasang
  }, []) // array dependency kosong: efek hanya jalan sekali

  /**
   * Membaca pengaturan dari server (GET /api/automation/settings).
   * Alur: nyalakan `loading` -> panggil API -> simpan hasil (atau `{}` bila kosong) -> toast bila gagal -> matikan `loading`.
   */
  const loadSettings = async () => {
    try { // coba ambil pengaturan; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      // `await` menunggu jawaban server tanpa membekukan layar. Jawaban kosong (null/undefined) diganti `{}` di baris berikut.
      const data = await automationApi.getSettings()
      // `data || {}` = bila `data` falsy (null/undefined) pakai objek kosong supaya `settings` tidak pernah null.
      setSettings(data || {})
    } catch (error) { // galat jaringan atau server
      // Galat jaringan atau server: pengguna melihat kalimat Indonesia. Argumen kedua = teks cadangan bila penyebabnya tidak dikenali.
      toast.error(describeApiError(error, 'Pengaturan agen belum bisa dimuat.'))
    } finally { // selalu jalan, sukses maupun gagal
      // Blok `finally`: selalu jalan (sukses maupun gagal), jadi `loading` tidak pernah tertinggal `true`.
      setLoading(false)
    }
  }

  /**
   * Menyimpan pengaturan ke server (PUT /api/automation/settings).
   * Parameter: `newSettings` = sebagian pengaturan yang diubah. `Partial<T>` = utility type TypeScript: semua properti T jadi opsional.
   * Nilai kembali: `true` bila tersimpan, `false` bila gagal (pemanggil memakainya untuk menutup dialog dan sebagainya).
   * Efek samping: `saving` dinyalakan lalu dimatikan; toast sukses/gagal; `settings` diperbarui dengan jawaban server.
   */
  const updateSettings = async (newSettings: Partial<AutomationSettings>) => {
    try { // coba simpan; galat ditangkap di catch
      setSaving(true) // nyalakan penanda menyimpan
      // Spread `{ ...a, ...b }` menyalin semua properti a lalu b; properti yang sama di `b` menimpa `a`. Jadi dikirim
      // pengaturan lengkap saat ini ditambah perubahan terbaru.
      const updated = await automationApi.updateSettings({ ...settings, ...newSettings })
      // Pakai jawaban server bila ada; kalau server tidak mengembalikan apa-apa, pakai gabungan lokal yang barusan dikirim.
      setSettings(updated || { ...settings, ...newSettings })
      toast.success('Pengaturan tersimpan.') // beri tahu pengguna bahwa penyimpanan berhasil
      return true // kembalikan true supaya pemanggil tahu simpan sukses
    } catch (error) { // simpan gagal
      toast.error(describeApiError(error, 'Pengaturan belum tersimpan.')) // tampilkan pesan galat yang ramah (describeApiError di lib/apiErrors.ts)
      return false // kembalikan false supaya pemanggil tahu simpan gagal
    } finally { // selalu jalan
      setSaving(false) // matikan penanda menyimpan
    }
  }

  /**
   * Mengubah SATU isian di state lokal (belum ke server).
   * Parameter: `field` = nama properti (`keyof AutomationSettings` = gabungan nama-nama properti tipe itu), `value` = nilai baru
   * (`any` = tipe apa saja, tanpa pemeriksaan).
   * `useCallback(fungsi, [])` membuat fungsinya bertahan sama di semua render karena tidak bergantung pada nilai luar.
   */
  const updateField = useCallback((field: keyof AutomationSettings, value: any) => {
    // Updater fungsional: React memberikan state terbaru sebagai `prev`. `[field]: value` = computed property name (nama
    // properti ditentukan nilai variabel `field` saat dijalankan). Hasilnya objek baru, sehingga React mendeteksi perubahan.
    setSettings((prev) => ({ ...prev, [field]: value }))
  }, []) // dependency kosong: fungsi updateField sama sepanjang hidup komponen

  return { settings, loading, saving, loadSettings, updateSettings, updateField } // hook mengembalikan state dan fungsi yang dipakai halaman Pengaturan
}

/**
 * Statistik pencarian satu sumber lowongan (platform) dari jawaban backend.
 * - `platform`: kode sumber (mis. "dealls"); `displayName`: nama tampilan bila ada.
 * - `fetched`: jumlah lowongan yang diambil dari sumber; `afterFilter`: jumlah sesudah disaring kata kunci/lokasi.
 * - `errors`: daftar pesan galat dari sumber itu (kosong bila lancar).
 */
export interface JobSearchSourceStat {
  platform: string // nama platform sumber lowongan
  displayName?: string // nama tampilan platform (opsional)
  fetched: number // jumlah lowongan yang diambil dari sumber
  afterFilter: number // jumlah lowongan sesudah disaring
  errors: string[] // pesan galat dari sumber (kosong bila lancar)
}

/**
 * Hook: pencarian lowongan lewat server otomasi, dipakai tombol "Cari lowongan baru" di halaman /jobs.
 *
 * Nilai kembali: `{ results, stats, loading, totalJobs, searchJobs }`.
 * - `results`  : hasil terkelompok per sumber dari pencarian terakhir.
 * - `stats`    : statistik per sumber; `totalJobs`: jumlah total lowongan; `loading`: sedang mencari.
 * - `searchJobs(params, options)`: menjalankan pencarian dan mengembalikan paket hasil lengkap (lihat JSDoc di fungsinya).
 * Kalau diubah: urutan `jobs` pada jawaban backend sengaja dipertahankan (sudah diurutkan menurut kata kunci), jadi
 * mengubah penyusunan `groups` tidak boleh menghilangkan urutan itu.
 */
export function useJobSearch() {
  // State hasil pencarian: daftar kelompok `{ platform, jobs }`. `any[]` = daftar lowongan tanpa tipe ketat.
  const [results, setResults] = useState<Array<{ platform: string; jobs: any[] }>>([])
  const [stats, setStats] = useState<JobSearchSourceStat[]>([]) // statistik per sumber lowongan
  const [loading, setLoading] = useState(false) // true selama pencarian berjalan
  const [totalJobs, setTotalJobs] = useState(0) // jumlah total lowongan hasil pencarian

  /**
   * Menjalankan pencarian lowongan (POST /api/automation/search) dan menyeragamkan bentuk jawabannya.
   *
   * Parameter:
   * - `params`  : `{ keywords?, location?, platforms? }` (semua opsional; bila kata kunci kosong, backend memakai kata kunci tersimpan atau jabatan di profil, dan menjawab 400 keywords_required bila keduanya kosong).
   * - `options` : `{ signal? }`, yaitu `AbortSignal` agar pencarian bisa dibatalkan pengguna.
   * Nilai kembali (selalu objek, tidak pernah melempar): `{ groups, jobs, hints, total, stats, query }` bila sukses;
   * `cancelled: true` bila dibatalkan; `failed: true` beserta `message` dan `code` bila gagal.
   *
   * Langkah kerja:
   * 1. Nyalakan `loading` dan panggil API.
   * 2. Ambil `jobs` (daftar datar, urutan backend). Bila ada `results` per sumber, pakai itu; bila tidak, kelompokkan
   *    sendiri menurut `platform` memakai Map.
   * 3. Hitung `total` dengan beberapa nama kolom cadangan; rapikan `hints` dan `query` lewat fungsi normalisasi.
   * 4. Simpan ke state dan kembalikan paket hasil.
   * 5. Bila galat `AbortError`: kembalikan `cancelled`. Galat lain: toast + kembalikan `failed`.
   * 6. `finally` mematikan `loading`.
   * Kasus tepi: bentuk jawaban backend lama/kosong ditangani lewat `?.` dan nilai cadangan, jadi tidak crash.
   * Efek samping: panggilan jaringan, tiga setState, toast saat gagal.
   * Kalau diubah: menghapus cabang `failed` membuat layar menulis "tidak ada lowongan" untuk permintaan yang sebenarnya gagal.
   */
  /**
   * POST /api/automation/search. Respons backend: { jobs, total, results: [{platform, jobs, errors}], stats, hints, ingest }.
   * Hasil dikelompokkan per sumber supaya kartu platform di AIJobScanner bisa menampilkan jumlahnya.
   * STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
   * `jobs` memuat semua lowongan dalam urutan jawaban backend (sudah diurutkan menurut kata kunci), karena `groups` per
   * sumber kehilangan urutan itu. `hints` = petunjuk melonggarkan pencarian dari backend (kosong bila tidak ada).
   */
  const searchJobs = async (
    params: { // parameter pencarian
      keywords?: string // kata kunci pencarian
      location?: string // lokasi pencarian
      platforms?: string[] // daftar platform yang dicari
    },
    options?: { signal?: AbortSignal }, // opsi; signal dari AbortController dipakai untuk membatalkan pencarian
  ): Promise<{ groups: Array<{ platform: string; jobs: any[] }>; jobs: any[]; hints: SearchHint[]; total: number; stats: JobSearchSourceStat[]; query: SearchQueryUsed | null; failed?: boolean; cancelled?: boolean; message?: string; code?: string }> => { // hasil: kelompok per platform, daftar lowongan datar, petunjuk, total, statistik, query yang dipakai server, dan penanda gagal atau dibatalkan
    try { // coba cari; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      // `data: any` = jawaban backend tanpa tipe. Semua pembacaan di bawah memakai `?.` (optional chaining: bila objek null,
      // hasilnya undefined, bukan galat) supaya bentuk jawaban yang tidak lengkap tidak membuat aplikasi crash.
      const data: any = await automationApi.searchJobs(params, options)
      // Daftar lowongan datar dari backend. `Array.isArray` memastikan benar-benar array; selain itu dianggap kosong.
      const jobs: any[] = Array.isArray(data?.jobs) ? data.jobs : []
      let groups: Array<{ platform: string; jobs: any[] }> // hasil yang dikelompokkan per platform; diisi di salah satu cabang if/else di bawah
      // Cabang 1: backend mengirim `results` yang sudah terkelompok per sumber ({ platform, jobs, errors }). `every(...)` memastikan
      // SEMUA elemen punya array `jobs`; kalau ada satu yang rusak, pakai cabang 2.
      if (Array.isArray(data?.results) && data.results.every((r: any) => Array.isArray(r?.jobs))) {
        // `map` mengubah tiap elemen menjadi `{ platform, jobs }` (membuang `errors` yang sudah masuk ke `stats`).
        groups = data.results.map((r: any) => ({ platform: String(r.platform), jobs: r.jobs }))
      } else { // cabang 2: backend tidak mengirim hasil terkelompok
        // Cabang 2: kelompokkan sendiri. `Map` = struktur kunci-nilai (seperti array asosiatif PHP) yang mengingat urutan sisip.
        // Kunci = nama platform huruf kecil; nilai = daftar lowongan platform itu.
        const byPlatform = new Map<string, any[]>()
        // Loop melewati tiap lowongan. `for...of` mengambil elemen langsung (bukan indeks).
        for (const j of jobs) {
          // `??` (nullish coalescing) = pakai nilai kanan hanya bila kiri null/undefined. Urutan cadangan: `platform`, lalu
          // `platform_source`, lalu 'all'. `String(...)` memastikan teks; `toLowerCase()` menyeragamkan huruf.
          const key = String(j?.platform ?? j?.platform_source ?? 'all').toLowerCase()
          // Tambah lowongan ke daftar milik kunci itu: ambil daftar lama (atau `[]` bila belum ada), salin dengan spread `[...]`,
          // lalu tambahkan `j` di belakang. Membuat array baru tiap kali, bukan mengubah yang lama.
          byPlatform.set(key, [...(byPlatform.get(key) ?? []), j])
        }
        // `Array.from(map, fungsi)` mengubah Map menjadi array; parameter `[platform, list]` = destructuring pasangan kunci-nilai.
        groups = Array.from(byPlatform, ([platform, list]) => ({ platform, jobs: list }))
      }
      // Jumlah total: coba `total`, lalu `total_jobs`, lalu panjang daftar. `Number(...)` mengubah ke angka; `|| 0` menangkap
      // hasil NaN (yang falsy) dan menggantinya dengan 0.
      const total = Number(data?.total ?? data?.total_jobs ?? jobs.length) || 0
      // Statistik per sumber; bila bukan array, pakai daftar kosong.
      const sourceStats: JobSearchSourceStat[] = Array.isArray(data?.stats) ? data.stats : []
      // Petunjuk untuk melonggarkan pencarian (backend hanya mengirimnya bila hasil sedikit). Bentuk salah -> `[]`.
      const hints = normalizeSearchHints(data?.hints)
      // Rapikan objek kata kunci yang dipakai server (atau `null` bila tidak valid).
      // STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
      // `query` = { keywords, location, platforms } dari backend: kata kunci yang benar-benar dipakai (objek, bukan string).
      // Ikut di tipe hasil searchJobs dan di ketiga return-nya (null pada jawaban gagal dan dibatalkan).
      const query = normalizeSearchQuery(data?.query)
      // Simpan hasil ke state hook supaya komponen yang memakai `results/stats/totalJobs` ikut diperbarui.
      setResults(groups)
      setStats(sourceStats) // simpan statistik ke state
      setTotalJobs(total) // simpan jumlah total ke state
      // `jobs`: pakai daftar datar asli bila ada (urutan backend). Bila kosong, gabungkan isi semua kelompok dengan `flatMap`
      // (map lalu ratakan satu tingkat).
      return { groups, jobs: jobs.length > 0 ? jobs : groups.flatMap((g) => g.jobs), hints, total, stats: sourceStats, query }
    } catch (error: any) { // galat saat mencari
      // Pencarian dibatalkan pengguna lewat AbortController: bukan galat, jadi tanpa toast. `error: any` pada `catch` di atas
      // memungkinkan membaca `error.name`.
      if (error?.name === 'AbortError' || options?.signal?.aborted) {
        return { groups: [], jobs: [], hints: [], total: 0, stats: [], query: null, cancelled: true, message: 'Pencarian dibatalkan oleh pengguna.' } // pencarian dibatalkan: kembalikan hasil kosong bertanda cancelled
      }
      // Ubah galat teknis menjadi kalimat untuk pengguna; sekaligus dipakai untuk toast dan dikembalikan ke pemanggil.
      const message = describeApiError(error, 'Gagal mencari lowongan.')
      toast.error(message) // tampilkan pesan galat ke pengguna
      // Kembalikan bentuk hasil yang sama (daftar kosong) dengan tanda `failed`, supaya pemanggil tidak perlu memeriksa `undefined`.
      // failed membedakan "permintaan gagal" dari "pencarian jalan tetapi hasilnya nol". message dan code membiarkan
      // pemanggil menampilkan penyebabnya (misalnya keywords_required) alih-alih kalimat umum tentang koneksi.
      return { groups: [], jobs: [], hints: [], total: 0, stats: [], query: null, failed: true, message, code: parseApiError(error).code }
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  return { results, stats, loading, totalJobs, searchJobs } // hook mengembalikan state hasil dan fungsi pencarian
}

/**
 * Hook: tiga pemanggilan AI lewat server (POST /api/ai/*): surat lamaran, analisis kecocokan, ekstraksi skill.
 * Satu `loading` dipakai bersama ketiganya. Setiap fungsi tidak pernah melempar: gagal berarti toast dan nilai cadangan
 * ('' untuk surat, `null` untuk analisis, `[]` untuk skill). Kuota draf dan batas laju AI dihitung di server; pesan
 * galatnya (mis. kuota habis) diterjemahkan `describeApiError`.
 * Catatan: pencarian di `src/` tidak menemukan komponen yang memanggil hook ini (lihat header file).
 */
export function useAIPipeline() {
  const [loading, setLoading] = useState(false) // true selama permintaan AI berjalan

  // Membuat surat lamaran lewat AI. Mengembalikan teks surat, atau '' bila gagal. `result.coverLetter || ''` menjaga hasil tetap string.
  const generateCoverLetter = async (params: {
    jobTitle: string // judul lowongan
    company: string // nama perusahaan
    jobDescription: string // deskripsi lowongan
    userProfile: any // profil pengguna yang dipakai AI (tanpa tipe ketat)
  }) => {
    try { // coba buat surat; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      const result = await automationApi.generateCoverLetter(params) // minta backend membuat surat dengan AI lewat automationApi (services/automationApi.ts)
      return result.coverLetter || '' // kembalikan teks surat; string kosong bila tidak ada
    } catch (error) { // gagal membuat surat
      // 429 quota_exhausted / rate_limited and 503 *_check_failed each get their own message.
      toast.error(describeApiError(error, 'Gagal membuat surat lamaran.'))
      return '' // kembalikan string kosong sebagai tanda gagal
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  // Menganalisis kecocokan deskripsi lowongan dengan daftar skill pengguna. Mengembalikan hasil analisis apa adanya, atau `null` bila gagal.
  const analyzeMatch = async (jobDescription: string, userSkills: string[]) => {
    try { // coba analisis; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      const result = await automationApi.analyzeMatch(jobDescription, userSkills) // minta backend menilai kecocokan deskripsi lowongan dengan skill pengguna
      return result // kembalikan hasil analisis apa adanya
    } catch (error) { // analisis gagal
      toast.error(describeApiError(error, 'Gagal menganalisis kecocokan lowongan.')) // tampilkan pesan galat yang ramah
      return null // kembalikan null sebagai tanda gagal
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  // Mengambil daftar skill dari deskripsi lowongan. Mengembalikan array skill, atau `[]` bila gagal.
  const extractSkills = async (jobDescription: string) => {
    try { // coba ambil skill; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      const result = await automationApi.extractSkills(jobDescription) // minta backend mengambil daftar skill dari deskripsi lowongan
      return result.skills || [] // kembalikan daftar skill; array kosong bila tidak ada
    } catch (error) { // pengambilan gagal
      toast.error(describeApiError(error, 'Gagal mengambil daftar skill dari lowongan.')) // tampilkan pesan galat yang ramah
      return [] // kembalikan array kosong sebagai tanda gagal
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  return { loading, generateCoverLetter, analyzeMatch, extractSkills } // hook mengembalikan penanda memuat dan tiga fungsi AI
}

/**
 * Hook: antrean persetujuan lamaran (daftar menunggu, riwayat, setujui, tolak, tulis ulang surat).
 *
 * Nilai kembali: `{ pending, history, loading, loadPending, loadHistory, approve, reject, regenerate }`.
 * Dipakai `AutomationStatusCard.tsx`. Ingat prinsip Applify: lamaran hanya diproses setelah pengguna menyetujuinya;
 * `approve(id)` hanya meneruskan klik pengguna ke server (POST /api/approvals/:id/approve), dan server yang memeriksa
 * aturan lanjutannya (masa berlaku, kanal, batas per situs).
 * Kalau diubah: menghapus `await loadPending()` setelah setujui/tolak membuat daftar di layar tidak langsung diperbarui.
 */
export function useApprovalQueue() {
  const [pending, setPending] = useState<any[]>([]) // daftar persetujuan yang menunggu
  const [history, setHistory] = useState<any[]>([]) // riwayat persetujuan
  const [loading, setLoading] = useState(false) // true selama daftar sedang dimuat

  // Membaca daftar persetujuan menunggu (GET /api/approvals/pending). Galat hanya dicatat di konsol (tanpa toast).
  const loadPending = async () => {
    try { // coba baca; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      const data = await automationApi.getPendingApprovals() // ambil daftar dari server lewat automationApi
      setPending(data || []) // simpan daftar; array kosong bila server mengembalikan null
    } catch (error) { // galat dibiarkan senyap di layar
      console.error('Failed to load pending approvals') // hanya dicatat di konsol pengembang
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  // Membaca riwayat persetujuan (GET /api/approvals/history?limit=&offset=), mirip paginasi `limit/offset` di SQL.
  // `params?:` = parameter opsional.
  const loadHistory = async (params?: { limit?: number; offset?: number }) => {
    try { // coba baca riwayat; galat ditangkap di catch
      const data = await automationApi.getApprovalHistory(params) // params berisi limit dan offset untuk halaman riwayat
      setHistory(data || []) // simpan riwayat; array kosong bila null
    } catch (error) { // galat dibiarkan senyap di layar
      console.error('Failed to load approval history') // hanya dicatat di konsol pengembang
    }
  }

  /**
   * Menyetujui satu lamaran. Parameter `id` = id persetujuan. Nilai kembali: `true` bila server menerima, `false` bila gagal.
   * Sesudah sukses daftar menunggu dibaca ulang supaya kartu yang sudah disetujui hilang dari daftar.
   */
  const approve = async (id: string) => {
    try { // coba setujui; galat ditangkap di catch
      await automationApi.approveApplication(id) // kirim keputusan Setujui ke server (POST /api/approvals/:id/approve); inilah izin kirim yang diminta alur human-in-the-loop
      toast.success('Lamaran disetujui.') // beri tahu pengguna bahwa lamaran disetujui
      await loadPending() // muat ulang daftar menunggu supaya kartu yang baru disetujui hilang dari daftar
      return true // kembalikan true: berhasil
    } catch (error) { // setujui gagal
      toast.error(describeApiError(error, 'Lamaran belum bisa disetujui.')) // tampilkan pesan galat yang ramah
      return false // kembalikan false: gagal
    }
  }

  // Menolak satu lamaran (POST /api/approvals/:id/reject), alasan opsional. `true` bila berhasil. Daftar dibaca ulang sesudahnya.
  const reject = async (id: string, reason?: string) => {
    try { // coba tolak; galat ditangkap di catch
      await automationApi.rejectApplication(id, reason) // kirim keputusan Tolak beserta alasan (opsional) ke server
      toast.success('Lamaran ditolak.') // beri tahu pengguna bahwa lamaran ditolak
      await loadPending() // muat ulang daftar menunggu
      return true // kembalikan true: berhasil
    } catch (error) { // tolak gagal
      toast.error(describeApiError(error, 'Lamaran belum bisa ditolak.')) // tampilkan pesan galat yang ramah
      return false // kembalikan false: gagal
    }
  }

  // Meminta AI menulis ulang surat lamaran sesuai `instructions` (POST /api/approvals/:id/regenerate). Mengembalikan teks
  // surat baru, atau '' bila gagal.
  const regenerate = async (id: string, instructions: string) => {
    try { // coba tulis ulang; galat ditangkap di catch
      const result = await automationApi.regenerateCoverLetter(id, instructions) // minta backend menyuruh AI menulis ulang surat sesuai `instructions`
      toast.success('Surat lamaran ditulis ulang.') // beri tahu pengguna bahwa surat ditulis ulang
      return result.cover_letter || '' // kembalikan surat baru; string kosong bila tidak ada
    } catch (error) { // penulisan ulang gagal
      toast.error(describeApiError(error, 'Gagal menulis ulang surat lamaran.')) // tampilkan pesan galat yang ramah
      return '' // kembalikan string kosong sebagai tanda gagal
    }
  }

  return {
    pending, // daftar menunggu
    history, // riwayat
    loading, // penanda memuat
    loadPending, // fungsi memuat daftar menunggu
    loadHistory, // fungsi memuat riwayat
    approve, // fungsi menyetujui
    reject, // fungsi menolak
    regenerate, // fungsi menulis ulang surat
  }
}

/**
 * Hook: status batas lamaran per situs (GET /api/rate-limits/status). `limits` bertipe `any` karena bentuknya mengikuti
 * jawaban server. `loadLimits()` dipanggil komponen (tidak otomatis saat dipasang). Gagal hanya dicatat di konsol.
 */
export function useRateLimits() {
  const [limits, setLimits] = useState<any>(null) // status batas laju dari server; null sebelum dimuat
  const [loading, setLoading] = useState(false) // true selama dimuat

  const loadLimits = async () => {
    try { // coba baca; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      const data = await automationApi.getRateLimitStatus() // baca status batas laju (rate limit) dari server
      setLimits(data) // simpan hasilnya
    } catch (error) { // galat dibiarkan senyap di layar
      console.error('Failed to load rate limits') // hanya dicatat di konsol pengembang
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  return { limits, loading, loadLimits } // hook mengembalikan status batas laju dan fungsi memuatnya
}

/**
 * Hook: status, impor, dan verifikasi sesi LinkedIn (cookie yang ditempel pengguna).
 *
 * Nilai kembali: `{ sessionError, sessionStatus, loading, checkSession, importSession, verifySession }`.
 * `sessionError` menyimpan galat impor/verifikasi terakhir (`{ code?, message }`) supaya halaman bisa menampilkannya terus;
 * toast saja akan hilang sendiri. Cookie dikirim ke server, yang mengenkripsinya sebelum disimpan (pesan galat
 * 503 dan 422 di `apiErrors.ts` menyangkut kunci enkripsi server). Dipakai `src/routes/linkedin-session.tsx`.
 * Perhatian: aturan produk Applify menetapkan melamar di LinkedIn tetap manual (lihat `applyChannel.ts`); halaman sesi ini
 * adalah fitur terpisah dari pengiriman lamaran.
 */
export function useLinkedInSession() {
  const [sessionStatus, setSessionStatus] = useState<any>(null) // status sesi LinkedIn dari server; null sebelum dibaca
  const [loading, setLoading] = useState(false) // true selama permintaan berjalan
  // Tipe `{ code?: string; message: string } | null` = objek dengan `message` wajib dan `code` opsional, atau `null` bila tidak ada galat.
  // Last import/verify failure, kept so the page can show it (a toast alone disappears).
  const [sessionError, setSessionError] = useState<{ code?: string; message: string } | null>(null)

  // Membaca status sesi LinkedIn (GET /api/linkedin/status). Mengembalikan data status, atau `null` bila gagal.
  const checkSession = async () => {
    try { // coba baca; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      const data = await automationApi.getLinkedInSessionStatus() // baca status sesi LinkedIn dari server
      setSessionStatus(data) // simpan status ke state
      return data // kembalikan status supaya pemanggil bisa memakainya
    } catch (error) { // galat saat membaca
      console.error('Failed to check LinkedIn session') // hanya dicatat di konsol pengembang
      return null // kembalikan null sebagai tanda gagal
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  // Mengirim cookie sesi LinkedIn ke server (POST /api/linkedin/import). Sukses: toast, lalu `checkSession()` memperbarui
  // status. Gagal: pesan disimpan di `sessionError` (tetap tampil) dan di toast. Mengembalikan hasil API atau `null`.
  const importSession = async (cookies: any, userAgent?: string) => {
    try { // coba impor; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      setSessionError(null) // hapus galat sesi sebelumnya
      const result = await automationApi.importLinkedInSession(cookies, userAgent) // kirim cookie sesi LinkedIn ke server untuk disimpan
      toast.success('Sesi LinkedIn berhasil diimpor.') // beri tahu pengguna bahwa impor berhasil
      await checkSession() // baca ulang status sesi supaya layar ikut diperbarui
      return result // kembalikan hasil impor
    } catch (error) { // impor gagal
      // 503 session_encryption_not_configured and 422 session_undecryptable are server-side problems:
      // say so instead of a generic failure, and keep the message on screen (see sessionError).
      const message = describeApiError(error, 'Gagal mengimpor sesi LinkedIn.')
      setSessionError({ code: parseApiError(error).code, message }) // simpan kode dan pesan galat supaya halaman bisa menampilkannya di layar
      toast.error(message) // tampilkan toast galat
      return null // kembalikan null sebagai tanda gagal
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  // Meminta server memeriksa apakah sesi masih sah (POST /api/linkedin/verify). Mengembalikan `true`/`false`.
  const verifySession = async () => {
    try { // coba verifikasi; galat ditangkap di catch
      setLoading(true) // nyalakan penanda memuat
      setSessionError(null) // hapus galat sesi sebelumnya
      const result = await automationApi.verifyLinkedInSession() // minta server memeriksa apakah sesi LinkedIn masih sah
      if (result.valid) toast.success('Sesi terverifikasi.') // sesi sah: beri tahu pengguna
      else toast.error('Sesi tidak valid. Impor ulang cookie LinkedIn.') // sesi tidak sah: minta impor ulang cookie
      return result.valid // kembalikan true atau false sesuai hasil server
    } catch (error) { // verifikasi gagal
      const message = describeApiError(error, 'Gagal memverifikasi sesi.') // ubah galat menjadi kalimat ramah
      setSessionError({ code: parseApiError(error).code, message }) // simpan kode dan pesan galat untuk ditampilkan di layar
      toast.error(message) // tampilkan toast galat
      return false // kembalikan false: gagal
    } finally { // selalu jalan
      setLoading(false) // matikan penanda memuat
    }
  }

  return {
    sessionError, // galat sesi (kode dan pesan) untuk ditampilkan di layar
    sessionStatus, // status sesi terakhir
    loading, // penanda memuat
    checkSession, // fungsi membaca status sesi
    importSession, // fungsi mengimpor cookie sesi
    verifySession, // fungsi memverifikasi sesi
  }
}
