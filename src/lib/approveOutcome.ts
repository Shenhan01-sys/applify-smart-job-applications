/*
 * BERKAS: src/lib/approveOutcome.ts
 *
 * PERAN
 * Menentukan KALIMAT PENJELASAN dan TOAST (pesan pop-up singkat) yang dilihat pengguna di sekitar tombol Setujui di
 * halaman /approvals. Penjelasannya bergantung pada "jalur kirim" lowongan: dikerjakan agen di server, dikerjakan
 * ekstensi browser, ekstensi lebih dulu (ATS rawan CAPTCHA), atau tidak diantre sama sekali (lamar manual / lewat
 * email). Semua murni: masukan data baris persetujuan atau jawaban API, keluaran teks. Tidak ada React di sini.
 *
 * POSISI DI ALUR APPLIFY
 * - src/components/ApprovalReviewModal.tsx memanggil afterApproveText() untuk menampilkan "apa yang terjadi kalau kamu
 *   setujui" di modal, lalu approvedToast() dan notQueuedRouteFrom() setelah panggilan POST /approve (lewat
 *   src/services/automationApi.ts) berhasil.
 * - src/components/NotQueuedNotice.tsx memakai NOT_QUEUED_HEADING, NOT_QUEUED_TEXT, NOT_QUEUED_OPEN_LABEL untuk kartu
 *   "Lamar sendiri" / "Dilamar lewat email".
 * - src/services/emailApplyService.ts memakai notQueuedRouteForJob() saat halaman dimuat ulang (jawaban POST /approve
 *   sudah tidak ada).
 * - Tipe NotQueuedRoute juga dipakai src/lib/approvalTabs.ts, src/routes/approvals.tsx, src/components/AgentApplyStatus.tsx.
 * - Meminjam aturan klasifikasi dari src/lib/applyChannel.ts (cermin dari backend/services/apply-channel.ts) dan
 *   src/lib/extensionConsent.ts.
 * - Tes: tests/approveOutcome.test.ts, tests/extensionFirstAts.test.ts, tests/req059PortalTerbuka.test.ts,
 *   tests/applyChannelDispatch.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip pemilihan pesan flash di controller Laravel sesudah sebuah aksi: `return back()->with('status', ...)`, di mana
 * isi pesan dipilih lewat `match`/`switch` dari tipe data. Bedanya, di sini pilihan dilakukan di browser, bukan di server.
 *
 * DAFTAR ISI
 * - ApproveRoute: empat jalur kirim (server_agent, extension, extension_first, other).
 * - SERVER_AGENT_PLATFORMS, EXTENSION_PLATFORMS, EXTENSION_FIRST_PLATFORMS: daftar nama platform per jalur.
 * - approveRouteFor(): memilih jalur dari platform + petunjuk (URL lowongan, apply_channel).
 * - AFTER_APPROVE_TEXT dan afterApproveText(): teks penjelasan per jalur.
 * - NotQueuedRoute, NOT_QUEUED_*: dua jalur yang tidak masuk antrean (manual dan email_direct) beserta teksnya.
 * - *_APPROVED_TOAST, approvedToast(): pesan toast sesudah Setujui.
 * - notQueuedRouteFrom(): membaca jawaban POST /approve.
 * - notQueuedRouteForJob(): sama, tetapi dari data lowongan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa Ashby, Lever, dan SmartRecruiters langsung diarahkan ke ekstensi?"
 *    Situs-situs itu sering menampilkan CAPTCHA ke agen server, jadi lamarannya tidak dicoba lewat server lebih dulu
 *    (REQ-061, lihat EXTENSION_FIRST_REASON di src/lib/applyChannel.ts).
 * 2. "Kenapa jalur ditentukan dari host URL, bukan dari nama platform?"
 *    Baris berlabel `off_portal_caption` juga bisa berhost Ashby/Lever/SmartRecruiters; label saja tidak memberi tahu
 *    hostnya (penjelasan di komentar approveRouteFor).
 * 3. "Kenapa apply_channel bernilai worker tidak dipercaya?"
 *    Karena "worker" adalah nilai bawaan kolom untuk baris persetujuan lama yang masih pending, jadi tidak berarti
 *    lowongan itu memang dikerjakan worker.
 * 4. "Apa arti queued false?"
 *    Persetujuan sah tetapi tidak dimasukkan ke antrean agen atau ekstensi (LinkedIn yang hanya bisa dilamar manual,
 *    atau lowongan yang meminta lamaran lewat email). Toast dan kartu tidak boleh menjanjikan antrean agen.
 */
/**
 * Apa yang terjadi sesudah pengguna menekan Setujui, menurut jalur kirim lowongan (ON-02, catatan 41).
 *
 * Audit onboarding menemukan teks yang tampak bertentangan: modal Persetujuan berkata lamaran "benar-benar dikirim",
 * sedangkan teks ekstensi saat itu berkata "berhenti sebelum kirim". Sejak keputusan produk 30 Nov 2026 kedua jalur sama-sama
 * mengirim sendiri, tetapi pengguna tetap tidak tahu jalur mana yang dipakai lowongannya. Fungsi ini memilih satu
 * penjelasan dari `platform` persetujuan, sama seperti pembagian di lib/applyChannel.ts:
 *   1. ATS publik (Greenhouse, Workable, Breezy, dan sejenisnya): agen server mengisi dan menekan kirim sendiri.
 *   1b. ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters; REQ-061, keputusan Hans 3 Des 2026): ekstensi langsung, tanpa
 *      percobaan agen server lebih dulu.
 *   2. Portal berakun yang didukung ekstensi (JobStreet, Glints, Kalibrr, Dealls): ekstensi di laptop mengisi lalu
 *      menekan kirim sendiri sesudah Setujui. Ekstensi baru berhenti bila situs menampilkan CAPTCHA, ada kolom wajib
 *      yang belum terjawab, perlu login, atau cek kirim gagal; pengguna lalu menekan Kirim Sekarang di panel ekstensi.
 *      Login hanya disebut bersyarat: Dealls dan sesi yang sudah masuk tidak perlu menunggu (OTO-11).
 *   3. Lainnya: penjelasan umum yang tetap benar (lamaran bisa terkirim sungguhan, tidak bisa ditarik).
 */

// Dari src/lib/applyChannel.ts:
// - EXTENSION_FIRST_ATS: daftar ATS (Ashby, Lever, SmartRecruiters) beserta host-nya yang diutamakan ke ekstensi.
// - approvalDispatchTarget(): memetakan hasil klasifikasi lowongan menjadi "manual", "email_direct", "extension", atau "worker".
// - classifyJobChannel(): mengklasifikasi sebuah lowongan (saluran apa, didukung worker atau ekstensi, manual saja atau tidak).
// - isExtensionFirstUrl(): benar bila host URL termasuk daftar ekstensi-dulu.
// - `type JobChannelInput`: tipe masukan data lowongan (impor khusus tipe, hilang saat dikompilasi).
import { EXTENSION_FIRST_ATS, approvalDispatchTarget, classifyJobChannel, isExtensionFirstUrl, type JobChannelInput } from "./applyChannel.ts";
// Dari src/lib/extensionConsent.ts: teks toast untuk kasus "izin ekstensi diperlukan" dan pembaca jawaban API
// consentRequiredFrom() yang memeriksa penanda `extension_consent_required: true`.
import { EXTENSION_CONSENT_REQUIRED_TOAST, consentRequiredFrom } from "./extensionConsent.ts";

/**
 * Empat jalur kirim yang dikenali modal Persetujuan:
 * - "server_agent": agen Playwright di server (worker) mengisi dan mengirim sendiri.
 * - "extension": ekstensi di laptop pengguna mengisi dan mengirim (portal berakun: JobStreet, Glints, Kalibrr, Dealls).
 * - "extension_first": ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters), langsung ke ekstensi tanpa percobaan server.
 * - "other": penjelasan umum yang tetap benar.
 * `type A = "x" | "y"` = tipe union string literal: variabel bertipe ini hanya boleh bernilai salah satu string itu
 * (mirip enum di PHP 8.1).
 */
export type ApproveRoute = "server_agent" | "extension" | "extension_first" | "other";

/**
 * [SERVER_AGENT_PLATFORMS]
 * Tiga himpunan nama platform (huruf kecil) per jalur. `new Set([...])` = struktur data kumpulan unik dengan pengecekan
 * `.has(x)` yang cepat (analog `in_array`, tetapi O(1)).
 * - SERVER_AGENT_PLATFORMS: ATS publik yang dikerjakan agen server. Termasuk "applify-uji" (Portal Uji internal untuk tes).
 * - EXTENSION_PLATFORMS: portal berakun yang dikerjakan ekstensi.
 * - EXTENSION_FIRST_PLATFORMS: diturunkan otomatis dari EXTENSION_FIRST_ATS lewat `.map(...)` (ambil field `platform`),
 *   jadi daftar ini tidak perlu disalin tangan.
 * Kalau diubah: menambah nama platform ke himpunan yang salah membuat modal menjelaskan jalur yang salah (misalnya
 * menjanjikan "agen server" untuk portal yang sebenarnya hanya bisa lewat ekstensi).
 */
// STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/req059PortalTerbuka.test.ts) | E2E BELUM
const SERVER_AGENT_PLATFORMS = new Set(["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "recruitee", "breezy", "teamtailor", "manatal", "applify-uji"]);
// Portal berakun yang butuh login pengguna, jadi dikerjakan di browser asli pengguna lewat ekstensi.
const EXTENSION_PLATFORMS = new Set(["jobstreet", "glints", "kalibrr", "dealls"]);
// `.map((ats) => ats.platform)` mengambil nama platform dari tiap entri EXTENSION_FIRST_ATS ("ashby", "lever",
// "smartrecruiters"), lalu `new Set(...)` mengubahnya menjadi himpunan.
const EXTENSION_FIRST_PLATFORMS = new Set(EXTENSION_FIRST_ATS.map((ats) => ats.platform));

/**
 * [ApproveRouteHints]
 * Petunjuk tambahan untuk approveRouteFor(). Keduanya bertipe `unknown` (tipe "belum diketahui" yang aman: harus
 * diperiksa dulu sebelum dipakai) karena nilainya datang dari baris database/JSON yang tidak dijamin bentuknya.
 * - applyChannel: kolom `apply_channel` baris persetujuan.
 * - jobUrl: URL lowongan.
 * Tanda `?` = properti opsional.
 */
/** Petunjuk tambahan dari baris persetujuan: kanal yang sudah tercatat (apply_channel) dan tautan lowongannya. */
export interface ApproveRouteHints {
  applyChannel?: unknown; // kanal lamaran dari data lowongan
  jobUrl?: unknown; // tautan lowongan
}

/**
 * [approveRouteFor]
 * Memilih jalur kirim untuk teks sesudah Setujui.
 * Parameter: `platform` (label platform baris persetujuan, tipe apa saja), `hints` (opsional, bawaan objek kosong).
 * Nilai kembali: salah satu dari ApproveRoute.
 * Langkah:
 * 1. Rapikan `platform`: bila string, pangkas spasi dan jadikan huruf kecil; selain itu "".
 * 2. Rapikan `jobUrl` dengan cara yang sama.
 * 3. Bila ada URL: jalur "extension_first" ditentukan oleh HOST URL (isExtensionFirstUrl). Bila tidak ada URL: dari label
 *    platform (EXTENSION_FIRST_PLATFORMS). Ini cabang pertama sehingga menang atas yang lain.
 * 4. apply_channel "extension" (nilai yang sudah tercatat): "extension".
 * 5. Platform ada di SERVER_AGENT_PLATFORMS: "server_agent".
 * 6. Platform ada di EXTENSION_PLATFORMS: "extension".
 * 7. Selain itu: "other".
 * Kasus tepi: nilai bukan string tidak menimbulkan galat (dianggap kosong). Label "lever" dengan URL situs perusahaan yang
 * bukan host Lever tidak dianggap extension_first (URL menentukan), jadi jatuh ke "server_agent".
 * Kalau diubah: urutan cabang penting. Memindahkan cabang server_agent ke atas membuat Ashby/Lever berlabel platform
 * dijelaskan sebagai agen server padahal aslinya ke ekstensi (REQ-061).
 */
// STATUS REQ-061: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionFirstAts.test.ts) | E2E BELUM
/**
 * Jalur kirim untuk teks sesudah Setujui. Ashby, Lever, dan SmartRecruiters langsung ke ekstensi: dikenali dari host tautan
 * lowongan bila ada (label `platform` seperti `off_portal_caption` tidak memberi tahu hostnya), selain itu dari labelnya.
 * `apply_channel = "extension"` pada baris persetujuan juga berarti ekstensi (BL-018, REQ-061); nilai "worker" tidak dipercaya
 * karena itu nilai bawaan kolom untuk baris pending lama.
 */
export function approveRouteFor(platform: unknown, hints: ApproveRouteHints = {}): ApproveRoute {
  // `a ? b : c` = operator ternary (if singkat). Di sini: bila platform bertipe string, rapikan; kalau tidak, "".
  const p = typeof platform === "string" ? platform.trim().toLowerCase() : "";
  // Tautan lowongan (di-trim) bila berupa teks.
  const url = typeof hints.jobUrl === "string" ? hints.jobUrl.trim() : "";
  // Ternary di dalam kondisi: bila ada URL, pakai pemeriksaan host URL; bila tidak, pakai pemeriksaan label platform.
  if (url ? isExtensionFirstUrl(url) : EXTENSION_FIRST_PLATFORMS.has(p)) return "extension_first";
  // Nilai "worker" sengaja tidak diperiksa (lihat JSDoc di atas): itu nilai bawaan kolom untuk baris pending lama.
  if (hints.applyChannel === "extension") return "extension";
  // Platform ATS publik: dikerjakan agen server.
  if (SERVER_AGENT_PLATFORMS.has(p)) return "server_agent";
  // Portal berakun: dikerjakan ekstensi.
  if (EXTENSION_PLATFORMS.has(p)) return "extension";
  // Selain itu: "other".
  return "other";
}

/**
 * Kamus jalur -> paragraf penjelasan untuk pengguna ("Setelah kamu setujui, ..."). `Record<ApproveRoute, string>` memaksa
 * semua empat jalur punya teks: TypeScript menolak kompilasi bila ada jalur yang terlewat.
 * Isi teks tiap jalur:
 * - server_agent: agen membuka formulir di server, mengisi, lalu menekan kirim; lamaran benar-benar terkirim dan tidak bisa
 *   ditarik; bila CAPTCHA pernah menahan agen, persetujuan berikutnya lewat ekstensi.
 * - extension: ekstensi di laptop membuka situs, mengisi, mengirim; berhenti bila CAPTCHA/kolom wajib/login.
 * - extension_first: seperti extension, ditambah alasan lewat-server-dilewati dan syarat ekstensi harus terpasang.
 * - other: umum, cukup menyatakan lamaran boleh dikirim dan tidak bisa ditarik.
 * Kalau diubah: teks ini adalah janji produk kepada pengguna; ubah bersama perilaku backend/ekstensi yang sebenarnya.
 */
export const AFTER_APPROVE_TEXT: Record<ApproveRoute, string> = {
  // Teks setelah Setujui untuk jalur agen server.
  server_agent:
    "Setelah kamu setujui, agen Applify membuka formulir lowongan ini di server, mengisinya, lalu menekan kirim. Lamaran benar-benar terkirim ke perusahaan atas namamu dan tidak bisa ditarik. Bila agen butuh jawabanmu, kartunya muncul lagi di halaman ini. Bila situsnya pernah menahan agen dengan CAPTCHA, persetujuan berikutnya dikerjakan Ekstensi Browser Applify di laptopmu.", // kalimat: agen membuka formulir di server lalu mengirim
  // Teks untuk jalur ekstensi.
  extension:
    "Setelah kamu setujui, Ekstensi Browser Applify di laptopmu (Chrome atau Edge) membuka situs ini lalu mengisi formulir dan mengirimnya. Bila situs meminta kamu masuk ke akun pelamar dan kamu belum masuk, ekstensi menunggu sampai kamu masuk. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi.", // kalimat: ekstensi di laptop mengisi dan mengirim
  // Teks untuk jalur ekstensi lebih dulu.
  extension_first:
    "Setelah kamu setujui, Ekstensi Browser Applify di laptopmu (Chrome atau Edge) membuka situs lowongan ini, mengisi formulir, lalu mengirimnya. Situs seperti ini sering menampilkan CAPTCHA ke agen server, jadi lamaran ini tidak dicoba lewat server lebih dulu. Bila CAPTCHA atau kolom wajib yang belum terjawab muncul, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Ekstensi harus terpasang dan tersambung; bila belum, kartunya di halaman Persetujuan menunjukkan langkah berikutnya. Lamaran yang sudah terkirim tidak bisa ditarik.", // kalimat: ekstensi didahulukan
  // Teks untuk jalur lain.
  other:
    "Setujui berarti lamaran ini boleh dikirim ke perusahaan atas namamu, dan lamaran yang sudah terkirim tidak bisa ditarik. Tekan Tolak bila kamu tidak ingin melamar.", // kalimat: Setujui berarti lamaran boleh dikirim atas namamu
};

/**
 * Pembungkus tipis: pilih jalur dengan approveRouteFor() lalu ambil teksnya dari AFTER_APPROVE_TEXT. Dipakai modal
 * Persetujuan (ApprovalReviewModal.tsx) dengan `platform` baris persetujuan dan petunjuk `applyChannel` + URL lowongan.
 */
export function afterApproveText(platform: unknown, hints: ApproveRouteHints = {}): string {
  // Ambil teks sesuai rute hasil approveRouteFor.
  return AFTER_APPROVE_TEXT[approveRouteFor(platform, hints)];
}

/**
 * [NotQueuedRoute]
 * Dua jalur "disetujui tetapi tidak diantre". "manual" = lowongan hanya bisa dilamar sendiri (LinkedIn); "email_direct" =
 * lamaran lewat panel Email di kartu persetujuan (Gmail). Dipakai sebagai kunci untuk NOT_QUEUED_HEADING dan NOT_QUEUED_TEXT.
 */
/**
 * Persetujuan yang sengaja tidak diantre ke agen atau ekstensi (POST /approve menjawab queued false):
 *   - "manual": lowongan hanya bisa dilamar sendiri (LinkedIn), jawaban memuat manual_only true;
 *   - "email_direct": lamaran dikirim lewat panel Email di kartu persetujuan.
 */
export type NotQueuedRoute = "manual" | "email_direct";

/**
 * Empat teks toast sesudah Setujui, dipilih approvedToast():
 * - QUEUED_APPROVED_TOAST: kasus biasa, lamaran masuk antrean agen.
 * - MANUAL_APPROVED_TOAST: lowongan manual, pengguna harus melamar sendiri.
 * - EMAIL_APPROVED_TOAST: pengiriman lewat panel Email.
 * - UNQUEUED_APPROVED_TOAST: jawaban API menyatakan queued false tanpa jalur khusus.
 */
export const QUEUED_APPROVED_TOAST = "Disetujui. Lamaran masuk antrean agen.";
export const MANUAL_APPROVED_TOAST = "Disetujui. Lamar sendiri di situs lowongan."; // toast: lamar sendiri di situs
export const EMAIL_APPROVED_TOAST = "Disetujui. Kirim lewat panel Email."; // toast: kirim lewat panel Email
export const UNQUEUED_APPROVED_TOAST = "Disetujui. Lamaran belum masuk antrean agen."; // toast: belum masuk antrean agen

/**
 * Judul kartu per jalur tanpa antrean (kunci = NotQueuedRoute). Dipakai oleh NotQueuedNotice.tsx.
 */
export const NOT_QUEUED_HEADING: Record<NotQueuedRoute, string> = {
  manual: "Lamar sendiri di situs lowongan", // judul: lamar sendiri
  email_direct: "Dilamar lewat email rekruter", // judul: dilamar lewat email rekruter
};
// Isi penjelasan per jalur tanpa antrean; menegaskan bahwa agen dan ekstensi tidak dipakai, sehingga Applify tidak
// mengirim apa pun sendiri.
export const NOT_QUEUED_TEXT: Record<NotQueuedRoute, string> = {
  // Teks jalur manual.
  manual:
    "Lowongan ini hanya bisa dilamar sendiri di situsnya. Agen dan ekstensi tidak dipakai, jadi Applify tidak mengirim apa pun. Kartu ini pindah ke Riwayat saat masa berlaku persetujuan habis.", // kalimat: hanya bisa dilamar sendiri, Applify tidak mengirim apa pun
  // Teks jalur email langsung.
  email_direct:
    "Lowongan ini meminta lamaran lewat email rekruter. Agen dan ekstensi tidak dipakai. Kirim lewat panel Email di bawah, lalu kartu ini pindah ke Riwayat setelah emailnya terkirim.", // kalimat: kirim lewat panel Email
};
// Label tombol tautan ke situs lowongan pada kartu tanpa antrean.
export const NOT_QUEUED_OPEN_LABEL = "Buka lowongan";

/**
 * [notQueuedRouteFrom]
 * Membaca jawaban POST /approve dan menyimpulkan apakah lamaran sengaja tidak diantre.
 * Parameter: `approveResponse` (isi JSON jawaban API, tipe tidak dijamin).
 * Nilai kembali: "manual", "email_direct", atau null (null = diantre seperti biasa atau jawabannya tidak dikenal).
 * Langkah:
 * 1. Bukan objek (atau null): null. Di JavaScript `typeof null === "object"`, makanya null diperiksa terpisah.
 * 2. Cast ke bentuk `{ apply_channel?, manual_only? }`. `as` hanya memberi tahu kompiler bentuk yang diharapkan;
 *    tidak ada pemeriksaan saat berjalan, makanya tiap field dibandingkan eksplisit di bawah.
 * 3. `manual_only === true` atau `apply_channel === "manual"`: "manual".
 * 4. `apply_channel === "email_direct"`: "email_direct".
 * 5. Selain itu: null.
 * Kalau diubah: bila nama field jawaban backend berubah dan fungsi ini tidak disesuaikan, kartu "Lamar sendiri" tidak
 * muncul dan pengguna keliru mengira lamaran sedang diantre.
 */
/** Jalur tanpa antrean menurut jawaban POST /approve; null bila lamaran diantre atau jawabannya tidak dikenal. */
export function notQueuedRouteFrom(approveResponse: unknown): NotQueuedRoute | null {
  // Bukan objek: tidak ada jalur.
  if (typeof approveResponse !== "object" || approveResponse === null) return null;
  // Anggap sebagai bentuk respons approve.
  const r = approveResponse as { apply_channel?: unknown; manual_only?: unknown };
  // manual_only true atau apply_channel "manual": jalur manual.
  if (r.manual_only === true || r.apply_channel === "manual") return "manual";
  // apply_channel "email_direct": jalur email langsung.
  if (r.apply_channel === "email_direct") return "email_direct";
  // Selain itu null (diantrekan ke agen).
  return null;
}

/**
 * [approvedToast]
 * Memilih teks toast sesudah Setujui berhasil.
 * Urutan keputusan:
 * 1. Backend menandai izin ekstensi dibutuhkan (extension_consent_required true): toast "izinkan ekstensi".
 * 2. Jalur tanpa antrean "manual" atau "email_direct": toast khususnya.
 * 3. Selain itu baca `queued`: bila persis `false` -> UNQUEUED_APPROVED_TOAST; bila true atau tidak ada -> QUEUED_APPROVED_TOAST.
 * Kasus tepi: jawaban bukan objek tidak menimbulkan galat; hasilnya toast antrean biasa (queued dianggap undefined).
 */
/** Teks toast sesudah Setujui: hanya menyebut antrean agen bila lamaran memang masuk antrean. */
export function approvedToast(approveResponse: unknown): string {
  // Ekstensi butuh izin situs dulu: toast izin.
  if (consentRequiredFrom(approveResponse)) return EXTENSION_CONSENT_REQUIRED_TOAST;
  // Jalur yang tidak diantrekan (manual atau email), bila ada.
  const route = notQueuedRouteFrom(approveResponse);
  // Manual: toast lamar sendiri.
  if (route === "manual") return MANUAL_APPROVED_TOAST;
  // Email: toast panel Email.
  if (route === "email_direct") return EMAIL_APPROVED_TOAST;
  // Nilai `queued` dari respons (undefined bila tidak ada).
  const queued = typeof approveResponse === "object" && approveResponse !== null ? (approveResponse as { queued?: unknown }).queued : undefined;
  // Persis false: toast belum masuk antrean; selain itu toast masuk antrean.
  return queued === false ? UNQUEUED_APPROVED_TOAST : QUEUED_APPROVED_TOAST;
}

/**
 * [notQueuedRouteForJob]
 * Menentukan jalur tanpa antrean dari DATA LOWONGAN (bukan dari jawaban API). Dipakai saat halaman dimuat ulang.
 * Parameter: `job` bertipe JobChannelInput (platform, URL, email lamaran, deskripsi, dan seterusnya).
 * Nilai kembali: "manual", "email_direct", atau null.
 * Langkah: classifyJobChannel(job) menghasilkan klasifikasi; approvalDispatchTarget() menerjemahkannya menjadi target
 * ("manual" / "email_direct" / "extension" / "worker"); hanya dua target pertama yang dikembalikan.
 * Kalau diubah: harus tetap sejajar dengan approvalDispatchTarget di backend/services/apply-channel.ts supaya UI dan
 * server sepakat apakah lamaran diantre.
 */
/**
 * Jalur tanpa antrean untuk lowongan yang sudah disetujui, dibaca dari data lowongan (sama dengan pembagian
 * approvalDispatchTarget di backend/services/apply-channel.ts: manualOnly dulu, lalu email langsung). Dipakai saat halaman
 * dimuat ulang, ketika jawaban POST /approve sudah tidak ada.
 */
export function notQueuedRouteForJob(job: JobChannelInput): NotQueuedRoute | null {
  // Tentukan tujuan pengiriman dari klasifikasi kanal lowongan.
  const target = approvalDispatchTarget(classifyJobChannel(job));
  // Hanya manual atau email_direct yang tidak diantrekan; selain itu null.
  return target === "manual" || target === "email_direct" ? target : null;
}
