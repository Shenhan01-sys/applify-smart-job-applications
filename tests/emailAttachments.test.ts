// Berkas tes: tests/emailAttachments.test.ts. Menguji perencana lampiran email lamaran (src/lib/emailAttachments.ts) dan kecocokannya dengan worker. Jenis: tes unit dan tes pembaca teks sumber.
// Jalankan: node --test tests/emailAttachments.test.ts. Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit/Pest; assert.deepEqual mirip assertEquals.
// node:test menjalankan tiap test() sebagai satu skenario.
import { test } from "node:test";
// assert/strict membandingkan dengan === sehingga tipe ikut diperiksa.
import assert from "node:assert/strict";
// Membaca file sumber sebagai teks, untuk tes yang memeriksa isi kode.
import { readFileSync } from "node:fs";
// Fungsi dan teks yang diuji dari pustaka lampiran email.
import {
  CV_NOT_ON_APPROVAL_WARNING,
  NO_CV_WARNING,
  applicantSlug,
  cvFileName,
  describeNotAttached,
  describeSentAttachments,
  documentsAskedFor,
  jobPostingText,
  parseSentAttachments,
  planEmailAttachments,
  postingText,
  resumeExtFromUrl,
} from "../src/lib/emailAttachments.ts";
// Teks penjelasan di layar tentang kirim lewat email.
import { EMAIL_APPLY_EXPLANATION } from "../src/lib/emailApply.ts";

// Pembantu: baca file relatif terhadap tes ini sebagai teks.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// ---------------------------------------------------------------------------------------------
// Vektor kata kunci: SAMA dengan worker/tests/helpers/documentKeywordVectors.ts. Ubah satu, ubah keduanya.
// Tiap baris: [nama, teks lowongan, dokumen yang diminta dengan urutan tetap transkrip, portofolio].
// ---------------------------------------------------------------------------------------------

export const DOCUMENT_VECTORS: Array<[string, string, Array<"transcript" | "portfolio">]> = [
  // Kelompok pertama (sampai baris "upper case" dan sesudahnya): teks yang MEMANG meminta dokumen. Contoh ini meminta keduanya.
  ["id: CV, transkrip nilai, portofolio", "Mohon lampirkan CV, transkrip nilai, dan portofolio Anda.", ["transcript", "portfolio"]],
  // Bahasa Inggris, hanya portofolio; resume tidak dihitung karena CV selalu dilampirkan.
  ["en: resume and portfolio", "Please attach your resume and a portfolio of recent work.", ["portfolio"]],
  // Transkrip akademik.
  ["en: academic transcript", "Send your CV and academic transcript to hr@contoh.test", ["transcript"]],
  // Transkrip nilai dalam bahasa Indonesia.
  ["id: transkrip nilai terakhir", "Kirim CV beserta transkrip nilai terakhir.", ["transcript"]],
  // Istilah kampus Indonesia untuk transkrip.
  ["id: Kartu Hasil Studi", "Kartu Hasil Studi wajib dilampirkan.", ["transcript"]],
  // Singkatannya.
  ["id: KHS", "Lampirkan KHS terbaru", ["transcript"]],
  // Sebutan lain: rekap nilai.
  ["id: rekap nilai", "Sertakan rekap nilai semester terakhir", ["transcript"]],
  // Bahasa Inggris: academic records.
  ["en: academic records", "Include your academic records", ["transcript"]],
  // "Work samples" sama artinya dengan portofolio.
  ["en: work samples", "Work samples are a plus", ["portfolio"]],
  // "Contoh karya" juga portofolio.
  ["id: contoh karya", "Sertakan contoh karya desain Anda", ["portfolio"]],
  // Huruf besar semua tetap dikenali.
  ["upper case", "TRANSCRIPT AND PORTFOLIO REQUIRED", ["transcript", "portfolio"]],
  // Urutan hasil selalu transkrip lalu portofolio, tidak mengikuti urutan di teks.
  ["fixed order whatever the text order", "Portofolio dulu, lalu transkrip.", ["transcript", "portfolio"]],
  // Ada dua arti "portfolio" dalam satu kalimat; arti dokumen tetap terdeteksi.
  ["portfolio of designs next to portfolio management", "Portfolio management experience and a portfolio of designs", ["portfolio"]],
  // Mulai kelompok jebakan: hasilnya harus kosong. Pertama, teks kosong.
  ["empty text", "", []],
  // Lowongan biasa yang hanya meminta CV.
  ["nothing asked", "Kami mencari Backend Engineer dengan pengalaman Node.js. Kirim CV ke hr@contoh.test.", []],
  // "Portfolio Manager" adalah nama jabatan.
  ["Portfolio Manager is a job title, not a request", "Portfolio Manager at an investment fund", []],
  // Portofolio investasi bukan dokumen lamaran.
  ["investment portfolio", "You will manage an investment portfolio and its risk.", []],
  // Manajemen portofolio kredit juga bukan.
  ["manajemen portofolio", "Pengalaman manajemen portofolio kredit", []],
  // Kata "transcription" mirip "transcript" tetapi artinya pekerjaan mengetik rekaman.
  ["transcription is not a transcript", "Audio transcription specialist, fast typing", []],
  // Sama untuk "transkripsi".
  ["transkripsi is not a transcript", "Staf transkripsi rapat dan notulen", []],
  // Kata "nilai" saja tidak berarti transkrip nilai.
  ["nilai alone is not a transcript", "Kami menjunjung nilai-nilai perusahaan dan memberi nilai tambah.", []],
  // Ijazah dan sertifikat tidak disimpan aplikasi, jadi tidak dilaporkan.
  ["kinds the project does not store", "Lampirkan ijazah dan sertifikat keahlian (certificate).", []],
];

// Menjamin: daftar dokumen yang diminta lowongan dikenali sama dengan worker.
// Kenapa penting: pratinjau di layar harus cocok dengan yang benar-benar dikirim.
// Input: seluruh vektor kata kunci di atas.
// Harapan: tidak ada satu pun yang salah.
test("documentsAskedFor: vektor yang sama dengan worker (Indonesia dan Inggris, tanpa salah kenal)", () => {
  // filter menyisakan vektor yang hasilnya beda, lalu map mengambil namanya.
  const wrong = DOCUMENT_VECTORS.filter(([, text, expected]) => JSON.stringify(documentsAskedFor(text)) !== JSON.stringify(expected)).map(([n]) => n);
  // Daftar salah harus kosong; bila gagal, nama kasusnya terlihat.
  assert.deepEqual(wrong, []);
  // Pastikan vektornya memang banyak, supaya tes ini bermakna.
  assert.ok(DOCUMENT_VECTORS.length >= 20);
});

// Menjamin: salinan vektor di worker identik dengan di sini.
// Kenapa penting: dua salinan yang beda membuat pratinjau dan pengiriman tidak sepakat.
// Input: teks file tes worker, bila repo-nya ada.
// Harapan: blok vektor sama persis.
test("vektor di frontend dan worker memang identik (berkas worker dibaca, bila ada di sebelah repo ini)", () => {
  // Wadah isi file worker.
  let worker = "";
  // try/catch: bila file tidak ada, tes dilewati.
  try {
    // Baca file di repo worker sebelah.
    worker = read("../../worker/tests/helpers/documentKeywordVectors.ts");
  } catch {
    // Keluar diam-diam; tidak ada yang bisa dibandingkan.
    return; // repo worker tidak ada di sebelah: dilewati
  }
  // Baca file tes ini sendiri.
  const mine = read("./emailAttachments.test.ts");
  // Potong hanya blok vektornya dari sebuah sumber.
  const block = (src: string) => src.slice(src.indexOf("export const DOCUMENT_VECTORS"), src.indexOf("\n];", src.indexOf("export const DOCUMENT_VECTORS")));
  // Kedua blok harus sama huruf demi huruf.
  assert.equal(block(mine), block(worker));
});

// Menjamin: masukan aneh atau sangat panjang tidak membuat galat atau lambat.
// Kenapa penting: teks lowongan berasal dari situs luar yang tidak bisa dipercaya.
// Input: undefined, angka, dan teks jutaan huruf.
// Harapan: hasil aman dalam kurang dari satu detik.
test("documentsAskedFor dan jobPostingText: bukan string atau teks panjang sekali tidak melempar dan tidak lambat", () => {
  // Tanpa teks = tidak ada dokumen.
  assert.deepEqual(documentsAskedFor(undefined), []);
  // Angka bukan teks, hasilnya kosong.
  assert.deepEqual(documentsAskedFor(42), []);
  // Catat waktu mulai.
  const t0 = Date.now();
  // repeat membuat teks sangat panjang; dokumen tetap ditemukan.
  assert.deepEqual(documentsAskedFor("portfolio ".repeat(200_000) + "x".repeat(1_000_000)), ["portfolio"]);
  // Selesai di bawah satu detik.
  assert.ok(Date.now() - t0 < 1000);
  // Menggabungkan judul, deskripsi, syarat bertingkat, dan strategi menjadi satu teks.
  const text = jobPostingText({ title: "UI Designer", description: "Desain.", requirements: ["Portofolio wajib", { note: "transkrip nilai" }], ai_strategy: "portfolio" });
  // Kata di bagian mana pun ikut terbaca.
  assert.deepEqual(documentsAskedFor(text), ["transcript", "portfolio"]);
  // Nilai null dan angka diabaikan, hanya teks yang diambil.
  assert.equal(postingText(null, undefined, 5, [null, ["a"]]), "a");
  // Lowongan kosong tidak melempar.
  assert.deepEqual(documentsAskedFor(jobPostingText(null)), []);
});

// ---------------------------------------------------------------------------------------------
// Pratinjau lampiran (cermin worker)
// ---------------------------------------------------------------------------------------------

// Mock data: tautan CV bertanda tangan; token contoh dipakai untuk memastikan tidak bocor.
const CV_URL = "https://proyek.supabase.co/storage/v1/object/sign/resumes/u1/cv-1.pdf?token=RAHASIA";
// Surat lamaran contoh.
const LETTER = "Yth. Tim Rekrutmen, saya melamar.";
// Mirip factory: rencana lengkap yang sah, over menimpa sebagian.
const input = (over: Record<string, unknown> = {}) => ({
  // Tautan CV pada persetujuan.
  resumeUrl: CV_URL,
  // Profil punya CV.
  profileHasCv: true,
  // Surat.
  coverLetter: LETTER,
  // Nama pelamar, dipakai membentuk nama berkas.
  applicantName: "Budi Uji",
  // Teks lowongan meminta transkrip dan portofolio.
  jobText: "Kirim CV, transkrip nilai, dan portofolio.",
  // Dokumen yang tersedia di profil beserta ekstensinya.
  documents: { transcript: "pdf", portfolio: "docx" },
  // Spread menimpa nilai di atasnya.
  ...over,
});

// Menjamin: rencana lengkap berisi empat lampiran dengan nama yang sama dengan worker.
// Kenapa penting: pengguna menyetujui daftar ini sebelum email dikirim.
// Input: semua dokumen tersedia dan diminta.
// Harapan: urutan, label, dan nama berkas persis.
test("rencana lengkap: CV, Cover letter (PDF), transkrip dan portofolio dengan nama yang sama dengan worker", () => {
  // Susun rencana.
  const plan = planEmailAttachments(input());
  // Jenis lampiran berurutan: CV, surat, transkrip, portofolio.
  assert.deepEqual(plan.items.map((i) => i.kind), ["cv", "cover_letter", "transcript", "portfolio"]);
  // Label yang ditampilkan ke pengguna.
  assert.deepEqual(plan.items.map((i) => i.label), [
    "CV (CV-Budi-Uji.pdf)",
    "Cover letter (PDF)",
    "Transkrip nilai (Budi-Uji-Transcript.pdf)",
    "Portofolio (Budi-Uji-Portfolio.docx)",
  ]);
  // Nama berkas yang akan dikirim.
  assert.deepEqual(plan.items.map((i) => i.filename), ["CV-Budi-Uji.pdf", "Budi-Uji-Cover-Letter.pdf", "Budi-Uji-Transcript.pdf", "Budi-Uji-Portfolio.docx"]);
  // Tidak ada peringatan.
  assert.deepEqual(plan.warnings, []);
  // CV tersedia.
  assert.equal(plan.noCv, false);
  // Token tautan CV tidak boleh ikut ke data rencana yang ditampilkan.
  assert.ok(!JSON.stringify(plan).includes("RAHASIA"), "tautan CV tidak bocor ke rencana");
});

// Menjamin: transkrip dan portofolio hanya dilampirkan bila diminta.
// Kenapa penting: mengirim dokumen yang tidak diminta membocorkan data tanpa perlu.
// Input: lowongan tanpa permintaan, lalu hanya transkrip.
// Harapan: daftar mengikuti permintaan.
test("dokumen opsional hanya bila lowongan memintanya", () => {
  // Lowongan biasa.
  const plan = planEmailAttachments(input({ jobText: "Backend Engineer, Node.js." }));
  // Hanya CV dan surat.
  assert.deepEqual(plan.items.map((i) => i.kind), ["cv", "cover_letter"]);
  // Tanpa peringatan.
  assert.deepEqual(plan.warnings, []);
  // Lowongan meminta transkrip saja.
  const onlyTranscript = planEmailAttachments(input({ jobText: "Lampirkan transkrip." }));
  // Portofolio tidak ikut.
  assert.deepEqual(onlyTranscript.items.map((i) => i.kind), ["cv", "cover_letter", "transcript"]);
});

// Menjamin: tanpa CV, pengguna diperingatkan dan email tetap bisa dikirim dengan surat.
// Kenapa penting: pengguna harus tahu sebelum mengonfirmasi.
// Input: berbagai tautan tidak sah dan profil tanpa CV.
// Harapan: hanya surat dan peringatan no_cv.
test("tanpa CV: peringatan 'Kamu belum mengunggah CV; email terkirim tanpa CV', email tetap bisa dikirim dengan surat PDF", () => {
  // Ulangi tiap bentuk tautan: kosong, http biasa, atau bukan tautan.
  for (const resumeUrl of [null, undefined, "", "   ", "http://tidak-aman.test/cv.pdf", "bukan tautan"]) {
    // Susun rencana tanpa CV.
    const plan = planEmailAttachments(input({ resumeUrl, profileHasCv: false, jobText: "" }));
    // Ditandai tanpa CV.
    assert.equal(plan.noCv, true, String(resumeUrl));
    // Hanya surat yang terlampir.
    assert.deepEqual(plan.items.map((i) => i.kind), ["cover_letter"]);
    // Kode dan pesan peringatan.
    assert.deepEqual(plan.warnings.map((w) => [w.code, w.message]), [["no_cv", NO_CV_WARNING]]);
  }
  // Pesannya tetap persis.
  assert.equal(NO_CV_WARNING, "Kamu belum mengunggah CV; email terkirim tanpa CV.");
});

// Menjamin: CV yang diunggah sesudah draf menghasilkan peringatan berbeda.
// Kenapa penting: jalan keluarnya berbeda, yaitu mengajukan draf lagi.
// Input: tautan kosong padahal profil punya CV.
// Harapan: peringatan cv_not_on_approval.
test("CV ada di profil tetapi tidak ikut di persetujuan (diunggah sesudah draf): peringatan lain yang menunjuk ke pengajuan ulang", () => {
  // Susun rencana.
  const plan = planEmailAttachments(input({ resumeUrl: null, profileHasCv: true, jobText: "" }));
  // Tetap tanpa CV.
  assert.equal(plan.noCv, true);
  // Kodenya berbeda dari kasus belum unggah.
  assert.deepEqual(plan.warnings.map((w) => w.code), ["cv_not_on_approval"]);
  // Pesannya sesuai konstanta.
  assert.equal(plan.warnings[0].message, CV_NOT_ON_APPROVAL_WARNING);
  // Pesannya menyuruh mengajukan draf lagi.
  assert.match(CV_NOT_ON_APPROVAL_WARNING, /Ajukan draf lagi/);
});

// Menjamin: dokumen diminta tetapi belum ada memunculkan peringatan dan tidak dilampirkan.
// Kenapa penting: pengguna bisa mengunggahnya sebelum mengirim.
// Input: transkrip tidak ada, portofolio ada.
// Harapan: peringatan hanya untuk transkrip.
test("dokumen diminta tetapi belum ada di profil: peringatan per dokumen, tidak masuk daftar lampiran", () => {
  // Susun rencana.
  const plan = planEmailAttachments(input({ documents: { transcript: null, portfolio: "pdf" } }));
  // Transkrip tidak masuk daftar.
  assert.deepEqual(plan.items.map((i) => i.kind), ["cv", "cover_letter", "portfolio"]);
  // Peringatan menyebut jenis yang kurang.
  assert.deepEqual(plan.warnings.map((w) => [w.code, w.kind]), [["document_missing", "transcript"]]);
  // Pesannya menjelaskan belum ada di profil.
  assert.match(plan.warnings[0].message, /meminta transkrip nilai.*belum ada di profilmu/);
});

// Menjamin: surat kosong tidak dibuatkan PDF.
// Kenapa penting: worker menolak email tanpa surat; pratinjau harus sama.
// Input: empat bentuk surat kosong.
// Harapan: hanya CV.
test("surat kosong: tidak ada PDF surat dalam rencana (worker juga menolak email tanpa surat)", () => {
  // Ulangi tiap bentuk.
  for (const coverLetter of [null, undefined, "", "  \n "]) {
    // Hanya CV yang tercantum.
    assert.deepEqual(planEmailAttachments(input({ coverLetter, jobText: "" })).items.map((i) => i.kind), ["cv"]);
  }
});

// Menjamin: nama pelamar dibersihkan menjadi nama berkas aman dan ekstensi CV diambil dari tautan.
// Kenapa penting: karakter jalur seperti ../ tidak boleh masuk nama berkas.
// Input: nama beraksen, kosong, panjang, dan beberapa tautan.
// Harapan: nama bersih dan ekstensi benar.
test("nama pelamar: aksen dan karakter jalur dibersihkan, tanpa nama dipakai nama polos; ekstensi CV dari tautan", () => {
  // Aksen dilepas, tanda jalur dibuang.
  assert.equal(applicantSlug("Ñandú ../Évé"), "Nandu-Eve");
  // Hanya spasi menjadi kosong.
  assert.equal(applicantSlug("  "), "");
  // Dibatasi 40 huruf.
  assert.equal(applicantSlug("a".repeat(100)).length, 40);
  // Ekstensi dikecilkan.
  assert.equal(cvFileName("Budi Santoso", "PDF"), "CV-Budi-Santoso.pdf");
  // Tanpa nama dipakai nama polos.
  assert.equal(cvFileName(null, "docx"), "CV.docx");
  // Nama polos juga berlaku di rencana.
  assert.deepEqual(planEmailAttachments(input({ applicantName: null, jobText: "" })).items.map((i) => i.filename), ["CV.pdf", "Cover-Letter.pdf"]);
  // Ekstensi dari tautan, huruf besar dikecilkan.
  assert.equal(resumeExtFromUrl("https://x.supabase.co/storage/v1/object/sign/resumes/u1/cv-2.DOCX?token=a"), "docx");
  // Tanpa ekstensi dianggap pdf.
  assert.equal(resumeExtFromUrl("https://x.supabase.co/storage/v1/object/sign/resumes/u1/cv-2?token=a"), "pdf");
  // Tautan http ditolak.
  assert.equal(resumeExtFromUrl("http://x.test/cv.pdf"), null);
  // Tanpa tautan = null.
  assert.equal(resumeExtFromUrl(undefined), null);
});

// ---------------------------------------------------------------------------------------------
// Sesudah kirim: yang dicatat worker di details
// ---------------------------------------------------------------------------------------------

// Menjamin: log kirim worker diterjemahkan menjadi daftar yang terbaca pengguna.
// Kenapa penting: pengguna perlu tahu apa yang benar-benar terkirim.
// Input: details berisi lampiran dan yang dilewati.
// Harapan: dua kalimat ringkas.
test("parseSentAttachments: nama berkas yang terlampir dan yang tidak, dari details log email_apply", () => {
  // Urai details; tanda ! berarti yakin tidak null.
  const sent = parseSentAttachments({
    // Tujuan email.
    to: "hrd@contoh.test",
    // Yang terlampir.
    attachments: [
      { kind: "cv", filename: "CV-Budi-Uji.pdf", bytes: 4017 },
      { kind: "cover_letter", filename: "Budi-Uji-Cover-Letter.pdf", bytes: 1200 },
    ],
    // Yang tidak terlampir beserta alasannya.
    dropped: [{ kind: "transcript", reason: "unavailable", note: "tidak ada berkas di profil" }, { kind: "portfolio", reason: "size_cap", filename: "x.pdf", bytes: 9 }],
  })!;
  // Daftar terlampir menjadi teks.
  assert.equal(describeSentAttachments(sent), "CV (CV-Budi-Uji.pdf), Cover letter (PDF)");
  // Alasan diterjemahkan ke Bahasa Indonesia.
  assert.equal(describeNotAttached(sent), "Transkrip nilai (tidak bisa diambil), Portofolio (terlalu besar)");
  // Log tanpa CV.
  const noCv = parseSentAttachments({ attachments: [{ kind: "cover_letter", filename: "A-Cover-Letter.pdf", bytes: 1 }], dropped: [{ kind: "cv", reason: "no_cv" }] })!;
  // Alasan belum diunggah.
  assert.equal(describeNotAttached(noCv), "CV (belum diunggah)");
});

// Menjamin: log lama atau rusak tidak membuat layar error.
// Kenapa penting: data lama di database tidak boleh menjatuhkan halaman.
// Input: berbagai bentuk salah dan karakter kontrol.
// Harapan: null atau data yang sudah disaring.
test("parseSentAttachments: log lama tanpa daftar, bentuk salah, jenis asing, dan karakter kontrol tidak melempar", () => {
  // Tidak ada data.
  assert.equal(parseSentAttachments(undefined), null);
  // Null.
  assert.equal(parseSentAttachments(null), null);
  // Log lama tanpa daftar lampiran.
  assert.equal(parseSentAttachments({ to: "a@b.test", note: "email sent" }), null);
  // Bukan larik.
  assert.equal(parseSentAttachments({ attachments: "bukan larik" }), null);
  // Data campur aduk.
  const messy = parseSentAttachments({
    // Isi salah: null, angka, jenis asing, tanpa nama, dan nama berisi baris baru.
    attachments: [null, 5, { kind: "virus", filename: "x.exe" }, { kind: "cv" }, { kind: "cv", filename: "CV\r\nBcc: x.pdf" }],
    // Alasan tak dikenal.
    dropped: [{ kind: "cv", reason: "aneh" }, "x"],
  })!;
  // Hanya satu entri sah, baris baru diganti spasi.
  assert.deepEqual(messy.attached, [{ kind: "cv", filename: "CV  Bcc: x.pdf" }]);
  // Entri rusak dibuang.
  assert.deepEqual(messy.notAttached, []);
  // Daftar kosong menjadi teks kosong.
  assert.equal(describeSentAttachments({ attached: [], notAttached: [] }), "");
});

// ---------------------------------------------------------------------------------------------
// Kabel layar dan layanan, dan kontrak dengan worker
// ---------------------------------------------------------------------------------------------

// Menjamin: penjelasan di layar menyebut lampiran yang dikirim.
// Kenapa penting: teks lama yang bilang tanpa lampiran akan menyesatkan.
// Input: konstanta penjelasan.
// Harapan: menyebut CV, surat, dokumen opsional, satu pengiriman.
test("penjelasan di layar tidak lagi berkata tanpa lampiran, dan menyebut lampiran yang dikirim", () => {
  // Klaim lama tidak ada.
  assert.doesNotMatch(EMAIL_APPLY_EXPLANATION, /tanpa lampiran|teks polos/i);
  // Menyebut CV dan surat PDF.
  assert.match(EMAIL_APPLY_EXPLANATION, /lampiran CV serta surat lamaran \(PDF\)/);
  // Menyebut dokumen hanya bila diminta.
  assert.match(EMAIL_APPLY_EXPLANATION, /Transkrip nilai atau portofolio dilampirkan hanya bila lowongan memintanya/);
  // Menyebut satu kali kirim.
  assert.match(EMAIL_APPLY_EXPLANATION, /satu pengiriman/);
});

// Menjamin: panel menampilkan lampiran sebelum konfirmasi dan sesudah terkirim.
// Kenapa penting: ini gerbang persetujuan: pengguna melihat dulu, baru mengirim.
// Input: teks komponen panel dan halaman persetujuan.
// Harapan: penanda dan kabel data ada.
test("kabel: panel menampilkan daftar lampiran sebelum konfirmasi, peringatan tanpa CV dengan tautan ke Profil, dan lampiran terkirim", () => {
  // Baca komponen panel sebagai teks.
  const panel = read("../src/components/EmailApplyPanel.tsx");
  // data-testid daftar lampiran ada.
  assert.match(panel, /data-testid="email-attachments"/);
  // Judulnya ada.
  assert.match(panel, /Lampiran yang akan dikirim/);
  // Peringatan punya penanda per kode.
  assert.match(panel, /data-testid=\{`email-attachment-warning-\$\{w\.code\}`\}/);
  // Tautan ke Profil untuk mengunggah.
  assert.match(panel, /<Link to="\/profile"/);
  // Daftar tampil juga di konfirmasi.
  assert.match(panel, /data-testid="email-confirm-attachments"/);
  // Daftar terkirim ada.
  assert.match(panel, /data-testid="email-sent-attachments"/);
  // Teks terkirim dengan lampiran.
  assert.match(panel, /Terkirim dengan lampiran/);
  // Tidak ada klaim tanpa lampiran.
  assert.doesNotMatch(panel, /tanpa lampiran/i);
  // Baca halaman persetujuan.
  const page = read("../src/routes/approvals.tsx");
  // Halaman meneruskan rencana ke panel.
  assert.match(page, /plan=\{emailData\.attachmentPlans\[request\.id\]\}/);
  // Dan data yang terkirim.
  assert.match(page, /sent=\{emailData\.sentAttachments\[request\.id\]\}/);
});

// Menjamin: layanan hanya membaca, memakai sesi pengguna.
// Kenapa penting: pratinjau tidak boleh mengubah data atau membuat tautan unduh.
// Input: teks layanan.
// Harapan: memakai fungsi bersama, tanpa operasi tulis.
test("kabel: layanan membaca profil dan lowongan dengan sesi pengguna sendiri dan tidak menulis apa pun", () => {
  // Baca layanan.
  const svc = read("../src/services/emailApplyService.ts");
  // Memakai perencana bersama.
  assert.match(svc, /planEmailAttachments\(/);
  // Memakai pengurai log bersama.
  assert.match(svc, /parseSentAttachments\(/);
  // Kolom profil yang dibaca. Padanan SQL: SELECT nama, tautan CV, transkrip, portofolio dari profil pengguna.
  assert.match(svc, /\.select\("full_name, resume_url, transcript_url, portfolio_file_url"\)/);
  // Toleran bila kolom dokumen belum ada di database.
  assert.match(svc, /isMissingDocumentColumn\(res\.error\)/);
  // Tidak ada insert, update, upsert, atau delete.
  assert.doesNotMatch(svc, /\.(insert|update|upsert|delete)\(/);
  // Tidak membuat tautan unduhan atau memakai storage.
  assert.doesNotMatch(svc, /createSignedUrl|storage\.from/);
});

// Menjamin: cara worker mengirim tetap sesuai yang dijanjikan layar.
// Kenapa penting: bila worker berubah sendiri, pratinjau jadi bohong.
// Input: teks sumber worker.
// Harapan: pola penting masih ada.
test("kontrak dengan worker: sumber CV, endpoint upload Gmail, bentuk log attachments dan dropped", () => {
  // Baca handler worker.
  const handler = read("../../worker/src/handlers/emailApply.ts");
  // Yang dilampirkan adalah CV profil saat ini; tautan persetujuan hanya pembanding.
  // BS-U4-01: CV = CV profil saat ini (resolveCurrentResumeUrl), dengan resume_url persetujuan sebagai pembanding dan cadangan.
  assert.match(handler, /approvalUrl: \(verdict\.row as any\)\.resume_url/);
  assert.match(handler, /const resumeUrl = currentResume\.url \?\? ""/);
  // Nilai itu diteruskan ke penyusun lampiran.
  assert.match(handler, /resumeUrl,\n\s+profile,/);
  // Endpoint unggah Gmail.
  assert.match(handler, /upload\/gmail\/v1\/users\/me\/messages\/send\?uploadType=media/);
  // Jenis isi email mentah.
  assert.match(handler, /"Content-Type": "message\/rfc822"/);
  // Log mencatat yang terlampir dan dilewati.
  assert.match(handler, /attachments: files\.attachments, dropped: files\.dropped/);
  // Baca pustaka lampiran worker.
  const attachments = read("../../worker/src/lib/emailAttachments.ts");
  // Alasan lewat yang dikenal sama.
  assert.match(attachments, /export type DropReason = "no_cv" \| "unavailable" \| "size_cap"/);
  // Jenis lampiran sama.
  assert.match(attachments, /export type AttachmentKind = "cv" \| "cover_letter" \| DocumentKind/);
  // Batas total 20 MB.
  assert.match(attachments, /ATTACHMENT_TOTAL_MAX_BYTES = 20 \* 1024 \* 1024/);
  // Nama berkas yang dipratinjau sama dengan yang dibuat worker.
  // Pola nama CV di worker.
  assert.match(read("../../worker/src/lib/resumeFile.ts"), /`\$\{slug \? `CV-\$\{slug\}` : "CV"\}\.\$\{ext/);
  // Pola nama surat.
  assert.match(read("../../worker/src/lib/coverLetterFile.ts"), /name \? `\$\{name\}-Cover-Letter\.pdf` : "Cover-Letter\.pdf"/);
  // Akhiran nama transkrip dan portofolio.
  assert.match(read("../../worker/src/lib/profileDocuments.ts"), /suffix = kind === "transcript" \? "Transcript" : "Portfolio"/);
});
