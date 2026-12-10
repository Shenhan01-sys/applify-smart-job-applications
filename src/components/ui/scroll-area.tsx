// KOMPONEN UI shadcn/ui: scroll-area. Fungsi: area gulir dengan scrollbar bergaya.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: scroll-area (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/scroll-area". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area"; // Primitive Radix "scroll-area" diimpor sebagai namespace ScrollAreaPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const ScrollArea = React.forwardRef< // Komponen ScrollArea dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ScrollAreaPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (ScrollAreaPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ScrollAreaPrimitive.Root
    ref={ref}
    className={cn("relative overflow-hidden", className)}
    {...props}
  >
    {/* Merender bagian Viewport dari Radix (ScrollAreaPrimitive); atribut: tanpa atribut tambahan. */}
    <ScrollAreaPrimitive.Viewport className="h-full w-full rounded-[inherit]">
      {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
      {children}
    </ScrollAreaPrimitive.Viewport>
    {/* Elemen <ScrollBar/> dalam satu baris. */}
    <ScrollBar />
    {/* Merender bagian Corner dari Radix (ScrollAreaPrimitive); atribut: tanpa atribut tambahan. */}
    <ScrollAreaPrimitive.Corner />
  </ScrollAreaPrimitive.Root>
));
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName; // Nama tampilan ScrollArea disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ScrollBar = React.forwardRef< // Komponen ScrollBar dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, orientation = "vertical", ...props }, ref) => ( // Fungsi render menerima className, orientation = "vertical", ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian ScrollAreaScrollbar dari Radix (ScrollAreaPrimitive); atribut: ref diteruskan dari forwardRef; orientation = arah horizontal atau vertikal; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // orientation diteruskan ke Radix: "vertical" (bawaan) atau "horizontal"; nilai yang sama memilih kelas ukuran batang gulir.
  <ScrollAreaPrimitive.ScrollAreaScrollbar
    ref={ref}
    orientation={orientation}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex touch-none select-none transition-colors", // Kelas Tailwind: tata letak flex atau grid, animasi buka-tutup (data-state dari Radix).
      orientation === "vertical" && "h-full w-2.5 border-l border-l-transparent p-[1px]", // Kelas untuk batang tegak; && menghasilkan false (diabaikan cn) bila bukan vertical.
      orientation === "horizontal" && "h-2.5 flex-col border-t border-t-transparent p-[1px]", // Kelas untuk batang mendatar.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* Merender bagian ScrollAreaThumb dari Radix (ScrollAreaPrimitive); atribut: tanpa atribut tambahan. */}
    <ScrollAreaPrimitive.ScrollAreaThumb className="relative flex-1 rounded-full bg-border" />
  </ScrollAreaPrimitive.ScrollAreaScrollbar>
));
ScrollBar.displayName = ScrollAreaPrimitive.ScrollAreaScrollbar.displayName; // Nama tampilan ScrollBar disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { ScrollArea, ScrollBar }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/scroll-area".
