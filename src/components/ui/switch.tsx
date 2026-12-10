// KOMPONEN UI shadcn/ui: switch. Fungsi: sakelar hidup-mati.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: switch (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/switch". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as SwitchPrimitives from "@radix-ui/react-switch"; // Primitive Radix "switch" diimpor sebagai namespace SwitchPrimitives: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Switch = React.forwardRef< // Komponen Switch dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SwitchPrimitives.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Root = jalur saklar; menyimpan status checked.
  <SwitchPrimitives.Root
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi, sudut dan bayangan, animasi buka-tutup (data-state dari Radix), dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
    ref={ref}
  >
    {/* Thumb = bulatan yang bergeser mengikuti status. */}
    <SwitchPrimitives.Thumb
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0", // Kelas Tailwind: ukuran, warna dan tepi, sudut dan bayangan, animasi buka-tutup (data-state dari Radix).
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName; // Samakan displayName dengan Radix supaya terbaca jelas di DevTools.

export { Switch }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/switch".
