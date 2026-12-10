// KOMPONEN UI shadcn/ui: separator. Fungsi: garis pemisah horizontal atau vertikal.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: separator (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/separator". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as SeparatorPrimitive from "@radix-ui/react-separator"; // Primitive Radix "separator" diimpor sebagai namespace SeparatorPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Separator = React.forwardRef< // Komponen Separator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SeparatorPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SeparatorPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, orientation = "horizontal", decorative = true, ...props }, ref) => ( // Fungsi render menerima className, orientation = "horizontal", decorative = true, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (SeparatorPrimitive); atribut: ref diteruskan dari forwardRef; decorative; orientation = arah horizontal atau vertikal; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // decorative=true (bawaan) membuat garis diabaikan pembaca layar; orientation menentukan arah garis dan dipakai lagi di className.
  <SeparatorPrimitive.Root
    ref={ref}
    decorative={decorative}
    orientation={orientation}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "shrink-0 bg-border", // Kelas Tailwind: warna dan tepi.
      orientation === "horizontal" ? "h-[1px] w-full" : "h-full w-[1px]", // Ternary: garis datar (tinggi 1px, lebar penuh) bila horizontal, selain itu garis tegak.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
Separator.displayName = SeparatorPrimitive.Root.displayName; // Nama tampilan Separator disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Separator }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/separator".
