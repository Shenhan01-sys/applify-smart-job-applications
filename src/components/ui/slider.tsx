// KOMPONEN UI shadcn/ui: slider. Fungsi: penggeser nilai.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: slider (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/slider". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as SliderPrimitive from "@radix-ui/react-slider"; // Primitive Radix "slider" diimpor sebagai namespace SliderPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Slider = React.forwardRef< // Komponen Slider dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SliderPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (SliderPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SliderPrimitive.Root
    ref={ref}
    className={cn("relative flex w-full touch-none select-none items-center", className)}
    {...props}
  >
    {/* Merender bagian Track dari Radix (SliderPrimitive); atribut: tanpa atribut tambahan. */}
    <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-primary/20">
      {/* Merender bagian Range dari Radix (SliderPrimitive); atribut: tanpa atribut tambahan. */}
      <SliderPrimitive.Range className="absolute h-full bg-primary" />
    </SliderPrimitive.Track>
    {/* Merender bagian Thumb dari Radix (SliderPrimitive); atribut: tanpa atribut tambahan. */}
    <SliderPrimitive.Thumb className="block h-4 w-4 rounded-full border border-primary/50 bg-background shadow transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50" />
  </SliderPrimitive.Root>
));
Slider.displayName = SliderPrimitive.Root.displayName; // Nama tampilan Slider disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Slider }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/slider".
