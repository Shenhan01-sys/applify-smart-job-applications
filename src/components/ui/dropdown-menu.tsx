"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu"; // Primitive Radix "dropdown-menu" diimpor sebagai namespace DropdownMenuPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { Check, ChevronRight, Circle } from "lucide-react"; // Ikon Check, ChevronRight, Circle dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const DropdownMenu = DropdownMenuPrimitive.Root; // DropdownMenu hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger; // DropdownMenuTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DropdownMenuGroup = DropdownMenuPrimitive.Group; // DropdownMenuGroup hanya alias ke bagian Group dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DropdownMenuPortal = DropdownMenuPrimitive.Portal; // DropdownMenuPortal hanya alias ke bagian Portal dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DropdownMenuSub = DropdownMenuPrimitive.Sub; // DropdownMenuSub hanya alias ke bagian Sub dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup; // DropdownMenuRadioGroup hanya alias ke bagian RadioGroup dari Radix: dipakai apa adanya tanpa gaya tambahan.

const DropdownMenuSubTrigger = React.forwardRef< // Komponen DropdownMenuSubTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.SubTrigger>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, children, ...props }, ref) => ( // Fungsi render menerima className, inset, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian SubTrigger dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DropdownMenuPrimitive.SubTrigger
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent data-[state=open]:bg-accent [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
      inset && "pl-8", // inset: ruang kiri agar sejajar dengan butir berikon.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
    {/* Elemen <ChevronRight/> dalam satu baris; kelas: gaya Tailwind. */}
    <ChevronRight className="ml-auto" />
  </DropdownMenuPrimitive.SubTrigger>
));
DropdownMenuSubTrigger.displayName = DropdownMenuPrimitive.SubTrigger.displayName; // Nama tampilan DropdownMenuSubTrigger disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuSubContent = React.forwardRef< // Komponen DropdownMenuSubContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.SubContent>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubContent> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian SubContent dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DropdownMenuPrimitive.SubContent
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "z-50 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-dropdown-menu-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
DropdownMenuSubContent.displayName = DropdownMenuPrimitive.SubContent.displayName; // Nama tampilan DropdownMenuSubContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuContent = React.forwardRef< // Komponen DropdownMenuContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, sideOffset = 4, ...props }, ref) => ( // Fungsi render menerima className, sideOffset = 4, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender menu di body.
  <DropdownMenuPrimitive.Portal>
    {/* Merender bagian Content dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; sideOffset = jarak (px) dari elemen pemicu; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    {/* sideOffset = jarak panel menu dari tombol pemicu dalam piksel (bawaan 4). */}
    <DropdownMenuPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-dropdown-menu-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, animasi buka-tutup (data-state dari Radix).
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
));
DropdownMenuContent.displayName = DropdownMenuPrimitive.Content.displayName; // Nama tampilan DropdownMenuContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuItem = React.forwardRef< // Komponen DropdownMenuItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, ...props }, ref) => ( // Fungsi render menerima className, inset, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Item dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DropdownMenuPrimitive.Item
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&>svg]:size-4 [&>svg]:shrink-0", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
      inset && "pl-8", // inset: ruang kiri tambahan.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
DropdownMenuItem.displayName = DropdownMenuPrimitive.Item.displayName; // Nama tampilan DropdownMenuItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuCheckboxItem = React.forwardRef< // Komponen DropdownMenuCheckboxItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.CheckboxItem>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.CheckboxItem> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, checked, ...props }, ref) => ( // Fungsi render menerima className, children, checked, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian CheckboxItem dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); checked = status centang; sisa props pemanggil disebar ke elemen.
  // checked diteruskan ke Radix: true, false, atau "indeterminate"; tanda centang tampil sesuai nilai ini.
  <DropdownMenuPrimitive.CheckboxItem
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, tipografi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    checked={checked}
    {...props}
  >
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      {/* ItemIndicator hanya tampil bila dicentang. */}
      <DropdownMenuPrimitive.ItemIndicator>
        {/* Elemen <Check/> dalam satu baris; kelas: ukuran. */}
        <Check className="h-4 w-4" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
  </DropdownMenuPrimitive.CheckboxItem>
));
DropdownMenuCheckboxItem.displayName = DropdownMenuPrimitive.CheckboxItem.displayName; // Nama tampilan DropdownMenuCheckboxItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuRadioItem = React.forwardRef< // Komponen DropdownMenuRadioItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.RadioItem>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.RadioItem> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian RadioItem dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DropdownMenuPrimitive.RadioItem
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, tipografi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      {/* ItemIndicator hanya tampil bila pilihan radio terpilih. */}
      <DropdownMenuPrimitive.ItemIndicator>
        {/* Elemen <Circle/> dalam satu baris; kelas: ukuran. */}
        <Circle className="h-2 w-2 fill-current" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
  </DropdownMenuPrimitive.RadioItem>
));
DropdownMenuRadioItem.displayName = DropdownMenuPrimitive.RadioItem.displayName; // Nama tampilan DropdownMenuRadioItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuLabel = React.forwardRef< // Komponen DropdownMenuLabel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.Label>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Label> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, ...props }, ref) => ( // Fungsi render menerima className, inset, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Label dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DropdownMenuPrimitive.Label
    ref={ref}
    className={cn("px-2 py-1.5 text-sm font-semibold", inset && "pl-8", className)}
    {...props}
  />
));
DropdownMenuLabel.displayName = DropdownMenuPrimitive.Label.displayName; // Nama tampilan DropdownMenuLabel disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuSeparator = React.forwardRef< // Komponen DropdownMenuSeparator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof DropdownMenuPrimitive.Separator>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Separator dari Radix (DropdownMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
DropdownMenuSeparator.displayName = DropdownMenuPrimitive.Separator.displayName; // Nama tampilan DropdownMenuSeparator disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const DropdownMenuShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => { // DropdownMenuShortcut: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  return ( // Kembalikan JSX komponen.
    <span className={cn("ml-auto text-xs tracking-widest opacity-60", className)} {...props} /> // Elemen <span/> dalam satu baris; kelas: tipografi.
  );
};
DropdownMenuShortcut.displayName = "DropdownMenuShortcut"; // Nama tampilan DropdownMenuShortcut untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/dropdown-menu".
  DropdownMenu, // Ekspor DropdownMenu dari file ini.
  DropdownMenuTrigger, // Ekspor DropdownMenuTrigger dari file ini.
  DropdownMenuContent, // Ekspor DropdownMenuContent dari file ini.
  DropdownMenuItem, // Ekspor DropdownMenuItem dari file ini.
  DropdownMenuCheckboxItem, // Ekspor DropdownMenuCheckboxItem dari file ini.
  DropdownMenuRadioItem, // Ekspor DropdownMenuRadioItem dari file ini.
  DropdownMenuLabel, // Ekspor DropdownMenuLabel dari file ini.
  DropdownMenuSeparator, // Ekspor DropdownMenuSeparator dari file ini.
  DropdownMenuShortcut, // Ekspor DropdownMenuShortcut dari file ini.
  DropdownMenuGroup, // Ekspor DropdownMenuGroup dari file ini.
  DropdownMenuPortal, // Ekspor DropdownMenuPortal dari file ini.
  DropdownMenuSub, // Ekspor DropdownMenuSub dari file ini.
  DropdownMenuSubContent, // Ekspor DropdownMenuSubContent dari file ini.
  DropdownMenuSubTrigger, // Ekspor DropdownMenuSubTrigger dari file ini.
  DropdownMenuRadioGroup, // Ekspor DropdownMenuRadioGroup dari file ini.
};
