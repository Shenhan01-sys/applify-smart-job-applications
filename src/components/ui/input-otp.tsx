// KOMPONEN UI shadcn/ui: input-otp. Fungsi: kolom kode sekali pakai (OTP).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/input-otp". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import { OTPInput, OTPInputContext } from "input-otp"; // Impor { OTPInput, OTPInputContext } dari "input-otp".
import { Minus } from "lucide-react"; // Ikon Minus dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

const InputOTP = React.forwardRef< // Komponen InputOTP dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof OTPInput>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof OTPInput> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, containerClassName, ...props }, ref) => ( // Fungsi render menerima className, containerClassName, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen komponen OTPInput; atribut: ref diteruskan dari forwardRef; containerClassName; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
  // containerClassName mengatur pembungkus (barisan kotak; memudar bila ada input disabled), sedangkan className mengatur input aslinya.
  <OTPInput
    ref={ref}
    containerClassName={cn(
      "flex items-center gap-2 has-[:disabled]:opacity-50", // Kelas Tailwind: tata letak flex atau grid.
      containerClassName, // Nilai containerClassName (ditulis dengan nama yang sama sebagai properti atau parameter).
    )}
    className={cn("disabled:cursor-not-allowed", className)}
    {...props}
  />
));
InputOTP.displayName = "InputOTP"; // Nama tampilan InputOTP untuk React DevTools dan pesan galat.

const InputOTPGroup = React.forwardRef< // Komponen InputOTPGroup dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<"div">, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<"div"> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => ( // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  <div ref={ref} className={cn("flex items-center", className)} {...props} /> // Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid.
));
InputOTPGroup.displayName = "InputOTPGroup"; // Nama tampilan InputOTPGroup untuk React DevTools dan pesan galat.

const InputOTPSlot = React.forwardRef< // Komponen InputOTPSlot dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<"div">, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<"div"> & { index: number } // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ index, className, ...props }, ref) => { // Fungsi render menerima index, className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const inputOTPContext = React.useContext(OTPInputContext); // Baca nilai konteks OTPInputContext ke inputOTPContext.
  const { char, hasFakeCaret, isActive } = inputOTPContext.slots[index]; // Destructuring: ambil karakter, status kursor, dan status aktif untuk kotak ke-index dari context.

  return ( // Kembalikan JSX komponen.
    // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    <div
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "relative flex h-9 w-9 items-center justify-center border-y border-r border-input text-sm shadow-sm transition-all first:rounded-l-md first:border-l last:rounded-r-md", // Kelas Tailwind: posisi dan lapisan, tata letak flex atau grid, ukuran, warna dan tepi, tipografi, dan lainnya.
        isActive && "z-10 ring-1 ring-ring", // Kotak yang sedang aktif diberi cincin sorot.
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
      {...props}
    >
      {/* Tampilkan karakter yang sudah diketik di kotak ini. */}
      {char}
      {hasFakeCaret && ( // Gambar kursor tiruan hanya di kotak yang sedang menunggu ketikan.
        // Elemen HTML <div>; atribut: tanpa atribut tambahan.
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {/* Elemen <div/> dalam satu baris; kelas: ukuran, warna dan tepi, animasi buka-tutup (data-state dari Radix). */}
          <div className="h-4 w-px animate-caret-blink bg-foreground duration-1000" />
        </div>
      )}
    </div>
  );
});
InputOTPSlot.displayName = "InputOTPSlot"; // Nama tampilan InputOTPSlot untuk React DevTools dan pesan galat.

const InputOTPSeparator = React.forwardRef< // Komponen InputOTPSeparator dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<"div">, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<"div"> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ ...props }, ref) => ( // Fungsi render menerima ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  // Elemen HTML <div>; atribut: tanpa atribut tambahan.
  <div ref={ref} role="separator" {...props}>
    {/* Elemen <Minus/> dalam satu baris. */}
    <Minus />
  </div>
));
InputOTPSeparator.displayName = "InputOTPSeparator"; // Nama tampilan InputOTPSeparator untuk React DevTools dan pesan galat.

export { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/input-otp".
