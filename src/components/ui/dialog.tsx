"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as DialogPrimitive from "@radix-ui/react-dialog"; // Primitive Radix "dialog" diimpor sebagai namespace DialogPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { X } from "lucide-react"; // Ikon X dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Dialog = DialogPrimitive.Root; // Dialog hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DialogTrigger = DialogPrimitive.Trigger; // DialogTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DialogPortal = DialogPrimitive.Portal; // DialogPortal hanya alias ke bagian Portal dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DialogClose = DialogPrimitive.Close; // DialogClose hanya alias ke bagian Close dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DialogOverlay = React.forwardRef< // Komponen DialogOverlay dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DialogPrimitive.Overlay>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Overlay dari Radix (DialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0", // Kelas Tailwind: posisi dan lapisan, warna dan tepi, animasi buka-tutup (data-state dari Radix).
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName; // Nama tampilan DialogOverlay disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DialogContent = React.forwardRef< // Komponen DialogContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DialogPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender dialog di body.
  <DialogPortal>
    {/* Elemen <DialogOverlay/> dalam satu baris. */}
    <DialogOverlay />
    {/* Merender bagian Content dari Radix (DialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    <DialogPrimitive.Content
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    >
      {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
      {children}
      {/* Merender bagian Close dari Radix (DialogPrimitive); atribut: tanpa atribut tambahan. */}
      <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
        {/* Elemen <X/> dalam satu baris; kelas: ukuran. */}
        <X className="h-4 w-4" />
        {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
        <span className="sr-only">Tutup</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName; // Nama tampilan DialogContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // DialogHeader: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid, penyesuaian responsif.
);
DialogHeader.displayName = "DialogHeader"; // Nama tampilan DialogHeader untuk React DevTools dan pesan galat.

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // DialogFooter: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen HTML <div>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter"; // Nama tampilan DialogFooter untuk React DevTools dan pesan galat.

const DialogTitle = React.forwardRef< // Komponen DialogTitle dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DialogPrimitive.Title>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Title dari Radix (DialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName; // Nama tampilan DialogTitle disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DialogDescription = React.forwardRef< // Komponen DialogDescription dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DialogPrimitive.Description>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Description dari Radix (DialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName; // Nama tampilan DialogDescription disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/dialog".
  Dialog, // Ekspor Dialog dari file ini.
  DialogPortal, // Ekspor DialogPortal dari file ini.
  DialogOverlay, // Ekspor DialogOverlay dari file ini.
  DialogTrigger, // Ekspor DialogTrigger dari file ini.
  DialogClose, // Ekspor DialogClose dari file ini.
  DialogContent, // Ekspor DialogContent dari file ini.
  DialogHeader, // Ekspor DialogHeader dari file ini.
  DialogFooter, // Ekspor DialogFooter dari file ini.
  DialogTitle, // Ekspor DialogTitle dari file ini.
  DialogDescription, // Ekspor DialogDescription dari file ini.
};
