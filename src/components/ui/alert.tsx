// KOMPONEN UI shadcn/ui: alert. Fungsi: kotak pesan info atau peringatan inline.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/alert". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { cva, type VariantProps } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const alertVariants = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "relative w-full rounded-lg border px-4 py-3 text-sm [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg]:text-foreground [&>svg~*]:pl-7", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
  { // defaultVariants: varian yang dipakai bila pemanggil tidak memilih.
    variants: { // variants: kunci = nama prop (misal variant, size), nilainya peta pilihan -> kelas Tailwind.
      variant: { // Prop variant: daftar pilihan nilai beserta kelasnya.
        default: "bg-background text-foreground", // Pilihan default: warna dan tepi.
        destructive: // Pilihan destructive: kelasnya ada di baris berikut.
          "border-destructive/50 text-destructive dark:border-destructive [&>svg]:text-destructive", // Kelas Tailwind: warna dan tepi, selector anak.
      },
    },
    defaultVariants: { // defaultVariants: pilihan yang dipakai bila pemanggil tidak menentukan prop tersebut.
      variant: "default", // Properti variant = "default".
    },
  },
);

const Alert = React.forwardRef< // Komponen Alert dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, variant, ...props }, ref) => ( // Fungsi render menerima className, variant, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <div ref={ref} role="alert" className={cn(alertVariants({ variant }), className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: gaya Tailwind.
));
Alert.displayName = "Alert"; // Nama tampilan Alert untuk React DevTools dan pesan galat.

const AlertTitle = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLHeadingElement>>( // Komponen AlertTitle dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // <h5> = judul peringatan.
    <h5
      ref={ref}
      className={cn("mb-1 font-medium leading-none tracking-tight", className)}
      {...props}
    />
  ),
);
AlertTitle.displayName = "AlertTitle"; // Nama tampilan AlertTitle untuk React DevTools dan pesan galat.

const AlertDescription = React.forwardRef< // Komponen AlertDescription dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLParagraphElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLParagraphElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <div ref={ref} className={cn("text-sm [&_p]:leading-relaxed", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tipografi, selector anak.
));
AlertDescription.displayName = "AlertDescription"; // Nama tampilan AlertDescription untuk React DevTools dan pesan galat.

export { Alert, AlertTitle, AlertDescription }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/alert".
