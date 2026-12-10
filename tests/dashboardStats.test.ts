// Menguji src/lib/dashboardStats.ts (hitungan lamaran Beranda, aktivitas terbaru, kolom papan, aturan "terkirim") dan statusLabels.ts, plus teks dashboard.tsx, applications.tsx, Edge Function.
// Jenis: unit + pembaca teks lintas repo. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk query agregasi (count per status) + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { applicationSentNote, groupByStatus, isApplicationSent, recentActivity, relativeTime, summarizeApplications, NOT_SENT_NOTE, STATUS_LABEL, APPLICATION_STATUS_VALUES, type DashApplication } from "../src/lib/dashboardStats.ts";  // fungsi ringkasan, kelompok, dan aturan terkirim
import { APPLICATION_STATUS_LABEL } from "../src/lib/statusLabels.ts";  // label status lamaran

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

const row = (status: string, over: Partial<DashApplication> = {}): DashApplication => ({  // helper: satu baris lamaran Beranda
  id: `id-${status}-${Math.random()}`,  // id acak
  status,
  created_at: "2026-11-10T00:00:00.000Z",  // dibuat 10 November
  submitted_at: null,  // belum dikirim
  jobs: { title: "Staf Administrasi", company: "PT Maju Jaya" },  // lowongan tertanam
  ...over,
});

// Tanpa data: semua angka 0 dan tidak ada aktivitas.
test("tanpa data: semua angka 0 dan tidak ada aktivitas (tidak ada angka contoh)", () => {
  assert.deepEqual(summarizeApplications([]), { total: 0, drafts: 0, ready: 0, sent: 0, followUp: 0, responded: 0 });  // daftar kosong
  assert.deepEqual(summarizeApplications(null), { total: 0, drafts: 0, ready: 0, sent: 0, followUp: 0, responded: 0 });  // null
  assert.deepEqual(summarizeApplications(undefined), { total: 0, drafts: 0, ready: 0, sent: 0, followUp: 0, responded: 0 });  // undefined
  assert.deepEqual(recentActivity([]), []);  // aktivitas kosong
  assert.deepEqual(recentActivity(null), []);  // aktivitas null kosong
});

// Hitungan per status: draf dan siap dihitung terpisah; submitted, follow_up, responded masuk terkirim.
test("hitungan per status: draf dan siap dihitung terpisah; submitted, follow_up, responded = terkirim", () => {
  const s = summarizeApplications([  // tujuh lamaran
    row("draft"), row("draft"), row("ready"),
    row("submitted"), row("submitted"),
    row("follow_up"),
    row("responded"),
  ]);
  assert.deepEqual(s, { total: 7, drafts: 2, ready: 1, sent: 4, followUp: 1, responded: 1 });  // hasil hitungan
});

// Lamaran Saya memakai hitungan Beranda: kartu Terkirim sama dengan summarizeApplications.
test("Lamaran Saya memakai hitungan Beranda: kartu Terkirim = summarizeApplications().sent, bukan hanya kolom Terkirim", () => {
  const src = readFileSync(new URL("../src/routes/applications.tsx", import.meta.url), "utf8");  // baca source halaman
  assert.match(src, /const stats = summarizeApplications\(applications\)/);  // memakai fungsi ringkasan
  // REQ-049: kotak statistik diganti satu baris ringkasan di bawah judul; angkanya tetap stats.sent.
  assert.match(src, /\{stats\.sent\} terkirim<\/span>/);  // baris ringkasan terkirim
  assert.doesNotMatch(src, /stats\.submitted/);  // tanpa penghitung lama
  // Arti yang sama: follow_up dan responded ikut terkirim, closed hanya bila pernah dikirim.
  const s = summarizeApplications([  // arti sama: follow_up dan responded terkirim
    row("submitted"), row("follow_up"), row("responded"),
    row("closed"), row("closed", { submitted_at: "2026-11-24T00:00:00.000Z" }),
  ]);
  assert.equal(s.sent, 4);  // empat terkirim
});

// Closed dihitung terkirim hanya bila pernah dikirim (submitted_at ada).
test("closed dihitung terkirim hanya bila pernah dikirim (submitted_at ada)", () => {
  const s = summarizeApplications([row("closed"), row("closed", { submitted_at: "2026-11-11T00:00:00.000Z" })]);  // dua closed
  assert.equal(s.total, 2);  // total dua
  assert.equal(s.sent, 1);  // terkirim satu
});

// Baris dengan status tidak dikenal atau rusak diabaikan, bukan dihitung.
test("baris dengan status tidak dikenal atau rusak diabaikan, bukan dihitung", () => {
  const s = summarizeApplications([row("ATS Lolos"), row("Callback"), row(""), { id: "x" }, null as any, row("draft")]);  // campuran
  assert.deepEqual(s, { total: 1, drafts: 1, ready: 0, sent: 0, followUp: 0, responded: 0 });  // hanya satu draf valid
});

// Tidak ada penghitung Lolos ATS atau Callback: sistem tidak bisa mengetahuinya.
test("tidak ada penghitung Lolos ATS atau Callback: sistem tidak bisa mengetahuinya", () => {
  const s = summarizeApplications([row("submitted")]);  // satu lamaran
  assert.deepEqual(Object.keys(s).sort(), ["drafts", "followUp", "ready", "responded", "sent", "total"]);  // kunci ringkasan persis
  assert.equal(Object.values(STATUS_LABEL).some((l) => /ATS|callback/i.test(l)), false);  // label tidak memuat ATS atau callback
});

// Aktivitas terbaru: urut waktu kirim atau buat, maksimal 6, judul cadangan bila lowongan hilang.
test("aktivitas terbaru: urut waktu kirim atau buat, maksimal 6, judul cadangan bila lowongan hilang", () => {
  const rows = [  // data campuran
    row("draft", { id: "a", created_at: "2026-11-01T00:00:00.000Z" }),
    row("submitted", { id: "b", created_at: "2026-11-02T00:00:00.000Z", submitted_at: "2026-11-15T00:00:00.000Z" }),
    row("ready", { id: "c", created_at: "2026-11-12T00:00:00.000Z", jobs: null }),
    ...Array.from({ length: 6 }, (_, i) => row("draft", { id: `old-${i}`, created_at: `2026-10-0${i + 1}T00:00:00.000Z` })),
  ];
  const act = recentActivity(rows, 6);  // ambil 6
  assert.equal(act.length, 6);  // enam item
  assert.deepEqual(act.slice(0, 3).map((a) => a.id), ["b", "c", "a"]);  // urutan b, c, a
  assert.equal(act[0].label, "Terkirim");  // label Terkirim
  assert.equal(act[1].title, "Lowongan tidak tersedia");  // judul cadangan
  assert.equal(act[1].company, "");  // perusahaan kosong
});

// Waktu relatif dalam bahasa Indonesia.
test("waktu relatif", () => {
  const now = new Date("2026-11-18T12:00:00.000Z");  // waktu patokan
  assert.equal(relativeTime("2026-11-18T11:59:30.000Z", now), "baru saja");  // baru saja
  assert.equal(relativeTime("2026-11-18T11:15:00.000Z", now), "45 mnt lalu");  // menit
  assert.equal(relativeTime("2026-11-18T09:00:00.000Z", now), "3 jam lalu");  // jam
  assert.equal(relativeTime("2026-11-15T12:00:00.000Z", now), "3 hari lalu");  // hari
  assert.equal(relativeTime(undefined, now), "");  // kosong
  assert.equal(relativeTime("bukan tanggal", now), "");  // bukan tanggal
});

// ---- Beranda membaca tabel yang benar-benar diisi, tanpa contoh palsu ----
// ---- Dashboard membaca tabel yang benar-benar diisi, tanpa contoh palsu ----

// Beranda membaca ai_applications (join dengan jobs), bukan tabel lain.
test("Dashboard membaca ai_applications (bergabung dengan jobs), bukan tabel applications yang tidak pernah diisi", () => {
  const page = read("../src/routes/dashboard.tsx");  // baca source Beranda
  assert.match(page, /\.from\("ai_applications"\)/);  // tabel ai_applications
  assert.match(page, /jobs\(title, company\)/);  // join dengan jobs
  assert.doesNotMatch(page, /from\("applications"\)/);  // tanpa tabel lama
  assert.doesNotMatch(page, /applied_at/);  // tanpa kolom lama
  // kolom yang dibaca ada di schema.sql
  const sql = read("../../database/schema.sql");  // baca schema
  const table = /create table if not exists public\.ai_applications \(([\s\S]*?)\n\);/.exec(sql)![1];  // DDL tabel
  for (const col of ["status", "submitted_at", "created_at", "user_id"]) assert.match(table, new RegExp(`\\n\\s{2}${col}\\s`), col);  // kolom yang dibaca ada di schema
});

// Beranda: data contoh hanya di mode demo; tanpa cadangan contoh untuk pengguna sungguhan.
test("Dashboard: data contoh hanya di mode demo; tanpa cadangan contoh untuk akun nyata dan tanpa Lolos ATS", () => {
  const page = read("../src/routes/dashboard.tsx");  // baca source Beranda
  assert.doesNotMatch(page, /\|\| mockProfileData/);  // tanpa cadangan profil contoh
  assert.doesNotMatch(page, /\|\| mockSubscription/);  // tanpa cadangan langganan contoh
  assert.doesNotMatch(page, /\? apps : mock/);  // tanpa cadangan lamaran contoh
  assert.doesNotMatch(page, /Lolos ATS/);  // tanpa Lolos ATS
  assert.doesNotMatch(page, /Callback/);  // tanpa Callback
  // contoh dipakai hanya di dalam cabang isMockMode()
  const mockBranch = /if \(isMockMode\(\)\) \{[\s\S]*?return;\s*\}/.exec(page);  // cabang mode demo
  assert.ok(mockBranch);  // ada
  assert.match(mockBranch![0], /mockAIApplications/);  // contoh dipakai di cabang demo
  assert.equal((page.match(/mockAIApplications/g) ?? []).length, 2); // impor + cabang demo
  assert.match(page, /Mode demo: data contoh/);  // teks mode demo
  // keadaan kosong dan galat yang jujur
  assert.match(page, /Belum ada lamaran, jadi semua angka masih 0/);  // keadaan kosong jujur
  assert.match(page, /Data lamaran belum bisa dimuat/);  // galat jujur
});

// Beranda: kuota dari get_quota_status, bukan kolom langsung.
test("Dashboard: kuota dari get_quota_status (tidak membaca kolom monthly_quota/used_quota langsung); tanpa lencana paket, tanpa LIVE palsu", () => {
  const page = read("../src/routes/dashboard.tsx");  // baca source Beranda
  assert.match(page, /supabase\.rpc\("get_quota_status", \{ p_user_id: user\.id \}\)/);  // memanggil RPC kuota
  assert.match(page, /parseQuotaStatus\(q\.data\)/);  // hasil diparse
  // langganan disembunyikan dari UAT: tidak ada lencana Tier/Free/Pro, dan tidak ada penanda LIVE yang tidak berarti apa-apa
  assert.doesNotMatch(page, /TIER_LABEL|Tier \{tier\}|LIVE|subscriptions/);  // tanpa lencana tier
  assert.match(page, /Tahap uji coba/);  // teks tahap uji coba
  // ajakan lengkapi profil memakai aturan onboarding yang sama dengan login
  assert.match(page, /needsOnboarding\(x\)/);  // ajakan profil memakai aturan onboarding
  // ajakan profil kini lewat checklist langkah (onboardingChecklist.ts), tujuan langkah dari step.to
  assert.match(page, /<Link to=\{step\.to\}/);  // checklist memakai tautan langkah
  assert.match(page, /prefers-reduced-motion/);  // hormati reduced motion
  assert.doesNotMatch(page, /text-\[(8|9|10)px\]/);  // tanpa ukuran huruf terlalu kecil
  // Sejak schema.sql disetarakan dengan production (2 Des 2026), kolom kuota ada di subscriptions.
  // Yang dijaga: halaman tidak membaca tabel subscriptions (lihat doesNotMatch di atas), angka kuota
  // hanya lewat RPC. monthly_quota/used_quota di halaman hanya berasal dari data mock.
  assert.doesNotMatch(page, /from\("subscriptions"\)/);  // tidak membaca tabel subscriptions
});

// Alur normal menulis ai_applications (Edge Function); tidak ada kode yang menyentuh tabel lama.
test("alur normal menulis ai_applications (Edge Function) dan tidak ada kode yang menulis tabel applications", () => {
  const fn = read("../supabase/functions/generate-application/index.ts");  // baca source Edge Function
  assert.match(fn, /\.from\("ai_applications"\)\s*\.insert\(/);  // fungsi menulis ai_applications
  // tidak ada kode frontend atau Edge Function yang menyentuh tabel `applications` lama
  assert.doesNotMatch(fn, /from\("applications"\)/);  // tanpa tabel lama
  for (const f of ["../src/services/aiApplicationService.ts", "../src/routes/applications.tsx", "../src/routes/dashboard.tsx"]) {  // berkas frontend yang diperiksa
    assert.doesNotMatch(read(f), /from\("applications"\)/, f);  // tanpa tabel lama
  }
});

// Uji E2E klik 20 November 2026 (temuan 16): Beranda menulis "Draf 2" padahal papan Lamaran Saya punya 1 Draf dan 1 Siap dikirim.
// Satu draf dan satu siap dikirim = Draf 1 dan Siap 1, sama dengan kolom papan.
test("temuan 16: satu draf dan satu siap dikirim = Draf 1 dan Siap 1, sama seperti kolom papan", () => {
  const rows = [row("draft"), row("ready")];  // dua lamaran
  const s = summarizeApplications(rows);  // hitung
  assert.equal(s.drafts, 1);  // draf 1
  assert.equal(s.ready, 1);  // siap 1
  assert.equal(s.total, 2);  // total 2
  const board = groupByStatus(rows);  // kelompok papan
  assert.equal(s.drafts, board.draft.length);  // draf sama
  assert.equal(s.ready, board.ready.length);  // siap sama
});

// groupByStatus: satu kolom per status dengan urutan tetap, baris tidak dikenal dibuang.
test("groupByStatus: satu kolom per status dengan urutan tetap, baris tidak dikenal dibuang, masukan kosong aman", () => {
  const a = row("draft", { id: "a" });  // tiga baris valid
  const b = row("ready", { id: "b" });
  const c = row("draft", { id: "c" });
  const g = groupByStatus([a, b, c, row("ATS Lolos"), { id: "x" }, null as any]);
  assert.deepEqual(Object.keys(g), [...APPLICATION_STATUS_VALUES]);  // urutan kolom tetap
  assert.deepEqual(g.draft.map((r) => r.id), ["a", "c"]);  // draf berisi a dan c
  assert.deepEqual(g.ready.map((r) => r.id), ["b"]);  // siap berisi b
  assert.equal(g.submitted.length + g.follow_up.length + g.responded.length + g.closed.length, 0);  // kolom lain kosong
  assert.deepEqual(Object.values(groupByStatus(null)).map((x) => x.length), [0, 0, 0, 0, 0, 0]);  // null: semua kolom kosong
  assert.deepEqual(Object.values(groupByStatus(undefined)).map((x) => x.length), [0, 0, 0, 0, 0, 0]);  // undefined: sama
});

// Hitungan tiap status sama dengan kolom papan, juga untuk status lanjutan.
test("setiap status punya hitungan yang sama dengan kolom papan, juga untuk campuran status", () => {
  const rows = ["draft", "draft", "draft", "ready", "ready", "submitted", "follow_up", "responded", "closed"].map((s) => row(s));  // baris campuran
  const board = groupByStatus(rows);  // kelompok papan
  const s = summarizeApplications(rows);  // ringkasan
  assert.equal(s.total, rows.length);  // total sama
  assert.equal(s.drafts, board.draft.length);  // draf sama
  assert.equal(s.ready, board.ready.length);  // siap sama
  assert.equal(s.followUp, board.follow_up.length);  // follow_up sama
  assert.equal(s.responded, board.responded.length);  // responded sama
});

// Label status di Beranda sama dengan label kolom papan Lamaran Saya.
test("label status di Beranda sama dengan label kolom papan Lamaran Saya", () => {
  for (const status of APPLICATION_STATUS_VALUES) {  // tiap status
    if (status === "follow_up" || status === "responded") continue; // Beranda memakai kata lebih pendek untuk dua status ini
    assert.equal(STATUS_LABEL[status], APPLICATION_STATUS_LABEL[status], status);  // label sama
  }
  assert.equal(STATUS_LABEL.ready, "Siap dikirim");  // label siap dikirim
});

// Papan Lamaran Saya dan Beranda memakai fungsi pengelompokan yang sama.
test("papan Lamaran Saya dan Beranda memakai fungsi pengelompokan yang sama", () => {
  const board = read("../src/routes/applications.tsx");  // baca source papan
  assert.match(board, /import \{[^}]*\bgroupByStatus\b[^}]*\bsummarizeApplications\b[^}]*\} from "@\/lib\/dashboardStats"/);  // impor fungsi bersama
  assert.match(board, /groupedApps[^=]*= groupByStatus\(applications\)/);  // papan memakai groupByStatus
  const page = read("../src/routes/dashboard.tsx");  // baca source Beranda
  assert.match(page, /summarizeApplications\(applications\)/);  // Beranda memakai ringkasan
  assert.match(page, /ready=\{stats\.ready\}/);  // Beranda meneruskan hitungan siap
  assert.match(page, /lamaran belum terkirim di kolom Siap dikirim/);  // teks kolom Siap dikirim
  // Angka ini menghitung lamaran (kolom papan), bukan persetujuan Menunggu: labelnya harus menyebut kolomnya.
  assert.doesNotMatch(page, /\{ready\} lamaran siap dikirim/);  // tanpa teks lama
});

// Uji E2E 24 November 2026: penghitung "3 terkirim" tidak sejalan dengan kolom Terkirim dan lencana baris.
// Satu aturan (isApplicationSent) sekarang dipakai penghitung, kartu, baris daftar, dan jendela detail.
// waktu patokan 24 November 2026
const NOW = new Date("2026-11-24T12:00:00.000Z");

// isApplicationSent: hanya status terkirim yang dihitung; draf dan siap tidak, walau submitted_at ada.
test("isApplicationSent: hanya status terkirim yang dihitung; draf dan siap dikirim tidak, walau submitted_at tersisa", () => {
  for (const status of ["submitted", "follow_up", "responded"]) assert.equal(isApplicationSent({ status, submitted_at: null }), true, status);  // status terkirim
  for (const status of ["draft", "ready"]) {  // draf dan siap tidak terkirim
    assert.equal(isApplicationSent({ status, submitted_at: null }), false, status);  // tanpa waktu kirim
    // baris produksi: draf yang pernah dikirim lalu dipindah balik masih membawa submitted_at
    assert.equal(isApplicationSent({ status, submitted_at: "2026-11-21T06:11:52.674Z" }), false, `${status} dengan submitted_at tersisa`);  // draf yang pernah dikirim lalu dipindah balik
  }
  assert.equal(isApplicationSent({ status: "closed", submitted_at: null }), false);  // closed tanpa waktu kirim
  assert.equal(isApplicationSent({ status: "closed", submitted_at: "   " }), false);  // closed spasi
  assert.equal(isApplicationSent({ status: "closed", submitted_at: "2026-11-11T00:00:00.000Z" }), true);  // closed dengan waktu kirim
  for (const bad of [null, undefined, {}, { status: "ATS Lolos" }, { status: "approved" }, { status: "" }]) assert.equal(isApplicationSent(bad as any), false);  // baris rusak
});

// Penghitung terkirim = jumlah baris yang lolos isApplicationSent.
test("penghitung terkirim = jumlah baris yang lolos isApplicationSent, apa pun campuran statusnya", () => {
  const rows = [  // baris campuran
    row("draft", { submitted_at: "2026-11-21T06:11:52.674Z" }), row("draft"), row("ready"), row("ready"),
    row("submitted", { submitted_at: "2026-11-23T10:46:57.543Z" }), row("submitted", { submitted_at: null }),
    row("follow_up"), row("responded"), row("closed"), row("closed", { submitted_at: "2026-11-11T00:00:00.000Z" }),
  ];
  const s = summarizeApplications(rows);  // ringkasan
  assert.equal(s.sent, rows.filter((r) => isApplicationSent(r)).length);  // sama dengan filter
  assert.equal(s.sent, 5);  // lima terkirim
  // tiga yang berstatus submitted/ready/draft tidak bisa "terkirim" hanya karena submitted_at ada
  assert.equal(summarizeApplications([row("draft", { submitted_at: "2026-11-21T06:11:52.674Z" })]).sent, 0);  // draf tidak terkirim hanya karena waktu kirim ada
});

// Teks kartu: terkirim memakai N hari lalu; belum terkirim memakai teks lain.
test("teks kartu: terkirim -> 'Terkirim N hari lalu'; belum terkirim -> 'Belum dikirim'; tidak pernah 'Belum dikirim' untuk baris terkirim", () => {
  assert.equal(applicationSentNote({ status: "submitted", submitted_at: "2026-11-24T08:12:13.712Z" }, NOW), "Terkirim hari ini");  // submitted dengan waktu
  assert.equal(applicationSentNote({ status: "submitted", submitted_at: "2026-11-23T10:46:57.543Z" }, NOW), "Terkirim 1 hari lalu");  // dengan waktu lain
  assert.equal(applicationSentNote({ status: "follow_up", submitted_at: "2026-11-14T10:00:00.000Z" }, NOW), "Terkirim 10 hari lalu");  // follow_up
  // status Terkirim tanpa submitted_at (diubah lewat SQL atau kode lama): tetap terkirim, hanya waktunya tidak ada
  assert.equal(applicationSentNote({ status: "submitted", submitted_at: null }, NOW), "Terkirim (waktu tidak tercatat)");  // submitted tanpa waktu kirim
  assert.equal(applicationSentNote({ status: "submitted", submitted_at: "bukan tanggal" }, NOW), "Terkirim (waktu tidak tercatat)");  // waktu rusak
  assert.equal(applicationSentNote({ status: "ready", submitted_at: null }, NOW), NOT_SENT_NOTE);  // ready
  assert.equal(applicationSentNote({ status: "draft", submitted_at: "2026-11-21T06:11:52.674Z" }, NOW), NOT_SENT_NOTE, "submitted_at tersisa di draf tidak membuatnya tampak terkirim");  // draf
  assert.equal(applicationSentNote({ status: "closed", submitted_at: null }, NOW), NOT_SENT_NOTE);  // closed
  assert.equal(applicationSentNote({ status: "submitted", submitted_at: "2026-11-25T00:00:00.000Z" }, NOW), "Terkirim hari ini", "jam perangkat mundur tidak menghasilkan angka negatif");  // hari ini
});

// Lamaran Saya: kartu, baris daftar, dan jendela detail memakai aturan teks yang sama.
test("Lamaran Saya: kartu, baris daftar, dan jendela detail memakai aturan terkirim yang sama dengan penghitung", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  assert.match(src, /import \{[^}]*\bapplicationSentNote\b[^}]*\bisApplicationSent\b[^}]*\} from "@\/lib\/dashboardStats"/);  // impor fungsi
  assert.equal(src.split("applicationSentNote(app)").length - 1, 2, "kartu papan dan baris daftar");  // dipakai dua tempat
  // tidak lagi menurunkan "terkirim" dari submitted_at saja
  assert.doesNotMatch(src, /app\.submitted_at \?/);  // tidak menurunkan terkirim dari submitted_at saja
  assert.doesNotMatch(src, /\{app\.submitted_at && \(/);  // tanpa kondisi lama
  assert.doesNotMatch(src, /daysAgo/);  // tanpa hitungan hari lama
  assert.match(src, /isApplicationSent\(selectedApp\) && selectedApp\.submitted_at/);  // detail memakai aturan
  assert.match(src, /const stats = summarizeApplications\(applications\)/);  // hitungan sama dengan Beranda
  // REQ-049: kotak statistik diganti satu baris ringkasan di bawah judul; angkanya tetap stats.sent.
  assert.match(src, /\{stats\.sent\} terkirim<\/span>/);  // baris ringkasan terkirim
});
