/**
 * src/routes/uji-portal.tsx : "Portal Uji Applify", formulir lamaran kerja TIRUAN di URL /uji-portal.
 *
 * PERAN FILE
 * Menyediakan halaman lowongan palsu milik Applify sendiri supaya seluruh jalur kirim agen (worker membuka halaman,
 * mengisi formulir, menekan tombol kirim, lalu mendeteksi halaman konfirmasi) bisa diuji end-to-end tanpa mengirim
 * apa pun ke perusahaan sungguhan. Halaman ini TIDAK menyimpan data dan TIDAK memanggil server mana pun: isian
 * hanya divalidasi di browser, lalu layar berganti ke halaman konfirmasi berisi nomor referensi acak.
 *
 * ROUTING BERBASIS FILE
 * Nama file `uji-portal.tsx` otomatis menjadi URL `/uji-portal` (daftar rute ditulis otomatis plugin
 * TanStackRouterVite ke src/routeTree.gen.ts). Rute ini publik dan tidak memakai AppShell (kerangka halaman
 * berlogin), karena worker membukanya sebagai tamu tanpa login. Analogi Laravel: satu route + view Blade berisi
 * form HTML yang dibuat khusus untuk sandbox uji, tanpa controller dan tanpa tabel di MySQL.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: worker Applify (Playwright, folder worker/) yang membuka alamat
 * https://applify-smart-job-applications.vercel.app/uji-portal untuk lowongan uji berlabel [UJI]. Alamat itu dikenali
 * oleh isTestPortalUrl() di src/lib/applyChannel.ts (dan salinan logikanya di backend/services/apply-channel.ts),
 * sehingga lowongan itu diarahkan ke jalur "agen (worker)", bukan Ekstensi Browser. Pengguna biasa menemukan lowongan
 * ini lewat pencarian "[UJI]" (konstanta TEST_LISTING_QUERY di src/lib/jobFilters.ts).
 * Tidak memanggil modul Applify lain: hanya TanStack Router dan React. Dua tautan di layar
 * konfirmasi menuju /applications dan /approvals.
 * Worker hanya boleh menekan tombol kirim di host yang tercantum pada env SUBMIT_ALLOWED_HOSTS (lihat
 * worker/src/lib/pageGuard.ts), jadi host portal uji ini bisa diizinkan sendiri tanpa risiko mengirim ke pihak lain.
 *
 * DAFTAR ISI
 *   - Route              : objek rute (judul tab, meta robots noindex).
 *   - Fields             : tipe data (type) tujuh isian formulir.
 *   - REQUIRED           : daftar isian yang wajib diisi.
 *   - validateUjiPortal  : fungsi murni validasi isian (diekspor supaya bisa dites).
 *   - UjiPortalPage      : komponen formulir + layar konfirmasi.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa ada portal tiruan di dalam aplikasi? Bukankah cukup melamar ke lowongan asli?
 *   J: Agen otomatis mengirim lamaran sungguhan, jadi menguji alurnya di portal perusahaan nyata berisiko mengirim
 *      lamaran palsu atau berulang. Portal uji ini memberi sasaran yang aman, bisa diulang, dan bentuk HTML-nya
 *      terkendali, sehingga bug alur kirim (isi, klik kirim, deteksi konfirmasi) bisa diperiksa tanpa efek ke dunia nyata.
 *   T: Bagaimana worker tahu lamaran "berhasil terkirim"?
 *   J: Worker membaca teks halaman sesudah menekan tombol. Komponen ini menampilkan kalimat "Terima kasih telah melamar"
 *      dan "Lamaran Anda sudah kami terima", yang dikenali pendeteksi konfirmasi di worker/src/lib/submitCheck.ts
 *      (fungsi classifySubmitResult). Tes tests/ujiPortal.test.ts menjaga kalimat itu tetap ada.
 *   T: Apakah data yang diketik tersimpan?
 *   J: Tidak. Tidak ada panggilan jaringan di file ini (tes yang sama memeriksa bahwa file tidak memuat panggilan
 *      database atau HTTP). Nomor referensi "UJI-..." hanya dihitung dari jam di browser.
 *   T: Kenapa meta robots "noindex, nofollow"?
 *   J: Supaya mesin pencari tidak mengindeks halaman lowongan palsu ini.
 */

// createFileRoute = pembuat rute berbasis file TanStack Router. Link = tautan navigasi router (tanpa memuat ulang).
import { createFileRoute, Link } from "@tanstack/react-router";
// useState = hook React: "variabel" yang kalau diubah membuat komponen digambar ulang. FormEvent = tipe TypeScript
// untuk objek kejadian submit formulir (`type` di depan nama artinya impor tipe saja, dibuang saat dikompilasi).
import { useState, type FormEvent } from "react";

/**
 * Route : definisi rute /uji-portal (komentar lama di bawah menjelaskan tujuan halaman).
 *
 * Opsi yang dipakai:
 *   - head      : judul tab "Portal Uji Applify — Formulir Lamaran Tiruan" dan tag <meta name="robots"
 *                 content="noindex, nofollow">. Tag robots meminta mesin pencari tidak mengindeks halaman.
 *   - component : UjiPortalPage.
 * Tidak ada pemeriksaan login dan tidak ada validasi query string: halaman terbuka untuk siapa pun, termasuk worker.
 *
 * Kalau diubah: mengganti string path di createFileRoute akan memutus kecocokan dengan nama file (generator rute
 * yang menulis path itu) dan dengan TEST_PORTAL_PATH di src/lib/applyChannel.ts, sehingga lowongan uji tidak lagi
 * dikenali sebagai Portal Uji.
 */
/**
 * Portal Uji Applify: formulir lamaran tiruan di domain Applify sendiri, untuk membuktikan jalur kirim agen
 * (isi formulir, tekan kirim, deteksi halaman konfirmasi) tanpa mengirim apa pun ke perusahaan sungguhan.
 * Tidak menyimpan data: isian hanya divalidasi di peramban lalu halaman menampilkan konfirmasi.
 * Worker hanya boleh menekan kirim di host yang ada di SUBMIT_ALLOWED_HOSTS, jadi host ini bisa diizinkan sendiri.
 */
export const Route = createFileRoute("/uji-portal")({
  head: () => ({
    meta: [
      { title: "Portal Uji Applify — Formulir Lamaran Tiruan" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: UjiPortalPage,
});

/**
 * Fields : bentuk data seluruh isian formulir. Tujuh properti: nama, email, telepon, kota, posisi, surat (teks
 * surat lamaran), dan setuju (kotak centang pernyataan, bertipe boolean; sisanya string).
 *
 * `type Fields = {...}` adalah alias tipe TypeScript (hanya ada saat kompilasi, tidak ada di JavaScript hasil).
 * Dipakai sebagai tipe state formulir dan sebagai dasar tipe galat: `Partial<Record<keyof Fields, string>>` =
 * objek yang kuncinya salah satu nama isian dan nilainya pesan galat (string); `Partial` membuat semua kunci opsional.
 */
type Fields = {
  nama: string;
  email: string;
  telepon: string;
  kota: string;
  posisi: string;
  surat: string;
  setuju: boolean;
};

/**
 * REQUIRED : nama isian yang wajib diisi: nama, email, telepon, surat, dan setuju. Isian kota dan posisi opsional.
 *
 * `Array<keyof Fields>` = array yang isinya hanya boleh nama properti dari Fields (TypeScript menolak salah ketik).
 * Dipakai oleh validateUjiPortal. Tes tests/ujiPortal.test.ts mencocokkan teks deklarasi ini persis.
 *
 * Kalau diubah: menambah "kota" ke daftar ini membuat kota wajib diisi; menghapus "email" membuat email boleh kosong
 * (tetapi bila diisi, formatnya tetap dicek di validateUjiPortal).
 */
const REQUIRED: Array<keyof Fields> = ["nama", "email", "telepon", "surat", "setuju"];

/**
 * validateUjiPortal : memeriksa isian formulir dan mengembalikan daftar pesan galat.
 *
 * Parameter: f = objek bertipe Fields (nilai semua isian saat tombol kirim ditekan).
 * Nilai kembali: objek `{ namaIsian: pesanGalat }`. Objek kosong `{}` berarti semua isian valid.
 * Efek samping: tidak ada (fungsi murni; diekspor agar mudah dites tanpa membuka halaman).
 *
 * Langkah kerja:
 *   1. Siapkan objek `errors` kosong.
 *   2. Untuk setiap nama di REQUIRED: ambil nilainya. Bila nilai boolean (kotak setuju), salah bila `false`. Bila
 *      string, salah bila kosong setelah `trim()` (spasi di ujung dibuang). Isian salah diberi pesan "Wajib diisi.".
 *   3. Bila email sudah terisi (belum ada galat email), cek bentuknya dengan regex.
 *
 * Regex email `^[^\s@]+@[^\s@]+\.[^\s@]+$` per bagian:
 *   - `^` dan `$`      : cocokkan seluruh string dari awal sampai akhir.
 *   - `[^\s@]+`        : satu atau lebih karakter yang bukan spasi dan bukan "@" (bagian nama pengguna).
 *   - `@`              : tepat satu tanda @.
 *   - `[^\s@]+` `\.`   : domain (bukan spasi/@), lalu satu titik literal (`\.`).
 *   - `[^\s@]+`        : akhiran seperti "com" atau "id".
 *   Regex ini sengaja longgar: hanya memastikan ada bentuk "x@y.z", bukan memverifikasi alamat sungguhan.
 *
 * Kasus tepi: `typeof v === "boolean" ? !v : v.trim() === ""` membedakan boolean dan string; tanpa pembeda ini
 * `.trim()` dipanggil pada boolean dan menimbulkan galat runtime. Email berisi spasi di ujung tetap lolos karena
 * `trim()` dipakai sebelum regex.
 *
 * Kalau diubah: menghapus baris regex membuat email seperti "abc" diterima. Mengubah pesan "Wajib diisi." mematahkan
 * tes yang mencocokkan kalimat itu.
 */
export function validateUjiPortal(f: Fields): Partial<Record<keyof Fields, string>> {
  const errors: Partial<Record<keyof Fields, string>> = {};
  for (const k of REQUIRED) {
    const v = f[k];
    if (typeof v === "boolean" ? !v : v.trim() === "") errors[k] = "Wajib diisi.";
  }
  if (!errors.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = "Format email tidak valid.";
  return errors;
}

/**
 * UjiPortalPage : komponen halaman formulir lamaran tiruan.
 *
 * Parameter: tidak ada. Nilai kembali: elemen JSX; ada DUA tampilan tergantung state `kode`:
 *   - `kode` null  : formulir (default).
 *   - `kode` terisi: layar konfirmasi "Terima kasih telah melamar" dengan nomor referensi.
 *
 * State (useState = variabel yang bila diubah, tampilan digambar ulang):
 *   - f      : nilai semua isian (objek Fields), awalnya semua kosong dan `setuju` false.
 *   - errors : pesan galat per isian, awalnya `{}`.
 *   - kode   : nomor referensi sukses; null selama belum berhasil mengirim.
 *
 * Langkah kerja saat tombol "Kirim Lamaran" ditekan (onSubmit):
 *   1. `e.preventDefault()` mencegah browser mengirim form dengan cara bawaan (yang akan memuat ulang halaman).
 *   2. Validasi lewat validateUjiPortal(f) dan simpan hasilnya ke `errors`.
 *   3. Bila ada galat (`Object.keys(found).length > 0`), berhenti: pesan galat tampil di bawah tiap isian.
 *   4. Bila lolos, buat nomor referensi `UJI-<jam sekarang dalam basis 36, huruf besar>` dan simpan ke `kode`,
 *      sehingga tampilan berganti ke layar konfirmasi. Tidak ada data yang dikirim ke mana pun.
 *
 * Efek samping: hanya mengubah state lokal komponen. Tidak ada jaringan, tidak ada penyimpanan.
 *
 * Elemen HTML yang relevan bagi pengisi formulir otomatis: <form id="applyForm">, tombol
 * <button id="submitBtn" type="submit">, serta label dan `id` tiap isian (htmlFor/id) agar pengisi formulir dan
 * pembaca layar sama-sama menemukan isian. Catatan jujur: pencarian di worker/, backend/, dan tes tidak menemukan
 * rujukan ke id "applyForm" atau "submitBtn", jadi tampaknya worker memakai pendeteksian umum, bukan id ini. Atribut `noValidate` pada form mematikan validasi
 * bawaan browser, jadi pesan galat dari validateUjiPortal yang tampil. `aria-invalid` dan `role="alert"` memberi
 * tahu pembaca layar bahwa isian salah.
 *
 * Kalau diubah: mengganti `id="submitBtn"` atau `id="applyForm"` kemungkinan tidak berpengaruh ke worker (tidak ada
 * rujukan yang ditemukan, lihat catatan di atas), tetapi tetap lebih aman dibiarkan. Mengubah kalimat konfirmasi
 * mematahkan deteksi "terkirim" di worker dan tes tests/ujiPortal.test.ts.
 */
function UjiPortalPage() {
    // Satu objek state untuk seluruh isian (bukan satu useState per isian) supaya penambahan isian cukup mengubah
    // tipe Fields dan nilai awal ini.
  const [f, setF] = useState<Fields>({ nama: "", email: "", telepon: "", kota: "", posisi: "", surat: "", setuju: false });
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const [kode, setKode] = useState<string | null>(null);

    // Handler submit. Dipanggil React saat <form> dikirim (tombol submit ditekan atau Enter di salah satu isian).
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateUjiPortal(f);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setKode(`UJI-${Date.now().toString(36).toUpperCase()}`);
  };

    // set(k) = pembuat handler onChange untuk isian bernama k (fungsi yang mengembalikan fungsi / "curried").
    // Parameter `e` hanya dipakai bentuk minimalnya: { target: { value, checked?, type? } }, jadi cocok untuk
    // <input>, <textarea>, dan kotak centang. Untuk kotak centang (`type === "checkbox"`) yang disimpan adalah
    // `!!e.target.checked` (tanda !! mengubah nilai apa pun menjadi boolean murni); selain itu string `value`.
    // `setF((p) => ({ ...p, [k]: ... }))` = bentuk fungsi pembaruan state: salin objek lama `p` dengan spread
    // (`...p`), lalu timpa satu kunci dinamis `[k]` (computed key). Dengan bentuk fungsi, pembaruan selalu
    // berdasarkan nilai terbaru walau beberapa ketikan terjadi cepat berturut-turut.
  const set = (k: keyof Fields) => (e: { target: { value: string; checked?: boolean; type?: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.type === "checkbox" ? !!e.target.checked : e.target.value }));

    // Cabang layar konfirmasi: bila `kode` sudah terisi, komponen langsung mengembalikan halaman terima kasih dan
    // tidak pernah menggambar formulir lagi (tidak ada tombol kembali ke formulir; muat ulang halaman untuk mengulang).
  if (kode) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <h1 className="text-2xl font-bold">Terima kasih telah melamar</h1>
        <p className="mt-3">Lamaran Anda sudah kami terima. Nomor referensi: <span className="font-mono font-semibold">{kode}</span>.</p>
        <p className="mt-3 text-sm text-muted-foreground">
          Ini Portal Uji Applify, bukan lowongan sungguhan. Tidak ada data yang disimpan atau diteruskan ke perusahaan.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/applications"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:opacity-90 transition"
          >
            Kembali ke Lamaran Saya
          </Link>
          <Link
            to="/approvals"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border-2 border-black/15 bg-white px-5 text-sm font-semibold hover:bg-black/[3%] transition"
          >
            Buka Persetujuan
          </Link>
        </div>
      </main>
    );
  }

    // field(...) = fungsi pembantu lokal (bukan komponen React) yang membuat satu blok <label> + <input> + pesan galat.
    // Parameter: k = nama isian, label = tulisan label, type = tipe input HTML (default "text"; "email" dan "tel"
    // membantu keyboard ponsel), required = bila true, tampil tanda bintang merah (hanya tampilan; validasi
    // sesungguhnya ada di validateUjiPortal). `value={f[k] as string}`: `as string` meyakinkan TypeScript bahwa
    // nilainya string (aman karena field() hanya dipanggil untuk isian teks, bukan `setuju`).
    // `aria-describedby` menunjuk ke id pesan galat hanya bila ada galat (undefined = atribut tidak dipasang).
  const field = (k: keyof Fields, label: string, type = "text", required = false) => (
    <div className="mt-4">
      <label htmlFor={k} className="block text-sm font-semibold">
        {label}{required && <span className="text-red-700"> *</span>}
      </label>
      <input
        id={k}
        name={k}
        type={type}
        value={f[k] as string}
        onChange={set(k)}
        aria-invalid={!!errors[k]}
        aria-describedby={errors[k] ? `${k}-err` : undefined}
        className="mt-1 w-full rounded-lg border-2 border-black/20 bg-white px-3 py-2"
      />
      {errors[k] && <p id={`${k}-err`} role="alert" className="mt-1 text-sm text-red-700">{label}: {errors[k]}</p>}
    </div>
  );

    // Tampilan formulir. Struktur: lencana "bukan lowongan sungguhan", judul, info posisi dan perusahaan tiruan, lalu
    // <form> berisi lima isian teks lewat field(...), textarea surat lamaran, kotak centang pernyataan, dan tombol kirim.
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <p className="inline-block rounded-full bg-[#D2F801] px-3 py-1 text-xs font-semibold">Portal Uji Applify · bukan lowongan sungguhan</p>
      <h1 className="mt-3 text-2xl font-bold">Formulir Lamaran Kerja</h1>
      <p className="mt-1 text-sm text-muted-foreground">Posisi: Staf Uji Coba · Perusahaan: Portal Uji Applify</p>
      <form id="applyForm" noValidate onSubmit={onSubmit} className="mt-4">
        {field("nama", "Nama Lengkap", "text", true)}
        {field("email", "Email", "email", true)}
        {field("telepon", "Nomor Telepon", "tel", true)}
        {field("kota", "Kota Domisili")}
        {field("posisi", "Posisi Saat Ini")}
        <div className="mt-4">
          <label htmlFor="surat" className="block text-sm font-semibold">Surat Lamaran<span className="text-red-700"> *</span></label>
          <textarea
            id="surat"
            name="surat"
            rows={6}
            value={f.surat}
            onChange={set("surat")}
            aria-invalid={!!errors.surat}
            className="mt-1 w-full rounded-lg border-2 border-black/20 bg-white px-3 py-2"
          />
          {errors.surat && <p role="alert" className="mt-1 text-sm text-red-700">Surat Lamaran: {errors.surat}</p>}
        </div>
        <div className="mt-4 flex items-start gap-2">
          <input id="setuju" name="setuju" type="checkbox" checked={f.setuju} onChange={set("setuju")} className="mt-1" />
          <label htmlFor="setuju" className="text-sm">Saya menyatakan data di atas benar.<span className="text-red-700"> *</span></label>
        </div>
        {errors.setuju && <p role="alert" className="mt-1 text-sm text-red-700">Pernyataan: {errors.setuju}</p>}
        <button id="submitBtn" type="submit" className="mt-6 rounded-xl bg-[#16150F] px-6 py-3 font-semibold text-[#F4F1E8]">
          Kirim Lamaran
        </button>
      </form>
    </main>
  );
}
