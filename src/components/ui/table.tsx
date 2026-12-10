// KOMPONEN UI shadcn/ui: table. Fungsi: tabel HTML bergaya.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/table". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Table = React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>( // Komponen Table dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <div>; atribut: tanpa atribut tambahan.
    <div className="relative w-full overflow-auto">
      {/* Elemen <table/> dalam satu baris; kelas: ukuran, tipografi. */}
      <table ref={ref} className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  ),
);
Table.displayName = "Table"; // Nama tampilan Table untuk React DevTools dan pesan galat.

const TableHeader = React.forwardRef< // Komponen TableHeader dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLTableSectionElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLTableSectionElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <thead ref={ref} className={cn("[&_tr]:border-b", className)} {...props} /> // Elemen <thead/> dalam satu baris; kelas: warna dan tepi, selector anak.
));
TableHeader.displayName = "TableHeader"; // Nama tampilan TableHeader untuk React DevTools dan pesan galat.

const TableBody = React.forwardRef< // Komponen TableBody dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLTableSectionElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLTableSectionElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <tbody ref={ref} className={cn("[&_tr:last-child]:border-0", className)} {...props} /> // Elemen <tbody/> dalam satu baris; kelas: warna dan tepi, selector anak.
));
TableBody.displayName = "TableBody"; // Nama tampilan TableBody untuk React DevTools dan pesan galat.

const TableFooter = React.forwardRef< // Komponen TableFooter dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLTableSectionElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLTableSectionElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen HTML <tfoot>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <tfoot
    ref={ref}
    className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
    {...props}
  />
));
TableFooter.displayName = "TableFooter"; // Nama tampilan TableFooter untuk React DevTools dan pesan galat.

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>( // Komponen TableRow dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <tr>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <tr
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted", // Kelas Tailwind: warna dan tepi, animasi buka-tutup (data-state dari Radix), gaya hover.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  ),
);
TableRow.displayName = "TableRow"; // Nama tampilan TableRow untuk React DevTools dan pesan galat.

const TableHead = React.forwardRef< // Komponen TableHead dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLTableCellElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ThHTMLAttributes<HTMLTableCellElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen HTML <th>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <th
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "h-10 px-2 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]", // Kelas Tailwind: ukuran, jarak, warna dan tepi, tipografi, selector anak.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead"; // Nama tampilan TableHead untuk React DevTools dan pesan galat.

const TableCell = React.forwardRef< // Komponen TableCell dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLTableCellElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.TdHTMLAttributes<HTMLTableCellElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen HTML <td>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <td
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "p-2 align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]", // Kelas Tailwind: jarak, selector anak.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
TableCell.displayName = "TableCell"; // Nama tampilan TableCell untuk React DevTools dan pesan galat.

const TableCaption = React.forwardRef< // Komponen TableCaption dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLTableCaptionElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLTableCaptionElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <caption ref={ref} className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} /> // Elemen <caption/> dalam satu baris; kelas: jarak, warna dan tepi, tipografi.
));
TableCaption.displayName = "TableCaption"; // Nama tampilan TableCaption untuk React DevTools dan pesan galat.

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/table".
