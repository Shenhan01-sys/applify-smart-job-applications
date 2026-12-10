// KOMPONEN UI shadcn/ui: checkbox. Fungsi: kotak centang.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: checkbox (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/checkbox". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"; // Primitive Radix "checkbox" diimpor sebagai namespace CheckboxPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { Check } from "lucide-react"; // Ikon Check dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Checkbox = React.forwardRef< // Komponen Checkbox dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CheckboxPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (CheckboxPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "grid place-content-center peer h-4 w-4 shrink-0 rounded-sm border border-primary shadow focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi, sudut dan bayangan, animasi buka-tutup (data-state dari Radix), dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* Merender bagian Indicator dari Radix (CheckboxPrimitive); atribut: tanpa atribut tambahan. */}
    <CheckboxPrimitive.Indicator className={cn("grid place-content-center text-current")}>
      {/* Elemen <Check/> dalam satu baris; kelas: ukuran. */}
      <Check className="h-4 w-4" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName; // Nama tampilan Checkbox disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Checkbox }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/checkbox".
