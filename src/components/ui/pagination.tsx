// KOMPONEN UI shadcn/ui: pagination. Fungsi: navigasi halaman (sebelumnya, nomor, berikutnya).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/pagination". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react"; // Ikon ChevronLeft, ChevronRight, MoreHorizontal dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { ButtonProps, buttonVariants } from "@/components/ui/button"; // Impor { ButtonProps, buttonVariants } dari "@/components/ui/button".

const Pagination = ({ className, ...props }: React.ComponentProps<"nav">) => ( // Pagination: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen HTML <nav>; atribut: role; aria-label = nama untuk pembaca layar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <nav
    role="navigation"
    aria-label="pagination"
    className={cn("mx-auto flex w-full justify-center", className)}
    {...props}
  />
);
Pagination.displayName = "Pagination"; // Nama tampilan Pagination untuk React DevTools dan pesan galat.

const PaginationContent = React.forwardRef<HTMLUListElement, React.ComponentProps<"ul">>( // Komponen PaginationContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    <ul ref={ref} className={cn("flex flex-row items-center gap-1", className)} {...props} /> // Elemen <ul/> dalam satu baris; kelas: tata letak flex atau grid.
  ),
);
PaginationContent.displayName = "PaginationContent"; // Nama tampilan PaginationContent untuk React DevTools dan pesan galat.

const PaginationItem = React.forwardRef<HTMLLIElement, React.ComponentProps<"li">>( // Komponen PaginationItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => <li ref={ref} className={cn("", className)} {...props} />, // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
);
PaginationItem.displayName = "PaginationItem"; // Nama tampilan PaginationItem untuk React DevTools dan pesan galat.

type PaginationLinkProps = { // Tipe TypeScript PaginationLinkProps: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  isActive?: boolean; // Prop isActive (opsional) bertipe boolean.
} & Pick<ButtonProps, "size"> & // Pick<ButtonProps, "size"> mengambil hanya field size dari props Button.
  React.ComponentProps<"a">; // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.

const PaginationLink = ({ className, isActive, size = "icon", ...props }: PaginationLinkProps) => ( // PaginationLink: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen HTML <a>; atribut: aria-current; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // aria-current="page" hanya dipasang pada halaman aktif (undefined = atribut tidak dibuat); {...props} membawa href dan onClick dari pemanggil.
  <a
    aria-current={isActive ? "page" : undefined}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      buttonVariants({ // buttonVariants() dari button.tsx mengembalikan string kelas tombol sesuai variant dan size.
        variant: isActive ? "outline" : "ghost", // Properti variant = isActive ? "outline" : "ghost".
        size, // Nilai size (ditulis dengan nama yang sama sebagai properti atau parameter).
      }),
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
);
PaginationLink.displayName = "PaginationLink"; // Nama tampilan PaginationLink untuk React DevTools dan pesan galat.

const PaginationPrevious = ({ // Fungsi PaginationPrevious didefinisikan sebagai arrow function.
  className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
  ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
}: React.ComponentProps<typeof PaginationLink>) => ( // Tipe props PaginationPrevious sama persis dengan PaginationLink (typeof komponen).
  // Elemen komponen PaginationLink; atribut: aria-label = nama untuk pembaca layar; size = pilihan ukuran; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // aria-label menjelaskan tombol ke pembaca layar; size="default" menimpa bawaan "icon" milik PaginationLink karena tombol ini berisi teks.
  <PaginationLink
    aria-label="Go to previous page"
    size="default"
    className={cn("gap-1 pl-2.5", className)}
    {...props}
  >
    {/* Elemen <ChevronLeft/> dalam satu baris; kelas: ukuran. */}
    <ChevronLeft className="h-4 w-4" />
    {/* Teks tampilan "Previous" di dalam span. */}
    <span>Previous</span>
  </PaginationLink>
);
PaginationPrevious.displayName = "PaginationPrevious"; // Nama tampilan PaginationPrevious untuk React DevTools dan pesan galat.

const PaginationNext = ({ className, ...props }: React.ComponentProps<typeof PaginationLink>) => ( // PaginationNext: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen komponen PaginationLink; atribut: aria-label = nama untuk pembaca layar; size = pilihan ukuran; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // aria-label untuk pembaca layar; size="default" menimpa bawaan "icon" karena tombol berisi teks "Next".
  <PaginationLink
    aria-label="Go to next page"
    size="default"
    className={cn("gap-1 pr-2.5", className)}
    {...props}
  >
    {/* Teks tampilan "Next" di dalam span. */}
    <span>Next</span>
    {/* Elemen <ChevronRight/> dalam satu baris; kelas: ukuran. */}
    <ChevronRight className="h-4 w-4" />
  </PaginationLink>
);
PaginationNext.displayName = "PaginationNext"; // Nama tampilan PaginationNext untuk React DevTools dan pesan galat.

const PaginationEllipsis = ({ className, ...props }: React.ComponentProps<"span">) => ( // PaginationEllipsis: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen HTML <span>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // aria-hidden (tanpa nilai = true) menyembunyikan seluruh span titik-titik ini dari pembaca layar.
  <span
    aria-hidden
    className={cn("flex h-9 w-9 items-center justify-center", className)}
    {...props}
  >
    {/* Elemen <MoreHorizontal/> dalam satu baris; kelas: ukuran. */}
    <MoreHorizontal className="h-4 w-4" />
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="sr-only">More pages</span>
  </span>
);
PaginationEllipsis.displayName = "PaginationEllipsis"; // Nama tampilan PaginationEllipsis untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/pagination".
  Pagination, // Ekspor Pagination dari file ini.
  PaginationContent, // Ekspor PaginationContent dari file ini.
  PaginationLink, // Ekspor PaginationLink dari file ini.
  PaginationItem, // Ekspor PaginationItem dari file ini.
  PaginationPrevious, // Ekspor PaginationPrevious dari file ini.
  PaginationNext, // Ekspor PaginationNext dari file ini.
  PaginationEllipsis, // Ekspor PaginationEllipsis dari file ini.
};
