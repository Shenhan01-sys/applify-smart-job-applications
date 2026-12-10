/**
 * src/services/resumeService.ts : simpan, baca, hapus, dan buka CV pengguna di Supabase Storage.
 *
 * PERAN FILE
 * CV adalah berkas yang dilampirkan agen saat mengisi formulir lowongan. Berkasnya disimpan di Supabase Storage
 * (bucket privat `resumes`), dan alamat objeknya (path) disimpan di kolom `profiles.resume_url`. File ini membungkus
 * keempat operasi itu dan menjaga urutannya supaya aman: CV lama tidak pernah hilang kalau CV baru gagal, dan tidak
 * ada berkas "yatim" (ada di Storage tetapi tidak tercatat di profil). Aturan murni (ukuran, tipe, tanda %PDF-,
 * bentuk path) ada di src/lib/resumeUpload.ts supaya bisa dites tanpa Supabase.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: src/routes/profile.tsx (kartu "CV untuk Dilampirkan": getResume saat halaman dibuka, uploadResume
 * saat memilih berkas, removeResume, openResume untuk "Lihat CV").
 * Memanggil: src/lib/supabase.ts (Storage dan tabel profiles), src/lib/appConfig.ts (isMockMode),
 * src/lib/authErrors.ts (describeError), src/lib/resumeUpload.ts (validasi dan pembentuk path).
 * Hilir: saat draf diajukan ke Persetujuan, backend (service role) membuat signed URL dari path ini, lalu worker
 * mengunduh CV dan melampirkannya ke formulir (lihat database/migrations/2026-11-20_resume_storage.sql).
 *
 * ANALOGI LARAVEL / MYSQL
 * uploadResume ~ `Storage::disk('private')->putFileAs($userId, $file, "cv-$time.pdf")` lalu
 * `$profile->update(['resume_url' => $path])`. openResume ~ `Storage::temporaryUrl($path, now()->addSeconds(60))`.
 * Kebijakan bucket (RLS pada storage.objects) mirip policy yang hanya mengizinkan akses ke folder bernama id pengguna.
 *
 * DAFTAR ISI
 *   - BUCKET            : nama bucket Storage.
 *   - ResumeError       : galat berpesan Indonesia siap tampil.
 *   - fail              : pembuat ResumeError dari galat mentah (mengembalikan, bukan melempar).
 *   - demoResume        : penyimpanan memori untuk mode demo.
 *   - removeObjectQuietly : hapus objek tanpa pernah melempar galat.
 *   - readHead          : baca byte awal berkas untuk pemeriksaan isi.
 *   - getResume, uploadResume, removeResume, openResume : empat operasi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa nama berkas memuat waktu (cv-<angka>.pdf) dan unggah memakai upsert: false?
 *   J: Supaya CV baru tidak menimpa CV lama sebelum penggantian berhasil. Objek lama baru dihapus SESUDAH path baru
 *      tersimpan di profil. Bila langkah di tengah gagal, pengguna tetap punya CV lama.
 *   T: Kenapa memeriksa lima byte pertama berkas PDF?
 *   J: Ekstensi dan tipe MIME bisa dipalsukan (mis. DOCX diganti nama menjadi .pdf). PDF yang sah selalu diawali %PDF-.
 *      Berkas rusak ditolak sebelum apa pun diunggah, jadi tidak pernah menggantikan CV yang sah. DOC dan DOCX tidak
 *      diperiksa isinya.
 *   T: Apa yang terjadi kalau berkas sudah terunggah tetapi menyimpan path ke profil gagal?
 *   J: Berkas baru dihapus lagi (removeObjectQuietly) supaya tidak jadi berkas yatim, lalu galat dilempar ke pengguna.
 *   T: Kenapa tautan lihat CV hanya berlaku 60 detik?
 *   J: Bucket bersifat privat. Signed URL (tautan bertanda tangan sementara) dibuat saat diminta dan dipakai segera
 *      di tab baru; tautan yang bocor cepat kedaluwarsa.
 */
// supabase = klien Supabase JS bersama. Di file ini dipakai untuk tabel `profiles` (supabase.from) dan Storage
// (supabase.storage.from(bucket).upload / remove / createSignedUrl).
import { supabase } from "@/lib/supabase";
// isMockMode() = true bila build memakai VITE_MOCK_MODE=true (mode demo, tanpa Supabase).
import { isMockMode } from "@/lib/appConfig";
// describeError(err, fallback) = ubah galat Supabase atau jaringan menjadi kalimat Indonesia yang bisa ditindaklanjuti.
import { describeError } from "@/lib/authErrors";
// Aturan murni dari src/lib/resumeUpload.ts (tanpa efek samping, mudah dites):
//   RESUME_HEAD_BYTES        = berapa byte awal berkas yang dibaca (5, untuk tanda "%PDF-");
//   RESUME_REASON_UNREADABLE = pesan bila berkas tidak bisa dibaca;
//   parseResumePath          = periksa nilai kolom resume_url: harus "<id pengguna>/<nama berkas sah>", selain itu null;
//   resumeObjectPath         = bentuk path objek baru "<id pengguna>/cv-<waktu>.<ekstensi>";
//   validateResumeContent    = cek isi (PDF wajib diawali %PDF-);
//   validateResumeFile       = cek ukuran (maks 5 MB) dan tipe (PDF, DOC, DOCX);
//   ResumeRef                = tipe { path, fileName }. `type` di depannya berarti impor tipe saja (hilang saat build).
import {
  RESUME_HEAD_BYTES, // jumlah byte awal berkas yang dibaca untuk memeriksa isi
  RESUME_REASON_UNREADABLE, // pesan bila berkas tidak bisa dibaca
  parseResumePath, // mengubah path tersimpan menjadi rujukan sah milik pengguna ini
  resumeObjectPath, // menyusun path objek di bucket dari user, ekstensi, dan waktu
  validateResumeContent, // memeriksa byte awal (magic bytes) cocok dengan ekstensi
  validateResumeFile, // memeriksa nama, ukuran, dan jenis berkas
  type ResumeRef, // tipe rujukan CV { path, fileName }
} from "@/lib/resumeUpload";

// Nama bucket Storage. Bucket = "folder tingkat atas" di Supabase Storage. Bucket ini privat: tidak ada URL publik,
// akses lewat signed URL atau kebijakan per folder pengguna.
/** Bucket privat. Path objek `<user_id>/<nama-berkas>` disimpan di `profiles.resume_url`. */
const BUCKET = "resumes";

/**
 * ResumeError : galat dengan pesan Indonesia yang siap dibaca pengguna (halaman Profil menampilkannya apa adanya).
 *
 * Parameter: message = kalimat untuk pengguna; cause = galat asli (opsional) untuk keperluan debug.
 * `super(message, { cause })` memakai fitur "error cause" JavaScript modern: galat asli ikut tersimpan di properti `cause`.
 * Kalau diubah: bila diganti Error biasa, profile.tsx tidak bisa membedakan pesan yang aman ditampilkan dari galat teknis.
 */
/** Galat dengan pesan berbahasa Indonesia yang siap dibaca pengguna. */
export class ResumeError extends Error {
  constructor(message: string, cause?: unknown) { // constructor menerima pesan dan penyebab asli (opsional)
    super(message, { cause }); // teruskan ke Error bawaan; { cause } menyimpan galat asli
    this.name = "ResumeError"; // nama kelas agar mudah dikenali
  }
}

// fail : MEMBUAT (bukan melempar) ResumeError dari awalan + penjelasan galat. Dipakai sebagai `throw fail(...)` di bawah.
// prefix = kalimat konteks ("CV belum terunggah."); describeError menambahkan penyebab dalam bahasa Indonesia.
const fail = (prefix: string, err: unknown) => new ResumeError(`${prefix} ${describeError(err, "Coba lagi.")}`, err);

// Tipe `ResumeRef | null` = bisa berisi rujukan CV atau kosong. `let` karena nilainya diganti saat unggah atau hapus.
// Mode demo tidak punya Storage: CV disimpan di memori saja selama halaman terbuka.
let demoResume: ResumeRef | null = null;

/**
 * removeObjectQuietly : hapus satu objek di Storage tanpa PERNAH melempar galat.
 *
 * Parameter: path = path objek di bucket. Nilai kembali: Promise<void>.
 * Dipakai untuk pembersihan sampingan (hapus CV lama, batalkan unggahan) yang tidak boleh menggagalkan proses utama.
 * Kasus tepi: gagal menghapus hanya menyisakan satu berkas yatim di folder pengguna sendiri; tidak ada kebocoran.
 * Efek samping: menghapus objek di Storage.
 * Kalau diubah: bila try/catch dibuang, kegagalan pembersihan bisa membuat unggahan yang sebenarnya sukses tampil gagal.
 */
/** Menghapus objek di Storage tanpa melempar: dipakai untuk bersih-bersih yang tidak boleh menggagalkan proses utama. */
async function removeObjectQuietly(path: string): Promise<void> {
  try { // pembersihan sampingan tidak boleh melempar galat
    await supabase.storage.from(BUCKET).remove([path]); // hapus objek dari bucket "resumes"
  } catch { // sengaja diabaikan: objek yatim bukan galat bagi pengguna
    // dibiarkan: objek yatim paling buruk menyisakan satu berkas di folder pengguna sendiri
  }
}

/**
 * readHead : baca beberapa byte pertama berkas untuk pemeriksaan isi.
 *
 * Parameter: file = objek File dari input berkas. Nilai kembali: Uint8Array (larik byte) sepanjang RESUME_HEAD_BYTES.
 * Langkah: file.slice(0, 5) memotong tanpa membaca seluruh berkas, .arrayBuffer() membacanya, lalu dibungkus Uint8Array.
 * Kasus tepi: gagal membaca dilempar sebagai ResumeError (BUKAN dianggap lolos), supaya berkas yang tidak terbaca ditolak.
 */
/** Byte awal berkas untuk pemeriksaan isi. Gagal membaca berkas dianggap galat, bukan lolos. */
async function readHead(file: File): Promise<Uint8Array> {
  try { // membaca berkas bisa gagal
    return new Uint8Array(await file.slice(0, RESUME_HEAD_BYTES).arrayBuffer()); // baca byte awal berkas (sebanyak RESUME_HEAD_BYTES) sebagai Uint8Array
  } catch (err) { // berkas tidak terbaca
    throw new ResumeError(RESUME_REASON_UNREADABLE, err); // lempar galat dengan alasan Indonesia
  }
}

/**
 * getResume : CV yang tersimpan di profil pengguna, atau null bila belum ada.
 *
 * Parameter: userId = id pengguna (auth.users.id = profiles.id). Nilai kembali: ResumeRef { path, fileName } atau null.
 * Langkah: mode demo mengembalikan demoResume; mode nyata menjalankan SELECT resume_url FROM profiles WHERE id = :userId
 * LIMIT 1 (maybeSingle = satu baris atau null, tanpa galat bila tidak ada), lalu parseResumePath memeriksa nilainya.
 * Kasus tepi: kolom kosong atau nilai yang bukan path sah (URL lama, folder milik orang lain) menghasilkan null.
 * Galat database dilempar sebagai ResumeError "CV belum bisa dimuat.". Efek samping: hanya membaca.
 *
 * Kalau diubah: melewatkan parseResumePath membuat nilai resume_url yang tidak sah ikut dipercaya dan dibuka sebagai CV.
 */
/** CV yang tersimpan di profil, atau null bila belum ada (atau nilainya bukan path CV yang sah). */
export async function getResume(userId: string): Promise<ResumeRef | null> {
  if (isMockMode()) return demoResume; // mode demo: kembalikan CV di memori
  // `(data as { resume_url?: unknown } | null)?.resume_url` di bawah: anggap data berbentuk objek ber-resume_url atau null,
  // lalu `?.` mengambil nilainya hanya bila ada. Hasilnya diperiksa parseResumePath, jadi tipenya `unknown` tidak berbahaya.
  const { data, error } = await supabase.from("profiles").select("resume_url").eq("id", userId).maybeSingle();
  if (error) throw fail("CV belum bisa dimuat.", error); // galat membaca profil: lempar
  return parseResumePath((data as { resume_url?: unknown } | null)?.resume_url, userId); // ubah teks path menjadi rujukan sah, atau null
}

/**
 * uploadResume : unggah CV baru, simpan path-nya di profil, lalu hapus CV lama.
 *
 * Parameter: userId = id pengguna; file = berkas pilihan pengguna. Nilai kembali: ResumeRef CV baru.
 * Langkah kerja (urutan ini penting):
 *   1. validateResumeFile: ukuran tidak nol dan maksimal 5 MB, tipe PDF/DOC/DOCX. Gagal -> ResumeError dengan alasannya.
 *   2. readHead + validateResumeContent: PDF wajib diawali %PDF-. Berkas yang isinya tidak sah ditolak SEBELUM apa pun
 *      berubah, jadi CV lama tidak pernah tergantikan berkas rusak.
 *   3. resumeObjectPath: path baru "<userId>/cv-<waktu>.<ekstensi>". Nama berbeda tiap unggahan, jadi tidak menimpa yang lama.
 *   4. Mode demo: simpan rujukan di memori lalu selesai.
 *   5. Baca CV lama (bila gagal dibaca, unggahan tetap jalan; CV lama saja yang tidak terhapus).
 *   6. Unggah ke Storage dengan contentType dan upsert: false (jangan menimpa objek yang sudah ada).
 *   7. UPDATE profiles SET resume_url = :path WHERE id = :userId, lalu .select("id") agar tahu berapa baris yang kena.
 *      Bila galat atau nol baris (profil belum dibuat): berkas baru dihapus lagi, lalu galat dilempar.
 *   8. Hanya setelah semua berhasil, objek CV lama dihapus (selama path-nya berbeda).
 * Kasus tepi: unggah gagal -> "CV belum terunggah."; simpan profil gagal -> "CV terunggah tetapi belum tersimpan di profil.".
 * Efek samping: menulis ke Storage dan tabel profiles; menghapus objek lama.
 *
 * Kalau diubah: memindahkan pemeriksaan isi ke setelah unggah membuat berkas rusak sempat menimpa/menghapus CV sah;
 * menghapus CV lama SEBELUM profil tersimpan membuat pengguna kehilangan CV bila langkah berikutnya gagal.
 */
/**
 * Memeriksa isi berkas (PDF wajib diawali `%PDF-`), mengunggah CV baru, menyimpan path-nya di profil, lalu menghapus CV lama.
 * Berkas yang isinya tidak sah ditolak sebelum apa pun berubah, jadi CV lama tidak pernah hilang karenanya. Bila penyimpanan di profil gagal,
 * berkas yang baru diunggah dihapus lagi supaya tidak ada berkas yatim.
 */
// Langkah: (1) validasi nama, ukuran, dan jenis berkas; (2) baca byte awal dan cocokkan dengan ekstensi (magic bytes); (3) susun path objek unik; (4) mode demo berhenti di memori; (5) unggah ke Storage; (6) simpan path ke profil; (7) hapus CV lama. Galat di tiap langkah dilempar sebagai ResumeError berpesan Indonesia.
export async function uploadResume(userId: string, file: File): Promise<ResumeRef> {
  const check = validateResumeFile(file);
  if (!check.ok) throw new ResumeError(check.reason);
  // Isi PDF diperiksa sebelum apa pun diunggah, supaya berkas rusak tidak pernah menggantikan (dan menghapus) CV yang sah.
  const content = validateResumeContent(check.ext, await readHead(file));
  if (!content.ok) throw new ResumeError(content.reason);
  const path = resumeObjectPath(userId, check.ext, Date.now());

  if (isMockMode()) { // mode demo: tidak ada storage
    demoResume = parseResumePath(path, userId); // simpan rujukan di memori
    return demoResume as ResumeRef; // kembalikan rujukan demo
  }

  // KONSEP: unggah CV dua langkah, yaitu (1) taruh berkas di Storage bucket "resumes", (2) simpan path-nya di profiles.resume_url. Bila langkah 2 gagal, objek yang baru diunggah dihapus lagi supaya tidak ada sisa; CV lama baru dihapus SESUDAH langkah 2 berhasil, jadi pengguna tidak pernah kehilangan CV lama bila unggah baru gagal.
  // `.catch(() => null)` pada Promise = bila getResume gagal, hasilnya null alih-alih melempar galat.
  // CV lama dibaca lebih dulu supaya bisa dihapus setelah yang baru tersimpan. Gagal membaca tidak menahan unggahan.
  const previous = await getResume(userId).catch(() => null);

  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: check.contentType, upsert: false }); // unggah ke bucket; upsert:false = tolak bila path sudah ada
  if (uploadError) throw fail("CV belum terunggah.", uploadError); // unggah gagal: lempar; belum ada yang berubah di database

  // `.select("id")` setelah update membuat Supabase mengembalikan baris yang terkena. `error: saveError` = ganti nama variabel
  // (destructuring dengan alias) supaya tidak bentrok dengan uploadError di atas.
  // Padanan SQL: UPDATE profiles SET resume_url = :path WHERE id = :userId RETURNING id. .select("id") membuat Supabase mengembalikan baris yang berubah; nol baris berarti profil belum ada (UPDATE tidak membuat baris, beda dengan upsert).
  const { data, error: saveError } = await supabase.from("profiles").update({ resume_url: path }).eq("id", userId).select("id");
  // Dua kemungkinan gagal: galat database, atau nol baris terkena (profil pengguna belum ada). Keduanya membatalkan unggahan.
  if (saveError || !data || data.length === 0) {
    await removeObjectQuietly(path); // batalkan: hapus objek yang baru diunggah
    if (saveError) throw fail("CV terunggah tetapi belum tersimpan di profil.", saveError); // galat database: lempar dengan pesan "terunggah tetapi belum tersimpan"
    throw new ResumeError("CV belum tersimpan karena profilmu belum ditemukan. Simpan profil dulu, lalu unggah CV lagi."); // tidak ada baris profil: minta pengguna menyimpan profil dulu
  }

  if (previous && previous.path !== path) await removeObjectQuietly(previous.path); // hapus CV lama bila ada dan path-nya berbeda
  // fileName = bagian setelah garis miring terakhir, mis. "cv-1765000000000.pdf". lastIndexOf("/") + 1 = posisi karakter
  // pertama sesudah "/".
  return { path, fileName: path.slice(path.lastIndexOf("/") + 1) };
}

/**
 * removeResume : hapus CV dari profil dan dari Storage.
 *
 * Parameter: userId. Nilai kembali: Promise<void>.
 * Langkah: (1) mode demo: kosongkan memori; (2) baca CV saat ini; (3) set kolom profil menjadi NULL; bila galat, berhenti dan
 * lempar; (4) baru hapus objeknya di Storage secara diam-diam.
 * Alasan urutan: kolom dikosongkan DULU supaya tidak ada rujukan menggantung ke berkas yang sudah hilang. Bila langkah (4)
 * gagal, hanya tersisa berkas yatim yang tidak dipakai siapa pun. Efek samping: menulis tabel profiles, menghapus objek.
 *
 * Kalau diubah: menghapus objek lebih dulu lalu kolom gagal dikosongkan akan meninggalkan resume_url menunjuk berkas yang
 * tidak ada, dan agen gagal melampirkan CV.
 */
/** Mengosongkan `profiles.resume_url` lebih dulu, baru menghapus objeknya. Gagal menghapus objek tidak dianggap galat. */
export async function removeResume(userId: string): Promise<void> {
  if (isMockMode()) { // mode demo
    demoResume = null; // kosongkan CV di memori
    return; // selesai
  }
  const current = await getResume(userId); // baca CV sekarang agar tahu objek storage yang harus dihapus
  const { error } = await supabase.from("profiles").update({ resume_url: null }).eq("id", userId); // Padanan SQL: UPDATE profiles SET resume_url = NULL WHERE id = :userId (CV dilepas dulu dari profil)
  if (error) throw fail("CV belum terhapus.", error); // gagal: lempar; objek storage tidak disentuh
  if (current) await removeObjectQuietly(current.path); // sesudah database bersih, hapus objek di storage
}

/**
 * openResume : buat tautan sementara untuk melihat CV.
 *
 * Parameter: path = path objek (dari ResumeRef). Nilai kembali: string URL bertanda tangan (signed URL) yang berlaku 60 detik.
 * Pemanggil membukanya dengan window.open(url, "_blank", "noopener") (noopener = tab baru tidak mendapat akses ke tab asal).
 * Kasus tepi: mode demo tidak mendukung; galat atau URL kosong -> ResumeError "CV belum bisa dibuka.". Efek samping:
 * meminta server Storage membuat tanda tangan (tidak mengubah data).
 *
 * Kalau diubah: memperbesar 60 menjadi nilai besar memperpanjang masa tautan bisa dipakai orang lain bila bocor.
 */
/** URL bertanda tangan yang berlaku 60 detik. Pemanggil membukanya di tab baru dengan `window.open(url, "_blank", "noopener")`. */
export async function openResume(path: string): Promise<string> {
  if (isMockMode()) throw new ResumeError("Melihat CV tidak tersedia di mode demo."); // mode demo tidak bisa membuka berkas sungguhan
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60); // minta URL bertanda tangan yang berlaku 60 detik untuk objek privat
  if (error || !data?.signedUrl) throw fail("CV belum bisa dibuka.", error); // gagal atau tidak ada URL: lempar galat
  return data.signedUrl; // kembalikan URL sementara
}
