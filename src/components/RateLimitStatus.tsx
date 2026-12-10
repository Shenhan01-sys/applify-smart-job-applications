/*
 * RateLimitStatus.tsx - kartu "Daily Quota": pemakaian kuota lamaran harian dan batas permintaan per situs.
 *
 * PERAN
 * Memuat status batas dari backend, lalu menampilkan lencana Active/Exhausted, bilah kemajuan "Applications Today", jumlah sisa,
 * dan (bila ada) batas per platform. Teks tampilan di file ini berbahasa Inggris, berbeda dari komponen lain di aplikasi.
 *
 * PENTING UNTUK SIDANG: saat file ini dibaca, tidak ada route atau komponen lain yang mengimpor RateLimitStatus (pencarian di
 * src/ hanya menemukan sebutan di komentar src/hooks/useAutomation.ts). Jadi komponen ini belum tampil di aplikasi; ia kemungkinan
 * sisa dari tahap awal pengembangan dashboard otomasi (alasan pastinya tidak tercatat di kode).
 *
 * ANALOGI LARAVEL
 * Mirip partial Blade `partials/quota.blade.php` yang menerima `$limits` dari endpoint `GET /api/rate-limits/status`, tetapi pengambilan
 * datanya dilakukan di browser oleh hook `useRateLimits`.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: belum ada (lihat catatan di atas).
 * - Memanggil: hook useRateLimits (src/hooks/useAutomation.ts) -> automationApi.getRateLimitStatus -> backend Fastify GET /api/rate-limits/status.
 * - Hanya membaca; tidak mengubah kuota.
 *
 * DAFTAR ISI FILE
 * - RateLimitStatus : satu-satunya komponen (named export).
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - Hook buatan proyek (`useRateLimits`) = fungsi berawalan use yang membungkus state + pemanggilan API; mengembalikan {limits, loading, loadLimits}.
 * - useEffect = kode sesudah tampil; array dependensi `[]` berarti hanya sekali saat komponen terpasang.
 * - Early return = fungsi komponen berhenti dan mengembalikan tampilan berbeda (skeleton saat loading, pesan saat data kosong).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa sisa kuota bisa salah saat kuota habis?"
 *    Jawab: `quota.daily_remaining || dailyLimit` memakai operator `||`, yang menganggap angka 0 sebagai "kosong". Bila sisa kuota 0, hasilnya
 *    jatuh ke dailyLimit (10), sehingga tampil "10 remaining" dan lencana tetap Active, bukan Exhausted. Operator `??` akan memperlakukan 0 dengan benar.
 *    (Hanya dicatat; kodenya tidak diubah.)
 * 2. "Kapan data dimuat?"
 *    Jawab: sekali saat komponen terpasang; tidak ada polling. Hook sengaja tidak memuat otomatis, komponenlah yang memanggil loadLimits().
 */

// useEffect = hook React untuk kode yang jalan sesudah tampil; dipakai untuk memuat data satu kali saat komponen terpasang.
import { useEffect } from 'react'
// useRateLimits = hook buatan proyek (src/hooks/useAutomation.ts): mengembalikan {limits, loading, loadLimits}; `limits` bertipe any karena bentuknya mengikuti jawaban server.
import { useRateLimits } from '@/hooks/useAutomation'
// Card, CardHeader, CardTitle, CardContent = komponen kotak kartu dari shadcn/ui (src/components/ui/card.tsx); hanya pembungkus gaya.
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
// Progress = bilah kemajuan shadcn/ui; `value` 0 sampai 100 menentukan panjang isian.
import { Progress } from '@/components/ui/progress'
// Badge = lencana kecil shadcn/ui; `variant` memilih gaya (default/destructive/dll.).
import { Badge } from '@/components/ui/badge'
// lucide-react = pustaka ikon SVG (komponen tiap ikon).
import { AlertCircle, CheckCircle, Clock } from 'lucide-react'

/**
 * Kartu status kuota harian dan batas per situs (komponen utama).
 *
 * @returns skeleton abu berdenyut saat loading; kartu "Rate limit data unavailable" bila `limits` kosong; selain itu kartu kuota lengkap.
 *
 * Langkah kerja:
 * 1. Ambil {limits, loading, loadLimits} dari hook; panggil loadLimits() sekali saat terpasang.
 * 2. Early return: loading -> skeleton; `!limits` -> pesan tidak tersedia (termasuk bila pemuatan gagal, karena hook hanya mencatat galat di konsol).
 * 3. Hitung angka dari `limits.quota`: batas harian (bawaan 10), terpakai (bawaan 0), sisa, dan persentase terpakai.
 * 4. Gambar lencana, bilah, sisa, jam reset, dan daftar batas per platform bila `limits.platforms` ada.
 *
 * Kasus tepi: `dailyLimit` tidak boleh 0 karena jadi pembagi; nilai 0 dari server diganti 10 oleh `|| 10`. Lihat catatan `||` vs `??` di header untuk sisa kuota.
 * Efek samping: satu panggilan GET ke backend lewat hook. Tidak menulis data.
 * Kalau diubah: mengganti `|| 10` dengan nilai lain mengubah batas harian bawaan yang ditampilkan bila server tidak mengirim angkanya (batas sebenarnya dikuasai backend, bukan komponen ini).
 */
export function RateLimitStatus() {
  // Destructuring objek: ambil tiga properti hasil hook. Nama `loading` dan `loadLimits` sama dengan di hook.
  const { limits, loading, loadLimits } = useRateLimits()

  // Array dependensi kosong `[]` = jalan sekali saat komponen terpasang (padanan "on page load"). loadLimits tidak dimasukkan ke dependensi karena fungsi itu dibuat ulang tiap render; efek ini memang sengaja hanya sekali.
  useEffect(() => {
    loadLimits() // muat batas kuota dari backend
  }, []) // dependency [] = sekali saat komponen muncul

  // Early return pertama: saat sedang memuat, kembalikan skeleton (kotak abu `animate-pulse`) supaya tata letak tidak melompat.
  if (loading) {
    return ( // keadaan memuat: kerangka abu berdenyut
      // Kartu.
      <Card>
        {/* Isi kerangka. */}
        <CardContent className="py-6">
          {/* Wadah animasi denyut. */}
          <div className="animate-pulse space-y-3">
            {/* Garis judul palsu. */}
            <div className="h-4 bg-gray-200 rounded w-1/3" />
            {/* Garis isi palsu. */}
            <div className="h-8 bg-gray-200 rounded" />
          </div>
        </CardContent>
      </Card>
    )
  }

  // Early return kedua: tidak ada data (gagal dimuat atau belum dimuat) -> pesan "Rate limit data unavailable".
  if (!limits) {
    return ( // data tidak ada: tampilkan pesan
      // Kartu.
      <Card>
        {/* Isi kartu pesan. */}
        <CardContent className="py-6 text-center text-gray-500">
          {/* Ikon peringatan. */}
          <AlertCircle className="h-8 w-8 mx-auto mb-2" />
          {/* Pesan data tidak tersedia. */}
          <p>Rate limit data unavailable</p>
        </CardContent>
      </Card>
    )
  }

  // `limits.quota || {}` = bila quota tidak ada, pakai objek kosong supaya akses properti di bawah tidak error. Tiga baris berikutnya memakai `||` untuk nilai bawaan:
  // batas harian 10, terpakai 0, sisa = batas harian. Waspada: `||` memperlakukan 0 sebagai kosong (lihat pertanyaan penguji nomor 1 di header).
  const quota = limits.quota || {}
  const dailyLimit = quota.daily_limit || 10 // batas harian; 10 bila tidak ada data
  const dailyUsed = quota.daily_used || 0 // terpakai hari ini
  const dailyRemaining = quota.daily_remaining || dailyLimit // sisa hari ini
  // Persentase terpakai untuk bilah kemajuan: terpakai / batas * 100.
  const percentage = ((dailyUsed / dailyLimit) * 100)

  // Peta JSX kartu utama: header "Daily Quota" + lencana (Active bila sisa > 0, selain itu Exhausted); bilah kemajuan dengan label "Applications Today" dan angka terpakai/batas;
  // dua kolom ikon (jumlah sisa dan "Resets at midnight", teks tetap, tidak dihitung dari data); lalu bagian "Platform Limits" bila `limits.platforms` ada: `Object.entries(...)`
  // mengubah objek {nama: data} menjadi array pasangan [nama, data] untuk di-`.map`, tiap baris menampilkan sisa/batas "req/hr". `data?.remaining || 0` = optional chaining dengan nilai bawaan 0.
  return (
    // Kartu.
    <Card>
      {/* Kepala kartu. */}
      <CardHeader>
        {/* Baris judul dan lencana. */}
        <div className="flex items-center justify-between">
          {/* Judul Daily Quota. */}
          <CardTitle className="text-base">Daily Quota</CardTitle>
          {/* Lencana: Active bila masih ada sisa, Exhausted bila habis. */}
          <Badge variant={dailyRemaining > 0 ? 'default' : 'destructive'}>
            {/* Teks lencana sesuai sisa. */}
            {dailyRemaining > 0 ? 'Active' : 'Exhausted'}
          </Badge>
        </div>
      </CardHeader>
      {/* Isi kartu. */}
      <CardContent className="space-y-4">
        {/* Blok bilah kemajuan. */}
        <div>
          {/* Baris keterangan dan angka. */}
          <div className="flex justify-between text-sm mb-2">
            {/* Keterangan. */}
            <span className="text-gray-600">Applications Today</span>
            {/* Angka terpakai per batas. */}
            <span className="font-medium">
              {/* Teks angka. */}
              {dailyUsed} / {dailyLimit}
            </span>
          </div>
          {/* Bilah kemajuan persen terpakai. */}
          <Progress value={percentage} className="h-2" />
        </div>

        {/* Dua kolom: sisa dan reset. */}
        <div className="grid grid-cols-2 gap-4 text-sm">
          {/* Kolom sisa. */}
          <div className="flex items-center gap-2">
            {/* Ikon centang. */}
            <CheckCircle className="h-4 w-4 text-green-500" />
            {/* Teks sisa. */}
            <span>{dailyRemaining} remaining</span>
          </div>
          {/* Kolom reset. */}
          <div className="flex items-center gap-2">
            {/* Ikon jam. */}
            <Clock className="h-4 w-4 text-blue-500" />
            {/* Teks reset tengah malam. */}
            <span>Resets at midnight</span>
          </div>
        </div>

        {/* Batas per platform, hanya bila ada. */}
        {limits.platforms && (
          // Wadah (kelas Tailwind).
          <div className="border-t pt-3">
            {/* Judul bagian. */}
            <p className="text-sm font-medium mb-2">Platform Limits:</p>
            {/* Daftar platform. */}
            <div className="space-y-1">
              {/* Satu baris per platform dari objek limits.platforms. */}
              {Object.entries(limits.platforms).map(([platform, data]: [string, any]) => (
                // Wadah (key unik untuk React; kelas Tailwind).
                <div key={platform} className="flex justify-between text-xs">
                  {/* Nama platform. */}
                  <span className="capitalize text-gray-600">{platform}</span>
                  {/* Sisa per batas permintaan per jam. */}
                  <span className="font-mono">
                    {/* Sisa per batas per jam untuk platform ini. */}
                    {data?.remaining || 0} / {data?.limit || 0} req/hr
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
