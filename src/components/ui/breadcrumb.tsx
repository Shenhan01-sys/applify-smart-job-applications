// KOMPONEN UI shadcn/ui: breadcrumb. Fungsi: jejak navigasi (Beranda > Bagian > Halaman).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: slot (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/breadcrumb". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { Slot } from "@radix-ui/react-slot"; // Slot Radix: dengan asChild, props diteruskan ke elemen anak alih-alih membuat elemen baru.
import { ChevronRight, MoreHorizontal } from "lucide-react"; // Ikon ChevronRight, MoreHorizontal dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Breadcrumb = React.forwardRef< // Komponen Breadcrumb dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLElement, // Nilai HTMLElement (ditulis dengan nama yang sama sebagai properti atau parameter).
  React.ComponentPropsWithoutRef<"nav"> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    separator?: React.ReactNode; // Prop separator (opsional) bertipe React.ReactNode.
  }
>(({ ...props }, ref) => <nav ref={ref} aria-label="breadcrumb" {...props} />); // Fungsi render menerima ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
Breadcrumb.displayName = "Breadcrumb"; // Nama tampilan Breadcrumb untuk React DevTools dan pesan galat.

const BreadcrumbList = React.forwardRef<HTMLOListElement, React.ComponentPropsWithoutRef<"ol">>( // Komponen BreadcrumbList dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <ol>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <ol
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "flex flex-wrap items-center gap-1.5 break-words text-sm text-muted-foreground sm:gap-2.5", // Kelas Tailwind: tata letak flex atau grid, warna dan tepi, tipografi, penyesuaian responsif.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  ),
);
BreadcrumbList.displayName = "BreadcrumbList"; // Nama tampilan BreadcrumbList untuk React DevTools dan pesan galat.

const BreadcrumbItem = React.forwardRef<HTMLLIElement, React.ComponentPropsWithoutRef<"li">>( // Komponen BreadcrumbItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    <li ref={ref} className={cn("inline-flex items-center gap-1.5", className)} {...props} /> // Elemen <li/> dalam satu baris; kelas: tata letak flex atau grid.
  ),
);
BreadcrumbItem.displayName = "BreadcrumbItem"; // Nama tampilan BreadcrumbItem untuk React DevTools dan pesan galat.

const BreadcrumbLink = React.forwardRef< // Komponen BreadcrumbLink dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLAnchorElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentPropsWithoutRef<"a"> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    asChild?: boolean; // Prop asChild (opsional) bertipe boolean.
  }
>(({ asChild, className, ...props }, ref) => { // Fungsi render menerima asChild, className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const Comp = asChild ? Slot : "a"; // Konstanta Comp = asChild ? Slot : "a".

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Comp; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <Comp
      ref={ref}
      className={cn("transition-colors hover:text-foreground", className)}
      {...props}
    />
  );
});
BreadcrumbLink.displayName = "BreadcrumbLink"; // Nama tampilan BreadcrumbLink untuk React DevTools dan pesan galat.

const BreadcrumbPage = React.forwardRef<HTMLSpanElement, React.ComponentPropsWithoutRef<"span">>( // Komponen BreadcrumbPage dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <span>; atribut: ref diteruskan dari forwardRef; role; aria-disabled; aria-current; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // role="link" dan aria-disabled="true" membuat teks dibaca sebagai tautan yang tidak bisa diklik; aria-current="page" menandai halaman yang sedang dibuka.
    <span
      ref={ref}
      role="link"
      aria-disabled="true"
      aria-current="page"
      className={cn("font-normal text-foreground", className)}
      {...props}
    />
  ),
);
BreadcrumbPage.displayName = "BreadcrumbPage"; // Nama tampilan BreadcrumbPage untuk React DevTools dan pesan galat.

const BreadcrumbSeparator = ({ children, className, ...props }: React.ComponentProps<"li">) => ( // Fungsi BreadcrumbSeparator didefinisikan sebagai arrow function.
  // Elemen HTML <li>; atribut: role; aria-hidden; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // role="presentation" dan aria-hidden="true": pemisah hanya hiasan, jadi dilewati pembaca layar.
  <li
    role="presentation"
    aria-hidden="true"
    className={cn("[&>svg]:w-3.5 [&>svg]:h-3.5", className)}
    {...props}
  >
    {/* ?? : pakai children bila diberikan, kalau null/undefined pakai ikon panah kanan. */}
    {children ?? <ChevronRight />}
  </li>
);
BreadcrumbSeparator.displayName = "BreadcrumbSeparator"; // Nama tampilan BreadcrumbSeparator untuk React DevTools dan pesan galat.

const BreadcrumbEllipsis = ({ className, ...props }: React.ComponentProps<"span">) => ( // BreadcrumbEllipsis: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen HTML <span>; atribut: role; aria-hidden; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // role="presentation" dan aria-hidden="true": tanda titik-titik hanya hiasan bagi pembaca layar.
  <span
    role="presentation"
    aria-hidden="true"
    className={cn("flex h-9 w-9 items-center justify-center", className)}
    {...props}
  >
    {/* Elemen <MoreHorizontal/> dalam satu baris; kelas: ukuran. */}
    <MoreHorizontal className="h-4 w-4" />
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="sr-only">More</span>
  </span>
);
BreadcrumbEllipsis.displayName = "BreadcrumbElipssis"; // Nama tampilan BreadcrumbEllipsis untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/breadcrumb".
  Breadcrumb, // Ekspor Breadcrumb dari file ini.
  BreadcrumbList, // Ekspor BreadcrumbList dari file ini.
  BreadcrumbItem, // Ekspor BreadcrumbItem dari file ini.
  BreadcrumbLink, // Ekspor BreadcrumbLink dari file ini.
  BreadcrumbPage, // Ekspor BreadcrumbPage dari file ini.
  BreadcrumbSeparator, // Ekspor BreadcrumbSeparator dari file ini.
  BreadcrumbEllipsis, // Ekspor BreadcrumbEllipsis dari file ini.
};
