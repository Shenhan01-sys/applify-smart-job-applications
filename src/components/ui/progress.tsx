"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as ProgressPrimitive from "@radix-ui/react-progress"; // Primitive Radix "progress" diimpor sebagai namespace ProgressPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Progress = React.forwardRef< // Komponen Progress dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ProgressPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, value, ...props }, ref) => ( // Fungsi render menerima className, value, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (ProgressPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ProgressPrimitive.Root
    ref={ref}
    className={cn("relative h-2 w-full overflow-hidden rounded-full bg-primary/20", className)}
    {...props}
  >
    {/* Merender bagian Indicator dari Radix (ProgressPrimitive); atribut: className digabung lewat cn(); style. */}
    {/* style translateX: indikator selebar penuh digeser ke kiri sebesar (100 - value) persen, jadi value=30 berarti hanya 30% yang terlihat; (value || 0) membuat nilai kosong dianggap 0. Kalau diubah: tanda minus dihapus, indikator bergeser ke kanan. */}
    <ProgressPrimitive.Indicator
      className="h-full w-full flex-1 bg-primary transition-all"
      style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
    />
  </ProgressPrimitive.Root>
));
Progress.displayName = ProgressPrimitive.Root.displayName; // Nama tampilan Progress disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Progress }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/progress".
