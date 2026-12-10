/*
 * AutomationStatusCard.tsx - kartu ringkasan "Automation Status": jumlah persetujuan menunggu, kuota harian, dan tombol pintas.
 *
 * PERAN
 * Satu kartu kecil berisi: lencana "Active", jumlah persetujuan yang menunggu (tautan ke /approvals), bilah pemakaian kuota harian,
 * daftar platform "Connected Platforms", serta tombol Configure dan Review. Datanya dibaca dari dua hook lalu digambar.
 *
 * PENTING UNTUK SIDANG
 * - Saat file ini dibaca, tidak ada route atau komponen lain yang mengimpor AutomationStatusCard (pencarian di src/ hanya menemukan
 *   sebutan di komentar src/hooks/useAutomation.ts dan src/routes/automation-settings.tsx). Jadi kartu ini belum tampil di aplikasi.
 * - Lencana "Active" dan daftar "Connected Platforms" (LinkedIn, Greenhouse, Lever, Workable) adalah teks TETAP, bukan hasil pembacaan data.
 *   Bila kartu ini dipasang, teks itu tidak mencerminkan keadaan nyata. Perlu diingat juga: melamar di LinkedIn di Applify tetap manual.
 * - Teks tampilan berbahasa Inggris, berbeda dari komponen lain.
 * Semua ini hanya dicatat; kodenya tidak diubah.
 *
 * ANALOGI LARAVEL
 * Mirip widget dashboard Blade yang menerima dua variabel (`$pending`, `$limits`) dari controller, tetapi pengambilan datanya dilakukan
 * di browser lewat hook yang memanggil endpoint backend Fastify.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: belum ada.
 * - Memanggil: useApprovalQueue (GET /api/approvals/pending) dan useRateLimits (GET /api/rate-limits/status) di src/hooks/useAutomation.ts.
 * - Hanya membaca; tidak menyetujui atau mengirim apa pun.
 *
 * DAFTAR ISI FILE
 * - AutomationStatusCard : satu-satunya komponen (named export).
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - Hook buatan proyek = fungsi use... yang membungkus state + pemanggilan API.
 * - useEffect dengan `[]` = jalan sekali saat komponen terpasang.
 * - Render bersyarat: `a ? <X/> : <Y/>` dan `kondisi && <X/>` (padanan @if di Blade).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apakah angka kuota harian di sini selalu benar?"
 *    Jawab: tidak selalu. `quota.daily_remaining || dailyLimit` memakai `||` sehingga sisa kuota 0 ikut dianggap kosong dan diganti batas harian
 *    (10), jadi saat kuota habis tampil "10 applications remaining". `??` akan menanganinya dengan benar.
 * 2. "Kenapa useEffect tanpa dependensi loadPending/loadLimits?"
 *    Jawab: kedua fungsi dibuat ulang tiap render oleh hook, jadi memasukkannya akan memicu efek tiap render. Array kosong membuat pemuatan hanya sekali.
 */

// useEffect = hook React untuk kode yang jalan sesudah tampil (di sini memuat data sekali saat terpasang).
import { useEffect } from 'react'
// Dua hook buatan proyek (src/hooks/useAutomation.ts). useApprovalQueue memberi {pending, loading, loadPending}; useRateLimits memberi {limits, loading, loadLimits}.
// Keduanya membungkus panggilan HTTP ke backend Fastify dan menyimpan hasilnya di state.
import { useApprovalQueue, useRateLimits } from '@/hooks/useAutomation'
// Card, CardHeader, CardTitle, CardContent = komponen kotak kartu shadcn/ui (hanya pembungkus gaya).
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
// Badge = lencana kecil; `variant` memilih gaya.
import { Badge } from '@/components/ui/badge'
// Button = tombol bergaya shadcn/ui; `variant` dan `size` memilih tampilan.
import { Button } from '@/components/ui/button'
// Progress = bilah kemajuan; `value` 0 sampai 100.
import { Progress } from '@/components/ui/progress'
// lucide-react = pustaka ikon SVG (tiap nama = satu komponen ikon).
import {
  Bot, // ikon robot
  Clock, // ikon jam
  CheckCircle, // ikon centang
  AlertCircle, // ikon peringatan
  Zap, // ikon petir
  ShieldCheck, // ikon perisai
  TrendingUp, // ikon tren naik
  Loader2, // ikon spinner
// Akhir impor ikon dari lucide-react.
} from 'lucide-react'
// Link (TanStack Router) = tautan yang berpindah halaman tanpa memuat ulang browser.
import { Link } from '@tanstack/react-router'

/**
 * Kartu ringkasan status otomasi (komponen utama).
 *
 * @returns <Card> berisi baris persetujuan menunggu, kuota harian, daftar platform, dan dua tombol pintas.
 *
 * Langkah kerja:
 * 1. Ambil `pending` (daftar persetujuan menunggu) dan `limits` (status batas) dari hook; panggil loadPending() dan loadLimits() sekali saat terpasang.
 * 2. Hitung angka kuota dari `limits.quota` (batas 10 bila kosong, terpakai 0, sisa).
 * 3. Gambar kartu: lencana persetujuan menunggu (spinner saat loading), kuota (terpakai/batas + bilah), platform (teks tetap), tombol.
 * Kasus tepi: sebelum data tiba `limits` null -> `limits?.quota || {}` memberi objek kosong, angka memakai nilai bawaan.
 * Efek samping: dua panggilan GET ke backend. Tidak menulis data.
 * Kalau diubah: memindahkan loadPending/loadLimits keluar dari useEffect membuat pemanggilan terjadi tiap render (perulangan tak berujung).
 */
export function AutomationStatusCard() {
  // Destructuring dengan alias: `loading: approvalsLoading` mengambil properti `loading` tetapi menamainya approvalsLoading, supaya tidak bentrok dengan `loading` dari hook kedua.
  const { pending, loading: approvalsLoading, loadPending } = useApprovalQueue()
  const { limits, loading: limitsLoading, loadLimits } = useRateLimits() // kuota harian dari hook useRateLimits (src/hooks/useAutomation.ts)

  // Dependensi `[]` = jalan sekali saat komponen terpasang; memanggil dua fungsi pemuat (tanpa await, hasilnya masuk ke state hook masing-masing).
  useEffect(() => {
    loadPending() // muat persetujuan yang menunggu dari backend
    loadLimits() // muat batas kuota harian dari backend
  // Array dependensi kosong: efek jalan sekali saat komponen muncul.
  }, [])

  // `limits?.quota` = optional chaining (aman bila limits masih null). Tiga baris berikutnya memakai `||` untuk nilai bawaan: batas harian 10, terpakai 0, sisa = batas.
  // Waspada: `||` menganggap 0 sebagai kosong (lihat pertanyaan penguji nomor 1 di header).
  const quota = limits?.quota || {}
  const dailyLimit = quota.daily_limit || 10 // batas harian; 10 bila tidak ada data
  const dailyUsed = quota.daily_used || 0 // terpakai hari ini; 0 bila tidak ada data
  const dailyRemaining = quota.daily_remaining || dailyLimit // sisa hari ini; sama dengan batas bila tidak ada data

  // Peta JSX (<Card>): (1) header dengan ikon Bot, judul "Automation Status", dan lencana "Active" (teks tetap);
  // (2) baris "Pending Approvals": lencana berisi jumlah (atau spinner saat loading) yang menjadi tautan ke /approvals;
  // (3) kuota harian: label, angka `${dailyUsed}/${dailyLimit}` (template literal = string dengan sisipan), <Progress> berisi persentase (0 saat loading), dan teks sisa;
  // (4) "Connected Platforms": empat lencana teks tetap;
  // (5) dua tombol dalam <Link>: Configure ke /automation-settings, Review (n) ke /approvals (tombol berwarna biru bila ada yang menunggu).
  return (
    // Kartu pembungkus (komponen UI).
    <Card>
      {/* Kepala kartu: judul dan lencana Active. */}
      <CardHeader>
        {/* Baris judul dan lencana. */}
        <div className="flex items-center justify-between">
          {/* Ikon robot dan judul. */}
          <div className="flex items-center gap-2">
            {/* Ikon robot. */}
            <Bot className="h-5 w-5 text-[#0A5BE0]" />
            {/* Judul kartu. */}
            <CardTitle className="text-base">Automation Status</CardTitle>
          </div>
          {/* Lencana "Active" tetap (tidak membaca status sungguhan). */}
          <Badge variant="default" className="bg-green-100 text-green-800 hover:bg-green-100">
            {/* Teks lencana (bahasa Inggris, belum diterjemahkan). */}
            Active
          </Badge>
        </div>
      </CardHeader>
      {/* Isi kartu. */}
      <CardContent className="space-y-4">
        {/* Pending Approvals */}
        <div className="flex items-center justify-between">
          {/* Kiri: ikon dan tulisan Pending Approvals. */}
          <div className="flex items-center gap-2">
            {/* Ikon perisai. */}
            <ShieldCheck className="h-4 w-4 text-yellow-600" />
            {/* Tulisan. */}
            <span className="text-sm">Pending Approvals</span>
          </div>
          {/* Tautan ke halaman Persetujuan. */}
          <Link to="/approvals">
            {/* Lencana jumlah persetujuan menunggu; spinner saat memuat. */}
            <Badge variant={pending.length > 0 ? 'default' : 'secondary'}>
              {/* Spinner bila memuat, selain itu jumlahnya. */}
              {approvalsLoading ? (
                // Saat memuat: ikon berputar.
                <Loader2 className="h-3 w-3 animate-spin" />
              // Kalau tidak memuat:
              ) : (
                // tampilkan jumlah persetujuan menunggu.
                pending.length
              )}
            </Badge>
          </Link>
        </div>

        {/* Daily Quota */}
        <div>
          {/* Baris judul kuota harian dan angka. */}
          <div className="flex justify-between text-sm mb-1">
            {/* Ikon petir dan judul. */}
            <span className="flex items-center gap-2">
              {/* Ikon petir. */}
              <Zap className="h-4 w-4 text-blue-500" />
              {/* Label: Daily Applications. */}
              Daily Applications
            </span>
            {/* Angka terpakai per batas. */}
            <span className="font-medium">
              {/* Spinner bila memuat, selain itu angka. */}
              {limitsLoading ? (
                // Saat memuat: ikon berputar.
                <Loader2 className="h-3 w-3 animate-spin inline" />
              // Kalau tidak memuat:
              ) : (
                // tampilkan terpakai per batas harian.
                `${dailyUsed}/${dailyLimit}`
              )}
            </span>
          </div>
          {/* Bilah kemajuan: persen terpakai dari batas harian (0 saat memuat). */}
          <Progress
            // Persentase terpakai (0 saat memuat); komponen Progress menggambar bilah.
            value={limitsLoading ? 0 : ((dailyUsed / dailyLimit) * 100)}
            // Tinggi bilah.
            className="h-1.5"
          />
          {/* Sisa lamaran hari ini. */}
          <p className="text-xs text-gray-500 mt-1">
            {/* Angka sisa. */}
            {dailyRemaining} applications remaining today
          </p>
        </div>

        {/* Platform Status */}
        <div className="border-t pt-3">
          {/* Judul daftar platform. */}
          <p className="text-sm font-medium mb-2">Connected Platforms:</p>
          {/* Daftar lencana platform. */}
          <div className="flex flex-wrap gap-2">
            {/* Lencana LinkedIn (daftar tetap, bukan status sungguhan). */}
            <Badge variant="outline" className="text-xs bg-green-50">
              {/* Ikon centang. */}
              <CheckCircle className="h-3 w-3 mr-1 text-green-500" />
              {/* Nama platform: LinkedIn. */}
              LinkedIn
            </Badge>
            {/* Lencana Greenhouse. */}
            <Badge variant="outline" className="text-xs bg-green-50">
              {/* Ikon centang. */}
              <CheckCircle className="h-3 w-3 mr-1 text-green-500" />
              {/* Nama platform: Greenhouse. */}
              Greenhouse
            </Badge>
            {/* Lencana Lever. */}
            <Badge variant="outline" className="text-xs bg-green-50">
              {/* Ikon centang. */}
              <CheckCircle className="h-3 w-3 mr-1 text-green-500" />
              {/* Nama platform: Lever. */}
              Lever
            </Badge>
            {/* Lencana Workable. */}
            <Badge variant="outline" className="text-xs bg-green-50">
              {/* Ikon centang. */}
              <CheckCircle className="h-3 w-3 mr-1 text-green-500" />
              {/* Nama platform: Workable. */}
              Workable
            </Badge>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="flex gap-2 pt-2">
          {/* Tautan ke pengaturan otomasi. */}
          <Link to="/automation-settings" className="flex-1">
            {/* Tombol Configure. */}
            <Button variant="outline" size="sm" className="w-full text-xs">
              {/* Teks tombol Configure. */}
              Configure
            </Button>
          </Link>
          {/* Tautan ke halaman Persetujuan. */}
          <Link to="/approvals" className="flex-1">
            {/* Tombol Review dengan jumlah persetujuan; biru bila ada yang menunggu. */}
            <Button
              // Tombol berwarna utama bila ada persetujuan menunggu.
              variant={pending.length > 0 ? 'default' : 'outline'}
              // Ukuran kecil.
              size="sm"
              // Kelas tampilan; biru bila ada yang menunggu.
              className={`w-full text-xs ${pending.length > 0 ? 'bg-[#0A5BE0]' : ''}`}
            >
              {/* Teks tombol dengan jumlah persetujuan menunggu. */}
              Review ({pending.length})
            </Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
