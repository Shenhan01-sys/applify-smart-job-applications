// Spec e2e Playwright untuk alur Impor Lowongan Off-Portal di halaman /jobs: pratinjau banyak kandidat dengan laporan anti-penipuan, simpan privat, dan modal Buat Draf. Playwright menggerakkan browser sungguhan terhadap aplikasi.
// Konsep: hanya jaringan yang dipalsukan lewat helper backend dan penjaga offline, sedangkan kode aplikasi berjalan sungguhan. Padanan Laravel: Laravel Dusk dengan Http::fake().
// Pencari elemen memakai getByTestId, getByRole, dan locator CSS. expect(...).toBeVisible() menunggu sampai elemen tampil atau waktu habis.
import { expect, test } from "./helpers/test"; // expect dan test dari helper proyek yang sudah memasang fixture app dan backend palsu
import { approval, isoAgo, jobRow } from "./helpers/fixtures"; // pembuat data contoh: persetujuan, waktu relatif, dan baris lowongan

/**
 * Alur Impor Lowongan Off-Portal (Gelombang 3) pada halaman /jobs:
 * 1. Pratinjau multi-posisi (Google Form, Email HR, WhatsApp) + laporan anti-scam.
 * 2. Simpan privat aman-migrasi: pesan jelas tanpa galat saat kolom migrasi belum tersedia.
 * 3. Simpan privat berhasil -> langsung buka AIApplyModal ("Buat Draf & Persetujuan").
 */

// Jawaban palsu backend untuk endpoint analisis lowongan off-portal: dua kandidat, satu aman dan satu berisiko tinggi.
const SAMPLE_PARSE_RESPONSE = {
  sourceType: "off_portal_poster", // jenis sumber: poster
  sourceGroupId: "grp-poster-e2e",
  acceptedUrls: ["https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform", "https://wa.me/6281234567890"],
  rejectedUrls: [], // tautan yang ditolak: kosong
  warnings: ["Kode QR terdeteksi dari poster dan digabungkan ke kandidat."], // peringatan penggabungan kode QR
  ocr: { // hasil pembacaan teks gambar (OCR)
    ran: true, // OCR dijalankan
    status: "ok",
    textLength: 140,
    truncated: false,
  },
  qr: {
    decodedUrls: ["https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform"], // kode QR berhasil didekode
    method: "pure-png", // metode dekode QR
  },
  jobs: [ // daftar kandidat lowongan
    { // kandidat pertama: Google Form
      title: "Frontend Engineer", // kandidat pertama: judul lowongan
      company: "PT Nusantara Digital", // nama perusahaan
      location: "Jakarta Selatan",
      workplaceType: "hybrid", // model kerja hibrida
      description: "Lowongan Frontend Engineer via Google Form atau email HR.", // deskripsi lowongan
      applyUrl: "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform", // tautan melamar
      applyEmail: "hr@nusantara.co.id", // email HR kandidat pertama
      whatsappUrl: null,
      formProvider: "google_forms", // jenis formulir
      sourceType: "off_portal_poster", // sumber poster
      sourceGroupId: "grp-poster-e2e",
      publicationFingerprint: "fp-frontend-e2e-1", // sidik jari lowongan untuk deteksi duplikat
      channel: { // kanal lamaran: ekstensi
        channel: "extension", // kanal ekstensi
        platform: "google_forms", // platform Google Forms
        extensionSupported: true, // ekstensi didukung
        manualOnly: false, // tidak wajib manual
        reason: "Formulir Google Form",
      },
      safety: { // laporan keamanan: risiko rendah
        riskLevel: "low", // risiko rendah
        flags: [], // tanpa penanda risiko
      },
    },
    {
      title: "Admin Lapangan Cepat Cair", // kandidat kedua: tawaran mencurigakan
      company: "CV Kilat Bersama",
      location: "Indonesia",
      workplaceType: null,
      description: "Daftar lewat WA, bayar biaya registrasi seragam.", // deskripsi menyebut biaya registrasi
      applyUrl: "https://wa.me/6281234567890", // tautan WhatsApp
      applyEmail: null,
      whatsappUrl: "https://wa.me/6281234567890", // tautan WhatsApp
      formProvider: null,
      sourceType: "off_portal_poster",
      sourceGroupId: "grp-poster-e2e",
      publicationFingerprint: "fp-wa-scam-e2e-2",
      channel: { // kanal lamaran: manual
        channel: "manual", // kanal manual
        platform: "whatsapp",
        extensionSupported: false, // ekstensi tidak didukung
        manualOnly: true, // wajib manual
        reason: "WhatsApp Manual",
      },
      safety: { // laporan keamanan: risiko tinggi
        riskLevel: "high", // risiko tinggi
        flags: [
          {
            code: "upfront_fee", // kode penanda: biaya di awal
            severity: "high", // tingkat keparahan penanda
            label: "Indikasi permintaan biaya di awal", // label penanda risiko
            detail: "Teks menyebut biaya registrasi seragam.", // rincian penanda risiko
          },
        ],
      },
    },
  ],
};

// Kelompok tes untuk fitur impor lowongan off-portal.
test.describe("Lowongan Off-Portal (Gelombang 3)", () => {
  // Pratinjau banyak kandidat, laporan anti-penipuan, dan pesan aman saat migrasi kolom privat belum dijalankan.
  test("pratinjau multi-kandidat + anti-scam + pesan aman saat migrasi kolom privat belum dijalankan", async ({ app, backend }) => {
    backend.state.offPortalParse = SAMPLE_PARSE_RESPONSE; // backend palsu menjawab hasil analisis
    backend.state.offPortalSave = { // backend palsu menjawab simpan gagal karena migrasi belum ada
      saved: false, // simpan belum berhasil
      migrationRequired: true, // migrasi diperlukan
      code: "private_jobs_migration_required", // kode galat migrasi
      message: "Kolom penyimpanan lowongan pribadi belum diaktifkan di database. Pratinjau tetap aman digunakan.", // pesan untuk pengguna
      jobs: [], // tanpa lowongan tersimpan
    };

    await app.goto("/jobs"); // buka halaman Lowongan
    await app.getByTestId("open-offportal-modal").click(); // klik tombol buka modal impor

    const dialog = app.getByRole("dialog"); // modal impor
    await expect(dialog.getByRole("heading", { name: "Impor Lowongan dari Poster, Caption, atau Link" })).toBeVisible(); // judul modal tampil

    await dialog.locator("#offportal-caption").fill("PT Nusantara Digital Hiring: Frontend Engineer & Admin Lapangan"); // isi caption
    await dialog.getByRole("button", { name: "Analisis & Pratinjau" }).click(); // klik Analisis dan Pratinjau

    // Kedua kandidat tampil dengan kanal dan laporan anti-scam masing-masing.
    const preview = dialog.getByTestId("offportal-preview"); // area pratinjau
    await expect(preview.getByText("Frontend Engineer")).toBeVisible(); // kandidat pertama tampil
    await expect(preview.getByText("Google Form · Ekstensi")).toBeVisible(); // kanal Google Form dan ekstensi tampil
    await expect(preview.getByText("Admin Lapangan Cepat Cair")).toBeVisible(); // kandidat kedua tampil
    await expect(preview.getByText("WhatsApp Manual")).toBeVisible(); // kanal WhatsApp manual tampil
    await expect(preview.getByText("Risiko tinggi (1)")).toBeVisible(); // label risiko tinggi tampil
    await expect(preview.getByText(/Indikasi permintaan biaya di awal/)).toBeVisible(); // penanda biaya di awal tampil

    // Simpan privat saat migrasi belum ada -> pesan kuning jelas, tidak crash.
    await dialog.getByRole("button", { name: "Simpan 2 Lowongan Pribadi" }).click();
    const notice = dialog.getByTestId("offportal-migration-notice"); // pemberitahuan migrasi
    await expect(notice).toBeVisible(); // pemberitahuan tampil
    await expect(notice).toContainText("Kolom penyimpanan lowongan pribadi belum diaktifkan"); // pesan migrasi tampil
    expect(backend.callsTo("POST", "/api/jobs/off-portal/save")).toHaveLength(1); // tepat satu panggilan simpan ke backend
  });

  // Simpan privat berhasil lalu membuka modal Buat Draf dan Persetujuan untuk lowongan tersimpan.
  test("simpan privat berhasil lalu buka modal Buat Draf & Persetujuan untuk lowongan tersimpan", async ({ app, backend }) => {
    backend.state.offPortalParse = { // backend palsu menjawab analisis satu kandidat
      ...SAMPLE_PARSE_RESPONSE, // turunan dari data contoh
      jobs: [SAMPLE_PARSE_RESPONSE.jobs[0]], // hanya kandidat pertama
    };
    backend.state.offPortalSave = { // backend palsu menjawab simpan berhasil
      saved: true, // simpan berhasil
      migrationRequired: false, // migrasi tidak diperlukan
      message: "1 lowongan pribadi berhasil disimpan.", // pesan berhasil
      jobs: [ // daftar lowongan tersimpan
        {
          id: "job-priv-1", // id lowongan privat
          title: "Frontend Engineer",
          company: "PT Nusantara Digital",
          location: "Jakarta Selatan",
          type: "full-time", // jenis pekerjaan
          workplace_type: "hybrid",
          description: "Lowongan Frontend Engineer via email HR hr@nusantara.co.id",
          platform_source: "off_portal_poster",
          external_url: "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform", // tautan formulir
          status: "active",
          visibility: "private", // visibilitas privat
          source_type: "off_portal_poster",
          source_group_id: "grp-poster-e2e",
          publication_fingerprint: "fp-frontend-e2e-1",
          alreadySaved: false, // belum pernah tersimpan
        },
      ],
    };

    await app.goto("/jobs"); // buka halaman Lowongan
    await app.getByTestId("open-offportal-modal").click(); // buka modal impor

    const dialog = app.getByRole("dialog"); // modal
    await dialog.locator("#offportal-url").fill("https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform"); // isi tautan formulir
    await dialog.getByRole("button", { name: "Analisis & Pratinjau" }).click(); // klik Analisis

    await expect(dialog.getByText("Frontend Engineer")).toBeVisible(); // kandidat tampil
    await dialog.getByRole("button", { name: "Simpan 1 Lowongan Pribadi" }).click(); // klik simpan satu lowongan

    const savedPanel = dialog.getByTestId("offportal-saved-panel"); // panel hasil simpan
    await expect(savedPanel).toBeVisible(); // panel hasil tampil
    await expect(savedPanel).toContainText("1 lowongan pribadi berhasil disimpan."); // pesan berhasil tampil

    await savedPanel.getByRole("button", { name: "Buat Draf & Persetujuan" }).click(); // klik Buat Draf

    // Modal AIApplyModal terbuka dengan judul lowongan privat yang baru disimpan.
    const applyDialog = app.getByRole("dialog");
    await expect(applyDialog).toBeVisible(); // modal Buat Draf tampil
    await expect(applyDialog.getByText("Frontend Engineer")).toBeVisible(); // judul lowongan tampil
    await expect(applyDialog.getByText("PT Nusantara Digital")).toBeVisible(); // nama perusahaan tampil
  });

  // Modal Impor tertutup lewat Escape dan tombol Tutup sesudah simpan, dan dibuka lagi dalam keadaan bersih.
  test("modal Impor tertutup lewat Escape dan tombol Tutup sesudah simpan, dan dibuka lagi dalam keadaan bersih", async ({ app, backend }) => {
    const parseOne = { ...SAMPLE_PARSE_RESPONSE, jobs: [SAMPLE_PARSE_RESPONSE.jobs[0]] }; // satu kandidat
    backend.state.offPortalParse = parseOne; // hasil analisis satu kandidat
    backend.state.offPortalSave = { // backend palsu menjawab simpan berhasil
      saved: true, // simpan berhasil
      migrationRequired: false,
      message: "1 lowongan pribadi berhasil disimpan.",
      jobs: [
        {
          id: "job-priv-close", // id lowongan privat
          title: "Frontend Engineer",
          company: "PT Nusantara Digital",
          location: "Jakarta Selatan",
          type: "full-time",
          workplace_type: "hybrid",
          description: "x",
          platform_source: "off_portal_caption", // sumber caption
          external_url: null, // tanpa tautan melamar
          status: "active",
          visibility: "private",
          source_type: "off_portal_caption",
          source_group_id: "grp-poster-e2e",
          publication_fingerprint: "fp-frontend-e2e-1",
          alreadySaved: false, // belum pernah tersimpan
        },
      ],
    };

    await app.goto("/jobs"); // buka halaman Lowongan
    for (const how of ["escape", "tutup", "x", "escape-from-textarea"] as const) { // empat cara menutup modal
      await app.getByTestId("open-offportal-modal").click(); // buka modal
      const dialog = app.getByRole("dialog"); // modal
      // Dibuka lagi: kolom dan hasil lama sudah bersih.
      await expect(dialog.locator("#offportal-caption")).toHaveValue("");
      await expect(dialog.getByTestId("offportal-preview")).toHaveCount(0); // hasil lama hilang
      await dialog.locator("#offportal-caption").fill("Frontend Engineer di PT Nusantara Digital"); // isi caption
      await dialog.getByRole("button", { name: "Analisis & Pratinjau" }).click(); // klik Analisis
      await dialog.getByRole("button", { name: "Simpan 1 Lowongan Pribadi" }).click(); // klik simpan
      await expect(dialog.getByTestId("offportal-saved-panel")).toBeVisible(); // panel hasil simpan tampil

      if (how === "escape") await app.keyboard.press("Escape"); // cara 1: tekan Escape
      else if (how === "tutup") await dialog.getByTestId("offportal-close").click(); // cara 2: tombol Tutup
      else if (how === "x") await dialog.locator("button:has(> span.sr-only)").click(); // cara 3: tombol X
      else {
        await dialog.locator("#offportal-caption").focus(); // cara 4: Escape dengan fokus di kolom caption
        await app.keyboard.press("Escape"); // tekan Escape
      }
      await expect(app.getByRole("dialog")).toHaveCount(0); // modal sudah tertutup
    }
  });

  // Link postingan Instagram atau X: petunjuk tempel caption langsung tampil, dan hasil needsCaption memberi panduan tanpa tombol simpan.
  test("link postingan Instagram/X: petunjuk tempel caption langsung tampil, dan hasil needsCaption memberi panduan tanpa kandidat palsu", async ({ app, backend }) => {
    backend.state.offPortalParse = { // backend palsu menjawab perlu caption
      sourceGroupId: "", // tanpa kelompok sumber
      sourceType: "off_portal_link", // sumber berupa tautan
      acceptedUrls: ["https://www.instagram.com/p/DgH95gJmZos/"], // tautan yang diterima
      rejectedUrls: [],
      jobs: [], // tanpa kandidat
      socialPosts: [{ url: "https://www.instagram.com/p/DgH95gJmZos/", platform: "instagram", label: "Instagram" }], // daftar postingan sosial yang dikenali
      needsCaption: true, // perlu caption dari pengguna
      warnings: ["Tautan postingan Instagram tidak bisa dibaca otomatis karena platform itu meminta login."], // peringatan login platform
    };
    await app.goto("/jobs"); // buka halaman Lowongan
    await app.getByTestId("open-offportal-modal").click(); // buka modal impor
    const dialog = app.getByRole("dialog"); // modal

    await dialog.locator("#offportal-url").fill("https://www.instagram.com/p/DgH95gJmZos/"); // isi tautan Instagram
    await expect(dialog.getByTestId("offportal-social-hint")).toContainText("Instagram"); // petunjuk menyebut tempel caption
    await expect(dialog.getByTestId("offportal-social-hint")).toContainText("tempel di kolom caption"); // petunjuk menyebut tempel caption
    // Tautan biasa tidak memunculkan petunjuk itu.
    await dialog.locator("#offportal-url").fill("https://jobs.lever.co/acme/123"); // isi tautan biasa
    await expect(dialog.getByTestId("offportal-social-hint")).toHaveCount(0); // petunjuk hilang

    await dialog.locator("#offportal-url").fill("https://www.instagram.com/p/DgH95gJmZos/"); // isi tautan Instagram lagi
    await dialog.getByRole("button", { name: "Analisis & Pratinjau" }).click(); // klik Analisis
    await expect(dialog.getByTestId("offportal-needs-caption")).toContainText("Tempel caption postingannya"); // panduan tempel caption tampil
    await expect(dialog.getByRole("button", { name: /Simpan \d+ Lowongan Pribadi/ })).toHaveCount(0); // tombol simpan tidak ada
    await expect(dialog.getByTestId("offportal-preview").getByText(/meminta login/)).toBeVisible(); // peringatan meminta login tampil
    // Fokus pindah ke kolom caption.
    await expect(dialog.locator("#offportal-caption")).toBeFocused(); // fokus pindah ke kolom caption
  });

  // Kartu pratinjau: LinkedIn diberi peringatan lamar manual, dan bidang yang tidak terbaca ditandai.
  test("kartu pratinjau: LinkedIn diberi peringatan lamar manual, dan bidang yang tidak terbaca ditandai", async ({ app, backend }) => {
    const base = SAMPLE_PARSE_RESPONSE.jobs[0]; // contoh kandidat dasar
    backend.state.offPortalParse = { // backend palsu menjawab dua kandidat
      ...SAMPLE_PARSE_RESPONSE, // turunan dari data contoh
      warnings: [], // tanpa peringatan global
      jobs: [ // dua kandidat
        {
          ...base, // salinan dari kandidat dasar
          title: "Product Manager", // judul lowongan
          company: "BitgetWallet", // perusahaan
          location: "Global",
          applyUrl: "https://www.linkedin.com/company/bitget-wallet/jobs/", // tautan lowongan LinkedIn
          applyEmail: null,
          formProvider: null,
          publicationFingerprint: "fp-linkedin-1", // tanpa bentuk formulir
          channel: { channel: "auth_portal", platform: "off_portal_caption", extensionSupported: false, manualOnly: true, reason: "LinkedIn manual" }, // kanal portal yang butuh login
          unreadFields: [], // semua bidang terbaca
          warnings: ["Lowongan LinkedIn wajib dilamar manual di LinkedIn."], // peringatan khusus lowongan
        },
        { // kandidat kedua
          ...base, // salinan dari kandidat dasar
          title: "Lowongan Off-Portal",
          company: "Perusahaan (Off-Portal)", // perusahaan dengan nama bawaan
          location: "Indonesia",
          applyUrl: null, // tanpa tautan melamar
          applyEmail: null,
          formProvider: null,
          publicationFingerprint: "fp-unread-2",
          channel: { channel: "external_web", platform: "off_portal_caption", extensionSupported: false, manualOnly: false, reason: "" }, // kanal web luar
          unreadFields: ["title", "company", "location"], // bidang yang tidak terbaca dari teks
          warnings: [],
        },
      ],
    };
    await app.goto("/jobs"); // buka halaman Lowongan
    await app.getByTestId("open-offportal-modal").click(); // buka modal
    const dialog = app.getByRole("dialog"); // modal
    await dialog.locator("#offportal-caption").fill("Teks apa saja"); // isi caption
    await dialog.getByRole("button", { name: "Analisis & Pratinjau" }).click(); // klik Analisis

    const preview = dialog.getByTestId("offportal-preview"); // area pratinjau
    await expect(preview.getByText("LinkedIn · Lamar Manual")).toBeVisible(); // label LinkedIn lamar manual
    await expect(preview.getByTestId("offportal-job-warnings")).toContainText("wajib dilamar manual"); // peringatan lamar manual
    await expect(preview.getByTestId("offportal-unread-note")).toContainText("Belum terbaca dari teks: posisi, perusahaan dan lokasi"); // catatan bidang tidak terbaca tampil
    await expect(preview.getByTestId("offportal-unread-note")).toHaveCount(1); // hanya satu catatan
  });

  // Handoff Google Forms dari worker ke ekstensi menampilkan pertanyaan wajib tanpa blok izin ekstensi.
  test("handoff Google Forms dari worker ke ekstensi menampilkan pertanyaan wajib tanpa blok izin ekstensi", async ({ app, backend }) => {
    const gfUrl = "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform"; // tautan formulir contoh
    backend.state.jobs = [ // data lowongan di backend palsu
      jobRow("job-gf-1", { // lowongan dengan formulir Google
        title: "Product Engineer", // judul
        company: "PT Form Publik", // perusahaan
        external_url: gfUrl, // tautan formulir
        platform_source: "off_portal_poster", // sumber poster
      }),
    ];
    backend.state.history = [ // riwayat persetujuan
      approval("apr-gf-1", {
        job_id: "job-gf-1", // id lowongan
        job_title: "Product Engineer", // judul
        company: "PT Form Publik",
        platform: "google_forms", // platform formulir Google
        status: "approved", // sudah disetujui
        reviewed_at: isoAgo(1), // waktu tinjau
      }),
    ];
    backend.state.queue = [ // antrean tugas
      {
        id: "q-gf-1", // id tugas
        job_type: "apply", // jenis tugas apply
        status: "completed", // tugas selesai
        created_at: isoAgo(1), // waktu dibuat
        payload: { approval_request_id: "apr-gf-1", job_id: "job-gf-1" }, // muatan: id persetujuan dan lowongan
      },
    ];
    backend.state.logs = [ // log percobaan yang belum lengkap
      {
        id: "log-gf-1", // id log
        action: "apply",
        job_id: "job-gf-1", // id lowongan
        status: "incomplete", // belum lengkap
        created_at: isoAgo(1),
        details: { // rincian log
          queue_job_id: "q-gf-1", // id tugas worker
          approval_request_id: "apr-gf-1",
          reason: "google_forms_missing_required", // alasan: pertanyaan wajib kosong
          extension_handoff: true, // dialihkan ke ekstensi
          handoff_reason: "missing_required",
          fields_filled: 3, // tiga kolom sudah terisi
          remaining_required: ["Ceritakan proyek sistem terdistribusi tersulitmu"], // kolom wajib yang tersisa
          questions: [ // daftar pertanyaan
            {
              key: "ceritakan proyek sistem terdistribusi tersulitmu", // kunci pertanyaan
              label: "Ceritakan proyek sistem terdistribusi tersulitmu", // label pertanyaan
              kind: "textarea", // jenis isian panjang
            },
          ],
        },
      },
    ];

    await app.goto("/approvals"); // buka halaman Persetujuan
    await expect(app.getByText("Product Engineer")).toBeVisible(); // judul lowongan tampil
    await expect(app.getByText("Ceritakan proyek sistem terdistribusi tersulitmu", { exact: true })).toBeVisible(); // pertanyaan wajib tampil
    await expect(app.getByTestId("extension-consent")).toHaveCount(0); // tidak ada blok izin ekstensi
    await expect(app.getByRole("button", { name: /Simpan jawaban dan jalankan agen lagi/ })).toBeVisible(); // tombol simpan jawaban dan jalankan agen lagi tampil
  });

  // Log ekstensi yang belum lengkap dan terisi sebagian dengan pertanyaan tertunda menampilkan pertanyaan dan tombol Simpan jawaban tanpa blok izin.
  test("log ekstensi incomplete + partly_filled + questions_pending > 0 menampilkan pertanyaan dan Simpan jawaban tanpa blok izin ekstensi", async ({ app, backend }) => {
    backend.state.jobs = [ // data lowongan
      jobRow("job-js-1", {
        title: "Fullstack Developer", // judul
        company: "PT Portal Kerja",
        external_url: "https://id.jobstreet.com/id/job/123456", // tautan lowongan
        platform_source: "jobstreet", // platform JobStreet
      }),
    ];
    backend.state.history = [ // riwayat persetujuan
      approval("apr-js-1", { // persetujuan
        job_id: "job-js-1",
        job_title: "Fullstack Developer",
        company: "PT Portal Kerja",
        platform: "jobstreet",
        status: "approved", // disetujui
        reviewed_at: isoAgo(1),
      }),
    ];
    backend.state.queue = [ // antrean tugas ekstensi
      {
        id: "q-ext-js-1", // id tugas ekstensi
        job_type: "extension_apply", // jenis tugas ekstensi
        status: "completed", // tugas selesai
        created_at: isoAgo(1),
        payload: { approval_request_id: "apr-js-1", job_id: "job-js-1" }, // muatan: id persetujuan dan lowongan
      },
    ];
    backend.state.logs = [ // log ekstensi
      {
        id: "log-ext-js-1", // id log
        action: "apply",
        job_id: "job-js-1",
        status: "incomplete",
        created_at: isoAgo(1), // waktu dibuat
        details: {
          channel: "extension", // kanal ekstensi
          approval_request_id: "apr-js-1",
          reason: "partly_filled", // alasan: terisi sebagian
          fields_filled: 4, // empat kolom terisi
          questions_pending: 1, // satu pertanyaan tertunda
          questions: [ // daftar pertanyaan
            {
              key: "bersedia kerja shift", // kunci pertanyaan
              label: "Bersedia kerja shift?", // label pertanyaan
              kind: "radio", // jenis pilihan radio
              options: ["Ya", "Tidak"], // pilihan jawaban
            },
          ],
        },
      },
    ];

    await app.goto("/approvals"); // buka halaman Persetujuan
    await expect(app.getByText("Fullstack Developer")).toBeVisible(); // judul lowongan tampil
    await expect(app.getByText("Bersedia kerja shift?", { exact: true })).toBeVisible(); // pertanyaan pilihan tampil
    await expect(app.getByTestId("extension-consent")).toHaveCount(0); // tidak ada blok izin ekstensi
    await expect(app.getByRole("button", { name: /Simpan jawaban dan jalankan ekstensi lagi/ })).toBeVisible(); // tombol simpan jawaban versi ekstensi
  });
});
