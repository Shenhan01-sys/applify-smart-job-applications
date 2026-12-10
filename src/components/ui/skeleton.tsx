// KOMPONEN UI shadcn/ui: skeleton. Fungsi: kotak abu berdenyut sebagai penanda memuat.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/skeleton". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) { // Fungsi komponen Skeleton (deklarasi biasa, bukan forwardRef).
  return <div className={cn("animate-pulse rounded-md bg-primary/10", className)} {...props} />; // Kembalikan <div className={cn("animate-pulse rounded-md bg-primary/1....
}

export { Skeleton }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/skeleton".
