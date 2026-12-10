// KOMPONEN UI shadcn/ui: resizable. Fungsi: panel yang lebarnya bisa diseret (react-resizable-panels).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/resizable". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import { GripVertical } from "lucide-react"; // Ikon GripVertical dari lucide-react (SVG sebagai komponen React).
import { Group, Panel, Separator } from "react-resizable-panels"; // Impor { Group, Panel, Separator } dari "react-resizable-panels".

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const ResizablePanelGroup = ({ className, ...props }: React.ComponentProps<typeof Group>) => ( // ResizablePanelGroup: komponen fungsi biasa (tanpa forwardRef karena tidak butuh ref); className digabung lewat cn() dan sisa props diteruskan.
  // Elemen komponen Group; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <Group
    className={cn("flex h-full w-full data-[panel-group-direction=vertical]:flex-col", className)}
    {...props}
  />
);

const ResizablePanel = Panel; // Konstanta ResizablePanel = Panel.

const ResizableHandle = ({ // Fungsi ResizableHandle didefinisikan sebagai arrow function.
  withHandle, // Nilai withHandle (ditulis dengan nama yang sama sebagai properti atau parameter).
  className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
  ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
}: React.ComponentProps<typeof Separator> & { // Tipe props gabungan (&): semua props pegangan bawaan pustaka ditambah withHandle.
  withHandle?: boolean; // Prop withHandle (opsional) bertipe boolean.
}) => ( // Akhir daftar parameter; isi fungsi langsung mengembalikan JSX.
  // Elemen komponen Separator; atribut: className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  <Separator
    className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
      "relative flex w-px items-center justify-center bg-border after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 data-[panel-group-direction=vertical]:h-px data-[panel-group-direction=vertical]:w-full data-[panel-group-direction=vertical]:after:left-0 data-[panel-group-direction=vertical]:after:h-1 data-[panel-group-direction=vertical]:after:w-full data-[panel-group-direction=vertical]:after:-translate-y-1/2 data-[panel-group-direction=vertical]:after:translate-x-0 [&[data-panel-group-direction=vertical]>div]:rotate-90", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, warna dan tepi, gaya fokus keyboard, dan lainnya.
      className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
    )}
    {...props}
  >
    {/* {withHandle && (...)}: ikon pegangan hanya digambar bila withHandle true. */}
    {withHandle && (
      // Elemen HTML <div>; atribut: tanpa atribut tambahan.
      <div className="z-10 flex h-4 w-3 items-center justify-center rounded-sm border bg-border">
        {/* Elemen <GripVertical/> dalam satu baris; kelas: ukuran. */}
        <GripVertical className="h-2.5 w-2.5" />
      </div>
    )}
  </Separator>
);

export { ResizablePanelGroup, ResizablePanel, ResizableHandle }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/resizable".
