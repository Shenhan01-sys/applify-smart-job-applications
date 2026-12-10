// KOMPONEN UI shadcn/ui: navigation-menu. Fungsi: menu navigasi bersub-panel.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: navigation-menu (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/navigation-menu". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as NavigationMenuPrimitive from "@radix-ui/react-navigation-menu"; // Primitive Radix "navigation-menu" diimpor sebagai namespace NavigationMenuPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { cva } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.
import { ChevronDown } from "lucide-react"; // Ikon ChevronDown dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const NavigationMenu = React.forwardRef< // Komponen NavigationMenu dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof NavigationMenuPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (NavigationMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <NavigationMenuPrimitive.Root
    ref={ref}
    className={cn("relative z-10 flex max-w-max flex-1 items-center justify-center", className)}
    {...props}
  >
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
    {/* Elemen <NavigationMenuViewport/> dalam satu baris. */}
    <NavigationMenuViewport />
  </NavigationMenuPrimitive.Root>
));
NavigationMenu.displayName = NavigationMenuPrimitive.Root.displayName; // Nama tampilan NavigationMenu disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const NavigationMenuList = React.forwardRef< // Komponen NavigationMenuList dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof NavigationMenuPrimitive.List>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.List> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian List dari Radix (NavigationMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <NavigationMenuPrimitive.List
    ref={ref}
    className={cn("group flex flex-1 list-none items-center justify-center space-x-1", className)}
    {...props}
  />
));
NavigationMenuList.displayName = NavigationMenuPrimitive.List.displayName; // Nama tampilan NavigationMenuList disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const NavigationMenuItem = NavigationMenuPrimitive.Item; // NavigationMenuItem hanya alias ke bagian Item dari Radix: dipakai apa adanya tanpa gaya tambahan.

const navigationMenuTriggerStyle = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "group inline-flex h-9 w-max items-center justify-center rounded-md bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground focus:outline-none disabled:pointer-events-none disabled:opacity-50 data-[state=open]:text-accent-foreground data-[state=open]:bg-accent/50 data-[state=open]:hover:bg-accent data-[state=open]:focus:bg-accent", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
);

const NavigationMenuTrigger = React.forwardRef< // Komponen NavigationMenuTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof NavigationMenuPrimitive.Trigger>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Trigger> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Trigger dari Radix (NavigationMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // navigationMenuTriggerStyle() memberi gaya tombol; kelas "group" memungkinkan ikon panah di dalamnya bereaksi pada status buka lewat group-data-[state=open].
  <NavigationMenuPrimitive.Trigger
    ref={ref}
    className={cn(navigationMenuTriggerStyle(), "group", className)}
    {...props}
  >
    {/* Teks menu dari pemanggil; {" "} menambah satu spasi sebelum ikon. */}
    {children}{" "}
    {/* Elemen komponen ChevronDown; atribut: className digabung lewat cn(); aria-hidden. */}
    {/* ikon panah berputar 180 derajat saat menu terbuka; aria-hidden karena hanya hiasan. */}
    <ChevronDown
      className="relative top-[1px] ml-1 h-3 w-3 transition duration-300 group-data-[state=open]:rotate-180"
      aria-hidden="true"
    />
  </NavigationMenuPrimitive.Trigger>
));
NavigationMenuTrigger.displayName = NavigationMenuPrimitive.Trigger.displayName; // Nama tampilan NavigationMenuTrigger disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const NavigationMenuContent = React.forwardRef< // Komponen NavigationMenuContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof NavigationMenuPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Content dari Radix (NavigationMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <NavigationMenuPrimitive.Content
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "left-0 top-0 w-full data-[motion^=from-]:animate-in data-[motion^=to-]:animate-out data-[motion^=from-]:fade-in data-[motion^=to-]:fade-out data-[motion=from-end]:slide-in-from-right-52 data-[motion=from-start]:slide-in-from-left-52 data-[motion=to-end]:slide-out-to-right-52 data-[motion=to-start]:slide-out-to-left-52 md:absolute md:w-auto ", // Kelas Tailwind: posisi dan lapisan, ukuran, animasi buka-tutup (data-state dari Radix), penyesuaian responsif.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
NavigationMenuContent.displayName = NavigationMenuPrimitive.Content.displayName; // Nama tampilan NavigationMenuContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const NavigationMenuLink = NavigationMenuPrimitive.Link; // NavigationMenuLink hanya alias ke bagian Link dari Radix: dipakai apa adanya tanpa gaya tambahan.

const NavigationMenuViewport = React.forwardRef< // Komponen NavigationMenuViewport dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof NavigationMenuPrimitive.Viewport>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Viewport> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen HTML <div>; atribut: tanpa atribut tambahan.
  <div className={cn("absolute left-0 top-full flex justify-center")}>
    {/* Merender bagian Viewport dari Radix (NavigationMenuPrimitive); atribut: className digabung lewat cn(); ref diteruskan dari forwardRef; sisa props pemanggil disebar ke elemen. */}
    <NavigationMenuPrimitive.Viewport
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "origin-top-center relative mt-1.5 h-[var(--radix-navigation-menu-viewport-height)] w-full overflow-hidden rounded-md border bg-popover text-popover-foreground shadow data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-90 md:w-[var(--radix-navigation-menu-viewport-width)]", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      ref={ref}
      {...props}
    />
  </div>
));
NavigationMenuViewport.displayName = NavigationMenuPrimitive.Viewport.displayName; // Nama tampilan NavigationMenuViewport disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const NavigationMenuIndicator = React.forwardRef< // Komponen NavigationMenuIndicator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof NavigationMenuPrimitive.Indicator>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Indicator> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Indicator dari Radix (NavigationMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <NavigationMenuPrimitive.Indicator
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "top-full z-[1] flex h-1.5 items-end justify-center overflow-hidden data-[state=visible]:animate-in data-[state=hidden]:animate-out data-[state=hidden]:fade-out data-[state=visible]:fade-in", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, animasi buka-tutup (data-state dari Radix), luapan teks.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* Elemen <div/> dalam satu baris; kelas: posisi dan lapisan, ukuran, warna dan tepi, sudut dan bayangan. */}
    <div className="relative top-[60%] h-2 w-2 rotate-45 rounded-tl-sm bg-border shadow-md" />
  </NavigationMenuPrimitive.Indicator>
));
NavigationMenuIndicator.displayName = NavigationMenuPrimitive.Indicator.displayName; // Nama tampilan NavigationMenuIndicator disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/navigation-menu".
  navigationMenuTriggerStyle, // Ekspor navigationMenuTriggerStyle dari file ini.
  NavigationMenu, // Ekspor NavigationMenu dari file ini.
  NavigationMenuList, // Ekspor NavigationMenuList dari file ini.
  NavigationMenuItem, // Ekspor NavigationMenuItem dari file ini.
  NavigationMenuContent, // Ekspor NavigationMenuContent dari file ini.
  NavigationMenuTrigger, // Ekspor NavigationMenuTrigger dari file ini.
  NavigationMenuLink, // Ekspor NavigationMenuLink dari file ini.
  NavigationMenuIndicator, // Ekspor NavigationMenuIndicator dari file ini.
  NavigationMenuViewport, // Ekspor NavigationMenuViewport dari file ini.
};
