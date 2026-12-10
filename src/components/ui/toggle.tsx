// KOMPONEN UI shadcn/ui: toggle. Fungsi: tombol dua keadaan (aktif atau tidak).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: toggle (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/toggle". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as TogglePrimitive from "@radix-ui/react-toggle"; // Primitive Radix "toggle" diimpor sebagai namespace TogglePrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { cva, type VariantProps } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const toggleVariants = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors hover:bg-muted hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi, tipografi, sudut dan bayangan, dan lainnya.
  { // defaultVariants: varian dan ukuran bawaan.
    variants: { // variants: kunci = nama prop (misal variant, size), nilainya peta pilihan -> kelas Tailwind.
      variant: { // Prop variant: daftar pilihan nilai beserta kelasnya.
        default: "bg-transparent", // Pilihan default: warna dan tepi.
        outline: // Pilihan outline: kelasnya ada di baris berikut.
          "border border-input bg-transparent shadow-sm hover:bg-accent hover:text-accent-foreground", // Kelas Tailwind: warna dan tepi, sudut dan bayangan, gaya hover.
      },
      size: { // Prop size: daftar pilihan nilai beserta kelasnya.
        default: "h-9 px-2 min-w-9", // Pilihan default: ukuran, jarak.
        sm: "h-8 px-1.5 min-w-8", // Pilihan sm: ukuran, jarak.
        lg: "h-10 px-2.5 min-w-10", // Pilihan lg: ukuran, jarak.
      },
    },
    defaultVariants: { // defaultVariants: pilihan yang dipakai bila pemanggil tidak menentukan prop tersebut.
      variant: "default", // Properti variant = "default".
      size: "default", // Properti size = "default".
    },
  },
);

const Toggle = React.forwardRef< // Komponen Toggle dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof TogglePrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof TogglePrimitive.Root> & VariantProps<typeof toggleVariants> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, variant, size, ...props }, ref) => ( // Fungsi render menerima className, variant, size, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (TogglePrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // toggleVariants() merakit kelas dari variant dan size, ditambah className pemanggil; {...props} membawa pressed dan onPressedChange.
  <TogglePrimitive.Root
    ref={ref}
    className={cn(toggleVariants({ variant, size, className }))}
    {...props}
  />
));

Toggle.displayName = TogglePrimitive.Root.displayName; // Nama tampilan Toggle disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Toggle, toggleVariants }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/toggle".
