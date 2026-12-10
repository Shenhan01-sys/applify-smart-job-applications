// KOMPONEN UI shadcn/ui: accordion. Fungsi: daftar bagian lipat (judul yang bisa dibuka-tutup).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: accordion (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/accordion". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as AccordionPrimitive from "@radix-ui/react-accordion"; // Primitive Radix "accordion" diimpor sebagai namespace AccordionPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { ChevronDown } from "lucide-react"; // Ikon ChevronDown dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Accordion = AccordionPrimitive.Root; // Accordion hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const AccordionItem = React.forwardRef< // Komponen AccordionItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AccordionPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Item> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <AccordionPrimitive.Item ref={ref} className={cn("border-b", className)} {...props} /> // Merender bagian Item dari Radix (AccordionPrimitive); atribut: tanpa atribut tambahan.
));
AccordionItem.displayName = "AccordionItem"; // Nama tampilan AccordionItem untuk React DevTools dan pesan galat.

const AccordionTrigger = React.forwardRef< // Komponen AccordionTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AccordionPrimitive.Trigger>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Trigger> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Header dari Radix (AccordionPrimitive); atribut: tanpa atribut tambahan.
  <AccordionPrimitive.Header className="flex">
    {/* Merender bagian Trigger dari Radix (AccordionPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    <AccordionPrimitive.Trigger
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "flex flex-1 items-center justify-between py-4 text-sm font-medium transition-all hover:underline text-left [&[data-state=open]>svg]:rotate-180", // Kelas Tailwind: tata letak flex atau grid, jarak, tipografi, animasi buka-tutup (data-state dari Radix), gaya hover, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    >
      {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
      {children}
      {/* Elemen <ChevronDown/> dalam satu baris; kelas: ukuran, warna dan tepi, animasi buka-tutup (data-state dari Radix). */}
      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200" />
    </AccordionPrimitive.Trigger>
  </AccordionPrimitive.Header>
));
AccordionTrigger.displayName = AccordionPrimitive.Trigger.displayName; // Nama tampilan AccordionTrigger disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const AccordionContent = React.forwardRef< // Komponen AccordionContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof AccordionPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Content dari Radix (AccordionPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // data-[state=...] dipasang Radix: kelas animasi turun saat panel dibuka dan naik saat ditutup.
  <AccordionPrimitive.Content
    ref={ref}
    className="overflow-hidden text-sm data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down"
    {...props}
  >
    {/* Elemen HTML <div>; atribut: tanpa atribut tambahan. */}
    <div className={cn("pb-4 pt-0", className)}>{children}</div>
  </AccordionPrimitive.Content>
));
AccordionContent.displayName = AccordionPrimitive.Content.displayName; // Nama tampilan AccordionContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/accordion".
