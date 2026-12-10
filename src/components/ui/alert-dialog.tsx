// KOMPONEN UI shadcn/ui: alert-dialog. Fungsi: dialog konfirmasi yang memaksa pengguna memilih (Batal atau Lanjut).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: alert-dialog (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/alert-dialog". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog"; // Primitive Radix "alert-dialog" diimpor sebagai namespace AlertDialogPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { buttonVariants } from "@/components/ui/button"; // Impor { buttonVariants } dari "@/components/ui/button".

const AlertDialog = AlertDialogPrimitive.Root; // AlertDialog hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const AlertDialogTrigger = AlertDialogPrimitive.Trigger; // AlertDialogTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const AlertDialogPortal = AlertDialogPrimitive.Portal; // AlertDialogPortal hanya alias ke bagian Portal dari Radix: dipakai apa adanya tanpa gaya tambahan.

const AlertDialogOverlay = React.forwardRef< // Komponen AlertDialogOverlay dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AlertDialogPrimitive.Overlay>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Overlay> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Overlay dari Radix (AlertDialogPrimitive); atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen; ref diteruskan dari forwardRef.
  <AlertDialogPrimitive.Overlay
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0", // Kelas Tailwind: posisi dan lapisan, warna dan tepi, animasi buka-tutup (data-state dari Radix).
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
    ref={ref}
  />
));
AlertDialogOverlay.displayName = AlertDialogPrimitive.Overlay.displayName; // Nama tampilan AlertDialogOverlay disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const AlertDialogContent = React.forwardRef< // Komponen AlertDialogContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AlertDialogPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender dialog di body supaya menutupi seluruh halaman.
  <AlertDialogPortal>
    {/* Elemen <AlertDialogOverlay/> dalam satu baris. */}
    <AlertDialogOverlay />
    {/* Merender bagian Content dari Radix (AlertDialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    <AlertDialogPrimitive.Content
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  </AlertDialogPortal>
));
AlertDialogContent.displayName = AlertDialogPrimitive.Content.displayName; // Nama tampilan AlertDialogContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const AlertDialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // AlertDialogHeader: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  <div className={cn("flex flex-col space-y-2 text-center sm:text-left", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid, penyesuaian responsif.
);
AlertDialogHeader.displayName = "AlertDialogHeader"; // Nama tampilan AlertDialogHeader untuk React DevTools dan pesan galat.

const AlertDialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // AlertDialogFooter: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen HTML <div>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props}
  />
);
AlertDialogFooter.displayName = "AlertDialogFooter"; // Nama tampilan AlertDialogFooter untuk React DevTools dan pesan galat.

const AlertDialogTitle = React.forwardRef< // Komponen AlertDialogTitle dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AlertDialogPrimitive.Title>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Title> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Title dari Radix (AlertDialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <AlertDialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold", className)}
    {...props}
  />
));
AlertDialogTitle.displayName = AlertDialogPrimitive.Title.displayName; // Nama tampilan AlertDialogTitle disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const AlertDialogDescription = React.forwardRef< // Komponen AlertDialogDescription dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AlertDialogPrimitive.Description>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Description> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Description dari Radix (AlertDialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <AlertDialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
AlertDialogDescription.displayName = AlertDialogPrimitive.Description.displayName; // Nama tampilan AlertDialogDescription disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const AlertDialogAction = React.forwardRef< // Komponen AlertDialogAction dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AlertDialogPrimitive.Action>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Action> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <AlertDialogPrimitive.Action ref={ref} className={cn(buttonVariants(), className)} {...props} /> // Merender bagian Action dari Radix (AlertDialogPrimitive); atribut: tanpa atribut tambahan.
));
AlertDialogAction.displayName = AlertDialogPrimitive.Action.displayName; // Nama tampilan AlertDialogAction disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const AlertDialogCancel = React.forwardRef< // Komponen AlertDialogCancel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AlertDialogPrimitive.Cancel>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Cancel> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Cancel dari Radix (AlertDialogPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // buttonVariants outline memberi gaya tombol bergaris tepi untuk Batal; mt-2 sm:mt-0 memberi jarak atas hanya di layar sempit.
  <AlertDialogPrimitive.Cancel
    ref={ref}
    className={cn(buttonVariants({ variant: "outline" }), "mt-2 sm:mt-0", className)}
    {...props}
  />
));
AlertDialogCancel.displayName = AlertDialogPrimitive.Cancel.displayName; // Nama tampilan AlertDialogCancel disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/alert-dialog".
  AlertDialog, // Ekspor AlertDialog dari file ini.
  AlertDialogPortal, // Ekspor AlertDialogPortal dari file ini.
  AlertDialogOverlay, // Ekspor AlertDialogOverlay dari file ini.
  AlertDialogTrigger, // Ekspor AlertDialogTrigger dari file ini.
  AlertDialogContent, // Ekspor AlertDialogContent dari file ini.
  AlertDialogHeader, // Ekspor AlertDialogHeader dari file ini.
  AlertDialogFooter, // Ekspor AlertDialogFooter dari file ini.
  AlertDialogTitle, // Ekspor AlertDialogTitle dari file ini.
  AlertDialogDescription, // Ekspor AlertDialogDescription dari file ini.
  AlertDialogAction, // Ekspor AlertDialogAction dari file ini.
  AlertDialogCancel, // Ekspor AlertDialogCancel dari file ini.
};
