"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"; // Ikon ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon dari lucide-react (SVG sebagai komponen React).
import { DayButton, DayPicker, getDefaultClassNames } from "react-day-picker"; // Impor { DayButton, DayPicker, getDefaultClassNames } dari "react-day-picker".

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { Button, buttonVariants } from "@/components/ui/button"; // Impor { Button, buttonVariants } dari "@/components/ui/button".

function Calendar({ // Fungsi komponen Calendar (deklarasi biasa, bukan forwardRef).
  className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
  classNames, // Nilai classNames (ditulis dengan nama yang sama sebagai properti atau parameter).
  showOutsideDays = true, // Parameter showOutsideDays dengan nilai bawaan true bila pemanggil tidak mengisinya.
  captionLayout = "label", // Parameter captionLayout dengan nilai bawaan "label" bila pemanggil tidak mengisinya.
  buttonVariant = "ghost", // Parameter buttonVariant dengan nilai bawaan "ghost" bila pemanggil tidak mengisinya.
  formatters, // Nilai formatters (ditulis dengan nama yang sama sebagai properti atau parameter).
  components, // Nilai components (ditulis dengan nama yang sama sebagai properti atau parameter).
  ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
}: React.ComponentProps<typeof DayPicker> & { // Tipe props: semua props DayPicker ditambah satu prop khusus (buttonVariant) yang dideklarasikan di baris berikut.
  buttonVariant?: React.ComponentProps<typeof Button>["variant"]; // Prop buttonVariant (opsional) bertipe React.ComponentProps<typeof Button>["variant"].
}) { // Awal badan fungsi Calendar.
  const defaultClassNames = getDefaultClassNames(); // Konstanta defaultClassNames = getDefaultClassNames().

  return ( // Kembalikan JSX komponen.
    // Elemen komponen DayPicker; atribut: showOutsideDays; className digabung lewat cn(); captionLayout; formatters; classNames.
    // showOutsideDays (bawaan true) menampilkan tanggal bulan sebelah; captionLayout memilih judul berupa teks atau dropdown; formatters mengubah nama bulan; classNames dan components mengganti gaya serta elemen bawaan react-day-picker.
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "bg-background group/calendar p-3 [--cell-size:2rem] [[data-slot=card-content]_&]:bg-transparent [[data-slot=popover-content]_&]:bg-transparent", // Kelas Tailwind: jarak, warna dan tepi.
        // Selektor Tailwind untuk mode kanan-ke-kiri (rtl): panah navigasi dibalik 180 derajat.
        String.raw`rtl:**:[.rdp-button\_next>svg]:rotate-180`, // String.raw: string mentah supaya garis miring terbalik tidak dianggap karakter escape.
        String.raw`rtl:**:[.rdp-button\_previous>svg]:rotate-180`, // sama untuk tombol bulan sebelumnya
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      captionLayout={captionLayout}
      formatters={{
        formatMonthDropdown: (date) => date.toLocaleString("default", { month: "short" }), // Properti formatMonthDropdown = (date) => date.toLocaleString("default", { month: "short" }).
        ...formatters, // sebar formatters bawaan pemanggil sesudah yang di atas, jadi milik pemanggil menang
      }}
      classNames={{
        root: cn("w-fit", defaultClassNames.root), // Properti root = cn("w-fit", defaultClassNames.root).
        months: cn("relative flex flex-col gap-4 md:flex-row", defaultClassNames.months), // Properti months = cn("relative flex flex-col gap-4 md:flex-row", defaultCla....
        month: cn("flex w-full flex-col gap-4", defaultClassNames.month), // Properti month = cn("flex w-full flex-col gap-4", defaultClassNames.month).
        nav: cn( // kelas bagian nav (area panah bulan)
          "absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran.
          defaultClassNames.nav, // kelas bawaan react-day-picker untuk bagian nav ditaruh di akhir
        ),
        button_previous: cn( // kelas tombol bulan sebelumnya
          buttonVariants({ variant: buttonVariant }), // gaya tombol diambil dari buttonVariants (sama dengan komponen Button)
          "h-(--cell-size) w-(--cell-size) select-none p-0 aria-disabled:opacity-50", // Kelas Tailwind: ukuran, jarak, gaya saat nonaktif.
          defaultClassNames.button_previous, // kelas bawaan untuk tombol bulan sebelumnya
        ),
        button_next: cn( // kelas tombol bulan berikutnya
          buttonVariants({ variant: buttonVariant }), // gaya tombol dari buttonVariants
          "h-(--cell-size) w-(--cell-size) select-none p-0 aria-disabled:opacity-50", // Kelas Tailwind: ukuran, jarak, gaya saat nonaktif.
          defaultClassNames.button_next, // kelas bawaan untuk tombol bulan berikutnya
        ),
        month_caption: cn( // kelas judul bulan
          "flex h-(--cell-size) w-full items-center justify-center px-(--cell-size)", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak.
          defaultClassNames.month_caption, // kelas bawaan judul bulan
        ),
        dropdowns: cn( // kelas pemilih dropdown bulan dan tahun
          "flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium", // Kelas Tailwind: tata letak flex atau grid, ukuran, tipografi.
          defaultClassNames.dropdowns, // kelas bawaan dropdown
        ),
        dropdown_root: cn( // kelas pembungkus dropdown
          "has-focus:border-ring border-input shadow-xs has-focus:ring-ring/50 has-focus:ring-[3px] relative rounded-md border", // Kelas Tailwind: posisi dan lapisan, warna dan tepi, sudut dan bayangan, gaya fokus keyboard.
          defaultClassNames.dropdown_root, // kelas bawaan pembungkus dropdown
        ),
        dropdown: cn("bg-popover absolute inset-0 opacity-0", defaultClassNames.dropdown), // Properti dropdown = cn("bg-popover absolute inset-0 opacity-0", defaultClassN....
        caption_label: cn( // kelas label judul bulan
          "select-none font-medium", // Kelas Tailwind: tipografi.
          captionLayout === "label" // mode label: teks biasa; selain itu tampil sebagai dropdown
            ? "text-sm" // kelas untuk mode label
            : "[&>svg]:text-muted-foreground flex h-8 items-center gap-1 rounded-md pl-2 pr-1 text-sm [&>svg]:size-3.5", // kelas untuk mode dropdown
          defaultClassNames.caption_label, // kelas bawaan label
        ),
        table: "w-full border-collapse", // Properti table = "w-full border-collapse".
        weekdays: cn("flex", defaultClassNames.weekdays), // Properti weekdays = cn("flex", defaultClassNames.weekdays).
        weekday: cn( // kelas baris nama hari
          "text-muted-foreground flex-1 select-none rounded-md text-[0.8rem] font-normal", // Kelas Tailwind: tata letak flex atau grid, warna dan tepi, tipografi, sudut dan bayangan.
          defaultClassNames.weekday, // kelas bawaan nama hari
        ),
        week: cn("mt-2 flex w-full", defaultClassNames.week), // Properti week = cn("mt-2 flex w-full", defaultClassNames.week).
        week_number_header: cn("w-(--cell-size) select-none", defaultClassNames.week_number_header), // Properti week_number_header = cn("w-(--cell-size) select-none", defaultClassNames.week_....
        week_number: cn( // kelas nomor minggu
          "text-muted-foreground select-none text-[0.8rem]", // Kelas Tailwind: warna dan tepi.
          defaultClassNames.week_number, // kelas bawaan nomor minggu
        ),
        day: cn( // kelas sel hari
          "group/day relative aspect-square h-full w-full select-none p-0 text-center [&:first-child[data-selected=true]_button]:rounded-l-md [&:last-child[data-selected=true]_button]:rounded-r-md", // Kelas Tailwind: posisi dan lapisan, ukuran, jarak, sudut dan bayangan, selector anak.
          defaultClassNames.day, // kelas bawaan sel hari
        ),
        range_start: cn("bg-accent rounded-l-md", defaultClassNames.range_start), // Properti range_start = cn("bg-accent rounded-l-md", defaultClassNames.range_start).
        range_middle: cn("rounded-none", defaultClassNames.range_middle), // Properti range_middle = cn("rounded-none", defaultClassNames.range_middle).
        range_end: cn("bg-accent rounded-r-md", defaultClassNames.range_end), // Properti range_end = cn("bg-accent rounded-r-md", defaultClassNames.range_end).
        today: cn( // kelas sel hari ini
          "bg-accent text-accent-foreground rounded-md data-[selected=true]:rounded-none", // Kelas Tailwind: warna dan tepi, sudut dan bayangan.
          defaultClassNames.today, // kelas bawaan sel hari ini
        ),
        outside: cn( // kelas hari di luar bulan berjalan
          "text-muted-foreground aria-selected:text-muted-foreground", // Kelas Tailwind: warna dan tepi.
          defaultClassNames.outside, // kelas bawaan hari di luar bulan
        ),
        disabled: cn("text-muted-foreground opacity-50", defaultClassNames.disabled), // Properti disabled = cn("text-muted-foreground opacity-50", defaultClassNames.....
        hidden: cn("invisible", defaultClassNames.hidden), // Properti hidden = cn("invisible", defaultClassNames.hidden).
        ...classNames, // sebar classNames dari pemanggil terakhir, supaya bisa menimpa semuanya
      }}
      components={{
        Root: ({ className, rootRef, ...props }) => { // komponen pengganti Root: menerima className, rootRef, dan sisa props
          return <div data-slot="calendar" ref={rootRef} className={cn(className)} {...props} />; // Kembalikan <div data-slot="calendar" ref={rootRef} className={cn(cla....
        },
        Chevron: ({ className, orientation, ...props }) => { // komponen pengganti ikon panah (Chevron) menurut arah
          if (orientation === "left") { // Cabang: bila orientation === "left" terpenuhi, jalankan blok di bawah.
            return <ChevronLeftIcon className={cn("size-4", className)} {...props} />; // Kembalikan <ChevronLeftIcon className={cn("size-4", className)} {.......
          }

          if (orientation === "right") { // Cabang: bila orientation === "right" terpenuhi, jalankan blok di bawah.
            return <ChevronRightIcon className={cn("size-4", className)} {...props} />; // Kembalikan <ChevronRightIcon className={cn("size-4", className)} {......
          }

          return <ChevronDownIcon className={cn("size-4", className)} {...props} />; // Kembalikan <ChevronDownIcon className={cn("size-4", className)} {.......
        },
        DayButton: CalendarDayButton, // Properti DayButton = CalendarDayButton.
        WeekNumber: ({ children, ...props }) => { // komponen pengganti sel nomor minggu
          return ( // Kembalikan JSX komponen.
            // Elemen HTML <td>; atribut: tanpa atribut tambahan.
            <td {...props}>
              {/* Elemen HTML <div>; atribut: tanpa atribut tambahan. */}
              <div className="flex size-(--cell-size) items-center justify-center text-center">
                {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
                {children}
              </div>
            </td>
          );
        },
        ...components, // sebar components dari pemanggil terakhir
      }}
      {...props}
    />
  );
}

function CalendarDayButton({ // Fungsi komponen CalendarDayButton (deklarasi biasa, bukan forwardRef).
  className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
  day, // Nilai day (ditulis dengan nama yang sama sebagai properti atau parameter).
  modifiers, // Nilai modifiers (ditulis dengan nama yang sama sebagai properti atau parameter).
  ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
}: React.ComponentProps<typeof DayButton>) { // tipe props: semua props DayButton milik react-day-picker
  const defaultClassNames = getDefaultClassNames(); // Konstanta defaultClassNames = getDefaultClassNames().

  const ref = React.useRef<HTMLButtonElement>(null); // ref = ref: kotak nilai yang bertahan antar render tanpa memicu render ulang.
  React.useEffect(() => { // Efek samping: jalan setelah render; dependency array di akhir blok menentukan kapan diulang.
    if (modifiers.focused) ref.current?.focus(); // bila hari ini punya fokus keyboard, pindahkan fokus DOM ke tombolnya
  }, [modifiers.focused]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Button; atribut: ref diteruskan dari forwardRef; variant = pilihan varian gaya; size = pilihan ukuran; data-day; data-selected-single; data-range-start; data-range-end; data-range-middle; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // atribut data-* menandai keadaan tanggal (terpilih tunggal, awal, akhir, atau tengah rentang) supaya selector CSS di className bisa mewarnainya; data-day menyimpan tanggal sebagai teks.
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      data-day={day.date.toLocaleDateString()}
      data-selected-single={
        modifiers.selected && // data-selected-single bernilai true hanya untuk hari terpilih tunggal (bukan awal, akhir, atau tengah rentang)
        !modifiers.range_start && // bukan awal rentang
        !modifiers.range_end && // bukan akhir rentang
        !modifiers.range_middle // bukan tengah rentang
      }
      data-range-start={modifiers.range_start}
      data-range-end={modifiers.range_end}
      data-range-middle={modifiers.range_middle}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground data-[range-middle=true]:bg-accent data-[range-middle=true]:text-accent-foreground data-[range-start=true]:bg-primary data-[range-start=true]:text-primary-foreground data-[range-end=true]:bg-primary data-[range-end=true]:text-primary-foreground group-data-[focused=true]/day:border-ring group-data-[focused=true]/day:ring-ring/50 flex aspect-square h-auto w-full min-w-(--cell-size) flex-col gap-1 font-normal leading-none data-[range-end=true]:rounded-md data-[range-middle=true]:rounded-none data-[range-start=true]:rounded-md group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:ring-[3px] [&>span]:text-xs [&>span]:opacity-70", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, warna dan tepi, tipografi, dan lainnya.
        defaultClassNames.day, // kelas bawaan untuk sel hari ditaruh terakhir
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    />
  );
}

export { Calendar, CalendarDayButton }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/calendar".
