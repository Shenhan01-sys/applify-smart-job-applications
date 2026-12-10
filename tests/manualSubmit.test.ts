// APA YANG DIUJI: jalan keluar "kirim sendiri" saat agen tidak bisa mengirim lamaran (src/lib/manualSubmit.ts), beserta cara log lama dibaca dan dijelaskan.
// Kenapa penting: pengguna harus tahu dengan jujur apakah lamarannya sudah terkirim, dan siapa yang mengirimnya.
// Jenis: unit test, ditambah tes pembaca teks yang memeriksa source layar. Jalankan: node --test tests/manualSubmit.test.ts
// node:test adalah alat tes bawaan Node: test("nama", fungsi) mendaftarkan satu tes. assert.equal membandingkan satu nilai, assert.deepEqual membandingkan isi objek atau daftar.
// Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit atau Pest, dengan assertSame dan assertEquals.
// Membaca berkas, dipakai untuk memeriksa source layar sebagai teks.
import { readFileSync } from "node:fs";
// Fungsi pendaftar tes.
import { test } from "node:test";
// Fungsi pemeriksaan versi ketat.
import assert from "node:assert/strict";
// Seluruh isi modul, untuk memeriksa daftar teks yang diekspor.
import * as manual from "../src/lib/manualSubmit.ts";
// Bagian modul yang diuji satu per satu.
import {
  // Kalimat penjelasan saat situs belum didukung.
  MANUAL_NOT_ALLOWED_TEXT,
  // Perapi surat lamaran.
  cleanCoverLetter,
  // Penyalin teks ke papan klip.
  copyText,
  // Penyusun daftar isian yang bisa disalin.
  copyableFields,
  // Penentu apakah lamaran dikirim sendiri oleh pengguna.
  isManualSent,
  // Pembuat baris tampilan sesudah ditandai terkirim.
  manualSentRow,
  // Penentu apakah panel kirim sendiri perlu tampil.
  manualSubmitState,
  // Penyaring alamat lowongan yang aman dibuka.
  safeJobUrl,
} from "../src/lib/manualSubmit.ts";
// Pembaca fakta dari log worker.
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
// Teks status yang tampil di layar.
import {
  // Penjelasan untuk lamaran yang dikirim sendiri.
  AGENT_MANUAL_SENT_HINT,
  // Label untuk lamaran yang dikirim sendiri.
  AGENT_MANUAL_SENT_LABEL,
  // Label untuk lamaran yang dikirim agen.
  AGENT_SENT_LABEL,
  // Penentu label status satu tugas.
  describeAgentApply,
  // Penentu label dari hasil log.
  describeLogOutcome,
} from "../src/lib/agentApplyStatus.ts";

// Pembantu: membaca satu berkas source, alamatnya dihitung dari lokasi tes ini.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// Fixture berikut adalah data contoh yang ditulis tangan, jadi tes tidak perlu database sungguhan.
/** Log "ready" dari worker: formulir terisi, tombol kirim tidak ditekan karena situs belum diizinkan. */
// Contoh baris log saat agen berhenti sebelum kirim.
const READY_NOT_ALLOWED = {
  // Lowongan contoh.
  job_id: "job-1",
  // Status: siap, belum terkirim.
  status: "ready",
  // Waktu log.
  created_at: "2026-11-23T14:05:00Z",
  // Rincian yang dicatat worker.
  details: {
    // Persetujuan pengguna yang terkait.
    approval_request_id: "a1",
    // Tugas antrean yang terkait.
    queue_job_id: "q1",
    // Alasan berhenti: situs belum diizinkan.
    submit_blocked: "not_allowed",
    // Dua kolom terisi.
    fields_filled: 2,
    // Daftar kolom yang diisi.
    filled_fields: [
      // Email.
      { label: "Email", kind: "text", value: "u1@contoh.test" },
      // Berkas CV.
      { label: "Resume", kind: "upload", value: "cv-u1.pdf" },
    ],
  },
};

// Log lama yang ditulis POST /api/approvals/:id/mark-sent (backend/services/manual-submit-guard.ts). Tombolnya sudah dihapus dari layar; lognya tetap terbaca.
// Contoh log lama untuk lamaran yang ditandai "sudah saya kirim sendiri".
const MANUAL_LOG = {
  // Lowongan contoh.
  job_id: "job-1",
  // Dihitung berhasil.
  status: "success",
  // Waktu ditandai.
  created_at: "2026-11-23T15:00:00Z",
  // Rinciannya.
  details: {
    // Persetujuan terkait.
    approval_request_id: "a1",
    // Penanda utama: ini kiriman manual, bukan oleh agen.
    manual: true,
    // Alasan.
    reason: "manual_submit",
    // Catatan untuk manusia.
    note: "ditandai terkirim oleh pengguna; dikirim sendiri di situs lowongan",
  },
};

// ---- log manual dibaca dan dijelaskan jujur --------------------------------------------------------

// Menjamin: penanda kiriman manual dan nomor persetujuan terbaca dari log, dan tidak muncul bila log tidak memuatnya.
// Kenapa penting: kalau penanda ini salah, layar bisa mengaku agen mengirim padahal pengguna sendiri.
// Input: log manual, log agen biasa, dan nilai "manual" yang bentuknya salah.
// Harapan: hanya nilai true yang dianggap manual.
test("agentLogFacts: details.manual dan approval_request_id dibaca; kunci tidak ada bila log tidak memuatnya", () => {
  // Baca fakta dari log manual.
  const facts = agentLogFacts(MANUAL_LOG);
  // Arti: lamaran dihitung berhasil.
  assert.equal(facts.log_status, "success");
  // Arti: dikenali sebagai kiriman pengguna sendiri.
  assert.equal(facts.manual, true);
  // Arti: tetap tertaut ke persetujuan yang benar.
  assert.equal(facts.approval_request_id, "a1");
  // Arti: alasannya ikut terbawa.
  assert.equal(facts.reason, "manual_submit");
  // Arti: tidak ada bukti gambar yang dikarang.
  assert.equal(facts.screenshots ?? null, null, "log manual tidak punya tangkapan layar");

  // Log kiriman agen biasa.
  const agent = agentLogFacts({ status: "success", created_at: "2026-11-23T14:05:00Z", details: { fields_filled: 1 } });
  // Arti: tidak diberi penanda manual.
  assert.equal("manual" in agent, false);
  // Arti: tidak ada nomor persetujuan kosong yang ditambahkan.
  assert.equal("approval_request_id" in agent, false);
  // manual hanya benar bila persis true
  // Coba nilai-nilai yang mirip "benar" tetapi bukan true.
  for (const manualValue of ["true", 1, "ya", null, {}]) {
    // Arti: teks "true", angka 1, dan sejenisnya tidak dianggap manual.
    assert.equal("manual" in agentLogFacts({ status: "success", details: { manual: manualValue } }), false, String(manualValue));
  }
  // Arti: nomor persetujuan juga terbaca dari log yang belum terkirim.
  assert.equal(agentLogFacts(READY_NOT_ALLOWED).approval_request_id, "a1");
});

// Menjamin: kiriman manual diberi label sendiri.
// Kenapa penting: pengguna tidak boleh mengira ada halaman konfirmasi yang dilihat agen.
// Input: log manual.
// Harapan: label "dikirim sendiri" dengan penjelasan bahwa agen tidak menekan kirim.
test("describeLogOutcome: success manual diberi label dikirim sendiri tanpa mengaku agen yang mengirim", () => {
  // Baca faktanya.
  const facts = agentLogFacts(MANUAL_LOG);
  // Tentukan tampilannya.
  const v = describeLogOutcome(facts);
  // Arti: memakai label manual.
  assert.equal(v?.label, AGENT_MANUAL_SENT_LABEL);
  // Arti: bunyi labelnya persis seperti yang disepakati.
  assert.equal(v?.label, "Terkirim (dikirim sendiri)");
  // Arti: penjelasannya juga versi manual.
  assert.equal(v?.hint, AGENT_MANUAL_SENT_HINT);
  // Arti: tetap ditampilkan sebagai terkirim.
  assert.equal(v?.tone, "sent");
  // Arti: tidak menyarankan melamar lagi lewat email.
  assert.equal(v?.suggestEmail, false);
  // Arti: tidak memakai kalimat milik kiriman agen.
  assert.doesNotMatch(v?.hint ?? "", /Agen menekan kirim dan halaman konfirmasi/);
  // Arti: terang menyatakan agen tidak mengirim.
  assert.match(v?.hint ?? "", /Agen tidak menekan kirim/);
  // Arti: menjelaskan bahwa status ini berasal dari tanda pengguna.
  assert.match(v?.hint ?? "", /menandai/);
  // tanpa kalimat konfirmasi dan tanpa saran bahwa portal mengirim email konfirmasi seolah agen yang mengirim
  // Arti: tidak mengutip tulisan halaman konfirmasi yang tidak pernah ada.
  assert.doesNotMatch(v?.hint ?? "", /Tulisan di halaman itu/);
});

// Menjamin: kiriman oleh agen tetap berlabel biasa.
// Kenapa penting: aturan manual tidak boleh merembet ke semua kiriman.
// Input: log berhasil tanpa penanda manual.
// Harapan: label terkirim oleh agen.
test("describeLogOutcome: success tanpa manual tetap Terkirim oleh agen", () => {
  // Tentukan tampilan log agen.
  const v = describeLogOutcome({ log_status: "success", confirmation_phrase: "terima kasih" });
  // Arti: label agen.
  assert.equal(v?.label, AGENT_SENT_LABEL);
  // Arti: penjelasan menyebut agen yang menekan kirim.
  assert.match(v?.hint ?? "", /Agen menekan kirim/);
});

// Menjamin: pernyataan pengguna menang atas status tugas agen.
// Kenapa penting: tugas agen yang gagal tidak boleh membuat lamaran yang sudah dikirim pengguna terlihat gagal.
// Input: log manual dengan tugas selesai dan tugas gagal.
// Harapan: keduanya tampil terkirim.
test("describeAgentApply: tugas selesai dengan log manual dan tugas gagal dengan log manual sama-sama Terkirim (dikirim sendiri)", () => {
  // Fakta log manual.
  const facts = agentLogFacts(MANUAL_LOG);
  // Dua status tugas.
  for (const status of ["completed", "failed"]) {
    // Gabungkan fakta dengan status.
    const v = describeAgentApply({ ...facts, status });
    // Arti: labelnya sama untuk keduanya.
    assert.equal(v.label, "Terkirim (dikirim sendiri)", status);
    // Arti: warnanya warna terkirim.
    assert.equal(v.tone, "sent");
  }
});

// Menjamin: baris tampilan diperbarui saat ditandai terkirim tanpa kehilangan riwayat isian.
// Kenapa penting: pengguna masih ingin melihat apa saja yang tadi diisi agen.
// Input: hasil percobaan agen yang berhenti, lalu tanpa percobaan sama sekali.
// Harapan: status menjadi terkirim manual, isian tetap ada.
test("manualSentRow: log manual menggantikan hasil percobaan agen, isian agen tetap ikut", () => {
  // Hasil percobaan agen sebelumnya.
  const previous = {
    // Tugasnya selesai.
    status: "completed",
    // Nomor tugas.
    queue_job_id: "q1",
    // Hasilnya siap, belum terkirim.
    log_status: "ready",
    // Ditahan karena situs belum diizinkan.
    submit_blocked: "not_allowed",
    // Satu kolom terisi.
    filled_fields: [{ label: "Email", kind: "text" as const, value: "u1@contoh.test" }],
    // Waktu log lama.
    logged_at: "2026-11-23T14:05:00Z",
  };
  // Tandai terkirim pada waktu tertentu.
  const row = manualSentRow(previous, "2026-11-23T15:00:00Z");
  // Arti: menjadi berhasil.
  assert.equal(row.log_status, "success");
  // Arti: diberi penanda manual.
  assert.equal(row.manual, true);
  // Arti: alasan penahanan dihapus karena tidak relevan lagi.
  assert.equal(row.submit_blocked, null);
  // Arti: status tugas tidak diubah.
  assert.equal(row.status, "completed");
  // Arti: tetap tertaut ke tugas yang sama.
  assert.equal(row.queue_job_id, "q1");
  // Arti: waktunya diperbarui.
  assert.equal(row.logged_at, "2026-11-23T15:00:00Z");
  // Arti: riwayat isian tidak hilang.
  assert.equal(row.filled_fields?.length, 1);
  // Arti: layar menampilkan label manual.
  assert.equal(describeAgentApply(row).label, AGENT_MANUAL_SENT_LABEL);
  // Arti: panel ajakan kirim sendiri tidak muncul lagi.
  assert.equal(manualSubmitState(row), null, "log manual lama tidak lagi menampilkan panel kirim sendiri");

  // Kasus tanpa riwayat apa pun.
  // tanpa tugas agen sama sekali (tidak pernah dijalankan): tetap terbaca, status tugas diisi completed
  // Tandai terkirim.
  const bare = manualSentRow(undefined, null);
  // Arti: status tugas diisi selesai.
  assert.equal(bare.status, "completed");
  // Arti: tanpa waktu, tidak ada tanggal yang dikarang.
  assert.equal(bare.logged_at, null);
  // Arti: labelnya tetap benar.
  assert.equal(describeAgentApply(bare).label, AGENT_MANUAL_SENT_LABEL);
});

// Menjamin: hanya log berhasil yang bertanda manual yang dihitung.
// Kenapa penting: salah hitung membuat lamaran yang belum terkirim hilang dari daftar yang perlu ditindaklanjuti.
// Input: beberapa kombinasi status dan penanda.
// Harapan: hanya satu yang benar.
test("isManualSent: hanya log success dengan manual true", () => {
  // Arti: log manual diakui.
  assert.equal(isManualSent(agentLogFacts(MANUAL_LOG)), true);
  // Arti: berhasil oleh agen bukan manual.
  assert.equal(isManualSent({ log_status: "success" }), false);
  // Arti: penanda manual saja tidak cukup bila belum berhasil.
  assert.equal(isManualSent({ log_status: "ready", manual: true }), false);
  // Arti: data kosong aman.
  assert.equal(isManualSent(null), false);
  // Arti: data tidak ada juga aman.
  assert.equal(isManualSent(undefined), false);
});

// ---- kapan jalan keluar ditawarkan -----------------------------------------------------------------

// Menjamin: saat situs belum didukung, pengguna diberi jalan keluar lengkap.
// Kenapa penting: tanpa itu lamaran berhenti begitu saja dan pengguna tidak tahu harus apa.
// Input: log siap yang ditahan karena situs belum diizinkan.
// Harapan: panel tampil dengan kalimat yang tepat dan tombol coba lagi.
test("manualSubmitState: ready dengan submit_blocked not_allowed menawarkan buka formulir, salin, dan coba lagi", () => {
  // Tentukan keadaan panel.
  const s = manualSubmitState({ status: "completed", ...agentLogFacts(READY_NOT_ALLOWED) });
  // Arti: jenisnya situs belum diizinkan.
  assert.equal(s?.kind, "not_allowed");
  // Arti: boleh dicoba kirim otomatis lagi.
  assert.equal(s?.canRerun, true);
  // Arti: memakai kalimat resmi.
  assert.equal(s?.text, MANUAL_NOT_ALLOWED_TEXT);
  // Arti: bunyi kalimatnya tidak berubah diam-diam, dan menyatakan belum terkirim.
  assert.equal(
    // Kalimat yang diperiksa.
    MANUAL_NOT_ALLOWED_TEXT,
    // Isinya.
    "Situs lowongan ini belum didukung untuk kirim otomatis, jadi agen berhenti sebelum tombol kirim. Lamaran belum terkirim.",
  );
  // fakta tanpa status tugas (jendela detail Lamaran Saya) juga lolos
  // Arti: jendela detail yang tidak tahu status tugas tetap menampilkan panel.
  assert.equal(manualSubmitState(agentLogFacts(READY_NOT_ALLOWED))?.kind, "not_allowed");
});

// Menjamin: alasan berhenti lain juga memberi panel, tetapi tanpa tombol coba lagi.
// Kenapa penting: mengulang otomatis percuma bila ada kolom wajib yang belum bisa diisi.
// Input: sisa kolom wajib, alasan kosong, dan alasan tidak ada.
// Harapan: panel tampil, tidak bisa diulang, dan menyatakan belum terkirim.
test("manualSubmitState: isian wajib kosong dan ready lain: panel tampil, coba kirim otomatis lagi tidak", () => {
  // Kasus kolom wajib tersisa.
  const remaining = manualSubmitState({ log_status: "ready", submit_blocked: "required_remaining" });
  // Arti: jenisnya dikenali.
  assert.equal(remaining?.kind, "required_remaining");
  // Arti: tidak ditawarkan mengulang.
  assert.equal(remaining?.canRerun, false);
  // Arti: pengguna tahu belum terkirim.
  assert.match(remaining?.text ?? "", /belum terkirim/);
  // Kasus alasan kosong.
  const other = manualSubmitState({ log_status: "ready", submit_blocked: null });
  // Arti: masuk kelompok lain-lain.
  assert.equal(other?.kind, "other");
  // Arti: tidak ditawarkan mengulang.
  assert.equal(other?.canRerun, false);
  // Arti: tetap jujur soal belum terkirim.
  assert.match(other?.text ?? "", /belum terkirim/);
  // Arti: tanpa kolom alasan pun hasilnya sama.
  assert.equal(manualSubmitState({ log_status: "ready" })?.kind, "other");
});

// Menjamin: panel tidak muncul bila sudah ada alur khusus untuk keadaan itu.
// Kenapa penting: dua ajakan sekaligus bisa membuat pengguna mengirim lamaran dua kali.
// Input: ada pertanyaan menunggu, masalah kode keamanan, kiriman sebelumnya belum pasti.
// Harapan: panel tidak tampil.
test("manualSubmitState: alur yang sudah punya komponen sendiri tidak ikut tampil", () => {
  // Dasar log yang biasanya memunculkan panel.
  const ready = { log_status: "ready", submit_blocked: "not_allowed" };
  // pertanyaan untuk dijawab: AgentQuestions
  // Arti: bila ada pertanyaan, pengguna diminta menjawab dulu.
  assert.equal(manualSubmitState({ ...ready, questions: [{ key: "k", label: "Gaji", kind: "text" }] }), null);
  // kode keamanan tidak dimasukkan atau ditolak: AgentSecurityCode
  // Arti: kode yang kedaluwarsa punya tampilannya sendiri.
  assert.equal(manualSubmitState({ ...ready, reason: "code_timeout" }), null);
  // Arti: kode yang ditolak juga.
  assert.equal(manualSubmitState({ ...ready, reason: "code_rejected" }), null);
  // kirim sebelumnya belum terkonfirmasi, klaim kirim: jangan ajak pengguna mengirim ulang atau menandai dari sini
  // Alasan-alasan yang berisiko kirim ganda atau tidak ada yang diisi.
  for (const blocked of ["prior_unverified", "already_claimed", "claim_failed", "nothing_filled"]) {
    // Arti: untuk tiap alasan, panel disembunyikan.
    assert.equal(manualSubmitState({ log_status: "ready", submit_blocked: blocked }), null, blocked);
  }
  // menunggu kode keamanan
  // Batas waktu sepuluh menit dari sekarang.
  const until = new Date(Date.now() + 600_000).toISOString();
  // Arti: selama menunggu kode, panel tidak mengganggu.
  assert.equal(manualSubmitState({ status: "processing", log_status: "awaiting_code", awaiting_until: until }), null);
});

// Menjamin: panel hanya untuk percobaan yang sudah selesai dan memang berhenti sebelum kirim.
// Kenapa penting: kalau agen masih bekerja, pengguna yang ikut mengirim akan membuat lamaran ganda.
// Input: berbagai status log dan status tugas.
// Harapan: semuanya tanpa panel.
test("manualSubmitState: bukan log ready, agen masih bekerja, atau tugas tidak selesai: tidak tampil", () => {
  // incomplete + not_allowed sekarang menawarkan coba lagi (tes di bawah); incomplete lain tetap null.
  // Arti: pengisian yang gagal karena sebab biasa tidak memakai panel ini.
  assert.equal(manualSubmitState({ log_status: "incomplete", reason: "no_fields_filled" }), null);
  // Status log selain siap.
  for (const log_status of ["success", "submit_unverified", "awaiting_code", "skipped", undefined, null]) {
    // Arti: tidak satu pun memunculkan panel.
    assert.equal(manualSubmitState({ log_status, submit_blocked: "not_allowed" }), null, String(log_status));
  }
  // Arti: yang sudah ditandai manual tidak ditawari lagi.
  assert.equal(manualSubmitState({ log_status: "ready", manual: true, submit_blocked: "not_allowed" }), null);
  // Status tugas yang belum selesai dengan baik.
  for (const status of ["pending", "processing", "failed", "skipped"]) {
    // Arti: panel menunggu sampai tugas selesai.
    assert.equal(manualSubmitState({ status, log_status: "ready", submit_blocked: "not_allowed" }), null, status);
  }
  // Arti: data kosong tidak membuat galat.
  assert.equal(manualSubmitState(null), null);
  // Arti: data tidak ada juga.
  assert.equal(manualSubmitState(undefined), null);
  // Arti: objek kosong juga.
  assert.equal(manualSubmitState({}), null);
});

// ---- tautan lowongan, isian, papan klip -------------------------------------------------------------

// Menjamin: hanya alamat web biasa yang boleh dijadikan tautan.
// Kenapa penting: alamat berisi skrip dari data lowongan bisa menyerang pengguna saat diklik.
// Input: alamat sah, alamat berbahaya, dan nilai yang bukan alamat.
// Harapan: yang sah dikembalikan, sisanya ditolak.
test("safeJobUrl: hanya http dan https", () => {
  // Arti: alamat https diterima apa adanya.
  assert.equal(safeJobUrl("https://id.jobstreet.com/job/123"), "https://id.jobstreet.com/job/123");
  // Arti: http diterima dan spasi tepinya dibuang.
  assert.equal(safeJobUrl("  http://contoh.test/lowongan?id=5  "), "http://contoh.test/lowongan?id=5");
  // Daftar masukan buruk: skrip, data, protokol lain, tanpa protokol, kosong, bukan teks.
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://contoh.test/x", "contoh.test/x", "", "   ", null, undefined, 42, {}]) {
    // Arti: semuanya ditolak.
    assert.equal(safeJobUrl(bad), null, String(bad));
  }
  // Arti: alamat yang terlalu panjang juga ditolak.
  assert.equal(safeJobUrl(`https://contoh.test/${"a".repeat(2100)}`), null);
});

// Menjamin: tiap isian agen bisa disalin pengguna sesuai jenisnya.
// Kenapa penting: pengguna mengisi ulang formulir sendiri dengan salinan ini.
// Input: teks, pilihan, berkas, kotak centang, dan dua isian tanpa nilai.
// Harapan: nilai asli untuk yang ada, tanpa tombol salin untuk yang kosong.
test("copyableFields: nilai disalin apa adanya, berkas memakai nama berkas, kotak centang tanpa nilai tidak bisa disalin", () => {
  // Ubah daftar isian menjadi baris tampilan.
  const rows = copyableFields([
    // Isian teks.
    { label: "Email", kind: "text", value: "u1@contoh.test" },
    // Isian pilihan.
    { label: "Negara", kind: "select", value: "Indonesia" },
    // Unggahan berkas.
    { label: "Resume", kind: "upload", value: "cv-u1.pdf" },
    // Kotak centang.
    { label: "Saya setuju", kind: "check" },
    // Teks tanpa nilai.
    { label: "Catatan", kind: "text" },
    // Teks yang hanya spasi.
    { label: "Spasi", kind: "text", value: "   " },
  ]);
  // Arti: tidak ada baris yang hilang.
  assert.equal(rows.length, 6);
  // Arti: yang bisa disalin hanya yang punya nilai nyata.
  assert.deepEqual(rows.map((r) => r.copy), ["u1@contoh.test", "Indonesia", "cv-u1.pdf", null, null, null]);
  // Arti: jenisnya ditulis dalam bahasa Indonesia.
  assert.deepEqual(rows.map((r) => r.kind), ["Teks", "Pilihan", "Berkas", "Kotak centang", "Teks", "Teks"]);
  // Arti: untuk berkas, nama berkasnya yang ditampilkan.
  assert.equal(rows[2].shown, "cv-u1.pdf");
  // Arti: kotak centang tampil sebagai "dicentang".
  assert.equal(rows[3].shown, "dicentang");
  // Arti: nilai yang tidak ada diakui, tidak dikarang.
  assert.equal(rows[4].shown, "tidak dicatat");
  // Arti: tiap baris punya kunci berbeda, yang dibutuhkan React untuk daftar.
  assert.equal(new Set(rows.map((r) => r.key)).size, 6, "kunci unik walau label sama");
  // Arti: dua kolom berlabel sama pun tidak bertabrakan.
  assert.equal(new Set(copyableFields([{ label: "A", kind: "text", value: "1" }, { label: "A", kind: "text", value: "2" }]).map((r) => r.key)).size, 2);
  // Arti: tanpa data hasilnya daftar kosong.
  assert.deepEqual(copyableFields(null), []);
  // Arti: sama untuk data yang tidak ada.
  assert.deepEqual(copyableFields(undefined), []);
  // Arti: bentuk data yang salah tidak membuat layar rusak.
  assert.deepEqual(copyableFields("bukan daftar" as any), []);
});

// Menjamin: surat lamaran dirapikan, atau dianggap tidak ada.
// Kenapa penting: tombol salin tidak boleh menyalin teks kosong.
// Input: surat dengan spasi tepi, dan berbagai nilai kosong.
// Harapan: teks rapi atau null.
test("cleanCoverLetter: teks yang dipangkas, atau null", () => {
  // Arti: spasi tepi dibuang, paragraf tetap.
  assert.equal(cleanCoverLetter("  Yth. Tim Rekrutmen,\n\nSaya melamar.  "), "Yth. Tim Rekrutmen,\n\nSaya melamar.");
  // Arti: kosong dan bukan teks dianggap tidak ada surat.
  for (const bad of ["", "   \n ", null, undefined, 5, {}]) assert.equal(cleanCoverLetter(bad), null, String(bad));
});

// Menjamin: menyalin berhasil bila browser mengizinkan, dan melapor jujur bila tidak.
// Kenapa penting: menampilkan "Tersalin" padahal gagal membuat pengguna menempel teks yang salah.
// Input: papan klip tiruan yang berhasil, tidak ada, dan menolak.
// Harapan: berhasil hanya pada kasus pertama.
test("copyText: berhasil lewat Clipboard API, gagal dengan pesan jujur bila tidak ada atau ditolak", async () => {
  // Menampung teks yang "disalin".
  const written: string[] = [];
  // Mock (tiruan) papan klip, karena Node tidak punya papan klip browser.
  const host = { clipboard: { writeText: async (t: string) => void written.push(t) } };
  // Arti: dilaporkan berhasil. await menunggu proses salin selesai.
  assert.deepEqual(await copyText("halo", host), { ok: true });
  // Arti: teksnya memang sampai ke papan klip.
  assert.deepEqual(written, ["halo"]);

  // Hasil gagal yang diharapkan.
  const unavailable = { ok: false, error: manual.COPY_UNAVAILABLE_TEXT };
  // Arti: browser tanpa papan klip.
  assert.deepEqual(await copyText("halo", {}), unavailable);
  // Arti: papan klip bernilai null.
  assert.deepEqual(await copyText("halo", { clipboard: null }), unavailable);
  // Arti: tidak ada browser sama sekali.
  assert.deepEqual(await copyText("halo", null), unavailable);
  // Arti: sama bila tidak didefinisikan.
  assert.deepEqual(await copyText("halo", undefined), unavailable);
  // Papan klip yang menolak izin dengan melempar galat.
  const denied = { clipboard: { writeText: async () => { throw new Error("NotAllowedError"); } } };
  // Arti: galat ditangkap dan diubah menjadi pesan biasa.
  assert.deepEqual(await copyText("halo", denied), unavailable);
  // Arti: pesannya memberi cara lain, yaitu memilih teks secara manual.
  assert.match(manual.COPY_UNAVAILABLE_TEXT, /Pilih teksnya/);
});

// Menjamin: semua teks untuk pengguna mengikuti gaya tulisan proyek.
// Kenapa penting: nada tulisan harus tenang dan seragam, dan label tombol tidak berubah tanpa disengaja.
// Input: semua teks yang diekspor modul.
// Harapan: tanpa tanda seru dan tanda pisah panjang; label sesuai.
test("teks pengguna: tanpa tanda seru dan tanpa em dash, kalimat wajib dari spesifikasi ada", () => {
  // Kumpulkan semua ekspor modul,
  const texts = Object.entries(manual)
    // ambil yang berupa teks,
    .filter(([, v]) => typeof v === "string")
    // berpasangan dengan namanya.
    .map(([k, v]) => [k, v as string] as const);
  // Arti: pemeriksaan ini memang mencakup banyak teks.
  assert.ok(texts.length >= 15);
  // Periksa satu per satu.
  for (const [name, text] of texts) {
    // Arti: tanpa tanda seru.
    assert.doesNotMatch(text, /!/, name);
    // Arti: tanpa tanda pisah panjang.
    assert.doesNotMatch(text, /—/, name);
  }
  // Arti: label tombol buka formulir.
  assert.equal(manual.OPEN_FORM_LABEL, "Buka formulir lowongan");
  // Arti: judul panel salin.
  assert.equal(manual.COPY_PANEL_LABEL, "Salin isian agen");
  // Arti: label salin surat.
  assert.equal(manual.COPY_LETTER_LABEL, "Salin cover letter");
  // Arti: pesan sesudah menyalin.
  assert.equal(manual.COPIED_TEXT, "Tersalin");
  // Arti: langkah-langkahnya menyuruh membuka formulir.
  assert.match(manual.MANUAL_STEPS_TEXT, /Buka formulirnya/);
  // Arti: tidak lagi menyuruh menandai terkirim.
  assert.doesNotMatch(manual.MANUAL_STEPS_TEXT, /tandai/i);
  // Arti: label tombol coba lagi.
  assert.equal(manual.RERUN_LABEL, "Coba kirim otomatis lagi");
  // Dua teks dari modul status.
  for (const body of [AGENT_MANUAL_SENT_LABEL, AGENT_MANUAL_SENT_HINT]) {
    // Arti: gayanya juga sama.
    assert.doesNotMatch(body, /!|—/);
  }
});

// ---- kabel layar (suite ini tidak punya DOM: membaca teks sumber) -----------------------------------

// Tes berikut membaca source sebagai teks karena suite ini tidak punya DOM untuk menampilkan komponen.
// Perbandingan Laravel (Applify tidak memakai PHP): tampilan seperti ini biasanya diuji dengan Dusk di browser sungguhan.
// Menjamin: panel membuka formulir dengan aman, bisa menyalin, dan bisa dipakai dengan pembaca layar.
// Kenapa penting: tautan tanpa pengaman bisa dikendalikan situs tujuan.
// Input: teks source komponen panel.
// Harapan: pola pengaman dan aksesibilitas ada, akses database tidak ada.
test("kabel: komponen membuka formulir di tab baru dengan rel aman dan menyalin lewat Clipboard API", () => {
  // Baca source komponennya.
  const src = read("../src/components/AgentManualSubmit.tsx");
  // Arti: tab baru tidak bisa mengendalikan halaman Applify.
  assert.match(src, /target="_blank" rel="noopener noreferrer"/);
  // Arti: alamat disaring dulu sebelum dipakai.
  assert.match(src, /safeJobUrl\(jobUrl\)/);
  // Arti: menyalin memakai fungsi yang sudah diuji di atas.
  assert.match(src, /copyText\(text, typeof navigator !== "undefined" \? navigator : null\)/);
  // coba kirim otomatis lagi: endpoint rerun yang sudah ada, hanya bila situs belum diizinkan (canRerun)
  // Arti: tombol coba lagi hanya muncul bila memang bisa diulang.
  assert.match(src, /approvalId && state\.canRerun/);
  // Arti: mengulang memakai jalur yang sudah ada.
  assert.match(src, /await rerunApproval\(approvalId\)/);
  // Arti: kegagalannya dijelaskan kepada pengguna.
  assert.match(src, /describeRerunError\(err\)/);
  // aksesibel: tombol bertipe, ukuran sentuh, status terbaca pembaca layar, galat sebagai alert
  // Arti: tidak ada tombol tanpa jenis, yang bisa tidak sengaja mengirim formulir.
  assert.doesNotMatch(src, /<button(?![^>]*type=)/);
  // Arti: tombol cukup besar untuk disentuh di ponsel.
  assert.match(src, /min-h-11/);
  // Arti: perubahan status dibacakan pembaca layar.
  assert.match(src, /aria-live="polite"/);
  // Arti: galat diumumkan sebagai peringatan.
  assert.match(src, /role="alert"/);
  // Arti: tiap tombol salin punya nama yang menyebut kolomnya.
  assert.match(src, /aria-label=\{copied === f\.key \? `\$\{COPIED_TEXT\}: \$\{f\.label\}` : `Salin isian \$\{f\.label\}`\}/);
  // tidak menulis ke database dari layar
  // Arti: komponen tidak menyentuh database.
  assert.doesNotMatch(src, /supabase/);
  // Arti: tidak ada teks bertanda seru di source.
  assert.doesNotMatch(src, /!\s*["'`][^"'`]*["'`]/);
});

// Menjamin: halaman Persetujuan memasang panel di tempat yang benar.
// Kenapa penting: fungsi yang benar tidak berguna kalau tidak dipasang di layar.
// Input: source halaman Persetujuan dan kartu status agen.
// Harapan: urutan dan data yang dikirim ke panel sesuai.
test("kabel: kartu Persetujuan memasang panel kirim sendiri sesudah pertanyaan agen dan sebelum email", () => {
  // Baca halamannya.
  const page = read("../src/routes/approvals.tsx");
  // Posisi blok pertanyaan agen.
  const questionsAt = page.indexOf("<AgentQuestions");
  // Posisi panel kirim sendiri.
  const manualAt = page.indexOf("<AgentManualSubmit");
  // Posisi panel email.
  const emailAt = page.indexOf("<EmailApplyPanel");
  // Arti: urutan di layar pertanyaan, lalu kirim sendiri, lalu email.
  assert.ok(questionsAt > 0 && manualAt > questionsAt && emailAt > manualAt);
  // kartu agen tampil di tab mana pun selama persetujuannya sudah disetujui (Menunggu atau Riwayat)
  // Arti: panel hanya untuk persetujuan yang disetujui, masih berlaku, dan belum terkirim.
  assert.match(page, /\{approved && !expired && !isSent && \(\s*<AgentManualSubmit/);
  // Arti: panel menerima alamat lowongan.
  assert.match(page, /jobUrl=\{emailData\.jobUrls\[request\.id\]\}/);
  // Arti: dan surat lamarannya.
  assert.match(page, /coverLetter=\{request\.cover_letter \?\? null\}/);
  // Arti: tombol coba lagi tersambung.
  assert.match(page, /onRerun=\{handleAgentRerun\}/);
  // Baca kartu status.
  const card = read("../src/components/AgentApplyStatus.tsx");
  // Arti: kartu tidak mengulang pesan yang sudah disampaikan panel.
  assert.match(card, /manualSubmitState\(row\)\?\.kind !== "not_allowed"/);
});

// Menjamin: halaman Lamaran Saya memasang panel yang sama di jendela rincian.
// Kenapa penting: pengguna bisa menemukan jalan keluar dari kedua halaman.
// Input: source halaman Lamaran Saya.
// Harapan: panel dipasang dengan data yang benar.
test("kabel: Lamaran Saya memasang panel di jendela detail", () => {
  // Baca halamannya.
  const src = read("../src/routes/applications.tsx");
  // Arti: keadaan panel dihitung dari lamaran yang dipilih.
  assert.match(src, /const selectedManualState = manualSubmitState\(selectedFacts\);/);
  // Arti: status kirim manual juga.
  assert.match(src, /const selectedManualSent = isManualSent\(selectedFacts\);/);
  // Cari tempat panel dipasang.
  const at = src.indexOf("<AgentManualSubmit");
  // Arti: panelnya memang ada.
  assert.ok(at > 0);
  // Ambil potongan sekitar pemasangan itu.
  const block = src.slice(at, at + 700);
  // Arti: nomor persetujuan hanya dikirim bila masih berlaku.
  assert.match(block, /approvalId=\{approvalLive \? selectedFacts\?\.approval_request_id : undefined\}/);
  // Arti: alamat lowongan diteruskan.
  assert.match(block, /jobUrl=\{selectedJob\?\.external_url\}/);
  // Arti: surat bisa dimuat saat dibutuhkan.
  assert.match(block, /loadCoverLetter/);
});

// Menjamin: lapisan layanan mengambil data yang dibutuhkan layar.
// Kenapa penting: kalau kolom tidak diminta dari database, layar menampilkan kosong tanpa galat.
// Input: source dua berkas layanan.
// Harapan: query yang benar, dan surat diambil lewat API.
test("kabel: layanan membaca log manual lama dan alamat lowongan, dan memuat cover letter lewat automationApi", () => {
  // Baca layanan lamaran email.
  const svc = read("../src/services/emailApplyService.ts");
  // Arti: log yang berhasil ikut diambil.
  assert.match(svc, /\.select\("action, details, created_at"\)\.eq\("status", "success"\)/);
  // Arti: penanda manual dibaca.
  assert.match(svc, /details\?\.manual === true/);
  // Arti: alamat lowongan termasuk kolom yang diminta.
  assert.match(svc, /\.select\("id, title, description, requirements, responsibilities, external_url, platform_source"\)/);
  // Arti: alamat itu disaring.
  assert.match(svc, /safeJobUrl\(/);
  // Baca layanan kirim sendiri.
  const svc2 = read("../src/services/manualSubmitService.ts");
  // Arti: surat diambil dari backend.
  assert.match(svc2, /automationApi\.getApproval\(approvalId\)/);
  // Arti: tidak membaca database langsung.
  assert.doesNotMatch(svc2, /supabase/);
});

// ---- tombol "Saya sudah mengirimnya sendiri" sudah dihapus -------------------------------------------

// Menjamin: tombol lama tidak kembali, dan penggantinya hanya bekerja lewat backend.
// Kenapa penting: tombol umum "sudah saya kirim" membuat status lamaran bisa diisi sembarangan.
// Input: source layar, modul, dan klien API.
// Harapan: nama dan teks lama tidak ada; tiga tindakan baru memanggil backend.
test("tombol lama 'Saya sudah mengirimnya sendiri' tetap tidak ada; pernyataan pengguna hanya lewat backend dan hanya untuk hasil tidak pasti", () => {
  // Keputusan 26 November 2026 menggantikan keputusan 25 November: tombolnya kembali, tetapi sebagai tiga tindakan pada
  // hasil kirim yang tidak pasti (OutcomeActions), bukan tombol umum di panel kirim sendiri. Teks dan nama lama tidak kembali.
  // Berkas yang diperiksa.
  const files = [
    // Jendela lamar.
    "../src/components/AIApplyModal.tsx",
    // Panel kirim sendiri.
    "../src/components/AgentManualSubmit.tsx",
    // Modul logika.
    "../src/lib/manualSubmit.ts",
    // Layanannya.
    "../src/services/manualSubmitService.ts",
  ];
  // Periksa tiap berkas.
  for (const file of files) {
    // Baca isinya.
    const src = read(file);
    // Arti: teks tombol lama tidak ada.
    assert.doesNotMatch(src, /Saya sudah mengirimnya sendiri/, file);
    // Arti: teks konfirmasinya tidak ada.
    assert.doesNotMatch(src, /Ya, tandai terkirim/, file);
    // Arti: judulnya tidak ada.
    assert.doesNotMatch(src, /Tandai lamaran ini sudah terkirim/, file);
    // Arti: fungsi lamanya tidak dipakai.
    assert.doesNotMatch(src, /markApprovalSent|markSentErrorMessage|handleManualMarked|onMarked/, file);
    // Arti: konstanta lamanya tidak dipakai.
    assert.doesNotMatch(src, /MARK_SENT_|MARK_CONFIRM_/, file);
  }
  // Daftar semua ekspor modul.
  const names = Object.keys(manual);
  // Nama-nama yang harus sudah hilang.
  for (const gone of ["MARK_SENT_LABEL", "MARK_CONFIRM_TEXT", "MARKED_TEXT", "markSentErrorMessage"]) {
    // Arti: tidak diekspor lagi.
    assert.equal(names.includes(gone), false, gone);
  }
  // Panel kirim sendiri tetap tidak menawarkan penandaan.
  // Baca panelnya.
  const panel = read("../src/components/AgentManualSubmit.tsx");
  // Arti: panel tetap menawarkan membuka formulir.
  assert.match(panel, /OPEN_FORM_LABEL/);
  // Arti: panel tidak punya cara menandai terkirim.
  assert.doesNotMatch(panel, /markApprovalSent|setConfirming|confirmMark/);

  // Tiga tindakan baru: lewat klien API ke backend, tanpa menulis tabel dari browser (RLS mengunci tulisannya).
  // Baca klien API.
  const api = read("../src/services/automationApi.ts");
  // Arti: ada jalur "sudah terkirim".
  assert.match(api, /\/api\/approvals\/\$\{encodeURIComponent\(id\)\}\/mark-sent/);
  // Arti: ada jalur "belum terkirim".
  assert.match(api, /\/api\/approvals\/\$\{encodeURIComponent\(id\)\}\/not-sent/);
  // Arti: ada jalur menutup.
  assert.match(api, /\/api\/approvals\/\$\{encodeURIComponent\(id\)\}\/close/);
  // Dua berkas milik tindakan baru.
  for (const file of ["../src/components/OutcomeActions.tsx", "../src/lib/outcomeActions.ts"]) {
    // Baca isinya.
    const src = read(file);
    // Arti: tidak ada penulisan tabel dari browser; aturan hanya ditegakkan di server.
    assert.doesNotMatch(src, /supabase|\.from\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(/, `${file}: browser tidak boleh menulis tabel langsung`);
  }
  // Baca komponennya.
  const widget = read("../src/components/OutcomeActions.tsx");
  // Arti: tombol pertama memanggil API.
  assert.match(widget, /automationApi\.markApprovalSent/);
  // Arti: tombol kedua juga.
  assert.match(widget, /automationApi\.reportApprovalNotSent/);
  // Arti: tombol ketiga juga.
  assert.match(widget, /automationApi\.closeApproval/);
});

// Menjamin: bila halaman yang dibuka agen tidak cocok dengan lowongan, pengguna bisa mencoba lagi.
// Kenapa penting: gangguan seperti ini sering sementara.
// Input: log belum lengkap dengan alasan halaman tidak cocok, lalu alasan lain.
// Harapan: panel hanya untuk halaman tidak cocok yang tugasnya sudah selesai.
test("manualSubmitState: log incomplete page_mismatch menawarkan coba kirim otomatis lagi", () => {
  // Tentukan keadaan panel.
  const s = manualSubmitState({ status: "completed", log_status: "incomplete", reason: "page_mismatch" });
  // Arti: jenisnya halaman tidak cocok.
  assert.equal(s?.kind, "page_mismatch");
  // Arti: boleh diulang.
  assert.equal(s?.canRerun, true);
  // Arti: dinyatakan belum terkirim.
  assert.match(s?.text ?? "", /belum terkirim/);
  // incomplete lain tetap punya penjelasan sendiri, tanpa panel ini
  // Arti: terhalang captcha punya penjelasan sendiri.
  assert.equal(manualSubmitState({ status: "completed", log_status: "incomplete", reason: "captcha_blocked" }), null);
  // Arti: selagi masih diproses, panel belum tampil.
  assert.equal(manualSubmitState({ status: "processing", log_status: "incomplete", reason: "page_mismatch" }), null);
});

// Menjamin: formulir di dalam bingkai situs yang belum diizinkan tetap diberi jalan keluar.
// Kenapa penting: agen tidak sempat mengisi apa pun, tetapi pengguna tetap harus tahu cara melanjutkan.
// Input: log belum lengkap, tanpa isian, ditahan karena situs belum diizinkan.
// Harapan: panel jenis belum diizinkan dengan tombol coba lagi.
test("manualSubmitState: log incomplete not_allowed tanpa isian (iframe belum diizinkan) tetap menawarkan coba lagi", () => {
  // Tentukan keadaan panel.
  const s = manualSubmitState({ status: "completed", log_status: "incomplete", reason: "no_fields_filled", submit_blocked: "not_allowed" });
  // Arti: jenisnya benar.
  assert.equal(s?.kind, "not_allowed");
  // Arti: boleh diulang.
  assert.equal(s?.canRerun, true);
});
