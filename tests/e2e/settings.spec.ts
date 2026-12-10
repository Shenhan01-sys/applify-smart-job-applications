// Tes e2e Playwright untuk halaman Pengaturan dan Pengaturan Agen. Browser sungguhan menjalankan kode frontend asli;
// backend dan Supabase dipalsukan (helpers/mockBackend.ts). Padanan Laravel: Laravel Dusk (browser test), dengan Http::fake untuk API luar.
// Konsep: fixture { app, backend } = halaman browser + backend palsu; expect(locator) menunggu otomatis sampai kondisi terpenuhi.
// Playwright tidak dijalankan di tahap komentar ini; hanya dibaca dan dikompilasi tsc.
import { expect, test } from "./helpers/test";  // expect dan test dibungkus agar tiap tes memakai backend palsu dan penjaga offline
import { installFakeExtension } from "./helpers/fakeExtension";  // pasang ekstensi palsu (jembatan window) untuk tes sambungan ekstensi

/**
 * Halaman Pengaturan (src/routes/settings.tsx) dan Pengaturan Agen (src/routes/automation-settings.tsx).
 * Kode aplikasi asli; backend dan Supabase palsu (tests/e2e/helpers).
 */

// Kelompok 1: kabar sambungan Gmail dari parameter alamat (?gmail=...).
test.describe("Pengaturan: sambungan Gmail", () => {  // describe: mengelompokkan tes yang topiknya sama
  test("gmail=connected: kabar berhasil tampil lalu alamat dibersihkan", async ({ app }) => {  // kasus: gmail=connected menampilkan kabar sukses
    await app.goto("/settings?gmail=connected");  // buka halaman dengan parameter berhasil
    const banner = app.getByTestId("gmail-banner");  // ambil spanduk kabar lewat data-testid
    await expect(banner).toContainText("Gmail terhubung");  // teks kabar terhubung
    await expect(banner.getByRole("link", { name: "Buka Persetujuan" })).toBeVisible();  // ada tautan ke Persetujuan
    await expect.poll(() => new URL(app.url()).search).toBe("");  // parameter dibersihkan dari alamat (search kosong)
    // Kabar tetap ada walau alamatnya sudah bersih.
    await expect(banner).toBeVisible();  // kabar tetap tampil setelah alamat bersih
  });

  test("gmail=error&reason=access_denied: kabar galat yang jelas, kode mentah tidak tampil", async ({ app }) => {  // kasus: galat access_denied tampil sebagai kalimat jelas
    await app.goto("/settings?gmail=error&reason=access_denied");  // buka halaman dengan galat
    const banner = app.getByTestId("gmail-banner");  // ambil spanduk
    await expect(banner).toHaveAttribute("role", "alert");  // spanduk berperan alert agar terbaca pembaca layar
    await expect(banner).toContainText("Izin Gmail tidak diberikan");  // teks ramah, bukan kode
    await expect(banner).not.toContainText("access_denied");  // kode mentah tidak boleh tampil
    await expect.poll(() => new URL(app.url()).search).toBe("");  // alamat dibersihkan
  });

  test("alasan tidak dikenal memakai kabar umum, bukan teks dari alamat", async ({ app }) => {  // kasus: alasan tak dikenal memakai kabar umum
    await app.goto("/settings?gmail=error&reason=sesuatu_yang_aneh");  // alasan karangan dari alamat
    const banner = app.getByTestId("gmail-banner");  // ambil spanduk
    await expect(banner).toContainText("Gmail belum terhubung");  // kabar umum
    await expect(banner).not.toContainText("sesuatu_yang_aneh");  // teks dari alamat tidak boleh tampil (mencegah injeksi teks)
  });

  test("tanpa parameter Gmail tidak ada kabar", async ({ app }) => {  // kasus: tanpa parameter tidak ada kabar
    await app.goto("/settings");  // buka halaman biasa
    await expect(app.getByRole("heading", { name: "Pengaturan", level: 1 })).toBeVisible();  // judul halaman tampil
    await expect(app.getByTestId("gmail-banner")).toHaveCount(0);  // tidak ada spanduk Gmail
  });
});

// Kelompok 2: kartu paket saat pembayaran belum dibuka (hanya info, tanpa tombol bayar).
test.describe("Pengaturan: kartu paket saat pembayaran mati", () => {
  test("kartu Paket Saya menampilkan paket dan draf per bulan, tanpa tombol bayar, upgrade, atau tautan /subscription", async ({ app }) => {  // kasus: kartu paket read-only
    await app.goto("/settings");  // buka Pengaturan
    const card = app.getByTestId("plan-readonly-card");  // ambil kartu paket
    await expect(card).toBeVisible();  // kartu terlihat
    await expect(app.getByTestId("plan-readonly-sentence")).toHaveText("Paket Gratis, 10 draf AI per bulan.");  // kalimat paket dan jatah draf
    await expect(card).toContainText("Pembayaran belum dibuka");  // catatan pembayaran belum dibuka
    await expect(app.getByRole("heading", { name: "Paket Saya" })).toBeVisible();  // judul kartu
    await expect(app.getByRole("link", { name: /Lihat paket|Kelola paket/ })).toHaveCount(0);  // tidak ada tautan kelola paket
    await expect(app.getByRole("button", { name: /Bayar|Upgrade|Berlangganan/i })).toHaveCount(0);  // tidak ada tombol bayar atau upgrade
    await expect(app.locator('a[href="/subscription"]')).toHaveCount(0);  // tidak ada tautan ke halaman langganan
  });
});

// Kelompok 3: kartu yang fiturnya sedang mati harus tampil sopan (Belum tersedia), bukan galat teknis.
test.describe("Pengaturan: kartu yang fiturnya mati", () => {
  test("Notifikasi WhatsApp menampilkan Belum tersedia, bukan galat atau istilah teknis; Kunci API Sendiri disembunyikan", async ({ app, backend }) => {  // kasus: notifikasi WhatsApp belum tersedia; kunci API sendiri disembunyikan
    backend.state.notificationStatus = { telegram: false, notificationsEnabled: false, whatsappKapso: false, email: false };  // atur status notifikasi di backend palsu: semua mati
    await app.goto("/settings");  // buka Pengaturan

    // Kunci API sendiri (BYOK) disembunyikan dari antarmuka kecuali variabel build mengaktifkannya.
    // REQ-049 (3 Des 2026): kunci API sendiri (BYOK) disembunyikan dari antarmuka kecuali VITE_ENABLE_BYOK_UI=true.
    await expect(app.getByRole("heading", { name: "Notifikasi WhatsApp" })).toBeVisible();  // kartu WhatsApp tetap ada
    await expect(app.getByRole("heading", { name: "Kunci API Sendiri" })).toHaveCount(0);  // kartu kunci API sendiri tidak ada
    await expect(app.getByTestId("llm-keys-unavailable")).toHaveCount(0);  // pesan tidak tersedia kunci API juga tidak ada
    expect(backend.callsTo("GET", "/api/llm-keys"), "kartu yang disembunyikan tidak memuat daftar kunci").toEqual([]);  // backend palsu tidak boleh menerima GET daftar kunci
    await expect(app.getByTestId("notifications-unavailable")).toContainText("Belum tersedia");  // kartu notifikasi bertuliskan Belum tersedia

    const text = (await app.locator("main, body").first().innerText()).toLowerCase();  // ambil seluruh teks halaman huruf kecil
    for (const word of ["kapso", "administrator", "production", "byok", "migrasi", "skema notifikasi", "api key", "kunci api"]) {  // daftar istilah teknis yang tidak boleh bocor ke pengguna
      expect(text, `teks teknis di halaman: ${word}`).not.toContain(word);  // tiap istilah tidak ada di teks halaman
    }
    // Keadaan Belum tersedia bukan galat: tidak ada peringatan merah.
    await expect(app.getByRole("alert")).toHaveCount(0);  // tidak ada peringatan merah
  });

  test("notifikasi aktif: formulir WhatsApp tampil tanpa nama penyedia", async ({ app }) => {  // kasus: notifikasi aktif menampilkan formulir tanpa nama penyedia
    await app.goto("/settings");  // buka Pengaturan
    await expect(app.getByLabel("Nomor WhatsApp")).toBeVisible();  // kolom nomor WhatsApp tampil
    await expect(app.getByTestId("notifications-unavailable")).toHaveCount(0);  // pesan tidak tersedia tidak muncul
    expect((await app.locator("body").innerText()).toLowerCase()).not.toContain("kapso");  // nama penyedia tidak bocor
  });
});

// Kelompok 4: kartu Ekstensi Browser (salin token) saat ekstensi tidak ada.
test.describe("Pengaturan: kartu Ekstensi Browser", () => {
  test("langkah pasang, masa berlaku token, dan cadangan bila menyalin ditolak peramban", async ({ app }) => {  // kasus: langkah pasang, masa berlaku token, cadangan bila salin ditolak
    await app.addInitScript(() => {  // jalankan skrip sebelum halaman dimuat
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("NotAllowedError")) } });  // palsukan clipboard supaya menyalin selalu ditolak
    });
    await app.goto("/settings");  // buka Pengaturan
    await expect(app.getByTestId("extension-install-steps")).toContainText("Pasang ekstensi Applify");  // langkah pasang tampil
    await expect(app.getByRole("link", { name: "Baca panduan pasang ekstensi" })).toHaveAttribute("href", "/bantuan#ekstensi");  // tautan panduan menuju bantuan

    // UAT-048: tanpa ekstensi, tidak ada ack dalam ~3 detik: kartu kembali ke salin tempel dan menjelaskannya.
    await app.getByRole("button", { name: "Hubungkan Ekstensi Chrome/Edge" }).click();  // klik hubungkan; tanpa ekstensi tidak ada jawaban
    await expect(app.getByTestId("extension-not-reached")).toContainText("Ekstensi Applify tidak menjawab", { timeout: 10_000 });  // setelah sekitar 3 detik, kartu menjelaskan ekstensi tidak menjawab
    await expect(app.getByTestId("extension-connected")).toHaveCount(0);  // status tersambung tidak tampil
    await expect(app.getByTestId("extension-token-expiry")).toContainText(/Berlaku sampai pukul \d{2}[.:]\d{2} \(/);  // masa berlaku token tampil dengan jam
    await expect(app.getByTestId("extension-token-expiry")).toContainText("jam lagi");  // sisa jam tampil

    await app.getByRole("button", { name: "Salin Token" }).click();  // klik salin token
    const fallback = app.getByTestId("extension-token-fallback");  // ambil kolom cadangan
    await expect(fallback).toContainText("belum bisa disalin otomatis");  // pesan: belum bisa disalin otomatis
    await expect(fallback.getByRole("textbox")).toHaveValue("ext_tok_v1.e2e-test-token-value.e2e-signature");  // token ditampilkan di kolom teks untuk disalin manual
  });
});

// Kelompok 5: sambungan otomatis lewat ekstensi palsu (jembatan window.postMessage).
test.describe("Pengaturan: sambungan ekstensi otomatis (UAT-048)", () => {
  test("ekstensi menjawab: tersambung tanpa token di layar, token hanya lewat jembatan, tidak di penyimpanan browser", async ({ app }) => {  // kasus: ekstensi menjawab, token lewat jembatan saja
    await installFakeExtension(app);  // pasang ekstensi palsu yang menerima token
    await app.goto("/settings");  // buka Pengaturan
    await app.getByRole("button", { name: "Hubungkan Ekstensi Chrome/Edge" }).click();  // klik hubungkan

    const connected = app.getByTestId("extension-connected");  // ambil kotak tersambung
    await expect(connected).toContainText("Ekstensi tersambung.");  // teks tersambung
    await expect(connected).toContainText("Sambungan diperbarui otomatis selama Applify terbuka di browser ini.");  // sambungan diperbarui otomatis
    await expect(app.getByRole("button", { name: "Salin Token" })).toHaveCount(0);  // tombol salin token hilang
    await expect(app.getByTestId("extension-not-reached")).toHaveCount(0);  // kabar tidak terjangkau hilang
    await expect(app.getByRole("button", { name: "Hubungkan Ulang Ekstensi Chrome/Edge" })).toBeVisible();  // tombol ganti jadi Hubungkan Ulang

    const seen = await app.evaluate(() => ({  // kumpulkan data dari halaman untuk diperiksa
      tokens: (window as unknown as { __bridgeTokens: string[] }).__bridgeTokens,  // token yang diterima jembatan
      storage: JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage }),  // isi localStorage dan sessionStorage
      body: document.body.innerText,  // seluruh teks halaman
      url: location.href,  // alamat halaman
    }));
    expect(seen.tokens).toEqual(["ext_tok_v1.e2e-test-token-value.e2e-signature"]);  // jembatan menerima tepat satu token
    expect(seen.storage).not.toContain("ext_tok_v1");  // token tidak disimpan di penyimpanan browser
    expect(seen.body).not.toContain("ext_tok_v1");  // token tidak tampil di layar
    expect(seen.url).not.toContain("ext_tok_v1");  // token tidak ada di alamat
    // Hanya metadata: akun dan waktu ack, serta waktu habis token.
    expect(seen.storage).toContain("applify_ext_link");  // penyimpanan hanya berisi metadata sambungan
    expect(seen.storage).toContain("applify_ext_token_expires_at");  // dan waktu habis token
  });

  test("ekstensi menolak token: kartu menjelaskan dan menyediakan salin tempel sebagai cadangan", async ({ app }) => {  // kasus: ekstensi menolak token
    await installFakeExtension(app, { accept: false });  // ekstensi palsu menolak
    await app.goto("/settings");  // buka Pengaturan
    await app.getByRole("button", { name: "Hubungkan Ekstensi Chrome/Edge" }).click();  // klik hubungkan
    await expect(app.getByTestId("extension-not-reached")).toContainText("Ekstensi menolak token ini");  // kartu menjelaskan penolakan
    await expect(app.getByRole("button", { name: "Salin Token" })).toBeVisible();  // tombol salin token jadi cadangan
  });

  test("ekstensi sudah tersambung: kartu menandainya saat dibuka, tanpa membuat token", async ({ app }) => {  // kasus: ekstensi sudah tersambung sebelumnya
    await installFakeExtension(app, { connected: true });  // ekstensi palsu sudah terhubung
    await app.goto("/settings");  // buka Pengaturan
    await expect(app.getByTestId("extension-connected")).toContainText("Ekstensi tersambung.");  // kartu langsung menandai tersambung
    expect(await app.evaluate(() => (window as unknown as { __bridgeTokens: string[] }).__bridgeTokens)).toEqual([]);  // tidak ada token baru dibuat
  });
});

// Kelompok 6: unduh zip ekstensi dari Pengaturan dan Bantuan.
test.describe("Unduhan zip ekstensi", () => {
  test("kartu Pengaturan menyediakan tombol unduh dan berkas zip benar-benar terunduh", async ({ app }) => {  // kasus: tombol unduh dan berkas zip terunduh
    await app.goto("/settings");  // buka Pengaturan
    const link = app.getByTestId("extension-download-link");  // tautan unduh
    await expect(link).toHaveText("Unduh ekstensi (zip)");  // teks tautan
    await expect(link).toHaveAttribute("href", "/downloads/applify-extension-uat.zip");  // tujuan tautan

    const [download] = await Promise.all([app.waitForEvent("download"), link.click()]);  // klik dan tunggu peristiwa unduhan
    expect(download.suggestedFilename()).toBe("applify-extension-uat.zip");  // nama berkas yang disarankan

    // Dilayani sebagai berkas statis (zip), bukan index.html milik rute SPA.
    const res = await app.request.get("/downloads/applify-extension-uat.zip");  // ambil berkas lewat HTTP langsung
    expect(res.status()).toBe(200);  // status 200
    expect(res.headers()["content-type"]).not.toContain("text/html");  // bukan HTML (bukan halaman SPA)
    expect((await res.body()).subarray(0, 2).toString()).toBe("PK");  // dua byte awal zip adalah PK
  });

  test("halaman Bantuan #ekstensi memuat enam langkah, catatan, dan tombol unduh", async ({ app }) => {  // kasus: halaman Bantuan memuat enam langkah
    await app.goto("/bantuan#ekstensi");  // buka bagian ekstensi
    const steps = app.getByTestId("help-extension-steps").getByRole("listitem");  // daftar langkah
    await expect(steps).toHaveCount(6);  // ada enam langkah
    await expect(steps.nth(1)).toContainText("chrome://extensions");  // langkah 2 menyebut halaman ekstensi chrome
    await expect(steps.nth(2)).toContainText("Muat yang belum dikemas");  // langkah 3 menyebut Muat yang belum dikemas
    await expect(app.getByTestId("help-extension-notes")).toContainText("Jangan hapus atau pindahkan folder hasil ekstrak");  // catatan jangan hapus folder
    const download = app.getByTestId("help-extension-download");  // tombol unduh di Bantuan
    await expect(download).toHaveText("Unduh ekstensi (zip)");  // teks tombol
    await expect(download).toHaveAttribute("href", "/downloads/applify-extension-uat.zip");  // tujuan tombol
    await expect(steps.nth(4).getByRole("link", { name: "bagian Ekstensi Browser di Pengaturan" })).toHaveAttribute("href", "/settings#ekstensi");  // langkah 5 menaut ke Pengaturan
  });
});

// Kelompok 7: Pengaturan Agen (halaman automation-settings).
test.describe("Pengaturan Agen", () => {
  test("daftar dipisah koma menjaga spasi dan koma saat mengetik, lalu menyimpan daftar yang rapi", async ({ app, backend }) => {  // kasus: daftar kata kunci dipisah koma dirapikan saat disimpan
    backend.state.settings = { search_keywords: ["Designer"], pause_before_submit: true };  // isi pengaturan awal di backend palsu
    await app.goto("/automation-settings");  // buka halaman
    await app.getByRole("tab", { name: "Pencarian" }).click();  // pindah ke tab Pencarian

    const keywords = app.getByLabel("Kata kunci pencarian (pisahkan dengan koma)");  // kolom kata kunci
    await expect(keywords).toHaveValue("Designer");  // nilai awal dari backend
    await keywords.fill("");  // kosongkan kolom
    await keywords.pressSequentially("React, ", { delay: 10 });  // ketik pelan satu per satu
    // Dulu spasi dan koma yang baru diketik langsung hilang.
    await expect(keywords).toHaveValue("React, ");  // spasi dan koma yang baru diketik tidak hilang
    await keywords.pressSequentially("Node ,, Go", { delay: 10 });  // ketik lagi
    await expect(keywords).toHaveValue("React, Node ,, Go");  // nilai mentah terjaga selama mengetik
    await keywords.blur();  // keluar dari kolom (blur) memicu perapian
    await expect(keywords).toHaveValue("React, Node, Go");  // daftar jadi rapi

    await app.getByRole("button", { name: "Simpan Pengaturan" }).click();  // klik Simpan
    await expect.poll(() => backend.callsTo("PUT", "/api/automation/settings").length).toBe(1);  // tepat satu PUT ke backend
    expect(backend.callsTo("PUT", "/api/automation/settings")[0].body).toMatchObject({ search_keywords: ["React", "Node", "Go"] });  // isi yang dikirim berupa daftar bersih
  });

  test("gaji dikosongkan dikirim null, masa pemberitahuan kosong tidak tampil 30", async ({ app, backend }) => {  // kasus: gaji dikosongkan dikirim null
    backend.state.settings = { desired_salary: 8000000, current_ctc: null, notice_period: null };  // pengaturan awal ada gaji
    await app.goto("/automation-settings");  // buka halaman
    await app.getByRole("tab", { name: "Jawaban Lamaran" }).click();  // tab Jawaban Lamaran

    const desired = app.getByLabel("Gaji yang diharapkan (Rp, sesuai isian formulir)");  // kolom gaji
    const notice = app.getByLabel("Masa pemberitahuan (hari)");  // kolom masa pemberitahuan
    await expect(desired).toHaveValue("8000000");  // nilai awal gaji
    await expect(notice).toHaveValue("");  // masa pemberitahuan kosong, bukan 30
    await desired.fill("");  // kosongkan gaji
    await app.getByRole("button", { name: "Simpan Pengaturan" }).click();  // simpan

    await expect.poll(() => backend.callsTo("PUT", "/api/automation/settings").length).toBe(1);  // satu PUT terkirim
    const body = backend.callsTo("PUT", "/api/automation/settings")[0].body as Record<string, unknown>;  // ambil isi PUT
    expect(body.desired_salary).toBeNull();  // gaji null
    expect(body.notice_period).toBeNull();  // masa pemberitahuan null
    expect(body.current_ctc).toBeNull();  // gaji sekarang null
  });

  test("saklar ekstensi otomatis tidak ada lagi; penjelasan Setujui lalu Kirim Sekarang tampil", async ({ app, backend }) => {  // kasus: saklar ekstensi otomatis sudah dihapus
    backend.state.settings = {};  // pengaturan kosong
    await app.goto("/automation-settings");  // buka halaman
    await app.getByRole("tab", { name: "Perilaku Agen" }).click();  // tab Perilaku Agen

    await expect(app.getByRole("switch", { name: /ekstensi browser otomatis/ })).toHaveCount(0);  // tidak ada saklar ekstensi otomatis
    await expect(app.getByTestId("extension-auto-note")).toContainText("kamu menyelesaikannya lalu menekan Kirim Sekarang");  // ada penjelasan Setujui lalu Kirim Sekarang
    await app.getByRole("button", { name: "Simpan Pengaturan" }).click();  // simpan

    await expect.poll(() => backend.callsTo("PUT", "/api/automation/settings").length).toBe(1);  // satu PUT
    expect(backend.callsTo("PUT", "/api/automation/settings")[0].body).not.toHaveProperty("extension_auto_use");  // field extension_auto_use tidak dikirim
  });

  test("kontrol yang tidak dibaca siapa pun tidak ditampilkan", async ({ app }) => {  // kasus: kontrol tak terpakai tidak ditampilkan
    await app.goto("/automation-settings");  // buka halaman
    await app.getByRole("tab", { name: "Pencarian" }).click();  // tab Pencarian
    await expect(app.getByRole("switch", { name: /Easy Apply/ })).toHaveCount(0);  // saklar Easy Apply tidak ada
    await app.getByRole("tab", { name: "Perilaku Agen" }).click();  // tab Perilaku Agen
    await expect(app.getByRole("switch", { name: /jawaban terbaru/ })).toHaveCount(0);  // saklar jawaban terbaru tidak ada
    // Persetujuan sebelum kirim selalu wajib: tidak ada saklar, hanya keterangan tetap.
    await expect(app.getByRole("switch", { name: "Berhenti sebelum mengirim" })).toHaveCount(0);  // tidak ada saklar berhenti sebelum kirim (selalu wajib)
    await expect(app.getByTestId("always-approve-note")).toBeVisible();  // keterangan tetap terlihat
  });
});

// Kelompok 8: pusat notifikasi dalam aplikasi (ikon lonceng di AppShell).
test.describe("Pusat Notifikasi In-App (AppShell)", () => {
  test("lonceng menampilkan jumlah belum dibaca, membuka daftar, dan menandai semua dibaca lewat backend", async ({ app, backend }) => {  // kasus: lonceng, daftar, tandai semua dibaca
    backend.state.inAppNotifications = [  // seed satu notifikasi belum dibaca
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
    await app.goto("/settings");  // buka Pengaturan
    const bell = app.getByTestId("in-app-notifications-bell").first();  // ikon lonceng
    await expect(bell).toBeVisible();  // lonceng terlihat
    await expect(bell.getByTestId("in-app-notifications-badge")).toHaveText("1");  // lencana jumlah 1

    await bell.click();  // buka daftar
    await expect(app.getByTestId("in-app-notifications-list")).toContainText("Applify: Siap ditinjau");  // judul notifikasi tampil
    await app.getByTestId("in-app-notifications-mark-all").click();  // tandai semua dibaca
    await expect.poll(() => backend.callsTo("POST", "/api/notifications/in-app/read").length).toBe(1);  // backend menerima POST read
    await expect(bell.getByTestId("in-app-notifications-badge")).toHaveCount(0);  // lencana hilang
  });
});

// Kelompok 9: daftar jawaban formulir tersimpan (ringkas, dibuka per item).
// REQ-049 (3 Des 2026): Jawaban formulir tersimpan tidak lagi memanjang; daftar ringkas yang dibuka per item.
test.describe("Pengaturan: jawaban formulir tersimpan", () => {
  const LABELS = [  // label pertanyaan contoh
    "What are your salary expectations?",
    "Berapa ekspektasi gaji bulanan Anda?",
    "Apakah Anda bersedia bekerja di kantor (WFO)?",
    "Kapan Anda bisa mulai bekerja?",
    "Apakah Anda memiliki SIM A?",
    "Mengapa Anda tertarik bergabung dengan perusahaan kami?",
  ];
  const seed = (backend: { state: { answers: Record<string, unknown>[] } }, n: number) => {  // helper: isi n jawaban palsu di backend
    backend.state.answers = Array.from({ length: n }, (_, i) => ({  // buat array n jawaban
      id: `ans-${i}`,  // id unik
      question_key: `q-${i}`,  // kunci pertanyaan
      question_label: i < LABELS.length ? LABELS[i] : `Pertanyaan formulir ${i}`,  // label dari daftar, atau teks bawaan
      answer: i === 1 ? "Rp8 juta per bulan" : `Jawaban ${i}`,  // jawaban khusus untuk item kedua
      updated_at: new Date(Date.now() - i * 60_000).toISOString(),  // waktu perbarui menurun
    }));
  };

  test("banyak jawaban: tertutup per item, 8 pertama tampil, pencarian menyaring, item bisa dibuka untuk diubah", async ({ app, backend }) => {  // kasus: banyak jawaban tertutup per item, 8 pertama tampil, ada pencarian
    seed(backend, 12);  // seed 12 jawaban
    await app.goto("/settings");  // buka Pengaturan
    const section = app.getByRole("region", { name: "Jawaban formulir tersimpan" });  // wilayah daftar jawaban
    await expect(section.getByText("12 jawaban tersimpan")).toBeVisible();  // jumlah tersimpan 12
    await expect(section.getByRole("button", { expanded: false })).toHaveCount(8);  // 8 item tertutup tampil
    // Tombol Ubah baru muncul sesudah item dibuka.
    await expect(section.getByRole("button", { name: /^Ubah jawaban:/ })).toHaveCount(0);  // tombol Ubah belum ada sebelum item dibuka

    await section.getByRole("button", { name: "Tampilkan semua (12)" }).click();  // klik Tampilkan semua
    await expect(section.getByRole("button", { expanded: false })).toHaveCount(12);  // kini 12 item tertutup

    await section.getByRole("searchbox", { name: "Cari jawaban tersimpan" }).fill("gaji");  // cari kata gaji
    await expect(section.getByText("1 dari 12 jawaban cocok")).toBeVisible();  // hasil 1 dari 12
    // Tombol pembuka item (punya aria-expanded); tombol Ubah dan Hapus juga menyebut pertanyaannya.
    const item = section.locator("button[aria-expanded]").filter({ hasText: "Berapa ekspektasi gaji bulanan Anda?" });  // tombol item yang berisi pertanyaan gaji
    await item.click();  // buka item
    await expect(item).toHaveAttribute("aria-expanded", "true");  // item berstatus terbuka
    await expect(section.getByText("Rp8 juta per bulan", { exact: true })).toBeVisible();  // jawabannya tampil
    await expect(section.getByRole("button", { name: "Ubah jawaban: Berapa ekspektasi gaji bulanan Anda?" })).toBeVisible();  // tombol Ubah muncul

    await section.getByRole("searchbox", { name: "Cari jawaban tersimpan" }).fill("tidak ada yang cocok");  // cari kata yang tak ada
    await expect(section.getByText("Tidak ada jawaban yang cocok.")).toBeVisible();  // pesan tidak ada yang cocok
  });

  // REQ-053: fokus tidak jatuh ke body sesudah tombol yang ditekan hilang.
  // Kasus: fokus kembali ke elemen yang masuk akal sesudah tombol hilang (aksesibilitas).
  test("fokus sesudah Simpan sunting kembali ke baris itu, dan sesudah Hapus pindah ke baris berikutnya", async ({ app, backend }) => {  // kasus: fokus sesudah Simpan dan Hapus
    seed(backend, 3);  // seed 3 jawaban
    await app.goto("/settings");  // buka Pengaturan
    const section = app.getByRole("region", { name: "Jawaban formulir tersimpan" });  // wilayah daftar jawaban
    const toggle = (text: string) => section.locator("button[aria-expanded]").filter({ hasText: text });  // helper: tombol item menurut teks
    await toggle("What are your salary expectations?").click();  // buka item gaji
    await section.getByRole("button", { name: "Ubah jawaban: What are your salary expectations?" }).click();  // klik Ubah
    await section.getByRole("button", { name: "Simpan", exact: true }).click();  // klik Simpan
    await expect(toggle("What are your salary expectations?")).toBeFocused();  // fokus kembali ke item itu

    await section.getByRole("button", { name: "Hapus jawaban: What are your salary expectations?" }).click();  // klik Hapus
    await section.getByRole("button", { name: "Ya, hapus" }).click();  // konfirmasi Ya hapus
    await expect(toggle("What are your salary expectations?")).toHaveCount(0);  // item terhapus
    await expect(toggle("Berapa ekspektasi gaji bulanan Anda?")).toBeFocused();  // fokus pindah ke item berikutnya
  });

  test("sedikit jawaban: tanpa kolom cari dan tanpa Tampilkan semua", async ({ app, backend }) => {  // kasus: sedikit jawaban tanpa kolom cari
    seed(backend, 3);  // seed 3 jawaban
    await app.goto("/settings");  // buka Pengaturan
    const section = app.getByRole("region", { name: "Jawaban formulir tersimpan" });  // wilayah daftar
    await expect(section.getByText("3 jawaban tersimpan")).toBeVisible();  // 3 jawaban tersimpan
    await expect(section.getByRole("searchbox")).toHaveCount(0);  // tidak ada kolom cari
    await expect(section.getByRole("button", { name: /Tampilkan semua/ })).toHaveCount(0);  // tidak ada Tampilkan semua
  });
});
