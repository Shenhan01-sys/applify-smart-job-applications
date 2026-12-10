// KOMPONEN UI shadcn/ui: sonner. Fungsi: pembungkus toast sonner (notifikasi kecil).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/sonner". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import { Toaster as Sonner } from "sonner"; // Impor { Toaster as Sonner } dari "sonner".

type ToasterProps = React.ComponentProps<typeof Sonner>; // Tipe TypeScript ToasterProps: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.

const Toaster = ({ ...props }: ToasterProps) => { // Fungsi Toaster didefinisikan sebagai arrow function.
  return ( // Kembalikan JSX komponen.
    // Elemen komponen Sonner; atribut: className digabung lewat cn(); toastOptions; sisa props pemanggil disebar ke elemen.
    // toastOptions.classNames: kelas Tailwind per bagian notifikasi (kotak toast, deskripsi, tombol aksi, tombol batal) supaya warnanya mengikuti tema aplikasi.
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: { // Objek kelas per bagian toast.
          toast: // Pilihan toast: kelasnya ada di baris berikut.
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg", // Kelas Tailwind: warna dan tepi, sudut dan bayangan.
          description: "group-[.toast]:text-muted-foreground", // Properti description = "group-[.toast]:text-muted-foreground".
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground", // Properti actionButton = "group-[.toast]:bg-primary group-[.toast]:text-primary-fo....
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground", // Properti cancelButton = "group-[.toast]:bg-muted group-[.toast]:text-muted-foregr....
        },
      }}
      {...props}
    />
  );
};

export { Toaster }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/sonner".
