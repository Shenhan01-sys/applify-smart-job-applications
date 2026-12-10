"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as TooltipPrimitive from "@radix-ui/react-tooltip"; // Primitive Radix "tooltip" diimpor sebagai namespace TooltipPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const TooltipProvider = TooltipPrimitive.Provider; // TooltipProvider hanya alias ke bagian Provider dari Radix: dipakai apa adanya tanpa gaya tambahan.

const Tooltip = TooltipPrimitive.Root; // Tooltip hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const TooltipTrigger = TooltipPrimitive.Trigger; // TooltipTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const TooltipContent = React.forwardRef< // Komponen TooltipContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof TooltipPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, sideOffset = 4, ...props }, ref) => ( // Fungsi render menerima className, sideOffset = 4, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender tooltip di body agar tidak terpotong.
  <TooltipPrimitive.Portal>
    {/* Merender bagian Content dari Radix (TooltipPrimitive); atribut: ref diteruskan dari forwardRef; sideOffset = jarak (px) dari elemen pemicu; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    {/* sideOffset = jarak balon tooltip dari elemen pemicu dalam piksel (bawaan 4). */}
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "z-50 overflow-hidden rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-tooltip-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, jarak, warna dan tepi, tipografi, sudut dan bayangan, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = TooltipPrimitive.Content.displayName; // Nama tampilan TooltipContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/tooltip".
