// supabase = klien @supabase/supabase-js yang dibuat satu kali di lib/supabase.ts (alamat proyek dan anon key dari env
// Vite). Di file ini hanya dipakai untuk membaca sesi login (token JWT) di getAuthHeaders. `../` = naik satu folder,
// dari src/services ke src/.
/*
 * ===========================================================================
 * automationApi.ts : klien HTTP dari browser ke backend Fastify Applify
 * ===========================================================================
 *
 * PERAN FILE
 * File ini adalah pintu keluar frontend menuju backend Applify (folder backend/api, dibangun dengan Fastify). Semua
 * panggilan HTTP ke server otomasi dikumpulkan dalam satu objek bernama `automationApi`: satu method = satu endpoint.
 * Setiap method melakukan hal yang sama: (1) menyusun alamat `${apiBase()}/api/...`, (2) memasang header
 * `Authorization: Bearer <token login>` dari sesi Supabase, (3) memanggil `fetch` lewat pembungkus `apiFetch`, lalu
 * (4) mengembalikan JSON jawaban server. Bila aplikasi dijalankan dalam mode demo (VITE_MOCK_MODE bernilai "true"),
 * method tidak menghubungi server sama sekali dan mengembalikan data contoh dari folder src/mocks.
 *
 * Pembagian tugas dengan file service lain: pembacaan tabel yang cukup dijaga RLS (Row Level Security di Postgres)
 * dilakukan langsung lewat klien Supabase di services/profileService.ts, services/aiApplicationService.ts, dan
 * services/emailApplyService.ts. Pekerjaan yang butuh hak lebih tinggi (backend memakai kunci service-role yang
 * melewati RLS), memanggil AI dengan kunci rahasia milik server, menjalankan aturan bisnis (kuota, batas laju,
 * penjaga lamaran ganda, persetujuan), atau mengantre tugas untuk worker dan ekstensi, wajib lewat file ini.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: hooks/useAutomation.ts (pencarian, pengaturan, surat lamaran AI, persetujuan, sesi LinkedIn);
 *     routes/approvals.tsx, routes/jobs.tsx, routes/dashboard.tsx, routes/profile.tsx, routes/automation-settings.tsx;
 *     komponen seperti ApprovalReviewModal, OutcomeActions, JobCard, EmailApplyPanel, NotificationSettingsCard,
 *     ExtensionConnectCard, LlmKeysCard, OffPortalImportModal; dan service lain (approvalService, emailApplyService,
 *     formAnswerService, agentRunService, manualSubmitService, searchReadinessService).
 *   - Memanggil: lib/supabase.ts (mengambil sesi login untuk token), lib/apiErrors.ts (kelas ApiError),
 *     lib/appConfig.ts (alamat server dan penanda mode demo), serta berkas data contoh di src/mocks.
 *   - Di sisi server: backend/api/index.ts mendaftarkan semua rute. Semua rute di bawah /api dibungkus `authMiddleware`
 *     (backend/api/middleware/auth.ts, wajib header Bearer) kecuali /api/platforms (publik), /api/oauth, dan
 *     /api/extension yang memeriksa token sendiri.
 *   - Human-in-the-loop: tidak ada lamaran terkirim sebelum pengguna menekan Setujui. Itu terjadi lewat
 *     approveApplication (POST /api/approvals/:id/approve) yang dipanggil dari halaman /approvals.
 *
 * ANALOGI LARAVEL
 *   - `automationApi.x()` mirip kode Laravel yang memanggil API lain dengan `Http::withToken($token)->post($url, $data)`.
 *   - Rute plus handler di berkas-berkas folder backend/api/routes = gabungan routes/api.php dan Controller (Fastify tidak memisahkannya).
 *   - `authMiddleware` = middleware `auth:sanctum`: token Bearer dicek ke Supabase Auth, lalu `request.user` terisi.
 *   - `apiFetch` = HTTP client yang memanggil `->throw()`: status bukan 2xx berubah menjadi exception (`ApiError`).
 *   - Mode demo = `Http::fake()`: jawaban palsu tanpa jaringan.
 *   - Method `async` = fungsi yang mengembalikan Promise (hasil datang nanti). `await` menunggu hasilnya sebelum lanjut
 *     ke baris berikut, seperti menunggu jawaban HTTP client di Laravel.
 *
 * DAFTAR ISI
 *   mockLlmKeyRows      : penyimpanan kunci LLM tiruan untuk mode demo
 *   badResponse         : pembuat ApiError 502 bila bentuk jawaban server tidak dikenali
 *   apiBase             : alamat dasar server (atau penanda mode demo)
 *   getAuthHeaders      : header Content-Type dan Authorization Bearer
 *   apiFetch            : pembungkus fetch; satu-satunya tempat fetch dipanggil dan data contoh diaktifkan
 *   AutomationSettings  : bentuk data Pengaturan Agen
 *   automationApi       : objek berisi semua endpoint, urutan kelompoknya: pengaturan, pencarian, log dan antrean,
 *                         Gmail, persetujuan (approve, tolak, kirim ulang, klaim), AI, platform dan batas laju, sesi
 *                         LinkedIn, detail lowongan, impor PDF LinkedIn, token ekstensi, notifikasi, kunci API LLM
 *                         (BYOK), dan lowongan off-portal
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa browser tidak memanggil Supabase langsung saja, kenapa lewat backend?
 * J: Browser hanya memegang anon key dan token pengguna, yang dibatasi RLS. Pekerjaan seperti memanggil AI (kunci
 *    rahasia server), mengecek kuota dan batas laju, mencegah lamaran ganda, mengantre tugas worker, dan menulis dengan
 *    hak penuh tidak boleh dilakukan di browser karena kodenya bisa dibuka dan diubah siapa saja. Backend juga selalu
 *    memfilter data dengan user_id dari token, bukan dari isi permintaan.
 * T: Apa yang terjadi bila server mati atau token kedaluwarsa?
 * J: apiFetch melempar galat (TypeError dari fetch untuk jaringan putus, ApiError dengan status 401/429/503 dan seterusnya).
 *    Pemanggil menampilkannya lewat describeApiError (lib/apiErrors.ts). Data contoh tidak pernah dipakai diam-diam di
 *    luar mode demo, supaya pengguna tidak mengira lamaran atau antrean palsu itu nyata.
 * T: Kenapa banyak POST tanpa isi mengirim body '{}'?
 * J: Fastify menolak permintaan ber-Content-Type JSON yang body-nya kosong (kode FST_ERR_CTP_EMPTY_JSON_BODY), jadi
 *    dikirim objek kosong. Bila baris itu dihapus, endpoint terkait menjawab 400.
 * T: Apakah semua method di sini dipakai?
 * J: Tidak. Dicek dengan pencarian teks di src/: getLogs, getQueue, generateAnswer, fillForm, getPlatformLimit,
 *    getLinkedInInstructions, refreshLinkedInSession, getSessions, dan saveSession tidak punya pemanggil. Endpoint-nya
 *    ada di backend; alasan pastinya dibiarkan tidak tercatat di kode, kemungkinan sisa tahap awal pengembangan.
 */

import { supabase } from '../lib/supabase' // klien Supabase browser; di file ini hanya dipakai membaca token sesi login
// ApiError = kelas galat khusus (turunan Error) yang membawa status HTTP, teks jawaban server, dan header Retry-After.
// Dilempar oleh apiFetch; lib/apiErrors.ts punya describeApiError() yang mengubahnya menjadi kalimat Indonesia.
import { ApiError } from '../lib/apiErrors'
// Data contoh untuk mode demo (src/mocks/mockData.ts). Tanda `@/` = alias folder src/ (diatur di tsconfig dan
// vite.config.ts), mirip alias namespace `App\` di Laravel. Nilai ini hanya dibaca bila mode demo menyala.
import {
  mockJobs, // data tiruan lowongan (mode demo)
  mockAutomationSettings, // data tiruan pengaturan otomasi
  mockApprovals, // data tiruan persetujuan
  mockApprovalHistory, // data tiruan riwayat persetujuan
  mockLinkedInStatus, // data tiruan status LinkedIn
  mockRateLimits, // data tiruan batas kuota
  mockPlatforms, // data tiruan platform
  mockAiAnalysis, // data tiruan analisis AI
  mockLinkedInImportPreview, // data tiruan pratinjau impor LinkedIn
} from '@/mocks/mockData'

// getApiBaseUrl = alamat server dari VITE_API_URL (melempar ApiConfigError bila build produksi tidak mengaturnya);
// isMockMode = true bila VITE_MOCK_MODE bernilai "true". Keduanya dibaca saat dipanggil, bukan saat file dimuat.
import { getApiBaseUrl, isMockMode } from '@/lib/appConfig'
// `import type` = hanya mengimpor tipe TypeScript; barisnya dihapus saat kompilasi dan tidak ikut ke browser.
// Tipe jawaban enrichJob dan getSalaryBenchmark.
import type { EnrichJobResult, SalaryBenchmarkResult } from '@/lib/jobDetail'
// APPLIED_STATUS_CHUNK = ukuran potongan id lowongan per permintaan (300). parseAppliedStatuses = membersihkan JSON
// jawaban server yang tidak dipercaya. AppliedStatusMap = tipe peta id lowongan ke penanda sudah dilamar.
// Dipakai di getAppliedStatus. `type` di dalam kurung kurawal menandai impor tipe saja.
import { APPLIED_STATUS_CHUNK, parseAppliedStatuses, type AppliedStatusMap } from '@/lib/appliedStatus'
// Pendukung importLinkedInPdf: aiCvConsentHeaders = header `x-ai-consent: true` bila pengguna mencentang persetujuan;
// LINKEDIN_IMPORT_TIMEOUT_MS = batas tunggu 120 detik; parseImportPreview = memvalidasi jawaban server.
import { aiCvConsentHeaders, LINKEDIN_IMPORT_TIMEOUT_MS, parseImportPreview, type ImportPreview } from '@/lib/linkedinImport'
// Pendukung kunci API sendiri (BYOK), dari lib/llmKeys.ts: fungsi parse* mengubah JSON server menjadi tipe aman
// (hasil null bila bentuknya tidak dikenali), providerInfo = keterangan satu penyedia (mis. apakah sudah diperiksa),
// dan tipe-tipenya. Dipakai oleh getLlmKeys, saveLlmKey, testLlmKey, deleteLlmKey.
import {
  parseDeleteResponse, // memvalidasi jawaban hapus kunci
  parseLlmKeysResponse, // memvalidasi daftar kunci LLM dari server
  providerInfo, // mengambil keterangan satu penyedia dari daftar
  parseSaveResponse, // memvalidasi jawaban simpan kunci
  parseTestResponse, // memvalidasi jawaban uji kunci
  type LlmKeyRow, // tipe satu baris kunci
  type LlmKeysResponse, // tipe jawaban daftar kunci
  type LlmProvider, // tipe nama penyedia LLM
  type LlmTestResponse, // tipe jawaban uji kunci
} from '@/lib/llmKeys'
// Fungsi murni pembuat jawaban tiruan untuk kunci LLM di mode demo (menerima daftar kunci lama, mengembalikan daftar baru).
import { mockDeleteKey, mockLlmKeysResponse, mockSaveKey, mockTestKey } from '@/mocks/llmKeysMock'
// Masa berlaku token ekstensi yang diminta: 8 * 60 * 60 detik (8 jam). Nilai bawaan parameter createExtensionToken.
import { EXTENSION_TOKEN_TTL_SECONDS } from '@/lib/extensionConnect'
// Tipe untuk impor lowongan off-portal (lowongan dari caption, tautan, atau poster di luar portal kerja), dari lib/offPortal.ts.
import type {
  OffPortalParseResponse, // tipe jawaban penguraian lowongan off-portal
  OffPortalSourceType, // tipe sumber lowongan off-portal
  ParsedOffPortalJob, // tipe lowongan hasil penguraian
  SaveOffPortalResponse, // tipe jawaban simpan lowongan off-portal
} from '@/lib/offPortal'

/**
 * mockLlmKeyRows: penyimpanan sementara kunci API LLM milik pengguna untuk MODE DEMO saja.
 *
 * Ini variabel tingkat modul (di luar fungsi): satu salinan dipakai bersama semua pemanggil dan bertahan selama halaman
 * browser belum dimuat ulang. Dimuat ulang = kembali kosong (`[]`). Dibaca dan diganti (bukan diubah di tempat) oleh
 * getLlmKeys, saveLlmKey, testLlmKey, dan deleteLlmKey bila mode demo menyala. Di luar mode demo tidak pernah disentuh.
 * Kalau diubah: bila dibuat `const` dan diisi isi lain, fungsi mock harus mengubah isinya di tempat; saat ini setiap
 * fungsi mock mengembalikan daftar baru yang ditugaskan ulang, itu sebabnya harus `let`.
 */
// Kunci API sendiri (BYOK) di mode demo: hanya 4 karakter terakhir yang diingat, selama halaman terbuka.
let mockLlmKeyRows: LlmKeyRow[] = []

/**
 * badResponse: membuat ApiError 502 untuk kasus "server menjawab 2xx tetapi bentuk JSON-nya tidak dikenali".
 *
 * Nilai kembali: objek ApiError (belum dilempar; pemanggil menulis `throw badResponse()`). Teks galatnya sengaja berupa
 * JSON `{"code":"bad_response"}` supaya describeApiError() (lib/apiErrors.ts) bisa mengurai kodenya, sama seperti
 * jawaban galat asli dari server. Efek samping: tidak ada. Dipakai getLlmKeys, saveLlmKey, dan testLlmKey.
 * Kalau diubah: mengganti 502 menjadi 200 membuat galat dianggap bukan galat jaringan oleh pemanggil yang memeriksa status.
 */
const badResponse = () => new ApiError(502, JSON.stringify({ code: 'bad_response' }))

/**
 * apiBase: alamat dasar server otomasi yang dipasang di depan setiap path (`${apiBase()}/api/...`).
 *
 * Fungsi panah tanpa parameter, dihitung SETIAP dipanggil (bukan sekali saat file dimuat). Langkah:
 *   1. Mode demo: kembalikan teks penanda `demo://tanpa-server`. Alamat ini sengaja tidak bisa dihubungi; karena di mode
 *      demo apiFetch tidak pernah memanggil fetch, penanda itu tidak pernah dipakai di jaringan.
 *   2. Selain itu: `getApiBaseUrl()`, yaitu isi env VITE_API_URL tanpa garis miring di ujung. Di `vite dev` tanpa env,
 *      bawaannya server lokal; di build produksi tanpa env, fungsi itu melempar ApiConfigError.
 * `cond ? a : b` = operator ternary (seperti di PHP): bila cond benar pakai a, jika tidak pakai b.
 * Kalau diubah: bila membaca env dipindah ke luar fungsi (konstanta), galat konfigurasi muncul saat file dimuat dan
 * seluruh aplikasi bisa gagal tampil, bukan hanya fitur yang butuh server.
 */
// Alamat server dibaca saat dipanggil. Di build produksi tanpa VITE_API_URL ini melempar ApiConfigError,
// yang dijelaskan ke pengguna oleh describeApiError(). Localhost hanya dipakai saat `vite dev`.
// Mode demo tidak memanggil server (data contoh dipakai), jadi tidak butuh alamat.
const apiBase = () => (isMockMode() ? 'demo://tanpa-server' : getApiBaseUrl())

/**
 * getAuthHeaders: menyiapkan header HTTP untuk setiap permintaan ke backend.
 *
 * Nilai kembali (Promise): objek `{ 'Content-Type': 'application/json', Authorization?: 'Bearer <token>' }`.
 * Langkah:
 *   1. `supabase.auth.getSession()` membaca sesi login yang disimpan supabase-js di browser (memperbaruinya bila token
 *      sudah kedaluwarsa dan masih ada refresh token). Hasilnya `{ data: { session } }`.
 *   2. Ambil `access_token` (JWT) dengan `?.`: bila pengguna belum login, `session` null dan `token` jadi undefined,
 *      tidak ada galat.
 *   3. Susun objek: `...(token ? { Authorization: ... } : {})` memakai spread; bila ada token, properti Authorization
 *      ikut ditambahkan, bila tidak, yang disebar objek kosong (tidak menambah apa-apa).
 * Kasus tepi: tanpa token header Authorization tidak dikirim, backend menjawab 401 `Missing or invalid authorization header`.
 * Efek samping: membaca penyimpanan sesi browser; tidak menulis apa pun.
 * Kalau diubah: bila `Bearer ` salah ketik, authMiddleware di backend menolak semua permintaan (401). Bila Content-Type
 * dibuang, body JSON tidak terbaca Fastify. Method yang mengirim bukan JSON (PDF, DELETE) menimpa atau membuang
 * Content-Type itu sendiri (lihat importLinkedInPdf dan deleteLlmKey).
 */
async function getAuthHeaders() {
  const { data } = await supabase.auth.getSession() // baca sesi login saat ini dari penyimpanan browser
  const token = data.session?.access_token // token akses (JWT); ?. aman bila sesi kosong
  return { // objek header yang dikembalikan
    'Content-Type': 'application/json', // backend membaca badan permintaan sebagai JSON
    ...(token ? { Authorization: `Bearer ${token}` } : {}), // sertakan "Authorization: Bearer <token>" hanya bila ada sesi; ...(kondisi ? {..} : {}) = sebar objek secara bersyarat
  }
}

/**
 * apiFetch: satu-satunya tempat `fetch` dipanggil di file ini. Semua method `automationApi` lewat sini.
 *
 * Generics `<T>` = tipe jawaban yang diharapkan pemanggil, mis. apiFetch<{ success: boolean }>(...). T hanya membantu
 * TypeScript saat menulis kode; saat jalan tidak ada pemeriksaan bentuk JSON (tidak seperti `$request->validate()` di
 * Laravel). Karena itu beberapa method memeriksa bentuk jawaban sendiri lewat fungsi parse*.
 *
 * Parameter:
 *   - url     : alamat lengkap, biasanya `${apiBase()}/api/...`.
 *   - options : opsi `fetch` standar (`RequestInit`: method, headers, body, signal, credentials). Boleh kosong.
 *   - mockFn  : fungsi pembuat data contoh. Hanya dijalankan di mode demo.
 *   - delay   : jeda tiruan dalam milidetik sebelum data contoh dikembalikan (agar tampilan "memuat" terlihat). Bawaan 0.
 * Nilai kembali: Promise<T> berisi hasil `res.json()` (JSON jawaban sudah diubah menjadi objek JavaScript).
 *
 * Langkah kerja:
 *   1. Mode demo dan mockFn ada: tunggu `delay` ms (bila > 0), lalu kembalikan data contoh. Tidak ada jaringan.
 *   2. Selain itu panggil `fetch(url, options)`: permintaan HTTP sungguhan.
 *   3. Status bukan 2xx (`!res.ok`): baca header Retry-After, ubah ke angka, lalu lempar ApiError(status, teksJawaban,
 *      retryAfter). Teks jawaban dibiarkan mentah karena pemanggil dan describeApiError mengurai JSON `{ error, code }`.
 *   4. Status 2xx: `return res.json()`.
 *
 * Kasus tepi: jaringan putus, server mati, atau CORS menolak: `fetch` sendiri melempar TypeError dan diteruskan apa
 * adanya (bukan ApiError). Jawaban 2xx tanpa isi JSON membuat `res.json()` melempar SyntaxError.
 * Efek samping: permintaan jaringan; tidak mengubah state apa pun.
 * Kalau diubah: bila `isMockMode() && mockFn` diganti menjadi "pakai data contoh saat galat", pengguna melihat lamaran
 * dan antrean palsu seperti nyata (itulah bug yang sengaja dibuang). Bila `!res.ok` dihapus, jawaban galat server
 * dianggap sukses dan layar memproses data yang salah.
 */
/**
 * Semua panggilan ke server otomasi lewat sini.
 *
 * `mockFn` hanya dipakai bila VITE_MOCK_MODE === 'true' (mode demo). Di luar mode demo, galat jaringan atau
 * status non-2xx selalu dilempar ke pemanggil, termasuk untuk GET. Data contoh diam-diam akan membuat
 * pengguna mengira lamaran, persetujuan, atau antrean palsu itu nyata.
 */
// KONSEP: apiFetch adalah satu pintu untuk semua panggilan ke backend Fastify. Contoh: apiFetch(`${apiBase()}/api/approvals/abc/close`, opsi POST dengan header token) lalu backend menjawab 200 {"success":true}, fungsi mengembalikan objek itu. Bila backend menjawab 409 {"error":"...","code":"already_resolved"}, dilempar ApiError(409, teksMentah) dan pemanggil mengurainya (describeApiError).
// Bila gagal: jaringan putus = fetch sendiri melempar TypeError (bukan ApiError); status bukan 2xx = ApiError; JSON rusak pada status 2xx = res.json() melempar SyntaxError. Semua galat sampai ke pemanggil, tidak ditelan di sini.
// Kalau diubah: bila pemeriksaan !res.ok dihapus, jawaban galat (401, 429, 500) dianggap data sukses dan tampil sebagai data kosong. Cara lain yang hasilnya sama: pustaka axios (otomatis melempar galat untuk status bukan 2xx) atau TanStack Query yang membungkus fetch ini.
async function apiFetch<T>(
  url: string, // alamat lengkap endpoint
  options?: RequestInit, // opsi fetch standar (method, headers, body, signal)
  mockFn?: () => T, // pembuat data contoh untuk mode demo
  delay = 0, // jeda tiruan (ms) sebelum data contoh dikembalikan
): Promise<T> {
  // Hanya bila mode demo menyala DAN pemanggil menyediakan fungsi data contoh. Syarat kedua penting: method yang tidak
  // punya data contoh (mis. getGmailStatus) tetap memanggil server walau di mode demo, kecuali ia menanganinya sendiri.
  if (isMockMode() && mockFn) {
    // Jeda buatan: Promise yang selesai sesudah `delay` ms (setTimeout), lalu ditunggu dengan await.
    if (delay > 0) await new Promise(r => setTimeout(r, delay))
    return mockFn() // mode demo: kembalikan data contoh tanpa jaringan
  }
  // Permintaan HTTP sungguhan. `res` = objek Response (status, header, body); isi body belum dibaca di titik ini.
  const res = await fetch(url, options)
  // res.ok bernilai true untuk status 200 sampai 299. Selain itu dianggap galat dan dilempar sebagai ApiError.
  if (!res.ok) {
    // Keep the response text as the message (callers parse it) and add the status and Retry-After header,
    // so describeApiError() can tell 401, 429 quota_exhausted, 429 rate_limited and 503 apart.
    // Retry-After = jumlah detik menunggu yang dikirim server pada 429 atau 503. `headers.get` memberi null bila headernya
    // tidak ada; Number(null) = 0 sehingga nanti tidak diteruskan (syarat `> 0` di bawah).
    const retryAfter = Number(res.headers.get('Retry-After'))
    // `await res.text()` membaca body sebagai teks mentah (JSON galat dibiarkan utuh). Argumen ketiga hanya diisi bila
    // angkanya sah dan positif; selain itu undefined (tidak ada saran waktu tunggu).
    throw new ApiError(res.status, await res.text(), Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined)
  }
  // Mengurai body JSON menjadi objek JavaScript. Karena apiFetch async, nilai ini otomatis dibungkus Promise.
  return res.json()
}

/**
 * AutomationSettings: bentuk data "Pengaturan Agen" satu pengguna, kira-kira cermin kolom tabel
 * `user_automation_settings` (daftar kolom yang boleh diubah dipegang backend/services/automation-settings.ts).
 *
 * `interface` hanya ada saat kompilasi (mirip docblock tipe di PHP); tidak ada kodenya di browser. Tanda `?` setelah nama
 * = properti boleh tidak ada, karena updateSettings mengirim sebagian kolom saja (Partial). `number | null` = angka
 * atau null; null berarti pengguna mengosongkan isian dan kolom database memang boleh NULL.
 * Dipakai oleh getSettings dan updateSettings, halaman Pengaturan (routes/automation-settings.tsx), halaman Profil,
 * dan form data pribadi di ApprovalReviewModal.
 */
export interface AutomationSettings {
  // Data pribadi untuk mengisi formulir lamaran: nama, kontak, alamat, pertanyaan demografi, status visa, kewarganegaraan.
  // Menurut komentar backend, data yang baru diisi dipakai langsung oleh perencana pengisian formulir ekstensi.
  first_name?: string
  last_name?: string // nama belakang
  phone_number?: string // nomor telepon
  current_city?: string // kota tempat tinggal
  street?: string // alamat jalan
  state?: string // provinsi atau negara bagian
  zipcode?: string // kode pos
  country?: string // negara
  ethnicity?: string // etnis (isian formulir portal)
  gender?: string // jenis kelamin (isian formulir portal)
  disability_status?: string // status disabilitas (isian formulir portal)
  veteran_status?: string // status veteran (isian formulir portal)
  years_of_experience?: string // lama pengalaman kerja
  require_visa?: string // butuh visa atau tidak
  website?: string // alamat situs web pribadi
  linkedin_url?: string // tautan profil LinkedIn
  us_citizenship?: string // status kewarganegaraan AS (isian formulir portal)
  // Angka: gaji yang diinginkan, gaji atau kompensasi saat ini (current_ctc), dan masa pemberitahuan (notice_period, satuan hari).
  // null = dikosongkan oleh pengguna (kolom database boleh null)
  desired_salary?: number | null
  current_ctc?: number | null // gaji saat ini
  notice_period?: number | null // masa pemberitahuan (notice period)
  // Teks profil untuk pengisian formulir: headline dan ringkasan LinkedIn, surat lamaran bawaan, perusahaan terakhir, dan tingkat keyakinan.
  linkedin_headline?: string
  linkedin_summary?: string // ringkasan profil LinkedIn
  cover_letter?: string // surat lamaran bawaan
  recent_employer?: string // perusahaan terakhir
  confidence_level?: string
  // Preferensi pencarian lowongan: kata kunci, lokasi, filter level pengalaman, jenis kerja, tipe tempat kerja, dan easy_apply_only.
  // Di database daftar teks ini disimpan sebagai kolom jsonb.
  search_keywords?: string[]
  search_location?: string | null // lokasi pencarian
  experience_level_filter?: string[] // filter tingkat pengalaman
  job_type_filter?: string[] // filter jenis pekerjaan
  work_type_filter?: string[] // filter model kerja
  easy_apply_only?: boolean // hanya lowongan Easy Apply
  // Daftar hitam perusahaan dan kata, serta daftar putih kata (daftar teks).
  blacklist_companies?: string[]
  blacklist_words?: string[] // kata terlarang pada lowongan
  whitelist_words?: string[] // kata yang harus ada pada lowongan
  // Perilaku agen (boolean). Dari namanya: berhenti sebelum menekan Submit, berhenti saat ada pertanyaan yang gagal dijawab,
  // dan menimpa jawaban lama. Bila ingin tahu pemakainya, cari nama kolom ini di worker/ dan backend/.
  pause_before_submit?: boolean
  pause_at_failed_question?: boolean // berhenti bila ada pertanyaan yang gagal dijawab
  overwrite_previous_answers?: boolean // timpa jawaban lama
  // Pilihan penyedia dan nama model AI (teks bebas).
  ai_provider?: string
  ai_model?: string // model AI
}

/**
 * automationApi: objek yang menampung seluruh endpoint backend. Dipanggil sebagai `automationApi.namaMethod(...)`.
 *
 * Semua method `async` (mengembalikan Promise) dan memakai pola yang sama:
 *
 *   return apiFetch<TipeJawaban>(
 *     `${apiBase()}/api/...`,                               argumen 1: alamat (template literal dengan `${...}`)
 *     { method, headers: await getAuthHeaders(), body },    argumen 2: opsi fetch (GET boleh tanpa method)
 *     () => dataContoh,                                     argumen 3: dipakai hanya di mode demo
 *     jedaMs,                                               argumen 4: jeda tiruan mode demo (opsional)
 *   )
 *
 * Catatan umum:
 *   - `encodeURIComponent(id)` pada path mengubah karakter khusus (mis. `/` atau spasi) menjadi aman untuk URL. Sebagian
 *     method lama tidak memakainya (getApproval, rejectApplication, regenerateCoverLetter, getPlatformLimit); id yang
 *     dipakai berupa UUID sehingga tidak bermasalah dalam praktik.
 *   - `JSON.stringify(x)` mengubah objek JavaScript menjadi teks JSON untuk body. Nilai undefined dibuang otomatis.
 *   - Status galat (401, 403, 404, 409, 410, 422, 429, 5xx) dilempar sebagai ApiError; pemanggil mengurai `message`-nya
 *     (teks JSON server) lewat lib/apiErrors.ts. Daftar kode galat tiap endpoint ada di komentar method dan di
 *     lib/apiErrors.ts.
 * Kalau diubah: nama method dan bentuk jawaban dibaca oleh banyak komponen dan dijaga tes yang membaca teks sumber ini
 * (folder tests/), jadi mengganti nama atau menggeser alamat endpoint akan membuat tes itu gagal.
 */
export const automationApi = {
  // Settings
  /**
   * getSettings: mengambil Pengaturan Agen pengguna yang sedang login.
   * Endpoint: GET /api/automation/settings (backend/api/routes/automation.ts), tanpa body.
   * Jawaban: objek `AutomationSettings`; `{}` bila pengguna belum pernah menyimpan pengaturan. Backend membaca satu baris
   * `user_automation_settings WHERE user_id = <id dari token> LIMIT 1` (maybeSingle) dan menambahkan
   * `extension_auto_use: false` bila kolom itu belum ada di database.
   * Galat: 401 bila token salah; 500 `settings_load_failed` bila query database gagal.
   * Mode demo: mengembalikan `mockAutomationSettings` (dipaksa bertipe AutomationSettings dengan `as`).
   * Dipanggil oleh: hooks/useAutomation.ts, routes/automation-settings.tsx, routes/profile.tsx, services/searchReadinessService.ts.
   */
  async getSettings(): Promise<AutomationSettings> {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/automation/settings`, // alamat: GET /api/automation/settings (GET karena method tidak diisi)
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockAutomationSettings as AutomationSettings, // data contoh untuk mode demo
    )
  },

  /**
   * updateSettings: menyimpan sebagian atau seluruh Pengaturan Agen.
   * Endpoint: PUT /api/automation/settings, body JSON = objek pengaturan (hanya kolom yang ingin diubah).
   * `Partial<T>` = semua properti T menjadi opsional.
   * Yang dilakukan backend: (1) `sanitizeSettingsPatch` meloloskan hanya kolom yang ada di daftar putih dan memaksa tipenya
   * (id, user_id, created_at dibuang; user_id selalu diisi dari token); (2) bila baris pengguna sudah ada di
   * `user_automation_settings` dijalankan UPDATE ... WHERE user_id, bila belum dijalankan INSERT; (3) kolom opsional yang
   * belum ada di database dibuang dan penyimpanan diulang; (4) cache konteks perencana ekstensi dibersihkan supaya data
   * baru langsung dipakai.
   * Jawaban: baris pengaturan terbaru. Galat: 500 `settings_save_failed`.
   * Mode demo: menggabungkan `mockAutomationSettings` dengan `settings` memakai spread (`{ ...a, ...b }`: kunci dari b
   * menimpa kunci yang sama di a) dan mengisi `updated_at`; tidak ada yang tersimpan sungguhan.
   * Dipanggil oleh: hooks/useAutomation.ts, ApprovalReviewModal, routes/automation-settings.tsx, routes/profile.tsx.
   * Kalau diubah: mengirim kolom di luar daftar putih tidak berefek (diabaikan backend), bukan galat.
   */
  async updateSettings(settings: Partial<AutomationSettings>) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/automation/settings`, // alamat: PUT /api/automation/settings
      { // opsi fetch
        method: 'PUT', // PUT = ganti pengaturan di server
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify(settings), // badan permintaan: objek pengaturan diubah menjadi teks JSON
      },
      () => ({ ...mockAutomationSettings, ...settings, updated_at: new Date().toISOString() }), // data contoh mode demo: gabungan pengaturan lama dan baru
    )
  },

  // Job Search
  /**
   * searchJobs: mencari lowongan baru dari banyak sumber dan menyimpannya ke tabel `jobs`. Ini tombol "Cari lowongan baru".
   * Endpoint: POST /api/automation/search. Body: `{ keywords?, location?, platforms? }`. Backend sebenarnya menerima juga
   * `companies`, `persist`, `limit`, dan `pages`, tetapi method ini tidak mengirimnya.
   * Parameter kedua `options.signal` = AbortSignal dari AbortController milik pemanggil, supaya pencarian bisa dibatalkan
   * (fetch berhenti). `options?.signal` memakai optional chaining: bila options tidak diberikan hasilnya undefined.
   * Yang dilakukan backend (automationService.searchJobs): mengumpulkan lowongan dari beberapa sumber lewat klien MCP,
   * meranking relevansi, lalu menyimpannya (persist bawaan true). Bila `location` kosong dipakai lokasi dari Pengaturan
   * Agen, lalu bawaan "Indonesia, Remote".
   * Jawaban: `{ jobs, total, results (per platform), total_jobs, stats, hints, ingest, query, durationMs }`.
   * Galat: 400 dengan `code` bila masukan kurang (mis. tanpa kata kunci dan profil kosong), 500 bila pencarian gagal.
   * Mode demo: setelah jeda 1500 ms mengembalikan `{ jobs: mockJobs, total }`.
   * Dipanggil oleh: hooks/useAutomation.ts (fungsi searchJobs di sana mengelompokkan hasil per platform).
   */
  async searchJobs(params: { keywords?: string; location?: string; platforms?: string[] }, options?: { signal?: AbortSignal }) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/automation/search`, // alamat: POST /api/automation/search
      { // opsi fetch
        method: 'POST', // POST = mulai pencarian
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify(params), // kata kunci, lokasi, dan platform sebagai JSON
        signal: options?.signal, // signal memungkinkan pemanggil membatalkan permintaan (AbortController)
      },
      () => ({ jobs: mockJobs, total: mockJobs.length }), // data contoh mode demo: daftar lowongan tiruan dan jumlahnya
      1500, // jeda tiruan 1500 ms agar tampilan memuat terlihat
    )
  },

  // Logs
  /**
   * getLogs: membaca log aktivitas lamaran pengguna (tabel `application_logs`), terbaru dulu.
   * Endpoint: GET /api/automation/logs?limit=&offset=&action=&status=. Backend memberi bawaan limit 50 dan offset 0.
   * Setara SQL: `SELECT * FROM application_logs WHERE user_id = ? [AND action = ?] [AND status = ?]
   * ORDER BY created_at DESC LIMIT limit OFFSET offset`.
   * Catatan sintaks: `new URLSearchParams(params as any).toString()` mengubah objek menjadi query string
   * (`limit=50&offset=0`). `as any` mematikan pemeriksaan tipe karena URLSearchParams mengharapkan nilai teks sedangkan
   * `params` berisi angka. Kelemahannya: properti bernilai undefined menjadi teks "undefined" di URL.
   * Mode demo: `[]`. TIDAK ADA pemanggil di src/ saat ini (dicek dengan pencarian teks); log dibaca langsung lewat
   * Supabase di service lain.
   */
  async getLogs(params?: { limit?: number; offset?: number; action?: string; status?: string }) {
    // URLSearchParams mengubah objek { limit, offset, action, status } menjadi teks query "limit=20&offset=0" (bila params undefined, hasilnya teks kosong). Padanan Laravel: http_build_query($request->only(...)). Cara lain yang hasilnya sama: merangkai string manual `?limit=${limit}&offset=${offset}` (rawan lupa encodeURIComponent).
    const query = new URLSearchParams(params as any).toString() // query string dari parameter; as any = TypeScript dilonggarkan karena params bisa undefined
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/automation/logs?${query}`, // alamat: GET /api/automation/logs?limit=...&offset=...
      { headers: await getAuthHeaders() }, // header dengan token login
      () => [], // data contoh mode demo: daftar kosong
    )
  },

  // Queue
  /**
   * getQueue: membaca antrean tugas agen (tabel `automation_queue`) milik pengguna, urut waktu jadwal naik.
   * Endpoint: GET /api/automation/queue, dengan `?status=<nilai>` bila parameter diisi (nilainya tidak di-encode).
   * Setara SQL: `SELECT * FROM automation_queue WHERE user_id = ? [AND status = ?] ORDER BY scheduled_at ASC`.
   * Mode demo: `[]`. TIDAK ADA pemanggil di src/ saat ini: halaman antrean memakai services/automationQueue.ts yang
   * membaca tabel itu langsung lewat Supabase.
   */
  async getQueue(status?: string) {
    const query = status ? `?status=${status}` : '' // bila status diberikan tambahkan ?status=..., selain itu tanpa filter
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/automation/queue${query}`, // alamat: GET /api/automation/queue (opsional ?status=)
      { headers: await getAuthHeaders() }, // header dengan token login
      () => [], // data contoh mode demo: antrean kosong
    )
  },

  /**
   * getGmailStatus: apakah akun Gmail pengguna sudah tersambung (dipakai fitur kirim lamaran lewat email).
   * Endpoint: GET /api/oauth/status. Rute ini di luar authMiddleware tetapi memeriksa token sendiri. Backend membaca baris
   * `platform_sessions` (platform = 'gmail') dan menjawab `{ gmail, connected, needs_reconnect, email }`; method ini hanya
   * memakai `gmail` dan `email`.
   * Nilai kembali: objek tadi, atau `null` bila status TIDAK BISA dicek (jaringan atau server gagal). `null` berbeda dari
   * `{ gmail: false }`: pemanggil harus membedakan "tidak diketahui" dari "belum tersambung", maka tidak ada data pengganti.
   * Tipe `X | null` = union: nilainya X atau null. Galat ditulis ke console lewat `console.warn` lalu dibungkus jadi null.
   * Mode demo: `{ gmail: true, email: null }` (langsung kembali, tidak lewat apiFetch).
   * Dipanggil oleh: services/emailApplyService.ts (loadEmailApplyData).
   * Kalau diubah: bila galat dilempar, daftar persetujuan ikut gagal; saat ini galat hanya membuat tombol Gmail tampil
   * "belum diketahui".
   */
  /**
   * Is the current user's Gmail connected (GET /api/oauth/status)? null = could not be checked. The email
   * channel needs it, and a failed request must not look like "connected", so there is no placeholder fallback.
   */
  async getGmailStatus(): Promise<{ gmail: boolean; email?: string | null } | null> {
    if (isMockMode()) return { gmail: true, email: null } // mode demo: anggap Gmail terhubung
    try { // galat jaringan atau server ditangkap di catch
      return await apiFetch<{ gmail: boolean; email?: string | null }>(`${apiBase()}/api/oauth/status`, { headers: await getAuthHeaders() }) // GET /api/oauth/status; await di dalam try agar galatnya tertangkap di catch di bawah
    } catch (err) { // galat dari backend atau jaringan
      console.warn('[automationApi] Gmail status unavailable:', err) // hanya catat peringatan di konsol: status Gmail tidak kritis untuk halaman
      return null // kembalikan null = "status tidak diketahui"; pemanggil menampilkan keadaan netral
    }
  },

  /**
   * startGmailOAuth: meminta alamat halaman izin Google untuk menyambungkan Gmail.
   * Endpoint: POST /api/oauth/google/init dengan body '{}'. Backend menjawab `{ url }` (URL OAuth Google yang dibuat
   * `issueStartUrl`) dan memasang cookie nonce HttpOnly. Galat 503 bila Gmail belum dikonfigurasi di server.
   * `credentials: 'include'` membuat browser menyimpan cookie dari jawaban lintas origin (frontend dan backend beda
   * domain). Tanpa itu cookie nonce tidak tersimpan dan callback Google ditolak.
   * Nilai kembali: teks URL. Pemanggil (EmailApplyPanel) lalu memindahkan browser ke URL itu; sesudah pengguna setuju,
   * Google mengembalikannya lewat backend ke /settings?gmail=connected.
   * Mode demo: alamat `/settings?gmail=connected` di origin saat ini (`typeof window` dicek agar aman di luar browser).
   */
  /** Memulai alur Gmail OAuth lewat endpoint POST terautentikasi dengan credentials agar cookie nonce HttpOnly tersimpan lintas origin. */
  async startGmailOAuth(): Promise<string> {
    if (isMockMode()) return `${typeof window !== 'undefined' ? window.location.origin : ''}/settings?gmail=connected` // mode demo: tujuan tiruan sesudah "terhubung"
    const res = await apiFetch<{ url: string }>(`${apiBase()}/api/oauth/google/init`, { // POST /api/oauth/google/init: backend membuat URL persetujuan Google (OAuth) dan mengembalikannya
      method: 'POST', // POST karena membuat state OAuth di server
      credentials: 'include', // credentials include = kirim cookie ke backend agar state OAuth cocok saat Google mengarahkan kembali
      headers: await getAuthHeaders(), // header dengan token login
      // Fastify menolak POST ber-Content-Type JSON tanpa isi (FST_ERR_CTP_EMPTY_JSON_BODY), jadi kirim objek kosong.
      body: '{}',
    })
    return res.url // kembalikan URL persetujuan Google; pemanggil mengarahkan browser ke sana
  },

  /**
   * addToQueue: memasukkan satu tugas ke antrean agen lewat backend. Satu-satunya pemakai saat ini: email_apply.
   * Endpoint: POST /api/automation/queue. Body: `{ job_type, payload, priority }`.
   * Penjaga di backend (queueService.addUserJob dan queue-guard.ts): hanya jenis tugas yang ada di daftar izin yang
   * diterima (selain itu 400 `job_type_not_allowed`); `priority` kiriman klien DIABAIKAN (prioritas ditentukan server per
   * jenis tugas); klien tidak bisa menyetel penanda `approved`; email_apply butuh baris persetujuan yang terverifikasi
   * (403 `approval_required`) dan alamat email tunggal yang valid (400 `invalid_apply_email`); 409 `channel_conflict` bila
   * persetujuan sudah punya antrean aktif.
   * Jawaban: info tugas yang dibuat. `payload: any` = tipe bebas (tanpa pemeriksaan TypeScript); isi yang benar dibuat
   * buildEmailApplyRequest di lib/emailApply.ts.
   * Mode demo: objek `{ success: true, id: 'q-<waktu>', jobType, status: 'queued' }`.
   * Dipanggil oleh: services/emailApplyService.ts (enqueueEmailApply).
   */
  async addToQueue(jobType: string, payload: any, priority?: number) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/automation/queue`, // alamat: POST /api/automation/queue
      { // opsi fetch
        method: 'POST', // POST = tambah tugas ke antrean
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify({ job_type: jobType, payload, priority }), // jenis tugas, muatan, dan prioritas sebagai JSON
      },
      () => ({ success: true, id: `q-${Date.now()}`, jobType, status: "queued" }), // data contoh mode demo: id tiruan dan status queued
    )
  },

  // Approvals
  /**
   * getPendingApprovals: daftar persetujuan yang MENUNGGU keputusan pengguna (kartu di halaman /approvals).
   * Endpoint: GET /api/approvals/pending. Setara SQL: `SELECT * FROM approval_requests WHERE user_id = ? AND
   * status = 'pending' AND expires_at > now() ORDER BY created_at DESC`. Backend juga menyegarkan jawaban formulir
   * (`answers`) dan menambah penjelasan kartu sebelum mengirim.
   * Mode demo: `mockApprovals`.
   * Dipanggil oleh: hooks/useAutomation.ts, routes/approvals.tsx, routes/dashboard.tsx, services/approvalService.ts.
   */
  async getPendingApprovals() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals/pending`, // alamat: GET /api/approvals/pending (persetujuan yang menunggu keputusan pengguna)
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockApprovals, // data contoh mode demo
    )
  },

  /**
   * getApproval: satu persetujuan menurut id. Endpoint: GET /api/approvals/:id. Hanya milik pemanggil
   * (`WHERE id = ? AND user_id = ?`); bila tidak ada atau milik orang lain, 404 `Approval request not found`.
   * Persetujuan pending yang belum kedaluwarsa disegarkan sebelum dikirim; yang sudah diproses dikembalikan apa adanya.
   * Mode demo: `mockApprovals.find(...) || mockApprovals[0]` (`||` = bila hasil find kosong pakai elemen pertama).
   * Dipanggil oleh: services/manualSubmitService.ts. `id` di path tidak memakai encodeURIComponent (UUID aman).
   */
  async getApproval(id: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals/${id}`, // alamat: GET /api/approvals/:id (satu persetujuan)
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockApprovals.find(a => a.id === id) || mockApprovals[0], // data contoh mode demo: cari id, bila tidak ada ambil yang pertama
    )
  },

  /**
   * createApproval: membuat permintaan persetujuan (status `pending`) untuk satu lowongan. Ini awal alur
   * human-in-the-loop: lamaran baru boleh jalan setelah pengguna menyetujui kartu ini.
   * Endpoint: POST /api/approvals. Body `data: any` berisi: `job_id` (wajib), `application_id?`, `job_title`, `company`,
   * `platform`, `answers?`, `cover_letter?`.
   * Yang dilakukan backend: (1) job_id kosong -> 400 `job_id_required`; (2) lowongan privat milik orang lain -> 404;
   * (3) bila application_id dikirim, harus milik pengguna; (4) bila sudah ada approval pending untuk (user, job) yang sama,
   * baris itu dikembalikan (idempoten, tab ganda tidak membuat dua); (5) `resume_url` dari klien diabaikan, CV diambil dari
   * profil; (6) berlaku 24 jam (`expires_at`); (7) batas laju AI diperiksa; (8) INSERT ke `approval_requests`.
   * Jawaban: baris persetujuan. Mode demo: data yang dikirim ditambah id `apr-<waktu>`, status pending.
   * Dipanggil oleh: services/approvalService.ts.
   */
  async createApproval(data: any) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals`, // alamat: POST /api/approvals (membuat persetujuan baru berstatus pending)
      { // opsi fetch
        method: 'POST', // POST = buat persetujuan
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify(data), // data persetujuan sebagai JSON
      },
      () => ({ ...data, id: `apr-${Date.now()}`, status: "pending", created_at: new Date().toISOString() }), // data contoh mode demo: status pending
    )
  },

  /**
   * approveApplication: pengguna menyetujui satu lamaran (tombol Setujui). Inilah izin kirim yang diminta oleh alur
   * human-in-the-loop.
   * Endpoint: POST /api/approvals/:id/approve. Body: `{ cover_letter }` bila surat disunting pengguna, selain itu `{}`
   * (`coverLetter ? {...} : {}` = kirim hanya bila tidak kosong).
   * Yang dilakukan backend (backend/api/routes/approval.ts): (1) cari persetujuan pending milik pengguna (404 bila tidak
   * ada); (2) lewat 24 jam -> status `expired`, 410; (3) tidak punya job_id -> 422; (4) tentukan kanal kirim dari data
   * lowongan: `worker` (Playwright di server), `extension` (ekstensi browser), `manual` (LinkedIn), atau `email_direct`;
   * (5) untuk kanal worker dan extension, penjaga lamaran ganda memberi 409 `already_applied` bila lowongan atau posisi yang
   * sama sudah dilamar; (6) UPDATE status menjadi `approved` hanya bila masih pending
   * (klik ganda aman); (7) kanal worker atau extension: tugas `apply` atau `extension_apply` dimasukkan ke
   * `automation_queue`; kanal manual dan email_direct tidak diantre (`queued: false`).
   * Jawaban: `{ success, queue_job_id, apply_channel }` (lihat tipe generik di bawah). Bila pengantrean gagal, status
   * dikembalikan ke pending (429 `platform_limit_reached`, 409 `channel_conflict`, 500 `queue_failed`).
   * Penjaga lain: worker baru benar-benar menekan Submit bila server menyalakan ALLOW_REAL_SUBMIT; ekstensi menunggu
   * pengguna menekan Kirim Sekarang.
   * CATATAN KETIDAKCOCOKAN: komentar lama di bawah ini menyebut jawaban berisi `extension_consent_required: true` untuk
   * situs login dan tugas tidak diantre. Backend saat ini TIDAK mengirim penanda itu (tes backend menegaskan nilainya
   * undefined); untuk kanal ekstensi backend langsung mengantre `extension_apply`. Selama backend tidak mengirimnya,
   * cabang di frontend yang membaca penanda itu (lib/extensionConsent.ts) tidak akan terpicu.
   * Mode demo: `{ success: true, id, status: 'approved' }`.
   * Dipanggil oleh: ApprovalReviewModal, hooks/useAutomation.ts.
   */
  /**
   * Approve = consent to submit. `coverLetter` carries the user's edits from the review screen. For a login site
   * the answer carries `apply_channel: 'extension'` and `extension_consent_required: true`: the job was NOT
   * queued, the user must allow the Browser Extension first (grantExtensionConsent). For LinkedIn
   * (`apply_channel: 'manual'`, `manual_only: true`) and direct-email postings (`apply_channel: 'email_direct'`) the
   * answer has `queued: false`: nothing goes to the agent queue (see lib/approveOutcome.ts).
   */
  // KONSEP: inilah gerbang human-in-the-loop. Lamaran tidak pernah terkirim sebelum pengguna menekan Setujui, dan klik itu memanggil fungsi ini. Contoh input: approveApplication("c1f2...", "Yth. Tim HR, ...") dengan surat yang sudah disunting.
  // Contoh output sukses (kanal worker): { success: true, queue_job_id: "9a...", apply_channel: "worker" }. Contoh kanal LinkedIn: { success: true, apply_channel: "manual", manual_only: true, queued: false } (tidak ada yang diantre).
  // Bila gagal: 404 persetujuan tidak ada, 410 kedaluwarsa, 409 sudah pernah dilamar atau sudah diputuskan, 429 kuota platform penuh. Semuanya dilempar sebagai ApiError; ApprovalReviewModal menampilkan pesannya dan persetujuan tetap pending.
  // Kalau diubah: bila body cover_letter selalu dikirim (walau kosong), backend bisa memakai surat kosong; bila method POST diganti GET, route di backend tidak ditemukan (404).
  async approveApplication(id: string, coverLetter?: string) {
    return apiFetch<{ // kembalikan hasil panggilan ke backend; tipe generik di dalam <...> menjelaskan bentuk jawaban
      success?: boolean // true bila persetujuan tercatat
      id?: string // id persetujuan
      status?: string // status baru persetujuan
      apply_channel?: string // kanal kirim: worker, extension, manual, atau email_direct
      extension_consent_required?: boolean // penanda lama "perlu izin ekstensi" (backend saat ini tidak mengirimnya; lihat catatan di JSDoc)
      queued?: boolean // true bila tugas masuk antrean
      manual_only?: boolean // true bila hanya bisa dilamar manual (mis. LinkedIn)
    }>(
      `${apiBase()}/api/approvals/${id}/approve`, // alamat: POST /api/approvals/:id/approve
      { // opsi fetch
        method: 'POST', // POST = putuskan menyetujui
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify(coverLetter ? { cover_letter: coverLetter } : {}), // kirim surat hasil sunting bila ada, selain itu objek kosong
      },
      () => ({ success: true, id, status: "approved" }), // data contoh mode demo: status approved
    )
  },

  /**
   * grantExtensionConsent: pengguna mengizinkan Ekstensi Browser mengerjakan persetujuan yang SUDAH disetujui
   * (misalnya setelah worker berhenti karena situs butuh login).
   * Endpoint: POST /api/approvals/:id/extension-consent, body '{}' (JSON.stringify({}) = teks "{}").
   * Backend (services/extension-consent.ts) mensyaratkan: milik pengguna, status approved, belum kedaluwarsa, belum
   * terkirim, dan tidak ada tugas apply/extension_apply aktif (409). Jawaban 200 `{ queued, queue_job_id }`.
   * Mode demo: `{ queued: true, queue_job_id: 'mock-extension-queue-<id>' }`.
   * Dipanggil oleh: components/OutcomeActions.tsx.
   */
  /**
   * Izinkan Ekstensi Browser mengisi formulir persetujuan ini (POST /api/approvals/:id/extension-consent).
   * 200 { queued: true, queue_job_id }. 409 bila tugas ekstensi sudah aktif; 404 dan 410 dilempar sebagai ApiError
   * (lihat describeConsentError). Pengaturan extension_auto_use tidak lagi dipakai, jadi `always` tidak pernah dikirim.
   */
  async grantExtensionConsent(id: string) {
    return apiFetch<{ queued?: boolean; queue_job_id?: string }>( // kembalikan hasil panggilan ke backend; jawaban berisi apakah tugas ekstensi diantre
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/extension-consent`, // alamat: POST /api/approvals/:id/extension-consent; encodeURIComponent mengamankan id di URL
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) }, // opsi fetch sebaris: POST, header token, badan JSON kosong
      () => ({ queued: true, queue_job_id: `mock-extension-queue-${id}` }), // data contoh mode demo
    )
  },

  /**
   * Re-queue the SAME approved apply job so the agent runs again with the user's saved form answers.
   * 200 { success, queue_job_id }; 404, 409 (not approved, already sent or agent working), 410 expired,
   * 422 no job, 429 too many reruns are thrown as ApiError (see describeRerunError).
   */
  /** REQ-048: balasan kartu agen (Lanjutkan sesudah password/OTP, atau jawaban fakta pribadi). */
  /**
   * replyAgentRun: mengirim balasan pengguna ke agen ekstensi yang sedang menunggu (Lanjutkan sesudah pengguna
   * login atau mengisi OTP sendiri, atau jawaban untuk pertanyaan fakta pribadi di kartu agen /approvals).
   * Endpoint: POST /api/agent-runs/:runId/reply. Body `{ reply }` bila diisi, selain itu `{}`. Rute ada di
   * backend/api/routes/extension-agent.ts (agentRunUserRoutes) di dalam lingkup authMiddleware; backend memanggil
   * replyToAgentRun untuk menyimpan balasan pada jalan agen itu.
   * Jawaban `{ ok: true }`. Tipe literal `{ ok: true }` berarti nilainya harus persis `true`; di data contoh dipakai
   * `true as const` agar TypeScript tidak melebarkannya menjadi boolean biasa.
   * Dipanggil oleh: services/agentRunService.ts.
   */
  async replyAgentRun(runId: string, reply?: string) {
    return apiFetch<{ ok: true }>( // kembalikan hasil panggilan ke backend; jawaban { ok: true }
      `${apiBase()}/api/agent-runs/${encodeURIComponent(runId)}/reply`, // alamat: POST /api/agent-runs/:runId/reply
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(reply ? { reply } : {}) }, // opsi fetch sebaris: kirim { reply } hanya bila balasan tidak kosong
      () => ({ ok: true as const }), // data contoh mode demo; as const mempersempit tipe ke literal true
    )
  },

  /**
   * rerunApproval: menjalankan ulang agen untuk persetujuan yang sama. Penjelasan aslinya tercatat di blok komentar yang
   * kebetulan berada DI ATAS replyAgentRun (posisinya bergeser saat REQ-048 ditambahkan).
   * Endpoint: POST /api/approvals/:id/rerun, body '{}'. Backend (rerun-guard.ts) menolak bila tugas masih aktif dan
   * membatasi jumlah ulangan per persetujuan. Jawaban `{ success, queue_job_id? }`.
   * Mode demo: `{ success: true, queue_job_id: 'mock-queue-<id>' }`.
   * Dipanggil oleh: services/formAnswerService.ts (sesudah pengguna menyimpan jawaban formulir yang tadi kosong).
   */
  async rerunApproval(id: string) {
    return apiFetch<{ success: boolean; queue_job_id?: string }>( // kembalikan hasil panggilan ke backend; jawaban berisi id tugas antrean baru
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/rerun`, // alamat: POST /api/approvals/:id/rerun (antre ulang tugas agen untuk persetujuan yang sama)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) }, // opsi fetch sebaris: POST, header token, badan JSON kosong
      () => ({ success: true, queue_job_id: `mock-queue-${id}` }), // data contoh mode demo
    )
  },

  /**
   * markApprovalSent: tombol "Sudah terkirim". Endpoint: POST /api/approvals/:id/mark-sent, body '{}'.
   * Pengguna menyatakan sendiri bahwa lamaran sudah terkirim (hasil agen tidak pasti). Backend (manual-submit-guard.ts)
   * menulis log success bertanda manual dan memindahkan kartu lamaran ke Terkirim; notifikasi dikirim sesudah balasan.
   * Jawaban: `{ success, already_marked? }`. Tipe generik `<{...}>` memberi tahu TypeScript bentuk jawabannya.
   * Mode demo: `{ success: true }`. Dipanggil oleh: components/OutcomeActions.tsx.
   */
  /**
   * "Sudah terkirim" (POST /api/approvals/:id/mark-sent): pengguna sudah memeriksa email atau portal dan lamaran
   * ternyata terkirim. Backend menulis log success bertanda manual dan confirmed_by user (bukan konfirmasi sistem),
   * dan memindahkan kartu lamaran ke Terkirim. Browser tidak menulis tabelnya sendiri (RLS). 200 { success,
   * already_marked? }; 404, 409 (already_sent, agent_working, already_resolved, not_approved), 422 no_job.
   */
  async markApprovalSent(id: string) {
    return apiFetch<{ success: boolean; already_marked?: boolean }>( // kembalikan hasil panggilan ke backend; jawaban menyebut apakah sudah pernah ditandai
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/mark-sent`, // alamat: POST /api/approvals/:id/mark-sent (pengguna menyatakan lamaran sudah terkirim)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) }, // opsi fetch sebaris: POST, header token, badan JSON kosong
      () => ({ success: true }), // data contoh mode demo
    )
  },

  /**
   * reportApprovalNotSent: tombol "Belum terkirim, ulangi". Endpoint: POST /api/approvals/:id/not-sent, body '{}'.
   * Backend membuat persetujuan pending baru untuk lowongan yang sama (24 jam) dan memindahkan yang lama ke Riwayat;
   * tidak ada yang dikirim. Jawaban `{ success, new_approval_id? }`.
   * Mode demo: `{ success: true, new_approval_id: 'mock-fresh-<id>' }`. Dipanggil oleh: components/OutcomeActions.tsx.
   */
  /**
   * "Belum terkirim, ulangi" (POST /api/approvals/:id/not-sent): backend membuat persetujuan baru (pending, 24 jam)
   * untuk lowongan yang sama dan memindahkan yang lama ke Riwayat. Tidak ada yang dikirim. 200 { success,
   * new_approval_id }; 404, 409 (already_sent, agent_working, already_resolved, pending_exists), 422 no_job.
   */
  async reportApprovalNotSent(id: string) {
    return apiFetch<{ success: boolean; new_approval_id?: string }>( // kembalikan hasil panggilan ke backend; jawaban berisi id persetujuan baru
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/not-sent`, // alamat: POST /api/approvals/:id/not-sent (pengguna menyatakan belum terkirim; backend membuat persetujuan baru, tidak mengirim apa pun)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) }, // opsi fetch sebaris: POST, header token, badan JSON kosong
      () => ({ success: true, new_approval_id: `mock-fresh-${id}` }), // data contoh mode demo
    )
  },

  /**
   * closeApproval: tombol "Tutup" untuk persetujuan yang hasil kirimnya tidak pasti. Endpoint: POST /api/approvals/:id/close,
   * body '{}'. Hanya memindahkan persetujuan ke Riwayat berstatus Ditutup. Jawaban `{ success }`.
   * Mode demo: `{ success: true }`. Dipanggil oleh: components/OutcomeActions.tsx.
   */
  /** "Tutup" (POST /api/approvals/:id/close): pindah ke Riwayat dengan status Ditutup. Kartu lamaran tidak diubah. */
  async closeApproval(id: string) {
    return apiFetch<{ success: boolean }>( // kembalikan hasil panggilan ke backend; jawaban { success }
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/close`, // alamat: POST /api/approvals/:id/close (memindahkan kartu ke Riwayat)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) }, // opsi fetch sebaris: POST, header token, badan JSON kosong
      () => ({ success: true }), // data contoh mode demo
    )
  },

  /**
   * submitSecurityCode: meneruskan kode keamanan sekali pakai (dikirim situs lowongan ke email pengguna) kepada agen yang
   * sedang menunggu. Endpoint: POST /api/agent/security-code, body `{ queue_job_id, code }` (id tugas antrean agen).
   * Rute di backend/api/routes/agent-code.ts: batas body 1024 byte, pesan galat tetap agar isi kode tidak ikut tercatat
   * di log, dan aturan di security-code-guard.ts (agen harus sedang menunggu; paling banyak tiga kode per tugas).
   * Jawaban `{ accepted: true }`. Mode demo: `{ accepted: true }`.
   * Dipanggil oleh: components/AgentSecurityCode.tsx.
   */
  /**
   * Teruskan kode keamanan dari email ke agen yang menunggu (POST /api/agent/security-code).
   * 202 { accepted: true }; 400 invalid_code | invalid_job, 401, 404, 409 agent_not_waiting, 429 too_many_codes,
   * 503 feature_unavailable, 500 dilempar sebagai ApiError (lihat describeSecurityCodeError di securityCode.ts).
   * Kode hanya ada di badan permintaan ini: tidak dicatat dan tidak disimpan.
   */
  async submitSecurityCode(queueJobId: string, code: string) {
    return apiFetch<{ accepted: boolean }>( // kembalikan hasil panggilan ke backend; jawaban { accepted }
      `${apiBase()}/api/agent/security-code`, // alamat: POST /api/agent/security-code (kode keamanan yang diketik pengguna untuk agen)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ queue_job_id: queueJobId, code }) }, // opsi fetch sebaris: id tugas antrean dan kode dikirim sebagai JSON
      () => ({ accepted: true }), // data contoh mode demo
    )
  },

  /**
   * rejectApplication: pengguna menolak lamaran (tombol Tolak). Endpoint: POST /api/approvals/:id/reject, body `{ reason }`
   * (bila reason undefined, JSON.stringify membuang kuncinya dan body menjadi `{}`).
   * Backend: hanya persetujuan pending milik pengguna (404 bila tidak ada); UPDATE status `rejected` beserta
   * `reviewed_at` dan `rejection_reason` (bawaan "No reason provided"); lalu menulis baris `application_logs` (action
   * 'reject') untuk pembelajaran preferensi. 409 bila sudah diproses. Jawaban `{ success: true, message }`.
   * Mode demo: `{ success: true, id, status: 'rejected', reason }`.
   * Dipanggil oleh: ApprovalReviewModal, hooks/useAutomation.ts.
   */
  async rejectApplication(id: string, reason?: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals/${id}/reject`, // alamat: POST /api/approvals/:id/reject (pengguna menolak lamaran)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ reason }) }, // opsi fetch sebaris: alasan opsional dikirim sebagai JSON
      () => ({ success: true, id, status: "rejected", reason }), // data contoh mode demo: status rejected
    )
  },

  /**
   * updateApprovalAnswer: menyimpan sunting satu jawaban formulir pada kartu persetujuan yang masih pending.
   * Endpoint: PATCH /api/approvals/:id/answers, body `{ question, answer }` (kartu dicari dengan teks pertanyaannya).
   * PATCH = ubah sebagian data (PUT = ganti utuh). Jawaban `{ success, approval? }`; tanda `?` pada properti tipe berarti
   * boleh tidak ada. Dipanggil oleh: ApprovalReviewModal.
   */
  /**
   * UAT-062: simpan sunting satu jawaban formulir (kartu "Jawaban formulir") pada persetujuan yang masih pending. Kartu dicari
   * dengan teks pertanyaannya. Jawaban berisi `approval` dengan daftar jawaban terbaru (kartu yang disunting: source "user"); layar
   * memakai `applyLocalAnswerEdit` bila daftar itu tidak ada.
   */
  async updateApprovalAnswer(id: string, question: string, answer: string) {
    return apiFetch<{ success: boolean; approval?: { id?: string; answers?: unknown; editable_questions?: unknown } }>( // kembalikan hasil panggilan ke backend; tipe generik menjelaskan bentuk jawaban
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/answers`, // alamat: PATCH /api/approvals/:id/answers (mengubah satu jawaban formulir)
      { // opsi fetch
        method: 'PATCH', // PATCH = ubah sebagian data
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify({ question, answer }), // pertanyaan dan jawaban baru sebagai JSON
      },
      () => ({ success: true, approval: { id } }), // data contoh mode demo
    )
  },

  /**
   * updateApprovalCoverLetter: menyelaraskan perubahan surat lamaran dari AIApplyModal ke persetujuan yang masih pending.
   * Endpoint: PATCH /api/approvals/:id/cover-letter, body `{ cover_letter }`.
   * Backend: surat kosong -> 400 `invalid_cover_letter`; lebih dari 25.000 karakter -> 400 `cover_letter_too_long`;
   * persetujuan tidak ada -> 404; bukan pending -> 409 `already_processed`; sudah kedaluwarsa -> 410. Bila lolos,
   * UPDATE `approval_requests.cover_letter` dan juga `ai_applications.cover_letter` bila persetujuan terhubung ke
   * lamaran. Jawaban `{ success, approval }`. Mode demo: `{ success: true, approval: { id, cover_letter } }`.
   * Dipanggil oleh: services/approvalService.ts (syncPendingApprovalCoverLetter).
   */
  /**
   * E2E-04: sinkronkan perubahan surat lamaran dari AIApplyModal ke approval yang masih berstatus pending.
   */
  async updateApprovalCoverLetter(id: string, coverLetter: string) {
    return apiFetch<{ success: boolean; approval?: Record<string, unknown> }>( // kembalikan hasil panggilan ke backend; jawaban berisi persetujuan terbaru
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/cover-letter`, // alamat: PATCH /api/approvals/:id/cover-letter (menyimpan surat hasil sunting pengguna)
      { // opsi fetch
        method: 'PATCH', // PATCH = ubah sebagian data
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify({ cover_letter: coverLetter }), // surat baru sebagai JSON
      },
      () => ({ success: true, approval: { id, cover_letter: coverLetter } }), // data contoh mode demo
    )
  },

  /**
   * regenerateCoverLetter: meminta AI menulis ulang surat lamaran pada persetujuan pending (tombol tulis ulang).
   * Endpoint: POST /api/approvals/:id/regenerate, body `{ instructions }` (arahan pengguna). Tidak mengirim apa pun;
   * pengguna tetap harus menyetujui versi di layar. Backend memeriksa batas laju AI, memanggil pipeline AI, dan
   * menjawab `{ success, cover_letter, model, warnings, answers }`. Galat: 404, 410 (kedaluwarsa), 429 (batas laju),
   * 502 (AI tidak memberi hasil).
   * Mode demo: setelah jeda 2000 ms memberi surat dari `mockAiAnalysis`.
   * Dipanggil oleh: ApprovalReviewModal, hooks/useAutomation.ts.
   */
  async regenerateCoverLetter(id: string, instructions: string) {
    // KONSEP: pengguna meminta AI menulis ulang surat dengan petunjuk, misalnya "buat lebih singkat dan sebut pengalaman React". Backend meneruskan permintaan ke model bahasa (LLM) lalu mengembalikan surat baru; alur rincinya ada di backend, bukan di file ini. Contoh input: regenerateCoverLetter("c1f2...", "buat lebih singkat"). Contoh output: { success: true, id, cover_letter: "Yth. ..." }.
    // Bila gagal: ApiError dilempar (mis. 401 sesi habis, 429 batas laju atau kuota AI, 5xx penyedia AI bermasalah); pemanggil menampilkan pesan galat.
    // Kalau diubah: batas tunggu tidak diatur di sini (fetch tanpa signal), jadi permintaan yang menggantung akan ikut menggantung sampai browser menyerah.
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals/${id}/regenerate`, // alamat: POST /api/approvals/:id/regenerate
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ instructions }) }, // opsi fetch sebaris: petunjuk pengguna dikirim sebagai JSON
      () => ({ success: true, id, cover_letter: mockAiAnalysis.coverLetter }), // data contoh mode demo: surat tiruan
      2000, // jeda tiruan 2000 ms (AI nyata memang lambat)
    )
  },

  /**
   * notifyApplicationStatus: meminta backend mengumumkan status terbaru satu lamaran lewat Telegram dan kanal pengguna.
   * Endpoint: POST /api/notifications/application-status, body `{ application_id }`. Backend membaca status dari
   * database (bukan dari body) dan melewati pengumuman bila status itu sama dengan pengumuman terakhir.
   * Efek samping: pesan keluar ke kanal notifikasi. Best effort: pemanggil (aiApplicationService.announceStatus)
   * hanya mencatat galat di console. Mode demo: `{ sent: false, reason: 'mock' }`.
   */
  /**
   * Ask the backend to announce this application's CURRENT status on Telegram. Best effort: the status
   * itself was already saved by the caller, so a failure here is only logged, never shown as an error.
   */
  async notifyApplicationStatus(applicationId: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/notifications/application-status`, // alamat: POST /api/notifications/application-status
      { // opsi fetch
        method: 'POST', // POST = minta pengiriman notifikasi status
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify({ application_id: applicationId }), // id lamaran sebagai JSON
      },
      () => ({ sent: false, reason: 'mock' }), // data contoh mode demo: tidak ada pesan terkirim
    )
  },

  /**
   * getApprovalHistory: riwayat persetujuan (selain pending: approved, rejected, expired, ditutup).
   * Endpoint: GET /api/approvals/history?limit=&offset=. Backend membatasi limit paling banyak 100 (bawaan 50) dan offset
   * minimal 0. Setara SQL: `SELECT * FROM approval_requests WHERE user_id = ? AND status <> 'pending'
   * ORDER BY reviewed_at DESC NULLS LAST, created_at DESC LIMIT ? OFFSET ?`. NULLS LAST dipakai supaya persetujuan
   * kedaluwarsa (reviewed_at kosong) tidak menutupi yang baru.
   * Catatan: `new URLSearchParams(params as any)` sama seperti di getLogs (nilai undefined menjadi teks "undefined";
   * backend menganggap angka tak valid sebagai bawaan). Mode demo: `mockApprovalHistory`.
   * Dipanggil oleh: hooks/useAutomation.ts, routes/approvals.tsx, routes/dashboard.tsx.
   */
  async getApprovalHistory(params?: { limit?: number; offset?: number }) {
    const query = new URLSearchParams(params as any).toString() // query string dari parameter (limit, offset)
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals/history?${query}`, // alamat: GET /api/approvals/history?limit=..&offset=..
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockApprovalHistory, // data contoh mode demo
    )
  },

  // AI Pipeline — always mock with delay
  // KONSEP: membuat surat lamaran dengan AI dari data lowongan dan profil. Contoh input: { jobTitle: "Frontend Engineer", company: "PT Contoh", jobDescription: "...", userProfile: {...} }. Contoh output: { coverLetter: "Yth. Tim Rekrutmen ..." }. Browser tidak memegang kunci AI; yang memanggil penyedia AI adalah backend.
  // Bila gagal: ApiError dilempar (mis. 401 sesi habis, 429 batas laju atau kuota, 5xx penyedia AI bermasalah); tidak ada surat yang tersimpan dan pemanggil menampilkan pesan galat.
  async generateCoverLetter(params: { jobTitle: string; company: string; jobDescription: string; userProfile: any }) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/ai/cover-letter`, // alamat: POST /api/ai/cover-letter
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(params) }, // opsi fetch sebaris: seluruh params dikirim sebagai JSON
      () => ({ coverLetter: mockAiAnalysis.coverLetter }), // data contoh mode demo
      2000, // jeda tiruan 2000 ms
    )
  },

  async analyzeMatch(jobDescription: string, userSkills: string[]) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/ai/analyze-match`, // alamat: POST /api/ai/analyze-match (menghitung kecocokan lowongan dengan skill pengguna)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ jobDescription, userSkills }) }, // opsi fetch sebaris: deskripsi lowongan dan daftar skill sebagai JSON
      () => ({ matchScore: 85, acceptancePotential: 78, skillMatches: userSkills.map(s => ({ skill: s, matched: true, level: 80 })), skillGaps: [] }), // data contoh mode demo: skor kecocokan 85, potensi diterima 78, semua skill cocok
      1500, // jeda tiruan 1500 ms
    )
  },

  async extractSkills(jobDescription: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/ai/extract-skills`, // alamat: POST /api/ai/extract-skills (mengambil daftar skill dari deskripsi lowongan)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ jobDescription }) }, // opsi fetch sebaris: deskripsi lowongan sebagai JSON
      () => ({ skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "Docker"] }), // data contoh mode demo: lima skill contoh
      1000, // jeda tiruan 1000 ms
    )
  },

  async generateAnswer(question: string, questionType: string, options?: string[], jobDescription?: string, userProfile?: any) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/ai/answer`, // alamat: POST /api/ai/answer (jawaban AI untuk satu pertanyaan formulir)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ question, questionType, options, jobDescription, userProfile }) }, // opsi fetch sebaris: pertanyaan, jenis, pilihan, deskripsi lowongan, dan profil sebagai JSON
      () => ({ answer: `This is a simulated answer to: "${question}". I have extensive experience in this area and would be happy to discuss in more detail.`, confidence: 0.85 }), // data contoh mode demo: jawaban tiruan
      1000, // jeda tiruan 1000 ms
    )
  },

  async fillForm(formFields: any[], jobData: any, userSettings: any, userProfile: any) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/ai/fill-form`, // alamat: POST /api/ai/fill-form (AI mengisi banyak kolom sekaligus)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ formFields, jobData, userSettings, userProfile }) }, // opsi fetch sebaris: kolom formulir, data lowongan, pengaturan, dan profil sebagai JSON
      () => ({ filled: formFields.map(f => ({ field: f.name || f.label, value: "Simulated answer from AI" })) }), // data contoh mode demo: tiap kolom diberi nilai tiruan
      1500, // jeda tiruan 1500 ms
    )
  },

  // Platforms
  async getPlatforms() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/platforms`, // alamat: GET /api/platforms (daftar platform; publik)
      undefined, // tanpa opsi: tidak ada header token karena endpoint ini tidak butuh login
      () => mockPlatforms, // data contoh mode demo
    )
  },

  // Rate Limits
  async getRateLimitStatus() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/rate-limits/status`, // alamat: GET /api/rate-limits/status (sisa kuota kirim per platform)
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockRateLimits, // data contoh mode demo
    )
  },

  async getPlatformLimit(platform: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/rate-limits/platform/${platform}`, // alamat: GET /api/rate-limits/platform/:platform
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockRateLimits.platforms[platform as keyof typeof mockRateLimits.platforms] || { limit: 30, used: 0, remaining: 30 }, // data contoh mode demo: ambil platform yang diminta, bila tidak ada pakai batas 30
    )
  },

  // LinkedIn Session
  async getLinkedInSessionStatus() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/linkedin/status`, // alamat: GET /api/linkedin/status
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockLinkedInStatus, // data contoh mode demo
    )
  },

  async getLinkedInInstructions() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/linkedin/instructions`, // alamat: GET /api/linkedin/instructions (petunjuk mengambil cookie; publik)
      undefined, // tanpa opsi: tidak ada header token
      () => ({ instructions: "1. Go to linkedin.com\n2. Open DevTools (F12)\n3. Go to Application tab\n4. Copy cookies" }), // data contoh mode demo: petunjuk tiruan
    )
  },

  async importLinkedInSession(cookies: any, userAgent?: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/linkedin/import`, // alamat: POST /api/linkedin/import (mengimpor cookie sesi LinkedIn)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ cookies, userAgent }) }, // opsi fetch sebaris: cookie dan user agent sebagai JSON
      () => ({ success: true, message: "Session imported (mock)" }), // data contoh mode demo
      1000, // jeda tiruan 1000 ms
    )
  },

  async verifyLinkedInSession() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/linkedin/verify`, // alamat: POST /api/linkedin/verify
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' }, // opsi fetch sebaris: POST dengan badan JSON kosong
      () => ({ valid: true, sessionId: "mock-session", expiresAt: new Date(Date.now() + 86400000).toISOString() }), // data contoh mode demo: sesi sah, kedaluwarsa 24 jam lagi
      800, // jeda tiruan 800 ms
    )
  },

  async refreshLinkedInSession() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/linkedin/refresh`, // alamat: POST /api/linkedin/refresh
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' }, // opsi fetch sebaris: POST dengan badan JSON kosong
      () => ({ success: true, message: "Session refreshed (mock)" }), // data contoh mode demo
      1500, // jeda tiruan 1500 ms
    )
  },

  // Detail lowongan (lib/jobDetail.ts). Mode demo tidak punya server, jadi hasilnya null (tidak ada).
  /** Mengambil deskripsi lengkap, requirements, dan gaji dari situs asal lalu menyimpannya. Glints tidak didukung. */
  async enrichJob(jobId: string): Promise<EnrichJobResult | null> {
    return apiFetch<EnrichJobResult | null>( // kembalikan hasil panggilan ke backend; null bila tidak ada data tambahan
      `${apiBase()}/api/jobs/${encodeURIComponent(jobId)}/enrich`,
      // Fastify menolak POST ber-Content-Type JSON tanpa isi, jadi body kosong tetap dikirim sebagai objek.
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => null, // data contoh mode demo: tidak ada data tambahan
    )
  },

  /**
   * Penanda sudah dilamar untuk banyak lowongan sekaligus (POST /api/jobs/applied-status): lowongan sama terkirim,
   * perusahaan sama terkirim, atau draf dan persetujuan yang sedang berjalan. Aturannya dari penjaga lamaran ganda di
   * server. Hanya lowongan yang punya penanda ada di hasil. Galat jaringan atau server dilempar ke pemanggil, yang harus
   * menampilkannya (tidak adanya penanda tidak boleh dibaca sebagai belum dilamar). Mode demo: kosong.
   */
  async getAppliedStatus(jobIds: readonly string[]): Promise<AppliedStatusMap> {
    const ids = [...new Set(jobIds.filter((id) => typeof id === 'string' && id))] // hilangkan duplikat dengan Set dan buang nilai kosong atau bukan teks; [...new Set(x)] = salin Set kembali menjadi array
    if (isMockMode() || ids.length === 0) return {} // mode demo atau tidak ada id: tidak perlu bertanya ke server
    const headers = await getAuthHeaders() // ambil header token sekali untuk semua potongan
    const out: AppliedStatusMap = {} // hasil gabungan: peta id lowongan -> status sudah dilamar
    for (let i = 0; i < ids.length; i += APPLIED_STATUS_CHUNK) { // kirim per potongan (APPLIED_STATUS_CHUNK id sekali jalan) agar badan permintaan tidak terlalu besar
      const res = await apiFetch<unknown>(`${apiBase()}/api/jobs/applied-status`, { // POST /api/jobs/applied-status; await di dalam loop = potongan dikirim berurutan, bukan serentak
        method: 'POST', // POST karena membawa daftar id di badan
        headers, // header token yang sama dipakai ulang
        body: JSON.stringify({ job_ids: ids.slice(i, i + APPLIED_STATUS_CHUNK) }), // potong daftar id: slice(awal, akhir)
      })
      Object.assign(out, parseAppliedStatuses(res)) // parseAppliedStatuses memvalidasi jawaban; Object.assign menggabungkan ke peta hasil
    }
    return out // kembalikan peta gabungan
  },

  /** Median gaji lowongan serupa yang mencantumkan gaji (per bulan). */
  async getSalaryBenchmark(jobId: string): Promise<SalaryBenchmarkResult | null> {
    return apiFetch<SalaryBenchmarkResult | null>( // kembalikan hasil panggilan ke backend; null bila tidak ada pembanding
      `${apiBase()}/api/jobs/${encodeURIComponent(jobId)}/salary-benchmark`,
      { headers: await getAuthHeaders() },
      () => null, // data contoh mode demo: tidak ada pembanding
    )
  },

  /**
   * Impor profil dari PDF LinkedIn. Server hanya mengembalikan pratinjau dan tidak menulis apa pun; penulisan
   * dilakukan setelah pengguna menyetujui pratinjau (services/linkedinImportService.ts). PDF dikirim mentah
   * sebagai badan permintaan (Content-Type: application/pdf), bukan multipart. Tidak memakai kuota draf AI.
   */
  async importLinkedInPdf(file: File, consented = false): Promise<ImportPreview> {
    if (!consented) throw new ApiError(400, JSON.stringify({ code: 'ai_consent_required' })) // tanpa persetujuan pengguna, jangan kirim PDF: lempar ApiError 400 kode ai_consent_required (sama dengan penolakan server)
    const auth = await getAuthHeaders() // ambil header token (Content-Type JSON akan ditimpa di bawah)
    const body = await apiFetch<unknown>( // kirim PDF ke backend; body bertipe unknown karena belum divalidasi
      `${apiBase()}/api/profile/import/linkedin-pdf`, // alamat: POST /api/profile/import/linkedin-pdf
      { // opsi fetch
        method: 'POST', // POST = unggah PDF untuk dibaca
        headers: { ...auth, ...aiCvConsentHeaders(consented), 'Content-Type': 'application/pdf' }, // header: token, penanda persetujuan AI, dan tipe isi application/pdf (menimpa JSON bawaan)
        body: file, // badan = berkas PDF mentah (bukan multipart/form-data)
        signal: AbortSignal.timeout(LINKEDIN_IMPORT_TIMEOUT_MS), // batalkan otomatis bila lewat batas waktu (LINKEDIN_IMPORT_TIMEOUT_MS = 120 detik); pembacaan AI bisa lama
      },
      () => ({ success: true, preview: mockLinkedInImportPreview }), // data contoh mode demo: pratinjau tiruan
      1200, // jeda tiruan 1200 ms
    )
    const preview = parseImportPreview(body) // validasi bentuk jawaban; null bila tidak dikenali
    if (!preview) throw new ApiError(502, JSON.stringify({ success: false, code: 'bad_response', error: 'Jawaban server tidak dikenali.' })) // jawaban aneh dianggap galat 502 bad_response agar UI menampilkan pesan yang jelas
    return preview // kembalikan pratinjau (belum ada data profil yang tertulis)
  },

  // Sessions
  async getSessions() {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/sessions`, // alamat: GET /api/sessions
      { headers: await getAuthHeaders() }, // header dengan token login
      () => [{ platform: "linkedin", status: "active", expiresAt: new Date(Date.now() + 86400000).toISOString() }], // data contoh mode demo: satu sesi LinkedIn aktif
    )
  },

  async saveSession(platform: string, sessionData: any, expiresAt?: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/sessions/${platform}`, // alamat: POST /api/sessions/:platform
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ session_data: sessionData, expires_at: expiresAt }) }, // opsi fetch sebaris: data sesi dan waktu kedaluwarsa sebagai JSON
      () => ({ success: true, platform }), // data contoh mode demo
    )
  },

  /** Token singkat scoped `extension:apply` (berlaku 8 jam) untuk menghubungkan Ekstensi Chrome/Edge. */
  async createExtensionToken(ttlSeconds: number = EXTENSION_TOKEN_TTL_SECONDS): Promise<{
    token: string // token ekstensi (string bertanda tangan)
    expiresAt: string // waktu kedaluwarsa (teks ISO)
    scope: string // cakupan izin token
    ttlSeconds: number // masa berlaku dalam detik
  }> {
    return apiFetch( // kembalikan hasil panggilan ke backend; token ini yang ditempel ekstensi untuk bicara dengan backend
      `${apiBase()}/api/extension/token`, // alamat: POST /api/extension/token
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ ttlSeconds }) }, // opsi fetch sebaris: masa berlaku yang diminta (detik) sebagai JSON
      () => ({ // data contoh mode demo: token palsu, tidak berlaku di server
        token: 'ext_tok_v1.demo_preview_only.demo_signature', // token palsu khusus pratinjau
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(), // waktu kedaluwarsa dihitung dari sekarang + ttl detik
        scope: 'extension:apply', // cakupan izin: hanya melamar lewat ekstensi
        ttlSeconds, // masa berlaku
      }),
    )
  },

  /** Cabut seluruh token ekstensi lama milik pengguna ("Putuskan semua perangkat"). */
  async revokeAllExtensionTokens(): Promise<{ revoked: boolean; minTokenVersion: number }> {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/extension/revoke-all`, // alamat: POST /api/extension/revoke-all (mencabut semua token ekstensi)
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' }, // opsi fetch sebaris: POST dengan badan JSON kosong
      () => ({ revoked: true, minTokenVersion: 2 }), // data contoh mode demo
    )
  },

  /** Status klaim atomik untuk persetujuan yang disetujui (mendeteksi klaim macet). */
  async getApprovalClaimStatuses(approvalIds: string[]): Promise<{
    claims: Record<string, { approvalId: string; state: 'none' | 'in_progress' | 'submitted' | 'abandoned' | 'closed' | 'locked_stuck'; channel: 'worker' | 'extension' | null }> // peta id persetujuan -> status klaim (none, in_progress, submitted, abandoned, closed, locked_stuck) dan kanalnya
  }> {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals/claim-statuses`, // alamat: POST /api/approvals/claim-statuses (cek banyak persetujuan sekaligus)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ approval_ids: approvalIds }) }, // opsi fetch sebaris: daftar id persetujuan sebagai JSON
      () => ({ claims: {} }), // data contoh mode demo: tidak ada klaim
    )
  },

  /** Pemulihan aman untuk klaim persetujuan yang macet tanpa menghapus klaim lama. */
  async resolveLockedClaim(
    approvalId: string, // id persetujuan yang klaimnya macet
    resolution: 'mark_sent' | 'create_fresh_approval', // pilihan: tandai terkirim, atau buat persetujuan baru
  ): Promise<{ ok: boolean; resolution: string; newApprovalId: string | null }> { // jawaban: ok, pilihan, dan id persetujuan baru (bila ada)
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/approvals/${encodeURIComponent(approvalId)}/resolve-claim`, // alamat: POST /api/approvals/:id/resolve-claim
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ resolution }) }, // opsi fetch sebaris: pilihan dikirim sebagai JSON
      () => ({ ok: true, resolution, newApprovalId: null }), // data contoh mode demo
    )
  },

  async getNotificationStatus(): Promise<{ telegram: boolean; notificationsEnabled?: boolean; whatsappKapso?: boolean; email?: boolean }> { // jawaban: apakah Telegram, notifikasi, WhatsApp, dan email aktif
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/notifications/status`, // alamat: GET /api/notifications/status
      { headers: await getAuthHeaders() }, // header dengan token login
      () => ({ telegram: false, notificationsEnabled: false, whatsappKapso: false, email: false }), // data contoh mode demo: semua nonaktif
    )
  },

  async getInAppNotifications(limit = 20): Promise<{ // batas jumlah notifikasi yang diambil (bawaan 20)
    items: Array<{ id: string; event: string; title: string; body: string; href: string | null; read_at: string | null; created_at: string }> // daftar notifikasi dalam aplikasi: id, kejadian, judul, isi, tautan, waktu dibaca, waktu dibuat
    unreadCount: number // jumlah yang belum dibaca
    migrationPending?: boolean // true bila tabel notifikasi belum dimigrasi di database
  }> {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/notifications/in-app?limit=${encodeURIComponent(String(limit))}`, // alamat: GET /api/notifications/in-app?limit=...
      { headers: await getAuthHeaders() }, // header dengan token login
      () => ({ items: [], unreadCount: 0, migrationPending: false }), // data contoh mode demo: daftar kosong
    )
  },

  async markInAppNotificationsRead(opts: { ids?: string[]; all?: boolean }): Promise<{ updated: number; migrationPending?: boolean }> { // opsi: ids tertentu atau all = tandai semua dibaca; jawaban berisi jumlah baris yang diubah
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/notifications/in-app/read`, // alamat: POST /api/notifications/in-app/read
      { // opsi fetch
        method: 'POST', // POST = tandai dibaca
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify({ ids: opts.ids, all: opts.all === true }), // id atau flag semua; all === true memastikan nilainya boolean
      },
      () => ({ updated: 0, migrationPending: false }), // data contoh mode demo
    )
  },

  async getNotificationPreferences() {
    return apiFetch<{ // kembalikan hasil panggilan ke backend; tipe generik menjelaskan bentuk jawaban
      userId: string // id pengguna
      whatsappPhone: string | null // nomor WhatsApp
      whatsappVerified: boolean // true bila nomor sudah diverifikasi lewat OTP
      whatsappEnabled: boolean // true bila notifikasi WhatsApp diaktifkan
      whatsappLastInboundAt: string | null // waktu pesan masuk terakhir dari pengguna
      /** Email akun (read-only, dari server); null bila belum terkonfirmasi atau tidak tersedia. */
      emailAddress: string | null
      emailEnabled: boolean // true bila notifikasi email diaktifkan
      notifyEvents: Record<'ready' | 'submitted' | 'awaiting_code' | 'follow_up' | 'locked_claim', boolean> // peta kejadian -> aktif atau tidak (siap, terkirim, menunggu kode, tindak lanjut, klaim terkunci)
      migrationPending?: boolean // true bila tabel preferensi belum dimigrasi
    }>( // penutup tipe generik, lalu argumen fetch
      `${apiBase()}/api/notifications/preferences`, // alamat: GET /api/notifications/preferences
      { headers: await getAuthHeaders() }, // header dengan token login
      () => ({ // data contoh mode demo
        userId: 'demo-user', // id pengguna contoh
        whatsappPhone: null, // belum ada nomor WhatsApp
        whatsappVerified: false, // belum diverifikasi
        whatsappEnabled: false, // WhatsApp nonaktif
        whatsappLastInboundAt: null, // belum ada pesan masuk
        emailAddress: null, // belum ada alamat email
        emailEnabled: false, // email nonaktif
        notifyEvents: { ready: true, submitted: true, awaiting_code: true, follow_up: true, locked_claim: true }, // semua jenis kejadian aktif
      }),
    )
  },

  /** Email dan Telegram tidak bisa diubah klien: penerima email selalu email akun, jadi tidak ada field-nya di sini. */
  async updateNotificationPreferences(patch: {
    whatsappEnabled?: boolean // ubah status WhatsApp
    emailEnabled?: boolean // ubah status email
    notifyEvents?: Record<string, boolean> // ubah pilihan kejadian
  }) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/notifications/preferences`, // alamat: PUT /api/notifications/preferences
      { method: 'PUT', headers: await getAuthHeaders(), body: JSON.stringify(patch) }, // opsi fetch sebaris: perubahan dikirim sebagai JSON
      () => ({ ok: true }), // data contoh mode demo
    )
  },

  async requestWhatsappOtp(phone: string) {
    return apiFetch<{ sent: boolean; phone: string }>( // kembalikan hasil panggilan ke backend; jawaban berisi apakah kode terkirim
      `${apiBase()}/api/notifications/whatsapp/request-otp`, // alamat: POST /api/notifications/whatsapp/request-otp (minta kode verifikasi)
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ phone }) }, // opsi fetch sebaris: nomor telepon sebagai JSON
      () => ({ sent: true, phone }), // data contoh mode demo
    )
  },

  async verifyWhatsappOtp(phone: string, code: string) {
    return apiFetch( // kembalikan hasil panggilan ke backend (Promise)
      `${apiBase()}/api/notifications/whatsapp/verify-otp`, // alamat: POST /api/notifications/whatsapp/verify-otp
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ phone, code }) }, // opsi fetch sebaris: nomor dan kode sebagai JSON
      () => ({ whatsappVerified: true, whatsappEnabled: true, whatsappPhone: phone }), // data contoh mode demo: nomor terverifikasi dan aktif
    )
  },

  async testWhatsappNotification() {
    return apiFetch<{ success: boolean }>( // kembalikan hasil panggilan ke backend; jawaban { success }
      `${apiBase()}/api/notifications/whatsapp/test`, // alamat: POST /api/notifications/whatsapp/test
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' }, // opsi fetch sebaris: POST dengan badan JSON kosong
      () => ({ success: true }), // data contoh mode demo
    )
  },

  // Kunci API LLM milik pengguna (BYOK), lib/llmKeys.ts. Kunci utuh hanya ada di badan PUT: tidak di alamat,
  // tidak dicatat, tidak disimpan di browser, dan tidak pernah ada di jawaban server (hanya 4 karakter terakhir).

  /** Daftar kunci tersimpan dan apakah fiturnya aktif (GET /api/llm-keys). */
  async getLlmKeys(): Promise<LlmKeysResponse> {
    // KONSEP BYOK (bring your own key): pengguna boleh memakai kunci API LLM miliknya sendiri. Daftar kunci diambil dari backend; nilai kunci yang tersimpan tidak pernah dikirim balik ke browser (hanya info seperti penyedia dan status). Jawaban dicek bentuknya oleh parseLlmKeysResponse karena tipe generik tidak memeriksa apa pun saat jalan.
    // Bila gagal: ApiError (401 sesi habis, 5xx server) atau badResponse() (502 bad_response) bila bentuk jawaban tidak dikenali; kartu kunci menampilkan pesan galat.
    const body = await apiFetch<unknown>( // ambil jawaban mentah (unknown) dari backend
      `${apiBase()}/api/llm-keys`, // alamat: GET /api/llm-keys
      { headers: await getAuthHeaders() }, // header dengan token login
      () => mockLlmKeysResponse(mockLlmKeyRows), // data contoh mode demo: kunci tiruan di memori
    )
    const parsed = parseLlmKeysResponse(body) // validasi bentuk jawaban; null bila tidak dikenali
    if (!parsed) throw badResponse() // jawaban aneh dianggap galat 502 bad_response
    return parsed // kembalikan daftar kunci yang sudah divalidasi
  },

  /**
   * Simpan dan periksa kunci (PUT /api/llm-keys/:provider { apiKey, consent: true, model? }). `consent` harus
   * `true` (pengguna mencentang persetujuan pengiriman data); tanpa itu server menjawab 400 consent_required.
   * Kunci yang ditolak penyedia tidak disimpan. Galat { code } dilempar sebagai ApiError (lihat describeLlmKeyApiError).
   */
  async saveLlmKey(
    provider: LlmProvider, // nama penyedia (lihat LlmProvider)
    apiKey: string, // kunci API yang diketik pengguna; hanya dikirim sekali ke backend
    options: { consent: true; model?: string | null }, // consent: true = pengguna menyetujui kuncinya dipakai; model opsional bergantung penyedia
  ): Promise<LlmKeyRow> { // jawaban: satu baris kunci (tanpa nilai kunci)
    const model = options.model || undefined // kosong = tidak memilih model: kolomnya tidak dikirim
    const body = await apiFetch<unknown>( // kirim kunci ke backend
      `${apiBase()}/api/llm-keys/${encodeURIComponent(provider)}`, // alamat: PUT /api/llm-keys/:provider (menyimpan atau mengganti kunci penyedia ini)
      { method: 'PUT', headers: await getAuthHeaders(), body: JSON.stringify({ apiKey, consent: options.consent, model }) }, // opsi fetch sebaris: kunci, persetujuan, dan model sebagai JSON; model undefined tidak ikut dikirim
      () => { // data contoh mode demo (fungsi pembuat)
        const info = providerInfo(provider) // keterangan penyedia (apakah sudah diverifikasi, apakah butuh model)
        if (!info.verified) throw new ApiError(400, JSON.stringify({ code: 'provider_unverified' })) // penyedia belum terverifikasi: tolak seperti server (400 provider_unverified)
        if (info.requiresModel && !model) throw new ApiError(400, JSON.stringify({ code: 'model_required' })) // penyedia butuh model tetapi tidak diisi: tolak seperti server (400 model_required)
        const saved = mockSaveKey(mockLlmKeyRows, provider, apiKey, model ?? null) // simpan ke daftar tiruan di memori
        mockLlmKeyRows = saved.rows // perbarui daftar tiruan
        return { key: saved.key } // kembalikan satu baris kunci
      },
      600, // jeda tiruan 600 ms
    )
    const parsed = parseSaveResponse(body) // validasi bentuk jawaban
    if (!parsed) throw badResponse() // jawaban aneh dianggap galat 502 bad_response
    return parsed // kembalikan baris kunci
  },

  /** Periksa ulang kunci tersimpan ke penyedia (POST /api/llm-keys/:provider/test). */
  async testLlmKey(provider: LlmProvider): Promise<LlmTestResponse> {
    // KONSEP: menguji kunci yang sudah tersimpan: backend memakai kunci itu untuk satu panggilan kecil ke penyedia AI dan melaporkan lolos atau tidak. Contoh output: { ok: true } atau { ok: false, reason: ... } (bentuk pastinya mengikuti parseTestResponse di src/lib/llmKeys.ts). Bila gagal: ApiError 404 (kunci belum disimpan) atau 502 bad_response bila jawaban tidak dikenali.
    const body = await apiFetch<unknown>( // kirim permintaan uji ke backend
      `${apiBase()}/api/llm-keys/${encodeURIComponent(provider)}/test`, // alamat: POST /api/llm-keys/:provider/test
      // Fastify menolak POST ber-Content-Type JSON tanpa isi, jadi body kosong tetap dikirim sebagai objek.
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => { // data contoh mode demo (fungsi pembuat)
        const tested = mockTestKey(mockLlmKeyRows, provider) // uji kunci tiruan di memori
        if (!tested) throw new ApiError(404, JSON.stringify({ code: 'not_found' })) // kunci tidak ada: tolak seperti server (404 not_found)
        mockLlmKeyRows = tested.rows // perbarui daftar tiruan
        return tested.response // kembalikan jawaban uji tiruan
      },
      600, // jeda tiruan 600 ms
    )
    const parsed = parseTestResponse(body) // validasi bentuk jawaban
    if (!parsed) throw badResponse() // jawaban aneh dianggap galat 502 bad_response
    return parsed // kembalikan hasil uji
  },

  /** Hapus kunci tersimpan (DELETE /api/llm-keys/:provider). Tetap jalan walau fiturnya dimatikan. */
  async deleteLlmKey(provider: LlmProvider): Promise<boolean> {
    // DELETE tanpa isi: Content-Type JSON dibuang supaya Fastify tidak menolaknya sebagai body kosong.
    const { 'Content-Type': _contentType, ...auth } = await getAuthHeaders()
    const body = await apiFetch<unknown>( // kirim permintaan hapus ke backend
      `${apiBase()}/api/llm-keys/${encodeURIComponent(provider)}`, // alamat: DELETE /api/llm-keys/:provider
      { method: 'DELETE', headers: auth }, // DELETE tanpa badan; header tanpa Content-Type karena tidak ada JSON yang dikirim
      () => { // data contoh mode demo (fungsi pembuat)
        const removed = mockDeleteKey(mockLlmKeyRows, provider) // hapus dari daftar tiruan di memori
        mockLlmKeyRows = removed.rows // perbarui daftar tiruan
        return { deleted: removed.deleted } // jawaban tiruan: apakah ada yang terhapus
      },
    )
    return parseDeleteResponse(body) // validasi bentuk jawaban dan kembalikan true bila kunci benar-benar terhapus
  },

  /** Pratinjau parsing lowongan off-portal (caption, link, dan/atau gambar poster + QR) tanpa menulis ke DB. */
  async parseOffPortal(payload: {
    rawText?: string // teks mentah caption lowongan
    sourceUrl?: string // tautan lowongan
    sourceType?: OffPortalSourceType // jenis sumber (poster, caption, atau tautan)
    qrUrls?: string[] // daftar URL dari kode QR
    imageBase64?: string // gambar poster dalam base64
    companyHint?: string // petunjuk nama perusahaan
    locationHint?: string // petunjuk lokasi
  }): Promise<OffPortalParseResponse> {
    return apiFetch<OffPortalParseResponse>( // kirim bahan lowongan ke backend untuk diuraikan menjadi lowongan terstruktur
      `${apiBase()}/api/jobs/off-portal/parse`, // alamat: POST /api/jobs/off-portal/parse
      { // opsi fetch
        method: 'POST', // POST = minta penguraian
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify(payload), // seluruh bahan dikirim sebagai JSON
      },
      () => ({ // data contoh mode demo (fungsi pembuat)
        sourceGroupId: '00000000-0000-4000-8000-000000000001', // id kelompok sumber tiruan
        sourceType: payload.imageBase64 ? 'off_portal_poster' : payload.rawText ? 'off_portal_caption' : 'off_portal_link', // jenis sumber ditebak dari bahan yang ada: poster, caption, atau tautan
        acceptedUrls: payload.sourceUrl ? [payload.sourceUrl] : [], // URL yang diterima: hanya tautan yang diberikan
        rejectedUrls: [], // tidak ada URL yang ditolak
        jobs: [ // daftar lowongan hasil penguraian
          { // satu lowongan contoh
            title: 'Frontend Engineer (Pratinjau Demo)', // judul contoh
            company: payload.companyHint || 'Perusahaan Contoh', // perusahaan dari petunjuk atau nilai contoh
            location: payload.locationHint || 'Indonesia', // lokasi dari petunjuk atau Indonesia
            description: payload.rawText || 'Lowongan contoh mode demo.', // deskripsi dari teks mentah atau contoh
            sourceType: payload.imageBase64 ? 'off_portal_poster' : 'off_portal_caption', // jenis sumber lowongan
            sourceGroupId: '00000000-0000-4000-8000-000000000001', // id kelompok sumber
            publicationFingerprint: '0'.repeat(64), // sidik jari publikasi tiruan (64 karakter nol) untuk deteksi duplikat
            applyUrl: payload.sourceUrl || null, // tautan melamar
            applyEmail: null, // tidak ada email melamar
            whatsappUrl: null, // tidak ada tautan WhatsApp
            formProvider: null, // tidak ada penyedia formulir
            channel: { // kanal melamar yang dipilih
              channel: 'external_web', // jenis kanal: situs eksternal
              platform: 'off_portal_caption', // platform: caption off-portal
              applyUrl: payload.sourceUrl || null, // tautan melamar
              applyEmail: null, // email melamar
              autoWorkerSupported: false, // worker otomatis tidak didukung
              emailApplySupported: false, // lamar lewat email tidak didukung
              extensionSupported: false, // ekstensi tidak didukung
              manualOnly: false, // bukan hanya manual
              reason: 'Pratinjau mode demo.', // alasan tampil di UI
            },
            safety: { riskLevel: 'low', flags: [], freshness: { status: 'fresh', ageDays: 0, label: null } }, // penilaian keamanan lowongan: risiko rendah, tanpa penanda, tanggal masih segar
          },
        ],
        warnings: [], // tidak ada peringatan
      }),
      400, // jeda tiruan 400 ms
    )
  },

  /** Simpan 1..N kandidat lowongan off-portal sebagai lowongan pribadi milik pengguna (aman terhadap status migrasi DB). */
  async saveOffPortalJobs(jobs: Array<Pick<
    ParsedOffPortalJob, // kolom lowongan yang dipilih dari tipe lengkap (Pick = ambil sebagian kolom)
    'title' | 'company' | 'location' | 'description' | 'sourceType' | 'sourceGroupId' | 'publicationFingerprint' | 'applyUrl' | 'applyEmail' | 'whatsappUrl' // daftar nama kolom yang diizinkan dikirim
  >>): Promise<SaveOffPortalResponse> {
    return apiFetch<SaveOffPortalResponse>( // kirim lowongan yang sudah dikonfirmasi pengguna ke backend untuk disimpan
      `${apiBase()}/api/jobs/off-portal/save`, // alamat: POST /api/jobs/off-portal/save
      { // opsi fetch
        method: 'POST', // POST = simpan lowongan
        headers: await getAuthHeaders(), // header dengan token login
        body: JSON.stringify({ jobs }), // daftar lowongan sebagai JSON
      },
      () => ({ // data contoh mode demo (fungsi pembuat)
        saved: true, // berhasil disimpan
        migrationRequired: false, // migrasi tidak diperlukan
        message: `${jobs.length} lowongan pribadi contoh disimpan (mode demo).`, // pesan hasil
        insertedCount: jobs.length, // jumlah baris baru
        duplicateCount: 0, // jumlah duplikat
        jobs: jobs.map((j, idx) => ({ // baris lowongan tiruan hasil simpan, satu per masukan
          id: `mock-offportal-${idx + 1}`, // id tiruan
          title: j.title, // judul
          company: j.company, // perusahaan
          location: j.location, // lokasi
          type: 'full-time', // jenis pekerjaan
          workplace_type: null, // model kerja belum diketahui
          description: j.description, // deskripsi
          platform_source: j.sourceType, // sumber platform
          external_url: j.applyUrl ?? j.whatsappUrl ?? null, // URL luar: tautan melamar, atau WhatsApp, atau null (?? mengambil nilai berikutnya bila kiri null)
          status: 'active', // status aktif
          posted_at: new Date().toISOString(), // waktu posting sekarang
          created_by: 'mock-user', // pembuat tiruan
          visibility: 'private', // hanya terlihat oleh pemilik
          source_type: j.sourceType, // jenis sumber
          source_group_id: j.sourceGroupId, // id kelompok sumber
          publication_fingerprint: j.publicationFingerprint, // sidik jari publikasi
          alreadySaved: false, // belum pernah disimpan
        })),
      }),
      400, // jeda tiruan 400 ms
    )
  },
}
