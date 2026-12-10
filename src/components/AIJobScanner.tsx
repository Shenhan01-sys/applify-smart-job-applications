/**
 * AIJobScanner.tsx - panel "Pencarian Lowongan" (tombol "Cari Sekarang") di halaman Lowongan.
 *
 * PERAN FILE
 * Panel ini membiarkan pengguna memilih situs lowongan, mengisi kata kunci dan lokasi (keduanya opsional), lalu
 * menjalankan pencarian ke backend. Selama menunggu ia menampilkan bilah kemajuan, waktu berjalan, kartu per situs, dan
 * log tahap. Sesudah selesai ia menampilkan kalimat hasil, kata kunci yang benar-benar dipakai, serta petunjuk
 * melonggarkan pencarian bila hasilnya sedikit, lalu memberi tahu halaman induk lewat `onComplete`.
 * Panel ini TIDAK menampilkan kartu lowongan sendiri. Kartunya digambar oleh halaman Lowongan.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - src/routes/jobs.tsx (`<AIJobScanner onScanningChange={...} onComplete={...} />`, tampil saat panel pemindai dibuka).
 *     onComplete(found) di sana menyimpan `found` ke state scanResult, lalu fetchJobs memuat kartu dari tabel `jobs` di
 *     database dengan mencocokkan alamat (`external_url IN (...)`, dipotong per 40 alamat).
 * Memanggil:
 *   - src/hooks/useAutomation.ts (useJobSearch.searchJobs) -> src/services/automationApi.ts -> POST /api/automation/search
 *     di backend Fastify. Backend mengumpulkan lowongan dari banyak situs, menyaring, mengurutkan, dan menyimpannya
 *     (backend/services/job-aggregation.service.ts).
 *   - src/services/searchReadinessService.ts: membaca Pengaturan Agen dan profil untuk petunjuk sebelum mencari.
 *   - src/lib/scanStages.ts, searchReadiness.ts, searchLocation.ts, scanKeywords.ts, searchHints.ts, jobFilters.ts:
 *     logika murni (tanpa React) yang dipisah supaya bisa diuji dengan `node --test`.
 *
 * ANALOGI LARAVEL
 * Komponen ini ~ satu form pencarian Blade yang juga memegang tampilan hasil sementaranya. `startScan` ~ method
 * controller yang memanggil API eksternal lalu mengatur respons, hanya saja berjalan di browser. State (useState) ~
 * properti publik komponen Livewire: bila berubah, tampilan ikut berubah tanpa memuat ulang halaman.
 *
 * DAFTAR ISI (urut kemunculan di file)
 *   - ScanFound: bentuk hasil yang dikirim ke induk lewat onComplete
 *   - Platform, PLATFORMS, PORTAL_IDS, PLATFORM_HINTS, DEFAULT_PLATFORMS: daftar situs yang bisa dicari
 *   - AIJobScanner: komponen utama
 *       * state, dua useEffect (petunjuk awal, penghitung waktu)
 *       * addStage, settleStage: menulis log tahap
 *       * togglePlatform, cancelScan, startScan: aksi pengguna
 *       * JSX: tampilan (peta lengkap di atas `return`)
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Mengapa tidak ada persentase per situs?" Backend mengembalikan hasil semua situs sekaligus, jadi kemajuan per situs
 *    tidak diketahui di tengah jalan. Yang jujur dapat ditampilkan hanyalah waktu yang sudah berjalan.
 * 2. "Bagaimana pencarian dibatalkan?" Setiap pencarian membuat AbortController; sinyalnya dioper ke fetch. cancelScan
 *    memanggil abort(), fetch berhenti dengan AbortError, dan startScan menampilkan "Pencarian dibatalkan."
 * 3. "Mengapa onComplete mengirim daftar alamat (url), bukan daftar lowongan?" Backend sudah menyimpan lowongan ke tabel
 *    jobs. Halaman Lowongan membaca kartu dari database dan memakai alamat untuk menyaring hanya hasil pencarian ini
 *    (komentar di lib/jobFilters.ts mencatat bahwa dulu daftar dimuat ulang dengan 200 lowongan terbaru semua pengguna,
 *    sehingga hasil pencarian tercampur dengan lowongan lain). Batas 200 alamat dijaga di SCAN_URL_MAX.
 * 4. "Apa beda `isScanning` dan `loading`?" isScanning = state milik panel selama startScan berjalan; loading = state milik
 *    hook useJobSearch selama permintaan HTTP berjalan. Tombol memakai keduanya (OR) agar tidak ada celah.
 * 5. "Bagaimana kalau kata kunci dikosongkan?" Boleh. Backend memakai kata kunci tersimpan di Pengaturan Agen, lalu
 *    jabatan dan skill profil. Bila ketiganya kosong, backend menjawab 400 keywords_required dan panel menampilkan petunjuk.
 */

// React (library UI). Konsep yang dipakai di file ini, dijelaskan sekali di sini:
// - Komponen = fungsi yang mengembalikan JSX (HTML di dalam JavaScript); dipakai seperti tag (`<AIJobScanner />`). Props =
//   argumen komponen (atribut tag) yang dioper induk.
// - Render ulang = fungsi komponen dipanggil lagi dari atas; React membandingkan JSX baru dengan yang lama dan hanya
//   mengubah bagian layar yang berbeda. Variabel biasa tidak diingat antar render; state dan ref diingat.
// - useState(awal) -> [nilai, setNilai]. Memanggil setNilai(baru) menyimpan nilai dan menjadwalkan render ulang. Nilai baru
//   terbaca pada render berikutnya, bukan di baris sesudahnya. setNilai(fn) menerima fungsi (prev) => baru bila nilai baru
//   bergantung pada nilai lama.
// - useRef(awal) -> { current }. Kotak yang bertahan antar render; mengubah .current TIDAK memicu render ulang.
// - useEffect(fungsi, [dependensi]): menjalankan fungsi SESUDAH layar tampil, dan mengulanginya hanya bila dependensi
//   berubah ([] = sekali saat komponen muncul). Fungsi yang dikembalikan adalah pembersih (cleanup) yang jalan sebelum
//   efek berikutnya atau saat komponen hilang.
// - useCallback(fungsi, [dependensi]): menyimpan fungsi antar render; identitasnya hanya berganti bila dependensi berubah.
import { useState, useCallback, useEffect, useRef } from 'react'
// TanStack Router: `<Link to="/profile">` ~ `<a href="{{ route('profile') }}">` di Blade, tetapi pindah halaman di sisi
// browser tanpa memuat ulang seluruh halaman (SPA). Di sini dipakai pada petunjuk "isi kata kunci".
import { Link } from '@tanstack/react-router'
// lucide-react: kumpulan ikon SVG yang dipakai sebagai komponen (`<Radar className="h-4 w-4" />`). Catatan: `Check`
// diimpor tetapi tidak dipakai di JSX file ini.
import { AlertCircle, Brain, Check, Loader2, Sparkles, Radar, X } from 'lucide-react'
// Custom hook (fungsi berawalan `use` yang membungkus state dan logika) yang memanggil POST /api/automation/search. Alias
// `@/` menunjuk ke folder src/ (diatur di konfigurasi Vite). Mengembalikan { results, loading, totalJobs, searchJobs }.
// Padanan Laravel: kelas Service yang menyimpan status permintaan terakhirnya.
import { useJobSearch } from '@/hooks/useAutomation'
// Komponen tombol dari shadcn/ui (kumpulan komponen UI berbasis Tailwind CSS yang disalin ke repo).
import { Button } from '@/components/ui/button'
// Komponen lencana shadcn/ui. Catatan: diimpor tetapi tidak dipakai di file ini (impor yang menganggur tidak berpengaruh
// pada tampilan).
import { Badge } from '@/components/ui/badge'
// sonner: pustaka notifikasi toast (kotak pesan singkat yang hilang sendiri) ~ flash message Laravel. Dipakai untuk
// "Pilih minimal satu situs" dan galat pencarian.
import { toast } from 'sonner'
// Mengubah galat dari backend (status HTTP dan kode seperti quota_exhausted) menjadi kalimat Indonesia untuk pengguna;
// parameter kedua = kalimat cadangan.
import { describeApiError } from '@/lib/apiErrors'
// src/lib/scanStages.ts (murni): appendScanStage = menambah satu baris log; settleScanStages = menutup pencarian dengan satu
// kalimat hasil dan membuang baris kemajuan; finalScanProgress(hasil) = persen akhir bilah; SCAN_PROGRESS_STARTED (20)
// dan SCAN_PROGRESS_SEARCHED (60) = persen pada tahap awal; `type ScanStage` = bentuk satu baris log (hanya tipe).
import {
  appendScanStage, // menambah satu baris ke log tahap
  finalScanProgress, // persen akhir bilah menurut hasil pencarian
  SCAN_PROGRESS_SEARCHED, // persen sesudah semua situs menjawab (60)
  SCAN_PROGRESS_STARTED, // persen saat pencarian dimulai
  settleScanStages, // menutup log dengan satu kalimat hasil
  type ScanStage, // tipe satu baris log
// Akhir impor dari scanStages.
} from '@/lib/scanStages'
// Teks tetap untuk kotak petunjuk "Pencarian belum tahu apa yang dicari" (src/lib/searchReadiness.ts): judul, kalimat,
// dan teks dua tautan (ke Pengaturan Agen dan ke Profil).
import {
  SEARCH_INPUT_HINT_PROFILE_LINK, // teks tautan ke Profil
  SEARCH_INPUT_HINT_SETTINGS_LINK, // teks tautan ke Pengaturan Agen
  SEARCH_INPUT_HINT_TEXT, // isi petunjuk
  SEARCH_INPUT_HINT_TITLE, // judul petunjuk
// Akhir impor dari searchReadiness.
} from '@/lib/searchReadiness'
// Membaca Pengaturan Agen (kata kunci dan lokasi tersimpan) serta current_title di tabel profiles dengan sesi pengguna,
// lalu mengembalikan { inputMissing, savedLocation, savedKeywords }. Bila ada yang gagal dibaca, hasilnya nilai netral
// dan pencarian tetap dicoba (backend yang memutuskan).
import { loadSearchReadiness } from '@/services/searchReadinessService'
// Teks dan aturan lokasi (src/lib/searchLocation.ts): label dan placeholder kolom, locationHint = penjelasan di bawah
// kolom, noResultLocationTip = saran melonggarkan lokasi saat hasil kosong.
import { LOCATION_LABEL, LOCATION_PLACEHOLDER, locationHint, noResultLocationTip } from '@/lib/searchLocation'
// Pengolah hasil pencarian (src/lib/jobFilters.ts): scanResultUrls = daftar alamat lowongan (maks 200, alamat yang disimpan
// backend didahulukan); scanResultOrder = peta alamat -> posisi pada jawaban backend (untuk mengurutkan kartu);
// scanOutsideIndonesiaUrls = alamat lowongan di luar Indonesia (untuk lencana di kartu).
import { scanOutsideIndonesiaUrls, scanResultOrder, scanResultUrls } from '@/lib/jobFilters'
// `import type` = hanya mengimpor tipe (hilang saat build). SearchHint = satu petunjuk dari backend { code, message, count }.
import type { SearchHint } from '@/lib/searchHints'
// src/lib/scanKeywords.ts: scanKeywordsSource(diketik, adaTersimpan) menebak asal kata kunci ("typed" | "settings" | "profile");
// scanKeywordsLine(asal, kata) = kalimat "Kata kunci: ..."; SCAN_KEYWORDS_CHANGE_NOTE = kalimat saran.
import { SCAN_KEYWORDS_CHANGE_NOTE, scanKeywordsLine, scanKeywordsSource, type ScanKeywordsSource } from '@/lib/scanKeywords'

/**
 * Hasil pencarian yang dikirim ke induk lewat onComplete. Tanda `?` = properti boleh tidak ada. Tipe `Map<string, number>`
 * = kamus alamat -> angka; `Set<string>` = kumpulan alamat unik (mirip array tanpa duplikat). Induk (jobs.tsx) memakai
 * `urls` untuk mengambil kartu dari database, `order` untuk mengurutkannya seperti jawaban backend, `outsideUrls` untuk
 * lencana "Di luar Indonesia", dan `hints` untuk kotak petunjuk di daftar.
 */
/**
 * Hasil pencarian untuk halaman Lowongan: URL lowongan yang disimpan backend dan jumlah lowongan yang ditemukan.
 * STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
 * `order` = alamat -> posisi dalam jawaban backend (halaman Lowongan mengurutkan kartu dengannya), `outsideUrls` = alamat
 * lowongan di luar Indonesia, `hints` = petunjuk melonggarkan pencarian dari backend.
 */
export interface ScanFound {
  urls: string[] // alamat lowongan (maksimal 200) untuk halaman Lowongan
  total: number // jumlah lowongan menurut backend
  order?: Map<string, number> // peta alamat ke urutan pada jawaban backend
  outsideUrls?: Set<string> // alamat lowongan di luar Indonesia
  hints?: SearchHint[] // petunjuk backend bila hasil sedikit
}

// Satu situs lowongan di pemilih dan kartu status: name (teks), icon (emoji), id (kunci yang dikirim ke backend).
interface Platform {
  name: string // nama tampilan situs
  icon: string // emoji penanda situs
  id: string // id situs, sama dengan nama sumber di backend
}

/**
 * Daftar situs yang ditawarkan. `id` HARUS sama dengan nama sumber di backend (mcp-registry.ts); kalau tidak, backend
 * tidak mengenali situsnya. Urutan di array = urutan tampil. Catatan: komentar lama di bawah menyebut enam portal ditambah
 * Breezy; Teamtailor dan Manatal ditambahkan kemudian (STATUS REQ-059 di baris masing-masing).
 * Kalau diubah: menambah satu objek di sini menambah satu tombol dan kartu, tetapi backend harus punya sumber dengan id itu,
 * dan id-nya perlu ikut ditambahkan ke DEFAULT_PLATFORMS bila ingin terpilih sejak awal.
 */
// id harus sama dengan nama sumber di backend/services/mcp-registry.ts.
// Portal yang lowongannya bisa dilamar tanpa login: enam keputusan Hans 1 Desember 2026 (sama dengan panduan UAT)
// ditambah Breezy (REQ-059). JobStreet, Glints, Kalibrr, dan LinkedIn tidak ditawarkan lagi.
// STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit LOLOS (tests/careerLevelAndScanner.test.ts) | E2E BELUM
const PLATFORMS: Platform[] = [
  { name: 'Dealls', icon: '🤝', id: 'dealls' }, // portal karir
  { name: 'Greenhouse', icon: '🌱', id: 'greenhouse' }, // papan ATS perusahaan
  { name: 'Lever', icon: '🔄', id: 'lever' }, // papan ATS perusahaan
  { name: 'Ashby', icon: '⚡', id: 'ashby' }, // papan ATS perusahaan
  { name: 'SmartRecruiters', icon: '🧩', id: 'smartrecruiters' }, // papan ATS perusahaan
  { name: 'Workable', icon: '🔧', id: 'workable' }, // papan ATS perusahaan
  { name: 'Breezy HR', icon: '🌬️', id: 'breezy' }, // papan ATS perusahaan
  // STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/req059PortalTerbuka.test.ts) | E2E BELUM
  { name: 'Teamtailor', icon: '🧲', id: 'teamtailor' }, // papan ATS perusahaan
  { name: 'Manatal', icon: '🗂️', id: 'manatal' }, // papan ATS perusahaan
]

// Kumpulan id yang dikelompokkan sebagai "Portal Karir"; sisanya masuk kelompok "Situs Karir Perusahaan (ATS)". Set dipilih
// karena pengecekan `has()` cepat dan tanpa duplikat. Saat ini hanya Dealls.
const PORTAL_IDS = new Set(['dealls'])
// Teks petunjuk per situs (tampil sebagai tooltip dan "(petunjuk)" pada tombol). Saat ini kosong, sehingga cabang yang
// menampilkannya di JSX tidak pernah aktif. `Record<string, string>` = objek dengan kunci teks dan nilai teks.
const PLATFORM_HINTS: Record<string, string> = {}

// Situs yang terpilih sejak awal = semua id di PLATFORMS (ditulis manual, jadi harus disamakan bila PLATFORMS berubah).
// Default: semua portal yang didukung (punya papan default di backend, config/job-boards.json).
const DEFAULT_PLATFORMS = ['dealls', 'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'breezy', 'teamtailor', 'manatal']


/**
 * Komponen panel pencarian lowongan.
 *
 * Parameter (props, hasil destructuring):
 *   - onComplete(found: ScanFound): dipanggil saat pencarian selesai dengan hasil (juga dengan total 0 agar daftar
 *     induk dikosongkan). TIDAK dipanggil saat pencarian gagal atau dibatalkan.
 *   - onScanningChange?(scanning: boolean): opsional. Dipanggil true saat pencarian mulai dan false saat berakhir
 *     (selesai, gagal, atau dibatalkan), supaya induk menyembunyikan kartu pencarian sebelumnya selama pencarian baru berjalan.
 * Nilai kembali: JSX. Peta tampilannya ada di komentar atas `return`.
 *
 * Efek samping: permintaan jaringan ke backend (lewat useJobSearch), toast, dan memanggil kedua callback induk.
 *
 * Kalau diubah: bila `onScanningChange` tidak dipanggil di blok finally, induk tidak tahu pencarian sudah berakhir
 * dan kartu pencarian sebelumnya bisa tetap tersembunyi atau tetap tampil (perbaikan itu bertanda STATUS UAT-059).
 */
// STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
// onScanningChange memberi tahu halaman Lowongan kapan pencarian mulai dan berakhir (selesai, gagal, atau dibatalkan),
// supaya kartu hasil pencarian sebelumnya disembunyikan selama pencarian baru berjalan.
export function AIJobScanner({
  onComplete, // dipanggil dengan hasil pencarian agar halaman Lowongan menampilkan kartu
  onScanningChange, // opsional: memberi tahu induk saat pencarian mulai dan berakhir
// Penutup destruktur parameter; lanjut ke tipe props.
}: {
  onComplete: (found: ScanFound) => void // tipe callback: menerima ScanFound
  onScanningChange?: (scanning: boolean) => void // tipe callback: menerima true atau false
// Penutup tipe props dan awal isi fungsi.
}) {
  // Blok state. `isScanning` = true selama startScan berjalan (mengunci input dan menampilkan "Batalkan").
  const [isScanning, setIsScanning] = useState(false)
  // Persen bilah kemajuan 0..100 (lihat lib/scanStages.ts).
  const [progress, setProgress] = useState(0)
  // Id situs yang dicentang. `useState<string[]>(...)`: angka di <> = tipe nilai (larik teks). Dikirim ke backend sebagai `platforms`.
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(DEFAULT_PLATFORMS)
  // Isi kolom "Kata kunci cepat" (state terkontrol: nilai kolom selalu dari state ini).
  const [keywordsInput, setKeywordsInput] = useState('')
  // Isi kolom lokasi.
  const [locationInput, setLocationInput] = useState('')
  // Baris log tahap pencarian (lihat ScanStage). Ditulis oleh addStage dan settleStage.
  const [stages, setStages] = useState<ScanStage[]>([])
  // Menyimpan AbortController pencarian yang sedang berjalan. AbortController = objek bawaan browser untuk membatalkan
  // permintaan fetch: `controller.signal` dioper ke fetch, dan `controller.abort()` menghentikannya (fetch menolak dengan
  // AbortError). Disimpan di useRef (bukan state) karena hanya dibaca saat membatalkan dan tidak perlu menggambar ulang layar.
  const abortRef = useRef<AbortController | null>(null)
  // Destructuring hasil hook: `results` = lowongan dikelompokkan per situs (untuk kartu status), `loading` = permintaan sedang
  // berjalan, `totalJobs` = jumlah lowongan jawaban terakhir, `searchJobs` = fungsi yang memanggil backend.
  const { results, loading, totalJobs, searchJobs } = useJobSearch()
  // Waktu mulai menunggu (milidetik epoch dari Date.now()) atau null bila tidak sedang menunggu. Tipe `number | null`
  // ditulis di generic. Efek penghitung di bawah bergantung pada nilai ini.
  // Uji E2E klik 20 November 2026: selama sekitar 60 detik layar hanya menampilkan "Mencari lowongan...".
  // Backend mengembalikan hasil semua situs sekaligus, jadi kemajuan per situs tidak bisa diketahui di tengah jalan.
  // Yang ditampilkan adalah waktu yang sudah berjalan, bukan persentase tebakan.
  const [waitingSince, setWaitingSince] = useState<number | null>(null)
  // Detik sejak pencarian dimulai, diisi oleh efek penghitung.
  const [elapsed, setElapsed] = useState(0)
  // true bila pencarian tidak punya bahan (tanpa kata kunci tersimpan dan tanpa jabatan di profil): kotak petunjuk kuning tampil.
  // Tanpa kata kunci tersimpan dan tanpa jabatan di profil, pencarian tidak punya bahan: petunjuk tampil sebelum mencari.
  // Bernilai true juga bila backend menjawab 400 keywords_required.
  const [inputMissing, setInputMissing] = useState(false)
  // Lokasi tersimpan di Pengaturan Agen (kolom user_automation_settings.search_location); dipakai untuk teks bantu dan saran.
  // Lokasi di Pengaturan Agen: dipakai backend bila kolom kota kosong. Dibaca supaya petunjuk di bawah kolom menyebutnya (UAT-040).
  const [savedLocation, setSavedLocation] = useState('')
  // Petunjuk dari backend untuk pencarian terakhir (hanya ada bila hasil sedikit).
  // Petunjuk backend untuk pencarian terakhir (hanya ada bila hasil sedikit). Dikosongkan tiap pencarian dimulai.
  const [hints, setHints] = useState<SearchHint[]>([])
  // Kata kunci yang benar-benar dipakai pencarian terakhir beserta asalnya, atau null. Bentuk nilainya ditulis langsung
  // di generic: `{ keywords: string; source: ScanKeywordsSource } | null`.
  // STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
  // Kata kunci yang dipakai pencarian terakhir (query.keywords dari backend) dan asalnya. Dikosongkan tiap pencarian dimulai;
  // tetap null bila backend tidak mengirim `query` (jawaban lama, gagal, atau dibatalkan), sehingga barisnya tidak tampil.
  const [usedKeywords, setUsedKeywords] = useState<{ keywords: string; source: ScanKeywordsSource } | null>(null)
  // true bila Pengaturan Agen punya kata kunci tersimpan.
  // Ada kata kunci tersimpan di Pengaturan Agen: menentukan asal kata kunci bila kolom kata kunci kosong.
  const [savedKeywords, setSavedKeywords] = useState(false)

  // Efek pemuat awal: sekali saat panel muncul (array dependensi kosong `[]`). Membaca bahan pencarian pengguna supaya
  // petunjuk bisa tampil SEBELUM mencari. Pola bendera `alive`: bila panel ditutup sebelum jawaban datang, cleanup (fungsi
  // yang dikembalikan) mengubah alive menjadi false sehingga setter state tidak dipanggil pada komponen yang sudah hilang.
  // `.then(...)` = menjalankan fungsi saat Promise selesai (padanan await untuk gaya rantai).
  useEffect(() => {
    let alive = true // penanda: false setelah panel dilepas
    loadSearchReadiness().then((readiness) => { // baca bahan pencarian (Pengaturan Agen dan profil) lewat searchReadinessService
      if (!alive) return // panel sudah ditutup: jangan ubah state
      setInputMissing(readiness.inputMissing) // ada atau tidak bahan pencarian
      setSavedLocation(readiness.savedLocation) // lokasi tersimpan di Pengaturan Agen
      setSavedKeywords(readiness.savedKeywords) // ada atau tidak kata kunci tersimpan
    })
    return () => { // cleanup: dijalankan saat panel dilepas
      alive = false // tandai efek tidak berlaku lagi
    }
  // Dependensi kosong: efek jalan sekali saat panel muncul.
  }, [])

  // Efek penghitung waktu. Berjalan setiap kali waitingSince berubah:
  //   - null (tidak menunggu): keluar tanpa membuat timer.
  //   - bernilai (pencarian mulai): setInterval memperbarui `elapsed` tiap 1000 ms, dihitung dari selisih jam
  //     (Date.now() - waitingSince) dibagi 1000 dan dibulatkan ke bawah, jadi tetap akurat walau tab melambat.
  // Cleanup `clearInterval(timer)` jalan saat waitingSince kembali null atau panel hilang, sehingga tidak ada timer yatim.
  // Kalau diubah: tanpa cleanup, timer lama menumpuk tiap pencarian dan setElapsed terus dipanggil.
  useEffect(() => {
    if (waitingSince === null) return // tidak sedang menunggu: tidak perlu timer
    setElapsed(0) // mulai dari nol
    // Tiap 1000 ms hitung detik berlalu dari waktu mulai (selisih jam, bukan hitungan tick).
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - waitingSince) / 1000)), 1000)
    return () => clearInterval(timer) // cleanup: hentikan timer
  // Dependensi [waitingSince]: efek jalan ulang bila waktu mulai berubah.
  }, [waitingSince])

  // Menambah satu baris ke log tahap. `useCallback(..., [])` membuat fungsinya tetap sama sepanjang hidup komponen.
  // `setStages((prev) => ...)` = bentuk fungsi pengubah state: React memberi nilai terbaru sebagai `prev`, aman dari nilai
  // basi bila beberapa pembaruan datang berurutan. Tipe parameter `type: ScanStage['type'] = 'info'`: nilai bawaan "info",
  // tipenya diambil dari properti `type` milik ScanStage (indexed access type).
  const addStage = useCallback((message: string, type: ScanStage['type'] = 'info') => {
    setStages((prev) => appendScanStage(prev, message, type)) // tambahkan satu baris ke log memakai nilai terbaru (prev)
  // Dependensi efek []: efek dijalankan ulang bila nilainya berubah.
  }, [])

  // Mengakhiri pencarian dengan satu kalimat hasil: baris kemajuan dibuang, yang tersisa kalimat hasil dan galat per situs.
  // Logikanya ada di settleScanStages (src/lib/scanStages.ts).
  // Pencarian berakhir: baris kemajuan ("Menghubungi 9 situs...") dibuang, tersisa kalimat hasil dan galat per situs.
  const settleStage = useCallback((message: string, type: ScanStage['type']) => {
    setStages((prev) => settleScanStages(prev, message, type)) // tutup log dengan kalimat hasil
  // Dependensi efek []: efek dijalankan ulang bila nilainya berubah.
  }, [])

  // Mencentang atau membatalkan satu situs: bila id sudah ada di daftar, dibuang lewat filter; bila belum, ditambah lewat
  // spread `[...prev, id]` (salin larik lama lalu tambah satu). Larik lama tidak diubah; state React harus diganti dengan
  // larik baru.
  const togglePlatform = (platformId: string) => {
    setSelectedPlatforms((prev) => // pakai fungsi pengubah: prev adalah nilai terbaru
      prev.includes(platformId) ? prev.filter((p) => p !== platformId) : [...prev, platformId] // sudah dicentang: buang; belum: tambahkan
    )
  }

  /**
   * Membatalkan pencarian berjalan. `abortRef.current?.abort()`: `?.` memanggil abort() hanya bila ada controller. Fetch yang
   * sedang berjalan berhenti; useJobSearch menandai hasilnya `cancelled`, lalu startScan menutup dengan "Pencarian dibatalkan."
   */
  const cancelScan = () => {
    abortRef.current?.abort() // hentikan fetch yang sedang berjalan, bila ada
    abortRef.current = null // lepaskan controller
  }

  /**
   * Menjalankan satu pencarian lowongan dari awal sampai selesai.
   *
   * Parameter: tidak ada (membaca state). Nilai kembali: Promise<void>.
   *
   * Langkah kerja:
   *   1. Wajib ada minimal satu situs terpilih; kalau tidak, toast galat dan berhenti.
   *   2. Batalkan pencarian lama yang mungkin masih jalan, buat AbortController baru, simpan di abortRef.
   *   3. Reset tampilan: isScanning true, beri tahu induk, kosongkan progress, log, petunjuk, dan kata kunci terakhir.
   *   4. Tulis dua baris log awal, progress 20 persen, lalu mulai penghitung waktu (waitingSince).
   *   5. searchJobs({ platforms, keywords?, location? }, { signal }) -> POST /api/automation/search. Kata kunci dan lokasi
   *      hanya ikut dikirim bila tidak kosong. Penghitung waktu dihentikan di finally.
   *   6. Bila dibatalkan -> tutup dengan "Pencarian dibatalkan." dan keluar.
   *   7. Baca hasil: petunjuk, kata kunci yang dipakai, saran lokasi, progress 60 persen, daftar situs yang tidak merespons.
   *   8. Bila `failed` -> kalimat galat dari backend; bila total 0 -> "tidak ada lowongan yang cocok" ditambah saran dan
   *      onComplete dengan daftar kosong; selain itu -> log tahap akhir, progress 100 persen, onComplete dengan hasilnya.
   *
   * Kasus tepi / galat: `return` di dalam try tetap menjalankan blok `finally` (membuka kunci tombol dan memberi tahu induk).
   * Galat tak terduga ditangkap di catch dan ditampilkan sebagai log serta toast.
   *
   * Kalau diubah: bila `setWaitingSince(null)` tidak ada di finally, teks "Sudah berjalan N detik" tidak pernah hilang saat
   * permintaan gagal. Mengganti urutan langkah 2 dan 3 bisa membuat pencarian lama dan baru saling menimpa.
   */
  const startScan = async () => {
    // Penjaga masukan: tombol "Cari Sekarang" sudah mati bila tidak ada situs, ini jaring pengaman.
    if (selectedPlatforms.length === 0) {
      toast.error('Pilih minimal satu situs lowongan dulu.') // beri tahu pengguna lewat toast
      return // berhenti: pencarian tidak dimulai
    }

    // Pencarian baru selalu mengawali dengan membatalkan yang lama (satu pencarian aktif dalam satu waktu), lalu membuat
    // controller baru dan menyimpannya agar tombol "Batalkan" bisa menjangkaunya.
    abortRef.current?.abort()
    const controller = new AbortController() // controller baru untuk pencarian ini
    abortRef.current = controller // simpan agar tombol Batalkan bisa menjangkaunya

    // Reset tampilan untuk pencarian baru. Pada `onScanningChange?.(true)`, bentuk `fn?.(...)` = panggil hanya bila prop
    // opsional ini diberikan induk.
    setIsScanning(true)
    onScanningChange?.(true) // beri tahu induk: pencarian mulai
    setProgress(0) // bilah kemajuan dari nol
    // Kosongkan log tahap.
    setStages([])
    setHints([])
    setUsedKeywords(null) // kosongkan kata kunci lama

    try { // galat tak terduga ditangkap di catch paling bawah
      // Template string dengan backtick: `${ekspresi}` menyisipkan nilai ke dalam teks (mirip "{$var}" di PHP).
      // Stage 1: Initialize
      addStage(`Menghubungi ${selectedPlatforms.length} situs lowongan...`, 'info')
      setProgress(SCAN_PROGRESS_STARTED) // bilah ke persen awal

      // Stage 2: Search
      addStage('Mencari lowongan...', 'info')
      // trim() membuang spasi di awal dan akhir; hasil kosong dianggap "tidak diisi".
      const kw = keywordsInput.trim()
      const loc = locationInput.trim() // lokasi yang diketik, tanpa spasi di tepi
      // Mulai penghitung waktu: efek di atas bereaksi terhadap perubahan nilai ini.
      setWaitingSince(Date.now())
      // Tipe turunan: `ReturnType<typeof searchJobs>` = tipe nilai kembali fungsi (sebuah Promise), `Awaited<...>` = tipe hasil
      // sesudah await. Variabel dideklarasikan dengan `let` di luar try agar tetap terlihat sesudah blok try / finally di bawah.
      let searched: Awaited<ReturnType<typeof searchJobs>>
      try { // try dan finally: waitingSince selalu dikembalikan ke null
        // Spread bersyarat: `...(kw ? { keywords: kw } : {})` menyisipkan properti keywords hanya bila kw tidak kosong; kalau kosong
        // yang disebar objek kosong `{}` sehingga properti itu tidak ada sama sekali. Backend lalu memakai urutan cadangannya:
        // kata kunci di Pengaturan Agen, lalu jabatan dan skill profil. Opsi kedua `{ signal }` menghubungkan pembatalan.
        searched = await searchJobs(
          // Opsi pertama: kriteria pencarian.
          {
            platforms: selectedPlatforms, // situs yang dicentang
            ...(kw ? { keywords: kw } : {}), // kata kunci hanya bila diisi
            ...(loc ? { location: loc } : {}), // lokasi hanya bila diisi
          },
          { signal: controller.signal }, // sinyal pembatalan untuk fetch
        )
        // Blok finally di bawah selalu dijalankan (sukses, gagal, atau dibatalkan): teks "Sudah berjalan N detik" ikut hilang.
      } finally {
        setWaitingSince(null)
      }
      // Dibatalkan pengguna: useJobSearch mengembalikan { cancelled: true } alih-alih melempar galat. Bilah kembali 0 persen.
      if (searched.cancelled) {
        settleStage('Pencarian dibatalkan.', 'info') // tulis hasil ke log
        setProgress(finalScanProgress('cancelled')) // bilah ke persen akhir pembatalan
        return // keluar; blok finally di bawah tetap dijalankan
      }
      // Destructuring dengan ganti nama (`groups: searchResults` = ambil properti groups, namai searchResults). `groups` =
      // lowongan per situs; `jobs` = semua lowongan dalam URUTAN jawaban backend (sudah diurutkan menurut kata kunci); `stats` =
      // ringkasan per situs (diambil, lolos saring, galat); `failed` = permintaan gagal. Petunjuk dari backend (`hints`, kosong
      // bila tidak ada) disimpan lewat setHints agar tampil di kotak kuning di bawah log.
      const { groups: searchResults, jobs: orderedJobs, hints: searchHints, total, stats, failed } = searched
      setHints(searchHints) // simpan petunjuk untuk kotak kuning
      // `searched.query` = { keywords, location, platforms } dari backend (kata kunci yang benar-benar dipakai). Asalnya ditebak
      // dari isian saat pencarian dimulai: `kw !== ''` (diketik), `savedKeywords` (ada di Pengaturan Agen), selain itu dari profil.
      // Ternary: bila backend tidak mengirim `query` (jawaban lama), nilainya null dan barisnya tidak tampil.
      // STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
      // Asal dihitung dari isian saat pencarian dimulai (kw), bukan dari kolom sekarang, yang bisa diubah pengguna sesudahnya.
      setUsedKeywords(searched.query ? { keywords: searched.query.keywords, source: scanKeywordsSource(kw !== '', savedKeywords) } : null)
      // Kalimat tambahan untuk pesan "tidak ada lowongan". Tanda `+` menyambung teks. Saran lokasi hanya ditambahkan bila backend
      // TIDAK mengirim petunjuk sendiri (`searchHints.length > 0 ? '' : ...`), supaya tidak ada dua saran bertumpuk.
      // STATUS UAT-040: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/searchLocation.test.ts) | E2E BELUM
      // Lokasi ikut membatasi hasil (bawaan Indonesia dan remote), jadi hasil kosong menyebut cara melonggarkannya.
      // STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
      // Bila backend mengirim petunjuk, petunjuk itulah yang ditampilkan (kotak di bawah log); saran lokasi bawaan hanya cadangan.
      const locationTip = ' Coba pilih lebih banyak situs lowongan.' + (searchHints.length > 0 ? '' : noResultLocationTip(loc, savedLocation))

      // Semua situs sudah menjawab (persen 60). Penyaringan lokasi, penghapusan duplikat, dan pengurutan dikerjakan backend
      // sebelum jawaban ini dikirim.
      setProgress(SCAN_PROGRESS_SEARCHED)

      // Situs yang tidak merespons = punya catatan galat DAN tidak ada satu pun lowongan lolos saring. `.filter(...)` memilih
      // elemen, `.map((s) => s.platform)` mengambil nama situsnya. Padanan SQL: SELECT platform FROM stats WHERE errors > 0 AND
      // afterFilter = 0.
      // Ringkasan per sumber dari backend (jumlah lolos filter / error)
      const unresponsive = stats.filter((s) => s.errors.length > 0 && s.afterFilter === 0).map((s) => s.platform)
      if (unresponsive.length > 0) { // ada situs yang tidak merespons
        addStage(`Situs yang tidak merespons: ${unresponsive.join(', ')}`, 'error') // tulis ke log sebagai galat
      }

      // Permintaan gagal (jaringan, 400, 429, dan sebagainya). Penyebabnya sudah ditampilkan sebagai toast oleh useJobSearch;
      // di sini hanya log dan bilah yang diatur. Kode `keywords_required` dari backend menyalakan kotak petunjuk "isi kata kunci".
      // Panel tidak memanggil onComplete pada kegagalan, jadi daftar di induk tidak dikosongkan.
      if (failed) {
        // Penyebab sudah ditampilkan sebagai toast oleh useJobSearch; jangan menulis "tidak ada lowongan" untuk permintaan yang gagal.
        if (searched.code === 'keywords_required') setInputMissing(true)
        // Tulis galat ke log: pesan dari pencarian, atau teks cadangan.
        settleStage(searched.message ?? 'Pencarian gagal. Periksa koneksi lalu coba lagi.', 'error')
        setProgress(finalScanProgress('failed'))
        setIsScanning(false)
        return
      }

      // Tanpa lowongan cocok: bukan `failed`. Bilah penuh, induk diberi daftar kosong agar kartu lama tidak tertinggal.
      if (total === 0) {
        settleStage('Pencarian selesai, tetapi tidak ada lowongan yang cocok.' + locationTip, 'error') // tulis hasil kosong beserta saran lokasi
        // Bilah ikut penuh: pencarian sudah selesai. Dulu tertahan di 60% (UAT-059).
        setProgress(finalScanProgress('empty'))
        // STATUS UAT-039: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/jobsScanResultList.test.ts) | E2E BELUM
        // Daftar di bawah ikut dikosongkan: dulu kartu dari daftar sebelumnya tetap tampil (6 kartu lama pada pencarian "Backend").
        onComplete({ urls: [], total: 0, hints: searchHints })
        setIsScanning(false) // buka kembali input
        return // keluar
      }

      // Dua baris log berikut menggambarkan tahap yang memang dikerjakan backend (job-aggregation.service.ts). Karena hasil tiba
      // sekaligus, baris ini ditulis sesudah jawaban datang, bukan sambil berjalan.
      // Stage 3: tahap yang benar-benar dikerjakan backend (job-aggregation.service.ts)
      addStage(`Menyaring lokasi dan menghapus duplikat dari ${searchResults.length} sumber...`, 'analysis')
      addStage('Mengurutkan berdasarkan kecocokan dengan kata kunci dan skill di profilmu...', 'analysis') // tahap kedua di log
      setProgress(finalScanProgress('found')) // bilah penuh
      settleStage(`Selesai. ${total} lowongan ditemukan dan diurutkan. Daftar di bawah kini hanya memuat hasil pencarian ini.`, 'success') // kalimat hasil
      // Pemberitahuan ke induk bahwa hasil sudah siap. `urls` dibuat dari satu kelompok berisi daftar berurutan (bukan per situs)
      // agar pemotongan batas 200 membuang lowongan yang paling tidak relevan; `order` memetakan alamat -> posisi supaya induk
      // mengurutkan kartu sama seperti backend; `outsideUrls` menandai lowongan di luar Indonesia.
      // Panel tidak ditutup otomatis: dulu tertutup satu detik sesudah selesai, sehingga hasilnya hampir tak terbaca.
      // STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
      // Alamat dan urutan diambil dari daftar berurutan jawaban backend (bukan per sumber), supaya batas SCAN_URL_MAX
      // membuang lowongan paling tidak relevan dan halaman Lowongan bisa mengikuti urutan itu.
      onComplete({
        urls: scanResultUrls([{ jobs: orderedJobs }]),
        total,
        order: scanResultOrder(orderedJobs),
        outsideUrls: scanOutsideIndonesiaUrls(orderedJobs),
        hints: searchHints,
      })
    // Galat tak terduga (bukan "gagal" yang sudah dikendalikan di atas): tulis log galat, bilah 0, dan toast.
    } catch (error) {
      addStage('Terjadi kesalahan saat mencari lowongan.', 'error') // tulis galat ke log
      setProgress(finalScanProgress('error')) // bilah ke persen galat
      toast.error(describeApiError(error, 'Pencarian lowongan gagal. Coba lagi.')) // tampilkan toast galat
      // Blok finally di bawah selalu jalan. Controller hanya dikosongkan bila masih milik pencarian ini (bila pengguna sudah
      // memulai pencarian baru, abortRef sudah menunjuk controller yang lain dan tidak boleh dihapus).
    } finally {
      // Kosongkan controller hanya bila masih milik pencarian ini.
      if (abortRef.current === controller) abortRef.current = null
      setIsScanning(false) // buka kembali input
      onScanningChange?.(false) // beri tahu induk: pencarian berakhir
    }
  }

  // PETA TAMPILAN (JSX di bawah). JSX = tulisan mirip HTML di dalam JavaScript. Penanda yang dipakai:
  // - `{ ... }` menyisipkan ekspresi JavaScript (~ {{ }} di Blade). `className` = atribut class HTML. `htmlFor` = for.
  // - `kondisi && <X />` = tampilkan X hanya bila kondisi benar (~ @if). `a ? <A /> : <B />` = pilih salah satu.
  // - `daftar.map((item) => <div key={...}>...</div>)` = ulang per elemen (~ @foreach). `key` wajib unik agar React bisa
  //   mencocokkan elemen antar render.
  // - Kelas seperti `min-h-11` atau `rounded-xl` adalah utilitas Tailwind CSS. `aria-*`, `role`, dan `data-testid` = aksesibilitas
  //   dan penanda untuk tes otomatis.
  //
  // Struktur:
  //   Kartu pembungkus
  //    +- Baris judul: ikon, "Pencarian Lowongan", deskripsi. Di kanan: tombol "Cari Sekarang" (startScan; mati bila sedang
  //    |   mencari atau tidak ada situs; ikon berputar dan teks "Mencari lowongan..." saat `isScanning || loading`) dan tombol
  //    |   "Batalkan" (cancelScan) yang hanya ada saat isScanning
  //    +- Dua kolom input: "Kata kunci cepat (opsional)" dan kolom lokasi dengan teks bantu locationHint(savedLocation).
  //    |   Keduanya mati saat isScanning, dengan batas 120 dan 80 karakter
  //    +- Kotak kuning "Pencarian belum tahu apa yang dicari" (hanya bila inputMissing) dengan tautan ke /automation-settings
  //    |   dan /profile
  //    +- Pemilih situs: dua kelompok (Portal Karir untuk id di PORTAL_IDS, Situs Karir Perusahaan (ATS) untuk sisanya). Array
  //    |   kelompok memakai `as const` sehingga `key` bertipe literal. Tiap situs = tombol toggle (aria-pressed = terpilih,
  //    |   biru bila terpilih, abu bila tidak)
  //    +- Panel kemajuan, tampil bila isScanning, loading, atau ada baris log (log tetap tampil sesudah selesai agar pesan
  //    |   "tidak ada lowongan" atau galat tidak hilang):
  //    |     - bilah kemajuan (lebar = progress persen)
  //    |     - teks "Sudah berjalan N detik" selama waitingSince tidak null
  //    |     - grid kartu situs: pudar bila tidak dipilih, biru + spinner selagi menunggu, hijau + "+jumlah" bila situs itu
  //    |       punya hasil (results.find)
  //    |     - log tahap (stages), warna menurut type: success hijau, analysis biru, error merah, info abu
  //    |     - baris kata kunci yang dipakai (hanya sesudah selesai dan usedKeywords ada), plus saran bila bukan ketikan pengguna
  //    |     - kotak petunjuk kuning dari backend (hints) sesudah selesai
  //    +- Baris "N lowongan ditemukan." bila totalJobs > 0 dan tidak sedang mencari
  // Kalau diubah: mengganti `isScanning || loading` menjadi hanya `isScanning` membuat tombol aktif lagi sesaat saat permintaan
  // masih berjalan dari panggilan lain; nilai `maxLength` mengubah batas ketikan di kedua kolom.
  return (
    // Kartu pembungkus panel pencarian.
    <div className="rounded-2xl border-2 border-[#999999] bg-white p-6 md:p-8">
      {/* Baris judul dan tombol aksi; kolom di layar kecil, baris di layar sedang ke atas. */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        {/* Kolom kiri: judul dan deskripsi. */}
        <div>
          {/* Baris ikon dan judul. */}
          <div className="flex items-center gap-2 mb-1">
            {/* Ikon otak (dekoratif). */}
            <Brain className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" />
            {/* Judul panel. */}
            <h2 className="text-lg font-bold">Pencarian Lowongan</h2>
          </div>
          {/* Deskripsi panel. */}
          <p className="text-sm text-muted-foreground">
            {/* Teks penjelas pencarian dari beberapa platform sekaligus. */}
            Cari lowongan dari Dealls dan papan karier perusahaan (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Breezy HR) sekaligus. Hasil diurutkan menurut kecocokan dengan skill di Profil Saya, jadi isi skill dulu supaya urutannya tepat.
          </p>
        </div>
        {/* Kolom kanan: tombol Cari Sekarang dan Batalkan. */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Tombol Cari Sekarang: onClick memanggil startScan; mati saat mencari atau bila tidak ada situs dipilih. */}
          <Button
            // Saat diklik: startScan.
            onClick={startScan}
            // Mati bila: isScanning || selectedPlatforms.length === 0.
            disabled={isScanning || selectedPlatforms.length === 0}
            // Kelas tampilan (Tailwind CSS).
            className="inline-flex items-center justify-center gap-2 min-h-11 px-6 rounded-xl bg-[#0A5BE0] text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {/* Ikon: spinner saat mencari, selain itu ikon radar. */}
            {isScanning || loading ? (
              // Spinner berputar.
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : ( // tidak sedang mencari
              // Ikon radar.
              <Radar className="h-4 w-4" aria-hidden="true" />
            )}
            {/* Label: Mencari lowongan saat berjalan, selain itu Cari Sekarang. */}
            {isScanning || loading ? 'Mencari lowongan...' : 'Cari Sekarang'}
          </Button>
          {/* Tombol Batalkan, hanya saat pencarian berjalan. */}
          {isScanning && (
            // Tombol Batalkan: onClick memanggil cancelScan.
            <Button
              // Jenis button (bukan submit form).
              type="button"
              // Gaya tombol outline.
              variant="outline"
              // Saat diklik: cancelScan.
              onClick={cancelScan}
              // Penanda untuk tes otomatis.
              data-testid="cancel-scan-btn"
              // Kelas tampilan (Tailwind CSS).
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl text-sm"
            >
              {/* Ikon silang. */}
              <X className="h-4 w-4" aria-hidden="true" />
              {/* Teks tombol Batalkan. */}
              Batalkan
            </Button>
          )}
        </div>
      </div>

      {/* Input kata kunci & kota cepat (opsional, melengkapi Pengaturan Agen; 47.3 P3-01) */}
      <div className="mb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Kolom kata kunci. */}
        <div>
          {/* Label kolom kata kunci. */}
          <label htmlFor="scanner-keywords" className="block text-xs font-medium text-muted-foreground mb-1">
            {/* Label kolom kata kunci cepat. */}
            Kata kunci cepat (opsional)
          </label>
          {/* Kolom isian kata kunci: state terkontrol (value dari keywordsInput), batas 120 karakter, mati saat mencari. */}
          <input
            // ID elemen (dipakai label atau aria).
            id="scanner-keywords"
            // Jenis input: text.
            type="text"
            // Nilai terkendali dari state: keywordsInput.
            value={keywordsInput}
            // Saat isian berubah: (e) => setKeywordsInput(e.target.value).
            onChange={(e) => setKeywordsInput(e.target.value)}
            // Batas atribut input.
            maxLength={120}
            // Mati bila: isScanning.
            disabled={isScanning}
            // Teks petunjuk saat kosong.
            placeholder="Mis. Frontend Developer, Data Analyst"
            // Kelas tampilan (Tailwind CSS).
            className="w-full min-h-11 rounded-xl border border-black/15 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]"
          />
        </div>
        {/* Kolom lokasi. */}
        <div>
          {/* Label kolom lokasi. */}
          <label htmlFor="scanner-location" className="block text-xs font-medium text-muted-foreground mb-1">
            {/* Teks label dari LOCATION_LABEL. */}
            {LOCATION_LABEL}
          </label>
          {/* Kolom isian lokasi: batas 80 karakter, mati saat mencari (lihat penanda STATUS di bawah). */}
          {/* STATUS UAT-040: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/searchLocation.test.ts) | E2E BELUM */}
          <input
            // ID elemen (dipakai label atau aria).
            id="scanner-location"
            // Jenis input: text.
            type="text"
            // Nilai terkendali dari state: locationInput.
            value={locationInput}
            // Saat isian berubah: (e) => setLocationInput(e.target.value).
            onChange={(e) => setLocationInput(e.target.value)}
            // Batas atribut input.
            maxLength={80}
            // Mati bila: isScanning.
            disabled={isScanning}
            // Teks petunjuk saat kosong.
            placeholder={LOCATION_PLACEHOLDER}
            // Atribut aksesibilitas untuk pembaca layar.
            aria-describedby="scanner-location-hint"
            // Kelas tampilan (Tailwind CSS).
            className="w-full min-h-11 rounded-xl border border-black/15 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]"
          />
          {/* Teks bantu lokasi (dihubungkan ke kolom lewat aria-describedby). */}
          <p id="scanner-location-hint" data-testid="scanner-location-hint" className="mt-1 text-xs text-muted-foreground">
            {/* Isi bantuan dari locationHint, menyebut lokasi tersimpan. */}
            {locationHint(savedLocation)}
          </p>
        </div>
      </div>

      {/* Kotak petunjuk bahan pencarian kosong, hanya bila inputMissing. */}
      {inputMissing && (
        // Kotak kuning petunjuk; role status.
        <div role="status" data-testid="search-input-hint" className="mb-6 flex items-start gap-2.5 rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
          {/* Ikon peringatan. */}
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {/* Kolom teks petunjuk. */}
          <div>
            {/* Judul petunjuk. */}
            <p className="font-semibold">{SEARCH_INPUT_HINT_TITLE}</p>
            {/* Isi petunjuk beserta dua tautan. */}
            <p className="mt-0.5">
              {/* Teks petunjuk dan satu spasi. */}
              {SEARCH_INPUT_HINT_TEXT}{' '}
              {/* Tautan ke Pengaturan Agen. */}
              <Link to="/automation-settings" className="font-semibold underline">{SEARCH_INPUT_HINT_SETTINGS_LINK}</Link>
              {/* Teks sambung atau. */}
              {' '}atau{' '}
              {/* Tautan ke Profil. */}
              <Link to="/profile" className="font-semibold underline">{SEARCH_INPUT_HINT_PROFILE_LINK}</Link>
              {/* Teks lanjutan: lalu cari lagi. */}
              , lalu cari lagi.
            </p>
          </div>
        </div>
      )}

      {/* Platform Selection */}
      <div className="mb-6">
        {/* Label kelompok pemilih situs (dihubungkan lewat aria-labelledby). */}
        <p id="label-situs" className="text-sm font-medium mb-3">Pilih situs lowongan:</p>
        {/* Wadah dua kelompok situs. */}
        <div role="group" aria-labelledby="label-situs" className="space-y-3">
          {/* Dua kelompok digambar lewat map: Portal Karir dan Situs Karir Perusahaan. */}
          {([
            { key: 'portal', title: 'Portal Karir' }, // kelompok portal
            { key: 'ats', title: 'Situs Karir Perusahaan (ATS)' }, // kelompok ATS
          // Tutup daftar kelompok lalu telusuri tiap kelompok.
          ] as const).map((group) => (
            // Satu kelompok situs.
            <div key={group.key}>
              {/* Judul kelompok. */}
              <p className="text-xs font-medium text-muted-foreground mb-1.5">{group.title}</p>
              {/* Baris tombol situs. */}
              <div className="flex flex-wrap gap-2">
                {/* Hanya situs yang termasuk kelompok ini (PORTAL_IDS) yang digambar; satu tombol per situs. */}
                {PLATFORMS.filter((p) => (group.key === 'portal' ? PORTAL_IDS.has(p.id) : !PORTAL_IDS.has(p.id))).map((platform) => {
                  const hint = PLATFORM_HINTS[platform.id] // petunjuk situs (saat ini kosong)
                  return ( // kembalikan satu tombol
                    // Tombol toggle satu situs: onClick memanggil togglePlatform; aria-pressed menandai terpilih; biru bila terpilih.
                    <button
                      // key unik penanda elemen daftar untuk React.
                      key={platform.id}
                      // Jenis button (bukan submit form).
                      type="button"
                      // Saat diklik: () => togglePlatform(platform.id).
                      onClick={() => togglePlatform(platform.id)}
                      // Mati bila: isScanning.
                      disabled={isScanning}
                      // Atribut aksesibilitas untuk pembaca layar.
                      aria-pressed={selectedPlatforms.includes(platform.id)}
                      // Tooltip petunjuk platform.
                      title={hint}
                      // Kelas tampilan (Tailwind CSS).
                      className={`inline-flex min-h-11 items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition ${
                        selectedPlatforms.includes(platform.id)
                          ? 'bg-[#0A5BE0] text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      } disabled:opacity-50`}
                    >
                      {/* Emoji situs (dekoratif). */}
                      <span aria-hidden="true">{platform.icon}</span>
                      {/* Nama situs. */}
                      <span>{platform.name}</span>
                      {/* Petunjuk dalam kurung, hanya bila ada. */}
                      {hint && <span className="text-xs opacity-75">({hint})</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Log tahap tetap tampil sesudah selesai, supaya pesan "tidak ada lowongan" atau galat tidak hilang. */}
      {(isScanning || loading || stages.length > 0) && (
        // Panel kemajuan: bilah, kartu situs, log, kata kunci, petunjuk.
        <div className="space-y-4">
          {/* Progress bar */}
          <div
            // Atribut aksesibilitas untuk pembaca layar.
            role="progressbar"
            // Label untuk pembaca layar.
            aria-label="Kemajuan pencarian"
            // Atribut aksesibilitas untuk pembaca layar.
            aria-valuemin={0}
            // Atribut aksesibilitas untuk pembaca layar.
            aria-valuemax={100}
            // Atribut aksesibilitas untuk pembaca layar.
            aria-valuenow={progress}
            // Kelas tampilan (Tailwind CSS).
            className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden"
          >
            {/* Isi bilah: lebar sesuai persen. */}
            <div
              // Kelas tampilan (Tailwind CSS).
              className="h-full bg-[#0A5BE0] rounded-full transition-all duration-500"
              // Lebar bilah sesuai persentase kemajuan.
              style={{ width: `${progress}%` }}
            />
          </div>

          {/* Teks sudah berjalan N detik, hanya selama menunggu. */}
          {waitingSince !== null && (
            // Paragraf waktu berjalan.
            <p className="text-sm text-muted-foreground" data-testid="scan-elapsed">
              {/* Teks lama pencarian berjalan dalam detik. */}
              Sudah berjalan {elapsed} detik. {selectedPlatforms.length} situs dicari bersamaan, dan jumlah lowongan per
              situs tampil sesudah semua situs menjawab. Situs yang lambat bisa membuat pencarian lebih dari satu menit.
            </p>
          )}

          {/* Platform scanning status */}
          <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
            {/* Satu kartu status per situs. */}
            {PLATFORMS.map((platform) => {
              const isSelected = selectedPlatforms.includes(platform.id) // apakah situs ini dicentang
              const platformResult = results.find((r) => r.platform === platform.id) // hasil situs ini dari backend, atau undefined
              
              return ( // kembalikan satu kartu
                // Kartu status: pudar bila tidak dipilih, biru saat menunggu, lime bila sudah ada hasil.
                <div
                  // key unik penanda elemen daftar untuk React.
                  key={platform.name}
                  // Kelas tampilan (Tailwind CSS).
                  className={`rounded-xl border p-3 text-center transition-all ${
                    !isSelected
                      ? 'border-gray-200 opacity-50'
                      : isScanning && !platformResult
                      ? 'border-[#0A5BE0] bg-[#0A5BE0]/5'
                      : platformResult
                      ? 'border-[#D2F801] bg-[#D2F801]/10'
                      : 'border-[#E0E0E0]'
                  }`}
                >
                  {/* Emoji situs. */}
                  <div className="text-2xl mb-1" aria-hidden="true">{platform.icon}</div>
                  {/* Nama situs. */}
                  <div className="text-xs font-medium truncate">{platform.name}</div>
                  {/* Jumlah lowongan dari situs ini, bila sudah ada hasil. */}
                  {platformResult && (
                    // Teks jumlah.
                    <div className="text-xs text-[#0A5BE0] font-bold mt-1">
                      {/* Jumlah lowongan dari platform ini. */}
                      +{platformResult.jobs.length}
                    </div>
                  )}
                  {/* Spinner kecil selagi menunggu situs ini. */}
                  {isScanning && !platformResult && isSelected && (
                    // Spinner dengan label untuk pembaca layar.
                    <Loader2 className="h-3 w-3 animate-spin mx-auto mt-1 text-[#0A5BE0]" aria-label="Sedang dicari" />
                  )}
                </div>
              )
            })}
          </div>

          {/* Scan stages log */}
          <div role="status" aria-live="polite" className="rounded-xl bg-[#F5F5F5] p-4 min-h-36 max-h-64 overflow-y-auto">
            {/* Wadah baris log. */}
            <div className="space-y-2">
              {/* Satu baris per tahap di log. */}
              {stages.map((stage, i) => (
                // Satu baris log; warna menurut jenis: sukses hijau, analisis biru, galat merah, info abu-abu.
                <div
                  // key unik penanda elemen daftar untuk React.
                  key={i}
                  // Kelas tampilan (Tailwind CSS).
                  className={`text-sm animate-fade-in ${
                    stage.type === 'success'
                      ? 'text-green-600'
                      : stage.type === 'analysis'
                      ? 'text-[#0A5BE0]'
                      : stage.type === 'error'
                      ? 'text-red-600'
                      : 'text-[#666666]'
                  }`}
                >
                  {/* Teks baris log. */}
                  {stage.message}
                </div>
              ))}
            </div>
          </div>

          {/* STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah */}
          {/* Kata kunci yang dipakai pencarian ini. Teks polos (React meloloskan karakter khusus). Saran mengisi kolom hanya bila bukan ketikan pengguna. */}
          {!isScanning && usedKeywords && (
            // Wadah baris kata kunci dan catatan.
            <div className="space-y-0.5 text-sm text-[#333333]">
              {/* Baris Kata kunci yang dipakai pencarian terakhir. */}
              <p data-testid="scan-keywords" className="break-words">
                {scanKeywordsLine(usedKeywords.source, usedKeywords.keywords)}
              </p>
              {/* Catatan saran mengisi kolom, hanya bila kata kunci bukan ketikan pengguna. */}
              {usedKeywords.source !== 'typed' && (
                <p data-testid="scan-keywords-note" className="text-xs text-muted-foreground">
                  {SCAN_KEYWORDS_CHANGE_NOTE}
                </p>
              )}
            </div>
          )}

          {/* STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah */}
          {/* Petunjuk dari backend saat hasil sedikit: kalimatnya sudah siap tampil, jadi ditampilkan apa adanya. */}
          {!isScanning && hints.length > 0 && (
            // Kotak kuning petunjuk dari backend.
            <div role="status" data-testid="search-hints" className="flex items-start gap-2.5 rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
              {/* Ikon peringatan. */}
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {/* Kolom petunjuk. */}
              <div className="space-y-1.5">
                {/* Satu paragraf per petunjuk. */}
                {hints.map((hint, i) => (
                  <p key={`${hint.code}-${i}`} data-testid="search-hint" data-hint-code={hint.code}>
                    {hint.message}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Baris jumlah lowongan ditemukan, hanya bila ada hasil dan tidak sedang mencari. */}
      {totalJobs > 0 && !isScanning && !loading && (
        // Baris tengah berwarna biru.
        <div className="flex items-center justify-center gap-2 py-4 text-[#0A5BE0] font-semibold">
          {/* Ikon kilau. */}
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          {/* Teks jumlah lowongan. */}
          <span>{totalJobs} lowongan ditemukan.</span>
        </div>
      )}
    </div>
  )
}
