// KOMPONEN UI shadcn/ui: card. Fungsi: kartu dengan header, isi, dan footer.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/card". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen Card dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <div
      ref={ref}
      className={cn("rounded-xl border bg-card text-card-foreground shadow", className)}
      {...props}
    />
  ),
);
Card.displayName = "Card"; // Nama tampilan Card untuk React DevTools dan pesan galat.

const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen CardHeader dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    <div ref={ref} className={cn("flex flex-col space-y-1.5 p-6", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid, jarak.
  ),
);
CardHeader.displayName = "CardHeader"; // Nama tampilan CardHeader untuk React DevTools dan pesan galat.

const CardTitle = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen CardTitle dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <div
      ref={ref}
      className={cn("font-semibold leading-none tracking-tight", className)}
      {...props}
    />
  ),
);
CardTitle.displayName = "CardTitle"; // Nama tampilan CardTitle untuk React DevTools dan pesan galat.

const CardDescription = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen CardDescription dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    <div ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: warna dan tepi, tipografi.
  ),
);
CardDescription.displayName = "CardDescription"; // Nama tampilan CardDescription untuk React DevTools dan pesan galat.

const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen CardContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    <div ref={ref} className={cn("p-6 pt-0", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: jarak.
  ),
);
CardContent.displayName = "CardContent"; // Nama tampilan CardContent untuk React DevTools dan pesan galat.

const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen CardFooter dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    <div ref={ref} className={cn("flex items-center p-6 pt-0", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid, jarak.
  ),
);
CardFooter.displayName = "CardFooter"; // Nama tampilan CardFooter untuk React DevTools dan pesan galat.

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/card".
