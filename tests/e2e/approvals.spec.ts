// Spec e2e Playwright untuk halaman Persetujuan (src/routes/approvals.tsx): kartu menunggu, kartu pertanyaan agen, kartu kode keamanan, dan alur lain di bawahnya. Backend Fastify dan Supabase dipalsukan, sedangkan kode aplikasi berjalan sungguhan di browser.
// Konsep: fixture test (app, backend, guard) dipasang helper proyek. backend mencatat panggilan (callsTo) dan penulisan REST (restWrites), dan guard mengawasi navigasi, pesan konsol, serta permintaan jaringan untuk mencegah kebocoran kode atau token.
// Padanan Laravel: Laravel Dusk dengan Http::fake() untuk backend, ditambah assertion pada jumlah dan isi panggilan HTTP.
import { expect, test, TEST_ACCESS_TOKEN } from "./helpers/test"; // expect dan test dari helper proyek, beserta token sesi uji
import { TEST_USER_ID } from "./helpers/constants"; // id pengguna uji
import { installFakeExtension } from "./helpers/fakeExtension"; // pemasang ekstensi browser palsu
import { // data contoh dari helper fixture
  EXTENSION_QUESTIONS,
  QUESTIONS,
  applyLog,
  approvedApproval,
  approval,
  awaitingCodeLog,
  extensionQuestionsLog,
  isoAgo,
  jobRow,
  questionsLog,
  queueRow,
  stoppedLog,
} from "./helpers/fixtures";

/**
 * Halaman Persetujuan (src/routes/approvals.tsx). Backend Fastify dan Supabase dipalsukan; kode aplikasi asli
 * yang berjalan. Kartu agen (pertanyaan, kode keamanan) ada di persetujuan berstatus approved, karena di sanalah
 * status tugas apply dibaca. Persetujuan yang sudah disetujui tetapi belum terkirim tetap di tab Menunggu; tab
 * Riwayat hanya memuat yang sudah terkirim, ditolak, atau kedaluwarsa (src/lib/approvalTabs.ts).
 */

// Kelompok tes untuk kartu persetujuan yang menunggu keputusan.
test.describe("Persetujuan: menunggu", () => {
  // Kartu persetujuan menunggu tampil dengan judul, perusahaan, dan tombol Periksa.
  test("kartu persetujuan menunggu tampil dengan judul, perusahaan, dan tombol Periksa", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1", { job_title: "Frontend Engineer", company: "PT Maju Jaya" })]; // satu persetujuan menunggu
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByRole("heading", { name: "Persetujuan Lamaran", level: 1 })).toBeVisible(); // judul halaman
    await expect(app.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible(); // judul lowongan
    await expect(app.getByText("PT Maju Jaya")).toBeVisible(); // nama perusahaan
    await expect(app.getByRole("button", { name: /Periksa/ })).toBeVisible(); // tombol Periksa
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("1"); // penghitung tab Menunggu

    // Panggilan ke backend membawa token sesi pengguna.
    const pending = backend.callsTo("GET", "/api/approvals/pending"); // panggilan ke backend yang tercatat
    expect(pending.length).toBeGreaterThan(0);
    expect(pending[0].authorization).toBe(`Bearer ${TEST_ACCESS_TOKEN}`); // token sesi dikirim sebagai Bearer
  });

  // Pengguna yang belum pernah punya persetujuan: belum ada yang menunggu, tanpa kata Semua sudah diperiksa.
  test("pengguna yang belum pernah punya persetujuan: belum ada yang menunggu, tanpa kata 'semua sudah diperiksa'", async ({ app }) => {
    await app.goto("/approvals"); // buka halaman tanpa data
    await expect(app.getByRole("heading", { name: "Belum ada lamaran yang menunggu persetujuan" })).toBeVisible(); // judul keadaan kosong
    await expect(app.getByText("Jalankan pencarian lowongan dulu.", { exact: false })).toBeVisible(); // ajakan menjalankan pencarian
    await expect(app.getByText("Semua sudah diperiksa")).toHaveCount(0); // kata lama tidak boleh muncul
    await expect(app.getByRole("link", { name: "Cari lowongan" })).toBeVisible(); // tautan Cari lowongan
  });

  // Antrean kosong tetapi riwayat berisi: Semua sudah diperiksa.
  test("antrean kosong tetapi riwayat berisi: Semua sudah diperiksa", async ({ app, backend }) => {
    backend.state.history = [approval("apr-old", { job_title: "Sudah Ditolak", status: "rejected", reviewed_at: isoAgo(60_000) })]; // hanya riwayat berisi persetujuan ditolak
    await app.goto("/approvals");
    await expect(app.getByRole("heading", { name: "Semua sudah diperiksa" })).toBeVisible(); // judul semua sudah diperiksa
    await expect(app.getByText("Belum ada lamaran yang menunggu persetujuan")).toHaveCount(0); // judul keadaan kosong tidak muncul
  });

  // Setujui memanggil POST approve tepat sekali tanpa reject, dan kartu tetap di Menunggu sampai terkirim.
  test("Setujui memanggil POST approve tepat sekali, tanpa reject, dan kartu tetap di Menunggu sampai terkirim", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1", { job_title: "Frontend Engineer" })]; // satu persetujuan menunggu
    await app.goto("/approvals");

    await app.getByRole("button", { name: /Periksa/ }).click(); // buka modal peninjauan
    const dialog = app.getByRole("dialog"); // modal
    await expect(dialog.getByRole("heading", { name: "Persetujuan Lamaran" })).toBeVisible(); // judul modal
    await dialog.getByRole("button", { name: /Setujui/ }).click(); // klik Setujui

    await expect(app.getByText("Disetujui. Lamaran masuk antrean agen.")).toBeVisible(); // pesan berhasil
    // Disetujui belum berarti terkirim: kartunya tetap di Menunggu dengan label status, dan Riwayat tetap kosong.
    await expect(app.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible(); // kartu tetap tampil di Menunggu
    await expect(app.getByRole("heading", { name: "Semua sudah diperiksa" })).toHaveCount(0); // keadaan semua sudah diperiksa belum muncul
    await expect(app.getByText("Menunggu giliran")).toBeVisible(); // label status menunggu giliran
    await expect(app.getByRole("button", { name: /Periksa/ })).toHaveCount(0); // tombol Periksa hilang
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("1"); // Menunggu tetap satu
    await expect(app.getByRole("button", { name: /Riwayat/ })).toContainText("0"); // Riwayat tetap nol

    const approves = backend.callsTo("POST", "/api/approvals/apr-1/approve"); // panggilan approve yang tercatat
    expect(approves).toHaveLength(1); // tepat satu panggilan
    // Surat tidak diedit, jadi badan permintaan kosong: backend memakai surat tersimpan.
    expect(approves[0].body).toEqual({}); // badan kosong, backend memakai surat tersimpan
    expect(backend.callsTo("POST", "/api/approvals/apr-1/reject")).toHaveLength(0); // tidak ada panggilan reject

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    await expect(app.getByRole("heading", { name: "Belum ada riwayat" })).toBeVisible(); // riwayat masih kosong
    await expect(app.getByRole("heading", { name: "Frontend Engineer" })).toHaveCount(0); // kartu tidak ada di Riwayat
  });

  // Setujui sesudah surat diedit mengirim versi yang diedit.
  test("Setujui sesudah surat diedit mengirim versi yang diedit", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1")]; // satu persetujuan menunggu
    await app.goto("/approvals");

    await app.getByRole("button", { name: /Periksa/ }).click(); // buka modal peninjauan
    const dialog = app.getByRole("dialog"); // modal
    await dialog.getByRole("button", { name: "Edit" }).click(); // klik Edit
    await dialog.getByRole("textbox").first().fill("Surat yang sudah saya edit."); // isi surat baru
    await expect(dialog.getByText("diedit")).toBeVisible(); // penanda diedit tampil
    await dialog.getByRole("button", { name: /Setujui/ }).click(); // klik Setujui

    await expect.poll(() => backend.callsTo("POST", "/api/approvals/apr-1/approve").length).toBe(1); // tunggu satu panggilan approve
    expect(backend.callsTo("POST", "/api/approvals/apr-1/approve")[0].body).toEqual({ cover_letter: "Surat yang sudah saya edit." }); // badan berisi surat yang diedit
  });

  // Tolak butuh alasan, lalu memanggil POST reject tepat sekali dengan alasan itu.
  test("Tolak butuh alasan, lalu memanggil POST reject tepat sekali dengan alasan itu", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1", { job_title: "Frontend Engineer" })]; // satu persetujuan menunggu
    await app.goto("/approvals");

    await app.getByRole("button", { name: /Periksa/ }).click(); // buka modal peninjauan
    const dialog = app.getByRole("dialog"); // modal
    await dialog.getByRole("button", { name: "Tolak" }).click(); // klik Tolak

    const confirm = dialog.getByRole("button", { name: "Konfirmasi Tolak" }); // tombol konfirmasi
    await expect(confirm).toBeDisabled(); // tanpa alasan, tombol mati
    await dialog.getByPlaceholder(/tidak cocok/).fill("Gaji terlalu rendah"); // isi alasan
    await expect(confirm).toBeEnabled(); // dengan alasan, tombol aktif
    await confirm.click(); // klik konfirmasi

    await expect(app.getByText("Ditolak. Alasanmu tersimpan di riwayat persetujuan.")).toBeVisible(); // pesan berhasil menolak
    const rejects = backend.callsTo("POST", "/api/approvals/apr-1/reject"); // panggilan reject yang tercatat
    expect(rejects).toHaveLength(1); // tepat satu panggilan
    expect(rejects[0].body).toEqual({ reason: "Gaji terlalu rendah" }); // badan berisi alasan
    expect(backend.callsTo("POST", "/api/approvals/apr-1/approve")).toHaveLength(0); // tidak ada panggilan approve

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    await expect(app.getByText("Alasan: Gaji terlalu rendah")).toBeVisible(); // alasan tampil di Riwayat
  });

  // Galat backend saat menyetujui tampil sebagai pesan dan tidak memindahkan kartu.
  test("galat backend saat menyetujui tampil sebagai pesan dan tidak memindahkan kartu", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1")]; // satu persetujuan menunggu
    backend.override("POST /api/approvals/apr-1/approve", { status: 500, body: { error: "boom" } }); // backend palsu menjawab 500
    await app.goto("/approvals");

    await app.getByRole("button", { name: /Periksa/ }).click(); // buka modal peninjauan
    await app.getByRole("dialog").getByRole("button", { name: /Setujui/ }).click(); // klik Setujui di modal

    await expect.poll(() => backend.callsTo("POST", "/api/approvals/apr-1/approve").length).toBe(1); // tunggu satu panggilan approve
    await expect(app.getByRole("dialog")).toBeVisible(); // modal tetap terbuka
    await expect(app.getByText("Disetujui. Lamaran masuk antrean agen.")).toHaveCount(0); // pesan berhasil tidak muncul
  });
});

// Kelompok tes untuk kartu pertanyaan agen yang tidak bisa dijawab otomatis.
test.describe("Persetujuan: kartu pertanyaan agen", () => {
  function seedQuestions(backend: import("./helpers/mockBackend").MockBackend) { // pembantu: data contoh persetujuan yang agennya berhenti dengan pertanyaan
    backend.state.history = [approvedApproval("apr-q", { job_title: "Data Analyst", company: "PT Tanya" })]; // persetujuan disetujui
    backend.state.queue = [queueRow("queue-q", "apr-q", "completed")]; // tugas agen selesai
    backend.state.logs = [questionsLog("queue-q", "apr-q")]; // log berisi tiga pertanyaan
  }

  // Kartu menampilkan pertanyaan yang tidak bisa dijawab agen, per jenis isian.
  test("menampilkan pertanyaan yang tidak bisa dijawab agen, per jenis isian", async ({ app, backend }) => {
    seedQuestions(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toBeVisible(); // judul kartu pertanyaan
    await expect(app.getByText("3 pertanyaan")).toBeVisible(); // jumlah pertanyaan
    await expect(app.getByLabel(QUESTIONS[0].label)).toBeVisible(); // textarea
    const select = app.getByLabel(QUESTIONS[1].label); // pertanyaan pilihan
    await expect(select.locator("option")).toHaveText(["Pilih jawaban", "Yes", "No"]); // pilihan dropdown
    await expect(app.getByRole("group", { name: QUESTIONS[2].label })).toBeVisible(); // kotak centang Ya atau Tidak
    // Alur lain tidak ikut tampil: tidak ada kolom kode, tidak ada "Kirim sendiri".
    await expect(app.getByRole("heading", { name: "Masukkan kode keamanan" })).toHaveCount(0); // kolom kode tidak ikut tampil
    await expect(app.getByRole("heading", { name: "Kirim sendiri di situs lowongan" })).toHaveCount(0); // blok kirim sendiri tidak ikut tampil
  });

  // Jawaban kosong ditolak di layar: tidak menyimpan dan tidak menjalankan agen.
  test("jawaban kosong ditolak di layar: tidak menyimpan dan tidak menjalankan agen", async ({ app, backend }) => {
    seedQuestions(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    await app.getByRole("button", { name: "Simpan jawaban dan jalankan agen lagi" }).click(); // klik simpan dan jalankan ulang tanpa jawaban
    await expect(app.getByText("Lengkapi semua jawaban dulu")).toBeVisible(); // pesan lengkapi jawaban
    expect(backend.restWrites).toHaveLength(0); // tidak ada penulisan ke bank jawaban
    expect(backend.callsTo("POST", "/api/approvals/apr-q/rerun")).toHaveLength(0); // tidak ada panggilan rerun
  });

  // Jawaban disimpan ke bank jawaban lalu agen dijalankan ulang tepat sekali, dalam urutan itu.
  test("jawaban disimpan ke bank jawaban lalu agen dijalankan ulang tepat sekali, dalam urutan itu", async ({ app, backend }) => {
    seedQuestions(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    await app.getByLabel(QUESTIONS[0].label).fill("Karena produknya membantu pencari kerja."); // isi pertanyaan pertama
    await app.getByLabel(QUESTIONS[1].label).selectOption("Yes"); // pilih jawaban kedua
    await app.getByRole("group", { name: QUESTIONS[2].label }).getByRole("radio", { name: "Ya" }).check(); // pilih Ya pada pertanyaan ketiga
    await app.getByRole("button", { name: "Simpan jawaban dan jalankan agen lagi" }).click(); // klik simpan dan jalankan ulang

    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible(); // pesan agen berjalan lagi

    expect(backend.restWrites).toHaveLength(1); // satu penulisan ke bank jawaban
    const save = backend.restWrites[0]; // penulisan itu
    expect(save.method).toBe("POST"); // metode POST
    expect(save.path).toBe("/rest/v1/user_form_answers"); // ke tabel jawaban formulir
    const rows = (save.body as Array<Record<string, string>>).map(({ updated_at, ...rest }) => { // buang updated_at setelah memastikan tanggalnya valid
      expect(Number.isNaN(Date.parse(updated_at))).toBe(false);
      return rest;
    });
    expect(rows).toEqual([ // baris yang tersimpan, tanpa updated_at
      { user_id: TEST_USER_ID, question_key: QUESTIONS[0].key, question_label: QUESTIONS[0].label, answer: "Karena produknya membantu pencari kerja." },
      { user_id: TEST_USER_ID, question_key: QUESTIONS[1].key, question_label: QUESTIONS[1].label, answer: "Yes" },
      // Pertanyaan persetujuan ditulis dengan kunci terikat persetujuan ini, sama dengan panel ekstensi (UAT P01, 30 November 2026):
      // perencana ekstensi hanya membaca kunci itu untuk persetujuan, jadi jawaban di bank umum tidak pernah ditemukan.
      { user_id: TEST_USER_ID, question_key: `consent:apr-q:${QUESTIONS[2].key}`, question_label: QUESTIONS[2].label, answer: "Yes" },
    ]);

    const reruns = backend.callsTo("POST", "/api/approvals/apr-q/rerun"); // panggilan rerun
    expect(reruns).toHaveLength(1); // tepat satu
    expect(reruns[0].authorization).toBe(`Bearer ${TEST_ACCESS_TOKEN}`); // membawa token sesi
    expect(save.seq).toBeLessThan(reruns[0].seq); // penyimpanan lebih dulu dari rerun
    // Tidak ada jalur lain yang menjalankan agen atau menandai terkirim.
    expect(backend.callsTo("POST", "/api/approvals/apr-q/mark-sent")).toHaveLength(0); // tidak ada panggilan mark-sent
  });

  // Jawaban tersimpan mengisi formulir lebih dulu untuk pertanyaan yang kuncinya sama.
  test("jawaban tersimpan mengisi formulir lebih dulu untuk pertanyaan yang kuncinya sama", async ({ app, backend }) => {
    seedQuestions(backend); // isi data contoh
    backend.state.answers = [ // satu jawaban tersimpan di bank jawaban
      { id: "ans-1", question_key: QUESTIONS[0].key, question_label: QUESTIONS[0].label, answer: "Jawaban dari lowongan lain.", updated_at: isoAgo(1000) },
    ];
    await app.goto("/approvals"); // buka halaman Persetujuan
    await expect(app.getByLabel(QUESTIONS[0].label)).toHaveValue("Jawaban dari lowongan lain."); // kolom terisi dari jawaban tersimpan
  });

  const SAVED_NOT_FILLED = "Jawabanmu sudah tersimpan, tetapi kolom ini belum bisa diisi otomatis. Isi langsung di halaman lalu kirim."; // teks catatan yang dijanjikan layar

  // Pertanyaan yang jawabannya tersimpan sebelum percobaan terakhir tetapi tetap dilaporkan: dijelaskan, tidak dibuka sebagai kolom.
  test("pertanyaan yang jawabannya tersimpan sebelum percobaan terakhir tetapi tetap dilaporkan: dijelaskan, tidak ditanyakan lagi", async ({ app, backend }) => {
    seedQuestions(backend); // isi data contoh
    // Persetujuan dijawab (kunci terikat) sebelum log terakhir (1 menit lalu), tetapi log tetap menanyakannya: lingkaran UAT P01.
    backend.state.answers = [ // jawaban kunci terikat persetujuan, lebih lama dari log
      { id: "ans-c", question_key: `consent:apr-q:${QUESTIONS[2].key}`, question_label: QUESTIONS[2].label, answer: "Yes", updated_at: isoAgo(2 * 60_000) },
    ];
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toBeVisible(); // kartu pertanyaan tetap tampil
    await expect(app.getByText("2 pertanyaan")).toBeVisible(); // tinggal dua pertanyaan
    const note = app.getByTestId("agent-answered-not-filled"); // catatan jawaban sudah tersimpan
    await expect(note).toContainText(QUESTIONS[2].label); // catatan menyebut pertanyaannya
    await expect(note).toContainText(SAVED_NOT_FILLED); // catatan memuat penjelasan
    await expect(app.getByRole("group", { name: QUESTIONS[2].label })).toHaveCount(0); // pertanyaan itu tidak dibuka sebagai kolom
    // Dua pertanyaan lain tetap bisa dijawab.
    await expect(app.getByLabel(QUESTIONS[0].label)).toBeVisible(); // dua pertanyaan lain
    await expect(app.getByLabel(QUESTIONS[1].label)).toBeVisible(); // tetap bisa dijawab
  });

  // Semua pertanyaan sudah dijawab dan tetap dilaporkan: hanya penjelasan, tanpa isian dan tanpa tombol simpan.
  test("semua pertanyaan sudah dijawab dan tetap dilaporkan: hanya penjelasan, tanpa isian dan tanpa tombol jalankan ulang", async ({ app, backend }) => {
    seedQuestions(backend); // isi data contoh
    const before = isoAgo(2 * 60_000); // waktu sebelum log terakhir
    backend.state.answers = [ // tiga jawaban tersimpan
      { id: "ans-0", question_key: QUESTIONS[0].key, question_label: QUESTIONS[0].label, answer: "Karena produknya membantu.", updated_at: before },
      { id: "ans-1", question_key: QUESTIONS[1].key, question_label: QUESTIONS[1].label, answer: "Yes", updated_at: before },
      { id: "ans-2", question_key: `consent:apr-q:${QUESTIONS[2].key}`, question_label: QUESTIONS[2].label, answer: "Yes", updated_at: before },
    ];
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByRole("heading", { name: "Isi sendiri di halaman lowongan" })).toBeVisible(); // judul isi sendiri di halaman lowongan
    const note = app.getByTestId("agent-answered-not-filled"); // catatan jawaban sudah tersimpan
    for (const q of QUESTIONS) await expect(note).toContainText(q.label); // catatan menyebut semua pertanyaan
    await expect(note.getByText(SAVED_NOT_FILLED)).toHaveCount(QUESTIONS.length); // penjelasan muncul sebanyak pertanyaan
    await expect(app.getByRole("button", { name: "Simpan jawaban dan jalankan agen lagi" })).toHaveCount(0); // tanpa tombol simpan
    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toHaveCount(0); // tanpa judul agen butuh jawabanmu
    expect(backend.restWrites).toHaveLength(0); // tidak ada penulisan
    expect(backend.callsTo("POST", "/api/approvals/apr-q/rerun")).toHaveLength(0); // tidak ada rerun
  });

  // Jawaban bank umum untuk persetujuan lain tidak membuktikan jawaban persetujuan ini, jadi pertanyaan tetap terbuka.
  test("jawaban bank umum untuk persetujuan lain tidak membuktikan jawaban persetujuan ini: pertanyaan persetujuan tetap ditanyakan", async ({ app, backend }) => {
    seedQuestions(backend); // isi data contoh
    backend.state.answers = [ // jawaban umum dan jawaban persetujuan lain
      { id: "ans-g", question_key: QUESTIONS[2].key, question_label: QUESTIONS[2].label, answer: "Yes", updated_at: isoAgo(2 * 60_000) },
      { id: "ans-o", question_key: `consent:apr-lain:${QUESTIONS[2].key}`, question_label: QUESTIONS[2].label, answer: "Yes", updated_at: isoAgo(2 * 60_000) },
    ];
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("3 pertanyaan")).toBeVisible(); // ketiga pertanyaan tetap terbuka
    await expect(app.getByRole("group", { name: QUESTIONS[2].label })).toBeVisible(); // pertanyaan kotak centang tampil
    await expect(app.getByTestId("agent-answered-not-filled")).toHaveCount(0); // tanpa catatan sudah dijawab
  });
});

// Kelompok tes untuk kartu kode keamanan.
test.describe("Persetujuan: kartu kode keamanan", () => {
  const CODE = "K7Q93X"; // kode uji

  function seedAwaiting(backend: import("./helpers/mockBackend").MockBackend) { // pembantu: data contoh agen yang menunggu kode
    backend.state.history = [approvedApproval("apr-c", { job_title: "Product Designer", company: "PT Kode" })]; // persetujuan disetujui
    backend.state.queue = [queueRow("queue-c", "apr-c", "processing")]; // tugas sedang diproses
    backend.state.logs = [awaitingCodeLog("queue-c", "apr-c")]; // log menunggu kode
  }

  // Agen menunggu kode: kolom kode dan penghitung waktu tampil.
  test("agen menunggu kode: kolom kode dan penghitung waktu tampil", async ({ app, backend }) => {
    seedAwaiting(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Menunggu kode keamanan").first()).toBeVisible(); // status menunggu kode
    await expect(app.getByRole("heading", { name: "Masukkan kode keamanan" })).toBeVisible(); // judul kolom kode
    await expect(app.getByRole("timer")).toBeVisible(); // penghitung waktu
    // Panjang kode dari worker (code_length 6) dipakai sebagai petunjuk.
    await expect(app.getByLabel("Kode dari email")).toHaveAttribute("placeholder", "6 karakter"); // petunjuk panjang kode dari worker
    await expect(app.getByRole("button", { name: "Kirim kode ke agen" })).toBeDisabled(); // tombol kirim mati sebelum kode diisi
  });

  // Kode dikirim ke POST security-code tepat sekali dan tidak bocor ke URL, konsol, atau penyimpanan browser.
  test("kode dikirim ke POST /api/agent/security-code tepat sekali dan tidak bocor ke URL, konsol, atau penyimpanan", async ({ app, backend, guard }) => {
    seedAwaiting(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    await app.getByLabel("Kode dari email").fill(CODE); // isi kode
    await app.getByRole("button", { name: "Kirim kode ke agen" }).click(); // klik kirim kode
    await expect(app.getByText(/Kode diteruskan/)).toBeVisible(); // pesan kode diteruskan

    const sent = backend.callsTo("POST", "/api/agent/security-code"); // panggilan yang tercatat
    expect(sent).toHaveLength(1); // tepat satu
    expect(sent[0].body).toEqual({ queue_job_id: "queue-c", code: CODE }); // badan berisi id tugas dan kode
    expect(sent[0].authorization).toBe(`Bearer ${TEST_ACCESS_TOKEN}`); // membawa token sesi
    expect(sent[0].search).toBe(""); // tanpa kode di query URL

    // Kode tidak ada di alamat halaman, riwayat navigasi, atau alamat permintaan mana pun.
    expect(app.url()).not.toContain(CODE); // alamat halaman
    for (const url of guard.navigations) expect(url).not.toContain(CODE); // riwayat navigasi
    const seen = guard.requestsContaining(CODE); // permintaan yang memuat kode
    expect(seen.inUrl).toEqual([]); // tidak ada di URL
    // Isi permintaan yang memuat kode: hanya satu, yaitu POST ke endpoint kode keamanan.
    expect(seen.inBody.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual(["POST /mock-api/api/agent/security-code"]);

    // Tidak ada pesan konsol yang memuat kode.
    expect(guard.consoleMessages.filter((m) => m.includes(CODE))).toEqual([]); // tidak ada pesan konsol berisi kode

    // Kode tidak disimpan di penyimpanan peramban dan kolomnya tidak ikut ada di halaman lagi.
    const stored = await app.evaluate(() => JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage })); // baca isi localStorage dan sessionStorage
    expect(stored).not.toContain(CODE); // tidak memuat kode
    await expect(app.getByLabel("Kode dari email")).toHaveCount(0); // kolom kode hilang dari halaman
    await expect(app.locator("body")).not.toContainText(CODE); // kode tidak ada di teks halaman
  });

  // Kode dengan spasi atau tanda hubung dirapikan sebelum dikirim.
  test("kode dengan spasi atau tanda hubung dirapikan sebelum dikirim", async ({ app, backend }) => {
    seedAwaiting(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    await app.getByLabel("Kode dari email").fill("K7Q-93X"); // isi kode dengan tanda hubung
    await app.getByRole("button", { name: "Kirim kode ke agen" }).click(); // klik kirim kode
    await expect.poll(() => backend.callsTo("POST", "/api/agent/security-code").length).toBe(1); // tunggu satu panggilan
    expect(backend.callsTo("POST", "/api/agent/security-code")[0].body).toEqual({ queue_job_id: "queue-c", code: "K7Q93X" }); // badan berisi kode yang sudah dirapikan
  });

  // Kode yang panjangnya salah tidak dikirim.
  test("kode yang panjangnya salah tidak dikirim", async ({ app, backend }) => {
    seedAwaiting(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    const input = app.getByLabel("Kode dari email"); // kolom kode
    await input.fill("12"); // isi dua karakter
    await input.blur(); // keluar dari kolom
    await expect(app.getByText("Kode harus 6 karakter.")).toBeVisible(); // pesan harus 6 karakter
    await expect(app.getByRole("button", { name: "Kirim kode ke agen" })).toBeDisabled(); // tombol kirim mati
    expect(backend.callsTo("POST", "/api/agent/security-code")).toHaveLength(0); // tidak ada panggilan
  });

  // Backend menolak kode (409): pesan tampil, kolom tetap ada, dan kode tidak muncul di konsol.
  test("backend menolak kode (409): pesan tampil, kolom tetap ada, kode tidak muncul di konsol", async ({ app, backend, guard }) => {
    seedAwaiting(backend); // isi data contoh
    backend.override("POST /api/agent/security-code", { status: 409, body: { error: "agent_not_waiting", code: "agent_not_waiting" } }); // backend palsu menjawab 409
    await app.goto("/approvals"); // buka halaman Persetujuan

    await app.getByLabel("Kode dari email").fill(CODE); // isi kode
    await app.getByRole("button", { name: "Kirim kode ke agen" }).click(); // klik kirim kode
    await expect(app.getByRole("alert")).toBeVisible(); // pesan galat tampil
    expect(backend.callsTo("POST", "/api/agent/security-code")).toHaveLength(1); // satu panggilan tercatat
    expect(guard.consoleMessages.filter((m) => m.includes(CODE))).toEqual([]); // konsol tidak memuat kode
    expect(guard.requestsContaining(CODE).inUrl).toEqual([]); // URL tidak memuat kode
  });

  // Kode tidak dimasukkan tepat waktu: tombol Jalankan agen lagi memanggil POST rerun tepat sekali.
  test("kode tidak dimasukkan tepat waktu: tombol Jalankan agen lagi memanggil POST rerun tepat sekali", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-t")]; // persetujuan disetujui
    backend.state.queue = [queueRow("queue-t", "apr-t", "completed")]; // tugas selesai
    backend.state.logs = [stoppedLog("queue-t", "apr-t", null, { reason: "code_timeout" })]; // log berhenti karena kode tidak dimasukkan
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Perlu dicek: kode tidak dimasukkan")).toBeVisible(); // teks perlu dicek karena kode
    await app.getByRole("button", { name: "Jalankan agen lagi" }).click(); // klik Jalankan agen lagi
    await expect(app.getByText(/Agen berjalan lagi/).first()).toBeVisible(); // pesan agen berjalan lagi

    expect(backend.callsTo("POST", "/api/approvals/apr-t/rerun")).toHaveLength(1); // tepat satu panggilan rerun
    expect(backend.callsTo("POST", "/api/agent/security-code")).toHaveLength(0); // tidak ada kode keamanan terkirim
  });

  // Log awaiting_code lama, saat tugasnya sudah selesai, tidak memunculkan kolom kode.
  test("log awaiting_code lama (tugas sudah selesai) tidak memunculkan kolom kode", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-o")]; // persetujuan disetujui
    backend.state.queue = [queueRow("queue-o", "apr-o", "completed")]; // tugas sudah selesai
    backend.state.logs = [applyLog("queue-o", "apr-o", "awaiting_code", { awaiting_until: new Date(Date.now() + 600_000).toISOString(), code_length: 6 })]; // log menunggu kode yang sudah usang
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Agen pengisi formulir")).toBeVisible(); // hanya status agen pengisi formulir
    await expect(app.getByRole("heading", { name: "Masukkan kode keamanan" })).toHaveCount(0); // kolom kode tidak tampil
  });
});

// Kelompok tes untuk log Ekstensi Browser pada halaman Persetujuan.
test.describe("Persetujuan: log Ekstensi Browser", () => {
  const APR = "apr-x"; // id persetujuan uji
  const WHY = EXTENSION_QUESTIONS[0]; // pertanyaan pertama dari ekstensi
  const SAVE_BUTTON = "Simpan jawaban dan jalankan ekstensi lagi"; // teks tombol simpan versi ekstensi

  /** Persetujuan yang hanya dikerjakan ekstensi: tidak ada tugas apply di antrean worker, hanya log ekstensi tanpa queue_job_id. */
  function seedExtension(backend: import("./helpers/mockBackend").MockBackend, log: Record<string, any> = extensionQuestionsLog(APR)) {
    backend.state.history = [approvedApproval(APR, { job_title: "Data Analyst", company: "PT Ekstensi" })]; // persetujuan disetujui
    backend.state.queue = []; // antrean worker kosong
    backend.state.logs = [log]; // hanya log ekstensi
  }

  // Pembantu: buka halaman Persetujuan.
  async function openApproved(app: import("@playwright/test").Page) {
    await app.goto("/approvals"); // buka halaman
  }

  // Kartu menampilkan pertanyaan dari ekstensi, kolom rahasia tanpa isian, dan ringkasan berkas tanpa path.
  test("kartu menampilkan pertanyaan dari ekstensi, kolom rahasia tanpa isian, dan ringkasan berkas tanpa path", async ({ app, backend }) => {
    seedExtension(backend); // data log ekstensi bawaan
    await openApproved(app); // buka halaman

    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toBeVisible(); // judul kartu pertanyaan
    // Hanya dua pertanyaan yang bisa dijawab; kolom rahasia tidak dihitung.
    await expect(app.getByText("2 pertanyaan")).toBeVisible(); // hanya dua pertanyaan yang bisa dijawab
    await expect(app.getByLabel(WHY.label)).toBeVisible(); // pertanyaan pertama tampil
    await expect(app.getByText("(wajib)").first()).toBeVisible(); // penanda wajib
    await expect(app.getByText("(opsional)")).toBeVisible(); // penanda opsional
    await expect(app.getByRole("button", { name: SAVE_BUTTON, exact: true })).toBeVisible(); // tombol simpan versi ekstensi
    await expect(app.getByRole("button", { name: "Simpan jawaban dan jalankan agen lagi" })).toHaveCount(0); // tombol versi worker tidak ada

    const selfFill = app.getByTestId("agent-self-fill"); // blok isi sendiri
    await expect(selfFill).toContainText("Account password"); // kolom rahasia disebut
    await expect(selfFill).toContainText("Isi sendiri di halaman lowongan"); // keterangan isi sendiri
    await expect(selfFill.getByRole("textbox")).toHaveCount(0); // tanpa isian teks
    await expect(app.getByLabel("Account password")).toHaveCount(0); // tanpa label isian

    await expect(app.getByTestId("agent-documents")).toHaveText("Ekstensi Browser memasang berkas: CV, surat lamaran."); // ringkasan berkas terpasang
    await expect(app.getByText("Agen pengisi formulir")).toBeVisible(); // status agen pengisi formulir
  });

  // Log ekstensi dibaca dengan sesi pengguna: kueri dibatasi action apply, kanal ekstensi, dan id persetujuan.
  test("log ekstensi dibaca dengan sesi pengguna: kueri dibatasi action apply, kanal ekstensi, dan id persetujuan", async ({ app, backend }) => {
    seedExtension(backend); // data log ekstensi bawaan
    await openApproved(app); // buka halaman
    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toBeVisible(); // kartu tampil

    const reads = backend.readsOf("application_logs"); // kueri baca ke tabel log
    const extension = reads.filter((r) => r["details->>channel"] === "eq.extension"); // kueri khusus kanal ekstensi
    // Halaman memuat data lebih dari sekali (mode dev React): setiap panggilan harus punya filter yang sama.
    expect(extension.length).toBeGreaterThan(0); // ada sedikitnya satu kueri
    for (const r of extension) expect(r).toMatchObject({ action: "eq.apply", "details->>approval_request_id": `in.(${APR})` }); // tiap kueri memuat filter yang sama
    // Tidak ada baca log tanpa filter: setiap kueri membatasi baris yang diminta (RLS tetap penjaga utama).
    for (const r of reads) { // tidak ada baca tanpa filter
      expect(Object.keys(r).filter((k) => !["select", "order", "limit"].includes(k)).length, JSON.stringify(r)).toBeGreaterThan(0);
    }
    // Membuka halaman tidak menulis apa pun.
    expect(backend.restWrites).toEqual([]); // membuka halaman tidak menulis apa pun
    expect(backend.apiCalls.filter((c) => c.method === "POST" && !c.path.endsWith("/claim-statuses"))).toEqual([]); // tidak ada POST selain klaim status
  });

  // Jawaban disimpan ke bank jawaban lalu ekstensi diantrekan ulang. Bila rerun gagal, ada petunjuk isi ulang dari panel.
  test("jawaban disimpan ke bank jawaban lalu mengantrekan ulang ekstensi; bila rerun gagal memberi petunjuk panel", async ({ app, backend }) => {
    seedExtension(backend); // data log ekstensi bawaan
    await openApproved(app); // buka halaman

    await app.getByLabel(WHY.label).fill("Karena produknya membantu pencari kerja."); // isi jawaban
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik simpan

    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible(); // pesan agen berjalan lagi

    expect(backend.restWrites).toHaveLength(1); // satu penulisan ke bank jawaban
    const save = backend.restWrites[0]; // penulisan itu
    expect(save.path).toBe("/rest/v1/user_form_answers"); // ke tabel jawaban formulir
    const rows = (save.body as Array<Record<string, string>>).map(({ updated_at, ...rest }) => { // buang updated_at setelah memastikan tanggalnya valid
      expect(Number.isNaN(Date.parse(updated_at))).toBe(false);
      return rest;
    });
    // Pertanyaan opsional yang kosong dan kolom rahasia tidak ikut disimpan.
    expect(rows).toEqual([{ user_id: TEST_USER_ID, question_key: WHY.key, question_label: WHY.label, answer: "Karena produknya membantu pencari kerja." }]); // hanya pertanyaan yang dijawab ikut tersimpan

    const reruns = backend.callsTo("POST", `/api/approvals/${APR}/rerun`); // panggilan rerun
    expect(reruns).toHaveLength(1); // tepat satu
    expect(save.seq).toBeLessThan(reruns[0].seq); // penyimpanan lebih dulu dari rerun
    expect(backend.callsTo("POST", `/api/approvals/${APR}/mark-sent`)).toHaveLength(0); // tidak ada mark-sent
  });

  // Bila antre ulang ekstensi ditolak backend, jawaban tetap tersimpan dengan petunjuk isi ulang dari panel.
  test("bila antre ulang ekstensi ditolak backend, jawaban tetap tersimpan dengan petunjuk isi ulang dari panel", async ({ app, backend }) => {
    seedExtension(backend); // data log ekstensi bawaan
    backend.override(`POST /api/approvals/${APR}/rerun`, { status: 409, body: { error: "already_queued", message: "Tugas sudah ada di antrean." } }); // backend palsu menjawab 409
    await openApproved(app); // buka halaman

    await app.getByLabel(WHY.label).fill("Karena produknya membantu pencari kerja."); // isi jawaban
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik simpan

    await expect(app.getByText(/Atau kembali ke tab lowongan lalu klik Isi ulang formulir di panel Applify\./)).toBeVisible(); // petunjuk isi ulang dari panel tampil
    expect(backend.restWrites).toHaveLength(1); // jawaban tetap tersimpan
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1); // rerun dicoba sekali
  });

  // Pertanyaan wajib yang kosong ditolak di layar dan tidak menyimpan, sedangkan yang opsional boleh kosong.
  test("pertanyaan wajib yang kosong ditolak di layar, tidak menyimpan; opsional boleh kosong", async ({ app, backend }) => {
    seedExtension(backend); // data log ekstensi bawaan
    await openApproved(app); // buka halaman

    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik simpan tanpa jawaban
    await expect(app.getByText("Lengkapi semua jawaban dulu")).toBeVisible(); // pesan lengkapi jawaban
    await app.getByLabel("LinkedIn profile").fill("https://linkedin.example.test/in/penguji"); // isi pertanyaan opsional saja
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik simpan
    await expect(app.getByText("Lengkapi semua jawaban dulu")).toBeVisible(); // pesan tetap tampil
    expect(backend.restWrites).toHaveLength(0); // tidak ada penulisan
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(0); // tidak ada rerun
  });

  // Log ekstensi yang lebih baru daripada log worker dipakai, jadi kartu ekstensi tampil tanpa tombol jalankan agen.
  test("log ekstensi yang lebih baru daripada log worker dipakai: kartu ekstensi tanpa tombol jalankan agen", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-m")]; // persetujuan disetujui
    backend.state.queue = [queueRow("queue-m", "apr-m", "completed")]; // tugas selesai
    backend.state.logs = [ // dua log: worker lama dan ekstensi baru
      { ...questionsLog("queue-m", "apr-m"), created_at: isoAgo(10 * 60_000) }, // log worker berumur 10 menit
      extensionQuestionsLog("apr-m", { questions: [{ key: "expected salary", label: "Expected salary (IDR)", kind: "text", required: true }] }), // log ekstensi dengan satu pertanyaan
    ];
    await openApproved(app); // buka halaman

    await expect(app.getByLabel("Expected salary (IDR)")).toBeVisible(); // pertanyaan dari ekstensi tampil
    await expect(app.getByLabel(QUESTIONS[1].label)).toHaveCount(0); // pertanyaan dari worker tidak tampil
    await expect(app.getByRole("button", { name: SAVE_BUTTON, exact: true })).toBeVisible(); // tombol simpan versi ekstensi
    await expect(app.getByRole("button", { name: "Simpan jawaban dan jalankan agen lagi" })).toHaveCount(0); // tombol versi worker tidak ada
  });

  // Log worker yang lebih baru daripada log ekstensi dipakai, jadi perilaku worker lama tetap.
  test("log worker yang lebih baru daripada log ekstensi dipakai: perilaku worker lama tetap", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-m")]; // persetujuan disetujui
    backend.state.queue = [queueRow("queue-m", "apr-m", "completed")]; // tugas selesai
    backend.state.logs = [ // dua log: worker baru dan ekstensi lama
      questionsLog("queue-m", "apr-m"), // log worker
      { ...extensionQuestionsLog("apr-m", { questions: [{ key: "expected salary", label: "Expected salary (IDR)", kind: "text", required: true }] }), created_at: isoAgo(10 * 60_000) }, // log ekstensi lebih lama
    ];
    await openApproved(app); // buka halaman

    await expect(app.getByLabel(QUESTIONS[1].label)).toBeVisible(); // pertanyaan worker tampil
    await expect(app.getByLabel("Expected salary (IDR)")).toHaveCount(0); // pertanyaan ekstensi tidak tampil
    await expect(app.getByRole("button", { name: "Simpan jawaban dan jalankan agen lagi" })).toBeVisible(); // tombol versi worker
    await expect(app.getByTestId("agent-documents")).toHaveCount(0); // tanpa ringkasan berkas
  });

  // Hanya kolom rahasia: tidak ada isian dan tidak ada tombol simpan.
  test("hanya kolom rahasia: tidak ada isian dan tidak ada tombol simpan", async ({ app, backend }) => {
    seedExtension( // log ekstensi dengan satu kolom rahasia
      backend,
      extensionQuestionsLog(APR, { questions: [EXTENSION_QUESTIONS[2]], questions_pending: 1, documents_attached: { resume: false } }),
    );
    await openApproved(app); // buka halaman

    await expect(app.getByRole("heading", { name: "Isi sendiri di halaman lowongan" })).toBeVisible(); // judul isi sendiri
    await expect(app.getByTestId("agent-self-fill")).toContainText("Account password"); // kolom rahasia disebut
    await expect(app.getByRole("button", { name: /Simpan jawaban/ })).toHaveCount(0); // tanpa tombol simpan
    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toHaveCount(0); // tanpa judul agen butuh jawabanmu
    await expect(app.getByTestId("agent-documents")).toHaveText("Ekstensi Browser tidak memasang berkas apa pun."); // ringkasan: tidak ada berkas terpasang
    expect(backend.restWrites).toEqual([]); // tidak ada penulisan
  });

  // Berkas yang gagal terpasang tampil sebagai petunjuk unggah manual, bukan kolom isian, dan tidak ikut disimpan.
  test("berkas yang gagal terpasang (kind file) tampil sebagai petunjuk unggah manual, bukan kolom isian, dan tidak ikut disimpan", async ({ app, backend }) => {
    const fileQuestion = { key: "unggah cv secara manual", label: "Unggah CV secara manual", kind: "file", required: true }; // pertanyaan berjenis file
    seedExtension( // log ekstensi dengan satu pertanyaan biasa dan satu berkas
      backend,
      extensionQuestionsLog(APR, { questions: [EXTENSION_QUESTIONS[0], fileQuestion], questions_pending: 2, documents_attached: { resume: false } }),
    );
    await openApproved(app); // buka halaman

    // Hanya satu pertanyaan yang bisa dijawab; berkas tidak dihitung dan tidak punya isian.
    await expect(app.getByText("1 pertanyaan")).toBeVisible(); // hanya satu pertanyaan
    await expect(app.getByLabel(WHY.label)).toBeVisible(); // pertanyaan biasa tampil
    await expect(app.getByLabel("Unggah CV secara manual")).toHaveCount(0); // berkas tidak punya isian
    const upload = app.getByTestId("agent-file-upload"); // blok unggah berkas
    await expect(upload).toContainText("Unggah CV sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana."); // petunjuk unggah manual
    await expect(upload).toContainText("(wajib)"); // penanda wajib
    await expect(upload.getByRole("textbox")).toHaveCount(0); // tanpa isian teks
  });

  // Hanya berkas: kartu Isi sendiri dengan petunjuk, tanpa isian dan tanpa tombol simpan.
  test("hanya berkas: kartu Isi sendiri dengan petunjuk, tanpa isian dan tanpa tombol simpan", async ({ app, backend }) => {
    const fileQuestion = { key: "unggah cv secara manual", label: "Unggah CV secara manual", kind: "file", required: true }; // pertanyaan berjenis file
    seedExtension(backend, extensionQuestionsLog(APR, { questions: [fileQuestion], questions_pending: 1, documents_attached: { resume: false } })); // log ekstensi dengan satu berkas
    await openApproved(app); // buka halaman

    await expect(app.getByRole("heading", { name: "Isi sendiri di halaman lowongan" })).toBeVisible(); // judul isi sendiri
    await expect(app.getByTestId("agent-file-upload")).toContainText("Unggah CV sendiri di tab lowongan yang dibuka ekstensi"); // petunjuk unggah manual
    await expect(app.getByRole("button", { name: /Simpan jawaban/ })).toHaveCount(0); // tanpa tombol simpan
    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toHaveCount(0); // tanpa judul agen butuh jawabanmu
    expect(backend.restWrites).toEqual([]); // tidak ada penulisan
  });

  // Ekstensi sudah mengirim (success): tidak ada kartu pertanyaan, hanya status Terkirim.
  test("ekstensi sudah mengirim (success): tidak ada kartu pertanyaan, hanya status Terkirim", async ({ app, backend }) => {
    seedExtension(backend, extensionQuestionsLog(APR, { questions: [] }, { status: "success" })); // log ekstensi berstatus success
    await openApproved(app); // buka halaman
    // Sudah terkirim: kartunya pindah ke Riwayat.
    await expect(app.getByRole("heading", { name: "Data Analyst" })).toHaveCount(0); // kartu pindah ke Riwayat
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat

    await expect(app.getByText("Terkirim").first()).toBeVisible(); // status Terkirim
    await expect(app.getByRole("heading", { name: "Agen butuh jawabanmu" })).toHaveCount(0); // tanpa kartu pertanyaan
    await expect(app.getByTestId("agent-self-fill")).toHaveCount(0); // tanpa blok isi sendiri
  });
});

// Kelompok tes untuk antrean ekstensi dan jeda menunggu login.
test.describe("Persetujuan: antrean ekstensi & jeda menunggu login", () => {
  // Tugas extension_apply berstatus awaiting_login menampilkan lencana Menunggu login dan petunjuk pindah ke tab ekstensi.
  test("extension_apply awaiting_login menampilkan lencana Menunggu login, petunjuk pindah ke tab ekstensi, dan tautan cadangan ke halaman lowongan (bukan host OAuth terpisah)", async ({ app, backend }) => {
    const jobUrl = "https://id.jobstreet.com/id/job/96011760"; // tautan lowongan
    backend.state.history = [ // riwayat persetujuan
      approvedApproval("apr-login", {
        job_id: "job-login",
        job_title: "Backend Engineer",
        company: "Acme ID",
        platform: "jobstreet",
      }),
    ];
    backend.state.jobs = [jobRow("job-login", { platform_source: "jobstreet", external_url: jobUrl })]; // lowongan terkait
    backend.state.queue = [ // antrean tugas ekstensi sedang diproses
      {
        ...queueRow("queue-login", "apr-login", "processing"),
        job_type: "extension_apply",
        created_at: isoAgo(5 * 60_000),
      },
    ];
    backend.state.logs = [ // log menunggu login
      {
        ...extensionQuestionsLog(
          "apr-login",
          {
            queue_job_id: "queue-login",
            login_url: "https://login.seek.com/login",
            awaiting_until: new Date(Date.now() + 10 * 60_000).toISOString(),
            questions: [],
            reason: "awaiting_login",
          },
          { status: "awaiting_login" },
        ),
        created_at: isoAgo(1 * 60_000),
      },
    ];

    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Menunggu login di tab browser").first()).toBeVisible(); // lencana menunggu login
    const openBtn = app.getByTestId("open-login-tab"); // tombol buka halaman lowongan
    await expect(openBtn).toBeVisible(); // tombol tampil
    // Petunjuk utama: pindah ke tab yang dibuka ekstensi. Tautan hanya cadangan.
    await expect(app.getByTestId("login-tab-guide")).toContainText("Pindah ke tab itu"); // petunjuk pindah ke tab itu
    await expect(app.getByTestId("login-tab-guide")).toContainText("grup tab Applify"); // petunjuk grup tab Applify
    await expect(openBtn).toHaveText(/Buka halaman lowongan/); // teks tombol
    await expect(openBtn).not.toHaveText(/Buka tab login/); // bukan teks tab login
    await expect(openBtn).toHaveAttribute("href", jobUrl); // tautan menuju halaman lowongan
  });
});

// Kelompok tes untuk ekstensi yang langsung aktif tanpa blok izin.
test.describe("Persetujuan: ekstensi langsung aktif tanpa blok izin", () => {
  const PORTAL_URL = "https://id.jobstreet.com/id/job/96011760"; // tautan portal contoh

  // Pembantu: persetujuan di portal yang butuh login.
  function seedPortal(backend: import("./helpers/mockBackend").MockBackend, id = "apr-ext") {
    backend.state.history = [approvedApproval(id, { platform: "jobstreet", job_title: "Data Analyst", company: "PT Portal" })]; // riwayat persetujuan
    backend.state.jobs = [jobRow(`job-${id}`, { platform_source: "jobstreet", external_url: PORTAL_URL })]; // lowongan terkait
  }

  // Lamaran disetujui di situs login, atau saat approve tanpa meminta izin: blok izin ekstensi tidak tampil.
  test("lamaran disetujui di situs login atau saat approve tanpa meminta izin: blok extension-consent tidak tampil", async ({ app, backend }) => {
    seedPortal(backend); // data portal
    await app.goto("/approvals"); // buka halaman Persetujuan
    await expect(app.getByRole("heading", { name: "Data Analyst" })).toBeVisible(); // judul tampil
    await expect(app.getByTestId("extension-consent")).toHaveCount(0); // tanpa blok izin ekstensi

    backend.state.pending = [approval("apr-flag", { platform: "jobstreet", job_title: "Frontend Engineer" })]; // satu persetujuan menunggu
    backend.state.approveExtra = { apply_channel: "extension" }; // backend palsu menjawab saluran ekstensi
    await app.goto("/approvals"); // buka halaman lagi

    await app.getByRole("button", { name: /Periksa/ }).click(); // klik Periksa
    await app.getByRole("dialog").getByRole("button", { name: /Setujui/ }).click(); // klik Setujui
    await expect(app.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible(); // kartu tampil
    await expect(app.getByTestId("extension-consent")).toHaveCount(0); // tanpa blok izin ekstensi
  });

  // Tugas agen aktif, LinkedIn, atau sudah terkirim: blok izin tidak tampil.
  test("tugas agen aktif, LinkedIn, atau sudah terkirim: blok izin tidak tampil", async ({ app, backend }) => {
    backend.state.history = [ // tiga persetujuan
      approvedApproval("apr-active", { platform: "jobstreet", job_title: "Aktif" }),
      approvedApproval("apr-li", { platform: "linkedin", job_title: "Dari LinkedIn" }),
      approvedApproval("apr-sent", { platform: "jobstreet", job_title: "Sudah Terkirim" }),
    ];
    backend.state.jobs = [ // lowongan terkait
      jobRow("job-apr-active", { platform_source: "jobstreet", external_url: PORTAL_URL }),
      jobRow("job-apr-li", { platform_source: "linkedin", external_url: "https://www.linkedin.com/jobs/view/999" }),
      jobRow("job-apr-sent", { platform_source: "jobstreet", external_url: PORTAL_URL }),
    ];
    backend.state.queue = [ // antrean tugas
      queueRow("queue-active", "apr-active", "pending", { job_type: "extension_apply" }),
      queueRow("queue-sent", "apr-sent", "completed"),
    ];
    backend.state.logs = [applyLog("queue-sent", "apr-sent", "success", { confirmation_phrase: "Terima kasih" })]; // log kirim sukses
    await app.goto("/approvals"); // buka halaman Persetujuan

    // Menunggu: yang masih berjalan dan yang belum punya tugas (LinkedIn). Yang sudah terkirim pindah ke Riwayat.
    await expect(app.getByRole("heading", { name: "Aktif" })).toBeVisible(); // kartu aktif tampil
    await expect(app.getByRole("heading", { name: "Dari LinkedIn" })).toBeVisible(); // kartu LinkedIn tampil
    await expect(app.getByRole("heading", { name: "Sudah Terkirim" })).toHaveCount(0); // kartu yang sudah terkirim tidak di tab Menunggu
    await expect(app.getByTestId("extension-consent")).toHaveCount(0); // tanpa blok izin ekstensi

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    await expect(app.getByRole("heading", { name: "Sudah Terkirim" })).toBeVisible(); // kartu terkirim ada di Riwayat
    await expect(app.getByRole("heading", { name: "Aktif" })).toHaveCount(0); // kartu aktif tidak ada di Riwayat
    await expect(app.getByTestId("extension-consent")).toHaveCount(0); // tanpa blok izin ekstensi
  });

  // Percobaan agen berhenti karena situs meminta login: tombol Lanjutkan di ekstensi tersedia di panel tanpa blok izin.
  test("percobaan agen berhenti karena situs meminta login: tombol Lanjutkan di ekstensi tersedia di panel aksi tanpa blok izin", async ({ app, backend }) => {
    seedPortal(backend, "apr-auth"); // data portal dengan id khusus
    backend.state.queue = [queueRow("queue-auth", "apr-auth", "completed")]; // tugas selesai
    backend.state.logs = [applyLog("queue-auth", "apr-auth", "incomplete", { reason: "auth_required", fields_filled: 0 })]; // log berhenti karena butuh login
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByTestId("extension-consent")).toHaveCount(0); // tanpa blok izin ekstensi
    await expect(app.getByTestId("action-continue_extension")).toBeVisible(); // tombol Lanjutkan di ekstensi tampil
  });
});

// Kelompok tes untuk tugas ekstensi yang masih menunggu.
test.describe("Persetujuan: ekstensi menunggu", () => {
  const DEALLS_URL = "https://dealls.com/loker/backend-engineer~acme"; // tautan lowongan Dealls contoh

  // Pembantu: persetujuan Dealls dengan tugas ekstensi tertunda yang bisa diatur.
  function seedDealls(backend: import("./helpers/mockBackend").MockBackend, queueOver: Record<string, unknown>) {
    backend.state.history = [approvedApproval("apr-dl", { platform: "dealls", job_title: "Backend Engineer", company: "PT Dealls Mitra" })]; // riwayat persetujuan
    backend.state.jobs = [jobRow("job-apr-dl", { platform_source: "dealls", external_url: DEALLS_URL })]; // lowongan terkait
    backend.state.queue = [queueRow("queue-dl", "apr-dl", "pending", { job_type: "extension_apply", ...queueOver })]; // tugas ekstensi berstatus pending
  }

  // Tugas tertahan izin situs: kartu menyebut host dan langkahnya, bukan teks menunggu umum.
  test("tugas tertahan izin situs: kartu menyebut host dan langkahnya, bukan teks menunggu umum", async ({ app, backend }) => {
    seedDealls(backend, { // tugas tertahan izin host
      error_message: "permission_required:dealls.com — Izin situs ATS belum diberikan di ekstensi.",
      scheduled_at: new Date(Date.now() + 30_000).toISOString(),
    });
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Menunggu Ekstensi Browser").first()).toBeVisible(); // status menunggu ekstensi
    const hint = app.getByTestId("extension-wait-hint"); // petunjuk tunggu
    await expect(hint).toHaveAttribute("data-wait-reason", "permission_required"); // alasan tunggu: izin diperlukan
    await expect(hint).toHaveText("Ekstensi perlu izin untuk membuka dealls.com. Buka panel ekstensi Applify lalu klik Izinkan dealls.com."); // petunjuk menyebut host dan langkah
    await expect(app.getByText(/akan membuka tab baru di browser kamu/)).toHaveCount(0); // teks menunggu umum tidak tampil
  });

  // Baris lama dengan pesan tanpa kode tetap terbaca sebagai butuh izin, tanpa menyebut host.
  test("baris lama dengan pesan tanpa kode tetap terbaca sebagai butuh izin, tanpa menyebut host", async ({ app, backend }) => {
    seedDealls(backend, { error_message: "Izin situs ATS belum diberikan di ekstensi.", scheduled_at: new Date(Date.now() + 60_000).toISOString() }); // pesan lama tanpa kode
    await app.goto("/approvals"); // buka halaman Persetujuan

    const hint = app.getByTestId("extension-wait-hint"); // petunjuk tunggu
    await expect(hint).toContainText("Ekstensi perlu izin untuk membuka situs lowongan ini."); // butuh izin tanpa nama host
    await expect(hint).toContainText("klik tombol Izinkan"); // petunjuk klik Izinkan
  });

  // Tugas jatuh tempo lebih dari satu menit tanpa disentuh: ekstensi belum tersambung atau belum berjalan.
  test("UAT-048: tugas jatuh tempo lebih dari satu menit tanpa disentuh: ekstensi belum tersambung atau belum berjalan, dengan tombol sambung ulang", async ({ app, backend }) => {
    seedDealls(backend, { error_message: null, scheduled_at: isoAgo(90_000) }); // tugas terjadwal 90 detik lalu
    await app.goto("/approvals"); // buka halaman Persetujuan

    const hint = app.getByTestId("extension-wait-hint"); // petunjuk tunggu
    await expect(hint).toHaveAttribute("data-wait-reason", "no_extension_seen"); // alasan: ekstensi belum terlihat
    await expect(hint).toContainText("Ekstensi Applify belum mengambil tugas ini"); // ekstensi belum mengambil tugas
    await expect(hint).toContainText("belum tersambung atau Chrome/Edge belum berjalan"); // kemungkinan penyebab
    await expect(hint).toContainText("Isi otomatis di latar"); // saran isi otomatis di latar
    await expect(app.getByTestId("extension-reconnect-button")).toHaveText("Hubungkan ulang ekstensi"); // tombol Hubungkan ulang ekstensi
  });

  // Sambungan ekstensi habis memberi alasan khusus, dan tombol menyambung ulang di tempat tanpa pindah halaman.
  test("OTO-12 + UAT-048: sambungan ekstensi habis memberi alasan khusus; tombol menyambung ulang di tempat tanpa pindah halaman", async ({ app, backend }) => {
    seedDealls(backend, { error_message: null, scheduled_at: isoAgo(30_000) }); // tugas terjadwal 30 detik lalu
    await installFakeExtension(app); // pasang ekstensi palsu
    await app.addInitScript(() => window.localStorage.setItem("applify_ext_token_expires_at", new Date(Date.now() - 60_000).toISOString())); // atur waktu habis token di masa lalu
    await app.goto("/approvals"); // buka halaman Persetujuan

    const hint = app.getByTestId("extension-wait-hint"); // petunjuk tunggu
    await expect(hint).toHaveAttribute("data-wait-reason", "token_expired"); // alasan: token habis
    await expect(hint).toContainText("Sambungan ekstensi Applify sudah habis masa berlakunya"); // teks sambungan habis
    await expect(app.getByTestId("extension-reconnect-link")).toHaveCount(0); // tautan Pengaturan belum ditawarkan

    await app.getByTestId("extension-reconnect-button").click(); // klik Hubungkan ulang
    // Tetap di /approvals; kartu berganti dari peringatan ke pesan tersambung.
    await expect(app.getByTestId("extension-reconnect-done")).toContainText("Ekstensi tersambung kembali"); // pesan tersambung kembali
    await expect(app.getByTestId("extension-wait-hint")).toHaveCount(0); // petunjuk tunggu hilang
    expect(new URL(app.url()).pathname).toBe("/approvals"); // alamat halaman tidak berubah
    const seen = await app.evaluate(() => ({ // baca token dan penyimpanan dari halaman
      tokens: (window as unknown as { __bridgeTokens: string[] }).__bridgeTokens,
      storage: JSON.stringify({ ...window.localStorage }),
      expiry: window.localStorage.getItem("applify_ext_token_expires_at"),
    }));
    expect(seen.tokens).toEqual(["ext_tok_v1.e2e-test-token-value.e2e-signature"]); // token yang dititipkan ke ekstensi
    expect(seen.storage).not.toContain("ext_tok_v1"); // token tidak ada di penyimpanan
    expect(Date.parse(seen.expiry ?? "")).toBeGreaterThan(Date.now()); // waktu habis baru di masa depan
  });

  // Ekstensi tidak menjawab saat sambung ulang: pesan jelas dan tautan ke Pengaturan sebagai cadangan.
  test("UAT-048: ekstensi tidak menjawab saat sambung ulang: pesan jelas dan tautan ke Pengaturan sebagai cadangan", async ({ app, backend }) => {
    seedDealls(backend, { error_message: null, scheduled_at: isoAgo(30_000) }); // tugas terjadwal 30 detik lalu
    await app.addInitScript(() => window.localStorage.setItem("applify_ext_token_expires_at", new Date(Date.now() - 60_000).toISOString())); // atur waktu habis token di masa lalu
    await app.goto("/approvals"); // buka halaman Persetujuan

    await app.getByTestId("extension-reconnect-button").click(); // klik Hubungkan ulang
    const failed = app.getByTestId("extension-reconnect-failed"); // pesan gagal
    await expect(failed).toContainText("Ekstensi Applify tidak menjawab", { timeout: 10_000 }); // pesan ekstensi tidak menjawab
    await expect(app.getByTestId("extension-reconnect-link")).toHaveAttribute("href", "/settings#ekstensi"); // tautan cadangan ke Pengaturan
  });

  // Izin situs tidak menawarkan sambung ulang.
  test("izin situs tidak menawarkan sambung ulang", async ({ app, backend }) => {
    seedDealls(backend, { error_message: "permission_required:dealls.com", scheduled_at: new Date(Date.now() + 30_000).toISOString() }); // tugas tertahan izin host
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByTestId("extension-wait-hint")).toHaveAttribute("data-wait-reason", "permission_required"); // alasan: izin diperlukan
    await expect(app.getByTestId("extension-reconnect-link")).toHaveCount(0); // tanpa tautan sambung ulang
  });

  // Menunggu biasa (baru masuk antrean): teks lama dipertahankan tanpa sorotan.
  test("menunggu biasa (baru masuk antrean): teks lama dipertahankan tanpa sorotan", async ({ app, backend }) => {
    seedDealls(backend, { error_message: null, scheduled_at: isoAgo(30_000) }); // tugas terjadwal 30 detik lalu
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Menunggu Ekstensi Browser").first()).toBeVisible(); // status menunggu ekstensi
    await expect(app.getByText(/Ekstensi akan membuka tab baru di browser kamu dan mengisi formulir di sana/)).toBeVisible(); // teks lama dipertahankan
    await expect(app.getByTestId("extension-wait-hint")).toHaveCount(0); // tanpa petunjuk sorotan
  });
});

// Kelompok tes untuk email yang tidak dikirim karena mode uji.
test.describe("Persetujuan: email yang tidak dikirim karena mode uji", () => {
  // Pembantu: persetujuan dengan tugas email dan daftar log yang bisa diatur.
  function seedEmail(backend: import("./helpers/mockBackend").MockBackend, logs: Array<Record<string, any>>) {
    backend.state.history = [approvedApproval("apr-mail", { job_title: "Staf Admin", company: "PT Surat" })]; // riwayat persetujuan
    backend.state.queue = [{ ...queueRow("queue-mail", "apr-mail", "completed"), job_type: "email_apply" }]; // tugas email selesai
    backend.state.logs = logs; // log yang diberikan
  }
  // Pembantu: pembuat log email dengan status dan rincian.
  const emailLog = (status: string, details: Record<string, any>) => ({
    action: "email_apply", // aksi email
    status,
    job_id: "job-apr-mail",
    created_at: isoAgo(60_000),
    details: { to: "hrd@perusahaan.test", approval_request_id: "apr-mail", ...details }, // rincian: penerima dan persetujuan
  });

  // Log skipped dengan alasan pengiriman asli mati: lencana Belum dikirim (mode uji) dan penjelasannya, bukan dianggap terpakai.
  test("log skipped real_submit_off: lencana Belum dikirim (mode uji) dan penjelasannya, bukan dianggap terkirim", async ({ app, backend }) => {
    seedEmail(backend, [emailLog("skipped", { reason: "real_submit_off", note: "email tidak dikirim" })]); // log dilewati karena pengiriman asli mati
    await app.goto("/approvals"); // buka halaman Persetujuan

    const badge = app.getByTestId("email-test-mode"); // lencana mode uji
    await expect(badge).toHaveText("Belum dikirim (mode uji)"); // teks lencana
    await app.getByRole("button", { name: /Opsi lain: Kirim lewat Email/ }).click(); // buka opsi Kirim lewat Email
    await expect(app.getByText(/tidak dikirim ke rekruter/)).toBeVisible(); // penjelasan: tidak dikirim ke rekruter
    await expect(app.getByText("sudah dipakai")).toHaveCount(0); // tidak dianggap sudah dipakai
    // Teks catatan pengembang tidak tampil di mana pun.
    await expect(app.getByText(/Bila server berjalan dalam mode uji/)).toHaveCount(0); // catatan pengembang tidak tampil
    await expect(app.getByText(/ALLOW_REAL_SUBMIT/)).toHaveCount(0); // nama variabel lingkungan tidak tampil
  });

  // Catatan lama tanpa kode alasan dikenali sama, sedangkan dilewati karena kuota bukan mode uji.
  test("catatan lama (ALLOW_REAL_SUBMIT=false tanpa reason) dikenali sama; skipped karena kuota bukan mode uji", async ({ app, backend }) => {
    seedEmail(backend, [emailLog("skipped", { note: "email tidak dikirim (ALLOW_REAL_SUBMIT=false)" })]); // log dengan catatan lama
    await app.goto("/approvals"); // buka halaman Persetujuan
    await expect(app.getByTestId("email-test-mode")).toBeVisible(); // lencana mode uji tampil
  });

  // Dilewati karena alasan lain, atau tanpa log: tidak ada lencana mode uji.
  test("skipped karena alasan lain atau tanpa log: tidak ada lencana mode uji", async ({ app, backend }) => {
    seedEmail(backend, [emailLog("skipped", { note: "kuota harian habis (10/10, paket free); email tidak dikirim" })]); // log dilewati karena kuota harian
    await app.goto("/approvals"); // buka halaman Persetujuan
    await expect(app.getByRole("heading", { name: "Staf Admin" })).toBeVisible(); // kartu tampil
    await expect(app.getByTestId("email-test-mode")).toHaveCount(0); // tanpa lencana mode uji
  });

  // Email yang benar-benar terkirim (log success) menghapus tanda mode uji.
  test("email sudah benar-benar terkirim (log success) menghapus tanda mode uji", async ({ app, backend }) => {
    seedEmail(backend, [ // dua log: dilewati lalu sukses
      emailLog("skipped", { reason: "real_submit_off" }),
      emailLog("success", { note: "terkirim" }),
    ]);
    await app.goto("/approvals"); // buka halaman Persetujuan
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    await expect(app.getByRole("heading", { name: "Staf Admin" })).toBeVisible(); // kartu ada di Riwayat
    await expect(app.getByTestId("email-test-mode")).toHaveCount(0); // tanpa lencana mode uji
  });
});

// Kelompok tes untuk lampiran email.
test.describe("Persetujuan: lampiran email", () => {
  const CV_URL = "https://proyek.supabase.co/storage/v1/object/sign/resumes/cv-1.pdf?token=RAHASIA-TOKEN"; // tautan CV bertoken rahasia contoh
  const profile = (over: Record<string, unknown> = {}) => ({ // pembantu: profil contoh dengan tiga dokumen
    id: TEST_USER_ID,
    full_name: "Budi Uji",
    resume_url: `${TEST_USER_ID}/cv-1.pdf`,
    transcript_url: `${TEST_USER_ID}/transcript-111.pdf`,
    portfolio_file_url: `${TEST_USER_ID}/portfolio-222.pdf`,
    ...over,
  });
  const mailLog = (status: string, details: Record<string, any>) => ({ // pembantu: log email dengan status dan rincian
    action: "email_apply",
    status,
    job_id: "job-apr-mail",
    created_at: isoAgo(60_000),
    details: { to: "hrd@perusahaan.test", approval_request_id: "apr-mail", ...details },
  });

  // Pembantu: data contoh persetujuan, lowongan, profil, dan Gmail terhubung.
  function seed(backend: import("./helpers/mockBackend").MockBackend, opts: { description?: string; approval?: Record<string, unknown>; profile?: Record<string, unknown> | null } = {}) {
    backend.state.history = [approvedApproval("apr-mail", { job_title: "Staf Admin", company: "PT Surat", resume_url: CV_URL, ...opts.approval })]; // riwayat persetujuan
    backend.state.jobs = [jobRow("job-apr-mail", { title: "Staf Admin", description: opts.description ?? "Kirim CV, transkrip nilai, dan portofolio ke hrd@perusahaan.test." })]; // lowongan dengan deskripsi
    backend.state.profiles = opts.profile === null ? [] : [opts.profile ?? profile()]; // profil, atau kosong bila null
    backend.state.gmail = true; // Gmail terhubung
    backend.state.gmailEmail = "pelamar@gmail.test"; // alamat Gmail pengirim
  }

  // Pembantu: buka halaman Persetujuan lalu panel Kirim lewat Email.
  async function openPanel(app: import("@playwright/test").Page) {
    await app.goto("/approvals"); // buka halaman
    await app.getByRole("button", { name: /Opsi lain: Kirim lewat Email/ }).click(); // buka opsi Kirim lewat Email
  }

  // Sebelum konfirmasi: CV (nama berkas), Cover letter (PDF), dan dokumen yang diminta lowongan tampil sebagai lampiran.
  test("sebelum konfirmasi: CV (nama berkas), Cover letter (PDF), dan dokumen yang diminta lowongan tampil; tidak ada teks 'tanpa lampiran'", async ({ app, backend }) => {
    seed(backend); // data contoh
    await openPanel(app); // buka panel

    const box = app.getByTestId("email-attachments"); // kotak lampiran
    await expect(box).toBeVisible(); // kotak tampil
    await expect(box.getByText("Lampiran yang akan dikirim")).toBeVisible(); // judul kotak
    await expect(app.getByTestId("email-attachment-cv")).toHaveText("CV (CV-Budi-Uji.pdf)"); // lampiran CV dengan nama berkas
    await expect(app.getByTestId("email-attachment-cover_letter")).toHaveText("Cover letter (PDF)"); // lampiran surat lamaran PDF
    await expect(app.getByTestId("email-attachment-transcript")).toHaveText("Transkrip nilai (Budi-Uji-Transcript.pdf)"); // lampiran transkrip
    await expect(app.getByTestId("email-attachment-portfolio")).toHaveText("Portofolio (Budi-Uji-Portfolio.pdf)"); // lampiran portofolio
    await expect(box.getByRole("status")).toHaveCount(0); // tanpa pesan status
    await expect(app.getByText(/tanpa lampiran/i)).toHaveCount(0); // tanpa peringatan tanpa lampiran
    await expect(app.getByText(/RAHASIA-TOKEN/)).toHaveCount(0); // token tautan tidak bocor ke layar
  });

  // Lowongan yang tidak meminta transkrip atau portofolio: hanya CV dan Cover letter (PDF).
  test("lowongan yang tidak meminta transkrip atau portofolio: hanya CV dan Cover letter (PDF)", async ({ app, backend }) => {
    seed(backend, { description: "Kami mencari staf admin. Kirim CV ke hrd@perusahaan.test." }); // deskripsi tanpa permintaan dokumen tambahan
    await openPanel(app); // buka panel
    await expect(app.getByTestId("email-attachment-cv")).toBeVisible(); // lampiran CV
    await expect(app.getByTestId("email-attachment-cover_letter")).toBeVisible(); // lampiran surat lamaran
    await expect(app.getByTestId("email-attachment-transcript")).toHaveCount(0); // tanpa transkrip
    await expect(app.getByTestId("email-attachment-portfolio")).toHaveCount(0); // tanpa portofolio
  });

  // Konfirmasi menampilkan alamat Gmail pengirim dan daftar lampiran sebelum mengantrekan email.
  test("konfirmasi menampilkan alamat Gmail pengirim dan daftar lampiran sebelum mengantre email", async ({ app, backend }) => {
    seed(backend); // data contoh
    backend.override("POST /api/automation/queue", { status: 200, body: { id: "queue-mail-1", status: "pending" } }); // backend palsu menjawab antrean
    await openPanel(app); // buka panel

    await app.getByLabel("Email rekruter (tujuan)").fill("hrd@perusahaan.test"); // isi email rekruter
    await app.getByRole("button", { name: "Kirim lewat Email", exact: true }).click(); // klik Kirim lewat Email
    await expect(app.getByTestId("email-confirm-sender")).toContainText("pelamar@gmail.test"); // konfirmasi menampilkan pengirim
    const confirm = app.getByTestId("email-confirm-attachments"); // daftar lampiran konfirmasi
    await expect(confirm).toContainText("CV (CV-Budi-Uji.pdf)"); // lampiran CV
    await expect(confirm).toContainText("Cover letter (PDF)"); // lampiran surat lamaran
    await expect(confirm).toContainText("Transkrip nilai (Budi-Uji-Transcript.pdf)"); // lampiran transkrip
    await expect(confirm).toContainText("Portofolio (Budi-Uji-Portfolio.pdf)"); // lampiran portofolio
    expect(backend.callsTo("POST", "/api/automation/queue")).toHaveLength(0); // belum ada panggilan antrean

    await app.getByRole("button", { name: "Ya, masukkan ke antrean" }).click(); // klik konfirmasi
    await expect(app.getByText("dalam antrean")).toBeVisible(); // status dalam antrean
    const calls = backend.callsTo("POST", "/api/automation/queue"); // panggilan antrean yang tercatat
    expect(calls).toHaveLength(1); // tepat satu
    // Kontrak antrean tidak berubah: hanya id persetujuan dan alamat; lampiran dipilih worker, bukan klien.
    expect(calls[0].body).toMatchObject({ job_type: "email_apply", payload: { approval_request_id: "apr-mail", apply_email: "hrd@perusahaan.test" } }); // isi permintaan antrean hanya id persetujuan dan alamat
    expect(Object.keys((calls[0].body as any).payload).sort()).toEqual(["apply_email", "approval_request_id"]); // kunci muatan tepat dua
  });

  // Tanpa CV: wajib centang konfirmasi eksplisit, reset saat konfirmasi dibuka ulang, lalu antrekan tanpa CV.
  test("tanpa CV: wajib centang konfirmasi eksplisit, reset saat konfirmasi dibuka ulang, lalu antrekan mencatat opt-in", async ({ app, backend }) => {
    seed(backend, { approval: { resume_url: null }, profile: profile({ resume_url: null }), description: "Kirim CV." }); // persetujuan dan profil tanpa CV
    backend.state.gmailEmail = null; // Gmail tidak diketahui
    backend.override("POST /api/automation/queue", { status: 200, body: { id: "queue-no-cv", status: "pending" } }); // backend palsu menjawab antrean
    await openPanel(app); // buka panel

    const warning = app.getByTestId("email-attachment-warning-no_cv"); // peringatan tanpa CV
    await expect(warning).toContainText("Kamu belum mengunggah CV; email terkirim tanpa CV"); // teks peringatan
    await expect(warning.getByRole("link", { name: "Unggah CV di Profil" })).toHaveAttribute("href", "/profile"); // tautan ke Profil untuk unggah CV
    await expect(app.getByTestId("email-attachment-cv")).toHaveCount(0); // lampiran CV tidak ada
    await expect(app.getByTestId("email-attachment-cover_letter")).toBeVisible(); // lampiran surat lamaran ada

    await app.getByLabel("Email rekruter (tujuan)").fill("hrd@perusahaan.test"); // isi email rekruter
    await expect(app.getByRole("button", { name: "Kirim lewat Email", exact: true })).toBeEnabled(); // tombol kirim aktif
    await app.getByRole("button", { name: "Kirim lewat Email", exact: true }).click(); // klik Kirim lewat Email
    await expect(app.getByTestId("email-confirm-attachments")).toContainText("tanpa CV"); // konfirmasi menyebut tanpa CV
    await expect(app.getByTestId("email-confirm-sender")).toContainText("sambungkan ulang Gmail di Pengaturan agar alamat pengirim tampil di sini"); // pengirim tidak diketahui
    const consent = app.getByTestId("email-confirm-no-cv"); // kotak centang tanpa CV
    const send = app.getByRole("button", { name: "Ya, masukkan ke antrean" }); // tombol konfirmasi antrean
    await expect(consent).not.toBeChecked(); // kotak belum dicentang
    await expect(send).toBeDisabled(); // tombol konfirmasi mati
    await consent.check(); // centang kotak
    await expect(send).toBeEnabled(); // tombol konfirmasi aktif
    await app.getByRole("button", { name: "Batal" }).click(); // klik Batal
    await app.getByRole("button", { name: "Kirim lewat Email", exact: true }).click(); // buka konfirmasi lagi
    await expect(consent).not.toBeChecked(); // kotak kembali kosong
    await expect(send).toBeDisabled(); // tombol konfirmasi mati lagi
    await consent.check(); // centang lagi
    await expect(send).toBeEnabled(); // tombol aktif
    await send.click(); // klik konfirmasi
    await expect(app.getByText("dalam antrean")).toBeVisible(); // status dalam antrean
    const calls = backend.callsTo("POST", "/api/automation/queue"); // panggilan antrean yang tercatat
    expect(calls).toHaveLength(1); // tepat satu
    expect((calls[0].body as any).payload).toMatchObject({ approval_request_id: "apr-mail", apply_email: "hrd@perusahaan.test", allow_without_cv: true });
  });

  // Tanpa CV saat pratinjau lampiran tidak tersedia (data lowongan tidak termuat): tetap wajib centang konfirmasi.
  test("tanpa CV saat pratinjau lampiran tidak tersedia (data lowongan tidak termuat): tetap wajib centang konfirmasi tanpa CV", async ({ app, backend }) => {
    seed(backend, { approval: { resume_url: null }, profile: null, description: "Kirim CV." }); // persetujuan tanpa CV dan tanpa profil
    backend.state.jobs = []; // data lowongan tidak termuat
    backend.override("POST /api/automation/queue", { status: 200, body: { id: "queue-no-cv-fallback", status: "pending" } }); // backend palsu menjawab antrean
    await openPanel(app); // buka panel

    await app.getByLabel("Email rekruter (tujuan)").fill("hrd@perusahaan.test"); // isi email rekruter
    await app.getByRole("button", { name: "Kirim lewat Email", exact: true }).click(); // klik Kirim lewat Email
    await expect(app.getByTestId("email-confirm-attachments")).toHaveCount(0); // daftar lampiran tidak tampil
    const consent = app.getByTestId("email-confirm-no-cv"); // kotak centang tanpa CV
    const send = app.getByRole("button", { name: "Ya, masukkan ke antrean" }); // tombol konfirmasi antrean
    await expect(consent).not.toBeChecked(); // kotak belum dicentang
    await expect(send).toBeDisabled(); // tombol konfirmasi mati
    await consent.check(); // centang kotak
    await expect(send).toBeEnabled(); // tombol konfirmasi aktif
    await send.click(); // klik konfirmasi
    await expect(app.getByText("dalam antrean")).toBeVisible(); // status dalam antrean
    const calls = backend.callsTo("POST", "/api/automation/queue"); // panggilan antrean yang tercatat
    expect(calls).toHaveLength(1); // tepat satu
    expect((calls[0].body as any).payload).toMatchObject({ approval_request_id: "apr-mail", apply_email: "hrd@perusahaan.test", allow_without_cv: true });
  });

  // Pembantu: data contoh bila percobaan kirim sebelumnya gagal mengunduh CV.
  const seedCvDownloadFailed = (backend: Parameters<typeof seed>[0]) => {
    seed(backend); // data contoh
    backend.state.queue = [ // tugas email yang gagal
      {
        id: "queue-cv-fail",
        job_type: "email_apply",
        status: "failed",
        payload: { approval_request_id: "apr-mail", apply_email: "hrd@perusahaan.test" },
        error_message: "Berkas CV pada persetujuan ini gagal diunduh untuk dilampirkan dan pengiriman tanpa CV belum dikonfirmasi; email tidak dikirim.",
        created_at: isoAgo(30_000),
      },
    ];
    backend.override("POST /api/automation/queue", { status: 200, body: { id: "queue-cv-retry", status: "pending" } }); // backend palsu menjawab antrean
  };

  // Gangguan unduh CV sementara: tombol Coba kirim ulang (tetap wajib CV) langsung aktif, tanpa centang dan tanpa allow_without_cv.
  test("gangguan unduh CV sementara: Coba kirim ulang (tetap wajib CV) langsung aktif, tanpa centang dan tanpa allow_without_cv", async ({ app, backend }) => {
    seedCvDownloadFailed(backend); // data gangguan unduh CV
    await openPanel(app); // buka panel

    await app.getByLabel("Email rekruter (tujuan)").fill("hrd@perusahaan.test"); // isi email rekruter
    await app.getByRole("button", { name: "Kirim lewat Email", exact: true }).click(); // klik Kirim lewat Email
    await expect(app.getByTestId("email-confirm-cv-retry-note")).toContainText("Kirim ulang dengan CV yang sama"); // catatan coba ulang tampil
    const retry = app.getByRole("button", { name: "Coba kirim ulang (tetap wajib CV)" }); // tombol coba kirim ulang
    await expect(retry).toBeVisible(); // tombol tampil
    await expect(retry).toBeEnabled(); // tombol aktif
    await expect(app.getByTestId("email-confirm-no-cv")).not.toBeChecked(); // kotak tanpa CV belum dicentang
    // Kirim tanpa CV tetap pilihan eksplisit terpisah: terkunci sampai kotak centang dipilih.
    await expect(app.getByRole("button", { name: "Kirim tanpa CV" })).toBeDisabled(); // kirim tanpa CV tetap terkunci
    await retry.click(); // klik coba kirim ulang
    await expect(app.getByText("dalam antrean")).toBeVisible(); // status dalam antrean
    const calls = backend.callsTo("POST", "/api/automation/queue"); // panggilan antrean yang tercatat
    expect(calls).toHaveLength(1); // tepat satu
    const payload = (calls[0].body as any).payload; // muatan antrean
    expect(payload).toMatchObject({ approval_request_id: "apr-mail", apply_email: "hrd@perusahaan.test" }); // muatan berisi id persetujuan dan alamat
    expect("allow_without_cv" in payload).toBe(false); // tanpa allow_without_cv
  });

  // Resume_url ada tetapi percobaan sebelumnya gagal mengunduh CV: catatan tampil dan centang kirim tanpa CV tetap diperlukan.
  test("resume_url ada tetapi percobaan sebelumnya gagal mengunduh CV: tampilkan catatan & centang kirim tanpa CV sebagai pilihan eksplisit terpisah", async ({ app, backend }) => {
    seedCvDownloadFailed(backend); // data gangguan unduh CV
    await openPanel(app); // buka panel

    await app.getByLabel("Email rekruter (tujuan)").fill("hrd@perusahaan.test"); // isi email rekruter
    await app.getByRole("button", { name: "Kirim lewat Email", exact: true }).click(); // klik Kirim lewat Email
    await expect(app.getByTestId("email-confirm-cv-retry-note")).toContainText("gagal mengunduh berkas CV"); // catatan coba ulang tampil
    const consent = app.getByTestId("email-confirm-no-cv"); // kotak tanpa CV
    const send = app.getByRole("button", { name: "Kirim tanpa CV" }); // tombol kirim tanpa CV
    await expect(consent).not.toBeChecked(); // kotak belum dicentang
    await expect(send).toBeDisabled(); // tombol mati
    await consent.check(); // centang kotak
    await expect(send).toBeEnabled(); // tombol aktif
    await send.click(); // klik tombol kirim
    await expect(app.getByText("dalam antrean")).toBeVisible(); // status dalam antrean
    const calls = backend.callsTo("POST", "/api/automation/queue"); // panggilan antrean yang tercatat
    expect(calls).toHaveLength(1); // tepat satu
    expect((calls[0].body as any).payload).toMatchObject({ approval_request_id: "apr-mail", apply_email: "hrd@perusahaan.test", allow_without_cv: true }); // muatan antrean berisi id persetujuan dan alamat
  });

  // CV baru diunggah sesudah draf diajukan: peringatan menyuruh mengajukan ulang, bukan belum mengunggah CV.
  test("CV baru diunggah sesudah draf diajukan: peringatan menyuruh mengajukan ulang, bukan 'belum mengunggah'", async ({ app, backend }) => {
    seed(backend, { approval: { resume_url: null }, description: "Kirim CV." }); // persetujuan tanpa CV, profil punya CV
    await openPanel(app); // buka panel
    await expect(app.getByTestId("email-attachment-warning-cv_not_on_approval")).toContainText("Ajukan draf lagi"); // peringatan: ajukan ulang draf
    await expect(app.getByTestId("email-attachment-warning-no_cv")).toHaveCount(0); // peringatan tanpa CV tidak tampil
  });

  // Dokumen diminta lowongan tetapi belum ada di profil: peringatan tampil dan dokumen tidak masuk daftar.
  test("dokumen diminta lowongan tetapi belum ada di profil: peringatan dan tidak masuk daftar", async ({ app, backend }) => {
    seed(backend, { profile: profile({ transcript_url: null }) }); // profil tanpa transkrip
    await openPanel(app); // buka panel
    await expect(app.getByTestId("email-attachment-warning-document_missing")).toContainText("meminta transkrip nilai"); // peringatan dokumen belum ada
    await expect(app.getByTestId("email-attachment-transcript")).toHaveCount(0); // transkrip tidak masuk daftar
    await expect(app.getByTestId("email-attachment-portfolio")).toBeVisible(); // portofolio tetap masuk daftar
  });

  // Profil tidak terbaca: daftar lampiran tidak ditampilkan (tidak menebak), tetapi panel tetap bekerja.
  test("profil tidak terbaca: daftar lampiran tidak ditampilkan (tidak menebak), panel tetap bekerja", async ({ app, backend }) => {
    seed(backend); // data contoh
    backend.override("GET /rest/v1/profiles", { status: 500, body: {} }); // pembacaan profil gagal
    await openPanel(app); // buka panel
    await expect(app.getByRole("button", { name: "Kirim lewat Email", exact: true })).toBeVisible(); // tombol kirim tetap ada
    await expect(app.getByTestId("email-attachments")).toHaveCount(0); // daftar lampiran tidak tampil
  });

  // Sesudah terkirim: baris status menampilkan nama lampiran dari log, tanpa membuka panel.
  test("sesudah terkirim: baris status menampilkan nama lampiran dari log, tanpa membuka panel", async ({ app, backend }) => {
    seed(backend); // data contoh
    backend.state.logs = [ // log kirim sukses dengan daftar lampiran
      mailLog("success", { // log sukses
        note: "email sent; message_id=m1",
        attachments: [ // tiga lampiran terkirim
          { kind: "cv", filename: "CV-Budi-Uji.pdf", bytes: 4017 },
          { kind: "cover_letter", filename: "Budi-Uji-Cover-Letter.pdf", bytes: 1200 },
          { kind: "portfolio", filename: "Budi-Uji-Portfolio.pdf", bytes: 5000 },
        ],
        dropped: [{ kind: "transcript", reason: "unavailable", note: "tidak ada berkas di profil" }], // satu dokumen tidak terlampir
      }),
    ];
    await app.goto("/approvals"); // buka halaman Persetujuan
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat

    const line = app.getByTestId("email-sent-attachments"); // baris lampiran terkirim
    await expect(line).toContainText("Terkirim dengan lampiran: CV (CV-Budi-Uji.pdf), Cover letter (PDF), Portofolio (Budi-Uji-Portfolio.pdf)"); // daftar lampiran terkirim
    await expect(line).toContainText("Tidak terlampir: Transkrip nilai (tidak bisa diambil)"); // daftar dokumen yang tidak terlampir
    await expect(app.getByText("sudah dipakai")).toBeVisible(); // persetujuan sudah dipakai
    // Sudah terkirim: pratinjau "akan dikirim" tidak tampil lagi.
    await app.getByRole("button", { name: /Opsi lain: Kirim lewat Email/ }).click(); // buka opsi Kirim lewat Email
    await expect(app.getByTestId("email-attachments")).toHaveCount(0); // pratinjau akan dikirim tidak tampil lagi
  });

  // Email lama yang terkirim sebelum fitur lampiran (log tanpa daftar): tidak ada baris lampiran.
  test("email lama yang terkirim sebelum fitur lampiran (log tanpa daftar): tidak ada baris lampiran, tetap sudah dipakai", async ({ app, backend }) => {
    seed(backend); // data contoh
    backend.state.logs = [mailLog("success", { note: "email sent; message_id=m0" })]; // log sukses tanpa daftar lampiran
    await app.goto("/approvals"); // buka halaman Persetujuan
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    await expect(app.getByText("sudah dipakai")).toBeVisible(); // persetujuan sudah dipakai
    await expect(app.getByTestId("email-sent-attachments")).toHaveCount(0); // tanpa baris lampiran
  });
});

// Kelompok tes untuk pembagian tab Menunggu dan Riwayat.
test.describe("Persetujuan: pembagian tab Menunggu dan Riwayat", () => {
  // Disetujui tetapi belum terkirim tetap di Menunggu dengan label status, sedangkan Riwayat hanya yang sudah terkirim, ditolak, atau kedaluwarsa.
  test("disetujui tetapi belum terkirim tetap di Menunggu dengan label status; Riwayat hanya terkirim, ditolak, kedaluwarsa", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-new", { job_title: "Draf Baru" })]; // satu draf baru menunggu keputusan
    backend.state.history = [ // riwayat dengan enam keadaan berbeda
      approvedApproval("apr-proc", { job_title: "Sedang Jalan" }),
      approvedApproval("apr-fill", { job_title: "Terisi Saja" }),
      approvedApproval("apr-fail", { job_title: "Agen Gagal" }),
      approvedApproval("apr-sent", { job_title: "Sudah Terkirim" }),
      approval("apr-rej", { job_title: "Ditolak Pengguna", status: "rejected", reviewed_at: isoAgo(60_000) }),
      approval("apr-exp", { job_title: "Sudah Lewat", status: "expired", expires_at: isoAgo(60_000), reviewed_at: isoAgo(120_000) }),
    ];
    backend.state.queue = [ // antrean untuk empat persetujuan
      queueRow("queue-proc", "apr-proc", "processing"),
      queueRow("queue-fill", "apr-fill", "completed"),
      queueRow("queue-fail", "apr-fail", "failed", { error_message: "Timeout membuka formulir" }),
      queueRow("queue-sent", "apr-sent", "completed"),
    ];
    backend.state.logs = [ // log untuk dua persetujuan
      stoppedLog("queue-fill", "apr-fill", "not_allowed"),
      applyLog("queue-sent", "apr-sent", "success", { confirmation_phrase: "Terima kasih" }),
    ];
    await app.goto("/approvals"); // buka halaman Persetujuan

    // Menunggu: draf baru + tiga persetujuan yang belum terkirim.
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("4"); // Menunggu berisi empat
    await expect(app.getByRole("button", { name: /Riwayat/ })).toContainText("3"); // Riwayat berisi tiga
    for (const title of ["Draf Baru", "Sedang Jalan", "Terisi Saja", "Agen Gagal"]) { // empat kartu belum terkirim
      await expect(app.getByRole("heading", { name: title })).toBeVisible();
    }
    for (const title of ["Sudah Terkirim", "Ditolak Pengguna", "Sudah Lewat"]) { // tiga kartu yang sudah selesai tidak di Menunggu
      await expect(app.getByRole("heading", { name: title })).toHaveCount(0);
    }
    await expect(app.getByText("Menunggu persetujuan", { exact: true })).toBeVisible(); // label draf menunggu persetujuan
    await expect(app.getByText("Sedang diproses", { exact: true })).toBeVisible(); // label sedang diproses
    await expect(app.getByText("Terisi, belum terkirim", { exact: true })).toBeVisible(); // label terisi belum terkirim
    await expect(app.getByText("Belum terkirim, bisa dicoba lagi", { exact: true })).toBeVisible(); // label belum terkirim dan bisa dicoba lagi
    // Hanya draf yang menunggu keputusan yang punya tombol Periksa.
    await expect(app.getByRole("button", { name: /Periksa/ })).toHaveCount(1); // hanya draf yang punya tombol Periksa

    // Riwayat: terkirim, ditolak, dan kedaluwarsa, tanpa yang masih berjalan.
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    for (const title of ["Sudah Terkirim", "Ditolak Pengguna", "Sudah Lewat"]) { // tiga kartu selesai ada di Riwayat
      await expect(app.getByRole("heading", { name: title })).toBeVisible();
    }
    for (const title of ["Draf Baru", "Sedang Jalan", "Terisi Saja", "Agen Gagal"]) { // empat kartu belum selesai tidak di Riwayat
      await expect(app.getByRole("heading", { name: title })).toHaveCount(0);
    }
    await expect(app.getByText("Terkirim", { exact: true }).first()).toBeVisible(); // label Terkirim
    await expect(app.getByText("Ditolak", { exact: true })).toBeVisible(); // label Ditolak
    await expect(app.getByText("Kedaluwarsa", { exact: true })).toBeVisible(); // label Kedaluwarsa
    await expect(app.getByRole("button", { name: /Periksa/ })).toHaveCount(0); // tanpa tombol Periksa
  });

  // Agen gagal dan masa berlaku persetujuan habis: tidak bisa dicoba lagi, dan ditutup di Riwayat sebagai kedaluwarsa.
  test("agen gagal dan masa berlaku persetujuan habis: tidak bisa dicoba lagi, ditutup di Riwayat sebagai kedaluwarsa", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-late", { job_title: "Gagal Lama", expires_at: isoAgo(30 * 60_000) })]; // persetujuan kedaluwarsa
    backend.state.queue = [queueRow("queue-late", "apr-late", "failed", { error_message: "Timeout membuka formulir" })]; // tugas gagal
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByRole("heading", { name: "Semua sudah diperiksa" })).toBeVisible(); // tab Menunggu bersih
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    await expect(app.getByRole("heading", { name: "Gagal Lama" })).toBeVisible(); // kartu ada di Riwayat
    await expect(app.getByText("Kedaluwarsa, belum terkirim", { exact: true })).toBeVisible(); // label kedaluwarsa belum terkirim
  });

  // Tombol Saya sudah mengirimnya sendiri tidak ada, dan panel kirim sendiri tetap menawarkan buka formulir dan salin isian agen.
  test("tombol 'Saya sudah mengirimnya sendiri' tidak ada; panel kirim sendiri tetap menawarkan buka formulir dan salin isian", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-m", { job_title: "Berhenti Sebelum Kirim" })]; // persetujuan disetujui
    backend.state.jobs = [jobRow("job-apr-m", { external_url: "https://jobs.example.test/job-apr-m" })]; // lowongan terkait
    backend.state.queue = [queueRow("queue-m", "apr-m", "completed")]; // tugas selesai
    backend.state.logs = [stoppedLog("queue-m", "apr-m", "not_allowed")]; // log agen berhenti
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Terisi, belum terkirim", { exact: true })).toBeVisible(); // label terisi belum terkirim
    const manual = app.getByRole("region", { name: "Kirim sendiri di situs lowongan" }); // panel kirim sendiri
    await expect(manual).toBeVisible(); // panel tampil
    await expect(manual.getByRole("link", { name: /Buka formulir lowongan/ })).toBeVisible(); // tautan buka formulir
    await expect(manual.getByText("Salin isian agen (1)")).toBeVisible(); // tombol salin isian agen
    await expect(app.getByRole("button", { name: /Saya sudah mengirimnya sendiri/ })).toHaveCount(0); // tanpa tombol sudah mengirim sendiri
    await expect(app.getByText(/sudah mengirimnya sendiri/i)).toHaveCount(0); // tanpa teks sudah mengirim sendiri
    await expect(app.getByRole("button", { name: /Ya, tandai terkirim/ })).toHaveCount(0); // tanpa tombol tandai terkirim
    expect(backend.callsTo("POST", "/api/approvals/apr-m/mark-sent")).toHaveLength(0); // tidak ada panggilan mark-sent
  });
});

// Kelompok tes untuk persetujuan tanpa antrean, seperti LinkedIn dan email langsung.
test.describe("Persetujuan: disetujui tanpa antrean (LinkedIn, email langsung)", () => {
  const LINKEDIN_URL = "https://www.linkedin.com/jobs/view/999"; // tautan LinkedIn contoh

  // Pembantu: buka halaman Persetujuan lalu setujui kartu pertama.
  async function approveFirst(app: import("@playwright/test").Page) {
    await app.goto("/approvals"); // buka halaman
    await app.getByRole("button", { name: /Periksa/ }).click(); // klik Periksa
    await app.getByRole("dialog").getByRole("button", { name: /Setujui/ }).click(); // klik Setujui
  }

  // Jawaban approve manual_only: pesan jujur, kartu berlabel Perlu diisi sendiri, tanpa Menunggu giliran.
  test("jawaban approve manual_only: toast jujur, kartu berlabel Perlu diisi sendiri, tanpa Menunggu giliran dan tanpa tombol sudah terkirim", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-li", { platform: "linkedin", job_title: "Frontend Engineer" })]; // persetujuan LinkedIn menunggu
    backend.state.jobs = [jobRow("job-apr-li", { platform_source: "linkedin", external_url: LINKEDIN_URL })]; // lowongan terkait
    backend.state.approveExtra = { apply_channel: "manual", queued: false, queue_job_id: null, manual_only: true }; // backend palsu menjawab saluran manual dan tidak diantrekan
    await approveFirst(app); // setujui kartu pertama

    await expect(app.getByText("Disetujui. Lamar sendiri di situs lowongan.")).toBeVisible(); // pesan lamar sendiri
    await expect(app.getByText("Disetujui. Lamaran masuk antrean agen.")).toHaveCount(0); // pesan masuk antrean tidak tampil
    await expect(app.getByRole("heading", { name: "Frontend Engineer" })).toBeVisible(); // kartu tampil
    await expect(app.getByText("Perlu diisi sendiri", { exact: true })).toBeVisible(); // label perlu diisi sendiri
    await expect(app.getByText("Menunggu giliran")).toHaveCount(0); // tanpa label menunggu giliran
    await expect(app.getByText("Agen belum dijalankan")).toHaveCount(0); // tanpa label agen belum dijalankan
    const notice = app.getByTestId("not-queued-notice"); // pemberitahuan tidak diantrekan
    await expect(notice).toHaveAttribute("data-route", "manual"); // jalur manual
    await expect(notice.getByRole("link", { name: /Buka lowongan/ })).toHaveAttribute("href", LINKEDIN_URL); // tautan buka lowongan
    await expect(app.getByRole("button", { name: /sudah (kukirim|mengirim)/i })).toHaveCount(0); // tanpa tombol sudah mengirim
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("1"); // Menunggu tetap satu
    await expect(app.getByRole("button", { name: /Riwayat/ })).toContainText("0"); // Riwayat tetap nol
    expect(backend.callsTo("POST", "/api/approvals/apr-li/mark-sent")).toHaveLength(0); // tidak ada panggilan mark-sent
  });

  // Jawaban approve email_direct: pesan menyebut panel Email dan kartu berlabel Kirim lewat panel Email.
  test("jawaban approve email_direct: toast menyebut panel Email dan kartu berlabel Kirim lewat panel Email", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-em", { platform: "jooble", job_title: "Data Analyst" })]; // persetujuan menunggu
    backend.state.approveExtra = { apply_channel: "email_direct", queued: false, queue_job_id: null }; // backend palsu menjawab saluran email langsung
    await approveFirst(app); // setujui kartu pertama

    await expect(app.getByText("Disetujui. Kirim lewat panel Email.", { exact: true })).toBeVisible(); // pesan menyebut panel Email
    await expect(app.getByText("Kirim lewat panel Email", { exact: true })).toBeVisible(); // label kartu
    await expect(app.getByText("Menunggu giliran")).toHaveCount(0); // tanpa label menunggu giliran
    await expect(app.getByTestId("not-queued-notice")).toHaveAttribute("data-route", "email_direct"); // jalur email langsung
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("1"); // Menunggu tetap satu
  });

  // Dimuat ulang tanpa jawaban approve: jalurnya dibaca dari data lowongan, dan yang kedaluwarsa tidak ikut tampil di Menunggu.
  test("dimuat ulang tanpa jawaban approve: jalurnya dibaca dari data lowongan, dan yang kedaluwarsa tanpa tugas pindah ke Riwayat", async ({ app, backend }) => {
    backend.state.history = [ // empat persetujuan dengan jalur berbeda
      approvedApproval("apr-li", { platform: "linkedin", job_title: "Dari LinkedIn" }),
      approvedApproval("apr-em", { platform: "jooble", job_title: "Lewat Email" }),
      approvedApproval("apr-ws", { platform: "web", job_title: "Situs Biasa" }),
      approvedApproval("apr-old", { platform: "linkedin", job_title: "LinkedIn Lama", expires_at: isoAgo(60 * 60_000) }),
    ];
    backend.state.jobs = [ // lowongan terkait
      jobRow("job-apr-li", { platform_source: "linkedin", external_url: LINKEDIN_URL }),
      jobRow("job-apr-em", { platform_source: "jooble", external_url: "https://jooble.example.test/em", description: "Kirim CV ke hr@perusahaan-contoh.co.id" }),
      jobRow("job-apr-ws", { platform_source: "web", external_url: "https://karier.example.test/ws" }),
      jobRow("job-apr-old", { platform_source: "linkedin", external_url: LINKEDIN_URL }),
    ];
    await app.goto("/approvals"); // buka halaman Persetujuan

    const card = (title: string) => app.getByRole("heading", { name: title }).locator("xpath=ancestor::div[contains(@class,'group')][1]"); // pencari kartu dari judul
    await expect(card("Dari LinkedIn").getByText("Perlu diisi sendiri", { exact: true })).toBeVisible(); // kartu LinkedIn: perlu diisi sendiri
    await expect(card("Lewat Email").getByText("Kirim lewat panel Email", { exact: true })).toBeVisible(); // kartu email: kirim lewat panel Email
    // lowongan biasa tetap lewat jalur antrean: belum ada tugas = Menunggu giliran
    await expect(card("Situs Biasa").getByText("Menunggu giliran")).toBeVisible(); // kartu situs biasa: menunggu giliran
    await expect(app.getByRole("heading", { name: "LinkedIn Lama" })).toHaveCount(0); // kartu kedaluwarsa tidak di Menunggu

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    await expect(card("LinkedIn Lama").getByText("Kedaluwarsa, belum terkirim")).toBeVisible(); // kartu kedaluwarsa di Riwayat
  });
});

// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM
/**
 * REQ-051 butir 4: isian Data Pribadi yang kosong (telepon, negara, ...) dilengkapi langsung di modal persetujuan.
 * Menyimpan memakai PUT /api/automation/settings, tempat yang sama dengan Pengaturan Agen. Menyimpan bukan menyetujui:
 * POST approve hanya terjadi lewat klik Setujui yang terpisah.
 */
// Kelompok tes untuk melengkapi data pribadi langsung di modal persetujuan.
test.describe("Persetujuan: lengkapi data pribadi di modal", () => {
  const emptyAnswer = (question: string) => ({ question, answer: "", confidence: 0, needs_review: true, source: "default" }); // pembantu: jawaban kosong untuk satu pertanyaan
  const OTHER_SETTINGS = { first_name: "Budi", desired_salary: 6_000_000, require_visa: "no", pause_before_submit: true, search_keywords: ["frontend"] }; // pengaturan lain yang tidak boleh berubah

  // Pembantu: buka halaman Persetujuan lalu modal peninjauan.
  async function openModal(app: import("@playwright/test").Page) {
    await app.goto("/approvals"); // buka halaman
    await app.getByRole("button", { name: /Periksa/ }).click(); // klik Periksa
    const dialog = app.getByRole("dialog"); // modal
    await expect(dialog.getByRole("heading", { name: "Persetujuan Lamaran" })).toBeVisible(); // judul modal tampil
    return dialog; // kembalikan modal
  }

  // Telepon dan negara kosong: dua kolom, simpan mengirim PUT parsial, modal tetap terbuka, dan Setujui belum terjadi.
  test("telepon dan negara kosong: dua kolom, simpan mengirim PUT parsial, modal tetap terbuka, Setujui tidak dipanggil", async ({ app, backend }) => {
    backend.state.settings = { ...OTHER_SETTINGS }; // pengaturan awal
    backend.state.pending = [ // persetujuan dengan tiga jawaban kosong
      approval("apr-1", { answers: [emptyAnswer("Phone"), emptyAnswer("Country"), emptyAnswer("LinkedIn Profile")] }),
    ];
    const dialog = await openModal(app); // buka modal

    const form = dialog.getByTestId("approval-personal-data-form"); // formulir data pribadi
    await expect(form).toBeVisible(); // formulir tampil
    await expect(form.getByRole("heading", { name: "Lengkapi data pribadi" })).toBeVisible(); // judul formulir
    // Hanya dua kolom: LinkedIn bukan Data Pribadi, jadi tidak ada kolomnya. Petunjuk lama dan tautan "Isi Data Pribadi" tidak tampil.
    await expect(form.getByRole("textbox")).toHaveCount(2); // hanya dua kolom
    const phone = form.getByLabel("Nomor telepon"); // kolom telepon
    const country = form.getByLabel("Negara"); // kolom negara
    await expect(phone).toHaveAttribute("autocomplete", "tel"); // atribut autocomplete telepon
    await expect(phone).toHaveAttribute("type", "tel"); // jenis isian telepon
    await expect(country).toHaveAttribute("autocomplete", "country-name"); // atribut autocomplete negara
    await expect(dialog.getByTestId("approval-personal-data-hint")).toHaveCount(0); // petunjuk lama tidak tampil
    await expect(dialog.getByRole("link", { name: "Isi Data Pribadi" })).toHaveCount(0); // tautan lama tidak tampil
    await expect(form.getByText("Isian formulir: Phone")).toBeVisible(); // keterangan isian formulir
    await expect(dialog.getByText("(kosong: isi dulu di Profil atau Pengaturan Agen)")).toHaveCount(3); // tiga baris jawaban masih kosong
    // Pengaturan dibaca saat modal dibuka (mode pengembangan menjalankan efek dua kali, jadi satu atau dua kali).
    expect(backend.callsTo("GET", "/api/automation/settings").length).toBeGreaterThan(0); // pengaturan dibaca saat modal dibuka

    await phone.fill("+62 812 3456 7890"); // isi telepon
    await country.fill("Indonesia"); // isi negara
    await form.getByRole("button", { name: "Simpan data pribadi" }).click(); // klik Simpan data pribadi

    await expect(dialog.getByTestId("approval-personal-data-saved")).toHaveText("Tersimpan. Agen memakai data ini saat mengisi formulir sesudah kamu menyetujui."); // pesan tersimpan
    // REQ-053: isian dan tombol Simpan hilang sesudah tersimpan; fokus pindah ke kabar tersimpan, bukan ke body.
    await expect(dialog.getByTestId("approval-personal-data-saved")).toBeFocused(); // fokus pindah ke pesan tersimpan
    // Hanya dua kolom yang dikirim (pembaruan parsial), dan pengaturan lain di tiruan backend tidak hilang.
    const puts = backend.callsTo("PUT", "/api/automation/settings"); // panggilan PUT yang tercatat
    expect(puts).toHaveLength(1); // tepat satu
    expect(puts[0].body).toEqual({ phone_number: "+62 812 3456 7890", country: "Indonesia" }); // pembaruan parsial dua kolom
    expect(puts[0].authorization).toBe(`Bearer ${TEST_ACCESS_TOKEN}`); // membawa token sesi
    expect(backend.state.settings).toMatchObject({ ...OTHER_SETTINGS, phone_number: "+62 812 3456 7890", country: "Indonesia" }); // pengaturan lain tidak hilang

    // Modal tetap terbuka, kolom yang sudah tersimpan hilang, dan baris jawaban Phone dan Country memakai teks baru.
    await expect(dialog.getByRole("heading", { name: "Persetujuan Lamaran" })).toBeVisible(); // modal tetap terbuka
    await expect(form.getByRole("textbox")).toHaveCount(0); // kolom hilang sesudah tersimpan
    await expect(dialog.getByTestId("approval-answer-personal-covered")).toHaveCount(2); // dua baris jawaban tercakup
    await expect(dialog.getByText("(diisi dari Data Pribadi saat agen mengisi formulir)").first()).toBeVisible(); // keterangan tercakup tampil
    await expect(dialog.getByText("(kosong: isi dulu di Profil atau Pengaturan Agen)")).toHaveCount(1); // satu baris masih kosong

    // Gerbang persetujuan tidak berubah: tombol Setujui masih ada dan belum diklik; tidak ada approve atau reject.
    await expect(dialog.getByRole("button", { name: /Setujui/ })).toBeEnabled(); // tombol Setujui masih aktif
    expect(backend.callsTo("POST", "/api/approvals/apr-1/approve")).toHaveLength(0); // belum ada approve
    expect(backend.callsTo("POST", "/api/approvals/apr-1/reject")).toHaveLength(0); // belum ada reject
  });

  // Simpan gagal: galat tampil di dalam modal (role alert), isian tetap ada, dan pengaturan tidak berubah.
  test("simpan gagal: galat tampil di dalam modal (role alert), isian tetap ada, pengaturan tidak berubah", async ({ app, backend }) => {
    backend.state.settings = { ...OTHER_SETTINGS }; // pengaturan awal
    backend.state.pending = [approval("apr-1", { answers: [emptyAnswer("Phone")] })]; // persetujuan dengan satu jawaban kosong
    backend.override("PUT /api/automation/settings", { status: 500, body: { error: "Pengaturan belum bisa disimpan. Coba lagi.", code: "settings_save_failed" } }); // backend palsu menjawab 500
    const dialog = await openModal(app); // buka modal

    const phone = dialog.getByLabel("Nomor telepon"); // kolom telepon
    await phone.fill("+62 812 3456 7890"); // isi telepon
    await dialog.getByRole("button", { name: "Simpan data pribadi" }).click(); // klik Simpan

    const alert = dialog.getByTestId("approval-personal-data-error"); // pesan galat
    await expect(alert).toBeVisible(); // galat tampil
    await expect(alert).toHaveAttribute("role", "alert"); // peran alert
    await expect(alert).not.toBeEmpty(); // pesan tidak kosong
    await expect(dialog.getByTestId("approval-personal-data-saved")).toHaveCount(0); // pesan tersimpan tidak tampil
    await expect(phone).toHaveValue("+62 812 3456 7890"); // isian tetap ada
    await expect(dialog.getByRole("button", { name: "Simpan data pribadi" })).toBeEnabled(); // tombol simpan aktif lagi
    expect(backend.state.settings).toEqual(OTHER_SETTINGS); // pengaturan tidak berubah
    await expect(dialog.getByRole("heading", { name: "Persetujuan Lamaran" })).toBeVisible(); // modal tetap terbuka
    expect(backend.callsTo("POST", "/api/approvals/apr-1/approve")).toHaveLength(0); // belum ada approve
  });

  // Nomor telepon tidak valid atau semua kolom kosong: galat di kolom, tanpa PUT.
  test("nomor telepon tidak valid atau semua kolom kosong: galat di kolom, tidak ada PUT", async ({ app, backend }) => {
    backend.state.settings = {}; // pengaturan kosong
    backend.state.pending = [approval("apr-1", { answers: [emptyAnswer("Phone"), emptyAnswer("Zip code")] })]; // persetujuan dengan beberapa jawaban kosong
    const dialog = await openModal(app); // buka modal

    // Semua kosong: tidak ada yang dikirim.
    await dialog.getByRole("button", { name: "Simpan data pribadi" }).click(); // klik Simpan tanpa isian
    await expect(dialog.getByRole("alert").filter({ hasText: "Isi minimal satu isian dulu, lalu simpan." })).toBeVisible(); // pesan isi minimal satu isian

    await dialog.getByLabel("Nomor telepon").fill("halo"); // isi telepon tidak valid
    await dialog.getByRole("button", { name: "Simpan data pribadi" }).click(); // klik Simpan
    await expect(dialog.getByRole("alert").filter({ hasText: "Nomor telepon tidak valid." })).toBeVisible(); // pesan nomor telepon tidak valid
    await expect(dialog.getByLabel("Nomor telepon")).toHaveAttribute("aria-invalid", "true"); // penanda isian tidak valid
    expect(backend.callsTo("PUT", "/api/automation/settings")).toHaveLength(0); // tidak ada PUT

    // Kolom kode pos boleh dikosongkan: hanya telepon yang tersimpan dan kolom kode pos tetap ada.
    await dialog.getByLabel("Nomor telepon").fill("0812-3456-7890"); // isi telepon valid
    await dialog.getByRole("button", { name: "Simpan data pribadi" }).click(); // klik Simpan
    await expect(dialog.getByTestId("approval-personal-data-saved")).toBeVisible(); // pesan tersimpan
    expect(backend.callsTo("PUT", "/api/automation/settings")[0].body).toEqual({ phone_number: "0812-3456-7890" }); // hanya telepon yang dikirim
    await expect(dialog.getByLabel("Kode pos")).toBeVisible(); // kolom kode pos masih ada
    await expect(dialog.getByLabel("Nomor telepon")).toHaveCount(0); // kolom telepon hilang
  });

  // Pengaturan sudah berisi nilainya: tidak ada kolom isian, dan baris jawaban menyebut diisi dari Data Pribadi.
  test("pengaturan sudah berisi nilainya: tidak ada kolom isian, baris jawaban menyebut diisi dari Data Pribadi", async ({ app, backend }) => {
    backend.state.settings = { ...OTHER_SETTINGS, phone_number: "+62 812 3456 7890", country: "Indonesia" }; // pengaturan terisi
    backend.state.pending = [approval("apr-1", { answers: [emptyAnswer("Phone"), emptyAnswer("Country")] })]; // persetujuan dengan jawaban kosong
    const dialog = await openModal(app); // buka modal

    await expect(dialog.getByTestId("approval-answer-personal-covered")).toHaveCount(2); // dua baris tercakup
    await expect(dialog.getByTestId("approval-personal-data-form")).toHaveCount(0); // formulir tidak tampil
    await expect(dialog.getByRole("textbox")).toHaveCount(0); // tanpa isian teks
    await expect(dialog.getByTestId("approval-personal-data-hint")).toHaveCount(0); // tanpa petunjuk lama
    await expect(dialog.getByText("(kosong: isi dulu di Profil atau Pengaturan Agen)")).toHaveCount(0); // tanpa keterangan kosong
    expect(backend.callsTo("PUT", "/api/automation/settings")).toHaveLength(0); // tidak ada PUT
    expect(backend.callsTo("POST", "/api/approvals/apr-1/approve")).toHaveLength(0); // tidak ada approve
  });

  // Pengaturan gagal dimuat: kembali ke petunjuk lama dengan tautan Isi Data Pribadi, tanpa kolom isian.
  test("pengaturan gagal dimuat: kembali ke petunjuk lama dengan tautan Isi Data Pribadi, tanpa kolom isian", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1", { answers: [emptyAnswer("Phone"), emptyAnswer("Country")] })]; // persetujuan dengan jawaban kosong
    backend.override("GET /api/automation/settings", { status: 500, body: { error: "gagal" } }); // pembacaan pengaturan gagal
    const dialog = await openModal(app); // buka modal

    const hint = dialog.getByTestId("approval-personal-data-hint"); // petunjuk lama
    await expect(hint).toContainText("Phone dan Country diisi dari Data Pribadi di Pengaturan Agen."); // petunjuk menyebut kolom yang kosong
    await expect(hint.getByRole("link", { name: "Isi Data Pribadi" })).toHaveAttribute("href", "/automation-settings?dari=persetujuan"); // tautan Isi Data Pribadi
    await expect(dialog.getByTestId("approval-personal-data-form")).toHaveCount(0); // tanpa formulir
    await expect(dialog.getByText("(kosong: isi dulu di Profil atau Pengaturan Agen)")).toHaveCount(2); // dua baris masih kosong
  });

  // Tautan Buka Pengaturan Agen membawa parameter asal persetujuan dan menutup modal.
  test("tautan Buka Pengaturan Agen membawa ?dari=persetujuan dan menutup modal", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1", { answers: [emptyAnswer("Phone")] })]; // persetujuan dengan satu jawaban kosong
    const dialog = await openModal(app); // buka modal

    const link = dialog.getByRole("link", { name: "Buka Pengaturan Agen" }); // tautan ke Pengaturan Agen
    await expect(link).toHaveAttribute("href", "/automation-settings?dari=persetujuan"); // alamat tautan membawa parameter asal
    await link.click(); // klik tautan
    await expect(app).toHaveURL(/\/automation-settings\?dari=persetujuan$/); // halaman berpindah
    await expect(app.getByRole("dialog")).toHaveCount(0); // modal tertutup
    expect(backend.callsTo("POST", "/api/approvals/apr-1/approve")).toHaveLength(0); // tidak ada approve
  });

  // Lebar ponsel 375: kolom selebar kartu, tinggi sentuh 44 px, dan tanpa gulir samping.
  test("lebar ponsel 375: kolom selebar kartu, tinggi sentuh 44 px, tanpa gulir samping", async ({ app, backend }) => {
    await app.setViewportSize({ width: 375, height: 812 }); // ubah ukuran layar ke ponsel
    backend.state.pending = [approval("apr-1", { answers: [emptyAnswer("Phone"), emptyAnswer("Country"), emptyAnswer("City")] })]; // persetujuan dengan jawaban kosong
    const dialog = await openModal(app); // buka modal

    const form = dialog.getByTestId("approval-personal-data-form"); // formulir data pribadi
    await expect(form.getByRole("textbox")).toHaveCount(3); // tiga kolom
    // offsetHeight/offsetWidth, bukan boundingBox: animasi buka dialog (zoom) mengecilkan kotak sesaat.
    const size = (loc: import("@playwright/test").Locator) => loc.evaluate((el) => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight })); // pengukur lebar dan tinggi elemen
    const formSize = await size(form); // ukuran formulir
    for (const label of ["Nomor telepon", "Negara", "Kota tempat tinggal"]) { // tiga kolom yang diukur
      const box = await size(form.getByLabel(label)); // ukuran kolom
      expect(box.h, `${label}: tinggi`).toBeGreaterThanOrEqual(44); // tinggi minimal 44 px
      // Satu kolom penuh: selebar kartu dikurangi padding.
      expect(box.w, `${label}: lebar`).toBeGreaterThan(formSize.w - 40); // lebar kolom hampir selebar formulir
    }
    const saveSize = await size(form.getByRole("button", { name: "Simpan data pribadi" })); // ukuran tombol simpan
    expect(saveSize.h).toBeGreaterThanOrEqual(44); // tombol tingginya minimal 44 px
    const overflow = await dialog.getByTestId("approval-review-scroll").evaluate((el) => el.scrollWidth - el.clientWidth); // ukur lebar yang meluap di area gulir modal
    expect(overflow).toBeLessThanOrEqual(1); // tidak ada gulir samping
  });
});
