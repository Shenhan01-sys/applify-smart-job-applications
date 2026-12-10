"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as SelectPrimitive from "@radix-ui/react-select"; // Primitive Radix "select" diimpor sebagai namespace SelectPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { Check, ChevronDown, ChevronUp } from "lucide-react"; // Ikon Check, ChevronDown, ChevronUp dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const Select = SelectPrimitive.Root; // Select hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const SelectGroup = SelectPrimitive.Group; // SelectGroup hanya alias ke bagian Group dari Radix: dipakai apa adanya tanpa gaya tambahan.

const SelectValue = SelectPrimitive.Value; // SelectValue hanya alias ke bagian Value dari Radix: dipakai apa adanya tanpa gaya tambahan.

const SelectTrigger = React.forwardRef< // Komponen SelectTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SelectPrimitive.Trigger>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Trigger dari Radix (SelectPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex h-9 w-full items-center justify-between whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm ring-offset-background data-[placeholder]:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
    {/* Merender bagian Icon dari Radix (SelectPrimitive); atribut: tanpa atribut tambahan. */}
    <SelectPrimitive.Icon asChild>
      {/* Elemen <ChevronDown/> dalam satu baris; kelas: ukuran. */}
      <ChevronDown className="h-4 w-4 opacity-50" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName; // Nama tampilan SelectTrigger disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SelectScrollUpButton = React.forwardRef< // Komponen SelectScrollUpButton dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian ScrollUpButton dari Radix (SelectPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    {/* Elemen <ChevronUp/> dalam satu baris; kelas: ukuran. */}
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName; // Nama tampilan SelectScrollUpButton disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SelectScrollDownButton = React.forwardRef< // Komponen SelectScrollDownButton dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian ScrollDownButton dari Radix (SelectPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    {/* Elemen <ChevronDown/> dalam satu baris; kelas: ukuran. */}
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName; // Nama tampilan SelectScrollDownButton disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SelectContent = React.forwardRef< // Komponen SelectContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SelectPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, position = "popper", ...props }, ref) => ( // Fungsi render menerima className, children, position = "popper", ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender daftar pilihan di body, di atas elemen lain.
  <SelectPrimitive.Portal>
    {/* Merender bagian Content dari Radix (SelectPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); position; sisa props pemanggil disebar ke elemen. */}
    {/* position diteruskan ke Radix: "popper" (bawaan di sini) menempelkan daftar di sekitar tombol seperti dropdown biasa. */}
    <SelectPrimitive.Content
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "relative z-50 max-h-(--radix-select-content-available-height) min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-select-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, warna dan tepi, sudut dan bayangan, animasi buka-tutup (data-state dari Radix), dan lainnya.
        position === "popper" && // Kelas geser 1 unit dipakai hanya pada mode popper.
          "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1", // Kelas Tailwind: gaya Tailwind.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      position={position}
      {...props}
    >
      {/* Elemen <SelectScrollUpButton/> dalam satu baris. */}
      <SelectScrollUpButton />
      {/* Merender bagian Viewport dari Radix (SelectPrimitive); atribut: className digabung lewat cn(). */}
      <SelectPrimitive.Viewport
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "p-1", // Padding dalam daftar.
          position === "popper" && // Pada mode popper, tinggi dan lebar mengikuti ukuran tombol pemicu.
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]", // Kelas Tailwind: ukuran.
        )}
      >
        {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
        {children}
      </SelectPrimitive.Viewport>
      {/* Elemen <SelectScrollDownButton/> dalam satu baris. */}
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName; // Nama tampilan SelectContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SelectLabel = React.forwardRef< // Komponen SelectLabel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SelectPrimitive.Label>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Label dari Radix (SelectPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SelectPrimitive.Label
    ref={ref}
    className={cn("px-2 py-1.5 text-sm font-semibold", className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName; // Nama tampilan SelectLabel disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SelectItem = React.forwardRef< // Komponen SelectItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SelectPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Item dari Radix (SelectPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SelectPrimitive.Item
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
      {/* ItemIndicator hanya tampil bila butir ini terpilih. */}
      <SelectPrimitive.ItemIndicator>
        {/* Elemen <Check/> dalam satu baris; kelas: ukuran. */}
        <Check className="h-4 w-4" />
      </SelectPrimitive.ItemIndicator>
    </span>
    {/* ItemText = teks butir; teks ini juga yang muncul di tombol Select setelah dipilih. */}
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName; // Nama tampilan SelectItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const SelectSeparator = React.forwardRef< // Komponen SelectSeparator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof SelectPrimitive.Separator>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Separator dari Radix (SelectPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <SelectPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName; // Nama tampilan SelectSeparator disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/select".
  Select, // Ekspor Select dari file ini.
  SelectGroup, // Ekspor SelectGroup dari file ini.
  SelectValue, // Ekspor SelectValue dari file ini.
  SelectTrigger, // Ekspor SelectTrigger dari file ini.
  SelectContent, // Ekspor SelectContent dari file ini.
  SelectLabel, // Ekspor SelectLabel dari file ini.
  SelectItem, // Ekspor SelectItem dari file ini.
  SelectSeparator, // Ekspor SelectSeparator dari file ini.
  SelectScrollUpButton, // Ekspor SelectScrollUpButton dari file ini.
  SelectScrollDownButton, // Ekspor SelectScrollDownButton dari file ini.
};
