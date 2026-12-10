// KOMPONEN UI shadcn/ui: textarea. Fungsi: kolom isian teks banyak baris.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/textarea". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>( // Komponen Textarea dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    return ( // Kembalikan JSX komponen.
      // Elemen HTML <textarea>; atribut: className digabung lewat cn(); ref diteruskan dari forwardRef; sisa props pemanggil disebar ke elemen.
      <textarea
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea"; // Nama tampilan Textarea untuk React DevTools dan pesan galat.

export { Textarea }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/textarea".
