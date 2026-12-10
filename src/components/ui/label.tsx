"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as LabelPrimitive from "@radix-ui/react-label"; // Primitive Radix "label" diimpor sebagai namespace LabelPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { cva, type VariantProps } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const labelVariants = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70", // Kelas Tailwind: tipografi, gaya saat nonaktif.
);

const Label = React.forwardRef< // Komponen Label dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof LabelPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> & VariantProps<typeof labelVariants> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <LabelPrimitive.Root ref={ref} className={cn(labelVariants(), className)} {...props} /> // Merender bagian Root dari Radix (LabelPrimitive); atribut: tanpa atribut tambahan.
));
Label.displayName = LabelPrimitive.Root.displayName; // Nama tampilan Label disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Label }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/label".
