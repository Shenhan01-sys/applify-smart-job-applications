// KOMPONEN UI shadcn/ui: button. Fungsi: tombol dengan varian dan ukuran.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: slot (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/button". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { Slot } from "@radix-ui/react-slot"; // Slot Radix: dengan asChild, props diteruskan ke elemen anak alih-alih membuat elemen baru.
import { cva, type VariantProps } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const buttonVariants = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi, tipografi, sudut dan bayangan, dan lainnya.
  {
    variants: { // variants: kunci = nama prop (misal variant, size), nilainya peta pilihan -> kelas Tailwind.
      variant: { // Prop variant: daftar pilihan nilai beserta kelasnya.
        default: "bg-primary text-primary-foreground shadow hover:bg-primary/90", // Pilihan default: warna dan tepi, sudut dan bayangan, gaya hover.
        destructive: "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90", // Pilihan destructive: warna dan tepi, sudut dan bayangan, gaya hover.
        outline: // Pilihan outline: kelasnya ada di baris berikut.
          "border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground", // Kelas Tailwind: warna dan tepi, sudut dan bayangan, gaya hover.
        secondary: "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80", // Pilihan secondary: warna dan tepi, sudut dan bayangan, gaya hover.
        ghost: "hover:bg-accent hover:text-accent-foreground", // Pilihan ghost: warna dan tepi, gaya hover.
        link: "text-primary underline-offset-4 hover:underline", // Pilihan link: warna dan tepi, gaya hover.
      },
      size: { // Prop size: daftar pilihan nilai beserta kelasnya.
        default: "h-9 px-4 py-2", // Pilihan default: ukuran, jarak.
        sm: "h-8 rounded-md px-3 text-xs", // Pilihan sm: ukuran, jarak, tipografi, sudut dan bayangan.
        lg: "h-10 rounded-md px-8", // Pilihan lg: ukuran, jarak, sudut dan bayangan.
        icon: "h-9 w-9", // Pilihan icon: ukuran.
      },
    },
    defaultVariants: { // defaultVariants: pilihan yang dipakai bila pemanggil tidak menentukan prop tersebut.
      variant: "default", // Properti variant = "default".
      size: "default", // Properti size = "default".
    },
  },
);

export interface ButtonProps // Tipe props komponen ini (perluasan dari props HTML bawaan elemennya).
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
  asChild?: boolean; // Prop asChild (opsional) bertipe boolean.
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>( // Komponen Button dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, variant, size, asChild = false, ...props }, ref) => { // Fungsi render menerima className, variant, size, asChild = false, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    const Comp = asChild ? Slot : "button"; // Konstanta Comp = asChild ? Slot : "button".
    return ( // Kembalikan JSX komponen.
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} /> // Elemen <Comp/> dalam satu baris; kelas: gaya Tailwind.
    );
  },
);
Button.displayName = "Button"; // Nama tampilan Button untuk React DevTools dan pesan galat.

export { Button, buttonVariants }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/button".
