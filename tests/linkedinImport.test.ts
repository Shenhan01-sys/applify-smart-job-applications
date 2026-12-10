// Tes unit untuk src/lib/linkedinImport.ts: impor profil dari PDF LinkedIn (validasi berkas, pembaca respons server, pemeriksa duplikat, rencana impor, pilihan pengguna, dan penulisan ke profil dengan batas penulisan bersamaan).
// Jenis tes: unit test murni tanpa jaringan atau database; penulis profil diganti objek palsu (`fakeWriter`) yang merekam panggilan serta konkurensi, dan seluruh data profil memakai tokoh/perusahaan sintetis fiktif.
// Jalankan: `node --test tests/linkedinImport.test.ts`. Konsep pengujian: `node:test` menjalankan tiap kasus secara terisolasi, `node:assert/strict` membandingkan nilai/struktur secara ketat, dan mock `fakeWriter` memverifikasi urutan CRUD serta batas konkurensi `async/await`.
// Perbandingan Laravel (Applify tidak memakai PHP): setara unit test PHPUnit/Pest pada service impor PDF dengan repository tiruan (mock/spy) serta uji pembatas konkurensi penulisan (seperti Concurrency/Pool).
import { test } from "node:test"; // runner tes bawaan Node.js (mirip fungsi test() di Pest; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul asersi ketat (setara assertSame/assertEquals di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import {
  EMPTY_EXISTING, // konstanta profil eksisting kosong sebagai baseline akun baru
  LINKEDIN_PDF_HINT, // teks petunjuk jalur unduh PDF resmi dari halaman LinkedIn
  LINKEDIN_PDF_MAX_BYTES, // batas ukuran berkas PDF LinkedIn (5 MB)
  addedTotal, // penjumlah total butir yang berhasil ditulis dari hasil commit impor
  applyImport, // eksekutor penulisan impor berurutan (profil lalu pengalaman, pendidikan, sertifikasi, skill)
  applyProfilePatch, // penggabung patch profil yang hanya mengisi kolom kosong tanpa menimpa data lama
  buildImportPlan, // penyusun rencana impor dengan status new/duplicate/invalid per butir
  countSelected, // penghitung jumlah butir valid yang sedang dicentang pengguna
  defaultSelection, // pembuat pilihan centang bawaan (semua butir berstatus new)
  describeLinkedInImportError, // penerjemah kode galat server/jaringan menjadi kalimat Indonesia
  aiCvConsentHeaders, // pembangun header HTTP persetujuan AI (`x-ai-consent`)
  emptyCommit, // objek hasil commit kosong sebagai nilai awal
  experienceKey, // pembuat kunci normalisasi pengalaman (perusahaan + posisi) untuk deteksi duplikat
  hasPdfMagic, // pemeriksa header teks `%PDF-` di awal berkas
  normKey, // normalisasi teks (huruf kecil, hapus aksen/tanda baca, pertahankan C++/C#)
  parseImportPreview, // parser defensif respons JSON server menjadi struktur pratinjau tervalidasi
  runLimited, // utilitas konkurensi async dengan batas tugas paralel maksimum dan penangkap error per item
  selectionFromPlan, // penyaring rencana impor berdasarkan himpunan kunci yang dipilih pengguna
  selectionSize, // penghitung total butir siap tulis pada objek pilihan
  setSectionSelection, // pemilih/pengosong centang seluruh butir valid dalam satu seksi
  skillKey, // pembuat kunci normalisasi skill untuk deteksi duplikat
  summarizeCommit, // peringkas hasil commit menjadi status success/partial/failed dan pesan UI
  toggleItem, // pembalik status centang satu butir (mengabaikan butir duplikat/invalid)
  validateAchievement, // validator baris penghargaan
  validateCertification, // validator baris sertifikasi (nama wajib, batas panjang)
  validateLinkedInPdfFile, // validator metadata berkas PDF sebelum diunggah
  type ExistingProfile, // tipe data profil yang sudah tersimpan di akun pengguna
  type ImportPreview, // tipe data hasil pratinjau ekstraksi PDF dari backend
  type ImportWriter, // kontrak antarmuka operasi CRUD penulisan profil (diimplementasi nyata oleh Supabase dan dipalsukan di tes)
} from "../src/lib/linkedinImport.ts"; // modul logika murni impor PDF LinkedIn
import { ApiError } from "../src/lib/apiErrors.ts"; // kelas galat HTTP API yang membawa status, body JSON, dan Retry-After

// Data di bawah ini SINTETIS: tokoh dan perusahaan fiktif.
// Fixture pratinjau dan profil eksisting dibuat di memori agar tes berjalan cepat, deterministik, dan tidak menyentuh Supabase maupun API AI.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu acuan tetap agar validasi tanggal masa depan selalu konsisten

// Pembantu fixture: menghasilkan pratinjau impor sintetis lengkap yang bisa ditimpa sebagian lewat parameter `over`.
const basePreview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  profile: { full_name: "Rina Kusuma Wardhani", current_title: "Senior Data Analyst", location: "Yogyakarta, Indonesia", linkedin_url: "https://www.linkedin.com/in/rina-kusuma-sintetis" }, // profil dasar sintetis
  experiences: [ // dua pengalaman kerja sintetis (satu masih aktif, satu magang dengan catatan)
    { company_name: "Biru Langit Labs", role_title: "Senior Data Analyst", employment_type: "full-time", location_type: "on-site", start_date: "2022-01-01", end_date: null, is_current: true, description: "Memimpin tim analis.", notes: [] }, // pengalaman aktif saat ini
    { company_name: "Studio Kopi Hitam", role_title: "Data Intern", employment_type: "internship", location_type: "remote", start_date: "2018-06-01", end_date: "2018-08-01", is_current: false, description: null, notes: ["Bulan selesai tidak tercantum di PDF, diisi Desember."] }, // pengalaman magang dengan catatan parser
  ],
  education: [{ institution: "Universitas Fiktif Nusantara", degree: "Bachelor of Engineering - BE", field_of_study: "Information Systems", start_year: 2014, end_year: 2018, is_current: false, notes: [] }], // satu riwayat pendidikan sintetis
  certifications: [{ name: "AWS Certified Cloud Practitioner", issuer: "" }], // satu sertifikasi sintetis tanpa penerbit
  achievements: [], // daftar penghargaan kosong secara bawaan
  skills: [ // dua skill sintetis (teknis dan bahasa)
    { name: "Python", category: "technical", proficiency_level: 3 }, // skill teknis contoh
    { name: "English", category: "language", proficiency_level: 4 }, // skill bahasa contoh
  ],
  meta: { method: "ai", model: "test", pages: 2, truncated: false, dropped: 0 }, // metadata metode ekstraksi PDF
  warnings: [], // tidak ada peringatan ekstraksi secara bawaan
  ...over, // timpa field tertentu sesuai skenario tiap tes
});

// Pembantu fixture: menyusun data profil yang sudah tersimpan di akun dari dasar kosong lalu menimpa bagian yang diuji.
const existing = (over: Partial<ExistingProfile> = {}): ExistingProfile => ({ ...EMPTY_EXISTING, ...over });

// ---------------------------------------------------------------------------------------------
// berkas dan galat
// ---------------------------------------------------------------------------------------------

// Menjamin: berkas PDF sah (termasuk batas tepat 5 MB atau MIME kosong berekstensi `.pdf`) diterima, sedangkan berkas kosong, Word, gambar, atau di atas 5 MB ditolak dengan alasan bahasa Indonesia, dan `hasPdfMagic` membedakan header `%PDF-` dari ZIP/kosong.
// Kenapa penting: mencegah pengiriman berkas rusak atau bukan PDF ke endpoint AI/OCR backend yang memboroskan kuota dan menyebabkan galat tidak ramah.
// Input: objek metadata berkas sintetis berbagai tipe/ukuran serta string byte awal `%PDF-`, `PK\u0003\u0004`, dan string kosong.
// Harapan: berkas PDF valid mengembalikan `{ ok: true }`, berkas tidak valid ditolak dengan alasan spesifik, dan hanya header `%PDF-` yang bernilai `true`.
test("validateLinkedInPdfFile: PDF sah diterima; kosong, bukan PDF, dan lebih dari 5 MB ditolak dengan alasan", () => {
  assert.deepEqual(validateLinkedInPdfFile({ name: "Profile.pdf", size: 120_000, type: "application/pdf" }), { ok: true }); // memastikan berkas PDF normal dengan MIME resmi diterima
  assert.deepEqual(validateLinkedInPdfFile({ name: "Profile.PDF", size: 1, type: "" }), { ok: true }, "MIME kosong tetapi nama .pdf"); // memastikan PDF tetap lolos bila browser tidak mengisi MIME tetapi ekstensinya .pdf
  assert.deepEqual(validateLinkedInPdfFile({ name: "x.pdf", size: LINKEDIN_PDF_MAX_BYTES, type: "application/pdf" }), { ok: true }, "tepat 5 MB"); // memastikan ukuran tepat di batas 5 MB masih diterima
  const reason = (f: { name: string; size: number; type: string }) => { // helper singkat untuk mengekstrak teks alasan penolakan
    const r = validateLinkedInPdfFile(f); // jalankan validasi berkas
    return r.ok ? "ok" : r.reason; // kembalikan "ok" atau pesan alasan error
  };
  assert.match(reason({ name: "a.pdf", size: 0, type: "application/pdf" }), /kosong/); // memastikan berkas 0 byte ditolak dengan alasan berkas kosong
  assert.match(reason({ name: "a.docx", size: 10, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), /harus PDF/); // memastikan berkas Word ditolak dengan pesan harus PDF
  assert.match(reason({ name: "a.png", size: 10, type: "image/png" }), /harus PDF/); // memastikan berkas gambar PNG ditolak pada jalur impor PDF
  assert.match(reason({ name: "a.pdf", size: LINKEDIN_PDF_MAX_BYTES + 1, type: "application/pdf" }), /5 MB/); // memastikan berkas melewati 5 MB ditolak dengan menyebut batas 5 MB
  assert.equal(hasPdfMagic("%PDF-"), true); // memastikan tanda tangan awal resmi PDF dikenali
  assert.equal(hasPdfMagic("PK\u0003\u0004"), false); // memastikan berkas ZIP/DOCX yang disamarkan sebagai .pdf ditolak
  assert.equal(hasPdfMagic(""), false); // memastikan string kosong tidak lolos pemeriksaan magic header PDF
});

// Menjamin: setiap kode galat API impor PDF (termasuk batas laju, persetujuan AI, PDF terkunci, autentikasi, timeout, dan jaringan putus) diterjemahkan ke kalimat Indonesia yang jelas dan bebas tanda em dash.
// Kenapa penting: mencegah pesan galat mentah bahasa Inggris atau JSON kode teknis muncul di antarmuka pengguna ketika proses ekstraksi AI/PDF gagal.
// Input: berbagai `ApiError` dengan status HTTP 400/401/413/422/429/500/503/0, `TypeError("Failed to fetch")`, `TimeoutError`, dan `Error` umum.
// Harapan: tiap galat menghasilkan pesan Indonesia yang dapat ditindaklanjuti pengguna dan tidak satupun memuat karakter em dash (`—`).
test("describeLinkedInImportError: tiap kode server menjadi kalimat Indonesia yang bisa ditindaklanjuti", () => {
  const err = (status: number, body: object, retry?: number) => new ApiError(status, JSON.stringify(body), retry); // pembantu: buat instance ApiError dengan status, body JSON, dan Retry-After opsional
  const msg = (e: unknown) => describeLinkedInImportError(e); // pembantu: ubah objek galat menjadi teks untuk UI
  assert.match(msg(err(400, { code: "not_pdf" })), /bukan PDF/); // memastikan kode not_pdf memberi tahu bahwa berkas bukan PDF
  assert.match(msg(err(400, { code: "ai_consent_required" })), /Centang persetujuan/); // memastikan kode kurang persetujuan AI menyuruh pengguna mencentang kotak consent
  assert.match(msg(err(413, { code: "file_too_large" })), /5 MB/); // memastikan status 413 menyebut batas ukuran 5 MB
  assert.match(msg(err(422, { code: "pdf_no_text" })), /hasil pindai/); // memastikan PDF tanpa lapisan teks dijelaskan sebagai kemungkinan hasil pindai
  assert.match(msg(err(422, { code: "pdf_unreadable" })), /dikunci kata sandi/); // memastikan PDF tak terbaca memberi petunjuk kemungkinan terkunci kata sandi
  assert.match(msg(err(422, { code: "nothing_found" })), /Tidak ada data profil/); // memastikan ekstraksi kosong memberi tahu tidak ada data profil ditemukan
  assert.match(msg(err(429, { code: "rate_limited", retryAfterSec: 40 })), /Terlalu banyak impor.*40 detik/); // memastikan batas laju di bawah 1 menit menampilkan sisa tunggu dalam detik
  assert.match(msg(err(429, { code: "rate_limited", retryAfterSec: 600 })), /10 menit/); // memastikan batas laju ratusan detik dibulatkan rapi ke satuan menit
  assert.match(msg(err(503, { code: "rate_limit_check_failed" })), /Batas impor tidak dapat diperiksa/); // memastikan kegagalan cek kuota di server diterjemahkan jelas
  assert.match(msg(err(401, { error: "Invalid token" })), /Masuk lagi/); // memastikan sesi kedaluwarsa (401) mengarahkan pengguna untuk login ulang
  assert.match(msg(err(500, { error: "x" })), /Server sedang bermasalah/); // memastikan error server 500 menampilkan pesan gangguan server yang sopan
  assert.match(msg(new TypeError("Failed to fetch")), /tidak dapat dihubungi/, "fetch gagal karena jaringan"); // memastikan kegagalan fetch browser dijelaskan sebagai masalah koneksi server
  assert.match(msg(new Error("sesuatu yang aneh")), /PDF belum bisa diimpor/, "galat tak dikenal memakai kalimat bawaan"); // memastikan galat tak terduga memakai kalimat fallback aman
  assert.match(msg(Object.assign(new Error("t"), { name: "TimeoutError" })), /terlalu lama/); // memastikan timeout jaringan/AI memberi tahu proses terlalu lama
  assert.match(msg(new ApiError(0, "Failed to fetch")), /tidak dapat dihubungi/); // memastikan ApiError berstatus 0 diperlakukan sama seperti gagal koneksi
  // pesan tidak pernah memuat em dash dan selalu berbahasa Indonesia
  for (const code of ["not_pdf", "empty_file", "file_too_large", "pdf_unreadable", "pdf_too_long", "pdf_no_text", "nothing_found", "rate_limited", "rate_limit_check_failed", "bad_response"]) { // periksa semua kode galat baku
    assert.doesNotMatch(msg(err(422, { code })), /—/, code); // memastikan salinan UI konsisten tanpa em dash
  }
});

// Menjamin: header persetujuan pemrosesan AI (`x-ai-consent: "true"`) hanya dikirim ketika pengguna secara eksplisit menyetujui.
// Kenapa penting: mematuhi privasi pengguna agar berkas CV/PDF tidak diproses AI di backend tanpa persetujuan sadar.
// Input: nilai boolean `false` dan `true` ke `aiCvConsentHeaders`.
// Harapan: `false` menghasilkan objek header kosong `{}`; `true` menghasilkan `{ "x-ai-consent": "true" }`.
test("header consent AI CV hanya disertakan setelah persetujuan eksplisit", () => {
  assert.deepEqual(aiCvConsentHeaders(false), {}); // memastikan tanpa persetujuan tidak ada header x-ai-consent yang terkirim
  assert.deepEqual(aiCvConsentHeaders(true), { "x-ai-consent": "true" }); // memastikan persetujuan eksplisit menyertakan header x-ai-consent bernilai "true"
});

// Menjamin: teks petunjuk pengambilan PDF LinkedIn menyebut jalur menu resmi dalam bahasa Indonesia dan Inggris (`Lainnya (More)` lalu `Simpan ke PDF (Save to PDF)`).
// Kenapa penting: membantu pengguna yang memakai antarmuka LinkedIn berbahasa Indonesia maupun Inggris menemukan tombol ekspor PDF dengan cepat.
// Input: konstanta string `LINKEDIN_PDF_HINT`.
// Harapan: memuat frasa `Lainnya (More)` dan `Simpan ke PDF (Save to PDF)`.
test("LINKEDIN_PDF_HINT menyebut jalur LinkedIn: Lainnya (More) lalu Simpan ke PDF (Save to PDF)", () => {
  assert.match(LINKEDIN_PDF_HINT, /Lainnya \(More\)/); // memastikan nama menu pertama dwibahasa tercantum di petunjuk
  assert.match(LINKEDIN_PDF_HINT, /Simpan ke PDF \(Save to PDF\)/); // memastikan langkah unduh PDF dwibahasa tercantum di petunjuk
});

// ---------------------------------------------------------------------------------------------
// respons server
// ---------------------------------------------------------------------------------------------

// Menjamin: parser respons impor membaca struktur sah (termasuk agregasi jumlah item `dropped` dan filter `warnings`), membuang item rusak satu per satu sambil mempertahankan item valid dengan nilai bawaan, serta mengembalikan `null` untuk bentuk payload asing.
// Kenapa penting: respons AI atau API bisa sebagian cacat; parsing defensif mencegah seluruh halaman Profil crash hanya karena satu item pengalaman atau skill kurang lengkap.
// Input: respons sah dengan `meta.dropped` berbentuk objek, respons berantakan berisi item null/string/kolom hilang, dan 8 payload bentuk asing.
// Harapan: respons sah terpetakan utuh, respons berantakan hanya menyisakan butir valid dengan nilai bawaan, dan seluruh bentuk asing mengembalikan `null`.
test("parseImportPreview: respons sah dibaca; item cacat dibuang satu per satu; bentuk asing menghasilkan null", () => {
  const ok = parseImportPreview({ success: true, preview: { ...basePreview(), meta: { method: "rules", model: null, pages: 3, truncated: true, dropped: { experiences: 1, education: 0, certifications: 2, skills: 0 } }, warnings: ["peringatan", 42] } }); // fixture respons server sah memakai metode aturan dengan rincian item dropped dan peringatan campuran
  assert.ok(ok); // memastikan respons valid berhasil diurai (tidak null)
  assert.equal(ok!.meta.method, "rules"); // memastikan metode ekstraksi fallback "rules" terbaca akurat
  assert.equal(ok!.meta.dropped, 3); // memastikan objek dropped per seksi (1 + 0 + 2 + 0) dijumlahkan menjadi total 3
  assert.equal(ok!.meta.truncated, true); // memastikan penanda teks terpotong dipertahankan untuk info pengguna
  assert.deepEqual(ok!.warnings, ["peringatan"]); // memastikan hanya peringatan bertipe string yang lolos (angka 42 dibuang)
  assert.equal(ok!.experiences.length, 2); // memastikan kedua pengalaman sah tetap masuk pratinjau

  const messy = parseImportPreview({ // fixture respons sebagian cacat untuk menguji toleransi parser per item
    success: true, // pembungkus sukses
    preview: { // isi pratinjau dengan campuran data rusak dan data valid
      profile: null, // profil null harus dinormalisasi menjadi kolom-kolom null
      experiences: [null, "x", { company_name: "A" }, { company_name: "A", role_title: "B", start_date: "2020-01-01" }], // hanya elemen terakhir yang punya company, role, dan start_date
      education: [{ institution: "S", degree: "D", start_year: "2020" }, { institution: "S", degree: "D", start_year: 2020 }], // tahun string ditolak, tahun angka diterima
      certifications: [{ issuer: "x" }, { name: "Sertifikat" }], // sertifikasi tanpa nama dibuang, yang punya nama diterima
      skills: [{ name: "" }, { name: "Go" }, "Rust"], // skill kosong dan string mentah dibuang, objek bernama "Go" diterima
    },
  });
  assert.equal(messy!.experiences.length, 1); // memastikan 3 pengalaman cacat dibuang dan 1 pengalaman sah bertahan
  assert.equal(messy!.experiences[0].employment_type, "full-time", "nilai bawaan bila server tidak mengirim"); // memastikan kolom opsional yang kosong diberi nilai bawaan full-time
  assert.equal(messy!.education.length, 1); // memastikan hanya pendidikan dengan start_year bertipe angka yang dipertahankan
  assert.deepEqual(messy!.certifications, [{ name: "Sertifikat", issuer: "" }]); // memastikan sertifikasi tanpa nama dibuang dan issuer kosong distandarkan ke ""
  assert.deepEqual(messy!.skills.map((s) => s.name), ["Go"]); // memastikan hanya objek skill bernama non-kosong yang lolos
  assert.deepEqual(messy!.profile, { full_name: null, current_title: null, location: null, linkedin_url: null }); // memastikan profil null diubah menjadi objek kolom-kolom null yang aman dirender

  for (const bad of [null, undefined, "teks", 42, {}, { success: false, preview: {} }, { success: true }, { success: true, preview: [] }]) assert.equal(parseImportPreview(bad), null); // memastikan setiap payload berstruktur asing ditolak bersih dengan null
});

// ---------------------------------------------------------------------------------------------
// duplikat
// ---------------------------------------------------------------------------------------------

// Menjamin: kunci normalisasi duplikat mengabaikan perbedaan huruf besar, aksen diakritik, spasi ganda, dan tanda baca umum, namun tetap membedakan simbol bahasa pemrograman penting seperti `C++` dan `C#`.
// Kenapa penting: mencegah skill atau pengalaman yang sama tersimpan ganda karena beda huruf besar/tanda baca, sekaligus mencegah `C++` dan `C#` keliru dianggap identik.
// Input: pasangan string nama perusahaan, kata beraksen, posisi kerja, dan skill (`C++` vs `C#`, spasi berlebih).
// Harapan: variasi ejaan/aksen menghasilkan kunci sama persis, sementara `C++` dan `C#` selalu menghasilkan kunci berbeda.
test("kunci perbandingan: huruf besar, aksen, dan tanda baca diabaikan; C++ dan C# tetap berbeda", () => {
  assert.equal(normKey("PT. Biru  Langit-Labs"), normKey("pt biru langit labs")); // memastikan titik, tanda hubung, spasi ganda, dan huruf kapital disamakan
  assert.equal(normKey("Café Étoile"), normKey("cafe etoile")); // memastikan huruf beraksen disetarakan ke huruf Latin polos
  assert.notEqual(normKey("C++ Developer"), normKey("C# Developer")); // memastikan simbol ++ dan # tidak ikut dihapus agar C++ dan C# tetap terpisah
  assert.equal(experienceKey("Biru Langit Labs", "Senior Data Analyst"), experienceKey("biru langit labs.", "SENIOR DATA ANALYST")); // memastikan kunci pengalaman kebal perbedaan kapitalisasi dan titik
  assert.equal(skillKey("  Data   Analysis "), skillKey("data analysis")); // memastikan spasi depan/belakang/ganda pada nama skill dirapikan
  assert.notEqual(skillKey("C++"), skillKey("C#")); // memastikan skill C++ tidak dianggap duplikat dari C#
});

// Menjamin: pengalaman kerja dianggap duplikat bila perusahaan dan posisi sama (tanpa peduli huruf besar), tetapi posisi berbeda di perusahaan yang sama tetap berstatus baru.
// Kenapa penting: pengguna sering naik jabatan atau punya dua peran di satu perusahaan; deteksi duplikat tidak boleh menolak peran baru tersebut, namun tetap memblokir peran yang sudah ada.
// Input: `basePreview()` dengan dua pengalaman dan profil eksisting yang sudah punya posisi Senior Data Analyst di Biru Langit Labs serta Barista di Studio Kopi Hitam.
// Harapan: pengalaman pertama berstatus `"duplicate"` (alasan menyebut sudah ada, `row: null`) dan pengalaman kedua berstatus `"new"`.
test("duplikat pengalaman: perusahaan dan posisi sama (tanpa peduli huruf) = Sudah ada, tidak ikut ditulis", () => {
  const plan = buildImportPlan( // susun rencana impor dengan membandingkan pratinjau terhadap pengalaman eksisting
    basePreview(), // dua pengalaman dari PDF
    existing({ experiences: [{ company_name: "biru langit labs", role_title: "SENIOR DATA ANALYST" }, { company_name: "Studio Kopi Hitam", role_title: "Barista" }] }), // satu cocok penuh, satu beda posisi di perusahaan sama
    NOW, // waktu acuan validasi tanggal
  );
  assert.deepEqual(plan.experiences.map((e) => e.status), ["duplicate", "new"], "posisi berbeda di perusahaan yang sama bukan duplikat"); // memastikan pengalaman identik ditandai duplikat sementara peran berbeda tetap baru
  assert.match(plan.experiences[0].reason, /sudah ada/i); // memastikan alasan penolakan duplikat jelas bagi pengguna
  assert.equal(plan.experiences[0].row, null); // memastikan butir duplikat tidak membawa payload baris tulis agar tidak pernah tersimpan ganda
});

// Menjamin: deteksi duplikat pendidikan mencocokkan kombinasi institusi dan jenjang (tanpa peka huruf), sehingga jenjang lain di kampus yang sama (misal S1 lalu S2) tetap dianggap baru.
// Kenapa penting: mencegah alumni yang melanjutkan S2 di universitas yang sama gagal mengimpor riwayat pendidikan barunya.
// Input: pratinjau S1 di Universitas Fiktif Nusantara dibandingkan dengan profil eksisting berjenjang sama (huruf kecil) vs berjenjang `Master`.
// Harapan: jenjang sama berstatus `"duplicate"`, jenjang berbeda berstatus `"new"`.
test("duplikat pendidikan: institusi dan jenjang sama; jenjang lain di institusi sama tetap baru", () => {
  const dup = buildImportPlan(basePreview(), existing({ education: [{ institution: "Universitas Fiktif Nusantara", degree: "bachelor of engineering - be" }] }), NOW); // skenario institusi dan jenjang identik
  assert.equal(dup.education[0].status, "duplicate"); // memastikan pendidikan identik ditandai duplikat
  const other = buildImportPlan(basePreview(), existing({ education: [{ institution: "Universitas Fiktif Nusantara", degree: "Master" }] }), NOW); // skenario institusi sama tetapi jenjang berbeda
  assert.equal(other.education[0].status, "new"); // memastikan jenjang lain di institusi yang sama tetap bisa diimpor sebagai baru
});

// Menjamin: duplikat skill terdeteksi baik terhadap skill yang sudah ada di akun maupun duplikat internal dalam PDF yang sama, `C++` dan `C#` tetap keduanya baru, dan sertifikasi identik ditandai duplikat.
// Kenapa penting: mencegah daftar skill/sertifikasi menjadi penuh entri kembar saat PDF memuat kata kunci yang sama berulang kali.
// Input: pratinjau berisi `PYTHON`, `Go`, `go`, `C++`, `C#` dibandingkan dengan akun yang sudah memiliki `python` dan sertifikasi AWS yang sama.
// Harapan: status skill berturut-turut `["duplicate", "new", "duplicate", "new", "new"]`, dan sertifikasi pertama berstatus `"duplicate"`.
test("duplikat skill: nama sama tanpa peduli huruf besar; juga duplikat di dalam PDF dan sertifikasi sama", () => {
  const plan = buildImportPlan( // susun rencana impor untuk menguji duplikasi lintas akun dan intra-PDF
    basePreview({ skills: [{ name: "PYTHON", category: "technical", proficiency_level: 3 }, { name: "Go", category: "technical", proficiency_level: 3 }, { name: "go", category: "technical", proficiency_level: 3 }, { name: "C++", category: "technical", proficiency_level: 3 }, { name: "C#", category: "technical", proficiency_level: 3 }] }), // PYTHON sudah di akun, "go" kembar di PDF, C++ dan C# unik
    existing({ skills: [{ name: "python" }], certifications: [{ name: "aws certified cloud practitioner" }] }), // profil eksisting sudah punya python dan sertifikasi AWS
    NOW, // waktu acuan validasi
  );
  assert.deepEqual(plan.skills.map((s) => s.status), ["duplicate", "new", "duplicate", "new", "new"]); // memastikan duplikat akun maupun duplikat dalam PDF disaring sementara C++ dan C# tetap baru
  assert.equal(plan.certifications[0].status, "duplicate"); // memastikan sertifikasi yang sama persis ditandai duplikat
});

// Menjamin: pada profil dasar, kolom yang sudah terisi di akun ditandai duplikat agar tidak tertimpa, kolom kosong ditandai baru, nilai `null` disembunyikan, dan URL LinkedIn tanpa skema `http(s)` ditandai tidak valid.
// Kenapa penting: menjaga agar impor PDF melengkapi profil secara aman tanpa merusak data nama yang sudah disunting pengguna atau memasukkan URL rusak.
// Input: profil pratinjau dengan `full_name`, `current_title`, `location: null`, dan `linkedin_url: "linkedin-tanpa-skema"` terhadap akun yang sudah mengisi `full_name`.
// Harapan: `full_name` duplikat, `current_title` baru beserta baris tulisnya, `location` tidak muncul di rencana, dan `linkedin_url` berstatus `"invalid"` dengan alasan menyebut `http`.
test("profil dasar: kolom yang sudah terisi tidak ditimpa (Sudah ada); yang kosong boleh diisi; URL tidak sah ditolak", () => {
  const plan = buildImportPlan( // susun rencana impor profil dasar terhadap profil akun eksisting
    basePreview({ profile: { full_name: "Rina K", current_title: "Analis", location: null, linkedin_url: "linkedin-tanpa-skema" } }), // kombinasi kolom sudah ada, baru, null, dan URL cacat
    existing({ basic: { full_name: "Nama Yang Sudah Ada", current_title: "", location: "" } }), // akun sudah punya full_name, kolom lain kosong
    NOW, // waktu acuan
  );
  const by = Object.fromEntries(plan.basic.map((b) => [b.key, b])); // indeks butir profil dasar berdasarkan kuncinya agar mudah diperiksa
  assert.equal(by["basic:full_name"].status, "duplicate"); // memastikan kolom yang sudah terisi di akun tidak akan ditimpa
  assert.equal(by["basic:current_title"].status, "new"); // memastikan kolom jabatan yang masih kosong diizinkan untuk diisi
  assert.deepEqual(by["basic:current_title"].row, { field: "current_title", value: "Analis" }); // memastikan baris tulis jabatan membawa nama kolom dan nilai yang tepat
  assert.equal(by["basic:location"], undefined, "nilai null tidak ditampilkan"); // memastikan bidang bernilai null dari PDF tidak memunculkan baris kosong di dialog
  assert.equal(by["basic:linkedin_url"].status, "invalid"); // memastikan URL LinkedIn tanpa protokol http/https ditandai tidak valid
  assert.match(by["basic:linkedin_url"].reason, /http/); // memastikan pesan alasan penolakan URL menjelaskan kebutuhan awalan http/https
});

// ---------------------------------------------------------------------------------------------
// pratinjau -> baris yang ditulis
// ---------------------------------------------------------------------------------------------

// Menjamin: pemetaan pratinjau impor ke baris tulis menghasilkan struktur kolom, format tanggal, catatan, dan nilai bawaan yang seragam dengan editor Profil (`profileService`).
// Kenapa penting: menjamin baris yang disimpan dari jalur impor PDF sepenuhnya kompatibel dengan skema tabel database Supabase dan tampilan editor Profil.
// Input: `basePreview()` lengkap pada akun kosong (`EMPTY_EXISTING`) dengan semua butir bawaan dicentang.
// Harapan: `profilePatch`, `experiences`, `education`, `certifications`, `skills`, dan `selectionSize` cocok persis dengan kontrak kolom database.
test("pemetaan pratinjau ke baris: kolom, format tanggal, dan nilai bawaan sama dengan editor Profil", () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW); // bangun rencana impor untuk akun kosong
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // konversi seluruh pilihan bawaan menjadi payload siap tulis
  assert.deepEqual(sel.profilePatch, { // memastikan patch profil dasar menyalin 4 kolom terisi dengan tepat
    full_name: "Rina Kusuma Wardhani", // nama lengkap
    current_title: "Senior Data Analyst", // jabatan terkini
    location: "Yogyakarta, Indonesia", // lokasi domisili
    linkedin_url: "https://www.linkedin.com/in/rina-kusuma-sintetis", // tautan LinkedIn sah
  });
  assert.deepEqual(sel.experiences[0], { // memastikan pengalaman aktif pertama terpetakan dengan nilai bawaan array kosong untuk achievements & skills_used
    company_name: "Biru Langit Labs", // nama perusahaan
    role_title: "Senior Data Analyst", // jabatan
    employment_type: "full-time", // jenis pekerjaan
    location_type: "on-site", // tipe lokasi kerja
    start_date: "2022-01-01", // tanggal mulai format ISO
    end_date: null, // masih bekerja: tanggal selesai null
    is_current: true, // penanda pekerjaan saat ini
    description: "Memimpin tim analis.", // deskripsi peran
    achievements: [], // bawaan array kosong sesuai editor Profil
    skills_used: [], // bawaan array kosong sesuai editor Profil
  });
  assert.deepEqual(sel.experiences[1], { // memastikan pengalaman kedua juga membawa catatan pengisian bulan selesai di kolom notes
    company_name: "Studio Kopi Hitam", // perusahaan kedua
    role_title: "Data Intern", // peran magang
    employment_type: "internship", // jenis magang
    location_type: "remote", // kerja jarak jauh
    start_date: "2018-06-01", // tanggal mulai
    end_date: "2018-08-01", // tanggal selesai
    is_current: false, // sudah selesai
    description: null, // tanpa deskripsi
    achievements: [], // bawaan array kosong
    skills_used: [], // bawaan array kosong
    notes: "Bulan selesai tidak tercantum di PDF, diisi Desember.", // catatan hasil ekstraksi ikut diteruskan ke kolom notes
  });
  assert.deepEqual(sel.education[0], { // memastikan baris pendidikan melengkapi kolom opsional gpa/max_gpa/description dengan null
    institution: "Universitas Fiktif Nusantara", // nama institusi
    degree: "Bachelor of Engineering - BE", // gelar
    field_of_study: "Information Systems", // bidang studi
    start_year: 2014, // tahun mulai
    end_year: 2018, // tahun lulus
    is_current: false, // sudah lulus
    gpa: null, // IPK bawaan null
    max_gpa: null, // skala IPK bawaan null
    description: null, // deskripsi bawaan null
  });
  assert.deepEqual(sel.certifications, [{ name: "AWS Certified Cloud Practitioner", issuer: "", is_verified: false }]); // memastikan sertifikasi baru diberi is_verified: false secara bawaan
  assert.deepEqual(sel.skills, [ // memastikan skill baru ditandai bersumber dari "linkedin_pdf" dan is_verified: false
    { name: "Python", category: "technical", proficiency_level: 3, years_experience: null, is_verified: false, source: "linkedin_pdf" }, // skill teknis
    { name: "English", category: "language", proficiency_level: 4, years_experience: null, is_verified: false, source: "linkedin_pdf" }, // skill bahasa
  ]);
  assert.equal(selectionSize(sel), 4 + 2 + 1 + 1 + 2); // memastikan total hitungan butir terpilih tepat 10 (4 profil + 2 pengalaman + 1 pendidikan + 1 sertifikasi + 2 skill)
});

// Menjamin: butir yang melanggar aturan validasi editor Profil (tanggal masa depan, selesai sebelum mulai, tipe pekerjaan tidak dikenal, tahun terlalu tua/terbalik, nama sertifikasi >200 karakter) ditandai `invalid` dan tidak pernah ikut ditulis walaupun kuncinya dipaksa masuk ke pilihan.
// Kenapa penting: menjaga integritas data database agar hasil ekstraksi PDF yang salah tanggal atau terlalu panjang tidak menyebabkan error constraint Supabase saat simpan.
// Input: pratinjau berisi 3 pengalaman cacat, 2 pendidikan cacat, dan 1 sertifikasi 201 karakter, lalu semua kunci dipaksa masuk ke `Set` pilihan.
// Harapan: seluruh butir cacat berstatus `"invalid"` dengan alasan spesifik, dan `selectionFromPlan` tetap menghasilkan 0 baris tulis untuk ketiga seksi itu.
test("item yang tidak lolos validator editor ditandai tidak valid dan tidak pernah ditulis (tanggal masa depan, selesai sebelum mulai, tahun salah)", () => {
  const bad = basePreview({ // fixture pratinjau berisi beragam pelanggaran aturan validator editor
    experiences: [ // tiga pengalaman dengan pelanggaran berbeda
      { company_name: "A", role_title: "B", employment_type: "full-time", location_type: "on-site", start_date: "2027-01-01", end_date: null, is_current: true, description: null, notes: [] }, // tanggal mulai di masa depan (> NOW 2026)
      { company_name: "C", role_title: "D", employment_type: "full-time", location_type: "on-site", start_date: "2020-05-01", end_date: "2019-01-01", is_current: false, description: null, notes: [] }, // tanggal selesai sebelum tanggal mulai
      { company_name: "E", role_title: "F", employment_type: "tak-dikenal", location_type: "on-site", start_date: "2020-05-01", end_date: "2021-01-01", is_current: false, description: null, notes: [] }, // nilai employment_type di luar enum yang diizinkan
    ],
    education: [ // dua pendidikan dengan tahun tidak wajar
      { institution: "S", degree: "D", field_of_study: null, start_year: 1900, end_year: 1904, is_current: false, notes: [] }, // tahun mulai di luar batas bawah wajar
      { institution: "S2", degree: "D", field_of_study: null, start_year: 2020, end_year: 2010, is_current: false, notes: [] }, // tahun lulus lebih kecil daripada tahun mulai
    ],
    certifications: [{ name: "x".repeat(201), issuer: "" }], // nama sertifikasi melewati batas 200 karakter
  });
  const plan = buildImportPlan(bad, EMPTY_EXISTING, NOW); // evaluasi seluruh butir cacat terhadap validator
  assert.deepEqual(plan.experiences.map((e) => e.status), ["invalid", "invalid", "invalid"]); // memastikan ketiga pengalaman tidak sah ditandai invalid
  assert.match(plan.experiences[0].reason, /masa depan/); // memastikan alasan pengalaman pertama menyebut tanggal masa depan
  assert.match(plan.experiences[1].reason, /sebelum tanggal mulai/); // memastikan alasan pengalaman kedua menyebut selesai sebelum mulai
  assert.deepEqual(plan.education.map((e) => e.status), ["invalid", "invalid"]); // memastikan kedua pendidikan bertahun salah ditandai invalid
  assert.deepEqual(plan.certifications.map((e) => e.status), ["invalid"]); // memastikan sertifikasi terlalu panjang ditandai invalid
  const everything = new Set(Object.values(plan).flatMap((items: any[]) => items.map((i) => i.key))); // paksa seluruh kunci (termasuk yang invalid) ke dalam Set pilihan
  const sel = selectionFromPlan(plan, everything); // bangun payload tulis dari pilihan paksa tersebut
  assert.equal(sel.experiences.length + sel.education.length + sel.certifications.length, 0, "walau kuncinya dipaksa masuk pilihan"); // memastikan filter pertahanan akhir tidak pernah meloloskan butir invalid untuk ditulis
});

// Menjamin: pengelolaan pilihan pengguna (`defaultSelection`, `toggleItem`, `setSectionSelection`, `countSelected`) hanya menyertakan butir baru yang dicentang dan kebal terhadap upaya mencentang butir duplikat.
// Kenapa penting: memberi pengguna kendali penuh untuk memilih sebagian item di dialog pratinjau sambil memastikan duplikat tidak bisa diselundupkan ke database.
// Input: rencana impor dengan satu skill duplikat (`python`), diikuti aksi hapus centang, paksa centang duplikat, dan pilih/kosongkan per seksi.
// Harapan: duplikat tidak tercentang secara bawaan maupun saat dipaksa, item yang dicabut tidak muncul di hasil pilihan, dan tombol pilih/kosongkan per seksi bekerja akurat.
test("pilihan pengguna: hanya item baru yang dicentang yang ikut; duplikat tidak bisa dicentang walau dipaksa", () => {
  const plan = buildImportPlan(basePreview(), existing({ skills: [{ name: "python" }] }), NOW); // rencana dengan skill:0 (Python) berstatus duplikat
  const all = defaultSelection(plan); // himpunan kunci terpilih bawaan
  assert.ok(!all.has("skill:0"), "skill duplikat tidak dicentang bawaan"); // memastikan skill duplikat tidak otomatis tercentang
  assert.ok(all.has("skill:1") && all.has("exp:0") && all.has("edu:0") && all.has("cert:0")); // memastikan seluruh butir baru di tiap seksi tercentang secara bawaan
  assert.equal(countSelected(plan, all), selectionSize(selectionFromPlan(plan, all))); // memastikan hitungan tombol konfirmasi selalu sinkron dengan jumlah baris yang benar-benar akan ditulis

  // hapus centang satu pengalaman dan satu skill
  let sel = toggleItem(plan, "exp:1", all); // matikan centang pengalaman kedua
  sel = toggleItem(plan, "skill:1", sel); // matikan centang skill kedua
  const picked = selectionFromPlan(plan, sel); // ekstrak baris siap tulis dari pilihan terbaru
  assert.deepEqual(picked.experiences.map((e) => e.role_title), ["Senior Data Analyst"]); // memastikan hanya pengalaman pertama yang ikut dipilih
  assert.deepEqual(picked.skills, []); // memastikan daftar skill terpilih kosong sesudah skill:1 dicabut
  // memaksa mencentang duplikat tidak berefek
  assert.equal(toggleItem(plan, "skill:0", sel).has("skill:0"), false); // memastikan toggleItem menolak mencentang kunci berstatus duplikat
  assert.deepEqual(selectionFromPlan(plan, new Set(["skill:0"])).skills, []); // memastikan selectionFromPlan tetap mengabaikan kunci duplikat walau disuntik langsung ke Set
  // pilih semua / kosongkan per seksi
  assert.equal(setSectionSelection(plan, "experiences", new Set(), true).size, 2); // memastikan tombol Pilih semua pada seksi pengalaman memilih kedua pengalaman valid
  assert.equal(setSectionSelection(plan, "experiences", all, false).has("exp:0"), false); // memastikan tombol Kosongkan pada seksi pengalaman mencabut exp:0
  assert.equal(selectionSize(selectionFromPlan(plan, new Set())), 0); // memastikan himpunan kosong menghasilkan 0 baris tulis
});

// Menjamin: batas maksimal 50 skill per akun ditegakkan saat menyusun rencana impor sehingga skill yang melampaui kapasitas ditandai `invalid` dengan alasan jelas.
// Kenapa penting: mencegah penulisan gagal di backend/database akibat melampaui kuota 50 skill profil.
// Input: akun eksisting sudah memiliki 49 skill dan pratinjau PDF membawa 3 skill baru (`A1`, `A2`, `A3`).
// Harapan: hanya skill pertama (`A1`) berstatus `"new"`, dua sisanya berstatus `"invalid"` dengan alasan menyebut `Maksimal 50`.
test("batas 50 skill: skill baru yang melewati batas ditandai tidak valid dengan alasan", () => {
  const have = Array.from({ length: 49 }, (_, i) => ({ name: `Skill lama ${i}` })); // buat 49 skill eksisting sintetis agar tersisa tepat 1 slot
  const plan = buildImportPlan( // susun rencana impor dengan 3 skill baru
    basePreview({ skills: ["A1", "A2", "A3"].map((name) => ({ name, category: "technical", proficiency_level: 3 })) }), // 3 kandidat skill baru
    existing({ skills: have }), // akun sudah punya 49 skill
    NOW, // waktu acuan
  );
  assert.deepEqual(plan.skills.map((s) => s.status), ["new", "invalid", "invalid"]); // memastikan hanya 1 skill masuk slot ke-50 dan 2 sisanya ditolak
  assert.match(plan.skills[1].reason, /Maksimal 50/); // memastikan pesan alasan menjelaskan batas maksimal 50 skill
});

// Menjamin: `applyProfilePatch` hanya mengisi kolom profil yang masih kosong/spasi dan mengembalikan objek baru tanpa memutasi state React sebelumnya.
// Kenapa penting: menjaga prinsip immutability state React dan mencegah data yang sudah diisi pengguna di formulir Profil tertimpa hasil impor.
// Input: objek profil lama berisi `full_name` dan `phone` terisi, `current_title` kosong, `location` berisi spasi; lalu ditambal dengan patch lengkap.
// Harapan: kolom kosong terisi dari patch, `full_name` & `phone` lama utuh, dan objek `prev` asli tidak berubah.
test("applyProfilePatch hanya mengisi kolom yang kosong", () => {
  const prev = { full_name: "Sudah Ada", current_title: "", location: "  ", linkedin_url: "", phone: "0812" }; // state profil sebelumnya sebelum patch diterapkan
  const next = applyProfilePatch(prev, { full_name: "Lain", current_title: "Analis", location: "Bandung", linkedin_url: "https://www.linkedin.com/in/x" }); // terapkan patch hasil impor PDF
  assert.deepEqual(next, { full_name: "Sudah Ada", current_title: "Analis", location: "Bandung", linkedin_url: "https://www.linkedin.com/in/x", phone: "0812" }); // memastikan hanya kolom kosong/whitespace yang diisi dan kolom lama dipertahankan
  assert.equal(prev.current_title, "", "objek asal tidak diubah"); // memastikan fungsi bersifat murni (immutable) tanpa mengubah objek prev
});

// Menjamin: validator sertifikasi merapikan spasi nama, mengizinkan penerbit kosong, serta menolak nama kosong atau penerbit lebih dari 120 karakter.
// Kenapa penting: menjaga kebersihan data sertifikasi sebelum dikirim ke operasi CRUD Supabase.
// Input: sertifikasi dengan nama berspasi ekstra, sertifikasi bernama kosong, dan sertifikasi dengan penerbit 121 karakter.
// Harapan: sertifikasi sah dirapikan menjadi `"CKAD"` dengan `is_verified: false`; dua kasus cacat menghasilkan `ok: false`.
test("validateCertification: nama wajib, batas panjang, penerbit boleh kosong", () => {
  assert.deepEqual(validateCertification({ name: "  CKAD ", issuer: "" }), { ok: true, row: { name: "CKAD", issuer: "", is_verified: false } }); // memastikan spasi nama dipangkas dan penerbit kosong tetap diterima
  assert.equal(validateCertification({ name: "", issuer: "x" }).ok, false); // memastikan sertifikasi tanpa nama ditolak
  assert.equal(validateCertification({ name: "ok", issuer: "i".repeat(121) }).ok, false); // memastikan penerbit melebihi batas 120 karakter ditolak
});

// ---------------------------------------------------------------------------------------------
// penulisan
// ---------------------------------------------------------------------------------------------

// Mock `fakeWriter`: menggantikan penulisan Supabase asli dengan penulis tiruan di memori.
// Kenapa dipalsukan: bila memakai Supabase asli, tes membutuhkan jaringan/akun aktif dan tidak bisa mengukur jumlah tugas paralel (`maxRunning`) maupun mensimulasikan kegagalan sebagian (partial failure) secara deterministik.
function fakeWriter(failOn: (kind: string, row: any) => boolean = () => false) {
  const calls: Array<{ kind: string; row: any }> = []; // rekaman seluruh operasi tulis yang dipanggil beserta urutannya
  let running = 0; // penghitung operasi async yang sedang aktif berjalan saat ini
  let maxRunning = 0; // rekor tertinggi operasi berjalan bersamaan untuk memverifikasi batas konkurensi
  const make = (kind: string) => async (row: any) => { // pabrik fungsi tulis async per entitas CRUD (experience, education, dll.)
    running++; // tandai satu tugas async mulai berjalan
    maxRunning = Math.max(maxRunning, running); // perbarui rekor konkurensi puncak
    await new Promise((r) => setTimeout(r, 2)); // jeda singkat 2 ms agar beberapa promise sempat tumpang tindih
    running--; // kurangi penghitung setelah tugas selesai menunggu
    calls.push({ kind, row }); // catat jenis dan isi baris yang ditulis
    if (failOn(kind, row)) throw new Error(`gagal ${kind}`); // lemparkan galat bila predikat simulasi meminta operasi ini gagal
    return { ...row, id: `${kind}-${calls.length}` }; // kembalikan baris tiruan lengkap dengan ID sintetis
  };
  const writer: ImportWriter = { // implementasi lengkap kontrak ImportWriter untuk seluruh tabel profil
    upsertProfile: async (patch) => { // simulasi upsert tabel profiles
      calls.push({ kind: "profile", row: patch }); // catat panggilan upsert profil
      if (failOn("profile", patch)) throw new Error("gagal profile"); // simulasikan kegagalan upsert bila diminta
    },
    createExperience: make("experience"), // simulasi insert pengalaman kerja
    createEducation: make("education"), // simulasi insert pendidikan
    createCertification: make("certification"), // simulasi insert sertifikasi
    createAchievement: make("achievement"), // simulasi insert penghargaan
    createSkill: make("skill"), // simulasi insert skill
  };
  return { writer, calls, maxRunning: () => maxRunning }; // kembalikan penulis tiruan beserta pengamat panggilan dan puncak konkurensi
}

// Menjamin: `applyImport` hanya menulis butir yang dipilih dengan urutan fase (profil -> pengalaman -> pendidikan -> sertifikasi -> skill), menghitung total butir per seksi, dan meringkas pesan sukses berbahasa Indonesia.
// Kenapa penting: memastikan proses penyimpanan multi-tabel CRUD berjalan teratur, tidak menulis item yang dicabut pengguna, dan melaporkan hitungan yang jujur di notifikasi UI.
// Input: rencana dengan `python` duplikat, `exp:1` dicabut dari pilihan, lalu dijalankan memakai `fakeWriter()` tanpa kegagalan.
// Harapan: urutan panggilan tepat 5 jenis, `added` akurat (total 8), `failed` kosong, dan `summarizeCommit` berjenis `"success"`.
test("applyImport: menulis hanya yang dipilih, urut profil lalu pengalaman, pendidikan, sertifikasi, skill; hasil dihitung", async () => {
  const plan = buildImportPlan(basePreview(), existing({ skills: [{ name: "python" }] }), NOW); // rencana dengan satu skill duplikat
  const sel = selectionFromPlan(plan, toggleItem(plan, "exp:1", defaultSelection(plan))); // cabut pengalaman kedua sebelum membangun pilihan
  const f = fakeWriter(); // inisialisasi penulis CRUD tiruan
  const result = await applyImport(sel, f.writer); // jalankan seluruh proses penulisan impor async
  assert.deepEqual(f.calls.map((c) => c.kind), ["profile", "experience", "education", "certification", "skill"], "satu skill duplikat dan satu pengalaman dicabut"); // memastikan urutan fase tulis terjaga dan item yang dicabut/duplikat tidak ditulis
  assert.deepEqual(f.calls[0].row, sel.profilePatch); // memastikan payload upsert profil pertama sama persis dengan profilePatch terpilih
  assert.deepEqual(result.added, { basic: 4, experiences: 1, education: 1, certifications: 1, achievements: 0, skills: 1 }); // memastikan hitungan berhasil per seksi tepat
  assert.equal(result.failed.length, 0); // memastikan tidak ada kegagalan tercatat
  assert.equal(result.created.experiences.length, 1); // memastikan baris pengalaman yang baru dibuat dikembalikan untuk pembaruan state UI
  assert.deepEqual(result.profilePatch, sel.profilePatch); // memastikan hasil menyimpan profilePatch yang benar-benar berhasil ditulis
  assert.equal(addedTotal(result), 8); // memastikan penjumlahan seluruh butir berhasil (4+1+1+1+1) bernilai 8
  assert.deepEqual(summarizeCommit(result), { kind: "success", message: "Ditambahkan ke profil: 4 data profil dasar, 1 pengalaman, 1 pendidikan, 1 sertifikasi, 1 skill." }); // memastikan ringkasan pesan sukses menyebut rincian per seksi
});

// Menjamin: bila tidak ada butir yang dipilih, `applyImport` langsung selesai tanpa memanggil satupun operasi tulis (termasuk `upsertProfile`).
// Kenapa penting: menghindari panggilan database kosong yang tidak perlu dan berisiko mengubah cap waktu `updated_at` profil tanpa perubahan nyata.
// Input: pilihan kosong (`new Set()`) dengan `fakeWriter()`.
// Harapan: 0 panggilan writer dan `addedTotal` bernilai 0.
test("applyImport: pilihan kosong tidak menulis apa pun, termasuk upsert profil", async () => {
  const f = fakeWriter(); // siapkan penulis tiruan untuk memastikan nol panggilan
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW); // bangun rencana penuh
  const result = await applyImport(selectionFromPlan(plan, new Set()), f.writer); // jalankan impor dengan pilihan kosong
  assert.equal(f.calls.length, 0); // memastikan tidak ada panggilan CRUD atau upsert yang dieksekusi
  assert.equal(addedTotal(result), 0); // memastikan total tertulis bernilai 0
});

// Menjamin: kegagalan pada satu atau beberapa butir (ditangkap `try/catch` internal) tidak menghentikan penyimpanan butir lain, dan ringkasan melaporkannya sebagai `"partial"` beserta seksi dan label butir yang gagal.
// Kenapa penting: pada jaringan nyata atau error satu baris DB, pengguna tidak kehilangan semua data lain yang sudah berhasil diimpor dan tahu persis butir mana yang perlu diulang.
// Input: rencana penuh dengan `fakeWriter` yang diprogram gagal hanya untuk pengalaman "Data Intern" dan seluruh sertifikasi.
// Harapan: butir lain tetap tertulis, `failed` mencatat 2 pasangan `[seksi, label]`, dan `summarizeCommit` berjenis `"partial"` yang menyebut 2 item belum tersimpan dan dilewati.
test("applyImport: satu item gagal tidak menghentikan yang lain; kegagalan dilaporkan dengan nama item", async () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW); // rencana penuh dari akun kosong
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // pilih semua butir valid
  const f = fakeWriter((kind, row) => (kind === "experience" && row.role_title === "Data Intern") || kind === "certification"); // paksa gagal untuk 1 pengalaman dan 1 sertifikasi saja
  const result = await applyImport(sel, f.writer); // eksekusi impor dengan simulasi kegagalan parsial
  assert.deepEqual(result.added, { basic: 4, experiences: 1, education: 1, certifications: 0, achievements: 0, skills: 2 }); // memastikan butir lain di semua seksi tetap berhasil tersimpan
  assert.deepEqual(result.failed.map((x) => [x.section, x.label]), [["pengalaman", "Data Intern di Studio Kopi Hitam"], ["sertifikasi", "AWS Certified Cloud Practitioner"]]); // memastikan daftar kegagalan merekam nama seksi dan label manusiawi yang tepat
  const s = summarizeCommit(result); // ringkas hasil commit untuk notifikasi UI
  assert.equal(s.kind, "partial"); // memastikan status ringkasan adalah partial (sebagian berhasil)
  assert.match(s.message, /2 item belum tersimpan/); // memastikan pesan menyebut jumlah pasti item yang gagal
  assert.match(s.message, /dilewati/); // memastikan pesan menjelaskan bahwa item gagal dilewati tanpa membatalkan yang lain
});

// Menjamin: bila `upsertProfile` gagal, penulisan seksi lain (pengalaman, pendidikan, sertifikasi, skill) tetap berlanjut, sementara `profilePatch` dikosongkan dan `added.basic` tetap 0.
// Kenapa penting: mencegah UI keliru menimpa state formulir Profil dengan kolom yang sebenarnya gagal tersimpan ke tabel `profiles`.
// Input: rencana penuh dengan `fakeWriter` yang hanya menggagalkan operasi `profile`.
// Harapan: `profilePatch` kosong `{}`, `added.basic === 0`, `added.experiences === 2`, dan kegagalan pertama tercatat di seksi `"profil"`.
test("applyImport: upsert profil gagal tidak membuang item lain; kolom profil tidak dilaporkan tersimpan", async () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW); // rencana penuh
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // pilih seluruh butir
  const f = fakeWriter((kind) => kind === "profile"); // paksa hanya operasi upsert profil yang gagal
  const result = await applyImport(sel, f.writer); // jalankan impor
  assert.deepEqual(result.profilePatch, {}); // memastikan profilePatch dikosongkan agar state UI tidak menimpa data dengan patch yang gagal disimpan
  assert.equal(result.added.basic, 0); // memastikan hitungan kolom dasar 0 karena upsert gagal
  assert.equal(result.added.experiences, 2); // memastikan kegagalan profil tidak membatalkan penyimpanan kedua pengalaman kerja
  assert.equal(result.failed[0].section, "profil"); // memastikan galat tercatat pada seksi profil
});

// Menjamin: bila seluruh operasi penulisan gagal, `summarizeCommit` mengembalikan jenis `"failed"` dengan pesan `"Belum ada yang tersimpan"`, sedangkan `emptyCommit()` tetap berjenis `"success"`.
// Kenapa penting: membedakan kegagalan total (semua gagal) dari impor kosong supaya pengguna mendapat umpan balik error yang jujur.
// Input: rencana penuh dijalankan ke `fakeWriter(() => true)` yang menggagalkan semua panggilan, ditambah uji `emptyCommit()`.
// Harapan: `addedTotal` 0, jenis `"failed"` dengan pesan `"Belum ada yang tersimpan"`, dan `emptyCommit()` berjenis `"success"`.
test("applyImport: semuanya gagal = kind failed dengan pesan galat pertama", async () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW); // rencana penuh
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // pilih semua butir
  const result = await applyImport(sel, fakeWriter(() => true).writer); // simulasikan kegagalan total semua operasi tulis
  assert.equal(addedTotal(result), 0); // memastikan tidak ada satupun butir yang dihitung tersimpan
  const s = summarizeCommit(result); // buat ringkasan status commit
  assert.equal(s.kind, "failed"); // memastikan kegagalan total berjenis failed (bukan partial)
  assert.match(s.message, /Belum ada yang tersimpan/); // memastikan pesan jujur menyatakan belum ada data tersimpan
  assert.equal(summarizeCommit(emptyCommit()).kind, "success"); // memastikan commit kosong tanpa error tetap diperlakukan sebagai success
});

// Menjamin: utilitas konkurensi `runLimited` membatasi jumlah worker async paralel sesuai limit, menjaga urutan hasil sama dengan urutan masukan, dan menangkap error tiap tugas tanpa membatalkan tugas lain.
// Kenapa penting: melindungi Supabase dari lonjakan puluhan request paralel sekaligus sambil tetap cepat dan tahan terhadap error satu item.
// Input: 10 angka (`1..10`) dengan limit 3 dan tugas `n === 4` yang melempar error; serta uji array masukan kosong `[]`.
// Harapan: puncak paralel berada di 2..3 (tidak pernah >3), urutan hasil tetap `[2, 4, 6, "x", 10, ..., 20]`, dan array kosong mengembalikan `[]`.
test("runLimited: urutan hasil terjaga, galat tidak menghentikan, dan tidak lebih dari batas yang berjalan bersamaan", async () => {
  let running = 0; // jumlah worker async yang sedang aktif
  let max = 0; // rekor puncak konkurensi selama eksekusi
  const out = await runLimited([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async (n) => { // jalankan 10 tugas async dengan batas maksimum 3 paralel
    running++; // naikkan penghitung saat tugas masuk eksekusi
    max = Math.max(max, running); // catat puncak paralel tertinggi
    await new Promise((r) => setTimeout(r, 3)); // simulasi latensi I/O 3 ms
    running--; // turunkan penghitung sebelum selesai atau melempar error
    if (n === 4) throw new Error("empat"); // simulasikan 1 tugas di tengah gagal
    return n * 2; // hasil olahan deterministik untuk verifikasi urutan
  });
  assert.ok(max <= 3 && max >= 2, `maksimum bersamaan ${max}`); // memastikan eksekusi benar-benar paralel tetapi tidak pernah melampaui batas 3
  assert.deepEqual(out.map((o) => (o.ok ? o.value : "x")), [2, 4, 6, "x", 10, 12, 14, 16, 18, 20]); // memastikan urutan hasil persis urutan masukan dan error n=4 terisolasi
  assert.deepEqual(await runLimited([], 4, async () => 1), []); // memastikan daftar masukan kosong langsung mengembalikan array kosong
});

// Menjamin: `applyImport` membatasi penulisan paralel maksimal 4 operasi sekaligus saat menyimpan banyak butir (12 skill).
// Kenapa penting: menjaga agar impor profil ber-skill banyak tidak memicu rate limit atau kehabisan koneksi database.
// Input: pratinjau berisi 12 skill baru yang dikirim ke `applyImport` dengan `fakeWriter()`.
// Harapan: rekor paralel `f.maxRunning() <= 4` dan ke-12 skill selesai ditulis seluruhnya.
test("applyImport memakai batas 4 penulisan bersamaan", async () => {
  const many = basePreview({ skills: Array.from({ length: 12 }, (_, i) => ({ name: `Skill${i}`, category: "technical", proficiency_level: 3 })) }); // buat 12 skill baru agar melebihi batas konkurensi 4
  const plan = buildImportPlan(many, EMPTY_EXISTING, NOW); // susun rencana impor untuk 12 skill tersebut
  const f = fakeWriter(); // penulis tiruan untuk mengukur puncak paralel
  await applyImport(selectionFromPlan(plan, defaultSelection(plan)), f.writer); // eksekusi penulisan seluruh butir
  assert.ok(f.maxRunning() <= 4, `maksimum bersamaan ${f.maxRunning()}`); // memastikan konkurensi penulisan tidak pernah melampaui batas 4
  assert.equal(f.calls.filter((c) => c.kind === "skill").length, 12); // memastikan ke-12 skill tetap selesai ditulis tanpa ada yang terlewat
});
