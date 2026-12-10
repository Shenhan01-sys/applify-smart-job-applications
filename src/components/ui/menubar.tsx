// KOMPONEN UI shadcn/ui: menubar. Fungsi: bilah menu ala aplikasi desktop.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: menubar (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/menubar". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as MenubarPrimitive from "@radix-ui/react-menubar"; // Primitive Radix "menubar" diimpor sebagai namespace MenubarPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { Check, ChevronRight, Circle } from "lucide-react"; // Ikon Check, ChevronRight, Circle dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

function MenubarMenu({ ...props }: React.ComponentProps<typeof MenubarPrimitive.Menu>) { // Fungsi komponen MenubarMenu (deklarasi biasa, bukan forwardRef).
  return <MenubarPrimitive.Menu {...props} />; // Kembalikan <MenubarPrimitive.Menu {...props} />.
}

function MenubarGroup({ ...props }: React.ComponentProps<typeof MenubarPrimitive.Group>) { // Fungsi komponen MenubarGroup (deklarasi biasa, bukan forwardRef).
  return <MenubarPrimitive.Group {...props} />; // Kembalikan <MenubarPrimitive.Group {...props} />.
}

function MenubarPortal({ ...props }: React.ComponentProps<typeof MenubarPrimitive.Portal>) { // Fungsi komponen MenubarPortal (deklarasi biasa, bukan forwardRef).
  return <MenubarPrimitive.Portal {...props} />; // Kembalikan <MenubarPrimitive.Portal {...props} />.
}

function MenubarRadioGroup({ ...props }: React.ComponentProps<typeof MenubarPrimitive.RadioGroup>) { // Fungsi komponen MenubarRadioGroup (deklarasi biasa, bukan forwardRef).
  return <MenubarPrimitive.RadioGroup {...props} />; // Kembalikan <MenubarPrimitive.RadioGroup {...props} />.
}

function MenubarSub({ ...props }: React.ComponentProps<typeof MenubarPrimitive.Sub>) { // Fungsi komponen MenubarSub (deklarasi biasa, bukan forwardRef).
  return <MenubarPrimitive.Sub data-slot="menubar-sub" {...props} />; // Kembalikan <MenubarPrimitive.Sub data-slot="menubar-sub" {...props} />.
}

const Menubar = React.forwardRef< // Komponen Menubar dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Root dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.Root
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex h-9 items-center space-x-1 rounded-md border bg-background p-1 shadow-sm", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, sudut dan bayangan.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
Menubar.displayName = MenubarPrimitive.Root.displayName; // Nama tampilan Menubar disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarTrigger = React.forwardRef< // Komponen MenubarTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.Trigger>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Trigger> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Trigger dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.Trigger
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex cursor-default select-none items-center rounded-sm px-3 py-1 text-sm font-medium outline-none focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground", // Kelas Tailwind: tata letak flex atau grid, jarak, warna dan tepi, tipografi, sudut dan bayangan, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
MenubarTrigger.displayName = MenubarPrimitive.Trigger.displayName; // Nama tampilan MenubarTrigger disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarSubTrigger = React.forwardRef< // Komponen MenubarSubTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.SubTrigger>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.SubTrigger> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, children, ...props }, ref) => ( // Fungsi render menerima className, inset, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian SubTrigger dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.SubTrigger
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground", // Kelas Tailwind: tata letak flex atau grid, jarak, warna dan tepi, tipografi, sudut dan bayangan, dan lainnya.
      inset && "pl-8", // inset: beri ruang kiri agar sejajar dengan butir yang punya ikon.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
    {/* Elemen <ChevronRight/> dalam satu baris; kelas: ukuran. */}
    <ChevronRight className="ml-auto h-4 w-4" />
  </MenubarPrimitive.SubTrigger>
));
MenubarSubTrigger.displayName = MenubarPrimitive.SubTrigger.displayName; // Nama tampilan MenubarSubTrigger disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarSubContent = React.forwardRef< // Komponen MenubarSubContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.SubContent>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.SubContent> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian SubContent dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.SubContent
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "z-50 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-menubar-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
MenubarSubContent.displayName = MenubarPrimitive.SubContent.displayName; // Nama tampilan MenubarSubContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarContent = React.forwardRef< // Komponen MenubarContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, align = "start", alignOffset = -4, sideOffset = 8, ...props }, ref) => ( // Fungsi render menerima className, align = "start", alignOffset = -4, sideOffset = 8, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender panel menu di body.
  <MenubarPrimitive.Portal>
    {/* Merender bagian Content dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; align = perataan terhadap pemicu; alignOffset; sideOffset = jarak (px) dari elemen pemicu; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    {/* align (bawaan "start"), alignOffset (bawaan -4) dan sideOffset (bawaan 8) mengatur posisi panel menu terhadap tombolnya, dalam piksel. */}
    <MenubarPrimitive.Content
      ref={ref}
      align={align}
      alignOffset={alignOffset}
      sideOffset={sideOffset}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "z-50 min-w-[12rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-menubar-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  </MenubarPrimitive.Portal>
));
MenubarContent.displayName = MenubarPrimitive.Content.displayName; // Nama tampilan MenubarContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarItem = React.forwardRef< // Komponen MenubarItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Item> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, ...props }, ref) => ( // Fungsi render menerima className, inset, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Item dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.Item
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, tipografi, dan lainnya.
      inset && "pl-8", // inset: ruang kiri tambahan.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
MenubarItem.displayName = MenubarPrimitive.Item.displayName; // Nama tampilan MenubarItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarCheckboxItem = React.forwardRef< // Komponen MenubarCheckboxItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.CheckboxItem>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.CheckboxItem> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, checked, ...props }, ref) => ( // Fungsi render menerima className, children, checked, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian CheckboxItem dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); checked = status centang; sisa props pemanggil disebar ke elemen.
  // checked diteruskan ke Radix: true, false, atau "indeterminate"; tanda centang tampil sesuai nilai ini.
  <MenubarPrimitive.CheckboxItem
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, tipografi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    checked={checked}
    {...props}
  >
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      {/* ItemIndicator hanya tampil bila kotak dicentang. */}
      <MenubarPrimitive.ItemIndicator>
        {/* Elemen <Check/> dalam satu baris; kelas: ukuran. */}
        <Check className="h-4 w-4" />
      </MenubarPrimitive.ItemIndicator>
    </span>
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
  </MenubarPrimitive.CheckboxItem>
));
MenubarCheckboxItem.displayName = MenubarPrimitive.CheckboxItem.displayName; // Nama tampilan MenubarCheckboxItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarRadioItem = React.forwardRef< // Komponen MenubarRadioItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.RadioItem>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.RadioItem> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian RadioItem dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.RadioItem
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, tipografi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      {/* ItemIndicator hanya tampil bila pilihan radio ini terpilih. */}
      <MenubarPrimitive.ItemIndicator>
        {/* Elemen <Circle/> dalam satu baris; kelas: ukuran. */}
        <Circle className="h-4 w-4 fill-current" />
      </MenubarPrimitive.ItemIndicator>
    </span>
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
  </MenubarPrimitive.RadioItem>
));
MenubarRadioItem.displayName = MenubarPrimitive.RadioItem.displayName; // Nama tampilan MenubarRadioItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarLabel = React.forwardRef< // Komponen MenubarLabel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.Label>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Label> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, ...props }, ref) => ( // Fungsi render menerima className, inset, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Label dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.Label
    ref={ref}
    className={cn("px-2 py-1.5 text-sm font-semibold", inset && "pl-8", className)}
    {...props}
  />
));
MenubarLabel.displayName = MenubarPrimitive.Label.displayName; // Nama tampilan MenubarLabel disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarSeparator = React.forwardRef< // Komponen MenubarSeparator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof MenubarPrimitive.Separator>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Separator> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Separator dari Radix (MenubarPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <MenubarPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
MenubarSeparator.displayName = MenubarPrimitive.Separator.displayName; // Nama tampilan MenubarSeparator disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const MenubarShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => { // MenubarShortcut: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  return ( // Kembalikan JSX komponen.
    // Elemen HTML <span>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <span
      className={cn("ml-auto text-xs tracking-widest text-muted-foreground", className)}
      {...props}
    />
  );
};
// STATUS UAT-069: DIPERBAIKI 2026-12-10 | unit+integrasi LOLOS (tsc, tes penuh frontend) | E2E BELUM
MenubarShortcut.displayName = "MenubarShortcut"; // Nama komponen di React DevTools dan pesan galat. Dulu tertulis displayname (n kecil) dari templat shadcn, sehingga React mengabaikannya.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/menubar".
  Menubar, // Ekspor Menubar dari file ini.
  MenubarMenu, // Ekspor MenubarMenu dari file ini.
  MenubarTrigger, // Ekspor MenubarTrigger dari file ini.
  MenubarContent, // Ekspor MenubarContent dari file ini.
  MenubarItem, // Ekspor MenubarItem dari file ini.
  MenubarSeparator, // Ekspor MenubarSeparator dari file ini.
  MenubarLabel, // Ekspor MenubarLabel dari file ini.
  MenubarCheckboxItem, // Ekspor MenubarCheckboxItem dari file ini.
  MenubarRadioGroup, // Ekspor MenubarRadioGroup dari file ini.
  MenubarRadioItem, // Ekspor MenubarRadioItem dari file ini.
  MenubarPortal, // Ekspor MenubarPortal dari file ini.
  MenubarSubContent, // Ekspor MenubarSubContent dari file ini.
  MenubarSubTrigger, // Ekspor MenubarSubTrigger dari file ini.
  MenubarGroup, // Ekspor MenubarGroup dari file ini.
  MenubarSub, // Ekspor MenubarSub dari file ini.
  MenubarShortcut, // Ekspor MenubarShortcut dari file ini.
};
