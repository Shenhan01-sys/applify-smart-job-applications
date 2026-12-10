// KOMPONEN UI shadcn/ui: input. Fungsi: kolom isian teks.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/input". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>( // Komponen Input dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, type, ...props }, ref) => { // Fungsi render menerima className, type, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    return ( // Kembalikan JSX komponen.
      // Elemen HTML <input>; atribut: type = jenis kontrol; className digabung lewat cn(); ref diteruskan dari forwardRef; sisa props pemanggil disebar ke elemen.
      // type diteruskan ke <input> (text, email, password, file, dan seterusnya); ref memberi induk akses ke elemen, misalnya untuk focus().
      <input
        type={type}
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input"; // Nama tampilan Input untuk React DevTools dan pesan galat.

export { Input }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/input".
