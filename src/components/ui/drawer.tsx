// KOMPONEN UI shadcn/ui: drawer. Fungsi: panel geser dari tepi layar (vaul).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/drawer". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { Drawer as DrawerPrimitive } from "vaul"; // Impor { Drawer as DrawerPrimitive } dari "vaul".

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Drawer = ({ // Fungsi Drawer didefinisikan sebagai arrow function.
  shouldScaleBackground = true, // Parameter shouldScaleBackground dengan nilai bawaan true bila pemanggil tidak mengisinya.
  ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
}: React.ComponentProps<typeof DrawerPrimitive.Root>) => ( // Tipe props = semua props bawaan Drawer.Root dari pustaka vaul.
  <DrawerPrimitive.Root shouldScaleBackground={shouldScaleBackground} {...props} /> // Merender bagian Root dari Radix (DrawerPrimitive); atribut: tanpa atribut tambahan.
);
Drawer.displayName = "Drawer"; // Nama tampilan Drawer untuk React DevTools dan pesan galat.

const DrawerTrigger = DrawerPrimitive.Trigger; // DrawerTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DrawerPortal = DrawerPrimitive.Portal; // DrawerPortal hanya alias ke bagian Portal dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DrawerClose = DrawerPrimitive.Close; // DrawerClose hanya alias ke bagian Close dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DrawerOverlay = React.forwardRef< // Komponen DrawerOverlay dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DrawerPrimitive.Overlay>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Overlay> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Overlay dari Radix (DrawerPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DrawerPrimitive.Overlay
    ref={ref}
    className={cn("fixed inset-0 z-50 bg-black/80", className)}
    {...props}
  />
));
DrawerOverlay.displayName = DrawerPrimitive.Overlay.displayName; // Nama tampilan DrawerOverlay disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DrawerContent = React.forwardRef< // Komponen DrawerContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DrawerPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender laci di body.
  <DrawerPortal>
    {/* Elemen <DrawerOverlay/> dalam satu baris. */}
    <DrawerOverlay />
    {/* Merender bagian Content dari Radix (DrawerPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    <DrawerPrimitive.Content
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "fixed inset-x-0 bottom-0 z-50 mt-24 flex h-auto flex-col rounded-t-[10px] border bg-background", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    >
      {/* Elemen <div/> dalam satu baris; kelas: ukuran, jarak, warna dan tepi, sudut dan bayangan. */}
      <div className="mx-auto mt-4 h-2 w-[100px] rounded-full bg-muted" />
      {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
      {children}
    </DrawerPrimitive.Content>
  </DrawerPortal>
));
DrawerContent.displayName = "DrawerContent"; // Nama tampilan DrawerContent untuk React DevTools dan pesan galat.

const DrawerHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // DrawerHeader: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  <div className={cn("grid gap-1.5 p-4 text-center sm:text-left", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid, jarak, penyesuaian responsif.
);
DrawerHeader.displayName = "DrawerHeader"; // Nama tampilan DrawerHeader untuk React DevTools dan pesan galat.

const DrawerFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => ( // DrawerFooter: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  <div className={cn("mt-auto flex flex-col gap-2 p-4", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid, jarak.
);
DrawerFooter.displayName = "DrawerFooter"; // Nama tampilan DrawerFooter untuk React DevTools dan pesan galat.

const DrawerTitle = React.forwardRef< // Komponen DrawerTitle dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DrawerPrimitive.Title>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Title> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Title dari Radix (DrawerPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DrawerPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DrawerTitle.displayName = DrawerPrimitive.Title.displayName; // Nama tampilan DrawerTitle disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DrawerDescription = React.forwardRef< // Komponen DrawerDescription dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DrawerPrimitive.Description>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Description> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Description dari Radix (DrawerPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DrawerPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DrawerDescription.displayName = DrawerPrimitive.Description.displayName; // Nama tampilan DrawerDescription disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/drawer".
  Drawer, // Ekspor Drawer dari file ini.
  DrawerPortal, // Ekspor DrawerPortal dari file ini.
  DrawerOverlay, // Ekspor DrawerOverlay dari file ini.
  DrawerTrigger, // Ekspor DrawerTrigger dari file ini.
  DrawerClose, // Ekspor DrawerClose dari file ini.
  DrawerContent, // Ekspor DrawerContent dari file ini.
  DrawerHeader, // Ekspor DrawerHeader dari file ini.
  DrawerFooter, // Ekspor DrawerFooter dari file ini.
  DrawerTitle, // Ekspor DrawerTitle dari file ini.
  DrawerDescription, // Ekspor DrawerDescription dari file ini.
};
