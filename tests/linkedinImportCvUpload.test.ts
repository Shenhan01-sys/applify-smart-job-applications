// Menguji impor profil dari PDF CV: src/lib/linkedinImport.ts (kelayakan berkas, pesan gagal, teks dialog) dan teks profile.tsx serta LinkedInImportCard.tsx.
// Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk validasi upload file + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // teks dialog impor CV, kelayakan, dan penerjemah galat
  CV_IMPORT_DIALOG_HINT,
  CV_IMPORT_DIALOG_TITLE,
  CV_IMPORT_SKIPPED_NOT_PDF,
  CV_IMPORT_FAILED_PREFIX,
  LINKEDIN_PDF_CV_NOTE,
  RESUME_IMPORT_HINT,
  cvImportEligibility,
  describeCvImportFailure,
  describeLinkedInImportError,
} from "../src/lib/linkedinImport.ts";

// Laporan produksi: pemilik mengunggah ulang CV di halaman Profil dan Pendidikan tetap kosong. Unggahan CV hanya
// menyimpan berkas; impor ada di kartu "Impor dari PDF" yang tidak disadari pengguna. Kini unggahan CV (PDF) menjalankan
// alur impor yang sama dengan berkas itu: pratinjau "Isi profil dari CV ini?", pengguna menyetujui, baru ada yang ditulis.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif
const PROFILE = "../src/routes/profile.tsx";  // lokasi halaman Profil
const CARD = "../src/components/profile/LinkedInImportCard.tsx";  // lokasi kartu impor

// Hanya PDF yang dibaca (MIME atau nama); DOC, DOCX, dan gambar tersimpan tanpa impor.
test("cvImportEligibility: hanya PDF yang dibaca (MIME atau nama); DOC, DOCX, dan gambar tersimpan sebagai CV tanpa dibaca", () => {
  assert.deepEqual(cvImportEligibility({ name: "cv.pdf", size: 10, type: "application/pdf" }), { eligible: true });  // PDF dengan MIME
  assert.deepEqual(cvImportEligibility({ name: "CV-Dewi.PDF", size: 10, type: "" }), { eligible: true });  // nama PDF huruf besar tanpa MIME
  assert.deepEqual(cvImportEligibility({ name: "cv.pdf", size: 10, type: "application/octet-stream" }), { eligible: true });  // MIME umum tapi nama PDF
  for (const f of [  // berkas non-PDF
    { name: "cv.docx", size: 10, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
    { name: "cv.doc", size: 10, type: "application/msword" },
    { name: "cv.docx", size: 10, type: "" },
    { name: "cv.png", size: 10, type: "image/png" },
  ]) {
    assert.deepEqual(cvImportEligibility(f), { eligible: false, message: CV_IMPORT_SKIPPED_NOT_PDF }, f.name);  // tidak layak, dengan pesan
  }
  assert.match(CV_IMPORT_SKIPPED_NOT_PDF, /^CV tersimpan\./, "unggahan tidak dibatalkan");  // pesan: CV tersimpan, unggahan tidak dibatalkan
});

// Pesan gagal impor CV: mengatakan CV sudah tersimpan, lalu alasan singkat berbahasa Indonesia.
test("pesan gagal impor CV: mengatakan CV sudah tersimpan, lalu alasan singkat berbahasa Indonesia", () => {
  const msg = describeCvImportFailure(describeLinkedInImportError({ status: 422, message: JSON.stringify({ success: false, code: "pdf_no_text", error: "x" }) }));  // galat dari server diterjemahkan lalu dibungkus
  assert.ok(msg.startsWith(CV_IMPORT_FAILED_PREFIX));  // diawali awalan CV tersimpan
  assert.match(CV_IMPORT_FAILED_PREFIX, /CV tersimpan/);  // awalan menyebut CV tersimpan
  assert.ok(msg.length <= 400, "tetap pendek");  // pesan tetap pendek
  assert.equal(describeCvImportFailure(""), CV_IMPORT_FAILED_PREFIX);  // tanpa alasan: hanya awalan
});

// Teks kartu: satu unggahan melakukan dua hal dan pengguna diberi tahu sebelum AI membaca CV.
test("teks kartu: satu unggahan melakukan dua hal dan pengguna diberi tahu sebelum AI membaca CV", () => {
  assert.equal(CV_IMPORT_DIALOG_TITLE, "Isi profil dari CV ini?");  // judul dialog
  assert.match(CV_IMPORT_DIALOG_HINT, /tidak ditimpa/);  // data yang ada tidak ditimpa
  assert.match(CV_IMPORT_DIALOG_HINT, /belum ada yang tersimpan sampai kamu menekan Tambahkan ke profil/);  // belum ada yang tersimpan sebelum konfirmasi
  assert.match(RESUME_IMPORT_HINT, /PDF/);  // petunjuk menyebut PDF
  assert.match(RESUME_IMPORT_HINT, /AI/);  // dan AI
  assert.match(RESUME_IMPORT_HINT, /memeriksa pratinjau/);  // dan pratinjau
  assert.match(LINKEDIN_PDF_CV_NOTE, /Tidak perlu mengunggah dua kali/);  // tidak perlu unggah dua kali
  const profile = read(PROFILE);  // baca source halaman
  assert.ok(profile.includes("{RESUME_IMPORT_HINT}"), "kartu CV untuk Dilampirkan menampilkan petunjuk impor");  // petunjuk tampil di kartu CV
  assert.ok(read(CARD).includes("LINKEDIN_PDF_CV_NOTE"), "kartu impor menjelaskan bahwa unggahan CV sudah mencakup impor");  // kartu impor menjelaskan unggahan CV
});

// Kartu CV: impor dipicu hanya sesudah CV tersimpan, hanya untuk PDF, sekali per unggahan.
test("kartu CV: impor dipicu hanya sesudah CV berhasil tersimpan, hanya untuk PDF, sekali per unggahan; non-PDF mendapat catatan", () => {
  const src = read(PROFILE);  // baca source halaman
  const card = src.slice(src.indexOf("function ResumeCard"), src.indexOf("// ===== STEP COMPONENTS ====="));  // potong bagian kartu CV
  const pick = card.slice(card.indexOf("const onPick"), card.indexOf("const onView"));  // potong handler pemilihan berkas
  // pemicu berada sesudah uploadResume berhasil, bukan di dalam blok try yang bisa gagal sebelum tersimpan
  assert.ok(pick.indexOf("uploadResume(userId, file)") < pick.indexOf("saved = true"));  // pemicu sesudah unggah berhasil
  assert.ok(pick.indexOf("saved = true") < pick.indexOf("onUploaded?.(file, true)"));  // sesudah ditandai tersimpan
  assert.equal(pick.match(/onUploaded\?\.\(file, true\)/g)?.length, 1, "satu unggahan dengan persetujuan, satu pemicu");  // satu pemicu
  assert.match(pick, /if \(saved\) \{[\s\S]*cvImportEligibility\(file\)[\s\S]*eligible && aiConsent\) onUploaded\?\.\(file, true\)[\s\S]*setNote\(eligible\.message\)/);  // hanya bila tersimpan, layak, dan sudah setuju AI
  assert.match(pick, /fail\(err, "CV belum terunggah\. Coba lagi\."\)/, "gagal unggah tetap dilaporkan seperti semula");  // gagal unggah tetap dilaporkan
  // catatan non-PDF bukan galat: role=status, bukan alert
  assert.match(src, /role="status" data-testid="resume-note"/);  // catatan non-PDF bukan galat
  // kartu dokumen tambahan (transkrip, portofolio) tidak memicu impor
  assert.doesNotMatch(read("../src/components/profile/ProfileDocumentsCard.tsx"), /startFromCv|importLinkedInPdf|LinkedInImport/);  // kartu dokumen tambahan tidak memicu impor
});

// Halaman Profil: kartu impor dipegang lewat ref dan dipicu dari kartu CV.
test("halaman Profil: kartu impor dipegang lewat ref dan dipicu dari kartu CV; tidak ada pemanggil AI kedua", () => {
  const src = read(PROFILE);  // baca source halaman
  assert.match(src, /const importRef = useRef<LinkedInImportHandle>\(null\)/);  // ref ke kartu impor
  assert.match(src, /<LinkedInImportCard\s+ref=\{importRef\}/);  // kartu impor diberi ref
  assert.match(src, /<ResumeCard userId=\{user\.id\} onUploaded=\{\(file, consented\) => \{ void importRef\.current\?\.startFromCv\(file, consented\); \}\} \/>/);  // kartu CV memicu impor
  assert.doesNotMatch(src, /importLinkedInPdf/, "halaman tidak memanggil layanan impor sendiri");  // halaman tidak memanggil layanan sendiri
  assert.equal(read(CARD).match(/automationApi\.importLinkedInPdf\(/g)?.length, 1, "satu pintu ke AI");  // satu pintu ke API impor
});

// Kartu impor: startFromCv memakai alur yang sama (runImport) dengan penjaga satu impor pada satu waktu.
test("kartu impor: startFromCv memakai alur yang sama (runImport), dengan penjaga satu impor pada satu waktu dan pratinjau yang harus disetujui", () => {
  const src = read(CARD);  // baca source kartu
  assert.match(src, /forwardRef<LinkedInImportHandle, Props>/);  // komponen dengan ref
  assert.match(src, /useImperativeHandle\(/);  // mengekspos fungsi ke induk
  const handle = src.slice(src.indexOf("async startFromCv"), src.indexOf("const onConfirm"));  // potong fungsi startFromCv
  assert.match(handle, /cvImportEligibility\(file\)\.eligible/);  // cek kelayakan berkas
  assert.match(handle, /blockedRef\.current/, "profil belum termuat penuh: duplikat tidak bisa dicek, jadi dilewati");  // penjaga profil belum termuat
  assert.match(handle, /active\.current/, "impor lain sedang berjalan: tidak ada panggilan AI kedua");  // penjaga impor lain berjalan
  assert.match(handle, /await runImport\(file, "cv", consented\)/);  // memakai runImport
  // semua jalur impor lewat runImport; pemilih berkas juga menjaga active
  const run = src.slice(src.indexOf("const runImport"), src.indexOf("const onPick"));  // potong runImport
  assert.match(run, /active\.current = true/);  // tandai aktif
  assert.match(run, /buildImportPlan\(result, existingRef\.current\)/, "duplikat dicek terhadap profil terbaru");  // duplikat dicek terhadap profil
  assert.match(run, /setPhase\("review"\)/, "berhenti di pratinjau; penulisan hanya dari onConfirm");  // berhenti di pratinjau
  assert.doesNotMatch(run, /commitLinkedInImport|profileService|upsert|onImported/);  // penulisan hanya dari konfirmasi
  assert.match(src, /if \(!file \|\| active\.current\) return/);  // pemilih berkas juga menjaga active
  // menutup dialog (Lewati) melepas penjaga dan tidak menulis apa pun
  const close = src.slice(src.indexOf("const close = () =>"), src.indexOf("const fail ="));  // potong fungsi tutup
  assert.match(close, /active\.current = false/);  // tutup melepas penjaga
  assert.doesNotMatch(close, /commitLinkedInImport|onImported/);  // tutup tidak menulis apa pun
  // judul dan tombol khusus CV
  assert.match(src, /source === "cv" \? CV_IMPORT_DIALOG_TITLE/);  // judul khusus CV
  assert.match(src, /source === "cv" \? "Lewati" : "Batal"/);  // tombol Lewati untuk CV
  // galat membaca CV memakai awalan "CV tersimpan"
  assert.match(run, /from === "cv" \? describeCvImportFailure\(message\) : message/);  // galat CV memakai awalan CV tersimpan
  assert.equal(src.match(/commitLinkedInImport\(/g)?.length, 1);  // satu pintu penulisan
});
