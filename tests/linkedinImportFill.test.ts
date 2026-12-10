// Tes unit untuk src/lib/linkedinImport.ts: rencana impor (buildImportPlan), pemilihan item, penulisan (applyImport), dan ringkasan hasil.
// Fokus berkas ini: impor ulang PDF/CV yang membawa deskripsi harus MELENGKAPI baris penghargaan yang sudah ada (status update), bukan menambah duplikat, dan hanya mengisi kolom yang masih kosong.
// Jalankan: node --test pada file tes ini. Data fixture sintetis (nama, lembaga, URL contoh), bukan data pengguna.
// Konsep: writer palsu (fake) menggantikan Supabase supaya tes mencatat panggilan tulis tanpa database; mirip Http::fake() atau mock repository di Laravel.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_EXISTING, // profil kosong, dasar untuk membuat profil 'sudah ada' di tes
  addedTotal, // total baris yang ditambahkan sesudah impor
  applyImport, // menerapkan pilihan pengguna lewat writer
  buildImportPlan, // membuat rencana impor: setiap item berstatus new, update, atau duplicate
  countSelected, // menghitung jumlah item terpilih
  defaultSelection, // pilihan bawaan (semua item yang layak dicentang)
  emptyCommit, // hasil commit kosong
  parseImportPreview, // mengurai respons server menjadi pratinjau bertipe
  selectionFromPlan, // pilihan dari rencana, dipakai saat menulis
  selectionSize, // ukuran pilihan
  setSectionSelection, // mencentang atau mencabut satu bagian
  summarizeCommit, // ringkasan hasil commit untuk pesan ke pengguna
  toggleItem, // toggle satu item
  type ExistingProfile, // tipe profil yang sudah ada
  type ImportPreview, // tipe pratinjau hasil baca PDF
  type ImportWriter, // tipe penulis ke database (diganti palsu di tes)
  type PreviewAchievement, // tipe satu penghargaan di pratinjau
} from "../src/lib/linkedinImport.ts";

// Laporan produksi: 15 penghargaan pemilik hasil impor 23 November berjudul lengkap, tetapi hanya satu yang punya
// deskripsi. Impor ulang CV yang kini membawa deskripsi harus MELENGKAPI baris yang sudah ada (bukan menambah
// duplikat), dan hanya kolom yang masih kosong. Data SINTETIS.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu tetap agar tes deterministik

// Pembuat penghargaan contoh; parameter 'over' menimpa kolom tertentu di tiap tes.
const ach = (over: Partial<PreviewAchievement> = {}): PreviewAchievement => ({
  title: "Juara 1 Lomba Karya Tulis Ilmiah Nasional", // judul tetap
  category: "award", // kategori penghargaan
  issuer: null,
  achievement_date: "2024-01-01",
  description: "Diikuti 120 tim dari 40 perguruan tinggi.", // deskripsi dari PDF
  url: null,
  notes: [],
  ...over, // sisipkan penimpaan
});

// Pembuat pratinjau: hanya penghargaan dan pendidikan yang dipakai, bagian lain kosong.
const preview = (achievements: PreviewAchievement[], education: ImportPreview["education"] = []): ImportPreview => ({
  profile: { full_name: null, current_title: null, location: null, linkedin_url: null }, // profil kosong
  experiences: [],
  education, // pengalaman kosong
  certifications: [],
  achievements, // penghargaan dari parameter
  skills: [],
  meta: { method: "ai", model: "test", pages: 1, truncated: false, dropped: 0 }, // metadata pembacaan PDF contoh
  warnings: [],
});

// Pembuat profil 'sudah ada' berisi penghargaan tertentu.
const existing = (achievements: ExistingProfile["achievements"]): ExistingProfile => ({ ...EMPTY_EXISTING, achievements });

// Tes: judul sama (huruf besar kecil tidak dibedakan) dan deskripsi di profil kosong menghasilkan status update, dengan kolom kosong diisi.
test("judul sama, deskripsi di profil kosong: status update (bukan duplikat dan bukan baris baru) dengan kolom kosong yang diisi", () => {
  const plan = buildImportPlan(preview([ach()]), existing([{ id: "a1", title: "juara 1 lomba karya tulis ilmiah nasional", description: null, issuer: null, achievement_date: null, url: null }]), NOW); // profil punya a1 dengan deskripsi dan tanggal kosong
  const [item] = plan.achievements; // ambil satu-satunya item penghargaan dari rencana
  assert.equal(item.status, "update"); // status update (bukan duplicate atau new)
  assert.equal(item.row, null, "tidak ada baris baru"); // tidak ada baris baru, hanya melengkapi
  assert.deepEqual(item.fill, { id: "a1", patch: { description: "Diikuti 120 tim dari 40 perguruan tinggi.", achievement_date: "2024-01-01" } }); // isi patch: deskripsi dan tanggal dari PDF
  assert.match(item.detail, /Melengkapi deskripsi, tanggal dari PDF/); // keterangan item menjelaskan apa yang dilengkapi
});

// Tes: hanya kolom kosong yang diisi; kolom yang sudah terisi pengguna tidak boleh ditimpa.
test("hanya kolom kosong yang diisi: deskripsi, penyelenggara, tanggal, dan tautan yang sudah terisi tidak ditimpa", () => {
  const p = preview([ach({ issuer: "Kementerian Fiktif", url: "https://lomba.example.org/juara" })]); // PDF membawa penyelenggara dan tautan
  const full = buildImportPlan(p, existing([{ id: "a1", title: "Juara 1 Lomba Karya Tulis Ilmiah Nasional", description: "Tulisan saya sendiri", issuer: "Kemdikbud", achievement_date: "2023-05-01", url: "https://saya.example.org" }]), NOW); // profil sudah lengkap semua kolom
  assert.equal(full.achievements[0].status, "duplicate", "semua kolom sudah terisi: tidak ada yang ditawarkan"); // semua terisi: tidak ada yang ditawarkan, jadi duplicate
  assert.equal(full.achievements[0].fill, undefined);

  const partial = buildImportPlan(p, existing([{ id: "a1", title: "Juara 1 Lomba Karya Tulis Ilmiah Nasional", description: "Tulisan saya sendiri", issuer: "", achievement_date: "2023-05-01", url: "  " }]), NOW); // profil: penyelenggara dan tautan kosong atau hanya spasi
  assert.equal(partial.achievements[0].status, "update"); // sekarang status update
  assert.deepEqual(partial.achievements[0].fill, { id: "a1", patch: { issuer: "Kementerian Fiktif", url: "https://lomba.example.org/juara" } }, "deskripsi dan tanggal milik pengguna dibiarkan"); // patch hanya penyelenggara dan tautan; deskripsi dan tanggal pengguna dibiarkan
});

// Tes: PDF tanpa isi baru tetap duplikat; baris tanpa id tidak bisa diperbarui.
test("PDF tanpa isi baru untuk kolom yang kosong tetap duplikat; baris tanpa id tidak bisa diperbarui", () => {
  const noExtra = ach({ description: null, achievement_date: null }); // PDF tanpa deskripsi dan tanggal
  assert.equal(buildImportPlan(preview([noExtra]), existing([{ id: "a1", title: noExtra.title }]), NOW).achievements[0].status, "duplicate"); // tidak ada yang bisa diisi: duplicate
  assert.equal(buildImportPlan(preview([ach()]), existing([{ title: ach().title, description: "" }]), NOW).achievements[0].status, "duplicate", "tanpa id tidak ada yang bisa diperbarui"); // baris profil tanpa id: tidak ada target pembaruan, jadi duplicate
});

// Tes: nilai dari PDF divalidasi sebelum dipakai (deskripsi terlalu panjang, tanggal masa depan, tautan javascript ditolak).
test("nilai dari PDF divalidasi: deskripsi terlalu panjang, tanggal masa depan, dan tautan bukan http(s) tidak ikut", () => {
  const plan = buildImportPlan( // bangun rencana dengan nilai buruk
    preview([ach({ description: "x".repeat(2001), achievement_date: "2030-01-01", url: "javascript:alert(1)", issuer: "Kementerian Fiktif" })]), // deskripsi 2001 karakter, tanggal 2030, tautan javascript:, penyelenggara wajar
    existing([{ id: "a1", title: ach().title }]),
    NOW,
  );
  assert.deepEqual(plan.achievements[0].fill, { id: "a1", patch: { issuer: "Kementerian Fiktif" } }); // hanya penyelenggara yang lolos validasi
});

// Tes: dua penghargaan berjudul sama; yang sudah lengkap dilewati, yang kosong dilengkapi, tiap baris hanya diisi sekali.
test("dua baris dengan judul sama: yang sudah punya deskripsi dilewati, yang kosong dilengkapi; satu baris tidak diisi dua kali", () => {
  const rows = [ // dua baris profil dengan judul sama
    { id: "a1", title: ach().title, description: "Sudah ada", issuer: "X", achievement_date: "2024-01-01", url: "https://a.example.org" },
    { id: "a2", title: ach().title, description: null },
  ];
  const plan = buildImportPlan(preview([ach(), ach()]), existing(rows), NOW); // PDF membawa dua penghargaan identik
  assert.deepEqual(plan.achievements.map((i) => [i.status, i.fill?.id ?? null]), [["update", "a2"], ["duplicate", null]]); // hasil: a2 diperbarui, yang kedua duplikat
});

// Tes: judul baru di PDF menjadi baris baru, termasuk tautannya.
test("judul baru di PDF tetap menjadi baris baru, dan tautan ikut ke baris itu", () => {
  const plan = buildImportPlan(preview([ach({ title: "Beasiswa Unggulan Fiktif", url: "https://beasiswa.example.org/penerima" })]), existing([{ id: "a1", title: "Penghargaan Lain" }]), NOW); // PDF punya penghargaan beda judul dengan tautan
  const [item] = plan.achievements;
  assert.equal(item.status, "new"); // status new
  assert.equal(item.row?.url, "https://beasiswa.example.org/penerima"); // tautan ikut ke baris baru
  assert.equal(item.row?.description, "Diikuti 120 tim dari 40 perguruan tinggi.");
});

// Tes: pembacaan respons server; tautan penghargaan dirapikan, server lama tanpa tautan menghasilkan null.
test("parseImportPreview: url penghargaan dibaca; server lama tanpa url menghasilkan null", () => {
  const p = parseImportPreview({ // respons contoh dengan satu tautan berspasi dan satu tanpa tautan
    success: true,
    preview: { achievements: [{ title: "A", category: "award", url: " https://x.example.org " }, { title: "B", category: "award" }] }, // dua penghargaan A dan B
  });
  assert.deepEqual(p!.achievements.map((a) => a.url), ["https://x.example.org", null]); // hasil: tautan dipangkas, yang tanpa tautan null
});

// Tes: item update tercentang bawaan, bisa dicabut, dihitung, dan keluar sebagai achievementFills (pembaruan) bukan achievements (baris baru).
test("pilihan: item update tercentang bawaan, bisa dicabut, dihitung, dan keluar sebagai achievementFills (bukan achievements)", () => {
  const plan = buildImportPlan(preview([ach(), ach({ title: "Penghargaan Baru Fiktif" })]), existing([{ id: "a1", title: ach().title }]), NOW); // satu update (judul ada di profil) dan satu penghargaan baru
  const all = defaultSelection(plan); // pilihan bawaan
  assert.deepEqual([...all].sort(), ["ach:0", "ach:1"]); // kedua item tercentang
  assert.equal(countSelected(plan, all), 2);
  const sel = selectionFromPlan(plan, all); // ubah pilihan menjadi muatan penulisan
  assert.equal(sel.achievements.length, 1);
  assert.deepEqual(sel.achievementFills.map((f) => f.id), ["a1"]); // pembaruan bagi a1
  assert.equal(selectionSize(sel), 2);

  const off = toggleItem(plan, "ach:0", all); // cabut centang item pertama
  assert.equal(selectionFromPlan(plan, off).achievementFills.length, 0, "dicabut = tidak ditulis"); // yang dicabut tidak ditulis
  assert.deepEqual([...setSectionSelection(plan, "achievements", new Set(), true)].sort(), ["ach:0", "ach:1"]); // centang semua di satu bagian
  assert.equal(selectionFromPlan(plan, new Set()).achievementFills.length, 0, "tanpa centang tidak ada yang ditulis");
});

// Penulis palsu: mencatat setiap panggilan create/update ke daftar calls tanpa menyentuh database; failUpdate memaksa pembaruan gagal.
function fakeWriter(failUpdate = false) {
  const calls: Array<{ kind: string; arg: unknown }> = []; // daftar catatan panggilan
  const writer: ImportWriter = { // objek writer sesuai tipe ImportWriter
    upsertProfile: async () => {},
    createExperience: async (r) => r,
    createEducation: async (r) => r,
    createCertification: async (r) => r,
    createAchievement: async (r) => { // pembuatan penghargaan dicatat
      calls.push({ kind: "create", arg: r });
      return r;
    },
    updateAchievement: async (id, patch) => { // pembaruan dicatat
      calls.push({ kind: "update", arg: { id, patch } });
      if (failUpdate) throw new Error("gagal memperbarui"); // simulasi galat database
      return { id, ...patch };
    },
    createSkill: async (r) => r,
  };
  return { writer, calls };
}

// Tes: applyImport hanya mengirim kolom di patch, tanpa membuat baris baru, lalu dihitung dan diringkas.
test("applyImport: memperbarui baris yang ada hanya dengan kolom di patch, tanpa membuat baris baru; dihitung dan diringkas", async () => {
  const plan = buildImportPlan(preview([ach()]), existing([{ id: "a1", title: ach().title }]), NOW); // rencana dengan satu pembaruan
  const f = fakeWriter();
  const result = await applyImport(selectionFromPlan(plan, defaultSelection(plan)), f.writer); // jalankan impor dengan penulis palsu
  assert.deepEqual(f.calls, [{ kind: "update", arg: { id: "a1", patch: { description: "Diikuti 120 tim dari 40 perguruan tinggi.", achievement_date: "2024-01-01" } } }]); // cek: tepat satu panggilan update berisi patch
  assert.deepEqual(result.filled.achievements.map((x) => x.id), ["a1"]); // cek: hasil mencatat pengisian pada a1
  assert.equal(result.added.achievements, 0);
  assert.equal(addedTotal(result), 1, "memicu penyegaran tampilan di halaman"); // cek: total tertambah 1 (memicu segarkan tampilan)
  assert.deepEqual(summarizeCommit(result), { kind: "success", message: "Ditambahkan ke profil: 1 penghargaan dilengkapi." }); // cek: pesan ringkasan sukses
});

// Tes: pembaruan yang gagal dilaporkan dan tidak dihitung sebagai tersimpan.
test("applyImport: pembaruan yang gagal dilaporkan dan tidak dihitung sebagai tersimpan", async () => {
  const plan = buildImportPlan(preview([ach()]), existing([{ id: "a1", title: ach().title }]), NOW);
  const result = await applyImport(selectionFromPlan(plan, defaultSelection(plan)), fakeWriter(true).writer); // penulis palsu dibuat gagal saat update
  assert.equal(result.filled.achievements.length, 0); // tidak ada yang tercatat terisi
  assert.equal(addedTotal(result), 0);
  assert.equal(result.failed[0].section, "penghargaan"); // galat dilaporkan pada bagian penghargaan
  assert.match(result.failed[0].label, /deskripsi/);
  assert.equal(summarizeCommit(result).kind, "failed"); // ringkasan berstatus failed
});

// Tes: emptyCommit membawa filled kosong; tanpa pilihan, updateAchievement tidak dipanggil.
test("emptyCommit membawa filled kosong; tanpa pilihan updateAchievement tidak dipanggil", async () => {
  assert.deepEqual(emptyCommit().filled, { achievements: [] }); // bentuk commit kosong
  const plan = buildImportPlan(preview([ach()]), existing([{ id: "a1", title: ach().title }]), NOW);
  const f = fakeWriter();
  await applyImport(selectionFromPlan(plan, new Set()), f.writer); // pilihan kosong
  assert.equal(f.calls.length, 0); // tidak ada panggilan tulis
});

// ───────────────────────────────────────────────────────────── pendidikan yang masih berjalan

// Tes: pendidikan yang masih berjalan (tanpa tahun lulus) menjadi baris baru dengan is_current true dan end_year null.
test("pendidikan masih berjalan (is_current true, tanpa tahun lulus): status new, baris is_current true dan end_year null", () => {
  const edu = { institution: "Universitas Kristen Duta Wacana", degree: "S1", field_of_study: "Sistem Informasi", start_year: 2022, end_year: null, is_current: true, gpa: 3.75, max_gpa: 4, notes: [] }; // data pendidikan UKDW contoh dengan IPK
  const plan = buildImportPlan(preview([], [edu]), EMPTY_EXISTING, NOW);
  assert.equal(plan.education[0].status, "new"); // status new
  assert.match(plan.education[0].detail, /2022 - Sekarang/); // keterangan menampilkan '2022 - Sekarang'
  assert.match(plan.education[0].detail, /IPK 3,75\/4/);
  const [row] = selectionFromPlan(plan, defaultSelection(plan)).education;
  assert.deepEqual([row.start_year, row.end_year, row.is_current, row.gpa, row.max_gpa], [2022, null, true, 3.75, 4]); // kolom baris tersimpan sesuai
});

// Tes: end_year null dari JSON server tetap sah lewat pembacaan pratinjau.
test("pendidikan masih berjalan lewat parseImportPreview: end_year null dari JSON server tetap sah", () => {
  const p = parseImportPreview({ // respons server contoh
    success: true,
    preview: { education: [{ institution: "Universitas Kristen Duta Wacana", degree: "S1", field_of_study: "Sistem Informasi", start_year: 2022, end_year: null, is_current: true, gpa: 3.75, max_gpa: 4, notes: [] }] },
  });
  assert.deepEqual(p!.education.map((e) => [e.start_year, e.end_year, e.is_current]), [[2022, null, true]]); // tahun akhir null dipertahankan
  assert.equal(buildImportPlan(p!, EMPTY_EXISTING, NOW).education[0].status, "new"); // rencana tetap berstatus new
});
