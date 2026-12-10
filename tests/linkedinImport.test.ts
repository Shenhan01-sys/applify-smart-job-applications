// Tes unit untuk src/lib/linkedinImport.ts: impor profil dari PDF LinkedIn (validasi berkas, pembaca respons server, pemeriksa duplikat, rencana impor, pilihan pengguna, dan penulisan ke profil dengan batas penulisan bersamaan).
// Murni tanpa jaringan: penulis profil diganti objek palsu (fakeWriter) yang merekam panggilan, dan semua data profil adalah data sintetis dengan tokoh fiktif.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test service impor (PHPUnit/Pest) dengan repository palsu, dan uji pembatas konkurensi untuk penulisan.
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import {
  EMPTY_EXISTING,
  LINKEDIN_PDF_HINT,
  LINKEDIN_PDF_MAX_BYTES,
  addedTotal,
  applyImport,
  applyProfilePatch,
  buildImportPlan,
  countSelected,
  defaultSelection,
  describeLinkedInImportError,
  aiCvConsentHeaders,
  emptyCommit,
  experienceKey,
  hasPdfMagic,
  normKey,
  parseImportPreview,
  runLimited,
  selectionFromPlan,
  selectionSize,
  setSectionSelection,
  skillKey,
  summarizeCommit,
  toggleItem,
  validateAchievement,
  validateCertification,
  validateLinkedInPdfFile,
  type ExistingProfile,
  type ImportPreview,
  type ImportWriter,
} from "../src/lib/linkedinImport.ts";
import { ApiError } from "../src/lib/apiErrors.ts";

// Data di bawah ini SINTETIS: tokoh dan perusahaan fiktif.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu tetap agar hasil deterministik

// Pembantu: pratinjau impor sintetis yang bisa ditimpa per tes.
const basePreview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  profile: { full_name: "Rina Kusuma Wardhani", current_title: "Senior Data Analyst", location: "Yogyakarta, Indonesia", linkedin_url: "https://www.linkedin.com/in/rina-kusuma-sintetis" }, // profil dasar sintetis
  experiences: [
    { company_name: "Biru Langit Labs", role_title: "Senior Data Analyst", employment_type: "full-time", location_type: "on-site", start_date: "2022-01-01", end_date: null, is_current: true, description: "Memimpin tim analis.", notes: [] },
    { company_name: "Studio Kopi Hitam", role_title: "Data Intern", employment_type: "internship", location_type: "remote", start_date: "2018-06-01", end_date: "2018-08-01", is_current: false, description: null, notes: ["Bulan selesai tidak tercantum di PDF, diisi Desember."] },
  ],
  education: [{ institution: "Universitas Fiktif Nusantara", degree: "Bachelor of Engineering - BE", field_of_study: "Information Systems", start_year: 2014, end_year: 2018, is_current: false, notes: [] }], // satu pendidikan
  certifications: [{ name: "AWS Certified Cloud Practitioner", issuer: "" }], // satu sertifikasi
  achievements: [],
  skills: [
    { name: "Python", category: "technical", proficiency_level: 3 },
    { name: "English", category: "language", proficiency_level: 4 },
  ],
  meta: { method: "ai", model: "test", pages: 2, truncated: false, dropped: 0 }, // metadata cara baca PDF
  warnings: [],
  ...over,
});

// Pembantu: profil yang sudah ada di akun, dimulai dari kosong.
const existing = (over: Partial<ExistingProfile> = {}): ExistingProfile => ({ ...EMPTY_EXISTING, ...over });

// ---------------------------------------------------------------------------------------------
// berkas dan galat
// ---------------------------------------------------------------------------------------------

// validateLinkedInPdfFile: PDF sah diterima, sedangkan berkas kosong, bukan PDF, dan lebih dari 5 MB ditolak dengan alasan.
test("validateLinkedInPdfFile: PDF sah diterima; kosong, bukan PDF, dan lebih dari 5 MB ditolak dengan alasan", () => {
  assert.deepEqual(validateLinkedInPdfFile({ name: "Profile.pdf", size: 120_000, type: "application/pdf" }), { ok: true }); // PDF sah
  assert.deepEqual(validateLinkedInPdfFile({ name: "Profile.PDF", size: 1, type: "" }), { ok: true }, "MIME kosong tetapi nama .pdf");
  assert.deepEqual(validateLinkedInPdfFile({ name: "x.pdf", size: LINKEDIN_PDF_MAX_BYTES, type: "application/pdf" }), { ok: true }, "tepat 5 MB"); // tepat di batas ukuran: diterima
  const reason = (f: { name: string; size: number; type: string }) => { // pembantu: alasan penolakan atau ok
    const r = validateLinkedInPdfFile(f);
    return r.ok ? "ok" : r.reason;
  };
  assert.match(reason({ name: "a.pdf", size: 0, type: "application/pdf" }), /kosong/);
  assert.match(reason({ name: "a.docx", size: 10, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), /harus PDF/); // berkas Word
  assert.match(reason({ name: "a.png", size: 10, type: "image/png" }), /harus PDF/); // berkas gambar
  assert.match(reason({ name: "a.pdf", size: LINKEDIN_PDF_MAX_BYTES + 1, type: "application/pdf" }), /5 MB/);
  assert.equal(hasPdfMagic("%PDF-"), true); // penanda awal PDF
  assert.equal(hasPdfMagic("PK\u0003\u0004"), false); // berkas zip bukan PDF
  assert.equal(hasPdfMagic(""), false);
});

// describeLinkedInImportError: tiap kode dari server menjadi kalimat Indonesia yang bisa ditindaklanjuti.
test("describeLinkedInImportError: tiap kode server menjadi kalimat Indonesia yang bisa ditindaklanjuti", () => {
  const err = (status: number, body: object, retry?: number) => new ApiError(status, JSON.stringify(body), retry); // pembantu: galat API dengan status, badan, dan Retry-After
  const msg = (e: unknown) => describeLinkedInImportError(e); // pembantu: pesan dari galat
  assert.match(msg(err(400, { code: "not_pdf" })), /bukan PDF/);
  assert.match(msg(err(400, { code: "ai_consent_required" })), /Centang persetujuan/); // persetujuan AI belum dicentang
  assert.match(msg(err(413, { code: "file_too_large" })), /5 MB/); // berkas terlalu besar
  assert.match(msg(err(422, { code: "pdf_no_text" })), /hasil pindai/);
  assert.match(msg(err(422, { code: "pdf_unreadable" })), /dikunci kata sandi/); // PDF terkunci
  assert.match(msg(err(422, { code: "nothing_found" })), /Tidak ada data profil/); // tidak ada data profil
  assert.match(msg(err(429, { code: "rate_limited", retryAfterSec: 40 })), /Terlalu banyak impor.*40 detik/);
  assert.match(msg(err(429, { code: "rate_limited", retryAfterSec: 600 })), /10 menit/); // terlalu sering mencoba, menit
  assert.match(msg(err(503, { code: "rate_limit_check_failed" })), /Batas impor tidak dapat diperiksa/); // batas impor tidak bisa diperiksa
  assert.match(msg(err(401, { error: "Invalid token" })), /Masuk lagi/);
  assert.match(msg(err(500, { error: "x" })), /Server sedang bermasalah/); // galat server
  assert.match(msg(new TypeError("Failed to fetch")), /tidak dapat dihubungi/, "fetch gagal karena jaringan"); // jaringan gagal
  assert.match(msg(new Error("sesuatu yang aneh")), /PDF belum bisa diimpor/, "galat tak dikenal memakai kalimat bawaan");
  assert.match(msg(Object.assign(new Error("t"), { name: "TimeoutError" })), /terlalu lama/); // batas waktu habis
  assert.match(msg(new ApiError(0, "Failed to fetch")), /tidak dapat dihubungi/); // status nol dari fetch gagal
  // pesan tidak pernah memuat em dash dan selalu berbahasa Indonesia
  for (const code of ["not_pdf", "empty_file", "file_too_large", "pdf_unreadable", "pdf_too_long", "pdf_no_text", "nothing_found", "rate_limited", "rate_limit_check_failed", "bad_response"]) {
    assert.doesNotMatch(msg(err(422, { code })), /—/, code); // tanpa em dash
  }
});

// Header persetujuan AI untuk CV hanya disertakan setelah persetujuan eksplisit.
test("header consent AI CV hanya disertakan setelah persetujuan eksplisit", () => {
  assert.deepEqual(aiCvConsentHeaders(false), {}); // belum setuju: tanpa header
  assert.deepEqual(aiCvConsentHeaders(true), { "x-ai-consent": "true" });
});

// Petunjuk mengambil PDF menyebut jalur LinkedIn: Lainnya lalu Simpan ke PDF.
test("LINKEDIN_PDF_HINT menyebut jalur LinkedIn: Lainnya (More) lalu Simpan ke PDF (Save to PDF)", () => {
  assert.match(LINKEDIN_PDF_HINT, /Lainnya \(More\)/); // regex: menu Lainnya
  assert.match(LINKEDIN_PDF_HINT, /Simpan ke PDF \(Save to PDF\)/); // regex: menu Simpan ke PDF
});

// ---------------------------------------------------------------------------------------------
// respons server
// ---------------------------------------------------------------------------------------------

// parseImportPreview: respons sah dibaca, item cacat dibuang satu per satu, dan bentuk asing menghasilkan null.
test("parseImportPreview: respons sah dibaca; item cacat dibuang satu per satu; bentuk asing menghasilkan null", () => {
  const ok = parseImportPreview({ success: true, preview: { ...basePreview(), meta: { method: "rules", model: null, pages: 3, truncated: true, dropped: { experiences: 1, education: 0, certifications: 2, skills: 0 } }, warnings: ["peringatan", 42] } });
  assert.ok(ok); // terbaca
  assert.equal(ok!.meta.method, "rules"); // metode aturan
  assert.equal(ok!.meta.dropped, 3);
  assert.equal(ok!.meta.truncated, true); // terpotong
  assert.deepEqual(ok!.warnings, ["peringatan"]); // peringatan ikut
  assert.equal(ok!.experiences.length, 2);

  const messy = parseImportPreview({ // respons berantakan
    success: true,
    preview: {
      profile: null,
      experiences: [null, "x", { company_name: "A" }, { company_name: "A", role_title: "B", start_date: "2020-01-01" }],
      education: [{ institution: "S", degree: "D", start_year: "2020" }, { institution: "S", degree: "D", start_year: 2020 }],
      certifications: [{ issuer: "x" }, { name: "Sertifikat" }],
      skills: [{ name: "" }, { name: "Go" }, "Rust"],
    },
  });
  assert.equal(messy!.experiences.length, 1); // satu pengalaman sah
  assert.equal(messy!.experiences[0].employment_type, "full-time", "nilai bawaan bila server tidak mengirim");
  assert.equal(messy!.education.length, 1); // satu pendidikan sah
  assert.deepEqual(messy!.certifications, [{ name: "Sertifikat", issuer: "" }]); // sertifikasi tanpa nama dibuang
  assert.deepEqual(messy!.skills.map((s) => s.name), ["Go"]);
  assert.deepEqual(messy!.profile, { full_name: null, current_title: null, location: null, linkedin_url: null }); // profil null menjadi kolom kosong

  for (const bad of [null, undefined, "teks", 42, {}, { success: false, preview: {} }, { success: true }, { success: true, preview: [] }]) assert.equal(parseImportPreview(bad), null); // bentuk asing harus null
});

// ---------------------------------------------------------------------------------------------
// duplikat
// ---------------------------------------------------------------------------------------------

// Kunci perbandingan: huruf besar, aksen, dan tanda baca diabaikan, sedangkan C++ dan C# tetap berbeda.
test("kunci perbandingan: huruf besar, aksen, dan tanda baca diabaikan; C++ dan C# tetap berbeda", () => {
  assert.equal(normKey("PT. Biru  Langit-Labs"), normKey("pt biru langit labs"));
  assert.equal(normKey("Café Étoile"), normKey("cafe etoile")); // aksen
  assert.notEqual(normKey("C++ Developer"), normKey("C# Developer")); // C++ dan C# berbeda
  assert.equal(experienceKey("Biru Langit Labs", "Senior Data Analyst"), experienceKey("biru langit labs.", "SENIOR DATA ANALYST"));
  assert.equal(skillKey("  Data   Analysis "), skillKey("data analysis")); // kunci skill dari nama
  assert.notEqual(skillKey("C++"), skillKey("C#")); // C++ dan C# berbeda
});

// Duplikat pengalaman: perusahaan dan posisi sama (tanpa peduli huruf) ditandai Sudah ada dan tidak ikut ditulis.
test("duplikat pengalaman: perusahaan dan posisi sama (tanpa peduli huruf) = Sudah ada, tidak ikut ditulis", () => {
  const plan = buildImportPlan(
    basePreview(),
    existing({ experiences: [{ company_name: "biru langit labs", role_title: "SENIOR DATA ANALYST" }, { company_name: "Studio Kopi Hitam", role_title: "Barista" }] }),
    NOW,
  );
  assert.deepEqual(plan.experiences.map((e) => e.status), ["duplicate", "new"], "posisi berbeda di perusahaan yang sama bukan duplikat"); // duplikat lalu baru
  assert.match(plan.experiences[0].reason, /sudah ada/i); // alasan menyebut sudah ada
  assert.equal(plan.experiences[0].row, null);
});

// Duplikat pendidikan: institusi dan jenjang sama. Jenjang lain di institusi yang sama tetap baru.
test("duplikat pendidikan: institusi dan jenjang sama; jenjang lain di institusi sama tetap baru", () => {
  const dup = buildImportPlan(basePreview(), existing({ education: [{ institution: "Universitas Fiktif Nusantara", degree: "bachelor of engineering - be" }] }), NOW); // institusi dan jenjang sama
  assert.equal(dup.education[0].status, "duplicate"); // duplikat
  const other = buildImportPlan(basePreview(), existing({ education: [{ institution: "Universitas Fiktif Nusantara", degree: "Master" }] }), NOW);
  assert.equal(other.education[0].status, "new"); // baru
});

// Duplikat skill: nama sama tanpa peduli huruf besar, juga duplikat di dalam PDF, dan sertifikasi yang sama.
test("duplikat skill: nama sama tanpa peduli huruf besar; juga duplikat di dalam PDF dan sertifikasi sama", () => {
  const plan = buildImportPlan( // skill kembar di PDF dan di akun
    basePreview({ skills: [{ name: "PYTHON", category: "technical", proficiency_level: 3 }, { name: "Go", category: "technical", proficiency_level: 3 }, { name: "go", category: "technical", proficiency_level: 3 }, { name: "C++", category: "technical", proficiency_level: 3 }, { name: "C#", category: "technical", proficiency_level: 3 }] }),
    existing({ skills: [{ name: "python" }], certifications: [{ name: "aws certified cloud practitioner" }] }),
    NOW,
  );
  assert.deepEqual(plan.skills.map((s) => s.status), ["duplicate", "new", "duplicate", "new", "new"]);
  assert.equal(plan.certifications[0].status, "duplicate"); // sertifikasi duplikat
});

// Profil dasar: kolom yang sudah terisi tidak ditimpa, yang kosong boleh diisi, dan URL tidak sah ditolak.
test("profil dasar: kolom yang sudah terisi tidak ditimpa (Sudah ada); yang kosong boleh diisi; URL tidak sah ditolak", () => {
  const plan = buildImportPlan( // profil PDF berbeda dari profil akun
    basePreview({ profile: { full_name: "Rina K", current_title: "Analis", location: null, linkedin_url: "linkedin-tanpa-skema" } }),
    existing({ basic: { full_name: "Nama Yang Sudah Ada", current_title: "", location: "" } }),
    NOW,
  );
  const by = Object.fromEntries(plan.basic.map((b) => [b.key, b])); // peta kunci ke butir rencana
  assert.equal(by["basic:full_name"].status, "duplicate"); // nama sudah ada: duplikat
  assert.equal(by["basic:current_title"].status, "new");
  assert.deepEqual(by["basic:current_title"].row, { field: "current_title", value: "Analis" }); // baris tulis jabatan
  assert.equal(by["basic:location"], undefined, "nilai null tidak ditampilkan"); // nilai null tidak ditampilkan
  assert.equal(by["basic:linkedin_url"].status, "invalid");
  assert.match(by["basic:linkedin_url"].reason, /http/); // regex: alasan menyebut http
});

// ---------------------------------------------------------------------------------------------
// pratinjau -> baris yang ditulis
// ---------------------------------------------------------------------------------------------

// Pemetaan pratinjau ke baris tulis: kolom, format tanggal, dan nilai bawaan sama dengan editor Profil.
test("pemetaan pratinjau ke baris: kolom, format tanggal, dan nilai bawaan sama dengan editor Profil", () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW); // rencana dari akun kosong
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  assert.deepEqual(sel.profilePatch, { // tambalan profil
    full_name: "Rina Kusuma Wardhani",
    current_title: "Senior Data Analyst",
    location: "Yogyakarta, Indonesia",
    linkedin_url: "https://www.linkedin.com/in/rina-kusuma-sintetis",
  });
  assert.deepEqual(sel.experiences[0], { // baris pengalaman pertama
    company_name: "Biru Langit Labs",
    role_title: "Senior Data Analyst",
    employment_type: "full-time",
    location_type: "on-site",
    start_date: "2022-01-01",
    end_date: null,
    is_current: true,
    description: "Memimpin tim analis.",
    achievements: [],
    skills_used: [],
  });
  assert.deepEqual(sel.experiences[1], {
    company_name: "Studio Kopi Hitam",
    role_title: "Data Intern",
    employment_type: "internship",
    location_type: "remote",
    start_date: "2018-06-01",
    end_date: "2018-08-01",
    is_current: false,
    description: null,
    achievements: [],
    skills_used: [],
    notes: "Bulan selesai tidak tercantum di PDF, diisi Desember.", // catatan bulan selesai tidak tercantum
  });
  assert.deepEqual(sel.education[0], { // baris pendidikan
    institution: "Universitas Fiktif Nusantara",
    degree: "Bachelor of Engineering - BE",
    field_of_study: "Information Systems",
    start_year: 2014,
    end_year: 2018,
    is_current: false,
    gpa: null,
    max_gpa: null,
    description: null,
  });
  assert.deepEqual(sel.certifications, [{ name: "AWS Certified Cloud Practitioner", issuer: "", is_verified: false }]);
  assert.deepEqual(sel.skills, [ // baris skill
    { name: "Python", category: "technical", proficiency_level: 3, years_experience: null, is_verified: false, source: "linkedin_pdf" },
    { name: "English", category: "language", proficiency_level: 4, years_experience: null, is_verified: false, source: "linkedin_pdf" },
  ]);
  assert.equal(selectionSize(sel), 4 + 2 + 1 + 1 + 2); // jumlah seluruh butir terpilih
});

// Butir yang tidak lolos validator editor ditandai tidak valid dan tidak pernah ditulis (tanggal masa depan, selesai sebelum mulai, nilai di luar daftar).
test("item yang tidak lolos validator editor ditandai tidak valid dan tidak pernah ditulis (tanggal masa depan, selesai sebelum mulai, tahun salah)", () => {
  const bad = basePreview({
    experiences: [
      { company_name: "A", role_title: "B", employment_type: "full-time", location_type: "on-site", start_date: "2027-01-01", end_date: null, is_current: true, description: null, notes: [] },
      { company_name: "C", role_title: "D", employment_type: "full-time", location_type: "on-site", start_date: "2020-05-01", end_date: "2019-01-01", is_current: false, description: null, notes: [] },
      { company_name: "E", role_title: "F", employment_type: "tak-dikenal", location_type: "on-site", start_date: "2020-05-01", end_date: "2021-01-01", is_current: false, description: null, notes: [] },
    ],
    education: [
      { institution: "S", degree: "D", field_of_study: null, start_year: 1900, end_year: 1904, is_current: false, notes: [] },
      { institution: "S2", degree: "D", field_of_study: null, start_year: 2020, end_year: 2010, is_current: false, notes: [] },
    ],
    certifications: [{ name: "x".repeat(201), issuer: "" }],
  });
  const plan = buildImportPlan(bad, EMPTY_EXISTING, NOW); // rencana
  assert.deepEqual(plan.experiences.map((e) => e.status), ["invalid", "invalid", "invalid"]); // tiga pengalaman tidak valid
  assert.match(plan.experiences[0].reason, /masa depan/);
  assert.match(plan.experiences[1].reason, /sebelum tanggal mulai/); // regex: alasan selesai sebelum mulai
  assert.deepEqual(plan.education.map((e) => e.status), ["invalid", "invalid"]); // dua pendidikan tidak valid
  assert.deepEqual(plan.certifications.map((e) => e.status), ["invalid"]);
  const everything = new Set(Object.values(plan).flatMap((items: any[]) => items.map((i) => i.key))); // semua kunci, termasuk yang tidak valid
  const sel = selectionFromPlan(plan, everything); // pilihan dipaksa
  assert.equal(sel.experiences.length + sel.education.length + sel.certifications.length, 0, "walau kuncinya dipaksa masuk pilihan");
});

// Pilihan pengguna: hanya butir baru yang dicentang yang ikut, dan duplikat tidak bisa dicentang walau dipaksa.
test("pilihan pengguna: hanya item baru yang dicentang yang ikut; duplikat tidak bisa dicentang walau dipaksa", () => {
  const plan = buildImportPlan(basePreview(), existing({ skills: [{ name: "python" }] }), NOW); // skill python sudah ada
  const all = defaultSelection(plan); // pilihan bawaan
  assert.ok(!all.has("skill:0"), "skill duplikat tidak dicentang bawaan");
  assert.ok(all.has("skill:1") && all.has("exp:0") && all.has("edu:0") && all.has("cert:0"));
  assert.equal(countSelected(plan, all), selectionSize(selectionFromPlan(plan, all))); // jumlah terpilih konsisten

  // hapus centang satu pengalaman dan satu skill
  let sel = toggleItem(plan, "exp:1", all); // hapus centang satu pengalaman
  sel = toggleItem(plan, "skill:1", sel);
  const picked = selectionFromPlan(plan, sel); // hasil pilihan
  assert.deepEqual(picked.experiences.map((e) => e.role_title), ["Senior Data Analyst"]);
  assert.deepEqual(picked.skills, []);
  // memaksa mencentang duplikat tidak berefek
  assert.equal(toggleItem(plan, "skill:0", sel).has("skill:0"), false); // memaksa mencentang duplikat tidak berefek
  assert.deepEqual(selectionFromPlan(plan, new Set(["skill:0"])).skills, []);
  // pilih semua / kosongkan per seksi
  assert.equal(setSectionSelection(plan, "experiences", new Set(), true).size, 2);
  assert.equal(setSectionSelection(plan, "experiences", all, false).has("exp:0"), false); // kosongkan satu seksi
  assert.equal(selectionSize(selectionFromPlan(plan, new Set())), 0); // pilihan kosong: nol butir
});

// Batas 50 skill: skill baru yang melewati batas ditandai tidak valid dengan alasan.
test("batas 50 skill: skill baru yang melewati batas ditandai tidak valid dengan alasan", () => {
  const have = Array.from({ length: 49 }, (_, i) => ({ name: `Skill lama ${i}` }));
  const plan = buildImportPlan( // rencana dengan tiga skill baru
    basePreview({ skills: ["A1", "A2", "A3"].map((name) => ({ name, category: "technical", proficiency_level: 3 })) }),
    existing({ skills: have }),
    NOW,
  );
  assert.deepEqual(plan.skills.map((s) => s.status), ["new", "invalid", "invalid"]); // satu masih muat, dua melewati batas
  assert.match(plan.skills[1].reason, /Maksimal 50/);
});

// applyProfilePatch hanya mengisi kolom yang kosong.
test("applyProfilePatch hanya mengisi kolom yang kosong", () => {
  const prev = { full_name: "Sudah Ada", current_title: "", location: "  ", linkedin_url: "", phone: "0812" }; // profil sebelumnya
  const next = applyProfilePatch(prev, { full_name: "Lain", current_title: "Analis", location: "Bandung", linkedin_url: "https://www.linkedin.com/in/x" }); // tambalan dari PDF
  assert.deepEqual(next, { full_name: "Sudah Ada", current_title: "Analis", location: "Bandung", linkedin_url: "https://www.linkedin.com/in/x", phone: "0812" });
  assert.equal(prev.current_title, "", "objek asal tidak diubah"); // objek asal tidak diubah
});

// validateCertification: nama wajib, ada batas panjang, dan penerbit boleh kosong.
test("validateCertification: nama wajib, batas panjang, penerbit boleh kosong", () => {
  assert.deepEqual(validateCertification({ name: "  CKAD ", issuer: "" }), { ok: true, row: { name: "CKAD", issuer: "", is_verified: false } }); // nama dirapikan
  assert.equal(validateCertification({ name: "", issuer: "x" }).ok, false);
  assert.equal(validateCertification({ name: "ok", issuer: "i".repeat(121) }).ok, false); // penerbit terlalu panjang ditolak
});

// ---------------------------------------------------------------------------------------------
// penulisan
// ---------------------------------------------------------------------------------------------

// fakeWriter: penulis palsu yang merekam urutan panggilan dan lebar penulisan bersamaan, dan bisa dipaksa gagal.
function fakeWriter(failOn: (kind: string, row: any) => boolean = () => false) {
  const calls: Array<{ kind: string; row: any }> = []; // catatan panggilan
  let running = 0;
  let maxRunning = 0; // rekor penulisan bersamaan
  const make = (kind: string) => async (row: any) => { // pembuat fungsi tulis per jenis
    running++;
    maxRunning = Math.max(maxRunning, running); // catat rekor
    await new Promise((r) => setTimeout(r, 2)); // jeda singkat agar tumpang tindih terjadi
    running--;
    calls.push({ kind, row }); // catat panggilan
    if (failOn(kind, row)) throw new Error(`gagal ${kind}`); // gagal bila diminta
    return { ...row, id: `${kind}-${calls.length}` };
  };
  const writer: ImportWriter = { // penulis palsu lengkap
    upsertProfile: async (patch) => { // upsert profil
      calls.push({ kind: "profile", row: patch });
      if (failOn("profile", patch)) throw new Error("gagal profile");
    },
    createExperience: make("experience"),
    createEducation: make("education"),
    createCertification: make("certification"),
    createAchievement: make("achievement"),
    createSkill: make("skill"), // tulis skill
  };
  return { writer, calls, maxRunning: () => maxRunning };
}

// applyImport: menulis hanya yang dipilih, berurutan menurut jenis, dan hasil dihitung per seksi.
test("applyImport: menulis hanya yang dipilih, urut profil lalu pengalaman, pendidikan, sertifikasi, skill; hasil dihitung", async () => {
  const plan = buildImportPlan(basePreview(), existing({ skills: [{ name: "python" }] }), NOW); // rencana dengan skill python sudah ada
  const sel = selectionFromPlan(plan, toggleItem(plan, "exp:1", defaultSelection(plan)));
  const f = fakeWriter(); // penulis palsu
  const result = await applyImport(sel, f.writer); // jalankan impor
  assert.deepEqual(f.calls.map((c) => c.kind), ["profile", "experience", "education", "certification", "skill"], "satu skill duplikat dan satu pengalaman dicabut");
  assert.deepEqual(f.calls[0].row, sel.profilePatch); // tambalan profil ditulis utuh
  assert.deepEqual(result.added, { basic: 4, experiences: 1, education: 1, certifications: 1, achievements: 0, skills: 1 }); // hitungan per seksi
  assert.equal(result.failed.length, 0);
  assert.equal(result.created.experiences.length, 1);
  assert.deepEqual(result.profilePatch, sel.profilePatch);
  assert.equal(addedTotal(result), 8); // delapan butir tertulis
  assert.deepEqual(summarizeCommit(result), { kind: "success", message: "Ditambahkan ke profil: 4 data profil dasar, 1 pengalaman, 1 pendidikan, 1 sertifikasi, 1 skill." }); // ringkasan sukses
});

// applyImport: pilihan kosong tidak menulis apa pun, termasuk upsert profil.
test("applyImport: pilihan kosong tidak menulis apa pun, termasuk upsert profil", async () => {
  const f = fakeWriter();
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW);
  const result = await applyImport(selectionFromPlan(plan, new Set()), f.writer); // pilihan kosong
  assert.equal(f.calls.length, 0); // tanpa panggilan
  assert.equal(addedTotal(result), 0);
});

// applyImport: satu butir gagal tidak menghentikan yang lain, dan kegagalan dilaporkan dengan nama butir.
test("applyImport: satu item gagal tidak menghentikan yang lain; kegagalan dilaporkan dengan nama item", async () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW); // rencana penuh
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  const f = fakeWriter((kind, row) => (kind === "experience" && row.role_title === "Data Intern") || kind === "certification"); // gagal untuk satu pengalaman dan sertifikasi
  const result = await applyImport(sel, f.writer);
  assert.deepEqual(result.added, { basic: 4, experiences: 1, education: 1, certifications: 0, achievements: 0, skills: 2 });
  assert.deepEqual(result.failed.map((x) => [x.section, x.label]), [["pengalaman", "Data Intern di Studio Kopi Hitam"], ["sertifikasi", "AWS Certified Cloud Practitioner"]]); // nama dan seksi butir yang gagal
  const s = summarizeCommit(result); // ringkasan impor
  assert.equal(s.kind, "partial");
  assert.match(s.message, /2 item belum tersimpan/); // regex: dua butir belum tersimpan
  assert.match(s.message, /dilewati/); // regex: butir dilewati
});

// applyImport: upsert profil gagal tidak membuang butir lain, dan kolom profil tidak dilaporkan tersimpan.
test("applyImport: upsert profil gagal tidak membuang item lain; kolom profil tidak dilaporkan tersimpan", async () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW);
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  const f = fakeWriter((kind) => kind === "profile");
  const result = await applyImport(sel, f.writer);
  assert.deepEqual(result.profilePatch, {}); // tambalan kosong
  assert.equal(result.added.basic, 0); // kolom dasar tidak dihitung
  assert.equal(result.added.experiences, 2);
  assert.equal(result.failed[0].section, "profil"); // kegagalan tercatat di seksi profil
});

// applyImport: semuanya gagal berarti jenis failed dengan pesan galat pertama.
test("applyImport: semuanya gagal = kind failed dengan pesan galat pertama", async () => {
  const plan = buildImportPlan(basePreview(), EMPTY_EXISTING, NOW);
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  const result = await applyImport(sel, fakeWriter(() => true).writer); // semua penulisan gagal
  assert.equal(addedTotal(result), 0);
  const s = summarizeCommit(result);
  assert.equal(s.kind, "failed"); // jenis failed
  assert.match(s.message, /Belum ada yang tersimpan/); // regex: belum ada yang tersimpan
  assert.equal(summarizeCommit(emptyCommit()).kind, "success");
});

// runLimited: urutan hasil terjaga, galat tidak menghentikan, dan tidak lebih dari batas yang berjalan bersamaan.
test("runLimited: urutan hasil terjaga, galat tidak menghentikan, dan tidak lebih dari batas yang berjalan bersamaan", async () => {
  let running = 0; // penghitung yang berjalan
  let max = 0; // rekor bersamaan
  const out = await runLimited([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async (n) => {
    running++; // naik saat mulai
    max = Math.max(max, running); // catat rekor
    await new Promise((r) => setTimeout(r, 3));
    running--; // turun saat selesai
    if (n === 4) throw new Error("empat"); // tugas keempat gagal
    return n * 2;
  });
  assert.ok(max <= 3 && max >= 2, `maksimum bersamaan ${max}`);
  assert.deepEqual(out.map((o) => (o.ok ? o.value : "x")), [2, 4, 6, "x", 10, 12, 14, 16, 18, 20]); // urutan hasil sama dengan urutan masukan
  assert.deepEqual(await runLimited([], 4, async () => 1), []); // masukan kosong: hasil kosong
});

// applyImport memakai batas 4 penulisan bersamaan.
test("applyImport memakai batas 4 penulisan bersamaan", async () => {
  const many = basePreview({ skills: Array.from({ length: 12 }, (_, i) => ({ name: `Skill${i}`, category: "technical", proficiency_level: 3 })) });
  const plan = buildImportPlan(many, EMPTY_EXISTING, NOW); // rencana
  const f = fakeWriter(); // penulis palsu
  await applyImport(selectionFromPlan(plan, defaultSelection(plan)), f.writer);
  assert.ok(f.maxRunning() <= 4, `maksimum bersamaan ${f.maxRunning()}`); // rekor tidak lebih dari 4
  assert.equal(f.calls.filter((c) => c.kind === "skill").length, 12); // semua skill tertulis
});
