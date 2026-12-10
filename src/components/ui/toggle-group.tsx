"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group"; // Primitive Radix "toggle-group" diimpor sebagai namespace ToggleGroupPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { type VariantProps } from "class-variance-authority"; // Impor { type VariantProps } dari "class-variance-authority".

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { toggleVariants } from "@/components/ui/toggle"; // Impor { toggleVariants } dari "@/components/ui/toggle".

const ToggleGroupContext = React.createContext<VariantProps<typeof toggleVariants>>({ // Konteks React ToggleGroupContext: cara induk membagikan nilai ke komponen anak tanpa props berantai.
  size: "default", // Properti size = "default".
  variant: "default", // Properti variant = "default".
});

const ToggleGroup = React.forwardRef< // Komponen ToggleGroup dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ToggleGroupPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Root> & // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    VariantProps<typeof toggleVariants> // Argumen tipe generik forwardRef: tipe props komponen.
>(({ className, variant, size, children, ...props }, ref) => ( // Fungsi render menerima className, variant, size, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (ToggleGroupPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ToggleGroupPrimitive.Root
    ref={ref}
    className={cn("flex items-center justify-center gap-1", className)}
    {...props}
  >
    {/* Provider membagikan variant dan size ke semua ToggleGroupItem tanpa mengoper props satu per satu. */}
    <ToggleGroupContext.Provider value={{ variant, size }}>{children}</ToggleGroupContext.Provider>
  </ToggleGroupPrimitive.Root>
));

ToggleGroup.displayName = ToggleGroupPrimitive.Root.displayName; // Nama tampilan ToggleGroup disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ToggleGroupItem = React.forwardRef< // Komponen ToggleGroupItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ToggleGroupPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Item> & // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    VariantProps<typeof toggleVariants> // Argumen tipe generik forwardRef: tipe props komponen.
>(({ className, children, variant, size, ...props }, ref) => { // Fungsi render menerima className, children, variant, size, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const context = React.useContext(ToggleGroupContext); // Baca nilai konteks ToggleGroupContext ke context.

  return ( // Kembalikan JSX komponen.
    // Merender bagian Item dari Radix (ToggleGroupPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <ToggleGroupPrimitive.Item
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        toggleVariants({ // toggleVariants() merakit kelas tombol dari variant dan size.
          variant: context.variant || variant, // Properti variant = context.variant || variant.
          size: context.size || size, // Properti size = context.size || size.
        }),
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    >
      {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
      {children}
    </ToggleGroupPrimitive.Item>
  );
});

ToggleGroupItem.displayName = ToggleGroupPrimitive.Item.displayName; // Nama tampilan ToggleGroupItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

export { ToggleGroup, ToggleGroupItem }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/toggle-group".
