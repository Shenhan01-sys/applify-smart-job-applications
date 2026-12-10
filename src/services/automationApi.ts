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

import { supabase } from '../lib/supabase'
// ApiError = kelas galat khusus (turunan Error) yang membawa status HTTP, teks jawaban server, dan header Retry-After.
// Dilempar oleh apiFetch; lib/apiErrors.ts punya describeApiError() yang mengubahnya menjadi kalimat Indonesia.
import { ApiError } from '../lib/apiErrors'
// Data contoh untuk mode demo (src/mocks/mockData.ts). Tanda `@/` = alias folder src/ (diatur di tsconfig dan
// vite.config.ts), mirip alias namespace `App\` di Laravel. Nilai ini hanya dibaca bila mode demo menyala.
import {
  mockJobs,
  mockAutomationSettings,
  mockApprovals,
  mockApprovalHistory,
  mockLinkedInStatus,
  mockRateLimits,
  mockPlatforms,
  mockAiAnalysis,
  mockLinkedInImportPreview,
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
  parseDeleteResponse,
  parseLlmKeysResponse,
  providerInfo,
  parseSaveResponse,
  parseTestResponse,
  type LlmKeyRow,
  type LlmKeysResponse,
  type LlmProvider,
  type LlmTestResponse,
} from '@/lib/llmKeys'
// Fungsi murni pembuat jawaban tiruan untuk kunci LLM di mode demo (menerima daftar kunci lama, mengembalikan daftar baru).
import { mockDeleteKey, mockLlmKeysResponse, mockSaveKey, mockTestKey } from '@/mocks/llmKeysMock'
// Masa berlaku token ekstensi yang diminta: 8 * 60 * 60 detik (8 jam). Nilai bawaan parameter createExtensionToken.
import { EXTENSION_TOKEN_TTL_SECONDS } from '@/lib/extensionConnect'
// Tipe untuk impor lowongan off-portal (lowongan dari caption, tautan, atau poster di luar portal kerja), dari lib/offPortal.ts.
import type {
  OffPortalParseResponse,
  OffPortalSourceType,
  ParsedOffPortalJob,
  SaveOffPortalResponse,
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
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
async function apiFetch<T>(
  url: string,
  options?: RequestInit,
  mockFn?: () => T,
  delay = 0,
): Promise<T> {
  // Hanya bila mode demo menyala DAN pemanggil menyediakan fungsi data contoh. Syarat kedua penting: method yang tidak
  // punya data contoh (mis. getGmailStatus) tetap memanggil server walau di mode demo, kecuali ia menanganinya sendiri.
  if (isMockMode() && mockFn) {
    // Jeda buatan: Promise yang selesai sesudah `delay` ms (setTimeout), lalu ditunggu dengan await.
    if (delay > 0) await new Promise(r => setTimeout(r, delay))
    return mockFn()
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
  last_name?: string
  phone_number?: string
  current_city?: string
  street?: string
  state?: string
  zipcode?: string
  country?: string
  ethnicity?: string
  gender?: string
  disability_status?: string
  veteran_status?: string
  years_of_experience?: string
  require_visa?: string
  website?: string
  linkedin_url?: string
  us_citizenship?: string
  // Angka: gaji yang diinginkan, gaji atau kompensasi saat ini (current_ctc), dan masa pemberitahuan (notice_period, satuan hari).
  // null = dikosongkan oleh pengguna (kolom database boleh null)
  desired_salary?: number | null
  current_ctc?: number | null
  notice_period?: number | null
  // Teks profil untuk pengisian formulir: headline dan ringkasan LinkedIn, surat lamaran bawaan, perusahaan terakhir, dan tingkat keyakinan.
  linkedin_headline?: string
  linkedin_summary?: string
  cover_letter?: string
  recent_employer?: string
  confidence_level?: string
  // Preferensi pencarian lowongan: kata kunci, lokasi, filter level pengalaman, jenis kerja, tipe tempat kerja, dan easy_apply_only.
  // Di database daftar teks ini disimpan sebagai kolom jsonb.
  search_keywords?: string[]
  search_location?: string | null
  experience_level_filter?: string[]
  job_type_filter?: string[]
  work_type_filter?: string[]
  easy_apply_only?: boolean
  // Daftar hitam perusahaan dan kata, serta daftar putih kata (daftar teks).
  blacklist_companies?: string[]
  blacklist_words?: string[]
  whitelist_words?: string[]
  // Perilaku agen (boolean). Dari namanya: berhenti sebelum menekan Submit, berhenti saat ada pertanyaan yang gagal dijawab,
  // dan menimpa jawaban lama. Bila ingin tahu pemakainya, cari nama kolom ini di worker/ dan backend/.
  pause_before_submit?: boolean
  pause_at_failed_question?: boolean
  overwrite_previous_answers?: boolean
  // Pilihan penyedia dan nama model AI (teks bebas).
  ai_provider?: string
  ai_model?: string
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
    return apiFetch(
      `${apiBase()}/api/automation/settings`,
      { headers: await getAuthHeaders() },
      () => mockAutomationSettings as AutomationSettings,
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
    return apiFetch(
      `${apiBase()}/api/automation/settings`,
      {
        method: 'PUT',
        headers: await getAuthHeaders(),
        body: JSON.stringify(settings),
      },
      () => ({ ...mockAutomationSettings, ...settings, updated_at: new Date().toISOString() }),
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
    return apiFetch(
      `${apiBase()}/api/automation/search`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(params),
        signal: options?.signal,
      },
      () => ({ jobs: mockJobs, total: mockJobs.length }),
      1500,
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
    const query = new URLSearchParams(params as any).toString()
    return apiFetch(
      `${apiBase()}/api/automation/logs?${query}`,
      { headers: await getAuthHeaders() },
      () => [],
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
    const query = status ? `?status=${status}` : ''
    return apiFetch(
      `${apiBase()}/api/automation/queue${query}`,
      { headers: await getAuthHeaders() },
      () => [],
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
    if (isMockMode()) return { gmail: true, email: null }
    try {
      return await apiFetch<{ gmail: boolean; email?: string | null }>(`${apiBase()}/api/oauth/status`, { headers: await getAuthHeaders() })
    } catch (err) {
      console.warn('[automationApi] Gmail status unavailable:', err)
      return null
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
    if (isMockMode()) return `${typeof window !== 'undefined' ? window.location.origin : ''}/settings?gmail=connected`
    const res = await apiFetch<{ url: string }>(`${apiBase()}/api/oauth/google/init`, {
      method: 'POST',
      credentials: 'include',
      headers: await getAuthHeaders(),
      // Fastify menolak POST ber-Content-Type JSON tanpa isi (FST_ERR_CTP_EMPTY_JSON_BODY), jadi kirim objek kosong.
      body: '{}',
    })
    return res.url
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
    return apiFetch(
      `${apiBase()}/api/automation/queue`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ job_type: jobType, payload, priority }),
      },
      () => ({ success: true, id: `q-${Date.now()}`, jobType, status: "queued" }),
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
    return apiFetch(
      `${apiBase()}/api/approvals/pending`,
      { headers: await getAuthHeaders() },
      () => mockApprovals,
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
    return apiFetch(
      `${apiBase()}/api/approvals/${id}`,
      { headers: await getAuthHeaders() },
      () => mockApprovals.find(a => a.id === id) || mockApprovals[0],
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
    return apiFetch(
      `${apiBase()}/api/approvals`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(data),
      },
      () => ({ ...data, id: `apr-${Date.now()}`, status: "pending", created_at: new Date().toISOString() }),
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
  async approveApplication(id: string, coverLetter?: string) {
    return apiFetch<{
      success?: boolean
      id?: string
      status?: string
      apply_channel?: string
      extension_consent_required?: boolean
      queued?: boolean
      manual_only?: boolean
    }>(
      `${apiBase()}/api/approvals/${id}/approve`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(coverLetter ? { cover_letter: coverLetter } : {}),
      },
      () => ({ success: true, id, status: "approved" }),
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
    return apiFetch<{ queued?: boolean; queue_job_id?: string }>(
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/extension-consent`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) },
      () => ({ queued: true, queue_job_id: `mock-extension-queue-${id}` }),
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
    return apiFetch<{ ok: true }>(
      `${apiBase()}/api/agent-runs/${encodeURIComponent(runId)}/reply`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(reply ? { reply } : {}) },
      () => ({ ok: true as const }),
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
    return apiFetch<{ success: boolean; queue_job_id?: string }>(
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/rerun`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) },
      () => ({ success: true, queue_job_id: `mock-queue-${id}` }),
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
    return apiFetch<{ success: boolean; already_marked?: boolean }>(
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/mark-sent`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) },
      () => ({ success: true }),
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
    return apiFetch<{ success: boolean; new_approval_id?: string }>(
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/not-sent`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) },
      () => ({ success: true, new_approval_id: `mock-fresh-${id}` }),
    )
  },

  /**
   * closeApproval: tombol "Tutup" untuk persetujuan yang hasil kirimnya tidak pasti. Endpoint: POST /api/approvals/:id/close,
   * body '{}'. Hanya memindahkan persetujuan ke Riwayat berstatus Ditutup. Jawaban `{ success }`.
   * Mode demo: `{ success: true }`. Dipanggil oleh: components/OutcomeActions.tsx.
   */
  /** "Tutup" (POST /api/approvals/:id/close): pindah ke Riwayat dengan status Ditutup. Kartu lamaran tidak diubah. */
  async closeApproval(id: string) {
    return apiFetch<{ success: boolean }>(
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/close`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({}) },
      () => ({ success: true }),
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
    return apiFetch<{ accepted: boolean }>(
      `${apiBase()}/api/agent/security-code`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ queue_job_id: queueJobId, code }) },
      () => ({ accepted: true }),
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
    return apiFetch(
      `${apiBase()}/api/approvals/${id}/reject`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ reason }) },
      () => ({ success: true, id, status: "rejected", reason }),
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
    return apiFetch<{ success: boolean; approval?: { id?: string; answers?: unknown; editable_questions?: unknown } }>(
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/answers`,
      {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ question, answer }),
      },
      () => ({ success: true, approval: { id } }),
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
    return apiFetch<{ success: boolean; approval?: Record<string, unknown> }>(
      `${apiBase()}/api/approvals/${encodeURIComponent(id)}/cover-letter`,
      {
        method: 'PATCH',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ cover_letter: coverLetter }),
      },
      () => ({ success: true, approval: { id, cover_letter: coverLetter } }),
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
    return apiFetch(
      `${apiBase()}/api/approvals/${id}/regenerate`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ instructions }) },
      () => ({ success: true, id, cover_letter: mockAiAnalysis.coverLetter }),
      2000,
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
    return apiFetch(
      `${apiBase()}/api/notifications/application-status`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ application_id: applicationId }),
      },
      () => ({ sent: false, reason: 'mock' }),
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
    const query = new URLSearchParams(params as any).toString()
    return apiFetch(
      `${apiBase()}/api/approvals/history?${query}`,
      { headers: await getAuthHeaders() },
      () => mockApprovalHistory,
    )
  },

  // AI Pipeline — always mock with delay
  async generateCoverLetter(params: { jobTitle: string; company: string; jobDescription: string; userProfile: any }) {
    return apiFetch(
      `${apiBase()}/api/ai/cover-letter`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(params) },
      () => ({ coverLetter: mockAiAnalysis.coverLetter }),
      2000,
    )
  },

  async analyzeMatch(jobDescription: string, userSkills: string[]) {
    return apiFetch(
      `${apiBase()}/api/ai/analyze-match`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ jobDescription, userSkills }) },
      () => ({ matchScore: 85, acceptancePotential: 78, skillMatches: userSkills.map(s => ({ skill: s, matched: true, level: 80 })), skillGaps: [] }),
      1500,
    )
  },

  async extractSkills(jobDescription: string) {
    return apiFetch(
      `${apiBase()}/api/ai/extract-skills`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ jobDescription }) },
      () => ({ skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "Docker"] }),
      1000,
    )
  },

  async generateAnswer(question: string, questionType: string, options?: string[], jobDescription?: string, userProfile?: any) {
    return apiFetch(
      `${apiBase()}/api/ai/answer`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ question, questionType, options, jobDescription, userProfile }) },
      () => ({ answer: `This is a simulated answer to: "${question}". I have extensive experience in this area and would be happy to discuss in more detail.`, confidence: 0.85 }),
      1000,
    )
  },

  async fillForm(formFields: any[], jobData: any, userSettings: any, userProfile: any) {
    return apiFetch(
      `${apiBase()}/api/ai/fill-form`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ formFields, jobData, userSettings, userProfile }) },
      () => ({ filled: formFields.map(f => ({ field: f.name || f.label, value: "Simulated answer from AI" })) }),
      1500,
    )
  },

  // Platforms
  async getPlatforms() {
    return apiFetch(
      `${apiBase()}/api/platforms`,
      undefined,
      () => mockPlatforms,
    )
  },

  // Rate Limits
  async getRateLimitStatus() {
    return apiFetch(
      `${apiBase()}/api/rate-limits/status`,
      { headers: await getAuthHeaders() },
      () => mockRateLimits,
    )
  },

  async getPlatformLimit(platform: string) {
    return apiFetch(
      `${apiBase()}/api/rate-limits/platform/${platform}`,
      { headers: await getAuthHeaders() },
      () => mockRateLimits.platforms[platform as keyof typeof mockRateLimits.platforms] || { limit: 30, used: 0, remaining: 30 },
    )
  },

  // LinkedIn Session
  async getLinkedInSessionStatus() {
    return apiFetch(
      `${apiBase()}/api/linkedin/status`,
      { headers: await getAuthHeaders() },
      () => mockLinkedInStatus,
    )
  },

  async getLinkedInInstructions() {
    return apiFetch(
      `${apiBase()}/api/linkedin/instructions`,
      undefined,
      () => ({ instructions: "1. Go to linkedin.com\n2. Open DevTools (F12)\n3. Go to Application tab\n4. Copy cookies" }),
    )
  },

  async importLinkedInSession(cookies: any, userAgent?: string) {
    return apiFetch(
      `${apiBase()}/api/linkedin/import`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ cookies, userAgent }) },
      () => ({ success: true, message: "Session imported (mock)" }),
      1000,
    )
  },

  async verifyLinkedInSession() {
    return apiFetch(
      `${apiBase()}/api/linkedin/verify`,
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => ({ valid: true, sessionId: "mock-session", expiresAt: new Date(Date.now() + 86400000).toISOString() }),
      800,
    )
  },

  async refreshLinkedInSession() {
    return apiFetch(
      `${apiBase()}/api/linkedin/refresh`,
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => ({ success: true, message: "Session refreshed (mock)" }),
      1500,
    )
  },

  // Detail lowongan (lib/jobDetail.ts). Mode demo tidak punya server, jadi hasilnya null (tidak ada).
  /** Mengambil deskripsi lengkap, requirements, dan gaji dari situs asal lalu menyimpannya. Glints tidak didukung. */
  async enrichJob(jobId: string): Promise<EnrichJobResult | null> {
    return apiFetch<EnrichJobResult | null>(
      `${apiBase()}/api/jobs/${encodeURIComponent(jobId)}/enrich`,
      // Fastify menolak POST ber-Content-Type JSON tanpa isi, jadi body kosong tetap dikirim sebagai objek.
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => null,
    )
  },

  /**
   * Penanda sudah dilamar untuk banyak lowongan sekaligus (POST /api/jobs/applied-status): lowongan sama terkirim,
   * perusahaan sama terkirim, atau draf dan persetujuan yang sedang berjalan. Aturannya dari penjaga lamaran ganda di
   * server. Hanya lowongan yang punya penanda ada di hasil. Galat jaringan atau server dilempar ke pemanggil, yang harus
   * menampilkannya (tidak adanya penanda tidak boleh dibaca sebagai belum dilamar). Mode demo: kosong.
   */
  async getAppliedStatus(jobIds: readonly string[]): Promise<AppliedStatusMap> {
    const ids = [...new Set(jobIds.filter((id) => typeof id === 'string' && id))]
    if (isMockMode() || ids.length === 0) return {}
    const headers = await getAuthHeaders()
    const out: AppliedStatusMap = {}
    for (let i = 0; i < ids.length; i += APPLIED_STATUS_CHUNK) {
      const res = await apiFetch<unknown>(`${apiBase()}/api/jobs/applied-status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ job_ids: ids.slice(i, i + APPLIED_STATUS_CHUNK) }),
      })
      Object.assign(out, parseAppliedStatuses(res))
    }
    return out
  },

  /** Median gaji lowongan serupa yang mencantumkan gaji (per bulan). */
  async getSalaryBenchmark(jobId: string): Promise<SalaryBenchmarkResult | null> {
    return apiFetch<SalaryBenchmarkResult | null>(
      `${apiBase()}/api/jobs/${encodeURIComponent(jobId)}/salary-benchmark`,
      { headers: await getAuthHeaders() },
      () => null,
    )
  },

  /**
   * Impor profil dari PDF LinkedIn. Server hanya mengembalikan pratinjau dan tidak menulis apa pun; penulisan
   * dilakukan setelah pengguna menyetujui pratinjau (services/linkedinImportService.ts). PDF dikirim mentah
   * sebagai badan permintaan (Content-Type: application/pdf), bukan multipart. Tidak memakai kuota draf AI.
   */
  async importLinkedInPdf(file: File, consented = false): Promise<ImportPreview> {
    if (!consented) throw new ApiError(400, JSON.stringify({ code: 'ai_consent_required' }))
    const auth = await getAuthHeaders()
    const body = await apiFetch<unknown>(
      `${apiBase()}/api/profile/import/linkedin-pdf`,
      {
        method: 'POST',
        headers: { ...auth, ...aiCvConsentHeaders(consented), 'Content-Type': 'application/pdf' },
        body: file,
        signal: AbortSignal.timeout(LINKEDIN_IMPORT_TIMEOUT_MS),
      },
      () => ({ success: true, preview: mockLinkedInImportPreview }),
      1200,
    )
    const preview = parseImportPreview(body)
    if (!preview) throw new ApiError(502, JSON.stringify({ success: false, code: 'bad_response', error: 'Jawaban server tidak dikenali.' }))
    return preview
  },

  // Sessions
  async getSessions() {
    return apiFetch(
      `${apiBase()}/api/sessions`,
      { headers: await getAuthHeaders() },
      () => [{ platform: "linkedin", status: "active", expiresAt: new Date(Date.now() + 86400000).toISOString() }],
    )
  },

  async saveSession(platform: string, sessionData: any, expiresAt?: string) {
    return apiFetch(
      `${apiBase()}/api/sessions/${platform}`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ session_data: sessionData, expires_at: expiresAt }) },
      () => ({ success: true, platform }),
    )
  },

  /** Token singkat scoped `extension:apply` (berlaku 8 jam) untuk menghubungkan Ekstensi Chrome/Edge. */
  async createExtensionToken(ttlSeconds: number = EXTENSION_TOKEN_TTL_SECONDS): Promise<{
    token: string
    expiresAt: string
    scope: string
    ttlSeconds: number
  }> {
    return apiFetch(
      `${apiBase()}/api/extension/token`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ ttlSeconds }) },
      () => ({
        token: 'ext_tok_v1.demo_preview_only.demo_signature',
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        scope: 'extension:apply',
        ttlSeconds,
      }),
    )
  },

  /** Cabut seluruh token ekstensi lama milik pengguna ("Putuskan semua perangkat"). */
  async revokeAllExtensionTokens(): Promise<{ revoked: boolean; minTokenVersion: number }> {
    return apiFetch(
      `${apiBase()}/api/extension/revoke-all`,
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => ({ revoked: true, minTokenVersion: 2 }),
    )
  },

  /** Status klaim atomik untuk persetujuan yang disetujui (mendeteksi klaim macet). */
  async getApprovalClaimStatuses(approvalIds: string[]): Promise<{
    claims: Record<string, { approvalId: string; state: 'none' | 'in_progress' | 'submitted' | 'abandoned' | 'closed' | 'locked_stuck'; channel: 'worker' | 'extension' | null }>
  }> {
    return apiFetch(
      `${apiBase()}/api/approvals/claim-statuses`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ approval_ids: approvalIds }) },
      () => ({ claims: {} }),
    )
  },

  /** Pemulihan aman untuk klaim persetujuan yang macet tanpa menghapus klaim lama. */
  async resolveLockedClaim(
    approvalId: string,
    resolution: 'mark_sent' | 'create_fresh_approval',
  ): Promise<{ ok: boolean; resolution: string; newApprovalId: string | null }> {
    return apiFetch(
      `${apiBase()}/api/approvals/${encodeURIComponent(approvalId)}/resolve-claim`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ resolution }) },
      () => ({ ok: true, resolution, newApprovalId: null }),
    )
  },

  async getNotificationStatus(): Promise<{ telegram: boolean; notificationsEnabled?: boolean; whatsappKapso?: boolean; email?: boolean }> {
    return apiFetch(
      `${apiBase()}/api/notifications/status`,
      { headers: await getAuthHeaders() },
      () => ({ telegram: false, notificationsEnabled: false, whatsappKapso: false, email: false }),
    )
  },

  async getInAppNotifications(limit = 20): Promise<{
    items: Array<{ id: string; event: string; title: string; body: string; href: string | null; read_at: string | null; created_at: string }>
    unreadCount: number
    migrationPending?: boolean
  }> {
    return apiFetch(
      `${apiBase()}/api/notifications/in-app?limit=${encodeURIComponent(String(limit))}`,
      { headers: await getAuthHeaders() },
      () => ({ items: [], unreadCount: 0, migrationPending: false }),
    )
  },

  async markInAppNotificationsRead(opts: { ids?: string[]; all?: boolean }): Promise<{ updated: number; migrationPending?: boolean }> {
    return apiFetch(
      `${apiBase()}/api/notifications/in-app/read`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ ids: opts.ids, all: opts.all === true }),
      },
      () => ({ updated: 0, migrationPending: false }),
    )
  },

  async getNotificationPreferences() {
    return apiFetch<{
      userId: string
      whatsappPhone: string | null
      whatsappVerified: boolean
      whatsappEnabled: boolean
      whatsappLastInboundAt: string | null
      /** Email akun (read-only, dari server); null bila belum terkonfirmasi atau tidak tersedia. */
      emailAddress: string | null
      emailEnabled: boolean
      notifyEvents: Record<'ready' | 'submitted' | 'awaiting_code' | 'follow_up' | 'locked_claim', boolean>
      migrationPending?: boolean
    }>(
      `${apiBase()}/api/notifications/preferences`,
      { headers: await getAuthHeaders() },
      () => ({
        userId: 'demo-user',
        whatsappPhone: null,
        whatsappVerified: false,
        whatsappEnabled: false,
        whatsappLastInboundAt: null,
        emailAddress: null,
        emailEnabled: false,
        notifyEvents: { ready: true, submitted: true, awaiting_code: true, follow_up: true, locked_claim: true },
      }),
    )
  },

  /** Email dan Telegram tidak bisa diubah klien: penerima email selalu email akun, jadi tidak ada field-nya di sini. */
  async updateNotificationPreferences(patch: {
    whatsappEnabled?: boolean
    emailEnabled?: boolean
    notifyEvents?: Record<string, boolean>
  }) {
    return apiFetch(
      `${apiBase()}/api/notifications/preferences`,
      { method: 'PUT', headers: await getAuthHeaders(), body: JSON.stringify(patch) },
      () => ({ ok: true }),
    )
  },

  async requestWhatsappOtp(phone: string) {
    return apiFetch<{ sent: boolean; phone: string }>(
      `${apiBase()}/api/notifications/whatsapp/request-otp`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ phone }) },
      () => ({ sent: true, phone }),
    )
  },

  async verifyWhatsappOtp(phone: string, code: string) {
    return apiFetch(
      `${apiBase()}/api/notifications/whatsapp/verify-otp`,
      { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ phone, code }) },
      () => ({ whatsappVerified: true, whatsappEnabled: true, whatsappPhone: phone }),
    )
  },

  async testWhatsappNotification() {
    return apiFetch<{ success: boolean }>(
      `${apiBase()}/api/notifications/whatsapp/test`,
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => ({ success: true }),
    )
  },

  // Kunci API LLM milik pengguna (BYOK), lib/llmKeys.ts. Kunci utuh hanya ada di badan PUT: tidak di alamat,
  // tidak dicatat, tidak disimpan di browser, dan tidak pernah ada di jawaban server (hanya 4 karakter terakhir).

  /** Daftar kunci tersimpan dan apakah fiturnya aktif (GET /api/llm-keys). */
  async getLlmKeys(): Promise<LlmKeysResponse> {
    const body = await apiFetch<unknown>(
      `${apiBase()}/api/llm-keys`,
      { headers: await getAuthHeaders() },
      () => mockLlmKeysResponse(mockLlmKeyRows),
    )
    const parsed = parseLlmKeysResponse(body)
    if (!parsed) throw badResponse()
    return parsed
  },

  /**
   * Simpan dan periksa kunci (PUT /api/llm-keys/:provider { apiKey, consent: true, model? }). `consent` harus
   * `true` (pengguna mencentang persetujuan pengiriman data); tanpa itu server menjawab 400 consent_required.
   * Kunci yang ditolak penyedia tidak disimpan. Galat { code } dilempar sebagai ApiError (lihat describeLlmKeyApiError).
   */
  async saveLlmKey(
    provider: LlmProvider,
    apiKey: string,
    options: { consent: true; model?: string | null },
  ): Promise<LlmKeyRow> {
    const model = options.model || undefined // kosong = tidak memilih model: kolomnya tidak dikirim
    const body = await apiFetch<unknown>(
      `${apiBase()}/api/llm-keys/${encodeURIComponent(provider)}`,
      { method: 'PUT', headers: await getAuthHeaders(), body: JSON.stringify({ apiKey, consent: options.consent, model }) },
      () => {
        const info = providerInfo(provider)
        if (!info.verified) throw new ApiError(400, JSON.stringify({ code: 'provider_unverified' }))
        if (info.requiresModel && !model) throw new ApiError(400, JSON.stringify({ code: 'model_required' }))
        const saved = mockSaveKey(mockLlmKeyRows, provider, apiKey, model ?? null)
        mockLlmKeyRows = saved.rows
        return { key: saved.key }
      },
      600,
    )
    const parsed = parseSaveResponse(body)
    if (!parsed) throw badResponse()
    return parsed
  },

  /** Periksa ulang kunci tersimpan ke penyedia (POST /api/llm-keys/:provider/test). */
  async testLlmKey(provider: LlmProvider): Promise<LlmTestResponse> {
    const body = await apiFetch<unknown>(
      `${apiBase()}/api/llm-keys/${encodeURIComponent(provider)}/test`,
      // Fastify menolak POST ber-Content-Type JSON tanpa isi, jadi body kosong tetap dikirim sebagai objek.
      { method: 'POST', headers: await getAuthHeaders(), body: '{}' },
      () => {
        const tested = mockTestKey(mockLlmKeyRows, provider)
        if (!tested) throw new ApiError(404, JSON.stringify({ code: 'not_found' }))
        mockLlmKeyRows = tested.rows
        return tested.response
      },
      600,
    )
    const parsed = parseTestResponse(body)
    if (!parsed) throw badResponse()
    return parsed
  },

  /** Hapus kunci tersimpan (DELETE /api/llm-keys/:provider). Tetap jalan walau fiturnya dimatikan. */
  async deleteLlmKey(provider: LlmProvider): Promise<boolean> {
    // DELETE tanpa isi: Content-Type JSON dibuang supaya Fastify tidak menolaknya sebagai body kosong.
    const { 'Content-Type': _contentType, ...auth } = await getAuthHeaders()
    const body = await apiFetch<unknown>(
      `${apiBase()}/api/llm-keys/${encodeURIComponent(provider)}`,
      { method: 'DELETE', headers: auth },
      () => {
        const removed = mockDeleteKey(mockLlmKeyRows, provider)
        mockLlmKeyRows = removed.rows
        return { deleted: removed.deleted }
      },
    )
    return parseDeleteResponse(body)
  },

  /** Pratinjau parsing lowongan off-portal (caption, link, dan/atau gambar poster + QR) tanpa menulis ke DB. */
  async parseOffPortal(payload: {
    rawText?: string
    sourceUrl?: string
    sourceType?: OffPortalSourceType
    qrUrls?: string[]
    imageBase64?: string
    companyHint?: string
    locationHint?: string
  }): Promise<OffPortalParseResponse> {
    return apiFetch<OffPortalParseResponse>(
      `${apiBase()}/api/jobs/off-portal/parse`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      () => ({
        sourceGroupId: '00000000-0000-4000-8000-000000000001',
        sourceType: payload.imageBase64 ? 'off_portal_poster' : payload.rawText ? 'off_portal_caption' : 'off_portal_link',
        acceptedUrls: payload.sourceUrl ? [payload.sourceUrl] : [],
        rejectedUrls: [],
        jobs: [
          {
            title: 'Frontend Engineer (Pratinjau Demo)',
            company: payload.companyHint || 'Perusahaan Contoh',
            location: payload.locationHint || 'Indonesia',
            description: payload.rawText || 'Lowongan contoh mode demo.',
            sourceType: payload.imageBase64 ? 'off_portal_poster' : 'off_portal_caption',
            sourceGroupId: '00000000-0000-4000-8000-000000000001',
            publicationFingerprint: '0'.repeat(64),
            applyUrl: payload.sourceUrl || null,
            applyEmail: null,
            whatsappUrl: null,
            formProvider: null,
            channel: {
              channel: 'external_web',
              platform: 'off_portal_caption',
              applyUrl: payload.sourceUrl || null,
              applyEmail: null,
              autoWorkerSupported: false,
              emailApplySupported: false,
              extensionSupported: false,
              manualOnly: false,
              reason: 'Pratinjau mode demo.',
            },
            safety: { riskLevel: 'low', flags: [], freshness: { status: 'fresh', ageDays: 0, label: null } },
          },
        ],
        warnings: [],
      }),
      400,
    )
  },

  /** Simpan 1..N kandidat lowongan off-portal sebagai lowongan pribadi milik pengguna (aman terhadap status migrasi DB). */
  async saveOffPortalJobs(jobs: Array<Pick<
    ParsedOffPortalJob,
    'title' | 'company' | 'location' | 'description' | 'sourceType' | 'sourceGroupId' | 'publicationFingerprint' | 'applyUrl' | 'applyEmail' | 'whatsappUrl'
  >>): Promise<SaveOffPortalResponse> {
    return apiFetch<SaveOffPortalResponse>(
      `${apiBase()}/api/jobs/off-portal/save`,
      {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ jobs }),
      },
      () => ({
        saved: true,
        migrationRequired: false,
        message: `${jobs.length} lowongan pribadi contoh disimpan (mode demo).`,
        insertedCount: jobs.length,
        duplicateCount: 0,
        jobs: jobs.map((j, idx) => ({
          id: `mock-offportal-${idx + 1}`,
          title: j.title,
          company: j.company,
          location: j.location,
          type: 'full-time',
          workplace_type: null,
          description: j.description,
          platform_source: j.sourceType,
          external_url: j.applyUrl ?? j.whatsappUrl ?? null,
          status: 'active',
          posted_at: new Date().toISOString(),
          created_by: 'mock-user',
          visibility: 'private',
          source_type: j.sourceType,
          source_group_id: j.sourceGroupId,
          publication_fingerprint: j.publicationFingerprint,
          alreadySaved: false,
        })),
      }),
      400,
    )
  },
}
