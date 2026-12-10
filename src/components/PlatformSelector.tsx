/*
 * =====================================================================================================
 * PlatformSelector.tsx : kartu pilihan platform lowongan (daftar kotak centang)
 * =====================================================================================================
 *
 * PERAN FILE
 * Komponen terkendali (controlled component): memuat daftar platform lowongan dari backend lalu menampilkan kotak centang per
 * platform dengan lencana tipe dan lencana "Maintenance" untuk platform yang tidak aktif. Pilihan disimpan oleh INDUK lewat
 * props `selected` (daftar nama platform) dan `onChange` (fungsi yang dipanggil dengan daftar baru).
 *
 * POSISI DI ALUR APPLIFY
 *   - Pemanggil: tidak ditemukan. Pencarian `PlatformSelector` di src/ dan tests/ hanya menemukan definisi di file ini, jadi komponen ini
 *     tampaknya tidak dipakai saat ini (kode cadangan; alasan pastinya tidak tercatat di kode).
 *   - Memanggil: automationApi.getPlatforms (src/services/automationApi.ts, GET /api/platforms ke backend Fastify) dan komponen UI
 *     bawaan shadcn/ui di src/components/ui (Card, Badge, Checkbox, Label).
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-platform-selector :selected="$selected" />` berisi @foreach($platforms as $p) kotak centang. Karena
 * "controlled", komponen tidak menyimpan pilihan sendiri: ia hanya melapor ke induk (seperti event Livewire `$emit('changed')`).
 *
 * KONSEP REACT DI FILE INI
 *   - Komponen = fungsi yang mengembalikan JSX; props = argumen dari induk (selected, onChange).
 *   - useState = variabel yang bila diubah lewat setter membuat komponen dirender ulang (platforms, loading).
 *   - useEffect = kode yang jalan sesudah tampil; dengan `[]` hanya sekali saat pertama tampil.
 *   - render ulang = fungsi komponen dipanggil lagi dengan state/props baru.
 *
 * DAFTAR ISI
 *   - Platform, PlatformSelectorProps : tipe data.
 *   - PlatformSelector (export bernama) : komponen; berisi loadPlatforms dan togglePlatform.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa loadPlatforms dipanggil di useEffect padahal didefinisikan di bawahnya?
 *   J: Efek dijalankan SESUDAH fungsi komponen selesai dieksekusi, saat itu `const loadPlatforms` sudah terisi. Pemanggilan langsung di badan
 *      komponen akan error karena variabel itu belum didefinisikan pada saat dipanggil.
 *   T: Apa yang terjadi bila backend gagal?
 *   J: Galat ditangkap di catch (hanya dicatat ke konsol), `loading` dimatikan di finally, dan daftar tetap kosong.
 *   T: Mengapa selected.filter(...) atau [...selected, nama], bukan selected.push(nama)?
 *   J: State/props React tidak boleh diubah langsung (immutability); harus dibuat array baru agar React mendeteksi perubahan dan merender ulang.
 */

// Hook React: useState = menyimpan state; useEffect = menjalankan kode sesudah tampil.
import { useState, useEffect } from 'react'
// Klien HTTP ke backend Fastify; di sini dipakai getPlatforms().
import { automationApi } from '@/services/automationApi'
// Komponen UI shadcn/ui (kumpulan komponen siap pakai berbasis Radix + Tailwind yang disalin ke src/components/ui): kartu.
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
// Lencana kecil (label tipe platform atau Maintenance).
import { Badge } from '@/components/ui/badge'
// Kotak centang aksesibel dari shadcn/ui.
import { Checkbox } from '@/components/ui/checkbox'
// Label form yang terhubung ke kotak centang lewat htmlFor.
import { Label } from '@/components/ui/label'
// lucide-react = pustaka ikon SVG berbentuk komponen React: bola dunia dan spinner.
import { Globe, Loader2 } from 'lucide-react'

// Bentuk satu platform dari backend: name = kunci unik, display_name = nama tampilan, type = jenis, is_active = aktif/maintenance, rate_limit = batas permintaan.
interface Platform {
  name: string // kunci unik platform (mis. nama internal); dipakai sebagai key React dan nilai yang disimpan di selected
  display_name: string // nama untuk tampilan; bila kosong dipakai name
  type: string // jenis platform (label kecil di kanan)
  is_active: boolean // false berarti platform sedang maintenance
  rate_limit: number // batas permintaan per platform dari backend (tidak ditampilkan di komponen ini)
}

// Props: selected = daftar nama platform terpilih (dimiliki induk); onChange = fungsi yang menerima daftar baru.
interface PlatformSelectorProps {
  selected: string[] // daftar nama platform terpilih; dimiliki induk (komponen terkontrol), komponen ini tidak menyimpannya sendiri
  onChange: (platforms: string[]) => void // fungsi dari induk yang menerima daftar baru; induk menyimpan hasilnya
}

// Nilai kembali: kartu spinner saat loading, selain itu kartu berisi satu baris per platform. Efek samping: memanggil backend sekali saat tampil.
// Kalau diubah: menghapus `[]` dari useEffect membuat daftar dimuat ulang tiap render (lalu loop render tanpa henti karena setLoading memicu render).
export function PlatformSelector({ selected, onChange }: PlatformSelectorProps) {
  // platforms = daftar platform dari backend (awal kosong); loading = true sampai pemuatan selesai. Generics `<Platform[]>` = tipe isi state.
  const [platforms, setPlatforms] = useState<Platform[]>([])
  const [loading, setLoading] = useState(true) // true sampai pemuatan selesai

  // Efek sekali saat pertama tampil (dependensi `[]`): memuat daftar platform.
  useEffect(() => {
    loadPlatforms() // mulai muat; dependensi [] di bawah membuat ini jalan sekali saja
  // Dependensi efek []: efek dijalankan ulang bila nilainya berubah.
  }, [])

  // loadPlatforms: (1) loading true; (2) `await automationApi.getPlatforms()`; (3) `(data || [])` memakai array kosong bila data kosong, lalu
  // `as unknown as Platform[]` = pemaksaan tipe dua tahap (jawaban API dianggap Platform[]); (4) catch: hanya dicatat; (5) finally: loading false.
  const loadPlatforms = async () => {
    try { // try/catch/finally karena getPlatforms memanggil jaringan
      setLoading(true) // tampilkan spinner (juga saat dimuat ulang)
      const data = await automationApi.getPlatforms() // GET daftar platform dari backend; pada produksi ini memanggil API yang mengembalikan array platform
      setPlatforms((data || []) as unknown as Platform[]) // (data || []) memakai array kosong bila respons kosong; as unknown as Platform[] memaksa tipe karena tipe kembalian API tidak persis sama dengan Platform
    } catch (error) { // galat jaringan atau server
      console.error('Failed to load platforms') // hanya dicatat di konsol; pengguna melihat daftar kosong (tidak ada pesan galat di layar)
    } finally { // finally jalan pada sukses maupun galat
      setLoading(false) // matikan spinner
    }
  }

  // togglePlatform: bila nama sudah terpilih, kirim daftar tanpa nama itu (filter); kalau belum, kirim daftar baru dengan nama itu di akhir
  // (spread `[...selected, nama]`). Induk menyimpan hasilnya lewat onChange.
  const togglePlatform = (platformName: string) => {
    if (selected.includes(platformName)) { // sudah terpilih: klik berarti membatalkan pilihan
      onChange(selected.filter((p) => p !== platformName)) // kirim array baru tanpa nama itu (filter membuat array baru; state tidak boleh diubah langsung)
    } else { // belum terpilih: klik berarti memilih
      onChange([...selected, platformName]) // kirim array baru dengan nama itu di akhir (spread, bukan push)
    }
  }

  // Selama memuat: tampilkan kartu berisi spinner saja (early return).
  if (loading) {
    // Mulai mengembalikan tampilan (JSX).
    return (
      // Kartu.
      <Card>
        {/* Kartu berisi spinner di tengah. */}
        <CardContent className="py-6 flex justify-center">
          {/* Spinner berputar saat memuat. */}
          <Loader2 className="h-6 w-6 animate-spin text-[#0A5BE0]" />
        </CardContent>
      </Card>
    )
  }

  // Struktur JSX di bawah: <Card> > header "Job Platforms" dengan ikon > isi: satu baris per platform (`platforms.map`, key = platform.name) berisi
  // Checkbox (centang = ada di `selected`; klik memanggil togglePlatform) + Label, lalu Badge tipe, dan Badge "Maintenance" bila !is_active.
  // `htmlFor` pada Label cocok dengan `id` Checkbox (template string `platform-${platform.name}`) agar klik label ikut mencentang.
  return (
    // Kartu.
    <Card>
      {/* Kepala kartu: ikon dan judul. */}
      <CardHeader>
        {/* Baris ikon dan judul. */}
        <div className="flex items-center gap-2">
          {/* Ikon bola dunia dekoratif. */}
          <Globe className="h-5 w-5 text-[#0A5BE0]" />
          {/* Judul kartu. */}
          <CardTitle className="text-base">Job Platforms</CardTitle>
        </div>
      </CardHeader>
      {/* Isi kartu: satu baris per platform. */}
      <CardContent>
        {/* Pembungkus daftar dengan jarak antarbaris. */}
        <div className="space-y-3">
          {/* map = perulangan (setara @foreach): satu baris per platform; key harus unik. */}
          {platforms.map((platform) => (
            // Wadah (key unik untuk React; kelas Tailwind).
            <div key={platform.name} className="flex items-center justify-between">
              {/* Kolom kiri: kotak centang dan namanya. */}
              <div className="flex items-center space-x-3">
                {/* Kotak centang terkontrol: checked bila nama ada di selected; klik memanggil togglePlatform. id harus sama dengan htmlFor label. */}
                <Checkbox
                  // ID elemen (dipakai label atau aria).
                  id={`platform-${platform.name}`}
                  // Status centang: selected.includes(platform.name).
                  checked={selected.includes(platform.name)}
                  // Saat centang berubah: () => togglePlatform(platform.name).
                  onCheckedChange={() => togglePlatform(platform.name)}
                />
                {/* Label yang terhubung lewat htmlFor, sehingga klik label ikut mencentang kotak. */}
                <Label
                  // Menghubungkan label ke input berdasarkan id.
                  htmlFor={`platform-${platform.name}`}
                  // Kelas tampilan (Tailwind CSS).
                  className="text-sm font-medium cursor-pointer"
                >
                  {/* Nama tampilan, cadangan nama internal. */}
                  {platform.display_name || platform.name}
                </Label>
              </div>
              {/* Kolom kanan: lencana jenis dan status. */}
              <div className="flex items-center gap-2">
                {/* Lencana jenis platform. */}
                <Badge variant="outline" className="text-xs">
                  {/* Teks jenis platform. */}
                  {platform.type}
                </Badge>
                {/* Lencana Maintenance hanya bila platform tidak aktif. */}
                {!platform.is_active && (
                  // Lencana (kelas Tailwind).
                  <Badge variant="secondary" className="text-xs">
                    {/* Teks lencana. */}
                    Maintenance
                  </Badge>
                )}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
