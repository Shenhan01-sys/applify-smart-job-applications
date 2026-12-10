// Tes unit + pembaca-source untuk src/lib/profileDocuments.ts (validasi dan penamaan berkas dokumen tambahan: transkrip dan portofolio), halaman profil, kartu dokumen, dan layanan dokumen.
// Jalankan: node --test pada file tes ini. Konsep: berkas diunggah ke bucket penyimpanan 'resumes' di bawah folder user_id; path yang tersimpan di kolom profil divalidasi ketat agar tidak menunjuk berkas pengguna lain (path traversal).
// Padanan Laravel: unit test validasi unggahan (Rule::file) dan helper path Storage, plus test kolom yang belum dimigrasi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes terakhir
import {
  DOCUMENT_ACCEPT, // tipe yang diterima untuk atribut accept input berkas
  DOCUMENT_COLUMN,
  DOCUMENT_KINDS, // jenis dokumen: transkrip dan portofolio
  DOCUMENT_LABEL, // label tampilan tiap jenis
  DOCUMENT_MAX_BYTES, // batas ukuran 5 MB
  DOCUMENT_TYPES, // peta MIME ke ekstensi
  DOCUMENTS_UNAVAILABLE,
  documentFileLabel, // fungsi label nama berkas
  documentObjectPath, // pembuat path objek di bucket
  isMissingDocumentColumn, // pendeteksi galat kolom belum ada
  parseDocumentPath, // pengurai dan pemeriksa path tersimpan
  validateDocumentFile, // validator berkas sebelum diunggah
} from "../src/lib/profileDocuments.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

const PDF = "application/pdf"; // MIME PDF
const DOC = "application/msword";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"; // MIME DOCX
const UID = "11111111-2222-3333-4444-555555555555"; // id pengguna contoh
const OTHER = "99999999-8888-7777-6666-555555555555";

// Tes: batas, tipe, kolom, dan nama slot sama dengan migrasi dan bucket resumes.
test("batas, tipe, kolom, dan nama slot sama dengan migrasi dan bucket resumes", () => {
  assert.equal(DOCUMENT_MAX_BYTES, 5242880); // batas 5 MB
  assert.deepEqual(DOCUMENT_TYPES, { [PDF]: "pdf", [DOC]: "doc", [DOCX]: "docx" }); // tiga tipe MIME yang diizinkan
  assert.deepEqual([...DOCUMENT_KINDS], ["transcript", "portfolio"]); // dua jenis dokumen
  assert.deepEqual(DOCUMENT_COLUMN, { transcript: "transcript_url", portfolio: "portfolio_file_url" }); // kolom database tiap jenis
  assert.deepEqual(DOCUMENT_LABEL, { transcript: "Transkrip nilai", portfolio: "Portofolio (berkas)" }); // label tampilan
  for (const ext of [".pdf", ".doc", ".docx"]) assert.ok(DOCUMENT_ACCEPT.includes(ext));
  assert.equal(DOCUMENTS_UNAVAILABLE, "Dokumen tambahan belum tersedia."); // pesan jika fitur belum tersedia
});

// Tes: path objek berbentuk user_id/jenis-waktu.ext dengan ekstensi huruf kecil.
test("path objek: <user_id>/<jenis>-<waktu>.<ext>, ekstensi huruf kecil", () => {
  assert.equal(documentObjectPath("transcript", UID, "pdf", 1700000000000), `${UID}/transcript-1700000000000.pdf`); // transkrip dengan waktu tetap
  assert.equal(documentObjectPath("portfolio", UID, "DOCX", 5), `${UID}/portfolio-5.docx`); // ekstensi DOCX diubah ke huruf kecil
  // waktu rusak tidak menghasilkan "NaN" di nama berkas
  assert.equal(documentObjectPath("portfolio", UID, "pdf", NaN), `${UID}/portfolio-0.pdf`); // waktu NaN menjadi 0, bukan 'NaN' di nama berkas
  assert.equal(documentObjectPath("portfolio", UID, "pdf", -9), `${UID}/portfolio-0.pdf`);
});

// Tes: path buatan documentObjectPath diterima untuk jenisnya.
test("parseDocumentPath: path buatan documentObjectPath diterima untuk jenisnya", () => {
  for (const kind of DOCUMENT_KINDS) { // tiap jenis dokumen
    for (const ext of ["pdf", "doc", "docx"]) {
      const path = documentObjectPath(kind, UID, ext, 1700000000123); // buat path
      assert.deepEqual(parseDocumentPath(kind, path, UID), { path, fileName: `${kind}-1700000000123.${ext}` }, `${kind}.${ext}`); // hasil penguraian: path dan nama berkas
    }
  }
});

// Tes: jenis lain, milik pengguna lain, subfolder, URL, dan nilai bukan teks ditolak.
test("parseDocumentPath: jenis lain, milik pengguna lain, subfolder, URL, dan nilai bukan teks ditolak", () => {
  const tr = `${UID}/transcript-1.pdf`;
  assert.equal(parseDocumentPath("portfolio", tr, UID), null, "kolom portofolio tidak boleh menunjuk berkas transkrip"); // kolom portofolio tidak boleh menunjuk berkas transkrip
  assert.equal(parseDocumentPath("transcript", `${UID}/cv-1.pdf`, UID), null, "CV bukan transkrip");
  assert.equal(parseDocumentPath("transcript", tr, OTHER), null, "folder pengguna lain"); // folder pengguna lain ditolak
  assert.equal(parseDocumentPath("transcript", `${OTHER}/transcript-1.pdf`, UID), null);
  assert.equal(parseDocumentPath("transcript", `${UID}/sub/transcript-1.pdf`, UID), null, "subfolder"); // subfolder ditolak
  assert.equal(parseDocumentPath("transcript", `${UID}/../${OTHER}/transcript-1.pdf`, UID), null, "lintas folder"); // lintas folder dengan titik-titik ditolak
  assert.equal(parseDocumentPath("transcript", `${UID}/transcript-1.pdf/`, UID), null);
  assert.equal(parseDocumentPath("transcript", `https://x.test/${tr}`, UID), null); // URL ditolak
  assert.equal(parseDocumentPath("transcript", `transcript-1.pdf`, UID), null, "tanpa folder");
  assert.equal(parseDocumentPath("transcript", `${UID}/transcript-1.exe`, UID), null, "ekstensi lain"); // ekstensi lain ditolak
  assert.equal(parseDocumentPath("transcript", `${UID}/transcript-1.pdf.exe`, UID), null);
  assert.equal(parseDocumentPath("transcript", `${UID}/transcript-.pdf`, UID), null, "tanpa waktu"); // tanpa waktu ditolak
  assert.equal(parseDocumentPath("transcript", `${UID}/transcript-1a.pdf`, UID), null);
  assert.equal(parseDocumentPath("transcript", `${UID}/transcript-1.PDF`, UID), null, "huruf besar tidak dibuat oleh unggahan"); // huruf besar tidak dibuat oleh unggahan
  for (const bad of [null, undefined, 42, {}, [], "", true]) assert.equal(parseDocumentPath("transcript", bad, UID), null, String(bad));
  assert.equal(parseDocumentPath("transcript", tr, ""), null, "id pengguna kosong"); // id pengguna kosong ditolak
});

// Tes: label nama berkas diambil dari segmen terakhir path dan aman untuk nilai rusak.
test("documentFileLabel: segmen terakhir path, aman untuk nilai rusak", () => {
  assert.equal(documentFileLabel(`${UID}/portfolio-9.pdf`), "portfolio-9.pdf"); // segmen terakhir
  assert.equal(documentFileLabel("polos.pdf"), "polos.pdf");
  assert.equal(documentFileLabel(undefined as unknown as string), ""); // nilai rusak menjadi kosong
});

// Tes validasi ukuran: tepat 5 MB lolos, lebih sedikit sebuah byte ditolak, nol byte dan ukuran rusak ditolak.
test("validasi ukuran: tepat 5 MB lolos, 5 MB + 1 ditolak, 0 byte dan ukuran rusak ditolak", () => {
  assert.deepEqual(validateDocumentFile("transcript", { name: "t.pdf", size: DOCUMENT_MAX_BYTES, type: PDF }), { ok: true, ext: "pdf", contentType: PDF }); // tepat 5 MB lolos

  const big = validateDocumentFile("transcript", { name: "t.pdf", size: DOCUMENT_MAX_BYTES + 1, type: PDF }); // lebih dari 5 MB
  assert.equal(big.ok, false);
  if (!big.ok) assert.equal(big.reason, "Ukuran transkrip terlalu besar, maksimal 5 MB.");

  const empty = validateDocumentFile("portfolio", { name: "p.pdf", size: 0, type: PDF }); // nol byte ditolak
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.reason, "Berkas portofolio kosong. Pilih berkas lain.");

  for (const size of [-1, NaN, Infinity]) assert.equal(validateDocumentFile("portfolio", { name: "p.pdf", size, type: PDF }).ok, false, String(size)); // ukuran negatif, NaN, tak hingga ditolak
});

// Tes validasi tipe: PDF, DOC, DOCX lolos; tipe lain ditolak dengan pesan per jenis.
test("validasi tipe: PDF, DOC, DOCX lolos; tipe lain ditolak dengan pesan per jenis", () => {
  assert.deepEqual(validateDocumentFile("portfolio", { name: "a", size: 10, type: DOC }), { ok: true, ext: "doc", contentType: DOC }); // DOC lolos
  assert.deepEqual(validateDocumentFile("portfolio", { name: "a", size: 10, type: `${DOCX}; charset=binary` }), { ok: true, ext: "docx", contentType: DOCX });
  assert.deepEqual(validateDocumentFile("transcript", { name: "a", size: 10, type: "APPLICATION/PDF" }), { ok: true, ext: "pdf", contentType: PDF }); // MIME huruf besar tetap dikenali

  for (const type of ["image/png", "text/plain", "application/zip", "application/x-msdownload"]) { // tipe lain ditolak
    const r = validateDocumentFile("transcript", { name: "nilai.pdf", size: 10, type }); // validasi transkrip
    assert.equal(r.ok, false, type);
    if (!r.ok) assert.equal(r.reason, "Format transkrip harus PDF, DOC, atau DOCX."); // pesan format transkrip
  }
  const rp = validateDocumentFile("portfolio", { name: "p.png", size: 10, type: "image/png" });
  if (!rp.ok) assert.equal(rp.reason, "Format portofolio harus PDF, DOC, atau DOCX."); // pesan format portofolio
  // Properti prototipe bukan MIME yang dikenal
  assert.equal(validateDocumentFile("transcript", { name: "x", size: 10, type: "constructor" }).ok, false); // nama properti prototipe bukan MIME
  assert.equal(validateDocumentFile("transcript", { name: "x", size: 10, type: "__proto__" }).ok, false);
});

// Tes validasi: MIME kosong atau octet-stream jatuh ke ekstensi nama berkas.
test("validasi: MIME kosong atau octet-stream jatuh ke ekstensi nama berkas", () => {
  for (const type of ["", "application/octet-stream"]) { // dua MIME umum
    assert.deepEqual(validateDocumentFile("transcript", { name: "Transkrip.PDF", size: 10, type }), { ok: true, ext: "pdf", contentType: PDF }); // ekstensi pdf dikenali
    assert.deepEqual(validateDocumentFile("transcript", { name: "nilai.docx", size: 10, type }), { ok: true, ext: "docx", contentType: DOCX });
    assert.equal(validateDocumentFile("transcript", { name: "nilai.txt", size: 10, type }).ok, false); // ekstensi txt ditolak
    assert.equal(validateDocumentFile("transcript", { name: "nilai", size: 10, type }).ok, false);
  }
  // MIME yang dikenal tetapi salah tidak diselamatkan oleh nama berkas
  assert.equal(validateDocumentFile("transcript", { name: "nilai.pdf", size: 10, type: "image/png" }).ok, false); // MIME yang dikenal tetapi salah tidak diselamatkan oleh nama
});

// Tes isMissingDocumentColumn: kode 42703, PGRST204, dan pesan yang menyebut kolomnya; galat lain tidak.
test("isMissingDocumentColumn: 42703, PGRST204, dan pesan yang menyebut kolomnya; galat lain tidak", () => {
  assert.equal(isMissingDocumentColumn({ code: "42703", message: "column profiles.transcript_url does not exist" }), true); // kode Postgres kolom tidak ada
  assert.equal(isMissingDocumentColumn({ code: "PGRST204", message: "Could not find the 'portfolio_file_url' column of 'profiles' in the schema cache" }), true); // kode PostgREST cache skema
  assert.equal(isMissingDocumentColumn({ message: "column profiles.transcript_url does not exist" }), true); // cocok dari pesan saja
  assert.equal(isMissingDocumentColumn({ message: "Could not find the 'portfolio_file_url' column of 'profiles' in the schema cache" }), true); // cocok dari pesan cache skema

  assert.equal(isMissingDocumentColumn({ code: "23505", message: "duplicate key" }), false); // galat duplikat bukan urusan fitur ini
  assert.equal(isMissingDocumentColumn({ code: "42501", message: "permission denied for table profiles" }), false); // izin ditolak bukan urusan fitur ini
  assert.equal(isMissingDocumentColumn({ code: "PGRST116", message: "no rows" }), false);
  assert.equal(isMissingDocumentColumn({ message: "column profiles.other_thing does not exist" }), false, "kolom lain bukan urusan fitur ini"); // kolom lain bukan urusan fitur ini
  assert.equal(isMissingDocumentColumn({ message: "Failed to fetch" }), false); // galat jaringan bukan kolom hilang
  for (const bad of [null, undefined, "42703", 42703, true]) assert.equal(isMissingDocumentColumn(bad), false, String(bad)); // nilai bukan objek: false
});

// Tes pembaca-source: kartu dipasang di profil, layanan membaca kolom yang benar dan menurunkan galat kolom hilang.
test("profil dan layanan: kartu dipasang di profil, layanan membaca kolom yang benar dan menurunkan galat kolom hilang", () => {
  const profile = read("../src/routes/profile.tsx"); // source halaman profil
  assert.match(profile, /import ProfileDocumentsCard from "@\/components\/profile\/ProfileDocumentsCard"/); // wajib: import kartu dokumen
  // Kartu CV kini paling atas (satu titik unggah); dokumen tambahan tetap di kolom kanan, sesudah pratinjau.
  assert.match(profile, /<ResumeCard userId=\{user\.id\} onUploaded=\{[^\n]*\} \/>/); // wajib: kartu CV paling atas
  assert.match(profile, /\{user && <ProfileDocumentsCard userId=\{user\.id\} \/>\}/); // wajib: kartu dokumen dipasang untuk pengguna login
  assert.ok(profile.indexOf("<ResumeCard userId=") < profile.indexOf("<ProfileDocumentsCard userId="), "kartu CV lebih dulu dari dokumen tambahan");

  const card = read("../src/components/profile/ProfileDocumentsCard.tsx"); // source kartu dokumen
  assert.ok(card.includes("Dokumen tambahan (opsional)"));
  assert.ok(card.includes("Opsional. Agen hanya melampirkannya bila formulir lowongan memintanya."));
  assert.ok(card.includes("DocumentsUnavailableError"), "kartu menangani kolom yang belum ada"); // wajib: kartu menangani kolom yang belum ada

  const service = read("../src/services/profileDocumentService.ts"); // source layanan dokumen
  assert.ok(service.includes('select("transcript_url, portfolio_file_url")')); // wajib: membaca dua kolom dokumen
  assert.ok(service.includes("isMissingDocumentColumn"));
  assert.ok(service.includes('const BUCKET = "resumes"')); // wajib: bucket resumes
  // layanan CV tidak disentuh: masih membaca resume_url saja
  const resume = read("../src/services/resumeService.ts");
  assert.ok(resume.includes('select("resume_url")') && !resume.includes("transcript")); // layanan CV tidak disentuh dan masih membaca resume_url saja
});
