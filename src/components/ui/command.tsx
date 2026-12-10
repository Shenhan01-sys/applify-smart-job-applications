"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { type DialogProps } from "@radix-ui/react-dialog"; // Impor { type DialogProps } dari "@radix-ui/react-dialog".
import { Command as CommandPrimitive } from "cmdk"; // Impor { Command as CommandPrimitive } dari "cmdk".
import { Search } from "lucide-react"; // Ikon Search dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { Dialog, DialogContent } from "@/components/ui/dialog"; // Impor { Dialog, DialogContent } dari "@/components/ui/dialog".

const Command = React.forwardRef< // Komponen Command dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CommandPrimitive>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CommandPrimitive> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen komponen CommandPrimitive; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <CommandPrimitive
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi, sudut dan bayangan, luapan teks.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
Command.displayName = CommandPrimitive.displayName; // Nama tampilan disalin dari Radix.

const CommandDialog = ({ children, ...props }: DialogProps) => { // Fungsi CommandDialog didefinisikan sebagai arrow function.
  return ( // Kembalikan JSX komponen.
    // Elemen komponen Dialog; atribut: tanpa atribut tambahan.
    <Dialog {...props}>
      {/* Elemen komponen DialogContent; atribut: tanpa atribut tambahan. */}
      <DialogContent className="overflow-hidden p-0">
        {/* Elemen komponen Command; atribut: tanpa atribut tambahan. */}
        <Command className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-group]]:px-2 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5">
          {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
          {children}
        </Command>
      </DialogContent>
    </Dialog>
  );
};

const CommandInput = React.forwardRef< // Komponen CommandInput dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CommandPrimitive.Input>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen HTML <div>; atribut: tanpa atribut tambahan.
  <div className="flex items-center border-b px-3" cmdk-input-wrapper="">
    {/* Elemen <Search/> dalam satu baris; kelas: ukuran. */}
    <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
    {/* Merender bagian Input dari Radix (CommandPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    <CommandPrimitive.Input
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  </div>
));

CommandInput.displayName = CommandPrimitive.Input.displayName; // Nama tampilan CommandInput disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const CommandList = React.forwardRef< // Komponen CommandList dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CommandPrimitive.List>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.List> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian List dari Radix (CommandPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <CommandPrimitive.List
    ref={ref}
    className={cn("max-h-[300px] overflow-y-auto overflow-x-hidden", className)}
    {...props}
  />
));

CommandList.displayName = CommandPrimitive.List.displayName; // Nama tampilan CommandList disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const CommandEmpty = React.forwardRef< // Komponen CommandEmpty dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CommandPrimitive.Empty>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>((props, ref) => ( // forwardRef: props berisi props pemanggil, ref diteruskan ke elemen daftar.
  <CommandPrimitive.Empty ref={ref} className="py-6 text-center text-sm" {...props} /> // Merender bagian Empty dari Radix (CommandPrimitive); atribut: tanpa atribut tambahan.
));

CommandEmpty.displayName = CommandPrimitive.Empty.displayName; // Nama tampilan CommandEmpty disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const CommandGroup = React.forwardRef< // Komponen CommandGroup dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CommandPrimitive.Group>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Group dari Radix (CommandPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <CommandPrimitive.Group
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground", // Kelas Tailwind: jarak, warna dan tepi, tipografi, selector anak, luapan teks.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));

CommandGroup.displayName = CommandPrimitive.Group.displayName; // Nama tampilan CommandGroup disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const CommandSeparator = React.forwardRef< // Komponen CommandSeparator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CommandPrimitive.Separator>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Separator> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Separator dari Radix (CommandPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <CommandPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 h-px bg-border", className)}
    {...props}
  />
));
CommandSeparator.displayName = CommandPrimitive.Separator.displayName; // Nama tampilan CommandSeparator disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const CommandItem = React.forwardRef< // Komponen CommandItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof CommandPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Item dari Radix (CommandPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <CommandPrimitive.Item
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default gap-2 select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));

CommandItem.displayName = CommandPrimitive.Item.displayName; // Nama tampilan CommandItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const CommandShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => { // CommandShortcut: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  return ( // Kembalikan JSX komponen.
    // Elemen HTML <span>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <span
      className={cn("ml-auto text-xs tracking-widest text-muted-foreground", className)}
      {...props}
    />
  );
};
CommandShortcut.displayName = "CommandShortcut"; // Nama tampilan CommandShortcut untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/command".
  Command, // Ekspor Command dari file ini.
  CommandDialog, // Ekspor CommandDialog dari file ini.
  CommandInput, // Ekspor CommandInput dari file ini.
  CommandList, // Ekspor CommandList dari file ini.
  CommandEmpty, // Ekspor CommandEmpty dari file ini.
  CommandGroup, // Ekspor CommandGroup dari file ini.
  CommandItem, // Ekspor CommandItem dari file ini.
  CommandShortcut, // Ekspor CommandShortcut dari file ini.
  CommandSeparator, // Ekspor CommandSeparator dari file ini.
};
