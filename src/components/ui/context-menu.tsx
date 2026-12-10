// KOMPONEN UI shadcn/ui: context-menu. Fungsi: menu klik-kanan.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: context-menu (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/context-menu". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as ContextMenuPrimitive from "@radix-ui/react-context-menu"; // Primitive Radix "context-menu" diimpor sebagai namespace ContextMenuPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { Check, ChevronRight, Circle } from "lucide-react"; // Ikon Check, ChevronRight, Circle dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const ContextMenu = ContextMenuPrimitive.Root; // ContextMenu hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ContextMenuTrigger = ContextMenuPrimitive.Trigger; // ContextMenuTrigger hanya alias ke bagian Trigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ContextMenuGroup = ContextMenuPrimitive.Group; // ContextMenuGroup hanya alias ke bagian Group dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ContextMenuPortal = ContextMenuPrimitive.Portal; // ContextMenuPortal hanya alias ke bagian Portal dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ContextMenuSub = ContextMenuPrimitive.Sub; // ContextMenuSub hanya alias ke bagian Sub dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ContextMenuRadioGroup = ContextMenuPrimitive.RadioGroup; // ContextMenuRadioGroup hanya alias ke bagian RadioGroup dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ContextMenuSubTrigger = React.forwardRef< // Komponen ContextMenuSubTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.SubTrigger>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubTrigger> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, children, ...props }, ref) => ( // Fungsi render menerima className, inset, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian SubTrigger dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ContextMenuPrimitive.SubTrigger
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground", // Kelas Tailwind: tata letak flex atau grid, jarak, warna dan tepi, tipografi, sudut dan bayangan, dan lainnya.
      inset && "pl-8", // inset: ruang kiri agar sejajar dengan butir berikon.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
    {/* Elemen <ChevronRight/> dalam satu baris; kelas: ukuran. */}
    <ChevronRight className="ml-auto h-4 w-4" />
  </ContextMenuPrimitive.SubTrigger>
));
ContextMenuSubTrigger.displayName = ContextMenuPrimitive.SubTrigger.displayName; // Nama tampilan ContextMenuSubTrigger disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuSubContent = React.forwardRef< // Komponen ContextMenuSubContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.SubContent>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubContent> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian SubContent dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ContextMenuPrimitive.SubContent
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "z-50 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-context-menu-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
ContextMenuSubContent.displayName = ContextMenuPrimitive.SubContent.displayName; // Nama tampilan ContextMenuSubContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuContent = React.forwardRef< // Komponen ContextMenuContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.Content>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Content> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Portal merender menu klik-kanan di body.
  <ContextMenuPrimitive.Portal>
    {/* Merender bagian Content dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
    <ContextMenuPrimitive.Content
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "z-50 max-h-(--radix-context-menu-content-available-height) min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-context-menu-content-transform-origin)", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  </ContextMenuPrimitive.Portal>
));
ContextMenuContent.displayName = ContextMenuPrimitive.Content.displayName; // Nama tampilan ContextMenuContent disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuItem = React.forwardRef< // Komponen ContextMenuItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.Item>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, ...props }, ref) => ( // Fungsi render menerima className, inset, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Item dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ContextMenuPrimitive.Item
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, tipografi, dan lainnya.
      inset && "pl-8", // inset: ruang kiri tambahan.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  />
));
ContextMenuItem.displayName = ContextMenuPrimitive.Item.displayName; // Nama tampilan ContextMenuItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuCheckboxItem = React.forwardRef< // Komponen ContextMenuCheckboxItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.CheckboxItem>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.CheckboxItem> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, checked, ...props }, ref) => ( // Fungsi render menerima className, children, checked, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian CheckboxItem dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); checked = status centang; sisa props pemanggil disebar ke elemen.
  // checked diteruskan ke Radix: true, false, atau "indeterminate"; tanda centang tampil sesuai nilai ini.
  <ContextMenuPrimitive.CheckboxItem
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
      {/* ItemIndicator hanya tampil bila dicentang. */}
      <ContextMenuPrimitive.ItemIndicator>
        {/* Elemen <Check/> dalam satu baris; kelas: ukuran. */}
        <Check className="h-4 w-4" />
      </ContextMenuPrimitive.ItemIndicator>
    </span>
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
  </ContextMenuPrimitive.CheckboxItem>
));
ContextMenuCheckboxItem.displayName = ContextMenuPrimitive.CheckboxItem.displayName; // Nama tampilan ContextMenuCheckboxItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuRadioItem = React.forwardRef< // Komponen ContextMenuRadioItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.RadioItem>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.RadioItem> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, children, ...props }, ref) => ( // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian RadioItem dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ContextMenuPrimitive.RadioItem
    ref={ref}
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, jarak, warna dan tepi, tipografi, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      {/* ItemIndicator hanya tampil bila pilihan radio terpilih. */}
      <ContextMenuPrimitive.ItemIndicator>
        {/* Elemen <Circle/> dalam satu baris; kelas: ukuran. */}
        <Circle className="h-4 w-4 fill-current" />
      </ContextMenuPrimitive.ItemIndicator>
    </span>
    {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
    {children}
  </ContextMenuPrimitive.RadioItem>
));
ContextMenuRadioItem.displayName = ContextMenuPrimitive.RadioItem.displayName; // Nama tampilan ContextMenuRadioItem disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuLabel = React.forwardRef< // Komponen ContextMenuLabel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.Label>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Label> & { // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
    inset?: boolean; // Prop inset (opsional) bertipe boolean.
  }
>(({ className, inset, ...props }, ref) => ( // Fungsi render menerima className, inset, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Label dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ContextMenuPrimitive.Label
    ref={ref}
    className={cn("px-2 py-1.5 text-sm font-semibold text-foreground", inset && "pl-8", className)}
    {...props}
  />
));
ContextMenuLabel.displayName = ContextMenuPrimitive.Label.displayName; // Nama tampilan ContextMenuLabel disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuSeparator = React.forwardRef< // Komponen ContextMenuSeparator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof ContextMenuPrimitive.Separator>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Separator> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Merender bagian Separator dari Radix (ContextMenuPrimitive); atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <ContextMenuPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-border", className)}
    {...props}
  />
));
ContextMenuSeparator.displayName = ContextMenuPrimitive.Separator.displayName; // Nama tampilan ContextMenuSeparator disalin dari Radix agar DevTools dan pesan galat memakai nama yang sama.

const ContextMenuShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => { // ContextMenuShortcut: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  return ( // Kembalikan JSX komponen.
    // Elemen HTML <span>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <span
      className={cn("ml-auto text-xs tracking-widest text-muted-foreground", className)}
      {...props}
    />
  );
};
ContextMenuShortcut.displayName = "ContextMenuShortcut"; // Nama tampilan ContextMenuShortcut untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/context-menu".
  ContextMenu, // Ekspor ContextMenu dari file ini.
  ContextMenuTrigger, // Ekspor ContextMenuTrigger dari file ini.
  ContextMenuContent, // Ekspor ContextMenuContent dari file ini.
  ContextMenuItem, // Ekspor ContextMenuItem dari file ini.
  ContextMenuCheckboxItem, // Ekspor ContextMenuCheckboxItem dari file ini.
  ContextMenuRadioItem, // Ekspor ContextMenuRadioItem dari file ini.
  ContextMenuLabel, // Ekspor ContextMenuLabel dari file ini.
  ContextMenuSeparator, // Ekspor ContextMenuSeparator dari file ini.
  ContextMenuShortcut, // Ekspor ContextMenuShortcut dari file ini.
  ContextMenuGroup, // Ekspor ContextMenuGroup dari file ini.
  ContextMenuPortal, // Ekspor ContextMenuPortal dari file ini.
  ContextMenuSub, // Ekspor ContextMenuSub dari file ini.
  ContextMenuSubContent, // Ekspor ContextMenuSubContent dari file ini.
  ContextMenuSubTrigger, // Ekspor ContextMenuSubTrigger dari file ini.
  ContextMenuRadioGroup, // Ekspor ContextMenuRadioGroup dari file ini.
};
