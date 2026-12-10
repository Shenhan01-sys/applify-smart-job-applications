"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as SheetPrimitive from "@radix-ui/react-dialog"; // Primitive Radix "dialog" diimpor sebagai namespace SheetPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { cva, type VariantProps } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.
import { X } from "lucide-react"; // Ikon X dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Sheet = SheetPrimitive.Root; // Sheet hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const SheetTrigger = SheetPrimitive.Trigger; // SheetTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const SheetClose = SheetPrimitive.Close; // SheetClose hanya alias ke bagian Close dari Radix: dipakai apa adanya tanpa gaya tambahan.

const SheetPortal = SheetPrimitive.Portal; // SheetPortal hanya alias ke bagian Portal dari Radix: dipakai apa adanya tanpa gaya tambahan.

const SheetOverlay = React.forwardRef< // Komponen SheetOverlay dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SheetPrimitive.Overlay>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Overlay dari Radix (SheetPrimitive); atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen; ref diteruskan dari forwardRef.
  <SheetPrimitive.Overlay
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0", // Kelas Tailwind: posisi dan lapisan, warna dan tepi, animasi buka-tutup (data-state dari Radix).
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
    ref={ref}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName; // Nama tampilan SheetOverlay disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const sheetVariants = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "fixed z-50 gap-4 bg-background p-6 shadow-lg transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500 data-[state=open]:animate-in data-[state=closed]:animate-out", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
  { // Objek defaultVariants: nilai bila pemanggil tidak memilih.
    variants: { // variants: kunci = nama prop (misal variant, size), nilainya peta pilihan -> kelas Tailwind.
      side: { // Prop side: daftar pilihan nilai beserta kelasnya.
        top: "inset-x-0 top-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top", // Pilihan top: posisi dan lapisan, warna dan tepi, animasi buka-tutup (data-state dari Radix).
        bottom: // Pilihan bottom: kelasnya ada di baris berikut.
          "inset-x-0 bottom-0 border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom", // Kelas Tailwind: posisi dan lapisan, warna dan tepi, animasi buka-tutup (data-state dari Radix).
        left: "inset-y-0 left-0 h-full w-3/4 border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-sm", // Pilihan left: posisi dan lapisan, ukuran, warna dan tepi, animasi buka-tutup (data-state dari Radix), penyesuaian responsif.
        right: // Pilihan right: kelasnya ada di baris berikut.
          "inset-y-0 right-0 h-full w-3/4 border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-sm", // Kelas Tailwind: posisi dan lapisan, ukuran, warna dan tepi, animasi buka-tutup (data-state dari Radix), penyesuaian responsif.
      },
    },
    defaultVariants: { // defaultVariants: pilihan yang dipakai bila pemanggil tidak menentukan prop tersebut.
      side: "right", // Properti side = "right".
    },
  },
);

interface SheetContentProps // Interface menggabungkan props Radix dengan pilihan varian.
  extends // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>, // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    VariantProps<typeof sheetVariants> {} // Badan kosong: semua field sudah datang dari dua tipe yang diwarisi.

const SheetContent = React.forwardRef< // Komponen SheetContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SheetPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  SheetContentProps // Argumen tipe generik forwardRef: tipe props komponen.
>(({ side = "right", className, children, ...props }, ref) => ( // Fungsi render menerima side = "right", className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender panel samping di body.
  <SheetPortal>
    {/* Elemen <SheetOverlay/> dalam satu baris. */}
    <SheetOverlay />
    {/* Merender bagian Content dari Radix (SheetPrimitive); atribut: tanpa atribut tambahan. */}
    <SheetPrimitive.Content ref={ref} className={cn(sheetVariants({ side }), className)} {...props}>
      {/* Merender bagian Close dari Radix (SheetPrimitive); atribut: tanpa atribut tambahan. */}
      <SheetPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-secondary">
        {/* Elemen <X/> dalam satu baris; kelas: ukuran. */}
        <X className="h-4 w-4" />
        {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
        <span className="sr-only">Tutup</span>
      </SheetPrimitive.Close>
      {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
      {children}
    </SheetPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = SheetPrimitive.Content.displayName; // Nama tampilan SheetContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // SheetHeader: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  <div className={cn("flex flex-col space-y-2 text-center sm:text-left", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid, penyesuaian responsif.
);
SheetHeader.displayName = "SheetHeader"; // Nama tampilan SheetHeader untuk React DevTools dan pesan galat.

const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // SheetFooter: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen HTML <div>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props}
  />
);
SheetFooter.displayName = "SheetFooter"; // Nama tampilan SheetFooter untuk React DevTools dan pesan galat.

const SheetTitle = React.forwardRef< // Komponen SheetTitle dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SheetPrimitive.Title>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Title dari Radix (SheetPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SheetPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold text-foreground", className)}
    {...props}
  />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName; // Nama tampilan SheetTitle disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SheetDescription = React.forwardRef< // Komponen SheetDescription dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SheetPrimitive.Description>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Description dari Radix (SheetPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SheetPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName; // Nama tampilan SheetDescription disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/sheet".
  Sheet, // Ekspor Sheet dari file ini.
  SheetPortal, // Ekspor SheetPortal dari file ini.
  SheetOverlay, // Ekspor SheetOverlay dari file ini.
  SheetTrigger, // Ekspor SheetTrigger dari file ini.
  SheetClose, // Ekspor SheetClose dari file ini.
  SheetContent, // Ekspor SheetContent dari file ini.
  SheetHeader, // Ekspor SheetHeader dari file ini.
  SheetFooter, // Ekspor SheetFooter dari file ini.
  SheetTitle, // Ekspor SheetTitle dari file ini.
  SheetDescription, // Ekspor SheetDescription dari file ini.
};
