// KOMPONEN UI shadcn/ui: sidebar. Fungsi: menu samping aplikasi (dapat dilipat, mobile memakai sheet).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: slot (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/sidebar". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { Slot } from "@radix-ui/react-slot"; // Slot Radix: dengan asChild, props diteruskan ke elemen anak alih-alih membuat elemen baru.
import { cva, type VariantProps } from "class-variance-authority"; // cva membuat fungsi varian kelas; VariantProps menurunkan tipe props dari definisi varian.
import { PanelLeft } from "lucide-react"; // Ikon PanelLeft dari lucide-react (SVG sebagai komponen React).

import { useIsMobile } from "@/hooks/use-mobile"; // Impor { useIsMobile } dari "@/hooks/use-mobile".
import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { Button } from "@/components/ui/button"; // Impor { Button } dari "@/components/ui/button".
import { Input } from "@/components/ui/input"; // Impor { Input } dari "@/components/ui/input".
import { Separator } from "@/components/ui/separator"; // Impor { Separator } dari "@/components/ui/separator".
import { // Impor  dari "".
  Sheet, // Impor Sheet dari modul yang disebut di baris penutup daftar impor.
  SheetContent, // Impor SheetContent dari modul yang disebut di baris penutup daftar impor.
  SheetDescription, // Impor SheetDescription dari modul yang disebut di baris penutup daftar impor.
  SheetHeader, // Impor SheetHeader dari modul yang disebut di baris penutup daftar impor.
  SheetTitle, // Impor SheetTitle dari modul yang disebut di baris penutup daftar impor.
} from "@/components/ui/sheet"; // Akhir daftar impor: semua nama di atas berasal dari "@/components/ui/sheet".
import { Skeleton } from "@/components/ui/skeleton"; // Impor { Skeleton } dari "@/components/ui/skeleton".
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"; // Impor { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } dari "@/components/ui/tooltip".

const SIDEBAR_COOKIE_NAME = "sidebar_state"; // Konstanta SIDEBAR_COOKIE_NAME = "sidebar_state".
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // Konstanta SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7.
const SIDEBAR_WIDTH = "16rem"; // Konstanta SIDEBAR_WIDTH = "16rem".
const SIDEBAR_WIDTH_MOBILE = "18rem"; // Konstanta SIDEBAR_WIDTH_MOBILE = "18rem".
const SIDEBAR_WIDTH_ICON = "3rem"; // Konstanta SIDEBAR_WIDTH_ICON = "3rem".
const SIDEBAR_KEYBOARD_SHORTCUT = "b"; // Konstanta SIDEBAR_KEYBOARD_SHORTCUT = "b".

type SidebarContextProps = { // Tipe TypeScript SidebarContextProps: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  state: "expanded" | "collapsed"; // Prop state bertipe "expanded" | "collapsed".
  open: boolean; // Prop open bertipe boolean.
  setOpen: (open: boolean) => void; // setOpen: ubah status buka/tutup sidebar desktop
  openMobile: boolean; // Prop openMobile bertipe boolean.
  setOpenMobile: (open: boolean) => void; // setOpenMobile: ubah status buka/tutup sidebar di ponsel
  isMobile: boolean; // Prop isMobile bertipe boolean.
  toggleSidebar: () => void; // toggleSidebar: balikkan status (desktop atau ponsel sesuai layar)
};

const SidebarContext = React.createContext<SidebarContextProps | null>(null); // Konteks React SidebarContext: cara induk membagikan nilai ke komponen anak tanpa props berantai.

function useSidebar() { // Fungsi komponen useSidebar (deklarasi biasa, bukan forwardRef).
  const context = React.useContext(SidebarContext); // Baca nilai konteks SidebarContext ke context.
  if (!context) { // Cabang: bila !context terpenuhi, jalankan blok di bawah.
    throw new Error("useSidebar must be used within a SidebarProvider."); // Lempar galat bila komponen dipakai di luar induk yang diwajibkan: "useSidebar must be used within a SidebarProvider.".
  }

  return context; // Kembalikan context.
}

const SidebarProvider = React.forwardRef< // Komponen SidebarProvider dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"div"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    defaultOpen?: boolean; // Prop defaultOpen (opsional) bertipe boolean.
    open?: boolean; // Prop open (opsional) bertipe boolean.
    onOpenChange?: (open: boolean) => void; // onOpenChange opsional: dipanggil induk saat status berubah (mode terkontrol)
  }
>( // argumen kedua forwardRef: fungsi render komponen
  ( // parameter pertama fungsi render: objek props
    { // awal daftar props yang diambil terpisah
      defaultOpen = true, // Parameter defaultOpen dengan nilai bawaan true bila pemanggil tidak mengisinya.
      open: openProp, // Properti open = openProp.
      onOpenChange: setOpenProp, // Properti onOpenChange = setOpenProp.
      className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
      style, // Nilai style (ditulis dengan nama yang sama sebagai properti atau parameter).
      children, // Nilai children (ditulis dengan nama yang sama sebagai properti atau parameter).
      ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
    },
    ref, // ref dari forwardRef: diteruskan ke elemen DOM.
  ) => { // akhir daftar parameter; badan fungsi di bawah
    const isMobile = useIsMobile(); // Konstanta isMobile = useIsMobile().
    const [openMobile, setOpenMobile] = React.useState(false); // State React: openMobile = nilai saat ini, setOpenMobile = fungsi pengubah; render ulang saat nilai berubah.

    // This is the internal state of the sidebar.
    // We use openProp and setOpenProp for control from outside the component.
    const [_open, _setOpen] = React.useState(defaultOpen); // State React: _open = nilai saat ini, _setOpen = fungsi pengubah; render ulang saat nilai berubah.
    const open = openProp ?? _open; // Konstanta open = openProp ?? _open.
    const setOpen = React.useCallback( // setOpen dibuat dengan useCallback: referensi fungsi stabil antar render selama dependency tidak berubah.
      (value: boolean | ((value: boolean) => boolean)) => { // setOpen menerima boolean atau fungsi (seperti setState React)
        const openState = typeof value === "function" ? value(open) : value; // Konstanta openState = typeof value === "function" ? value(open) : value.
        if (setOpenProp) { // Cabang: bila setOpenProp terpenuhi, jalankan blok di bawah.
          setOpenProp(openState); // mode terkontrol: kabari induk lewat callback
        } else { // Cabang lain: dijalankan bila syarat sebelumnya tidak terpenuhi.
          _setOpen(openState); // mode tak terkontrol: simpan di state internal
        }

        // This sets the cookie to keep the sidebar state.
        document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
      },
      [setOpenProp, open], // dependency: dibuat ulang bila callback induk atau status berubah
    );

    // Helper to toggle the sidebar.
    const toggleSidebar = React.useCallback(() => { // toggleSidebar dibuat dengan useCallback: referensi fungsi stabil antar render selama dependency tidak berubah.
      return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open); // Kembalikan isMobile ? setOpenMobile((open) => !open) : setOpen((open....
    }, [isMobile, setOpen, setOpenMobile]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

    // Adds a keyboard shortcut to toggle the sidebar.
    React.useEffect(() => { // Efek samping: jalan setelah render; dependency array di akhir blok menentukan kapan diulang.
      const handleKeyDown = (event: KeyboardEvent) => { // Fungsi handleKeyDown didefinisikan sebagai arrow function.
        if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) { // Cabang: bila event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey... terpenuhi, jalankan blok di bawah.
          event.preventDefault(); // cegah aksi bawaan peramban untuk pintasan ini
          toggleSidebar(); // buka atau tutup sidebar
        }
      };

      window.addEventListener("keydown", handleKeyDown); // pasang pendengar keyboard di jendela
      return () => window.removeEventListener("keydown", handleKeyDown); // Fungsi pembersih efek: dijalankan saat komponen dilepas atau dependency berubah, untuk membatalkan pendaftaran di atas.
    }, [toggleSidebar]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

    // We add a state so that we can do data-state="expanded" or "collapsed".
    // This makes it easier to style the sidebar with Tailwind classes.
    const state = open ? "expanded" : "collapsed"; // Konstanta state = open ? "expanded" : "collapsed".

    const contextValue = React.useMemo<SidebarContextProps>( // nilai konteks dibuat sekali dengan useMemo supaya anak tidak render ulang tanpa perlu
      () => ({ // fungsi yang mengembalikan objek nilai konteks
        state, // Nilai state (ditulis dengan nama yang sama sebagai properti atau parameter).
        open, // Nilai open (ditulis dengan nama yang sama sebagai properti atau parameter).
        setOpen, // Nilai setOpen (ditulis dengan nama yang sama sebagai properti atau parameter).
        isMobile, // Nilai isMobile (ditulis dengan nama yang sama sebagai properti atau parameter).
        openMobile, // Nilai openMobile (ditulis dengan nama yang sama sebagai properti atau parameter).
        setOpenMobile, // Nilai setOpenMobile (ditulis dengan nama yang sama sebagai properti atau parameter).
        toggleSidebar, // Nilai toggleSidebar (ditulis dengan nama yang sama sebagai properti atau parameter).
      }),
      [state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar], // dependency: hitung ulang bila salah satu nilai ini berubah
    );

    return ( // Kembalikan JSX komponen.
      // konteks sidebar dibagikan ke semua komponen sidebar di bawah
      <SidebarContext.Provider value={contextValue}>
        {/* Elemen komponen TooltipProvider; atribut: tanpa atribut tambahan. */}
        <TooltipProvider delayDuration={0}>
          {/* Elemen HTML <div>; atribut: style; className digabung lewat cn(); ref diteruskan dari forwardRef; sisa props pemanggil disebar ke elemen. */}
          {/* style mengisi dua variabel CSS lebar sidebar (penuh dan mode ikon) lalu menimpanya dengan style dari pemanggil; semua anak membaca lebar dari variabel itu. */}
          <div
            style={
              { // objek gaya sebagai nilai atribut style
                "--sidebar-width": SIDEBAR_WIDTH, // lebar sidebar sebagai variabel CSS
                "--sidebar-width-icon": SIDEBAR_WIDTH_ICON, // lebar sidebar saat hanya ikon
                ...style, // gaya dari pemanggil menimpa yang di atas
              } as React.CSSProperties // as: meyakinkan TypeScript bahwa objek ini cocok dengan CSSProperties
            }
            className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
              "group/sidebar-wrapper flex min-h-svh w-full has-[[data-variant=inset]]:bg-sidebar", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, warna dan tepi.
              className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
            )}
            ref={ref}
            {...props}
          >
            {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
            {children}
          </div>
        </TooltipProvider>
      </SidebarContext.Provider>
    );
  },
);
SidebarProvider.displayName = "SidebarProvider"; // Nama tampilan SidebarProvider untuk React DevTools dan pesan galat.

const Sidebar = React.forwardRef< // Komponen Sidebar dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"div"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    side?: "left" | "right"; // Prop side (opsional) bertipe "left" | "right".
    variant?: "sidebar" | "floating" | "inset"; // Prop variant (opsional) bertipe "sidebar" | "floating" | "inset".
    collapsible?: "offcanvas" | "icon" | "none"; // Prop collapsible (opsional) bertipe "offcanvas" | "icon" | "none".
  }
>( // argumen kedua forwardRef: fungsi render
  ( // parameter pertama: objek props
    { // awal daftar props yang diambil terpisah
      side = "left", // Parameter side dengan nilai bawaan "left" bila pemanggil tidak mengisinya.
      variant = "sidebar", // Parameter variant dengan nilai bawaan "sidebar" bila pemanggil tidak mengisinya.
      collapsible = "offcanvas", // Parameter collapsible dengan nilai bawaan "offcanvas" bila pemanggil tidak mengisinya.
      className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
      children, // Nilai children (ditulis dengan nama yang sama sebagai properti atau parameter).
      ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
    },
    ref, // ref dari forwardRef: diteruskan ke elemen DOM.
  ) => { // akhir daftar parameter
    const { isMobile, state, openMobile, setOpenMobile } = useSidebar(); // ambil status layar dan fungsi buka-tutup dari konteks sidebar

    if (collapsible === "none") { // Cabang: bila collapsible === "none" terpenuhi, jalankan blok di bawah.
      return ( // Kembalikan JSX komponen.
        // Elemen HTML <div>; atribut: className digabung lewat cn(); ref diteruskan dari forwardRef; sisa props pemanggil disebar ke elemen.
        <div
          className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
            "flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi.
            className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
          )}
          ref={ref}
          {...props}
        >
          {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
          {children}
        </div>
      );
    }

    if (isMobile) { // Cabang: bila isMobile terpenuhi, jalankan blok di bawah.
      return ( // Kembalikan JSX komponen.
        // Elemen komponen Sheet; atribut: tanpa atribut tambahan.
        <Sheet open={openMobile} onOpenChange={setOpenMobile} {...props}>
          {/* Elemen komponen SheetContent; atribut: data-sidebar; data-mobile; className digabung lewat cn(); style; side. */}
          {/* side menentukan laci muncul dari kiri atau kanan; style mengganti lebarnya dengan lebar versi ponsel; data-mobile menandai tampilan ponsel; [&>button]:hidden menyembunyikan tombol tutup bawaan Sheet. */}
          <SheetContent
            data-sidebar="sidebar"
            data-mobile="true"
            className="w-(--sidebar-width) bg-sidebar p-0 text-sidebar-foreground [&>button]:hidden"
            style={
              { // objek gaya untuk lebar mobile
                "--sidebar-width": SIDEBAR_WIDTH_MOBILE, // variabel CSS lebar sidebar mobile
              } as React.CSSProperties // as: cocokkan tipe CSSProperties
            }
            side={side}
          >
            {/* Elemen komponen SheetHeader; atribut: tanpa atribut tambahan. */}
            <SheetHeader className="sr-only">
              {/* judul sheet (wajib ada untuk pembaca layar) */}
              <SheetTitle>Sidebar</SheetTitle>
              {/* deskripsi sheet untuk pembaca layar */}
              <SheetDescription>Displays the mobile sidebar.</SheetDescription>
            </SheetHeader>
            {/* Elemen HTML <div>; atribut: tanpa atribut tambahan. */}
            <div className="flex h-full w-full flex-col">{children}</div>
          </SheetContent>
        </Sheet>
      );
    }

    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); data-state; data-collapsible; data-variant; data-side.
      // empat atribut data-* adalah "saklar" CSS: data-state (expanded/collapsed), data-collapsible (diisi hanya saat tertutup), data-variant, dan data-side. Anak-anaknya mengubah tampilan lewat selector group-data-[...].
      <div
        ref={ref}
        className="group peer hidden text-sidebar-foreground md:block"
        data-state={state}
        data-collapsible={state === "collapsed" ? collapsible : ""}
        data-variant={variant}
        data-side={side}
      >
        {/* This is what handles the sidebar gap on desktop */}
        {/* Elemen HTML <div>; atribut: className digabung lewat cn(). */}
        <div
          className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
            "relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear", // Kelas Tailwind: posisi dan lapisan, ukuran, warna dan tepi, animasi buka-tutup (data-state dari Radix).
            "group-data-[collapsible=offcanvas]:w-0", // kelas: lebar nol saat mode offcanvas
            "group-data-[side=right]:rotate-180", // kelas: dibalik 180 derajat bila sisi kanan
            variant === "floating" || variant === "inset" // varian floating atau inset memakai lebar ikon ditambah jarak
              ? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)_+_theme(spacing.4))]" // lebar ikon plus jarak
              : "group-data-[collapsible=icon]:w-(--sidebar-width-icon)", // lebar ikon saja
          )}
        />
        {/* Elemen HTML <div>; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
        <div
          className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
            "fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[left,right,width] duration-200 ease-linear md:flex", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, animasi buka-tutup (data-state dari Radix), penyesuaian responsif.
            side === "left" // posisi tetap menurut sisi kiri atau kanan
              ? "left-0 group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)]" // sisi kiri: geser keluar layar saat offcanvas
              : "right-0 group-data-[collapsible=offcanvas]:right-[calc(var(--sidebar-width)*-1)]", // sisi kanan: geser keluar layar saat offcanvas
            // Adjust the padding for floating and inset variants.
            variant === "floating" || variant === "inset"
              ? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)_+_theme(spacing.4)_+2px)]" // varian floating atau inset: ada padding dan lebar ikon plus jarak
              : "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l", // varian biasa: lebar ikon dan garis tepi menurut sisi
            className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
          )}
          {...props}
        >
          {/* Elemen HTML <div>; atribut: data-sidebar; className digabung lewat cn(). */}
          {/* data-sidebar="sidebar" menjadi penanda untuk selector CSS; kelas group-data-[variant=floating] hanya aktif pada varian melayang (sudut bulat, garis tepi, bayangan). */}
          <div
            data-sidebar="sidebar"
            className="flex h-full w-full flex-col bg-sidebar group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:border group-data-[variant=floating]:border-sidebar-border group-data-[variant=floating]:shadow"
          >
            {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
            {children}
          </div>
        </div>
      </div>
    );
  },
);
Sidebar.displayName = "Sidebar"; // Nama tampilan Sidebar untuk React DevTools dan pesan galat.

const SidebarTrigger = React.forwardRef< // Komponen SidebarTrigger dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof Button>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentProps<typeof Button> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, onClick, ...props }, ref) => { // Fungsi render menerima className, onClick, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const { toggleSidebar } = useSidebar(); // ambil fungsi toggleSidebar dari konteks

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Button; atribut: ref diteruskan dari forwardRef; data-sidebar; variant = pilihan varian gaya; size = pilihan ukuran; className digabung lewat cn(); onClick = penangan klik; sisa props pemanggil disebar ke elemen.
    // onClick menjalankan dulu onClick milik pemanggil (?. = hanya kalau ada), lalu toggleSidebar() membuka atau menutup sidebar. variant ghost dan size icon = tombol kecil tanpa latar.
    <Button
      ref={ref}
      data-sidebar="trigger"
      variant="ghost"
      size="icon"
      className={cn("h-7 w-7", className)}
      onClick={(event) => { // penangan klik: panggil onClick dari pemanggil lalu toggle
        onClick?.(event); // jalankan onClick milik pemanggil bila ada
        toggleSidebar(); // buka atau tutup sidebar
      }}
      {...props}
    >
      {/* Elemen <PanelLeft/> dalam satu baris. */}
      <PanelLeft />
      {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
      <span className="sr-only">Toggle Sidebar</span>
    </Button>
  );
});
SidebarTrigger.displayName = "SidebarTrigger"; // Nama tampilan SidebarTrigger untuk React DevTools dan pesan galat.

const SidebarRail = React.forwardRef<HTMLButtonElement, React.ComponentProps<"button">>( // Komponen SidebarRail dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    const { toggleSidebar } = useSidebar(); // ambil fungsi toggleSidebar dari konteks

    return ( // Kembalikan JSX komponen.
      // Elemen HTML <button>; atribut: ref diteruskan dari forwardRef; data-sidebar; aria-label = nama untuk pembaca layar; tabIndex; onClick = penangan klik; title; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      // onClick = toggleSidebar membuka atau menutup sidebar; tabIndex={-1} mengeluarkan garis tipis ini dari urutan tombol Tab; title memberi teks bantuan saat kursor diam di atasnya.
      <button
        ref={ref}
        data-sidebar="rail"
        aria-label="Toggle Sidebar"
        tabIndex={-1}
        onClick={toggleSidebar}
        title="Toggle Sidebar"
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "absolute inset-y-0 z-20 hidden w-4 -translate-x-1/2 transition-all ease-linear after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-sidebar-border group-data-[side=left]:-right-4 group-data-[side=right]:left-0 sm:flex", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, warna dan tepi, animasi buka-tutup (data-state dari Radix), dan lainnya.
          "[[data-side=left]_&]:cursor-w-resize [[data-side=right]_&]:cursor-e-resize", // Kelas Tailwind: ukuran.
          "[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize", // Kelas Tailwind: ukuran.
          "group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full group-data-[collapsible=offcanvas]:hover:bg-sidebar", // Kelas Tailwind: posisi dan lapisan, warna dan tepi, gaya hover.
          "[[data-side=left][data-collapsible=offcanvas]_&]:-right-2", // posisi tepi untuk sisi kiri saat offcanvas
          "[[data-side=right][data-collapsible=offcanvas]_&]:-left-2", // posisi tepi untuk sisi kanan saat offcanvas
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        {...props}
      />
    );
  },
);
SidebarRail.displayName = "SidebarRail"; // Nama tampilan SidebarRail untuk React DevTools dan pesan galat.

const SidebarInset = React.forwardRef<HTMLDivElement, React.ComponentProps<"main">>( // Komponen SidebarInset dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    return ( // Kembalikan JSX komponen.
      // Elemen HTML <main>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      <main
        ref={ref}
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "relative flex w-full flex-1 flex-col bg-background", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, warna dan tepi.
          "md:peer-data-[variant=inset]:m-2 md:peer-data-[state=collapsed]:peer-data-[variant=inset]:ml-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-xl md:peer-data-[variant=inset]:shadow", // Kelas Tailwind: posisi dan lapisan, jarak, sudut dan bayangan, animasi buka-tutup (data-state dari Radix), penyesuaian responsif.
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        {...props}
      />
    );
  },
);
SidebarInset.displayName = "SidebarInset"; // Nama tampilan SidebarInset untuk React DevTools dan pesan galat.

const SidebarInput = React.forwardRef< // Komponen SidebarInput dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof Input>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentProps<typeof Input> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  return ( // Kembalikan JSX komponen.
    // Elemen komponen Input; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="input" menandai kolom isian milik sidebar; {...props} membawa value, onChange, dan placeholder dari pemanggil.
    <Input
      ref={ref}
      data-sidebar="input"
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "h-8 w-full bg-background shadow-none focus-visible:ring-2 focus-visible:ring-sidebar-ring", // Kelas Tailwind: ukuran, warna dan tepi, sudut dan bayangan, gaya fokus keyboard.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  );
});
SidebarInput.displayName = "SidebarInput"; // Nama tampilan SidebarInput untuk React DevTools dan pesan galat.

const SidebarHeader = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>( // Komponen SidebarHeader dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      // data-sidebar="header" menandai bagian atas sidebar.
      <div
        ref={ref}
        data-sidebar="header"
        className={cn("flex flex-col gap-2 p-2", className)}
        {...props}
      />
    );
  },
);
SidebarHeader.displayName = "SidebarHeader"; // Nama tampilan SidebarHeader untuk React DevTools dan pesan galat.

const SidebarFooter = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>( // Komponen SidebarFooter dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      // data-sidebar="footer" menandai bagian bawah sidebar.
      <div
        ref={ref}
        data-sidebar="footer"
        className={cn("flex flex-col gap-2 p-2", className)}
        {...props}
      />
    );
  },
);
SidebarFooter.displayName = "SidebarFooter"; // Nama tampilan SidebarFooter untuk React DevTools dan pesan galat.

const SidebarSeparator = React.forwardRef< // Komponen SidebarSeparator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof Separator>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentProps<typeof Separator> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  return ( // Kembalikan JSX komponen.
    // Elemen komponen Separator; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="separator" menandai garis pemisah milik sidebar.
    <Separator
      ref={ref}
      data-sidebar="separator"
      className={cn("mx-2 w-auto bg-sidebar-border", className)}
      {...props}
    />
  );
});
SidebarSeparator.displayName = "SidebarSeparator"; // Nama tampilan SidebarSeparator untuk React DevTools dan pesan galat.

const SidebarContent = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>( // Komponen SidebarContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      // data-sidebar="content" menandai area tengah yang bisa digulir (flex-1 overflow-auto).
      <div
        ref={ref}
        data-sidebar="content"
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden", // Kelas Tailwind: tata letak flex atau grid, ukuran, luapan teks.
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        {...props}
      />
    );
  },
);
SidebarContent.displayName = "SidebarContent"; // Nama tampilan SidebarContent untuk React DevTools dan pesan galat.

const SidebarGroup = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>( // Komponen SidebarGroup dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      // data-sidebar="group" menandai satu kelompok menu.
      <div
        ref={ref}
        data-sidebar="group"
        className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
        {...props}
      />
    );
  },
);
SidebarGroup.displayName = "SidebarGroup"; // Nama tampilan SidebarGroup untuk React DevTools dan pesan galat.

const SidebarGroupLabel = React.forwardRef< // Komponen SidebarGroupLabel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"div"> & { asChild?: boolean } // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, asChild = false, ...props }, ref) => { // Fungsi render menerima className, asChild = false, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const Comp = asChild ? Slot : "div"; // Konstanta Comp = asChild ? Slot : "div".

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Comp; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="group-label" menandai judul kelompok; saat sidebar mode ikon, judul digeser dan disembunyikan.
    <Comp
      ref={ref}
      data-sidebar="group-label"
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 outline-none ring-sidebar-ring transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
        "group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0", // Kelas Tailwind: jarak.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  );
});
SidebarGroupLabel.displayName = "SidebarGroupLabel"; // Nama tampilan SidebarGroupLabel untuk React DevTools dan pesan galat.

const SidebarGroupAction = React.forwardRef< // Komponen SidebarGroupAction dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLButtonElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"button"> & { asChild?: boolean } // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, asChild = false, ...props }, ref) => { // Fungsi render menerima className, asChild = false, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const Comp = asChild ? Slot : "button"; // Konstanta Comp = asChild ? Slot : "button".

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Comp; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="group-action" menandai tombol kecil di pojok judul kelompok.
    <Comp
      ref={ref}
      data-sidebar="group-action"
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "absolute right-3 top-3.5 flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground outline-none ring-sidebar-ring transition-transform hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
        // Increases the hit area of the button on mobile.
        "after:absolute after:-inset-2 after:md:hidden", // Kelas Tailwind: posisi dan lapisan, penyesuaian responsif.
        "group-data-[collapsible=icon]:hidden", // sembunyikan saat sidebar hanya ikon
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  );
});
SidebarGroupAction.displayName = "SidebarGroupAction"; // Nama tampilan SidebarGroupAction untuk React DevTools dan pesan galat.

const SidebarGroupContent = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>( // Komponen SidebarGroupContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="group-content" menandai isi kelompok.
    <div
      ref={ref}
      data-sidebar="group-content"
      className={cn("w-full text-sm", className)}
      {...props}
    />
  ),
);
SidebarGroupContent.displayName = "SidebarGroupContent"; // Nama tampilan SidebarGroupContent untuk React DevTools dan pesan galat.

const SidebarMenu = React.forwardRef<HTMLUListElement, React.ComponentProps<"ul">>( // Komponen SidebarMenu dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <ul>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="menu" menandai daftar menu (<ul>).
    <ul
      ref={ref}
      data-sidebar="menu"
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    />
  ),
);
SidebarMenu.displayName = "SidebarMenu"; // Nama tampilan SidebarMenu untuk React DevTools dan pesan galat.

const SidebarMenuItem = React.forwardRef<HTMLLIElement, React.ComponentProps<"li">>( // Komponen SidebarMenuItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <li>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="menu-item" menandai satu butir daftar (<li>).
    <li
      ref={ref}
      data-sidebar="menu-item"
      className={cn("group/menu-item relative", className)}
      {...props}
    />
  ),
);
SidebarMenuItem.displayName = "SidebarMenuItem"; // Nama tampilan SidebarMenuItem untuk React DevTools dan pesan galat.

const sidebarMenuButtonVariants = cva( // Fungsi varian dibuat dengan cva: argumen pertama = kelas dasar semua varian, argumen kedua = objek konfigurasi varian.
  "peer/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-none ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 group-has-[[data-sidebar=menu-action]]/menu-item:pr-8 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground data-[state=open]:hover:bg-sidebar-accent data-[state=open]:hover:text-sidebar-accent-foreground group-data-[collapsible=icon]:!size-8 group-data-[collapsible=icon]:!p-2 [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
  { // awal objek konfigurasi varian
    variants: { // variants: kunci = nama prop (misal variant, size), nilainya peta pilihan -> kelas Tailwind.
      variant: { // Prop variant: daftar pilihan nilai beserta kelasnya.
        default: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground", // Pilihan default: warna dan tepi, gaya hover.
        outline: // Pilihan outline: kelasnya ada di baris berikut.
          "bg-background shadow-[0_0_0_1px_var(--sidebar-border)] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:shadow-[0_0_0_1px_var(--sidebar-accent)]", // Kelas Tailwind: warna dan tepi, sudut dan bayangan, gaya hover.
      },
      size: { // Prop size: daftar pilihan nilai beserta kelasnya.
        default: "h-8 text-sm", // Pilihan default: ukuran, tipografi.
        sm: "h-7 text-xs", // Pilihan sm: ukuran, tipografi.
        lg: "h-12 text-sm group-data-[collapsible=icon]:!p-0", // Pilihan lg: ukuran, jarak, tipografi.
      },
    },
    defaultVariants: { // defaultVariants: pilihan yang dipakai bila pemanggil tidak menentukan prop tersebut.
      variant: "default", // Properti variant = "default".
      size: "default", // Properti size = "default".
    },
  },
);

const SidebarMenuButton = React.forwardRef< // Komponen SidebarMenuButton dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLButtonElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"button"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    asChild?: boolean; // Prop asChild (opsional) bertipe boolean.
    isActive?: boolean; // Prop isActive (opsional) bertipe boolean.
    tooltip?: string | React.ComponentProps<typeof TooltipContent>; // Prop tooltip (opsional) bertipe string | React.ComponentProps<typeof TooltipContent>.
  } & VariantProps<typeof sidebarMenuButtonVariants> // tipe props juga memuat varian tombol menu
>( // argumen kedua forwardRef
  ( // parameter pertama: props
    { // awal daftar props yang diambil terpisah
      asChild = false, // Parameter asChild dengan nilai bawaan false bila pemanggil tidak mengisinya.
      isActive = false, // Parameter isActive dengan nilai bawaan false bila pemanggil tidak mengisinya.
      variant = "default", // Parameter variant dengan nilai bawaan "default" bila pemanggil tidak mengisinya.
      size = "default", // Parameter size dengan nilai bawaan "default" bila pemanggil tidak mengisinya.
      tooltip, // Nilai tooltip (ditulis dengan nama yang sama sebagai properti atau parameter).
      className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
      ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
    },
    ref, // ref dari forwardRef: diteruskan ke elemen DOM.
  ) => { // akhir daftar parameter
    const Comp = asChild ? Slot : "button"; // Konstanta Comp = asChild ? Slot : "button".
    const { isMobile, state } = useSidebar(); // ambil status mobile dan status sidebar dari konteks

    const button = ( // Fungsi button didefinisikan sebagai arrow function.
      // Elemen komponen Comp; atribut: ref diteruskan dari forwardRef; data-sidebar; data-size; data-active; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      // data-size dan data-active dibaca selector CSS: ukuran tombol dan sorotan menu yang sedang aktif (isActive); className dirakit oleh cva dari variant dan size.
      <Comp
        ref={ref}
        data-sidebar="menu-button"
        data-size={size}
        data-active={isActive}
        className={cn(sidebarMenuButtonVariants({ variant, size }), className)}
        {...props}
      />
    );

    if (!tooltip) { // Cabang: bila !tooltip terpenuhi, jalankan blok di bawah.
      return button; // Kembalikan button.
    }

    if (typeof tooltip === "string") { // Cabang: bila typeof tooltip === "string" terpenuhi, jalankan blok di bawah.
      tooltip = { // tooltip berupa string diubah menjadi objek {children}
        children: tooltip, // Properti children = tooltip.
      };
    }

    return ( // Kembalikan JSX komponen.
      // pembungkus tooltip Radix: pemicu dan isi
      <Tooltip>
        {/* Elemen komponen TooltipTrigger; atribut: tanpa atribut tambahan. */}
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        {/* Elemen komponen TooltipContent; atribut: side; align = perataan terhadap pemicu; hidden; ...tooltip. */}
        {/* tooltip hanya tampil saat sidebar tertutup di layar lebar: hidden bernilai true bila state bukan "collapsed" atau sedang di ponsel; {...tooltip} berisi teksnya. */}
        <TooltipContent
          side="right"
          align="center"
          hidden={state !== "collapsed" || isMobile}
          {...tooltip}
        />
      </Tooltip>
    );
  },
);
SidebarMenuButton.displayName = "SidebarMenuButton"; // Nama tampilan SidebarMenuButton untuk React DevTools dan pesan galat.

const SidebarMenuAction = React.forwardRef< // Komponen SidebarMenuAction dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLButtonElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"button"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    asChild?: boolean; // Prop asChild (opsional) bertipe boolean.
    showOnHover?: boolean; // Prop showOnHover (opsional) bertipe boolean.
  }
>(({ className, asChild = false, showOnHover = false, ...props }, ref) => { // Fungsi render menerima className, asChild = false, showOnHover = false, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const Comp = asChild ? Slot : "button"; // Konstanta Comp = asChild ? Slot : "button".

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Comp; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="menu-action" menandai tombol aksi kecil di kanan butir menu.
    <Comp
      ref={ref}
      data-sidebar="menu-action"
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "absolute right-1 top-1.5 flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground outline-none ring-sidebar-ring transition-transform hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 peer-hover/menu-button:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
        // Increases the hit area of the button on mobile.
        "after:absolute after:-inset-2 after:md:hidden", // Kelas Tailwind: posisi dan lapisan, penyesuaian responsif.
        "peer-data-[size=sm]/menu-button:top-1", // posisi vertikal ikon menurut ukuran kecil
        "peer-data-[size=default]/menu-button:top-1.5", // posisi vertikal ikon menurut ukuran bawaan
        "peer-data-[size=lg]/menu-button:top-2.5", // posisi vertikal ikon menurut ukuran besar
        "group-data-[collapsible=icon]:hidden", // sembunyikan saat sidebar hanya ikon
        showOnHover && // showOnHover: hanya tampil saat kursor di atas (kelas berikutnya)
          "group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 data-[state=open]:opacity-100 peer-data-[active=true]/menu-button:text-sidebar-accent-foreground md:opacity-0", // Kelas Tailwind: warna dan tepi, animasi buka-tutup (data-state dari Radix), gaya fokus keyboard, penyesuaian responsif.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  );
});
SidebarMenuAction.displayName = "SidebarMenuAction"; // Nama tampilan SidebarMenuAction untuk React DevTools dan pesan galat.

const SidebarMenuBadge = React.forwardRef<HTMLDivElement, React.ComponentProps<"div">>( // Komponen SidebarMenuBadge dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="menu-badge" menandai angka atau label kecil di kanan butir menu.
    <div
      ref={ref}
      data-sidebar="menu-badge"
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "pointer-events-none absolute right-1 flex h-5 min-w-5 select-none items-center justify-center rounded-md px-1 text-xs font-medium tabular-nums text-sidebar-foreground", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, jarak, warna dan tepi, dan lainnya.
        "peer-hover/menu-button:text-sidebar-accent-foreground peer-data-[active=true]/menu-button:text-sidebar-accent-foreground", // Kelas Tailwind: warna dan tepi.
        "peer-data-[size=sm]/menu-button:top-1", // posisi menurut ukuran kecil
        "peer-data-[size=default]/menu-button:top-1.5", // posisi menurut ukuran bawaan
        "peer-data-[size=lg]/menu-button:top-2.5", // posisi menurut ukuran besar
        "group-data-[collapsible=icon]:hidden", // sembunyikan saat sidebar hanya ikon
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  ),
);
SidebarMenuBadge.displayName = "SidebarMenuBadge"; // Nama tampilan SidebarMenuBadge untuk React DevTools dan pesan galat.

const SidebarMenuSkeleton = React.forwardRef< // Komponen SidebarMenuSkeleton dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"div"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    showIcon?: boolean; // Prop showIcon (opsional) bertipe boolean.
  }
>(({ className, showIcon = false, ...props }, ref) => { // Fungsi render menerima className, showIcon = false, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Random width between 50 to 90%.
  const width = React.useMemo(() => { // width dihitung dengan useMemo: dihitung ulang hanya bila dependency berubah.
    return `${Math.floor(Math.random() * 40) + 50}%`; // Kembalikan `${Math.floor(Math.random() * 40) + 50}%`.
  }, []); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

  return ( // Kembalikan JSX komponen.
    // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="menu-skeleton" menandai kerangka pemuatan (tampilan abu-abu selagi data belum datang).
    <div
      ref={ref}
      data-sidebar="menu-skeleton"
      className={cn("flex h-8 items-center gap-2 rounded-md px-2", className)}
      {...props}
    >
      {/* ikon placeholder bila showIcon aktif */}
      {showIcon && <Skeleton className="size-4 rounded-md" data-sidebar="menu-skeleton-icon" />}
      {/* Elemen komponen Skeleton; atribut: className digabung lewat cn(); data-sidebar; style. */}
      {/* style mengisi variabel CSS --skeleton-width dengan width acak yang dihitung di atas, supaya panjang baris kerangka bervariasi. */}
      <Skeleton
        className="h-4 max-w-(--skeleton-width) flex-1"
        data-sidebar="menu-skeleton-text"
        style={
          { // objek gaya lebar skeleton acak
            "--skeleton-width": width, // variabel CSS lebar skeleton
          } as React.CSSProperties // as: cocokkan tipe CSSProperties
        }
      />
    </div>
  );
});
SidebarMenuSkeleton.displayName = "SidebarMenuSkeleton"; // Nama tampilan SidebarMenuSkeleton untuk React DevTools dan pesan galat.

const SidebarMenuSub = React.forwardRef<HTMLUListElement, React.ComponentProps<"ul">>( // Komponen SidebarMenuSub dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    // Elemen HTML <ul>; atribut: ref diteruskan dari forwardRef; data-sidebar; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-sidebar="menu-sub" menandai daftar submenu; disembunyikan pada mode ikon.
    <ul
      ref={ref}
      data-sidebar="menu-sub"
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-sidebar-border px-2.5 py-0.5", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi.
        "group-data-[collapsible=icon]:hidden", // sembunyikan saat sidebar hanya ikon
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  ),
);
SidebarMenuSub.displayName = "SidebarMenuSub"; // Nama tampilan SidebarMenuSub untuk React DevTools dan pesan galat.

const SidebarMenuSubItem = React.forwardRef<HTMLLIElement, React.ComponentProps<"li">>( // Komponen SidebarMenuSubItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ ...props }, ref) => <li ref={ref} {...props} />, // Fungsi render menerima ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
);
SidebarMenuSubItem.displayName = "SidebarMenuSubItem"; // Nama tampilan SidebarMenuSubItem untuk React DevTools dan pesan galat.

const SidebarMenuSubButton = React.forwardRef< // Komponen SidebarMenuSubButton dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLAnchorElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"a"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    asChild?: boolean; // Prop asChild (opsional) bertipe boolean.
    size?: "sm" | "md"; // Prop size (opsional) bertipe "sm" | "md".
    isActive?: boolean; // Prop isActive (opsional) bertipe boolean.
  }
>(({ asChild = false, size = "md", isActive, className, ...props }, ref) => { // Fungsi render menerima asChild = false, size = "md", isActive, className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const Comp = asChild ? Slot : "a"; // Konstanta Comp = asChild ? Slot : "a".

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Comp; atribut: ref diteruskan dari forwardRef; data-sidebar; data-size; data-active; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // data-size dan data-active dibaca selector CSS untuk ukuran dan sorotan submenu yang aktif.
    <Comp
      ref={ref}
      data-sidebar="menu-sub-button"
      data-size={size}
      data-active={isActive}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md px-2 text-sidebar-foreground outline-none ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-sidebar-accent-foreground", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, sudut dan bayangan, dan lainnya.
        "data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground", // Kelas Tailwind: warna dan tepi.
        size === "sm" && "text-xs", // ukuran kecil: teks lebih kecil
        size === "md" && "text-sm", // ukuran sedang: teks sedang
        "group-data-[collapsible=icon]:hidden", // sembunyikan saat sidebar hanya ikon
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  );
});
SidebarMenuSubButton.displayName = "SidebarMenuSubButton"; // Nama tampilan SidebarMenuSubButton untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/sidebar".
  Sidebar, // Ekspor Sidebar dari file ini.
  SidebarContent, // Ekspor SidebarContent dari file ini.
  SidebarFooter, // Ekspor SidebarFooter dari file ini.
  SidebarGroup, // Ekspor SidebarGroup dari file ini.
  SidebarGroupAction, // Ekspor SidebarGroupAction dari file ini.
  SidebarGroupContent, // Ekspor SidebarGroupContent dari file ini.
  SidebarGroupLabel, // Ekspor SidebarGroupLabel dari file ini.
  SidebarHeader, // Ekspor SidebarHeader dari file ini.
  SidebarInput, // Ekspor SidebarInput dari file ini.
  SidebarInset, // Ekspor SidebarInset dari file ini.
  SidebarMenu, // Ekspor SidebarMenu dari file ini.
  SidebarMenuAction, // Ekspor SidebarMenuAction dari file ini.
  SidebarMenuBadge, // Ekspor SidebarMenuBadge dari file ini.
  SidebarMenuButton, // Ekspor SidebarMenuButton dari file ini.
  SidebarMenuItem, // Ekspor SidebarMenuItem dari file ini.
  SidebarMenuSkeleton, // Ekspor SidebarMenuSkeleton dari file ini.
  SidebarMenuSub, // Ekspor SidebarMenuSub dari file ini.
  SidebarMenuSubButton, // Ekspor SidebarMenuSubButton dari file ini.
  SidebarMenuSubItem, // Ekspor SidebarMenuSubItem dari file ini.
  SidebarProvider, // Ekspor SidebarProvider dari file ini.
  SidebarRail, // Ekspor SidebarRail dari file ini.
  SidebarSeparator, // Ekspor SidebarSeparator dari file ini.
  SidebarTrigger, // Ekspor SidebarTrigger dari file ini.
  useSidebar, // Ekspor useSidebar dari file ini.
};
