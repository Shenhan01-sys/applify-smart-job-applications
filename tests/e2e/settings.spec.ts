import { expect, test } from "./helpers/test";
import { installFakeExtension } from "./helpers/fakeExtension";

/**
 * Halaman Pengaturan (src/routes/settings.tsx) dan Pengaturan Agen (src/routes/automation-settings.tsx).
 * Kode aplikasi asli; backend dan Supabase palsu (tests/e2e/helpers).
 */

test.describe("Pengaturan: sambungan Gmail", () => {
  test("gmail=connected: kabar berhasil tampil lalu alamat dibersihkan", async ({ app }) => {
    await app.goto("/settings?gmail=connected");
    const banner = app.getByTestId("gmail-banner");
    await expect(banner).toContainText("Gmail terhubung");
    await expect(banner.getByRole("link", { name: "Buka Persetujuan" })).toBeVisible();
    await expect.poll(() => new URL(app.url()).search).toBe("");
    // Kabar tetap ada walau alamatnya sudah bersih.
    await expect(banner).toBeVisible();
  });

  test("gmail=error&reason=access_denied: kabar galat yang jelas, kode mentah tidak tampil", async ({ app }) => {
    await app.goto("/settings?gmail=error&reason=access_denied");
    const banner = app.getByTestId("gmail-banner");
    await expect(banner).toHaveAttribute("role", "alert");
    await expect(banner).toContainText("Izin Gmail tidak diberikan");
    await expect(banner).not.toContainText("access_denied");
    await expect.poll(() => new URL(app.url()).search).toBe("");
  });

  test("alasan tidak dikenal memakai kabar umum, bukan teks dari alamat", async ({ app }) => {
    await app.goto("/settings?gmail=error&reason=sesuatu_yang_aneh");
    const banner = app.getByTestId("gmail-banner");
    await expect(banner).toContainText("Gmail belum terhubung");
    await expect(banner).not.toContainText("sesuatu_yang_aneh");
  });

  test("tanpa parameter Gmail tidak ada kabar", async ({ app }) => {
    await app.goto("/settings");
    await expect(app.getByRole("heading", { name: "Pengaturan", level: 1 })).toBeVisible();
    await expect(app.getByTestId("gmail-banner")).toHaveCount(0);
  });
});

test.describe("Pengaturan: kartu paket saat pembayaran mati", () => {
  test("kartu Paket Saya menampilkan paket dan draf per bulan, tanpa tombol bayar, upgrade, atau tautan /subscription", async ({ app }) => {
    await app.goto("/settings");
    const card = app.getByTestId("plan-readonly-card");
    await expect(card).toBeVisible();
    await expect(app.getByTestId("plan-readonly-sentence")).toHaveText("Paket Gratis, 10 draf AI per bulan.");
    await expect(card).toContainText("Pembayaran belum dibuka");
    await expect(app.getByRole("heading", { name: "Paket Saya" })).toBeVisible();
    await expect(app.getByRole("link", { name: /Lihat paket|Kelola paket/ })).toHaveCount(0);
    await expect(app.getByRole("button", { name: /Bayar|Upgrade|Berlangganan/i })).toHaveCount(0);
    await expect(app.locator('a[href="/subscription"]')).toHaveCount(0);
  });
});

test.describe("Pengaturan: kartu yang fiturnya mati", () => {
  test("Notifikasi WhatsApp menampilkan Belum tersedia, bukan galat atau istilah teknis; Kunci API Sendiri disembunyikan", async ({ app, backend }) => {
    backend.state.notificationStatus = { telegram: false, notificationsEnabled: false, whatsappKapso: false, email: false };
    await app.goto("/settings");

    // REQ-049 (3 Des 2026): kunci API sendiri (BYOK) disembunyikan dari antarmuka kecuali VITE_ENABLE_BYOK_UI=true.
    await expect(app.getByRole("heading", { name: "Notifikasi WhatsApp" })).toBeVisible();
    await expect(app.getByRole("heading", { name: "Kunci API Sendiri" })).toHaveCount(0);
    await expect(app.getByTestId("llm-keys-unavailable")).toHaveCount(0);
    expect(backend.callsTo("GET", "/api/llm-keys"), "kartu yang disembunyikan tidak memuat daftar kunci").toEqual([]);
    await expect(app.getByTestId("notifications-unavailable")).toContainText("Belum tersedia");

    const text = (await app.locator("main, body").first().innerText()).toLowerCase();
    for (const word of ["kapso", "administrator", "production", "byok", "migrasi", "skema notifikasi", "api key", "kunci api"]) {
      expect(text, `teks teknis di halaman: ${word}`).not.toContain(word);
    }
    // Keadaan Belum tersedia bukan galat: tidak ada peringatan merah.
    await expect(app.getByRole("alert")).toHaveCount(0);
  });

  test("notifikasi aktif: formulir WhatsApp tampil tanpa nama penyedia", async ({ app }) => {
    await app.goto("/settings");
    await expect(app.getByLabel("Nomor WhatsApp")).toBeVisible();
    await expect(app.getByTestId("notifications-unavailable")).toHaveCount(0);
    expect((await app.locator("body").innerText()).toLowerCase()).not.toContain("kapso");
  });
});

test.describe("Pengaturan: kartu Ekstensi Browser", () => {
  test("langkah pasang, masa berlaku token, dan cadangan bila menyalin ditolak peramban", async ({ app }) => {
    await app.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("NotAllowedError")) } });
    });
    await app.goto("/settings");
    await expect(app.getByTestId("extension-install-steps")).toContainText("Pasang ekstensi Applify");
    await expect(app.getByRole("link", { name: "Baca panduan pasang ekstensi" })).toHaveAttribute("href", "/bantuan#ekstensi");

    // UAT-048: tanpa ekstensi, tidak ada ack dalam ~3 detik: kartu kembali ke salin tempel dan menjelaskannya.
    await app.getByRole("button", { name: "Hubungkan Ekstensi Chrome/Edge" }).click();
    await expect(app.getByTestId("extension-not-reached")).toContainText("Ekstensi Applify tidak menjawab", { timeout: 10_000 });
    await expect(app.getByTestId("extension-connected")).toHaveCount(0);
    await expect(app.getByTestId("extension-token-expiry")).toContainText(/Berlaku sampai pukul \d{2}[.:]\d{2} \(/);
    await expect(app.getByTestId("extension-token-expiry")).toContainText("jam lagi");

    await app.getByRole("button", { name: "Salin Token" }).click();
    const fallback = app.getByTestId("extension-token-fallback");
    await expect(fallback).toContainText("belum bisa disalin otomatis");
    await expect(fallback.getByRole("textbox")).toHaveValue("ext_tok_v1.e2e-test-token-value.e2e-signature");
  });
});

test.describe("Pengaturan: sambungan ekstensi otomatis (UAT-048)", () => {
  test("ekstensi menjawab: tersambung tanpa token di layar, token hanya lewat jembatan, tidak di penyimpanan browser", async ({ app }) => {
    await installFakeExtension(app);
    await app.goto("/settings");
    await app.getByRole("button", { name: "Hubungkan Ekstensi Chrome/Edge" }).click();

    const connected = app.getByTestId("extension-connected");
    await expect(connected).toContainText("Ekstensi tersambung.");
    await expect(connected).toContainText("Sambungan diperbarui otomatis selama Applify terbuka di browser ini.");
    await expect(app.getByRole("button", { name: "Salin Token" })).toHaveCount(0);
    await expect(app.getByTestId("extension-not-reached")).toHaveCount(0);
    await expect(app.getByRole("button", { name: "Hubungkan Ulang Ekstensi Chrome/Edge" })).toBeVisible();

    const seen = await app.evaluate(() => ({
      tokens: (window as unknown as { __bridgeTokens: string[] }).__bridgeTokens,
      storage: JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage }),
      body: document.body.innerText,
      url: location.href,
    }));
    expect(seen.tokens).toEqual(["ext_tok_v1.e2e-test-token-value.e2e-signature"]);
    expect(seen.storage).not.toContain("ext_tok_v1");
    expect(seen.body).not.toContain("ext_tok_v1");
    expect(seen.url).not.toContain("ext_tok_v1");
    // Hanya metadata: akun dan waktu ack, serta waktu habis token.
    expect(seen.storage).toContain("applify_ext_link");
    expect(seen.storage).toContain("applify_ext_token_expires_at");
  });

  test("ekstensi menolak token: kartu menjelaskan dan menyediakan salin tempel sebagai cadangan", async ({ app }) => {
    await installFakeExtension(app, { accept: false });
    await app.goto("/settings");
    await app.getByRole("button", { name: "Hubungkan Ekstensi Chrome/Edge" }).click();
    await expect(app.getByTestId("extension-not-reached")).toContainText("Ekstensi menolak token ini");
    await expect(app.getByRole("button", { name: "Salin Token" })).toBeVisible();
  });

  test("ekstensi sudah tersambung: kartu menandainya saat dibuka, tanpa membuat token", async ({ app }) => {
    await installFakeExtension(app, { connected: true });
    await app.goto("/settings");
    await expect(app.getByTestId("extension-connected")).toContainText("Ekstensi tersambung.");
    expect(await app.evaluate(() => (window as unknown as { __bridgeTokens: string[] }).__bridgeTokens)).toEqual([]);
  });
});

test.describe("Unduhan zip ekstensi", () => {
  test("kartu Pengaturan menyediakan tombol unduh dan berkas zip benar-benar terunduh", async ({ app }) => {
    await app.goto("/settings");
    const link = app.getByTestId("extension-download-link");
    await expect(link).toHaveText("Unduh ekstensi (zip)");
    await expect(link).toHaveAttribute("href", "/downloads/applify-extension-uat.zip");

    const [download] = await Promise.all([app.waitForEvent("download"), link.click()]);
    expect(download.suggestedFilename()).toBe("applify-extension-uat.zip");

    // Dilayani sebagai berkas statis (zip), bukan index.html milik rute SPA.
    const res = await app.request.get("/downloads/applify-extension-uat.zip");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).not.toContain("text/html");
    expect((await res.body()).subarray(0, 2).toString()).toBe("PK");
  });

  test("halaman Bantuan #ekstensi memuat enam langkah, catatan, dan tombol unduh", async ({ app }) => {
    await app.goto("/bantuan#ekstensi");
    const steps = app.getByTestId("help-extension-steps").getByRole("listitem");
    await expect(steps).toHaveCount(6);
    await expect(steps.nth(1)).toContainText("chrome://extensions");
    await expect(steps.nth(2)).toContainText("Muat yang belum dikemas");
    await expect(app.getByTestId("help-extension-notes")).toContainText("Jangan hapus atau pindahkan folder hasil ekstrak");
    const download = app.getByTestId("help-extension-download");
    await expect(download).toHaveText("Unduh ekstensi (zip)");
    await expect(download).toHaveAttribute("href", "/downloads/applify-extension-uat.zip");
    await expect(steps.nth(4).getByRole("link", { name: "bagian Ekstensi Browser di Pengaturan" })).toHaveAttribute("href", "/settings#ekstensi");
  });
});

test.describe("Pengaturan Agen", () => {
  test("daftar dipisah koma menjaga spasi dan koma saat mengetik, lalu menyimpan daftar yang rapi", async ({ app, backend }) => {
    backend.state.settings = { search_keywords: ["Designer"], pause_before_submit: true };
    await app.goto("/automation-settings");
    await app.getByRole("tab", { name: "Pencarian" }).click();

    const keywords = app.getByLabel("Kata kunci pencarian (pisahkan dengan koma)");
    await expect(keywords).toHaveValue("Designer");
    await keywords.fill("");
    await keywords.pressSequentially("React, ", { delay: 10 });
    // Dulu spasi dan koma yang baru diketik langsung hilang.
    await expect(keywords).toHaveValue("React, ");
    await keywords.pressSequentially("Node ,, Go", { delay: 10 });
    await expect(keywords).toHaveValue("React, Node ,, Go");
    await keywords.blur();
    await expect(keywords).toHaveValue("React, Node, Go");

    await app.getByRole("button", { name: "Simpan Pengaturan" }).click();
    await expect.poll(() => backend.callsTo("PUT", "/api/automation/settings").length).toBe(1);
    expect(backend.callsTo("PUT", "/api/automation/settings")[0].body).toMatchObject({ search_keywords: ["React", "Node", "Go"] });
  });

  test("gaji dikosongkan dikirim null, masa pemberitahuan kosong tidak tampil 30", async ({ app, backend }) => {
    backend.state.settings = { desired_salary: 8000000, current_ctc: null, notice_period: null };
    await app.goto("/automation-settings");
    await app.getByRole("tab", { name: "Jawaban Lamaran" }).click();

    const desired = app.getByLabel("Gaji yang diharapkan (Rp, sesuai isian formulir)");
    const notice = app.getByLabel("Masa pemberitahuan (hari)");
    await expect(desired).toHaveValue("8000000");
    await expect(notice).toHaveValue("");
    await desired.fill("");
    await app.getByRole("button", { name: "Simpan Pengaturan" }).click();

    await expect.poll(() => backend.callsTo("PUT", "/api/automation/settings").length).toBe(1);
    const body = backend.callsTo("PUT", "/api/automation/settings")[0].body as Record<string, unknown>;
    expect(body.desired_salary).toBeNull();
    expect(body.notice_period).toBeNull();
    expect(body.current_ctc).toBeNull();
  });

  test("saklar ekstensi otomatis tidak ada lagi; penjelasan Setujui lalu Kirim Sekarang tampil", async ({ app, backend }) => {
    backend.state.settings = {};
    await app.goto("/automation-settings");
    await app.getByRole("tab", { name: "Perilaku Agen" }).click();

    await expect(app.getByRole("switch", { name: /ekstensi browser otomatis/ })).toHaveCount(0);
    await expect(app.getByTestId("extension-auto-note")).toContainText("kamu menyelesaikannya lalu menekan Kirim Sekarang");
    await app.getByRole("button", { name: "Simpan Pengaturan" }).click();

    await expect.poll(() => backend.callsTo("PUT", "/api/automation/settings").length).toBe(1);
    expect(backend.callsTo("PUT", "/api/automation/settings")[0].body).not.toHaveProperty("extension_auto_use");
  });

  test("kontrol yang tidak dibaca siapa pun tidak ditampilkan", async ({ app }) => {
    await app.goto("/automation-settings");
    await app.getByRole("tab", { name: "Pencarian" }).click();
    await expect(app.getByRole("switch", { name: /Easy Apply/ })).toHaveCount(0);
    await app.getByRole("tab", { name: "Perilaku Agen" }).click();
    await expect(app.getByRole("switch", { name: /jawaban terbaru/ })).toHaveCount(0);
    // Persetujuan sebelum kirim selalu wajib: tidak ada saklar, hanya keterangan tetap.
    await expect(app.getByRole("switch", { name: "Berhenti sebelum mengirim" })).toHaveCount(0);
    await expect(app.getByTestId("always-approve-note")).toBeVisible();
  });
});

test.describe("Pusat Notifikasi In-App (AppShell)", () => {
  test("lonceng menampilkan jumlah belum dibaca, membuka daftar, dan menandai semua dibaca lewat backend", async ({ app, backend }) => {
    backend.state.inAppNotifications = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        event: "ready",
        title: "Applify: Siap ditinjau",
        body: "Cek halaman Persetujuan.",
        href: "/approvals",
        read_at: null,
        created_at: "2026-11-26T09:00:00Z",
      },
    ];
    await app.goto("/settings");
    const bell = app.getByTestId("in-app-notifications-bell").first();
    await expect(bell).toBeVisible();
    await expect(bell.getByTestId("in-app-notifications-badge")).toHaveText("1");

    await bell.click();
    await expect(app.getByTestId("in-app-notifications-list")).toContainText("Applify: Siap ditinjau");
    await app.getByTestId("in-app-notifications-mark-all").click();
    await expect.poll(() => backend.callsTo("POST", "/api/notifications/in-app/read").length).toBe(1);
    await expect(bell.getByTestId("in-app-notifications-badge")).toHaveCount(0);
  });
});

// REQ-049 (3 Des 2026): Jawaban formulir tersimpan tidak lagi memanjang; daftar ringkas yang dibuka per item.
test.describe("Pengaturan: jawaban formulir tersimpan", () => {
  const LABELS = [
    "What are your salary expectations?",
    "Berapa ekspektasi gaji bulanan Anda?",
    "Apakah Anda bersedia bekerja di kantor (WFO)?",
    "Kapan Anda bisa mulai bekerja?",
    "Apakah Anda memiliki SIM A?",
    "Mengapa Anda tertarik bergabung dengan perusahaan kami?",
  ];
  const seed = (backend: { state: { answers: Record<string, unknown>[] } }, n: number) => {
    backend.state.answers = Array.from({ length: n }, (_, i) => ({
      id: `ans-${i}`,
      question_key: `q-${i}`,
      question_label: i < LABELS.length ? LABELS[i] : `Pertanyaan formulir ${i}`,
      answer: i === 1 ? "Rp8 juta per bulan" : `Jawaban ${i}`,
      updated_at: new Date(Date.now() - i * 60_000).toISOString(),
    }));
  };

  test("banyak jawaban: tertutup per item, 8 pertama tampil, pencarian menyaring, item bisa dibuka untuk diubah", async ({ app, backend }) => {
    seed(backend, 12);
    await app.goto("/settings");
    const section = app.getByRole("region", { name: "Jawaban formulir tersimpan" });
    await expect(section.getByText("12 jawaban tersimpan")).toBeVisible();
    await expect(section.getByRole("button", { expanded: false })).toHaveCount(8);
    // Tombol Ubah baru muncul sesudah item dibuka.
    await expect(section.getByRole("button", { name: /^Ubah jawaban:/ })).toHaveCount(0);

    await section.getByRole("button", { name: "Tampilkan semua (12)" }).click();
    await expect(section.getByRole("button", { expanded: false })).toHaveCount(12);

    await section.getByRole("searchbox", { name: "Cari jawaban tersimpan" }).fill("gaji");
    await expect(section.getByText("1 dari 12 jawaban cocok")).toBeVisible();
    // Tombol pembuka item (punya aria-expanded); tombol Ubah dan Hapus juga menyebut pertanyaannya.
    const item = section.locator("button[aria-expanded]").filter({ hasText: "Berapa ekspektasi gaji bulanan Anda?" });
    await item.click();
    await expect(item).toHaveAttribute("aria-expanded", "true");
    await expect(section.getByText("Rp8 juta per bulan", { exact: true })).toBeVisible();
    await expect(section.getByRole("button", { name: "Ubah jawaban: Berapa ekspektasi gaji bulanan Anda?" })).toBeVisible();

    await section.getByRole("searchbox", { name: "Cari jawaban tersimpan" }).fill("tidak ada yang cocok");
    await expect(section.getByText("Tidak ada jawaban yang cocok.")).toBeVisible();
  });

  // REQ-053: fokus tidak jatuh ke body sesudah tombol yang ditekan hilang.
  test("fokus sesudah Simpan sunting kembali ke baris itu, dan sesudah Hapus pindah ke baris berikutnya", async ({ app, backend }) => {
    seed(backend, 3);
    await app.goto("/settings");
    const section = app.getByRole("region", { name: "Jawaban formulir tersimpan" });
    const toggle = (text: string) => section.locator("button[aria-expanded]").filter({ hasText: text });
    await toggle("What are your salary expectations?").click();
    await section.getByRole("button", { name: "Ubah jawaban: What are your salary expectations?" }).click();
    await section.getByRole("button", { name: "Simpan", exact: true }).click();
    await expect(toggle("What are your salary expectations?")).toBeFocused();

    await section.getByRole("button", { name: "Hapus jawaban: What are your salary expectations?" }).click();
    await section.getByRole("button", { name: "Ya, hapus" }).click();
    await expect(toggle("What are your salary expectations?")).toHaveCount(0);
    await expect(toggle("Berapa ekspektasi gaji bulanan Anda?")).toBeFocused();
  });

  test("sedikit jawaban: tanpa kolom cari dan tanpa Tampilkan semua", async ({ app, backend }) => {
    seed(backend, 3);
    await app.goto("/settings");
    const section = app.getByRole("region", { name: "Jawaban formulir tersimpan" });
    await expect(section.getByText("3 jawaban tersimpan")).toBeVisible();
    await expect(section.getByRole("searchbox")).toHaveCount(0);
    await expect(section.getByRole("button", { name: /Tampilkan semua/ })).toHaveCount(0);
  });
});
