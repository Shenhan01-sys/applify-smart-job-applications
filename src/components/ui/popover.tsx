// KOMPONEN UI shadcn/ui: popover. Fungsi: panel mengambang di samping pemicu.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: popover (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/popover". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as PopoverPrimitive from "@radix-ui/react-popover"; // Primitive Radix "popover" diimpor sebagai namespace PopoverPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Popover = PopoverPrimitive.Root; // Popover hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const PopoverTrigger = PopoverPrimitive.Trigger; // PopoverTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const PopoverAnchor = PopoverPrimitive.Anchor; // PopoverAnchor hanya alias ke bagian Anchor dari Radix: dipakai apa adanya tanpa gaya tambahan.

const PopoverContent = React.forwardRef< // Komponen PopoverContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof PopoverPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, align = "center", sideOffset = 4, ...props }, ref) => ( // Fungsi render menerima className, align = "center", sideOffset = 4, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal memindahkan panel ke body supaya tidak terpotong overflow induknya.
  <PopoverPrimitive.Portal>
    {/* Merender bagian Content dari Radix (PopoverPrimitive); atribut: ref diteruskan dari forwardRef; align = perataan terhadap pemicu; sideOffset = jarak (px) dari elemen pemicu; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    {/* align = perataan terhadap tombol pemicu (bawaan "center"); sideOffset = jarak dalam piksel dari pemicu (bawaan 4). */}
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-popover-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName; // Nama tampilan PopoverContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/popover".
