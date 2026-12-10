// KOMPONEN UI shadcn/ui: hover-card. Fungsi: kartu info yang muncul saat kursor di atas elemen.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: hover-card (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/hover-card". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as HoverCardPrimitive from "@radix-ui/react-hover-card"; // Primitive Radix "hover-card" diimpor sebagai namespace HoverCardPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const HoverCard = HoverCardPrimitive.Root; // HoverCard hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const HoverCardTrigger = HoverCardPrimitive.Trigger; // HoverCardTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const HoverCardContent = React.forwardRef< // Komponen HoverCardContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof HoverCardPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof HoverCardPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, align = "center", sideOffset = 4, ...props }, ref) => ( // Fungsi render menerima className, align = "center", sideOffset = 4, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Content dari Radix (HoverCardPrimitive); atribut: ref diteruskan dari forwardRef; align = perataan terhadap pemicu; sideOffset = jarak (px) dari elemen pemicu; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // align = perataan terhadap pemicu (bawaan "center"); sideOffset = jarak dalam piksel dari pemicu (bawaan 4).
  <HoverCardPrimitive.Content
    ref={ref}
    align={align}
    sideOffset={sideOffset}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "z-50 w-64 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-hover-card-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
HoverCardContent.displayName = HoverCardPrimitive.Content.displayName; // Nama tampilan HoverCardContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { HoverCard, HoverCardTrigger, HoverCardContent }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/hover-card".
