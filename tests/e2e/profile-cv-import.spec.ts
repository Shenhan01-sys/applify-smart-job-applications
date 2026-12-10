// Tes e2e Playwright halaman Profil: unggah CV (PDF) menawarkan mengisi profil dari CV itu lewat pratinjau persetujuan; tanpa persetujuan AI tidak ada impor.
// Kode aplikasi asli; backend (/mock-api) dan Supabase (/mock-supabase) dipalsukan. Padanan Laravel: Dusk untuk form upload file + Storage::fake() dan Http::fake().
import { expect, test } from "./helpers/test";  // test dan expect dengan backend palsu
import { TEST_USER_ID } from "./helpers/constants";  // id pengguna uji
import type { MockBackend } from "./helpers/mockBackend";  // tipe backend palsu

/**
 * Halaman Profil: mengunggah CV (PDF) di kartu "CV untuk Dilampirkan" otomatis menjalankan alur impor yang sama dengan
 * kartu "Impor dari PDF": pratinjau "Isi profil dari CV ini?", pengguna menyetujui, baru ada yang ditulis.
 * Kode aplikasi asli; backend (/mock-api) dan Supabase (/mock-supabase) palsu. Semua data SINTETIS.
 */

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");  // isi PDF palsu minimal
const DOCX = Buffer.from("PK\u0003\u0004 bukan PDF");  // isi DOCX palsu (bukan PDF)

const ACH_TITLE = "Juara 1 Lomba Karya Tulis Ilmiah Nasional";  // judul penghargaan contoh
const ACH_DESC = "Diikuti 120 tim dari 40 perguruan tinggi.";  // deskripsi penghargaan contoh

const PREVIEW = {  // hasil pratinjau impor palsu
  profile: { full_name: "Dewi Anggraini Sintetis", current_title: null, location: "Yogyakarta", linkedin_url: null },  // profil dasar
  experiences: [],  // tanpa pengalaman
  education: [  // satu pendidikan
    { institution: "Universitas Kristen Duta Wacana", degree: "S1", field_of_study: "Sistem Informasi", start_year: 2022, end_year: null, is_current: true, gpa: 3.75, max_gpa: 4, notes: [] },
  ],
  certifications: [],  // tanpa sertifikasi
  achievements: [{ title: ACH_TITLE, category: "award", issuer: null, achievement_date: "2024-01-01", description: ACH_DESC, url: null, notes: [] }],  // satu penghargaan
  skills: [],  // tanpa skill
  meta: { method: "ai", model: "test-model", pages: 1, truncated: false, dropped: { experiences: 0, education: 0, certifications: 0, achievements: 0, skills: 0 } },  // metadata
  warnings: [],  // tanpa peringatan
};

const IMPORT_PATH = "/api/profile/import/linkedin-pdf";  // alamat endpoint impor

function seed(backend: MockBackend) {  // helper: isi data awal
  backend.state.profiles = [{ id: TEST_USER_ID, full_name: "", resume_url: null }];  // profil kosong dan tanpa CV
  // Impor 23 November: judulnya sudah ada, deskripsinya kosong.
  backend.state.achievements = [
    { id: "ach-lama", user_id: TEST_USER_ID, title: ACH_TITLE, description: null, category: "award", issuer: "Kementerian Fiktif", achievement_date: null, url: null, is_featured: false },
  ];
  backend.state.importPreview = PREVIEW;  // pratinjau yang dijawab backend palsu
}

const importCalls = (backend: MockBackend) => backend.callsTo("POST", IMPORT_PATH);  // helper: panggilan impor yang diterima backend palsu
const writesTo = (backend: MockBackend, table: string) => backend.restWrites.filter((c) => c.path === `/rest/v1/${table}`);  // helper: tulis ke tabel tertentu
const dataWrites = (backend: MockBackend) => backend.restWrites.filter((c) => /\/rest\/v1\/(education|achievements|work_experiences|certifications|user_skills)$/.test(c.path));  // helper: semua tulis data profil

test.describe("Profil: unggah CV menawarkan isi profil dari CV itu", () => {  // kelompok unggah CV menawarkan isi profil
  test("opt-in AI bawaan tidak tercentang: unggah PDF tanpa centang menyimpan CV tanpa memanggil AI", async ({ app, backend }) => {  // kasus: opt-in AI tidak tercentang: unggah tanpa centang hanya menyimpan CV
    seed(backend);  // isi data
    await app.goto("/profile");  // buka halaman Profil
    await expect(app.locator("#resume-ai-consent")).not.toBeChecked();  // kotak AI tidak tercentang
    // REQ-049: kartu impor PDF LinkedIn (opsi kedua) dilipat sampai dibuka.
    const openImport = app.getByRole("button", { name: /Opsi lain: Impor dari PDF LinkedIn/ });  // tombol buka kartu impor
    await expect(openImport).toHaveAttribute("aria-expanded", "false");  // kartu impor dilipat
    await expect(app.locator("#li-import-ai-consent")).toHaveCount(0);  // kotak AI kartu impor belum ada
    await openImport.click();  // buka kartu
    await expect(openImport).toHaveAttribute("aria-expanded", "true");  // kartu terbuka
    await expect(app.locator("#li-import-ai-consent")).not.toBeChecked();  // kotak AI tidak tercentang
    await expect(app.locator("#li-import-file")).toBeDisabled();  // pemilih berkas impor nonaktif

    await app.locator("#resume-file").setInputFiles({ name: "cv-tanpa-ai.pdf", mimeType: "application/pdf", buffer: PDF });  // unggah PDF tanpa centang
    await expect(app.getByTestId("resume-note")).toContainText("Belum dikirim ke layanan AI");  // catatan: belum dikirim ke AI
    expect(backend.state.storage).toHaveLength(1);  // CV tersimpan di Storage
    expect(importCalls(backend)).toEqual([]);  // tanpa panggilan impor
    await expect(app.getByRole("dialog")).toHaveCount(0);  // tanpa dialog
    expect(dataWrites(backend)).toEqual([]);  // tanpa tulis data profil
  });

  test("CV PDF: tersimpan, satu panggilan impor setelah setuju AI, pratinjau muncul, tidak ada yang ditulis sebelum setuju, lalu pendidikan dan deskripsi masuk", async ({ app, backend }) => {  // kasus: CV PDF tersimpan, satu panggilan impor, pratinjau, lalu tambah ke profil
    seed(backend);  // isi data
    await app.goto("/profile");  // buka halaman
    await expect(app.getByRole("heading", { name: "CV untuk Dilampirkan" })).toBeVisible();  // kartu CV tampil
    await expect(app.getByTestId("resume-import-hint")).toContainText("diproses layanan AI setelah kamu mencentang persetujuan");  // petunjuk impor

    await app.locator("#resume-ai-consent").click();  // centang persetujuan AI
    await app.locator("#resume-file").setInputFiles({ name: "cv-dewi.pdf", mimeType: "application/pdf", buffer: PDF });  // unggah PDF

    // pratinjau persetujuan
    const dialog = app.getByRole("dialog");  // dialog pratinjau
    await expect(dialog.getByRole("heading", { name: "Isi profil dari CV ini?" })).toBeVisible();  // judul dialog
    await expect(dialog).toContainText("Universitas Kristen Duta Wacana");  // pendidikan tampil
    await expect(dialog).toContainText("2022 - Sekarang");  // periode tampil
    await expect(dialog).toContainText("IPK 3,75/4");  // IPK tampil
    await expect(dialog).toContainText("Lengkapi yang kosong");  // bagian lengkapi yang kosong

    // CV sudah tersimpan (Storage dan profiles.resume_url), PDF dikirim sekali ke backend dengan token
    expect(backend.state.storage).toHaveLength(1);  // CV tersimpan di Storage dan profiles.resume_url
    expect(backend.state.storage[0]).toMatch(new RegExp(`^resumes/${TEST_USER_ID}/cv-\\d+\\.pdf$`));  // nama berkas di Storage
    expect(backend.state.profiles[0].resume_url).toMatch(/\/cv-\d+\.pdf$/);  // alamat CV tersimpan
    expect(importCalls(backend)).toHaveLength(1);  // satu panggilan impor
    expect(String(importCalls(backend)[0].body)).toMatch(/^%PDF/);  // PDF dikirim mentah
    expect(importCalls(backend)[0].authorization).toMatch(/^Bearer /);  // dengan token Bearer
    // HITL: belum ada data profil yang ditulis
    expect(dataWrites(backend)).toEqual([]);  // belum ada data profil ditulis (persetujuan manusia)

    await dialog.getByRole("button", { name: "Tambahkan ke profil" }).click();  // klik Tambahkan ke profil
    await expect(app.getByText(/Ditambahkan ke profil:.*1 pendidikan.*1 penghargaan dilengkapi/)).toBeVisible();  // pesan ringkasan penambahan

    // pendidikan masih berjalan: is_current true, end_year null
    const edu = writesTo(backend, "education");  // pendidikan masih berjalan
    expect(edu).toHaveLength(1);  // satu pendidikan ditulis
    expect(edu[0].body).toMatchObject({ institution: "Universitas Kristen Duta Wacana", degree: "S1", field_of_study: "Sistem Informasi", start_year: 2022, end_year: null, is_current: true, gpa: 3.75, max_gpa: 4 });  // isi pendidikan benar
    // penghargaan yang sudah ada dilengkapi, bukan digandakan; hanya kolom kosong, penyelenggara yang sudah ada tidak disentuh
    expect(writesTo(backend, "achievements").map((c) => [c.method, new URLSearchParams(c.search).get("id")])).toEqual([["PATCH", "eq.ach-lama"]]);  // penghargaan lama dilengkapi, bukan digandakan
    expect(writesTo(backend, "achievements")[0].body).toEqual({ description: ACH_DESC, achievement_date: "2024-01-01" });  // hanya kolom kosong diisi
    expect(backend.state.achievements).toHaveLength(1);  // tetap satu penghargaan
    expect(backend.state.achievements[0]).toMatchObject({ description: ACH_DESC, issuer: "Kementerian Fiktif" });  // deskripsi terisi

    // tetap satu panggilan impor untuk satu unggahan
    expect(importCalls(backend)).toHaveLength(1);  // tetap satu panggilan impor
  });

  test("Lewati: tidak ada data yang ditulis, CV tetap tersimpan; unggahan berikutnya = satu impor lagi", async ({ app, backend }) => {  // kasus: Lewati tidak menulis apa pun; unggahan berikut tetap bisa diimpor lagi
    seed(backend);  // isi data
    await app.goto("/profile");  // buka halaman
    await app.locator("#resume-ai-consent").click();  // centang AI
    await app.locator("#resume-file").setInputFiles({ name: "cv-dewi.pdf", mimeType: "application/pdf", buffer: PDF });  // unggah PDF

    const dialog = app.getByRole("dialog");  // dialog
    await expect(dialog.getByRole("heading", { name: "Isi profil dari CV ini?" })).toBeVisible();  // judul dialog
    await dialog.getByRole("button", { name: "Lewati" }).click();  // klik Lewati
    await expect(dialog).toBeHidden();  // dialog tertutup

    expect(dataWrites(backend)).toEqual([]);  // tanpa tulis data
    expect(writesTo(backend, "profiles").filter((c) => c.method === "POST")).toEqual([]);  // tanpa tulis profil baru
    expect(backend.state.storage).toHaveLength(1);  // CV tetap tersimpan
    await expect(app.getByText(/cv-\d+\.pdf/)).toBeVisible();  // nama CV tampil
    expect(importCalls(backend)).toHaveLength(1);  // satu panggilan impor

    await app.locator("#resume-ai-consent").click();  // centang AI lagi
    await app.locator("#resume-file").setInputFiles({ name: "cv-dewi-2.pdf", mimeType: "application/pdf", buffer: PDF });  // unggah PDF kedua
    await expect(app.getByRole("dialog").getByRole("heading", { name: "Isi profil dari CV ini?" })).toBeVisible();  // dialog muncul lagi
    expect(importCalls(backend)).toHaveLength(2);  // dua panggilan impor
    expect(dataWrites(backend)).toEqual([]);  // tetap tanpa tulis
  });

  test("CV DOCX: tersimpan tanpa dibaca; catatan singkat, tanpa panggilan impor dan tanpa dialog", async ({ app, backend }) => {  // kasus: CV DOCX tersimpan tanpa dibaca
    seed(backend);  // isi data
    await app.goto("/profile");  // buka halaman
    await app.locator("#resume-file").setInputFiles({  // unggah DOCX
      name: "cv-dewi.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: DOCX,
    });
    await expect(app.getByTestId("resume-note")).toContainText("hanya untuk berkas PDF");  // catatan singkat
    await expect(app.getByTestId("resume-note")).toHaveAttribute("role", "status");  // catatan berperan status
    expect(backend.state.storage).toHaveLength(1);  // CV tersimpan
    expect(importCalls(backend)).toEqual([]);  // tanpa panggilan impor
    await expect(app.getByRole("dialog")).toHaveCount(0);  // tanpa dialog
    expect(dataWrites(backend)).toEqual([]);  // tanpa tulis data
  });

  test("impor gagal (PDF tanpa teks): CV tetap tersimpan, pesan pendek yang menyebut CV sudah tersimpan, tidak ada yang ditulis", async ({ app, backend }) => {  // kasus: impor gagal (PDF tanpa teks): CV tetap tersimpan, pesan pendek
    seed(backend);  // isi data
    backend.override(`POST ${IMPORT_PATH}`, { status: 422, body: { success: false, code: "pdf_no_text", error: "Tidak ada teks" } });  // backend menolak 422
    await app.goto("/profile");  // buka halaman
    await app.locator("#resume-ai-consent").click();  // centang AI
    await app.locator("#resume-file").setInputFiles({ name: "cv-pindai.pdf", mimeType: "application/pdf", buffer: PDF });  // unggah PDF pindaian

    const error = app.locator("#li-import-error");  // kotak galat impor
    await expect(error).toContainText("CV tersimpan, tetapi isinya belum bisa dibaca untuk mengisi profil.");  // pesan CV tersimpan
    await expect(error).toContainText("berupa gambar");  // menyebut gambar
    await expect(error).toHaveAttribute("role", "alert");  // peran alert
    expect(backend.state.storage).toHaveLength(1);  // CV tersimpan
    expect(backend.state.profiles[0].resume_url).toMatch(/\/cv-\d+\.pdf$/);  // alamat CV tersimpan
    expect(importCalls(backend)).toHaveLength(1);  // satu panggilan impor
    expect(dataWrites(backend)).toEqual([]);  // tanpa tulis data
    await expect(app.getByRole("dialog")).toHaveCount(0);  // tanpa dialog
  });

  test("berkas .pdf yang isinya bukan PDF ditolak sebelum diunggah: CV lama di Storage dan profil tidak berubah", async ({ app, backend }) => {  // kasus: berkas .pdf yang isinya bukan PDF ditolak sebelum diunggah
    seed(backend);  // isi data
    await app.goto("/profile");  // buka halaman
    await app.locator("#resume-file").setInputFiles({ name: "cv-asli.pdf", mimeType: "application/pdf", buffer: PDF });  // unggah PDF asli
    await expect(app.getByText(/cv-\d+\.pdf/)).toBeVisible();  // nama CV tampil
    const storedBefore = [...backend.state.storage];  // simpan keadaan sebelum
    const resumeBefore = backend.state.profiles[0].resume_url;  // alamat CV sebelumnya
    expect(storedBefore).toHaveLength(1);  // satu berkas tersimpan
    const writesBefore = writesTo(backend, "profiles").length;  // jumlah tulis profil sebelumnya

    await app.locator("#resume-file").setInputFiles({ name: "cv-rusak.pdf", mimeType: "application/pdf", buffer: Buffer.from("PK\u0003\u0004 ini DOCX yang diganti nama") });  // unggah berkas rusak
    const error = app.locator("#resume-error");  // kotak galat
    await expect(error).toContainText("bukan PDF yang sah");  // pesan bukan PDF sah
    await expect(error).toContainText("CV yang sudah tersimpan tidak diubah");  // CV lama tidak diubah
    await expect(error).toHaveAttribute("role", "alert");  // peran alert
    expect(backend.state.storage).toEqual(storedBefore);  // penyimpanan tidak berubah
    expect(backend.state.profiles[0].resume_url).toBe(resumeBefore);  // alamat CV tidak berubah
    expect(writesTo(backend, "profiles")).toHaveLength(writesBefore);  // tanpa tulis profil baru
    expect(importCalls(backend)).toEqual([]);  // tanpa panggilan impor
  });

  test("kartu Impor dari PDF tetap bekerja sendiri: satu panggilan, dialog umum, dan teksnya menjelaskan bahwa satu unggahan sudah cukup", async ({ app, backend }) => {  // kasus: kartu Impor dari PDF bekerja sendiri
    seed(backend);  // isi data
    await app.goto("/profile");  // buka halaman
    await app.getByRole("button", { name: /Opsi lain: Impor dari PDF LinkedIn/ }).click();  // buka kartu impor
    await expect(app.getByTestId("li-import-cv-note")).toContainText("Tidak perlu mengunggah dua kali");  // catatan tidak perlu unggah dua kali

    await app.locator("#li-import-ai-consent").click();  // centang AI kartu impor
    await app.locator("#li-import-file").setInputFiles({ name: "linkedin.pdf", mimeType: "application/pdf", buffer: PDF });  // unggah PDF LinkedIn
    const dialog = app.getByRole("dialog");  // dialog
    await expect(dialog.getByRole("heading", { name: "Periksa data dari PDF" })).toBeVisible();  // judul periksa data
    await expect(dialog.getByRole("button", { name: "Batal" })).toBeVisible();  // tombol Batal
    expect(importCalls(backend)).toHaveLength(1);  // satu panggilan impor
    // berkas dari kartu impor tidak disimpan sebagai CV
    expect(backend.state.storage).toEqual([]);  // Storage kosong
    expect(dataWrites(backend)).toEqual([]);  // tanpa tulis data
  });
});
