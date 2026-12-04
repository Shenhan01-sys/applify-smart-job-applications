import { useState, useCallback, useEffect, useRef } from 'react'
import { Link } from '@tanstack/react-router'
import { AlertCircle, Brain, Check, Loader2, Sparkles, Radar, X } from 'lucide-react'
import { useJobSearch } from '@/hooks/useAutomation'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { describeApiError } from '@/lib/apiErrors'
import {
  appendScanStage,
  finalScanProgress,
  SCAN_PROGRESS_SEARCHED,
  SCAN_PROGRESS_STARTED,
  settleScanStages,
  type ScanStage,
} from '@/lib/scanStages'
import {
  SEARCH_INPUT_HINT_PROFILE_LINK,
  SEARCH_INPUT_HINT_SETTINGS_LINK,
  SEARCH_INPUT_HINT_TEXT,
  SEARCH_INPUT_HINT_TITLE,
} from '@/lib/searchReadiness'
import { loadSearchReadiness } from '@/services/searchReadinessService'
import { LOCATION_LABEL, LOCATION_PLACEHOLDER, locationHint, noResultLocationTip } from '@/lib/searchLocation'
import { scanOutsideIndonesiaUrls, scanResultOrder, scanResultUrls } from '@/lib/jobFilters'
import type { SearchHint } from '@/lib/searchHints'
import { SCAN_KEYWORDS_CHANGE_NOTE, scanKeywordsLine, scanKeywordsSource, type ScanKeywordsSource } from '@/lib/scanKeywords'

/**
 * Hasil pencarian untuk halaman Lowongan: URL lowongan yang disimpan backend dan jumlah lowongan yang ditemukan.
 * STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
 * `order` = alamat -> posisi dalam jawaban backend (halaman Lowongan mengurutkan kartu dengannya), `outsideUrls` = alamat
 * lowongan di luar Indonesia, `hints` = petunjuk melonggarkan pencarian dari backend.
 */
export interface ScanFound {
  urls: string[]
  total: number
  order?: Map<string, number>
  outsideUrls?: Set<string>
  hints?: SearchHint[]
}

interface Platform {
  name: string
  icon: string
  id: string
}

// id harus sama dengan nama sumber di backend/services/mcp-registry.ts.
// Portal yang lowongannya bisa dilamar tanpa login: enam keputusan Hans 1 Desember 2026 (sama dengan panduan UAT)
// ditambah Breezy (REQ-059). JobStreet, Glints, Kalibrr, dan LinkedIn tidak ditawarkan lagi.
// STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit LOLOS (tests/careerLevelAndScanner.test.ts) | E2E BELUM
const PLATFORMS: Platform[] = [
  { name: 'Dealls', icon: '🤝', id: 'dealls' },
  { name: 'Greenhouse', icon: '🌱', id: 'greenhouse' },
  { name: 'Lever', icon: '🔄', id: 'lever' },
  { name: 'Ashby', icon: '⚡', id: 'ashby' },
  { name: 'SmartRecruiters', icon: '🧩', id: 'smartrecruiters' },
  { name: 'Workable', icon: '🔧', id: 'workable' },
  { name: 'Breezy HR', icon: '🌬️', id: 'breezy' },
  // STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/req059PortalTerbuka.test.ts) | E2E BELUM
  { name: 'Teamtailor', icon: '🧲', id: 'teamtailor' },
  { name: 'Manatal', icon: '🗂️', id: 'manatal' },
]

const PORTAL_IDS = new Set(['dealls'])
const PLATFORM_HINTS: Record<string, string> = {}

// Default: semua portal yang didukung (punya papan default di backend, config/job-boards.json).
const DEFAULT_PLATFORMS = ['dealls', 'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'breezy', 'teamtailor', 'manatal']


// STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
// onScanningChange memberi tahu halaman Lowongan kapan pencarian mulai dan berakhir (selesai, gagal, atau dibatalkan),
// supaya kartu hasil pencarian sebelumnya disembunyikan selama pencarian baru berjalan.
export function AIJobScanner({
  onComplete,
  onScanningChange,
}: {
  onComplete: (found: ScanFound) => void
  onScanningChange?: (scanning: boolean) => void
}) {
  const [isScanning, setIsScanning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(DEFAULT_PLATFORMS)
  const [keywordsInput, setKeywordsInput] = useState('')
  const [locationInput, setLocationInput] = useState('')
  const [stages, setStages] = useState<ScanStage[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const { results, loading, totalJobs, searchJobs } = useJobSearch()
  // Uji E2E klik 20 November 2026: selama sekitar 60 detik layar hanya menampilkan "Mencari lowongan...".
  // Backend mengembalikan hasil semua situs sekaligus, jadi kemajuan per situs tidak bisa diketahui di tengah jalan.
  // Yang ditampilkan adalah waktu yang sudah berjalan, bukan persentase tebakan.
  const [waitingSince, setWaitingSince] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  // Tanpa kata kunci tersimpan dan tanpa jabatan di profil, pencarian tidak punya bahan: petunjuk tampil sebelum mencari.
  // Bernilai true juga bila backend menjawab 400 keywords_required.
  const [inputMissing, setInputMissing] = useState(false)
  // Lokasi di Pengaturan Agen: dipakai backend bila kolom kota kosong. Dibaca supaya petunjuk di bawah kolom menyebutnya (UAT-040).
  const [savedLocation, setSavedLocation] = useState('')
  // Petunjuk backend untuk pencarian terakhir (hanya ada bila hasil sedikit). Dikosongkan tiap pencarian dimulai.
  const [hints, setHints] = useState<SearchHint[]>([])
  // STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
  // Kata kunci yang dipakai pencarian terakhir (query.keywords dari backend) dan asalnya. Dikosongkan tiap pencarian dimulai;
  // tetap null bila backend tidak mengirim `query` (jawaban lama, gagal, atau dibatalkan), sehingga barisnya tidak tampil.
  const [usedKeywords, setUsedKeywords] = useState<{ keywords: string; source: ScanKeywordsSource } | null>(null)
  // Ada kata kunci tersimpan di Pengaturan Agen: menentukan asal kata kunci bila kolom kata kunci kosong.
  const [savedKeywords, setSavedKeywords] = useState(false)

  useEffect(() => {
    let alive = true
    loadSearchReadiness().then((readiness) => {
      if (!alive) return
      setInputMissing(readiness.inputMissing)
      setSavedLocation(readiness.savedLocation)
      setSavedKeywords(readiness.savedKeywords)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (waitingSince === null) return
    setElapsed(0)
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - waitingSince) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [waitingSince])

  const addStage = useCallback((message: string, type: ScanStage['type'] = 'info') => {
    setStages((prev) => appendScanStage(prev, message, type))
  }, [])

  // Pencarian berakhir: baris kemajuan ("Menghubungi 9 situs...") dibuang, tersisa kalimat hasil dan galat per situs.
  const settleStage = useCallback((message: string, type: ScanStage['type']) => {
    setStages((prev) => settleScanStages(prev, message, type))
  }, [])

  const togglePlatform = (platformId: string) => {
    setSelectedPlatforms((prev) =>
      prev.includes(platformId) ? prev.filter((p) => p !== platformId) : [...prev, platformId]
    )
  }

  const cancelScan = () => {
    abortRef.current?.abort()
    abortRef.current = null
  }

  const startScan = async () => {
    if (selectedPlatforms.length === 0) {
      toast.error('Pilih minimal satu situs lowongan dulu.')
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setIsScanning(true)
    onScanningChange?.(true)
    setProgress(0)
    setStages([])
    setHints([])
    setUsedKeywords(null)

    try {
      // Stage 1: Initialize
      addStage(`Menghubungi ${selectedPlatforms.length} situs lowongan...`, 'info')
      setProgress(SCAN_PROGRESS_STARTED)

      // Stage 2: Search
      addStage('Mencari lowongan...', 'info')
      const kw = keywordsInput.trim()
      const loc = locationInput.trim()
      setWaitingSince(Date.now())
      let searched: Awaited<ReturnType<typeof searchJobs>>
      try {
        searched = await searchJobs(
          {
            platforms: selectedPlatforms,
            ...(kw ? { keywords: kw } : {}),
            ...(loc ? { location: loc } : {}),
          },
          { signal: controller.signal },
        )
      } finally {
        setWaitingSince(null)
      }
      if (searched.cancelled) {
        settleStage('Pencarian dibatalkan.', 'info')
        setProgress(finalScanProgress('cancelled'))
        return
      }
      const { groups: searchResults, jobs: orderedJobs, hints: searchHints, total, stats, failed } = searched
      setHints(searchHints)
      // STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
      // Asal dihitung dari isian saat pencarian dimulai (kw), bukan dari kolom sekarang, yang bisa diubah pengguna sesudahnya.
      setUsedKeywords(searched.query ? { keywords: searched.query.keywords, source: scanKeywordsSource(kw !== '', savedKeywords) } : null)
      // STATUS UAT-040: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/searchLocation.test.ts) | E2E BELUM
      // Lokasi ikut membatasi hasil (bawaan Indonesia dan remote), jadi hasil kosong menyebut cara melonggarkannya.
      // STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
      // Bila backend mengirim petunjuk, petunjuk itulah yang ditampilkan (kotak di bawah log); saran lokasi bawaan hanya cadangan.
      const locationTip = ' Coba pilih lebih banyak situs lowongan.' + (searchHints.length > 0 ? '' : noResultLocationTip(loc, savedLocation))

      setProgress(SCAN_PROGRESS_SEARCHED)

      // Ringkasan per sumber dari backend (jumlah lolos filter / error)
      const unresponsive = stats.filter((s) => s.errors.length > 0 && s.afterFilter === 0).map((s) => s.platform)
      if (unresponsive.length > 0) {
        addStage(`Situs yang tidak merespons: ${unresponsive.join(', ')}`, 'error')
      }

      if (failed) {
        // Penyebab sudah ditampilkan sebagai toast oleh useJobSearch; jangan menulis "tidak ada lowongan" untuk permintaan yang gagal.
        if (searched.code === 'keywords_required') setInputMissing(true)
        settleStage(searched.message ?? 'Pencarian gagal. Periksa koneksi lalu coba lagi.', 'error')
        setProgress(finalScanProgress('failed'))
        setIsScanning(false)
        return
      }

      if (total === 0) {
        settleStage('Pencarian selesai, tetapi tidak ada lowongan yang cocok.' + locationTip, 'error')
        // Bilah ikut penuh: pencarian sudah selesai. Dulu tertahan di 60% (UAT-059).
        setProgress(finalScanProgress('empty'))
        // STATUS UAT-039: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/jobsScanResultList.test.ts) | E2E BELUM
        // Daftar di bawah ikut dikosongkan: dulu kartu dari daftar sebelumnya tetap tampil (6 kartu lama pada pencarian "Backend").
        onComplete({ urls: [], total: 0, hints: searchHints })
        setIsScanning(false)
        return
      }

      // Stage 3: tahap yang benar-benar dikerjakan backend (job-aggregation.service.ts)
      addStage(`Menyaring lokasi dan menghapus duplikat dari ${searchResults.length} sumber...`, 'analysis')
      addStage('Mengurutkan berdasarkan kecocokan dengan kata kunci dan skill di profilmu...', 'analysis')
      setProgress(finalScanProgress('found'))
      settleStage(`Selesai. ${total} lowongan ditemukan dan diurutkan. Daftar di bawah kini hanya memuat hasil pencarian ini.`, 'success')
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
    } catch (error) {
      addStage('Terjadi kesalahan saat mencari lowongan.', 'error')
      setProgress(finalScanProgress('error'))
      toast.error(describeApiError(error, 'Pencarian lowongan gagal. Coba lagi.'))
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setIsScanning(false)
      onScanningChange?.(false)
    }
  }

  return (
    <div className="rounded-2xl border-2 border-[#999999] bg-white p-6 md:p-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Brain className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" />
            <h2 className="text-lg font-bold">Pencarian Lowongan</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            Cari lowongan dari Dealls dan papan karier perusahaan (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Breezy HR) sekaligus. Hasil diurutkan menurut kecocokan dengan skill di Profil Saya, jadi isi skill dulu supaya urutannya tepat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={startScan}
            disabled={isScanning || selectedPlatforms.length === 0}
            className="inline-flex items-center justify-center gap-2 min-h-11 px-6 rounded-xl bg-[#0A5BE0] text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isScanning || loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Radar className="h-4 w-4" aria-hidden="true" />
            )}
            {isScanning || loading ? 'Mencari lowongan...' : 'Cari Sekarang'}
          </Button>
          {isScanning && (
            <Button
              type="button"
              variant="outline"
              onClick={cancelScan}
              data-testid="cancel-scan-btn"
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-xl text-sm"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Batalkan
            </Button>
          )}
        </div>
      </div>

      {/* Input kata kunci & kota cepat (opsional, melengkapi Pengaturan Agen; 47.3 P3-01) */}
      <div className="mb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="scanner-keywords" className="block text-xs font-medium text-muted-foreground mb-1">
            Kata kunci cepat (opsional)
          </label>
          <input
            id="scanner-keywords"
            type="text"
            value={keywordsInput}
            onChange={(e) => setKeywordsInput(e.target.value)}
            maxLength={120}
            disabled={isScanning}
            placeholder="Mis. Frontend Developer, Data Analyst"
            className="w-full min-h-11 rounded-xl border border-black/15 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]"
          />
        </div>
        <div>
          <label htmlFor="scanner-location" className="block text-xs font-medium text-muted-foreground mb-1">
            {LOCATION_LABEL}
          </label>
          {/* STATUS UAT-040: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/searchLocation.test.ts) | E2E BELUM */}
          <input
            id="scanner-location"
            type="text"
            value={locationInput}
            onChange={(e) => setLocationInput(e.target.value)}
            maxLength={80}
            disabled={isScanning}
            placeholder={LOCATION_PLACEHOLDER}
            aria-describedby="scanner-location-hint"
            className="w-full min-h-11 rounded-xl border border-black/15 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]"
          />
          <p id="scanner-location-hint" data-testid="scanner-location-hint" className="mt-1 text-xs text-muted-foreground">
            {locationHint(savedLocation)}
          </p>
        </div>
      </div>

      {inputMissing && (
        <div role="status" data-testid="search-input-hint" className="mb-6 flex items-start gap-2.5 rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">{SEARCH_INPUT_HINT_TITLE}</p>
            <p className="mt-0.5">
              {SEARCH_INPUT_HINT_TEXT}{' '}
              <Link to="/automation-settings" className="font-semibold underline">{SEARCH_INPUT_HINT_SETTINGS_LINK}</Link>
              {' '}atau{' '}
              <Link to="/profile" className="font-semibold underline">{SEARCH_INPUT_HINT_PROFILE_LINK}</Link>
              , lalu cari lagi.
            </p>
          </div>
        </div>
      )}

      {/* Platform Selection */}
      <div className="mb-6">
        <p id="label-situs" className="text-sm font-medium mb-3">Pilih situs lowongan:</p>
        <div role="group" aria-labelledby="label-situs" className="space-y-3">
          {([
            { key: 'portal', title: 'Portal Karir' },
            { key: 'ats', title: 'Situs Karir Perusahaan (ATS)' },
          ] as const).map((group) => (
            <div key={group.key}>
              <p className="text-xs font-medium text-muted-foreground mb-1.5">{group.title}</p>
              <div className="flex flex-wrap gap-2">
                {PLATFORMS.filter((p) => (group.key === 'portal' ? PORTAL_IDS.has(p.id) : !PORTAL_IDS.has(p.id))).map((platform) => {
                  const hint = PLATFORM_HINTS[platform.id]
                  return (
                    <button
                      key={platform.id}
                      type="button"
                      onClick={() => togglePlatform(platform.id)}
                      disabled={isScanning}
                      aria-pressed={selectedPlatforms.includes(platform.id)}
                      title={hint}
                      className={`inline-flex min-h-11 items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition ${
                        selectedPlatforms.includes(platform.id)
                          ? 'bg-[#0A5BE0] text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      } disabled:opacity-50`}
                    >
                      <span aria-hidden="true">{platform.icon}</span>
                      <span>{platform.name}</span>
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
        <div className="space-y-4">
          {/* Progress bar */}
          <div
            role="progressbar"
            aria-label="Kemajuan pencarian"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden"
          >
            <div
              className="h-full bg-[#0A5BE0] rounded-full transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>

          {waitingSince !== null && (
            <p className="text-sm text-muted-foreground" data-testid="scan-elapsed">
              Sudah berjalan {elapsed} detik. {selectedPlatforms.length} situs dicari bersamaan, dan jumlah lowongan per
              situs tampil sesudah semua situs menjawab. Situs yang lambat bisa membuat pencarian lebih dari satu menit.
            </p>
          )}

          {/* Platform scanning status */}
          <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
            {PLATFORMS.map((platform) => {
              const isSelected = selectedPlatforms.includes(platform.id)
              const platformResult = results.find((r) => r.platform === platform.id)
              
              return (
                <div
                  key={platform.name}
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
                  <div className="text-2xl mb-1" aria-hidden="true">{platform.icon}</div>
                  <div className="text-xs font-medium truncate">{platform.name}</div>
                  {platformResult && (
                    <div className="text-xs text-[#0A5BE0] font-bold mt-1">
                      +{platformResult.jobs.length}
                    </div>
                  )}
                  {isScanning && !platformResult && isSelected && (
                    <Loader2 className="h-3 w-3 animate-spin mx-auto mt-1 text-[#0A5BE0]" aria-label="Sedang dicari" />
                  )}
                </div>
              )
            })}
          </div>

          {/* Scan stages log */}
          <div role="status" aria-live="polite" className="rounded-xl bg-[#F5F5F5] p-4 min-h-36 max-h-64 overflow-y-auto">
            <div className="space-y-2">
              {stages.map((stage, i) => (
                <div
                  key={i}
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
                  {stage.message}
                </div>
              ))}
            </div>
          </div>

          {/* STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah */}
          {/* Kata kunci yang dipakai pencarian ini. Teks polos (React meloloskan karakter khusus). Saran mengisi kolom hanya bila bukan ketikan pengguna. */}
          {!isScanning && usedKeywords && (
            <div className="space-y-0.5 text-sm text-[#333333]">
              <p data-testid="scan-keywords" className="break-words">
                {scanKeywordsLine(usedKeywords.source, usedKeywords.keywords)}
              </p>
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
            <div role="status" data-testid="search-hints" className="flex items-start gap-2.5 rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1.5">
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

      {totalJobs > 0 && !isScanning && !loading && (
        <div className="flex items-center justify-center gap-2 py-4 text-[#0A5BE0] font-semibold">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          <span>{totalJobs} lowongan ditemukan.</span>
        </div>
      )}
    </div>
  )
}
