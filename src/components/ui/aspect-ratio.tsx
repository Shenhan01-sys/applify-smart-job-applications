// KOMPONEN UI shadcn/ui: aspect-ratio. Fungsi: pembungkus yang menjaga rasio lebar-tinggi.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: aspect-ratio (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/aspect-ratio". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as AspectRatioPrimitive from "@radix-ui/react-aspect-ratio"; // Primitive Radix "aspect-ratio" diimpor sebagai namespace AspectRatioPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

const AspectRatio = AspectRatioPrimitive.Root; // AspectRatio hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

export { AspectRatio }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/aspect-ratio".
