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
  name: string
  display_name: string
  type: string
  is_active: boolean
  rate_limit: number
}

// Props: selected = daftar nama platform terpilih (dimiliki induk); onChange = fungsi yang menerima daftar baru.
interface PlatformSelectorProps {
  selected: string[]
  onChange: (platforms: string[]) => void
}

// Nilai kembali: kartu spinner saat loading, selain itu kartu berisi satu baris per platform. Efek samping: memanggil backend sekali saat tampil.
// Kalau diubah: menghapus `[]` dari useEffect membuat daftar dimuat ulang tiap render (lalu loop render tanpa henti karena setLoading memicu render).
export function PlatformSelector({ selected, onChange }: PlatformSelectorProps) {
  // platforms = daftar platform dari backend (awal kosong); loading = true sampai pemuatan selesai. Generics `<Platform[]>` = tipe isi state.
  const [platforms, setPlatforms] = useState<Platform[]>([])
  const [loading, setLoading] = useState(true)

  // Efek sekali saat pertama tampil (dependensi `[]`): memuat daftar platform.
  useEffect(() => {
    loadPlatforms()
  }, [])

  // loadPlatforms: (1) loading true; (2) `await automationApi.getPlatforms()`; (3) `(data || [])` memakai array kosong bila data kosong, lalu
  // `as unknown as Platform[]` = pemaksaan tipe dua tahap (jawaban API dianggap Platform[]); (4) catch: hanya dicatat; (5) finally: loading false.
  const loadPlatforms = async () => {
    try {
      setLoading(true)
      const data = await automationApi.getPlatforms()
      setPlatforms((data || []) as unknown as Platform[])
    } catch (error) {
      console.error('Failed to load platforms')
    } finally {
      setLoading(false)
    }
  }

  // togglePlatform: bila nama sudah terpilih, kirim daftar tanpa nama itu (filter); kalau belum, kirim daftar baru dengan nama itu di akhir
  // (spread `[...selected, nama]`). Induk menyimpan hasilnya lewat onChange.
  const togglePlatform = (platformName: string) => {
    if (selected.includes(platformName)) {
      onChange(selected.filter((p) => p !== platformName))
    } else {
      onChange([...selected, platformName])
    }
  }

  // Selama memuat: tampilkan kartu berisi spinner saja (early return).
  if (loading) {
    return (
      <Card>
        <CardContent className="py-6 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#0A5BE0]" />
        </CardContent>
      </Card>
    )
  }

  // Struktur JSX di bawah: <Card> > header "Job Platforms" dengan ikon > isi: satu baris per platform (`platforms.map`, key = platform.name) berisi
  // Checkbox (centang = ada di `selected`; klik memanggil togglePlatform) + Label, lalu Badge tipe, dan Badge "Maintenance" bila !is_active.
  // `htmlFor` pada Label cocok dengan `id` Checkbox (template string `platform-${platform.name}`) agar klik label ikut mencentang.
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-[#0A5BE0]" />
          <CardTitle className="text-base">Job Platforms</CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {platforms.map((platform) => (
            <div key={platform.name} className="flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <Checkbox
                  id={`platform-${platform.name}`}
                  checked={selected.includes(platform.name)}
                  onCheckedChange={() => togglePlatform(platform.name)}
                />
                <Label
                  htmlFor={`platform-${platform.name}`}
                  className="text-sm font-medium cursor-pointer"
                >
                  {platform.display_name || platform.name}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs">
                  {platform.type}
                </Badge>
                {!platform.is_active && (
                  <Badge variant="secondary" className="text-xs">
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
