/**
 * selfFillActions.ts : menentukan kapan kartu hasil lamaran menawarkan tombol "Sudah terkirim" (pengguna melengkapi sendiri di
 * tab lowongan), dan menyusun daftar tombol akhirnya.
 *
 * PERAN
 * Kadang agen (worker atau Ekstensi Browser) hanya mengisi sebagian formulir, atau gagal, dan pengguna diminta menyelesaikannya sendiri
 * di situs lowongan. Bila pengguna menurut, ia mengirim sendiri, jadi aplikasi harus menyediakan tombol "Sudah terkirim" supaya status
 * bisa menjadi terkirim. File ini mengambil keputusan itu. Daftar tombol dasar tetap berasal dari `panelActions`.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/components/OutcomeActions.tsx` (memanggil `cardActions`, lalu menggambar tombolnya).
 * - Memanggil `isAgentApplyBusy` (`src/lib/agentApplyStatus.ts`), `questionsToAnswer` (`src/lib/formQuestions.ts`), dan
 *   `panelActions`, `questionsWithOwnForm` (`src/lib/outcomeActions.ts`).
 * - Tes penjaga: `tests/uat055ElevenLabsCard.test.ts`, `tests/req056WorkerFallback.test.ts`, `tests/uat067WorkerAnsweredKeys.test.ts`,
 *   `tests/uat016UnverifiedCards.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip Policy atau Gate di Laravel (`$user->can('confirm_sent', $application)`): satu fungsi yang menjawab "tindakan ini boleh muncul
 * atau tidak" berdasarkan data kartu, terpisah dari tampilan Blade-nya.
 *
 * DAFTAR ISI
 * - `canFinishByHand(input)` : boleh tidaknya tombol "Sudah terkirim" muncul untuk kartu ini.
 * - `cardActions(input)`     : daftar id tindakan yang digambar kartu.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak mengubah `panelActions` saja?"
 *    Jawab: blok `needs_action` di sana berstatus BEKU (UAT-009). Fungsi ini dipisah supaya kode beku itu tidak disentuh (komentar lama).
 * 2. "Kenapa tombol 'Sudah terkirim' disisipkan sebelum 'Tutup'?"
 *    Jawab: urutan tombol: tindakan utama dulu, "Tutup" selalu paling akhir (lihat `cardActions`).
 * 3. "Apa yang terjadi bila agen masih berjalan?"
 *    Jawab: `isAgentApplyBusy` true, jadi `canFinishByHand` false. Pengguna tidak boleh mengonfirmasi terkirim saat agen masih bekerja.
 */
// Impor (nama dalam kurung kurawal = ekspor bernama dari file lain; `type` menandai impor yang hanya berupa tipe):
// - `isAgentApplyBusy`  : true bila agen untuk lamaran ini masih berjalan.
// - `questionsToAnswer`: daftar pertanyaan formulir yang masih menunggu jawaban pengguna.
// - `panelActions`     : daftar tombol dasar untuk satu persetujuan; `questionsWithOwnForm`: pertanyaan yang masih perlu kolom jawaban
//   sendiri (dikurangi yang jawabannya sudah tersimpan); `PanelInput` dan `StatusActionId`: tipe masukan dan tipe id tombol.
// STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
import { isAgentApplyBusy } from "./agentApplyStatus.ts";
import { questionsToAnswer } from "./formQuestions.ts"; // soal yang masih harus dijawab pengguna
import { panelActions, questionsWithOwnForm, type PanelInput, type StatusActionId } from "./outcomeActions.ts"; // aksi kartu menurut tahap dan status

/**
 * Kartu yang memberi tahu pengguna "lengkapi langsung di tab lowongan lalu kirim" (log Ekstensi Browser terisi sebagian,
 * atau pertanyaan yang jawabannya sudah tersimpan tetapi tidak bisa diisi otomatis). Pengguna yang menurutinya mengirim
 * sendiri di situs lowongan, jadi kartu wajib punya "Sudah terkirim". Tanpa itu status tidak pernah menjadi terkirim
 * (UAT-055, ElevenLabs Ashby: kolom Location tidak terisi, kartu hanya punya Coba lagi, Lanjutkan di ekstensi, dan Tutup).
 *
 * Fungsi ini dipisah dari `panelActions` (lib/outcomeActions.ts): blok needs_action di sana BEKU (UAT-009) dan tidak diubah.
 */
/**
 * Memutuskan apakah kartu perlu tombol "Sudah terkirim".
 *
 * Parameter: `input` (`PanelInput`: tahap kartu `stage`, status persetujuan `approvalStatus`, baris hasil agen `row`, waktu `now`,
 * kunci jawaban tersimpan `answeredKeys`).
 * Nilai kembali: boolean.
 * Langkah:
 * 1. Destructuring `const { stage, row } = input` mengambil dua bidang dari objek masukan.
 * 2. False bila tahap bukan `needs_action`, persetujuan belum `approved`, atau tidak ada baris hasil.
 * 3. False bila agen masih sibuk (`isAgentApplyBusy`).
 * 4. True bila agen server gagal dan ekstensi tidak tersambung (pengguna mengirim sendiri), lihat penanda STATUS REQ-056.
 * 5. Bila saluran bukan "extension": true hanya bila semua pertanyaan terbuka sudah dijawab tetapi tetap tidak terisi
 *    (STATUS UAT-067).
 * 6. Untuk saluran ekstensi: true bila log "incomplete" dengan alasan "partly_filled" dan masih ada kolom wajib tersisa
 *    (`remaining_required?.length ?? 0` = panjang daftar, 0 bila daftarnya tidak ada), atau bila semua pertanyaan sudah dijawab
 *    tetapi tidak terisi.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus langkah 3 menawarkan "Sudah terkirim" selagi agen bekerja (risiko status ganda); menghapus langkah 2 membuat tombol
 * muncul untuk persetujuan yang belum disetujui.
 */
export function canFinishByHand(input: PanelInput): boolean {
  const { stage, row } = input; // tahap dan baris agen
  if (stage !== "needs_action" || input.approvalStatus !== "approved" || !row) return false; // hanya tahap butuh tindakan dengan persetujuan disetujui dan baris agen ada
  if (isAgentApplyBusy(row, input.now)) return false; // agen masih sibuk: jangan tawarkan isi sendiri
  // STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
  // Agen server gagal dan ekstensi tidak tersambung: kartu tetap menawarkan "Sudah terkirim" bagi yang mengirim sendiri.
  if (row.handoff_reason === "worker_failed" && row.handoff_skipped === "extension_not_connected") return true;
  // Ekspresi ini sama persis dengan `onlyAnsweredLeft` di bawah (dihitung dua kali). Perbedaan penggunaannya hanya jalur: yang ini dipakai
  // untuk saluran non-ekstensi (worker).
  // STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts) | E2E BELUM
  // Semua pertanyaan terbuka sudah dijawab tetapi tetap tidak terisi: kartu "Isi sendiri di halaman lowongan", juga pada log worker.
  const onlyAnsweredLeftAny = questionsToAnswer(row).length > 0 && questionsWithOwnForm(row, input.answeredKeys).length === 0;
  if (row.channel !== "extension") return onlyAnsweredLeftAny; // bukan jalur Ekstensi: hanya bila tersisa soal yang sudah dijawab
  const partlyFilled = row.log_status === "incomplete" && row.reason === "partly_filled" && (row.remaining_required?.length ?? 0) > 0; // Ekstensi mengisi sebagian dan masih ada isian wajib tersisa
  // Semua pertanyaan terbuka sudah dijawab sebelum percobaan ini tetapi tetap tidak terisi: tidak ada kolom jawaban lagi.
  const onlyAnsweredLeft = questionsToAnswer(row).length > 0 && questionsWithOwnForm(row, input.answeredKeys).length === 0;
  return partlyFilled || onlyAnsweredLeft; // isi sendiri bila sebagian terisi atau tersisa soal yang sudah dijawab
}

/**
 * Daftar tindakan yang digambar OutcomeActions: `panelActions` ditambah "Sudah terkirim" (sebelum "Tutup") bila pengguna
 * diminta melengkapi sendiri di tab lowongan. Selebihnya sama persis dengan `panelActions`.
 */
/**
 * Menyusun daftar id tindakan yang digambar kartu.
 *
 * Parameter: `input` (`PanelInput`). Nilai kembali: array `StatusActionId` (mis. "review", "confirm_sent", "close").
 * Langkah:
 * 1. Ambil daftar dasar dari `panelActions(input)`.
 * 2. Bila sudah memuat "confirm_sent" atau pengguna tidak perlu melengkapi sendiri (`canFinishByHand` false): kembalikan apa adanya.
 * 3. Selain itu salin daftar (`[...actions]` = spread, membuat array baru agar aslinya tidak dimodifikasi) lalu sisipkan "confirm_sent"
 *    tepat sebelum "close" (`splice(posisi, 0, item)` menyisipkan tanpa menghapus). Bila "close" tidak ada, ditaruh di akhir.
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti urutan sisip memindahkan posisi tombol; menghapus pemeriksaan "confirm_sent" yang sudah ada membuat tombol ganda.
 */
export function cardActions(input: PanelInput): StatusActionId[] {
  const actions = panelActions(input); // aksi dasar dari panel hasil
  if (actions.includes("confirm_sent") || !canFinishByHand(input)) return actions; // sudah ada aksi konfirmasi kirim, atau tidak perlu isi sendiri: aksi dasar
  const next = [...actions]; // salin daftar aksi
  const at = next.indexOf("close"); // posisi aksi tutup
  next.splice(at >= 0 ? at : next.length, 0, "confirm_sent"); // sisipkan konfirmasi kirim sebelum tutup (atau di akhir)
  return next; // kembalikan daftar aksi
}
