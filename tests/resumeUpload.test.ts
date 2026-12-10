// Menguji src/lib/resumeUpload.ts (validasi berkas CV, nama objek Storage, pemeriksaan isi PDF) dan membaca teks sumber
// services/resumeService.ts serta routes/profile.tsx. Jenis: unit murni untuk fungsi validasi, ditambah tes pembaca teks (readFileSync + regex).
// Padanan Laravel: PHPUnit untuk aturan validasi unggahan (mimes, max) di FormRequest, dan assertStringContainsString untuk isi file Blade.
// Tidak ada jaringan atau Supabase: yang diperiksa hanya fungsi murni dan isi file sumber.
import { test } from "node:test";  // tes dari node:test
import assert from "node:assert/strict";  // assert mode strict
import { readFileSync } from "node:fs";  // pembaca file sumber
import {  // daftar yang diimpor dari modul validasi CV
  RESUME_ACCEPT,  // nilai atribut accept untuk input berkas
  RESUME_HEAD_BYTES,  // jumlah byte awal yang dibaca untuk cek PDF
  RESUME_MAX_BYTES,  // batas ukuran berkas
  RESUME_REASON_NOT_PDF,  // alasan penolakan bila isi bukan PDF
  RESUME_TYPES,  // peta tipe MIME ke ekstensi
  hasPdfSignature,  // cek tanda %PDF- di byte awal
  parseResumePath,  // validasi path objek milik pengguna
  resumeFileLabel,  // nama berkas yang ditampilkan
  resumeObjectPath,  // pembentuk path objek di Storage
  validateResumeContent,  // validasi isi berkas
  validateResumeFile,  // validasi nama, ukuran, dan tipe
} from "../src/lib/resumeUpload.ts";  // sumber modul

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // baca file relatif terhadap tes ini

const PDF = "application/pdf";  // tipe MIME PDF
const DOC = "application/msword";  // tipe MIME DOC
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";  // tipe MIME DOCX
const UID = "11111111-2222-3333-4444-555555555555";  // ID pengguna contoh
const OTHER = "99999999-8888-7777-6666-555555555555";  // ID pengguna lain untuk uji akses silang

// Batas dan peta tipe harus sama dengan konfigurasi bucket resumes.
test("batas dan peta tipe CV sama dengan bucket resumes", () => {
  assert.equal(RESUME_MAX_BYTES, 5242880);  // batas 5 MB dalam byte
  assert.deepEqual(RESUME_TYPES, { [PDF]: "pdf", [DOC]: "doc", [DOCX]: "docx" });  // tiga tipe MIME dipetakan ke ekstensi
});

// Ukuran: batas atas inklusif, nol dan angka tak wajar ditolak.
test("ukuran: tepat 5 MB lolos, 5 MB + 1 byte ditolak, 0 byte dan ukuran rusak ditolak", () => {
  assert.deepEqual(validateResumeFile({ name: "cv.pdf", size: RESUME_MAX_BYTES, type: PDF }), { ok: true, ext: "pdf", contentType: PDF });  // tepat 5 MB lolos

  const big = validateResumeFile({ name: "cv.pdf", size: RESUME_MAX_BYTES + 1, type: PDF });  // lebih satu byte dari batas
  assert.equal(big.ok, false);  // ditolak
  if (!big.ok) assert.match(big.reason, /maksimal 5 MB/);  // alasan menyebut batas 5 MB

  const empty = validateResumeFile({ name: "cv.pdf", size: 0, type: PDF });  // berkas kosong
  assert.equal(empty.ok, false);  // ditolak
  if (!empty.ok) assert.match(empty.reason, /kosong/);  // alasan menyebut kosong

  for (const size of [-1, NaN, Infinity]) assert.equal(validateResumeFile({ name: "cv.pdf", size, type: PDF }).ok, false, String(size));  // ukuran negatif, NaN, atau tak hingga ditolak
});

// Tipe: MIME menentukan, format lain ditolak dengan pesan baku.
test("tipe: PDF, DOC, dan DOCX lolos menurut MIME; format lain ditolak dengan alasan format", () => {
  assert.deepEqual(validateResumeFile({ name: "a.pdf", size: 10, type: PDF }), { ok: true, ext: "pdf", contentType: PDF });  // PDF lolos dengan ekstensi pdf
  assert.deepEqual(validateResumeFile({ name: "a.doc", size: 10, type: DOC }), { ok: true, ext: "doc", contentType: DOC });  // DOC lolos
  assert.deepEqual(validateResumeFile({ name: "a.docx", size: 10, type: DOCX }), { ok: true, ext: "docx", contentType: DOCX });  // DOCX lolos
  // MIME dengan parameter dan huruf besar tetap dikenali
  assert.equal(validateResumeFile({ name: "a.pdf", size: 10, type: "Application/PDF; charset=binary" }).ok, true);  // MIME huruf besar dan berparameter tetap dikenali

  for (const type of ["image/png", "text/plain", "application/zip", "application/x-msdownload"]) {  // daftar MIME yang salah
    const r = validateResumeFile({ name: "cv.pdf", size: 10, type });  // validasi dengan MIME salah
    assert.equal(r.ok, false, type);  // harus ditolak
    if (!r.ok) assert.equal(r.reason, "Format CV harus PDF, DOC, atau DOCX.");  // alasan baku format CV
  }
});

// Bila MIME kosong atau octet-stream, ekstensi nama berkas yang menentukan.
test("MIME kosong atau octet-stream: ekstensi nama berkas menentukan, tanpa membedakan huruf besar", () => {
  for (const type of ["", "application/octet-stream"]) {  // dua kasus MIME tak informatif
    assert.deepEqual(validateResumeFile({ name: "CV Saya.pdf", size: 10, type }), { ok: true, ext: "pdf", contentType: PDF });  // nama dengan spasi dan ekstensi pdf lolos
    assert.deepEqual(validateResumeFile({ name: "cv.doc", size: 10, type }), { ok: true, ext: "doc", contentType: DOC });  // ekstensi doc lolos
    assert.deepEqual(validateResumeFile({ name: "cv.docx", size: 10, type }), { ok: true, ext: "docx", contentType: DOCX });  // ekstensi docx lolos
    assert.deepEqual(validateResumeFile({ name: "CV-HANS.PDF", size: 10, type }), { ok: true, ext: "pdf", contentType: PDF });  // ekstensi huruf besar lolos
    assert.deepEqual(validateResumeFile({ name: "CV.DocX", size: 10, type }), { ok: true, ext: "docx", contentType: DOCX });  // huruf campuran lolos
    for (const name of ["cv.txt", "cv.exe", "cv", "cv.pdf.exe", "pdf", ".pdfx", ""]) {  // nama tanpa ekstensi yang sah
      assert.equal(validateResumeFile({ name, size: 10, type }).ok, false, `${type || "(kosong)"} ${name}`);  // harus ditolak
    }
  }
  // MIME yang jelas salah tidak diselamatkan oleh nama berkas
  assert.equal(validateResumeFile({ name: "cv.pdf", size: 10, type: "text/plain" }).ok, false);  // MIME jelas salah menang atas nama berkas
});

// Urutan pemeriksaan: tipe lebih dulu daripada ukuran.
test("tipe diperiksa sebelum ukuran: berkas besar berformat salah dijelaskan sebagai format salah", () => {
  const r = validateResumeFile({ name: "video.mp4", size: RESUME_MAX_BYTES * 4, type: "video/mp4" });  // berkas besar berformat video
  assert.equal(r.ok, false);  // ditolak
  if (!r.ok) assert.match(r.reason, /Format CV/);  // alasan menyebut format, bukan ukuran
});

// Bentuk path objek: id pengguna, awalan cv, waktu, ekstensi huruf kecil.
test("resumeObjectPath membentuk <user_id>/cv-<waktu>.<ext> dengan ekstensi huruf kecil", () => {
  assert.equal(resumeObjectPath(UID, "pdf", 1763600000000), `${UID}/cv-1763600000000.pdf`);  // path dari ekstensi pdf dan waktu tetap
  assert.equal(resumeObjectPath(UID, "DOCX", 5), `${UID}/cv-5.docx`);  // ekstensi huruf besar diubah ke kecil
});

// Path hasil pembentuk harus lolos pemeriksa path (bolak-balik).
test("path yang dibentuk resumeObjectPath selalu lolos parseResumePath", () => {
  for (const ext of ["pdf", "doc", "docx"]) {  // tiga ekstensi
    const path = resumeObjectPath(UID, ext, Date.now());  // bentuk path
    assert.deepEqual(parseResumePath(path, UID), { path, fileName: `cv-${path.split("cv-")[1]}` });  // pemeriksa menerima dan mengembalikan nama berkas
  }
});

// Pemeriksa path menerima milik pengguna dan menolak semua bentuk lain.
test("parseResumePath menerima path milik pengguna dan menolak yang lain", () => {
  const ok = `${UID}/cv-1763600000000.pdf`;  // path yang sah
  assert.deepEqual(parseResumePath(ok, UID), { path: ok, fileName: "cv-1763600000000.pdf" });  // diterima beserta nama berkas
  assert.equal(parseResumePath(`${UID}/Hans_CV-2026.v2.docx`, UID)?.fileName, "Hans_CV-2026.v2.docx");  // nama berkas dengan huruf besar, titik, dan strip diterima

  const bad: unknown[] = [  // daftar masukan yang harus ditolak
    `${OTHER}/cv-1.pdf`, // milik pengguna lain
    `${UID}/sub/cv-1.pdf`, // subfolder
    `${UID}/../${OTHER}/cv-1.pdf`, // keluar folder
    `${UID}/cv-1.pdf/`, // segmen kosong di belakang
    `/${UID}/cv-1.pdf`, // diawali garis miring
    `cv-1.pdf`, // tanpa folder
    `${UID}/`, // tanpa nama berkas
    `${UID}/..`, // titik ganda
    `${UID}/cv..1.pdf`, // ".." di dalam nama
    `${UID}/.cv-1.pdf`, // diawali titik
    `${UID}/cv 1.pdf`, // spasi
    `${UID}/cv-1.PDF`, // ekstensi huruf besar: backend hanya menerima huruf kecil
    `${UID}/cv-1.txt`, // ekstensi salah
    `${UID}/cv-1.pdf.exe`,  // ekstensi ganda
    `${UID}/cv-1`,  // tanpa ekstensi
    `${UID}/${"a".repeat(117)}.pdf`, // 121 karakter
    `https://x.supabase.co/storage/v1/object/sign/resumes/${UID}/cv-1.pdf?token=abc`, // URL
    `http://localhost/${UID}/cv-1.pdf`,  // tautan penuh ke Storage
    "",  // string kosong
    null,  // null
    undefined,  // undefined
    42,  // angka
    {},  // objek kosong
    [`${UID}/cv-1.pdf`],  // array
  ];
  for (const v of bad) assert.equal(parseResumePath(v, UID), null, JSON.stringify(v));  // semuanya mengembalikan null
  assert.equal(parseResumePath(ok, ""), null);  // ID pengguna kosong ditolak
  // batas panjang nama: 120 karakter lolos
  assert.notEqual(parseResumePath(`${UID}/${"a".repeat(116)}.pdf`, UID), null);  // tepat 120 karakter masih diterima
});

// Label berkas diambil dari segmen terakhir path.
test("resumeFileLabel mengambil segmen terakhir path", () => {
  assert.equal(resumeFileLabel(`${UID}/cv-1763600000000.pdf`), "cv-1763600000000.pdf");  // path lengkap menjadi nama berkas
  assert.equal(resumeFileLabel("cv.pdf"), "cv.pdf");  // tanpa folder tetap sama
  assert.equal(resumeFileLabel(""), "");  // string kosong tetap kosong
  assert.equal(resumeFileLabel(undefined as unknown as string), "");  // undefined menjadi kosong
});

// Nilai accept memuat ekstensi dan ketiga MIME.
test("RESUME_ACCEPT memuat ekstensi dan ketiga MIME", () => {
  assert.equal(RESUME_ACCEPT, `.pdf,.doc,.docx,${PDF},${DOC},${DOCX}`);  // string accept persis
});

// ---- Pengait layanan: dicek lewat teks sumber, sama seperti tes draftApproval ----

// Layanan unggah: bucket, contentType, upsert, dan validasi dipakai (dibaca dari teks sumber).
test("resumeService: bucket resumes, unggah dengan contentType dan upsert false, path disimpan di profiles.resume_url", () => {
  const svc = read("../src/services/resumeService.ts");  // baca sumber layanan
  assert.match(svc, /const BUCKET = "resumes"/);  // nama bucket resumes
  assert.match(svc, /from\("profiles"\)\.select\("resume_url"\)\.eq\("id", userId\)\.maybeSingle\(\)/);  // baca resume_url dari tabel profiles
  assert.match(svc, /storage\.from\(BUCKET\)\.upload\(path, file, \{ contentType: check\.contentType, upsert: false \}\)/);  // unggah ke bucket dengan contentType
  assert.match(svc, /from\("profiles"\)\.update\(\{ resume_url: path \}\)\.eq\("id", userId\)/);  // simpan path ke kolom resume_url
  assert.match(svc, /validateResumeFile\(file\)/);  // validasi berkas dipanggil
  assert.match(svc, /resumeObjectPath\(userId, check\.ext, Date\.now\(\)\)/);  // path dibentuk dari ID pengguna dan waktu
});

// Urutan kegagalan: unggahan dibersihkan bila simpan gagal, CV lama dihapus belakangan.
test("resumeService: unggahan dihapus lagi bila simpan ke profil gagal; CV lama dihapus setelah yang baru tersimpan", () => {
  const svc = read("../src/services/resumeService.ts");  // baca sumber layanan
  const saveAt = svc.indexOf('update({ resume_url: path })');  // posisi simpan ke profil
  const cleanupAt = svc.indexOf("await removeObjectQuietly(path)", saveAt);  // posisi pembersihan sesudah simpan
  const throwAt = svc.indexOf("throw fail(", cleanupAt);  // posisi lempar galat sesudah pembersihan
  assert.ok(saveAt > 0 && cleanupAt > saveAt, "pembersihan harus sesudah update profil");  // pembersihan harus di belakang simpan
  assert.ok(throwAt > cleanupAt, "galat dilempar sesudah pembersihan");  // galat dilempar sesudah pembersihan
  const oldAt = svc.indexOf("previous.path");  // posisi referensi ke CV lama
  assert.ok(oldAt > throwAt, "CV lama baru dihapus setelah update profil berhasil");  // CV lama dihapus hanya sesudah profil berhasil diperbarui
  assert.match(svc, /previous && previous\.path !== path/);  // hapus hanya bila path lama berbeda
  // pembersihan tidak boleh melempar
  assert.match(svc, /async function removeObjectQuietly[\s\S]*?try \{[\s\S]*?\.remove\(\[path\]\)[\s\S]*?\} catch/);  // pembersihan senyap tidak boleh melempar
});

// ---- BS-U1-02 (audit 26 November 2026): isi PDF diperiksa sebelum unggah, jadi berkas rusak tidak menghapus CV yang sah ----

const bytes = (s: string) => Array.from(Buffer.from(s, "latin1"));  // ubah string menjadi larik byte latin1

// Tanda tangan PDF: hanya byte awal %PDF- yang lolos.
test("hasPdfSignature: hanya byte awal %PDF- yang lolos", () => {
  assert.equal(hasPdfSignature(bytes("%PDF-1.7\n")), true);  // larik byte biasa
  assert.equal(hasPdfSignature(new Uint8Array(bytes("%PDF-"))), true);  // Uint8Array juga diterima
  for (const bad of ["%PDF", "%pdf-1.4", " %PDF-1.4", "PK\u0003\u0004", "<html>", "", "%PDX-"]) {  // kasus yang bukan PDF
    assert.equal(hasPdfSignature(bytes(bad)), false, JSON.stringify(bad));  // semua ditolak
  }
  assert.equal(hasPdfSignature(null), false);  // null ditolak
  assert.equal(hasPdfSignature(undefined), false);  // undefined ditolak
  assert.equal(RESUME_HEAD_BYTES, 5);  // jumlah byte awal yang dibaca ada lima
});

// Isi PDF palsu ditolak dengan alasan yang jelas dan CV lama tetap aman.
test("validateResumeContent: PDF tanpa tanda %PDF- ditolak dengan alasan yang menyebut CV lama tidak diubah; DOC dan DOCX tidak diperiksa", () => {
  assert.deepEqual(validateResumeContent("pdf", bytes("%PDF-1.4")), { ok: true });  // PDF asli lolos
  assert.deepEqual(validateResumeContent("PDF", bytes("%PDF-1.4")), { ok: true });  // ekstensi huruf besar juga lolos
  for (const head of [bytes("PK\u0003\u0004"), bytes("hello"), [], null]) {  // empat kepala yang bukan PDF
    assert.deepEqual(validateResumeContent("pdf", head as any), { ok: false, reason: RESUME_REASON_NOT_PDF });  // ditolak dengan alasan baku
  }
  assert.match(RESUME_REASON_NOT_PDF, /CV yang sudah tersimpan tidak diubah/);  // alasan menyebut CV lama tidak diubah
  assert.doesNotMatch(RESUME_REASON_NOT_PDF, /[—!]/);  // alasan tanpa tanda seru dan garis panjang
  assert.deepEqual(validateResumeContent("docx", bytes("PK\u0003\u0004")), { ok: true });  // DOCX tidak dicek tanda PDF
  assert.deepEqual(validateResumeContent("doc", bytes("ÐÏ\u0011à")), { ok: true });  // DOC juga tidak dicek tanda PDF
});

// Pemeriksaan isi PDF terjadi sebelum Storage dan profil disentuh.
test("resumeService.uploadResume: isi PDF diperiksa sebelum Storage, profil, atau CV lama disentuh", () => {
  const svc = read("../src/services/resumeService.ts");  // baca sumber layanan
  const body = svc.slice(svc.indexOf("export async function uploadResume"), svc.indexOf("export async function removeResume"));  // ambil isi fungsi unggah
  const contentAt = body.indexOf("validateResumeContent(check.ext, await readHead(file))");  // posisi pemeriksaan isi
  const rejectAt = body.indexOf("throw new ResumeError(content.reason)");  // posisi penolakan
  assert.ok(contentAt > 0 && rejectAt > contentAt, "pemeriksaan isi ada dan menolak lewat ResumeError");  // pemeriksaan ada dan sebelum penolakan
  for (const touch of ["getResume(userId)", ".upload(path", 'from("profiles").update', "removeObjectQuietly("]) {  // aksi yang tidak boleh terjadi sebelum pemeriksaan
    const at = body.indexOf(touch);  // posisi aksi
    assert.ok(at > rejectAt, `${touch} hanya sesudah pemeriksaan isi`);  // aksi hanya sesudah pemeriksaan isi
  }
  assert.match(svc, /file\.slice\(0, RESUME_HEAD_BYTES\)\.arrayBuffer\(\)/);  // hanya byte awal yang dibaca
  assert.match(svc, /throw new ResumeError\(RESUME_REASON_UNREADABLE, err\)/);  // gagal baca dibungkus galat tersendiri
});

// Hapus CV: kolom dikosongkan dulu, objek dihapus belakangan.
test("resumeService.removeResume: kolom dikosongkan dulu, baru objek dihapus; galat DB menghentikan proses", () => {
  const svc = read("../src/services/resumeService.ts");  // baca sumber layanan
  const body = svc.slice(svc.indexOf("export async function removeResume"), svc.indexOf("export async function openResume"));  // ambil isi fungsi hapus
  const clearAt = body.indexOf("update({ resume_url: null })");  // posisi pengosongan kolom
  const guardAt = body.indexOf("throw fail(", clearAt);  // posisi penjaga galat
  const removeAt = body.indexOf("removeObjectQuietly(current.path)");  // posisi penghapusan objek
  assert.ok(clearAt > 0, "kolom dikosongkan");  // kolom dikosongkan
  assert.ok(guardAt > clearAt && removeAt > guardAt, "objek dihapus hanya setelah kolom berhasil dikosongkan");  // objek dihapus hanya sesudah kolom berhasil
});

// Buka CV memakai signed URL berumur 60 detik.
test("resumeService.openResume: signed URL berlaku 60 detik", () => {
  const svc = read("../src/services/resumeService.ts");  // baca sumber layanan
  assert.match(svc, /createSignedUrl\(path, 60\)/);  // URL bertanda tangan 60 detik
  assert.match(svc, /return data\.signedUrl/);  // mengembalikan signedUrl
});

// Mode demo tidak menyentuh Supabase dan galat berbahasa Indonesia.
test("resumeService: mode demo tidak menyentuh Supabase dan galat berbahasa Indonesia", () => {
  const svc = read("../src/services/resumeService.ts");  // baca sumber layanan
  assert.match(svc, /import \{ isMockMode \} from "@\/lib\/appConfig"/);  // memakai penanda mode demo
  assert.match(svc, /import \{ describeError \} from "@\/lib\/authErrors"/);  // memakai penerjemah galat
  assert.match(svc, /tidak tersedia di mode demo/);  // pesan khusus mode demo
  for (const fn of ["getResume", "uploadResume", "removeResume", "openResume"]) {  // empat fungsi layanan
    const start = svc.indexOf(`export async function ${fn}`);  // posisi fungsi
    assert.ok(start > 0, fn);  // fungsi harus ada
    assert.match(svc.slice(start, start + 600), /isMockMode\(\)/, `${fn} menangani mode demo`);  // tiap fungsi mengecek mode demo di awal
  }
});

// ---- Pengait UI: kartu "CV untuk Dilampirkan" di Profil Saya ----

// Kartu CV di halaman Profil: ada di luar stepper dan memakai layanan.
test("profile.tsx: kartu CV ada di luar stepper dan memakai layanan yang sama", () => {
  const src = read("../src/routes/profile.tsx");  // baca sumber halaman Profil
  assert.match(src, /from "@\/services\/resumeService"/);  // mengimpor layanan CV
  assert.match(src, /<ResumeCard userId=\{user\.id\} onUploaded=\{/);  // kartu dipasang dengan pengguna dan penanda sukses
  assert.ok(src.indexOf("<ResumeCard") < src.indexOf("// ===== STEP COMPONENTS ====="), "dipasang di halaman, bukan di dalam komponen langkah");  // kartu ada sebelum bagian komponen langkah
  assert.ok(!/step === \d && <ResumeCard/.test(src), "tidak bergantung pada langkah wizard");  // kartu tidak bergantung pada langkah tertentu
  for (const fn of ["getResume(userId)", "uploadResume(userId, file)", "removeResume(userId)", "openResume(resume.path)"]) {  // pemanggilan layanan yang harus ada
    assert.ok(src.includes(fn), fn);  // tiap pemanggilan tertulis di sumber
  }
  // Lihat: tab dibuka sebelum await (Safari memblokir popup sesudah await), opener diputus, tab ditutup bila gagal
  const view = src.slice(src.indexOf("const onView"), src.indexOf("const onRemove"));  // ambil isi fungsi Lihat
  assert.ok(view.indexOf('window.open("", "_blank")') < view.indexOf("await openResume("), "tab dibuka sebelum await");  // tab dibuka sebelum await
  assert.match(view, /tab\.opener = null/);  // tab tanpa referensi ke jendela asal
  assert.match(view, /tab\.location\.href = url/);  // tab diarahkan ke signed URL
  assert.match(view, /tab\?\.close\(\)/);  // tab ditutup bila gagal
});

// Teks dan tombol kartu CV.
test("profile.tsx: tombol Unggah CV, Lihat, Ganti, Hapus dan teks petunjuk tampil", () => {
  const src = read("../src/routes/profile.tsx");  // baca sumber halaman Profil
  assert.match(src, /CV untuk Dilampirkan/);  // judul kartu
  assert.match(src, /Agen melampirkan berkas ini saat mengisi formulir lamaran\. PDF, DOC, atau DOCX, maksimal 5 MB\./);  // teks petunjuk untuk agen
  assert.match(src, /"Unggah CV"/);  // tombol Unggah CV
  for (const label of ["Lihat", "Ganti", "Hapus"]) {  // tiga tombol aksi
    assert.match(src, new RegExp(`\\} ${label}\\s*</button>`), label);  // tombol tampil dengan label
  }
  assert.match(src, /toast\.success\("CV tersimpan"\)/);  // toast sukses simpan
  assert.match(src, /toast\.success\("CV dihapus"\)/);  // toast sukses hapus
  assert.match(src, /toast\.error\(message\)/);  // toast galat
});

// Aksesibilitas input berkas: accept, label, dan galat.
test("profile.tsx: input berkas memakai accept CV, label terhubung, dan galat tampil di role=alert yang dirujuk aria-describedby", () => {
  const src = read("../src/routes/profile.tsx");  // baca sumber halaman Profil
  assert.match(src, /accept=\{RESUME_ACCEPT\}/);  // atribut accept memakai konstanta
  assert.match(src, /import \{[^}]*RESUME_ACCEPT[^}]*\} from "@\/lib\/resumeUpload"/);  // konstanta diimpor dari modul CV
  assert.match(src, /id="resume-file"/);  // id input berkas
  assert.match(src, /htmlFor="resume-file"/);  // label terhubung ke input
  assert.match(src, /aria-describedby=\{error \? "resume-hint resume-import-hint resume-error" : "resume-hint resume-import-hint"\}/);  // deskripsi terhubung ke petunjuk dan galat
  assert.match(src, /id="resume-error"[^>]*role="alert"/);  // galat dengan role alert
  assert.doesNotMatch(src, /window\.(confirm|alert)\(/);  // tidak memakai dialog bawaan browser
});

// Selama proses berjalan, tombol dan input dinonaktifkan.
test("profile.tsx: selama proses berjalan tombol dan input dinonaktifkan", () => {
  const src = read("../src/routes/profile.tsx");  // baca sumber halaman Profil
  assert.match(src, /const working = busy !== ""/);  // penanda sedang bekerja
  // input, Lihat, Ganti, Hapus
  assert.ok((src.match(/disabled=\{working\}/g) ?? []).length >= 4);  // minimal empat elemen dinonaktifkan
});

// Tombol palsu yang belum berfungsi sudah dihapus dari Profil.
test("profile.tsx: tombol Unduh PDF, Cek ATS, dan Mode Anonim yang belum berfungsi tidak ditampilkan", () => {
  const src = read("../src/routes/profile.tsx");  // baca sumber halaman Profil
  assert.doesNotMatch(src, /\(segera hadir\)/);  // tidak ada penanda segera hadir
  assert.doesNotMatch(src, />\s*Unduh PDF/);  // tidak ada tombol Unduh PDF
  assert.doesNotMatch(src, /Cek ATS/);  // tidak ada Cek ATS
  assert.doesNotMatch(src, /Mode Anonim/);  // tidak ada Mode Anonim
  assert.doesNotMatch(src, /setBlind/);  // tidak ada state blind
});

