/**
 * src/services/profileDocumentService.ts : dokumen tambahan di profil (transkrip nilai dan berkas portofolio).
 *
 * PERAN FILE
 * Selain CV, sebagian formulir lowongan meminta transkrip atau portofolio. File ini menyimpan dua dokumen opsional itu
 * dengan pola yang sama persis dengan CV (src/services/resumeService.ts): berkas masuk ke bucket Storage privat `resumes`,
 * path-nya disimpan di kolom profil (`profiles.transcript_url` untuk transkrip dan `profiles.portfolio_file_url` untuk
 * portofolio). Bedanya, satu fungsi di sini melayani dua jenis dokumen lewat parameter `kind`. Agen hanya
 * melampirkannya bila formulir lowongan punya kolom unggah yang cocok.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: src/components/profile/ProfileDocumentsCard.tsx (kartu "Dokumen tambahan (opsional)" di halaman Profil).
 * Memanggil: src/lib/supabase.ts (Storage dan tabel profiles), src/lib/appConfig.ts (isMockMode),
 * src/lib/authErrors.ts (describeError), src/lib/profileDocuments.ts (aturan murni: jenis, kolom, label, validasi, path,
 * tanda pengenal isi berkas, deteksi kolom belum ada). Hilir: worker membaca kolom yang sama saat mengisi formulir.
 *
 * ANALOGI LARAVEL / MYSQL
 * Sama seperti resumeService: `Storage::putFileAs()` lalu `$profile->update([...])`. Bedanya, nama kolom dipilih dinamis
 * dari tabel peta DOCUMENT_COLUMN[kind], mirip `$profile->update([$columnMap[$kind] => $path])`. Kolom baru ini belum tentu
 * ada di database (migrasi belum dijalankan), jadi ada galat khusus yang membuat halaman Profil tetap jalan.
 *
 * DAFTAR ISI
 *   - BUCKET                 : bucket Storage (sama dengan CV).
 *   - ProfileDocumentError   : galat berpesan Indonesia siap tampil.
 *   - DocumentsUnavailableError : kolom dokumen belum ada di database.
 *   - ProfileDocuments       : tipe peta { transcript, portfolio } -> rujukan atau null.
 *   - emptyDocuments, fail, demoDocuments, removeObjectQuietly : pembantu internal.
 *   - getProfileDocuments    : baca kedua dokumen.
 *   - uploadProfileDocument  : unggah satu dokumen (ganti yang lama).
 *   - removeProfileDocument  : hapus satu dokumen.
 *   - openProfileDocument    : tautan sementara untuk melihat dokumen.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa kolom diperiksa lebih dulu sebelum mengunggah?
 *   J: Bila migrasi kolom belum dijalankan, update profil pasti gagal. Tanpa pemeriksaan awal, berkas sempat terunggah lalu
 *      harus dihapus lagi. uploadProfileDocument membaca dokumen lama dulu; bila kolom tidak ada, ia berhenti dengan
 *      DocumentsUnavailableError sebelum satu byte pun diunggah.
 *   T: Kenapa isi berkas diperiksa dengan "magic bytes", bukan hanya ekstensi?
 *   J: Ekstensi dan MIME dari browser mudah dipalsukan. Tanda pengenal isi berkas (PDF diawali %PDF-, DOCX berupa arsip
 *      ZIP berawalan PK, DOC berformat OLE2) tidak ikut berubah bila berkas hanya diganti namanya. Hanya 1024 byte
 *      pertama yang dibaca, bukan seluruh berkas.
 *   T: Apa bedanya dengan resumeService?
 *   J: Logikanya sama (urut-urutan aman: unggah, simpan path, baru hapus yang lama). Di sini ada parameter jenis dokumen,
 *      pemeriksaan isi untuk ketiga format, dan galat khusus untuk kolom yang belum ada.
 */
// supabase = klien Supabase JS bersama: tabel `profiles` (supabase.from) dan Storage (supabase.storage.from(bucket)).
import { supabase } from "@/lib/supabase";
// isMockMode() = true bila build memakai VITE_MOCK_MODE=true; dokumen lalu disimpan di memori saja.
import { isMockMode } from "@/lib/appConfig";
// describeError(err, fallback) = ubah galat Supabase atau jaringan menjadi kalimat Indonesia.
import { describeError } from "@/lib/authErrors";
// Aturan murni dari src/lib/profileDocuments.ts (tanpa efek samping, mudah dites):
//   DOCUMENT_COLUMN     = peta jenis -> nama kolom profil (transcript -> transcript_url, portfolio -> portfolio_file_url);
//   DOCUMENT_KINDS      = daftar jenis dokumen; DOCUMENT_LABEL = nama tampil tiap jenis;
//   DOCUMENTS_UNAVAILABLE = pesan "Dokumen tambahan belum tersedia.";
//   documentObjectPath  = path objek baru "<id pengguna>/<jenis>-<waktu>.<ekstensi>";
//   documentReasonCorrupt = alasan penolakan bila isi berkas tidak cocok dengan formatnya;
//   hasDocumentMagicBytes = periksa tanda pengenal isi berkas (PDF, DOC, DOCX);
//   isMissingDocumentColumn = apakah galat berarti kolom belum ada di database (kode Postgres 42703 atau PGRST204);
//   parseDocumentPath   = periksa nilai kolom: "<id pengguna>/<jenis>-<waktu>.<ekstensi>", selain itu null;
//   validateDocumentFile = periksa ukuran (maks 5 MB) dan tipe (PDF, DOC, DOCX);
//   DocumentKind, DocumentRef = tipe (`type` di depannya: impor tipe saja, hilang saat build).
import {
  DOCUMENT_COLUMN, // peta jenis dokumen -> nama kolom di tabel profiles (transcript_url, portfolio_file_url)
  DOCUMENT_KINDS, // daftar jenis dokumen yang didukung
  DOCUMENT_LABEL, // peta jenis dokumen -> label tampil untuk pesan
  DOCUMENTS_UNAVAILABLE, // pesan bila kolom dokumen belum ada di database
  documentObjectPath, // menyusun path objek di bucket dari jenis, user, ekstensi, dan waktu
  documentReasonCorrupt, // pesan bila isi berkas tidak cocok dengan ekstensinya
  hasDocumentMagicBytes, // cek byte awal berkas (magic bytes) cocok dengan ekstensi
  isMissingDocumentColumn, // mengenali galat "kolom belum ada" dari Postgres
  parseDocumentPath, // mengubah teks path tersimpan menjadi DocumentRef, atau null bila tidak sah
  validateDocumentFile, // validasi nama, ukuran, dan jenis berkas sebelum diunggah
  type DocumentKind, // tipe: salah satu jenis dokumen
  type DocumentRef, // tipe: rujukan dokumen { path, fileName }
} from "@/lib/profileDocuments";

// Bucket Storage yang sama dengan CV (kebijakan per folder pengguna sudah ada di sana). Tidak dibuat bucket baru.
/** Bucket privat yang sama dengan CV. Path objek `<user_id>/<jenis>-<waktu>.<ekstensi>` disimpan di kolom profil per jenis. */
const BUCKET = "resumes";

/**
 * ProfileDocumentError : galat dengan pesan Indonesia yang siap dibaca pengguna.
 *
 * Parameter: message = kalimat untuk pengguna; cause = galat asli (opsional, disimpan di properti `cause`).
 * Kalau diubah: bila diganti Error biasa, ProfileDocumentsCard tidak bisa membedakan pesan aman tampil dari galat teknis.
 */
/** Galat dengan pesan berbahasa Indonesia yang siap dibaca pengguna. */
export class ProfileDocumentError extends Error {
  constructor(message: string, cause?: unknown) { // constructor menerima pesan dan penyebab asli (opsional)
    super(message, { cause }); // teruskan ke Error bawaan; opsi { cause } menyimpan galat asli untuk rantai penyebab
    this.name = "ProfileDocumentError"; // beri nama kelas agar mudah dikenali di log dan saat dicek instanceof
  }
}

/**
 * DocumentsUnavailableError : turunan khusus untuk "kolom dokumen belum ada di database" (migrasi belum dijalankan).
 *
 * Kartu dokumen menangkapnya dengan `instanceof DocumentsUnavailableError` lalu menampilkan keadaan "belum tersedia" tanpa
 * merusak halaman Profil lainnya. Pesan diambil dari DOCUMENTS_UNAVAILABLE.
 */
/** Kolom `transcript_url` / `portfolio_file_url` belum ada: migrasinya belum dijalankan. Halaman profil tetap jalan. */
export class DocumentsUnavailableError extends ProfileDocumentError {
  constructor(cause?: unknown) { // constructor hanya butuh penyebab; pesannya selalu DOCUMENTS_UNAVAILABLE
    super(DOCUMENTS_UNAVAILABLE, cause); // pesan tetap untuk kasus "fitur belum tersedia"
    this.name = "DocumentsUnavailableError"; // nama kelas untuk dikenali di kartu
  }
}

// Record<DocumentKind, X> = objek dengan satu entri per jenis dokumen (transcript dan portfolio). Nilainya rujukan berkas atau null.
export type ProfileDocuments = Record<DocumentKind, DocumentRef | null>;

// Fungsi (bukan konstanta) supaya tiap pemanggilan mendapat objek baru; konstanta bersama bisa tak sengaja ikut berubah.
const emptyDocuments = (): ProfileDocuments => ({ transcript: null, portfolio: null });

// fail : MEMBUAT (bukan melempar) galat yang tepat. Kolom belum ada -> DocumentsUnavailableError; selain itu
// ProfileDocumentError berpesan "<prefix> <penjelasan Indonesia>". Dipakai sebagai `throw fail(...)`.
/** Galat dasar: kolom yang belum ada menjadi DocumentsUnavailableError, yang lain berpesan Indonesia dengan awalan. */
const fail = (prefix: string, err: unknown): ProfileDocumentError =>
  isMissingDocumentColumn(err) ? new DocumentsUnavailableError(err) : new ProfileDocumentError(`${prefix} ${describeError(err, "Coba lagi.")}`, err); // galat kolom belum ada -> DocumentsUnavailableError; galat lain -> ProfileDocumentError dengan awalan pesan

// Penyimpanan memori mode demo; hilang saat halaman dimuat ulang.
// Mode demo tidak punya Storage: dokumen disimpan di memori saja selama halaman terbuka.
let demoDocuments: ProfileDocuments = emptyDocuments();

/**
 * removeObjectQuietly : hapus satu objek di Storage tanpa PERNAH melempar galat.
 *
 * Dipakai untuk pembersihan sampingan (batalkan unggahan, hapus dokumen lama) yang tidak boleh menggagalkan proses utama.
 * Kasus tepi: bila gagal, hanya tersisa satu berkas yatim di folder pengguna sendiri.
 */
/** Menghapus objek di Storage tanpa melempar: dipakai untuk bersih-bersih yang tidak boleh menggagalkan proses utama. */
async function removeObjectQuietly(path: string): Promise<void> {
  try { // galat storage tidak boleh menggagalkan alur utama
    await supabase.storage.from(BUCKET).remove([path]); // hapus objek dari bucket "resumes"; remove menerima daftar path
  } catch {
    // dibiarkan: objek yatim paling buruk menyisakan satu berkas di folder pengguna sendiri
  }
}

/**
 * getProfileDocuments : baca kedua dokumen tambahan milik pengguna.
 *
 * Parameter: userId. Nilai kembali: { transcript, portfolio }, tiap nilainya DocumentRef atau null.
 * Langkah: (1) mode demo: salinan demoDocuments (`{ ...x }` = spread, objek baru); (2) SELECT transcript_url,
 * portfolio_file_url FROM profiles WHERE id = :userId LIMIT 1 (maybeSingle); (3) tiap jenis diperiksa dengan parseDocumentPath;
 * nilai yang bukan path sah menjadi null.
 * Kasus tepi: kolom belum ada -> DocumentsUnavailableError; galat lain -> ProfileDocumentError. Baris profil belum ada
 * -> keduanya null (`data ?? {}`). Efek samping: hanya membaca.
 *
 * Kalau diubah: menghapus parseDocumentPath membuat nilai kolom yang tidak sah (mis. milik pengguna lain) ikut dipercaya.
 */
/**
 * Kedua dokumen yang tersimpan di profil (null untuk yang belum ada atau yang nilainya bukan path sah).
 * Melempar DocumentsUnavailableError bila kolomnya belum ada di database.
 */
// KONSEP: path dokumen disimpan di kolom tabel profiles (bukan tabel terpisah); berkasnya sendiri ada di Supabase Storage (bucket "resumes"). Jadi "dokumen" = satu teks path di database + satu objek di storage.
// Padanan SQL: SELECT transcript_url, portfolio_file_url FROM profiles WHERE id = :userId LIMIT 1. Padanan Eloquent: Profile::select('transcript_url','portfolio_file_url')->where('id', $userId)->first().
// maybeSingle() mengembalikan data null bila baris tidak ada (single() akan melempar galat). Cara lain yang hasilnya sama: .select(...).eq(...) tanpa maybeSingle lalu ambil data?.[0], atau select('*') (lebih boros kolom).
// Kalau diubah: menghapus .eq("id", userId) mengandalkan RLS sepenuhnya untuk membatasi baris; mengganti select dengan kolom yang tidak ada membuat galat 42703, yang dikenali isMissingDocumentColumn sebagai "fitur belum tersedia".
export async function getProfileDocuments(userId: string): Promise<ProfileDocuments> {
  if (isMockMode()) return { ...demoDocuments }; // mode demo: kembalikan salinan data di memori, tanpa database
  const { data, error } = await supabase.from("profiles").select("transcript_url, portfolio_file_url").eq("id", userId).maybeSingle(); // kueri ke tabel profiles untuk satu pengguna (lihat padanan SQL di atas)
  if (error) throw fail("Dokumen tambahan belum bisa dimuat.", error); // ada galat: ubah menjadi ProfileDocumentError lalu lempar
  // `data ?? {}` = bila tidak ada baris, pakai objek kosong; `as Record<string, unknown>` = anggap kamus nilai tak dikenal.
  const row = (data ?? {}) as Record<string, unknown>;
  const out = emptyDocuments(); // mulai dari objek kosong { transcript: null, portfolio: null }
  // Untuk tiap jenis: ambil nama kolomnya dari DOCUMENT_COLUMN[kind], baca nilainya dari baris, periksa bentuk path.
  for (const kind of DOCUMENT_KINDS) out[kind] = parseDocumentPath(kind, row[DOCUMENT_COLUMN[kind]], userId); // isi tiap jenis dari kolomnya; parseDocumentPath memeriksa path milik userId yang sah, selain itu null
  return out; // kembalikan peta dokumen
}

/**
 * uploadProfileDocument : unggah dokumen baru, simpan path-nya di profil, lalu hapus dokumen lama jenis yang sama.
 *
 * Parameter: userId; kind = "transcript" atau "portfolio"; file = berkas pilihan pengguna. Nilai kembali: DocumentRef baru.
 * Langkah kerja (urutan penting):
 *   1. validateDocumentFile: ukuran dan tipe. Gagal -> ProfileDocumentError berisi alasannya.
 *   2. Baca 1024 byte awal dan cek tanda pengenal isi (hasDocumentMagicBytes). Tidak cocok -> ditolak sebelum apa pun berubah.
 *   3. Bentuk path baru "<userId>/<kind>-<waktu>.<ekstensi>".
 *   4. Mode demo: simpan di memori lalu selesai.
 *   5. Baca dokumen lama jenis ini. Bila kolom belum ada, berhenti (DocumentsUnavailableError) SEBELUM mengunggah.
 *   6. Unggah ke Storage (upsert: false = tidak menimpa objek yang ada).
 *   7. UPDATE profiles SET <kolom jenis> = :path WHERE id = :userId, dengan .select("id") supaya tahu berapa baris terkena.
 *      Galat atau nol baris -> berkas baru dihapus lagi, lalu galat dilempar.
 *   8. Setelah berhasil, dokumen lama dihapus bila path-nya berbeda.
 * Efek samping: menulis Storage dan tabel profiles. Kolom dipilih dinamis: [DOCUMENT_COLUMN[kind]] di dalam objek update
 * adalah "computed property name" (nama properti dihitung dari ekspresi di dalam kurung siku).
 *
 * Kalau diubah: memindahkan penghapusan dokumen lama sebelum penyimpanan profil berisiko membuat pengguna kehilangan dokumen;
 * mengabaikan galat kolom pada langkah 5 membuat berkas terunggah padahal fiturnya belum aktif.
 */
/**
 * Mengunggah dokumen baru, menyimpan path-nya di profil, lalu menghapus dokumen lama jenis yang sama. Bila penyimpanan
 * di profil gagal, berkas yang baru diunggah dihapus lagi supaya tidak ada berkas yatim. Kolom yang belum ada
 * diperiksa lebih dulu, jadi tidak ada berkas yang diunggah selama fitur belum aktif.
 */
// KONSEP: unggah dua langkah, yaitu (1) taruh berkas di Storage, (2) simpan path-nya di profiles. Bila langkah 2 gagal, objek yang baru diunggah dihapus lagi (removeObjectQuietly) agar tidak ada sisa yatim. Berkas lama baru dihapus SESUDAH langkah 2 berhasil, jadi pengguna tidak pernah kehilangan dokumen lama bila unggah baru gagal.
export async function uploadProfileDocument(userId: string, kind: DocumentKind, file: File): Promise<DocumentRef> {
  const label = DOCUMENT_LABEL[kind]; // label jenis dokumen untuk pesan
  const check = validateDocumentFile(kind, file); // validasi nama, ukuran, dan jenis berkas
  if (!check.ok) throw new ProfileDocumentError(check.reason); // berkas tidak sah: lempar galat dengan alasan Indonesia (dari validateDocumentFile)
  // Penjaga: hanya periksa isi bila objek berkas punya method slice (File asli di browser). `file?.slice` aman bila file null.
  // Pada objek tiruan di tes atau mode demo tanpa slice, pemeriksaan isi dilewati.
  if (typeof file?.slice === "function") {
    // slice(0, 1024) memotong 1024 byte pertama tanpa membaca seluruh berkas; arrayBuffer() membacanya; Uint8Array = larik byte.
    const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    if (!hasDocumentMagicBytes(head, check.ext)) { // isi berkas tidak cocok dengan ekstensinya: tolak
      throw new ProfileDocumentError(documentReasonCorrupt(kind, check.ext)); // pesan alasan "berkas rusak atau bukan jenis yang benar"
    }
  }
  // Date.now() = milidetik sejak 1970. Dipakai sebagai bagian nama berkas supaya unggahan baru tidak menimpa yang lama.
  const path = documentObjectPath(kind, userId, check.ext, Date.now());

  if (isMockMode()) { // mode demo: tidak ada storage, cukup simpan rujukan di memori
    const ref = parseDocumentPath(kind, path, userId) as DocumentRef; // bentuk rujukan dari path
    demoDocuments = { ...demoDocuments, [kind]: ref }; // simpan di memori dengan menyalin objek lama dan menimpa satu kunci
    return ref; // kembalikan rujukan
  }

  // Dibaca dalam try/catch: galat DocumentsUnavailableError dilempar ulang (fitur belum aktif, berhenti), sedangkan galat lain
  // (mis. jaringan) diabaikan karena dokumen lama hanya diperlukan untuk pembersihan, bukan syarat unggah.
  // Dokumen lama dibaca lebih dulu supaya bisa dihapus setelah yang baru tersimpan. Kolom belum ada: berhenti di sini.
  let previous: DocumentRef | null = null;
  try { // membaca dokumen lama bisa gagal
    previous = (await getProfileDocuments(userId))[kind]; // catat dokumen lama untuk dihapus setelah unggahan baru berhasil
  } catch (err) { // galat saat membaca dokumen lama
    if (err instanceof DocumentsUnavailableError) throw err; // kalau fitur belum tersedia, hentikan seluruh unggah; galat lain diabaikan
  }

  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: check.contentType, upsert: false }); // unggah ke bucket "resumes". upsert:false = tolak bila path sudah ada (path berisi waktu sehingga unik)
  if (uploadError) throw fail(`${label} belum terunggah.`, uploadError); // unggah gagal: lempar galat; belum ada yang berubah di database

  // `{ [DOCUMENT_COLUMN[kind]]: path }` = computed property name: nama kolomnya ditentukan saat jalan dari jenis dokumen.
  // `.select("id")` membuat Supabase mengembalikan baris yang terkena sehingga nol baris (profil belum ada) bisa terdeteksi.
  // Padanan SQL: UPDATE profiles SET <kolom dokumen> = :path WHERE id = :userId RETURNING id. .select("id") di akhir membuat Supabase mengembalikan baris yang terubah; kalau 0 baris, profil pengguna belum ada (UPDATE tidak membuat baris, bedanya dengan upsert).
  const { data, error: saveError } = await supabase.from("profiles").update({ [DOCUMENT_COLUMN[kind]]: path }).eq("id", userId).select("id");
  if (saveError || !data || data.length === 0) { // gagal simpan, atau tidak ada baris yang berubah
    await removeObjectQuietly(path); // batalkan: hapus objek yang baru diunggah
    if (saveError) throw fail(`${label} terunggah tetapi belum tersimpan di profil.`, saveError); // galat database: lempar dengan pesan "terunggah tetapi belum tersimpan"
    throw new ProfileDocumentError(`${label} belum tersimpan karena profilmu belum ditemukan. Simpan profil dulu, lalu unggah lagi.`); // tidak ada baris profil: minta pengguna menyimpan profil dulu
  }

  if (previous && previous.path !== path) await removeObjectQuietly(previous.path); // hapus berkas lama bila ada dan path-nya berbeda
  return { path, fileName: path.slice(path.lastIndexOf("/") + 1) }; // kembalikan rujukan baru: path dan nama berkas (bagian sesudah garis miring terakhir)
}

/**
 * removeProfileDocument : hapus satu dokumen dari profil dan dari Storage.
 *
 * Parameter: userId; kind. Nilai kembali: Promise<void>.
 * Langkah: (1) mode demo: set null di memori; (2) baca dokumen saat ini; (3) kosongkan kolom jenis itu (set NULL); bila galat,
 * berhenti dan lempar; (4) baru hapus objeknya di Storage secara diam-diam.
 * Alasan urutan: kolom dikosongkan dulu supaya tidak ada rujukan menggantung ke berkas yang sudah hilang.
 * Efek samping: menulis tabel profiles dan menghapus objek Storage.
 *
 * Kalau diubah: urutan dibalik berisiko meninggalkan kolom menunjuk berkas yang sudah tidak ada.
 */
/** Mengosongkan kolom dokumen lebih dulu, baru menghapus objeknya. Gagal menghapus objek tidak dianggap galat. */
export async function removeProfileDocument(userId: string, kind: DocumentKind): Promise<void> {
  if (isMockMode()) { // mode demo: kosongkan di memori
    demoDocuments = { ...demoDocuments, [kind]: null }; // kosongkan rujukan di memori
    return; // selesai
  }
  const current = (await getProfileDocuments(userId))[kind]; // baca dokumen sekarang agar tahu objek storage yang harus dihapus
  const { error } = await supabase.from("profiles").update({ [DOCUMENT_COLUMN[kind]]: null }).eq("id", userId); // Padanan SQL: UPDATE profiles SET <kolom dokumen> = NULL WHERE id = :userId (dokumennya dilepas dulu dari profil)
  if (error) throw fail(`${DOCUMENT_LABEL[kind]} belum terhapus.`, error); // gagal: lempar; objek storage tidak disentuh
  if (current) await removeObjectQuietly(current.path); // sesudah database bersih, hapus objek di storage (urutan ini menjamin profil tidak menunjuk berkas yang sudah hilang)
}

/**
 * openProfileDocument : tautan sementara untuk melihat satu dokumen.
 *
 * Parameter: kind (hanya untuk pesan galat); path = path objek. Nilai kembali: signed URL yang berlaku 60 detik.
 * Kasus tepi: mode demo tidak mendukung (ProfileDocumentError); gagal membuat tautan -> galat "belum bisa dibuka".
 * Efek samping: meminta Storage membuat tanda tangan; tidak mengubah data.
 *
 * Kalau diubah: masa berlaku 60 yang diperbesar memperlama tautan bisa dipakai orang lain bila bocor.
 */
/** URL bertanda tangan yang berlaku 60 detik. Pemanggil membukanya di tab baru dengan `window.open(url, "_blank", "noopener")`. */
export async function openProfileDocument(kind: DocumentKind, path: string): Promise<string> {
  if (isMockMode()) throw new ProfileDocumentError(`Melihat ${DOCUMENT_LABEL[kind].toLowerCase()} tidak tersedia di mode demo.`); // mode demo tidak bisa membuka berkas sungguhan
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60); // minta URL bertanda tangan yang berlaku 60 detik untuk objek privat di bucket
  if (error || !data?.signedUrl) throw fail(`${DOCUMENT_LABEL[kind]} belum bisa dibuka.`, error); // gagal atau tidak ada URL: lempar galat
  return data.signedUrl; // kembalikan URL sementara
}
