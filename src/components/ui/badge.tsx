// KOMPONEN UI shadcn/ui: badge. Fungsi: lencana kecil berwarna untuk label status.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/badge". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { cva, type VariantProps } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const badgeVariants = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2", // Kelas Tailwind: tata letak flex atau grid, jarak, warna dan tepi, tipografi, sudut dan bayangan, dan lainnya.
  {
    variants: { // variants: kunci = nama prop (misal variant, size), nilainya peta pilihan -> kelas Tailwind.
      variant: { // Prop variant: daftar pilihan nilai beserta kelasnya.
        default: "border-transparent bg-primary text-primary-foreground shadow hover:bg-primary/80", // Pilihan default: warna dan tepi, sudut dan bayangan, gaya hover.
        secondary: // Pilihan secondary: kelasnya ada di baris berikut.
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80", // Kelas Tailwind: warna dan tepi, gaya hover.
        destructive: // Pilihan destructive: kelasnya ada di baris berikut.
          "border-transparent bg-destructive text-destructive-foreground shadow hover:bg-destructive/80", // Kelas Tailwind: warna dan tepi, sudut dan bayangan, gaya hover.
        outline: "text-foreground", // Pilihan outline: warna dan tepi.
      },
    },
    defaultVariants: { // defaultVariants: pilihan yang dipakai bila pemanggil tidak menentukan prop tersebut.
      variant: "default", // Properti variant = "default".
    },
  },
);

export interface BadgeProps // Tipe props komponen ini (perluasan dari props HTML bawaan elemennya).
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {} // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.

function Badge({ className, variant, ...props }: BadgeProps) { // Fungsi komponen Badge (deklarasi biasa, bukan forwardRef).
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />; // Kembalikan <div className={cn(badgeVariants({ variant }), className)....
}

export { Badge, badgeVariants }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/badge".
