// KOMPONEN UI shadcn/ui: radio-group. Fungsi: pilihan tunggal (tombol radio).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: radio-group (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/radio-group". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group"; // Primitive Radix "radio-group" diimpor sebagai namespace RadioGroupPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { Circle } from "lucide-react"; // Ikon Circle dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const RadioGroup = React.forwardRef< // Komponen RadioGroup dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof RadioGroupPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  return <RadioGroupPrimitive.Root className={cn("grid gap-2", className)} {...props} ref={ref} />; // Kembalikan <RadioGroupPrimitive.Root className={cn("grid gap-2", cla....
});
RadioGroup.displayName = RadioGroupPrimitive.Root.displayName; // Nama tampilan RadioGroup disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const RadioGroupItem = React.forwardRef< // Komponen RadioGroupItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof RadioGroupPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  return ( // Kembalikan JSX komponen.
    // Merender bagian Item dari Radix (RadioGroupPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <RadioGroupPrimitive.Item
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "aspect-square h-4 w-4 rounded-full border border-primary text-primary shadow focus:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50", // Kelas Tailwind: ukuran, warna dan tepi, sudut dan bayangan, gaya fokus keyboard, gaya saat nonaktif.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    >
      {/* Merender bagian Indicator dari Radix (RadioGroupPrimitive); atribut: tanpa atribut tambahan. */}
      <RadioGroupPrimitive.Indicator className="flex items-center justify-center">
        {/* Elemen <Circle/> dalam satu baris; kelas: ukuran. */}
        <Circle className="h-3.5 w-3.5 fill-primary" />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  );
});
RadioGroupItem.displayName = RadioGroupPrimitive.Item.displayName; // Nama tampilan RadioGroupItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { RadioGroup, RadioGroupItem }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/radio-group".
