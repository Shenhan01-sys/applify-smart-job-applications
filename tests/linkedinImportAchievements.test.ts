// Tes unit untuk src/lib/linkedinImport.ts bagian penghargaan dan publikasi (tabel achievements): pembaca respons, validator, rencana impor, pilihan, dan penulisan.
// Jalankan: node --test pada file tes ini. Data sintetis (tokoh, lomba, dan penyelenggara fiktif), bukan data pengguna asli.
// Alur: PDF profil dibaca server menjadi pratinjau JSON; frontend memetakan pratinjau menjadi rencana (new, duplicate, invalid), pengguna mencentang, lalu applyImport menulis lewat ImportWriter.
// Padanan Laravel: unit test service import (validasi, deteksi duplikat) dengan repository palsu, plus test data seeder demo.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACHIEVEMENT_DESCRIPTION_MAX, // batas panjang deskripsi (2000)
  ACHIEVEMENT_ISSUER_MAX, // batas panjang penyelenggara (120)
  ACHIEVEMENT_TITLE_MAX, // batas panjang judul (200)
  EMPTY_EXISTING, // profil kosong untuk dasar 'sudah ada'
  SECTION_KEYS, // urutan seksi impor
  addedTotal,
  applyImport, // menerapkan pilihan lewat writer
  buildImportPlan, // membangun rencana dari pratinjau dan profil
  countSelected,
  defaultSelection,
  parseImportPreview, // mengurai respons server
  selectionFromPlan, // mengubah rencana dan pilihan menjadi muatan tulis
  selectionSize,
  setSectionSelection,
  summarizeCommit,
  toggleItem,
  validateAchievement,
  type ExistingProfile,
  type ImportPreview, // tipe pratinjau
  type ImportWriter, // tipe penulis ke database (diganti palsu)
  type PreviewAchievement,
} from "../src/lib/linkedinImport.ts";
import { mockLinkedInImportPreview, mockAchievements } from "../src/mocks/mockData.ts"; // data demo, dipakai tes terakhir

// Penghargaan (Honors-Awards) dan publikasi (Publications) dari PDF LinkedIn -> tabel achievements.
// Data di bawah ini SINTETIS: karya, penyelenggara, dan tokoh fiktif.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu tetap agar tes deterministik

// Pembuat penghargaan contoh; 'over' menimpa kolom tertentu.
const ach = (over: Partial<PreviewAchievement> = {}): PreviewAchievement => ({
  title: "Best Paper Award at Simulasi", // judul tetap
  category: "award",
  issuer: "KONFIK", // penyelenggara contoh
  achievement_date: "2024-01-01",
  description: null, // deskripsi kosong
  notes: ["Hanya tahun yang tercantum di PDF, tanggal diisi 1 Januari."],
  ...over,
});

// Pembuat pratinjau: hanya penghargaan yang diisi, bagian lain kosong.
const preview = (achievements: PreviewAchievement[]): ImportPreview => ({
  profile: { full_name: null, current_title: null, location: null, linkedin_url: null }, // profil kosong
  experiences: [],
  education: [],
  certifications: [],
  achievements, // penghargaan dari parameter
  skills: [],
  meta: { method: "ai", model: "test", pages: 1, truncated: false, dropped: 0 },
  warnings: [],
});

// Pembuat profil 'sudah ada' dari EMPTY_EXISTING.
const existing = (over: Partial<ExistingProfile> = {}): ExistingProfile => ({ ...EMPTY_EXISTING, ...over });

// ---------------------------------------------------------------------------------------------
// respons server
// ---------------------------------------------------------------------------------------------

// Tes: respons server dibaca; item tanpa judul atau berjenis asing dibuang; jumlah yang dibuang ikut dihitung.
test("parseImportPreview: achievements dibaca; item tanpa judul atau dengan jenis asing dibuang; meta.dropped.achievements ikut dihitung", () => {
  const ok = parseImportPreview({ // respons contoh berisi campuran item sah dan kotor
    success: true,
    preview: {
      achievements: [ // daftar penghargaan mentah
        { title: "  Best Paper Award at Simulasi ", category: "award", issuer: " KONFIK ", achievement_date: "2024-01-01", description: "", notes: ["catatan", 7] }, // item sah dengan spasi berlebih dan catatan campuran
        { title: "Dashboard Design for Job Seekers", category: "publication" },
        { title: "", category: "award" }, // item tanpa kategori valid ditandai dari sini
        { title: "Paten Karangan", category: "patent" }, // item kosong judul
        { category: "award" },
        "bukan objek",
        null,
      ],
      meta: { method: "ai", model: "m", pages: 1, truncated: false, dropped: { experiences: 1, education: 0, certifications: 0, achievements: 3, skills: 2 } }, // meta.dropped berupa objek per bagian
    },
  });
  assert.ok(ok); // respons harus terbaca
  assert.equal(ok!.meta.dropped, 6, "semua bagian dijumlahkan, termasuk achievements"); // semua bagian dijumlahkan: 1 + 0 + 0 + 3 + 2 = 6
  assert.deepEqual(ok!.achievements, [ // hanya dua item sah yang tersisa, sudah dirapikan
    { title: "Best Paper Award at Simulasi", category: "award", issuer: "KONFIK", achievement_date: "2024-01-01", description: null, url: null, notes: ["catatan"] },
    { title: "Dashboard Design for Job Seekers", category: "publication", issuer: null, achievement_date: null, description: null, url: null, notes: [] },
  ]);
  // respons lama tanpa achievements tetap terbaca
  assert.deepEqual(parseImportPreview({ success: true, preview: { experiences: [] } })!.achievements, []); // respons lama tanpa achievements tetap terbaca (daftar kosong)
  assert.deepEqual(parseImportPreview({ success: true, preview: { achievements: "bukan daftar" } })!.achievements, []); // achievements bukan daftar: daftar kosong
});

// ---------------------------------------------------------------------------------------------
// validator
// ---------------------------------------------------------------------------------------------

// Tes: baris sah dirapikan; kosong menjadi null; tanggal dinormalkan ke tanggal 1; is_featured false.
test("validateAchievement: baris sah dirapikan (spasi, kosong menjadi null, tanggal YYYY-MM-01, is_featured false)", () => {
  assert.deepEqual(
    validateAchievement({ title: "  Best Paper Award at Simulasi ", category: "award", issuer: " KONFIK ", achievement_date: "2024-03-15", description: " Catatan " }, NOW), // masukan kotor dengan spasi
    { ok: true, row: { title: "Best Paper Award at Simulasi", category: "award", issuer: "KONFIK", achievement_date: "2024-03-01", description: "Catatan", is_featured: false } }, // hasil: baris bersih, tanggal 2024-03-01
  );
  assert.deepEqual(
    validateAchievement({ title: "Dashboard Design for Job Seekers", category: "publication", issuer: "", achievement_date: "", description: null }, NOW), // tanpa penyelenggara dan tanggal
    { ok: true, row: { title: "Dashboard Design for Job Seekers", category: "publication", issuer: null, achievement_date: null, description: null, is_featured: false } },
  );
  assert.equal(validateAchievement({ title: "x", category: "award", issuer: null, achievement_date: "2026-11-01", description: null }, NOW).ok, true, "bulan ini sah"); // tanggal bulan ini masih sah
  assert.equal(validateAchievement({ title: "x", category: "award", issuer: null, achievement_date: "1950-01-01", description: null }, NOW).ok, true, "batas bawah 1950"); // batas bawah tahun 1950 sah
});

// Tes: judul kosong atau panjang, jenis asing, batas penyelenggara dan deskripsi, serta tanggal rusak, lama, atau masa depan ditolak dengan alasan.
test("validateAchievement: judul kosong atau terlalu panjang, jenis asing, penyelenggara dan deskripsi terlalu panjang, tanggal rusak, lama, atau di masa depan ditolak dengan alasan", () => {
  const base = { title: "Judul", category: "award", issuer: null, achievement_date: null, description: null }; // dasar yang sah, tiap tes menimpa satu kolom
  const reason = (over: Record<string, unknown>) => { // helper: kembalikan 'ok' atau alasan penolakan
    const r = validateAchievement({ ...base, ...over }, NOW); // jalankan validator dengan kolom yang ditimpa
    return r.ok ? "ok" : r.reason;
  };
  assert.match(reason({ title: "   " }), /Judul kosong/); // judul spasi: ditolak
  assert.match(reason({ title: undefined }), /Judul kosong/);
  assert.match(reason({ title: "x".repeat(ACHIEVEMENT_TITLE_MAX + 1) }), /Judul maksimal 200/); // judul 201 karakter: ditolak
  assert.equal(reason({ title: "x".repeat(ACHIEVEMENT_TITLE_MAX) }), "ok"); // judul tepat 200 karakter: diterima
  assert.match(reason({ category: "patent" }), /penghargaan atau publikasi/); // jenis 'patent' ditolak
  assert.match(reason({ category: undefined }), /penghargaan atau publikasi/);
  assert.match(reason({ issuer: "i".repeat(ACHIEVEMENT_ISSUER_MAX + 1) }), /Penyelenggara maksimal 120/);
  assert.match(reason({ description: "d".repeat(ACHIEVEMENT_DESCRIPTION_MAX + 1) }), /Deskripsi maksimal 2000/);
  assert.match(reason({ achievement_date: "kemarin" }), /Tanggal tidak valid/); // tanggal bukan angka: ditolak
  assert.match(reason({ achievement_date: "2024-13-01" }), /Tanggal tidak valid/);
  assert.match(reason({ achievement_date: "1949-12-01" }), /sebelum 1950/); // sebelum 1950: ditolak
  assert.match(reason({ achievement_date: "2026-12-01" }), /masa depan/); // bulan depan: masa depan, ditolak
  assert.match(reason({ achievement_date: "2031-01-01" }), /masa depan/); // jauh di masa depan: ditolak
});

// ---------------------------------------------------------------------------------------------
// rencana: pemetaan, duplikat, validasi
// ---------------------------------------------------------------------------------------------

// Tes: seksi penghargaan berada sesudah sertifikasi dan sebelum skill.
test("rencana: seksi achievements ada di urutan sesudah sertifikasi dan sebelum skill", () => {
  assert.deepEqual([...SECTION_KEYS], ["basic", "experiences", "education", "certifications", "achievements", "skills"]); // urutan kunci seksi
  assert.deepEqual(buildImportPlan(preview([]), EMPTY_EXISTING, NOW).achievements, []); // pratinjau kosong menghasilkan daftar kosong
});

// Tes: pemetaan pratinjau ke baris achievements (award atau publication, penyelenggara, tanggal, deskripsi), plus detail dan catatan untuk pengguna.
test("pemetaan pratinjau ke baris achievements: award dan publication, penyelenggara, tanggal, deskripsi; detail dan catatan untuk pengguna", () => {
  const plan = buildImportPlan( // rencana dari empat penghargaan contoh
    preview([
      ach(), // penghargaan bawaan
      ach({ title: "3rd Place Winner of Hackathon (Smart City Category)", issuer: null, achievement_date: "2023-03-01", notes: [] }),
      ach({ title: "A Study of Caching on Mobile Learning", category: "publication", issuer: "Jurnal Fiktif", achievement_date: "2024-05-01", description: "Penulis: Tokoh Sintetis", notes: [] }),
      ach({ title: "Beasiswa Unggulan Fiktif Angkatan 2022", issuer: null, achievement_date: null, notes: [] }),
    ]),
    EMPTY_EXISTING,
    NOW,
  );
  assert.deepEqual(plan.achievements.map((i) => [i.key, i.status, i.title, i.detail]), [ // kolom [key, status, judul, detail] tiap item
    ["ach:0", "new", "Best Paper Award at Simulasi", "Penghargaan · KONFIK · Jan 2024"],
    ["ach:1", "new", "3rd Place Winner of Hackathon (Smart City Category)", "Penghargaan · Mar 2023"],
    ["ach:2", "new", "A Study of Caching on Mobile Learning", "Publikasi · Jurnal Fiktif · Mei 2024"],
    ["ach:3", "new", "Beasiswa Unggulan Fiktif Angkatan 2022", "Penghargaan"],
  ]);
  assert.deepEqual(plan.achievements[0].notes, ["Hanya tahun yang tercantum di PDF, tanggal diisi 1 Januari."], "catatan server diteruskan ke dialog"); // catatan dari server diteruskan ke dialog
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // pilihan bawaan menjadi muatan tulis
  assert.deepEqual(sel.achievements, [ // baris yang akan ditulis persis seperti pratinjau
    { title: "Best Paper Award at Simulasi", category: "award", issuer: "KONFIK", achievement_date: "2024-01-01", description: null, is_featured: false },
    { title: "3rd Place Winner of Hackathon (Smart City Category)", category: "award", issuer: null, achievement_date: "2023-03-01", description: null, is_featured: false },
    { title: "A Study of Caching on Mobile Learning", category: "publication", issuer: "Jurnal Fiktif", achievement_date: "2024-05-01", description: "Penulis: Tokoh Sintetis", is_featured: false },
    { title: "Beasiswa Unggulan Fiktif Angkatan 2022", category: "award", issuer: null, achievement_date: null, description: null, is_featured: false },
  ]);
  assert.equal(selectionSize(sel), 4); // empat item terpilih
});

// Tes: duplikat dideteksi dari judul tanpa peduli huruf besar, spasi, tanda baca; baris database berjudul null tidak membuat galat.
test("duplikat: judul sama tanpa peduli huruf besar, spasi, dan tanda baca = Sudah ada; judul lain tetap baru; baris database dengan judul null tidak error", () => {
  const plan = buildImportPlan( // rencana dari tiga penghargaan
    preview([ach(), ach({ title: "Dean's List Award Semester 3", issuer: null }), ach({ title: "Juara 2 Lomba Karya Tulis Ilmiah", issuer: null })]),
    existing({ achievements: [{ title: "best paper  AWARD at simulasi" }, { title: "DEAN'S LIST AWARD, Semester 3" }, { title: null }, {}] }), // profil sudah punya judul serupa, judul null, dan objek kosong
    NOW,
  );
  assert.deepEqual(plan.achievements.map((i) => i.status), ["duplicate", "duplicate", "new"]); // dua duplikat, satu baru
  assert.match(plan.achievements[0].reason, /sudah ada/i); // alasan menyebut 'sudah ada'
  assert.equal(plan.achievements[0].row, null); // duplikat tidak punya baris tulis
  assert.deepEqual(selectionFromPlan(plan, new Set(plan.achievements.map((i) => i.key))).achievements.map((r) => r.title), ["Juara 2 Lomba Karya Tulis Ilmiah"], "duplikat tidak ikut ditulis walau dipaksa masuk pilihan"); // duplikat tidak ikut ditulis walau dipaksa masuk pilihan
});

// Tes: judul kembar di PDF yang sama: yang kedua ditandai duplikat, tidak ditulis dua kali.
test("duplikat di dalam PDF yang sama: judul kembar kedua ditandai Sudah ada, bukan ditulis dua kali", () => {
  const plan = buildImportPlan(preview([ach(), ach({ category: "publication" }), ach({ title: "Judul Lain" })]), EMPTY_EXISTING, NOW); // tiga item, dua berjudul sama
  assert.deepEqual(plan.achievements.map((i) => i.status), ["new", "duplicate", "new"]); // status: new, duplicate, new
});

// Tes: tanggal masa depan, judul terlalu panjang, jenis asing, dan tahun terlalu lama ditandai invalid dan tidak pernah ditulis.
test("validasi: tanggal masa depan, judul terlalu panjang, dan jenis asing ditandai tidak valid dan tidak pernah ditulis", () => {
  const plan = buildImportPlan( // lima item, empat bermasalah
    preview([
      ach({ title: "Dari Masa Depan", achievement_date: "2027-01-01" }), // tanggal 2027
      ach({ title: "x".repeat(ACHIEVEMENT_TITLE_MAX + 1) }), // judul 201 karakter
      ach({ title: "Jenis Asing", category: "patent" as never }), // jenis patent
      ach({ title: "Tahun Terlalu Lama", achievement_date: "1900-01-01" }),
      ach({ title: "Sah" }),
    ]),
    EMPTY_EXISTING,
    NOW,
  );
  assert.deepEqual(plan.achievements.map((i) => i.status), ["invalid", "invalid", "invalid", "invalid", "new"]); // empat invalid, satu new
  assert.match(plan.achievements[0].reason, /masa depan/); // alasan masa depan
  assert.match(plan.achievements[1].reason, /Judul maksimal 200/);
  assert.match(plan.achievements[2].reason, /penghargaan atau publikasi/);
  assert.match(plan.achievements[3].reason, /sebelum 1950/);
  const everything = new Set(plan.achievements.map((i) => i.key)); // pilih semua, termasuk yang invalid
  assert.deepEqual(selectionFromPlan(plan, everything).achievements.map((r) => r.title), ["Sah"]); // hanya 'Sah' yang ditulis
});

// Tes: pilihan bawaan mencentang item baru; centang per item dan per seksi; hitungan sama dengan ukuran pilihan.
test("pilihan: bawaan mencentang item baru; centang per item dan per seksi; hitungan sama dengan ukuran pilihan", () => {
  const plan = buildImportPlan(preview([ach({ title: "A1" }), ach({ title: "A2" }), ach({ title: "A3" })]), existing({ achievements: [{ title: "a3" }] }), NOW); // tiga item, satu sudah ada (a3)
  const all = defaultSelection(plan); // pilihan bawaan
  assert.deepEqual([...all].sort(), ["ach:0", "ach:1"]); // hanya dua item baru tercentang
  assert.equal(countSelected(plan, all), selectionSize(selectionFromPlan(plan, all))); // countSelected sama dengan selectionSize
  assert.deepEqual(selectionFromPlan(plan, toggleItem(plan, "ach:0", all)).achievements.map((r) => r.title), ["A2"]); // cabut centang ach:0 tinggal A2
  assert.equal(toggleItem(plan, "ach:2", all).has("ach:2"), false, "duplikat tidak bisa dicentang"); // duplikat tidak bisa dicentang
  assert.equal(setSectionSelection(plan, "achievements", new Set(), true).size, 2); // centang seluruh seksi: 2 item
  assert.equal(setSectionSelection(plan, "achievements", all, false).size, 0); // cabut seluruh seksi: 0
});

// ---------------------------------------------------------------------------------------------
// penulisan
// ---------------------------------------------------------------------------------------------

// Penulis palsu: mencatat panggilan ke daftar calls, menunda 1 ms (meniru I/O), dan gagal bila failOn bernilai true.
function fakeWriter(failOn: (kind: string, row: any) => boolean = () => false) {
  const calls: Array<{ kind: string; row: any }> = []; // catatan panggilan
  const make = (kind: string) => async (row: any) => { // pembuat fungsi tulis per jenis
    await new Promise((r) => setTimeout(r, 1));
    calls.push({ kind, row }); // catat panggilan
    if (failOn(kind, row)) throw new Error(`gagal ${kind}`); // simulasi galat database
    return { ...row, id: `${kind}-${calls.length}` };
  };
  const writer: ImportWriter = { // objek writer sesuai tipe ImportWriter
    upsertProfile: async () => {},
    createExperience: make("experience"),
    createEducation: make("education"),
    createCertification: make("certification"),
    createAchievement: make("achievement"),
    createSkill: make("skill"),
  };
  return { writer, calls };
}

// Tes: penghargaan ditulis sesudah sertifikasi dan sebelum skill; baris persis seperti rencana; hasil dihitung dan diringkas.
test("applyImport: achievements ditulis sesudah sertifikasi dan sebelum skill; baris persis seperti rencana; hasil dihitung", async () => {
  const p = preview([ach(), ach({ title: "Dashboard Design for Job Seekers", category: "publication" })]); // dua penghargaan
  p.certifications = [{ name: "AWS Certified Cloud Practitioner", issuer: "" }]; // plus satu sertifikasi
  p.skills = [{ name: "Python", category: "technical", proficiency_level: 3 }];
  const plan = buildImportPlan(p, EMPTY_EXISTING, NOW); // rencana dari pratinjau
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  const f = fakeWriter(); // penulis palsu
  const result = await applyImport(sel, f.writer); // jalankan impor
  assert.deepEqual(f.calls.map((c) => c.kind), ["certification", "achievement", "achievement", "skill"]); // urutan panggilan: sertifikasi, dua penghargaan, skill
  assert.deepEqual(f.calls.filter((c) => c.kind === "achievement").map((c) => c.row), sel.achievements); // baris penghargaan yang ditulis sama dengan pilihan
  assert.equal(result.added.achievements, 2); // dua penghargaan tertambah
  assert.equal(result.created.achievements.length, 2);
  assert.equal(addedTotal(result), 4); // total tertambah 4
  assert.deepEqual(summarizeCommit(result), { kind: "success", message: "Ditambahkan ke profil: 1 sertifikasi, 2 penghargaan dan publikasi, 1 skill." }); // pesan ringkasan sukses lengkap
});

// Tes: satu penghargaan yang gagal tidak menghentikan yang lain; kegagalan dilaporkan dengan judulnya.
test("applyImport: satu penghargaan gagal tidak menghentikan yang lain; kegagalan dilaporkan dengan judulnya", async () => {
  const plan = buildImportPlan(preview([ach({ title: "A1" }), ach({ title: "A2" }), ach({ title: "A3" })]), EMPTY_EXISTING, NOW); // tiga penghargaan
  const f = fakeWriter((kind, row) => kind === "achievement" && row.title === "A2"); // penulis palsu menggagalkan hanya A2
  const result = await applyImport(selectionFromPlan(plan, defaultSelection(plan)), f.writer);
  assert.equal(result.added.achievements, 2); // dua berhasil
  assert.deepEqual(result.failed.map((x) => [x.section, x.label]), [["penghargaan", "A2"]]); // kegagalan mencatat bagian dan judul
  const s = summarizeCommit(result);
  assert.equal(s.kind, "partial"); // ringkasan berstatus partial
  assert.match(s.message, /2 penghargaan dan publikasi/);
  assert.match(s.message, /1 item belum tersimpan/);
});

// Tes: bila tidak ada penghargaan terpilih, createAchievement tidak dipanggil.
test("applyImport: tanpa penghargaan terpilih, createAchievement tidak dipanggil", async () => {
  const plan = buildImportPlan(preview([ach()]), EMPTY_EXISTING, NOW); // satu penghargaan, tetapi pilihan kosong
  const f = fakeWriter();
  await applyImport(selectionFromPlan(plan, new Set()), f.writer); // tulis dengan pilihan kosong
  assert.equal(f.calls.length, 0); // tidak ada panggilan sama sekali
});

// ---------------------------------------------------------------------------------------------
// data demo
// ---------------------------------------------------------------------------------------------

// Tes data demo: pratinjau demo lolos pembaca respons; satu sudah ada di profil demo, sisanya baru.
test("data demo: pratinjau demo memuat achievements yang lolos pembaca respons; satu sudah ada di profil demo, sisanya baru", () => {
  const parsed = parseImportPreview({ success: true, preview: mockLinkedInImportPreview }); // bungkus data demo seperti respons server
  assert.ok(parsed);
  assert.equal(parsed!.achievements.length, mockLinkedInImportPreview.achievements.length); // jumlah penghargaan sama dengan sumber demo
  assert.deepEqual(parsed!.achievements.map((a) => a.category), ["award", "award", "publication"]); // kategori: dua award, satu publication
  const plan = buildImportPlan(parsed!, existing({ achievements: mockAchievements }), NOW); // rencana terhadap profil demo
  assert.deepEqual(plan.achievements.map((i) => i.status), ["duplicate", "new", "new"]); // satu duplikat, dua baru
  assert.deepEqual(mockLinkedInImportPreview.meta.dropped, { experiences: 0, education: 0, certifications: 0, achievements: 0, skills: 0 }); // tidak ada item yang dibuang
});
