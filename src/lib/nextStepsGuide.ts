/**
 * ============================================================================
 * nextStepsGuide.ts : daftar bernomor "Langkah berikutnya" di kartu Persetujuan
 * ============================================================================
 *
 * PERAN FILE
 * Saat Ekstensi Browser mengisi formulir lowongan tetapi berhenti SEBELUM tombol kirim akhir (misalnya ada CAPTCHA,
 * kolom wajib belum terjawab, atau halaman bertahap), ekstensi melaporkan daftar `next_steps` di log-nya. File ini
 * mengubah daftar mentah itu menjadi daftar petunjuk bernomor yang mudah dibaca pengguna ("Buka tab lowongan ...",
 * "Klik Simpan ...", "Tekan Kirim Sekarang di panel ekstensi"). Kartu HANYA menampilkan petunjuk; tidak ada tombol
 * di sini yang menyimpan sub-formulir, melanjutkan halaman, atau mengirim lamaran. Pengguna yang melakukannya sendiri
 * di tab lowongan (prinsip human-in-the-loop). Semua fungsi murni, tanpa React.
 *
 * POSISI DI ALUR APPLIFY
 * Ekstensi (extension/) menulis log `application_logs` dengan `details.next_steps` -> src/lib/agentEvidence.ts
 * membersihkannya jadi `AgentLogFacts.next_steps` -> src/lib/agentApplyRows.ts merakit `AgentApplyRow` ->
 * kartu src/components/AgentApplyStatus.tsx memanggil `nextStepGuideFor(row, view.tone)` -> bila hasilnya ada,
 * komponen src/components/AgentNextSteps.tsx menggambarnya.
 * - Memanggil: hanya tipe dari agentEvidence.ts dan agentApplyStatus.ts (tidak ada kode berjalan yang diimpor).
 * - Tes: tests/nextStepsGuide.test.ts.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip sebuah "presenter" atau View Composer: data mentah (array `kind` + `label`) diolah menjadi struktur siap tampil
 * (array butir dengan teks pembuka, label tebal, dan penutup) sebelum diserahkan ke view Blade (komponen React).
 *
 * DAFTAR ISI
 * - NEXT_STEPS_TITLE, GENERIC_NEXT_PAGE_LABEL, OPEN_TAB_STEP_TEXT, FINAL_STEP_* : teks tetap.
 * - NextStepItem      : bentuk satu butir daftar.
 * - trimStop          : membuang titik dan spasi di akhir teks.
 * - uploadTarget      : menyederhanakan label unggah berkas.
 * - itemFor           : mengubah satu langkah mentah menjadi satu butir (atau null).
 * - buildNextStepGuide: menyusun daftar lengkap (butir pembuka, butir langkah, butir penutup).
 * - nextStepItemText  : butir sebagai satu kalimat teks biasa.
 * - nextStepGuideFor  : gerbang: kapan daftar boleh tampil.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa langkah login dibuang?"
 *    Jawab: langkah login sudah punya panduan sendiri (kotak kuning "menunggu login di tab"), jadi menampilkannya lagi
 *    di sini ganda.
 * 2. "Kenapa butir pertama dan terakhir selalu sama?"
 *    Jawab: apa pun langkah di tengah, pengguna harus berpindah ke tab lowongan dulu dan terakhir menekan Kirim
 *    Sekarang di panel ekstensi setelah memeriksa isian. Itu bagian dari persetujuan manusia sebelum kirim.
 * 3. "Apa bedanya `null` dan array kosong sebagai hasil?"
 *    Jawab: `null` berarti "jangan tampilkan daftar sama sekali, pakai kalimat lama". Daftar kosong tidak pernah
 *    dikembalikan; kalau tidak ada butir, fungsi mengembalikan null.
 * 4. "Kenapa hanya untuk log ekstensi dengan nada 'ready'?"
 *    Jawab: `next_steps` hanya ditulis ekstensi, dan daftar hanya masuk akal saat formulir sudah terisi tetapi belum
 *    terkirim (nada 'ready'). Pada keadaan lain kartu punya penjelasan yang lebih tepat.
 */

// Hanya TIPE (kata `type` setelah import): `AgentNextStep` = satu langkah dari ekstensi, berbentuk
// { kind: "subform_save" | "next_page" | "upload_file" | "answer_required" | "login", label: string }.
// Impor bertipe-saja dihapus saat kompilasi, jadi tidak ada ketergantungan saat runtime.
import type { AgentNextStep } from "./agentEvidence.ts";
// Hanya tipe: `AgentApplyRow` = baris status agen per persetujuan; `AgentApplyTone` = nada kartu
// ("waiting" | "working" | "ready" | "sent" | "unverified" | "manual" | "failed" | "none").
import type { AgentApplyRow, AgentApplyTone } from "./agentApplyStatus.ts";

/**
 * Daftar "Langkah berikutnya" di kartu Persetujuan saat Ekstensi Browser berhenti sebelum tombol kirim akhir
 * (log ekstensi `details.next_steps`). Menggantikan satu kalimat umum "buka tab atau panel ekstensi" dengan langkah
 * yang jelas. Fungsi murni tanpa React. Kartu hanya menampilkan petunjuk: tidak ada tombol di sini yang menyimpan
 * sub-formulir, melanjutkan halaman, atau mengirim lamaran. Pengguna yang mengkliknya di tab lowongan.
 */

/**
 * Judul daftar di kartu. Dipakai komponen AgentNextSteps.tsx. Kalau diubah: hanya teks judul yang berubah.
 */
export const NEXT_STEPS_TITLE = "Langkah berikutnya";

/** Label umum yang dikirim ekstensi bila editor terbuka tetapi tombol halaman berikutnya belum terlihat. */
export const GENERIC_NEXT_PAGE_LABEL = "Lanjut ke langkah berikutnya";

// Potongan kalimat tetap untuk butir pertama (buka tab lowongan) dan butir terakhir (tekan Kirim Sekarang).
// Butir terakhir dipecah tiga: pembuka biasa, label yang dicetak TEBAL oleh komponen, lalu penutup, sehingga kata
// "Kirim Sekarang" menonjol (nama tombolnya persis sama dengan yang ada di panel ekstensi).
export const OPEN_TAB_STEP_TEXT = "Buka tab lowongan yang dibuka ekstensi.";
export const FINAL_STEP_LEAD = "Tekan"; // kata pembuka langkah terakhir
export const FINAL_STEP_LABEL = "Kirim Sekarang"; // label tombol Kirim Sekarang
export const FINAL_STEP_TAIL = "di panel ekstensi setelah kamu memeriksa isiannya."; // kalimat penutup langkah terakhir

/**
 * Satu butir daftar. Dirakit komponen menjadi: `lead` + `label` (tebal) + `tail`, dipisah spasi.
 * - key     : kunci unik untuk React saat menggambar daftar (mirip atribut `:key` di Vue; wajib unik antarbutir).
 * - openTab : bila true, komponen menambah tombol "buka tab lowongan" pada butir ini.
 */
/** Satu butir daftar: `lead`, lalu `label` (dicetak tebal) dan `tail` bila ada. `openTab` menandai butir yang diberi tombol buka tab lowongan. */
export interface NextStepItem {
  key: string; // kunci unik
  lead: string; // kalimat pembuka
  label?: string; // label tombol atau teks tebal (opsional)
  tail?: string; // kalimat penutup (opsional)
  openTab?: boolean; // true bila langkah ini membuka tab lowongan
}

/**
 * Membuang titik dan spasi di AKHIR teks lalu merapikan ujung-ujungnya.
 * Regex `/[.\s]+$/g`: `[.\s]` = satu karakter yang berupa titik atau spasi/tab/baris baru; `+` = satu atau lebih
 * berturut-turut; `$` = tepat di akhir teks; flag `g` = global (tidak berpengaruh besar karena sudah dikunci `$`).
 * Contoh: "Simpan. " menjadi "Simpan". Alasannya: label dari ekstensi kadang berakhir titik, padahal kalimat
 * tujuannya menambahkan titiknya sendiri (hindari "Simpan..").
 */
const trimStop = (s: string): string => s.replace(/[.\s]+$/g, "").trim();

/**
 * Menyederhanakan label unggah berkas dari ekstensi supaya kalimatnya tidak berulang.
 * Contoh: "Unggah CV secara manual" menjadi "CV". Label lain dipakai apa adanya; bila hasilnya kosong dipakai "berkas".
 * Regex: `/^unggah\s+/i` = awalan kata "unggah" + spasi (`^` awal teks, `\s+` spasi, flag `i` = abaikan huruf besar/kecil);
 * `/\s+secara manual$/i` = akhiran " secara manual" (`$` akhir teks).
 * `|| "berkas"`: operator OR memberi nilai cadangan bila hasil sebelumnya teks kosong.
 */
/** "Unggah CV secara manual" -> "CV"; label lain dipakai apa adanya. */
function uploadTarget(label: string): string {
  return ( // bersihkan label
    trimStop(label) // buang tanda baca di akhir
      .replace(/^unggah\s+/i, "") // buang awalan unggah
      .replace(/\s+secara manual$/i, "") // buang akhiran secara manual
      .trim() || "berkas" // sisakan nama berkas, kosong menjadi berkas
  );
}

/**
 * Mengubah SATU langkah mentah dari ekstensi menjadi satu butir daftar.
 *
 * Parameter: `step` (jenis `kind` dan teks `label`) dan `index` (urutan di array asal, dipakai untuk membuat `key`
 * unik; itu sebabnya fungsi ini menerima dua argumen walau dipanggil lewat `.map(itemFor)` yang otomatis memberi
 * indeks sebagai argumen kedua).
 * Nilai kembali: `NextStepItem`, atau `null` bila label kosong atau jenis langkahnya tidak ditangani (termasuk "login").
 * Langkah: 1) buat `key` = "<kind>-<index>"; 2) bersihkan label dengan `trimStop`; label kosong -> null;
 * 3) `switch` menurut jenis langkah (tiap `case` menghasilkan kalimat berbeda, lihat di bawah).
 * Efek samping: tidak ada. Kalau diubah: menambah jenis langkah baru dari ekstensi (mis. "captcha") tidak muncul
 * di kartu sebelum ada `case` baru di sini; tanpa itu jatuh ke `default` -> null dan langkah itu diam-diam hilang.
 */
function itemFor(step: AgentNextStep, index: number): NextStepItem | null {
  const key = `${step.kind}-${index}`; // kunci dari jenis dan nomor langkah
  const label = trimStop(step.label); // label bersih
  if (!label) return null; // tanpa label: langkah dilewati
  switch (step.kind) { // tentukan kalimat menurut jenis langkah
    case "subform_save": // simpan isian formulir bagian
      // Contoh: ekstensi melaporkan tombol "Simpan Pengalaman" -> "Klik <b>Simpan Pengalaman</b> untuk menyimpan isian ...".
      return { key, lead: "Klik", label, tail: "untuk menyimpan isian yang sedang terbuka di halaman itu." };
    case "next_page": // lanjut ke halaman berikutnya
      // Bila ekstensi hanya mengirim label umum (tombol halaman berikutnya belum terlihat), jangan menyuruh mengklik
      // tombol bernama "Lanjut ke langkah berikutnya" yang sebenarnya tidak ada: pakai kalimat umum tanpa label.
      if (label.toLowerCase() === GENERIC_NEXT_PAGE_LABEL.toLowerCase()) {
        return { key, lead: "Lanjut ke halaman berikutnya sampai tiba di halaman terakhir sebelum kirim." }; // label generik: kalimat umum
      }
      return { key, lead: "Klik", label, tail: "untuk lanjut ke halaman berikutnya." }; // label tombol sendiri: klik tombol itu
    case "upload_file": // unggah berkas
      // Template literal: `${...}` menyisipkan hasil uploadTarget(label) ke dalam kalimat.
      return { key, lead: `Unggah ${uploadTarget(label)} sendiri di tab lowongan.` };
    case "answer_required": // butuh jawaban
      return { key, lead: `${label}. Kolom jawabannya ada di kartu ini.` }; // kolom jawaban ada di kartu ini
    default: // jenis lain
      // Termasuk jenis "login" dan jenis tak dikenal: tidak jadi butir.
      return null;
  }
}

/**
 * Daftar bernomor langkah berikutnya, atau null bila tidak ada yang perlu ditampilkan (log tanpa `next_steps`, atau
 * hanya langkah login yang sudah punya panduan sendiri). Daftar ini hanya muncul saat ekstensi menyerahkan lamaran ke
 * pengguna (CAPTCHA, kolom wajib belum terjawab, atau cek kirim gagal). Butir pertama selalu membuka tab lowongan,
 * butir terakhir selalu menekan Kirim Sekarang di panel ekstensi.
 */
export function buildNextStepGuide(steps: readonly AgentNextStep[] | null | undefined): NextStepItem[] | null {
  // Langkah 1: pastikan array (bila bukan, pakai []), lalu buang entri kosong dan langkah "login".
  // `s && s.kind !== "login"`: `s &&` mencegah error bila ada entri null di dalam array.
  const usable = (Array.isArray(steps) ? steps : []).filter((s) => s && s.kind !== "login");
  // Langkah 2: ubah tiap langkah jadi butir; hasil null (label kosong / jenis tak dikenal) dibuang.
  // `(i): i is NextStepItem => i !== null` adalah type guard: memberi tahu kompiler bahwa sesudah filter ini array
  // berisi NextStepItem saja (tanpa null).
  const items = usable.map(itemFor).filter((i): i is NextStepItem => i !== null); // ubah langkah menjadi butir kalimat, buang yang tidak bisa
  // Langkah 3: tidak ada butir berguna -> null (kartu memakai kalimat lama).
  if (items.length === 0) return null;
  // Langkah 4: bungkus dengan butir pembuka tetap dan butir penutup tetap. `...items` (spread) menyisipkan semua butir tengah.
  return [
    { key: "open-tab", lead: OPEN_TAB_STEP_TEXT, openTab: true }, // langkah pertama: buka tab lowongan
    ...items, // langkah dari agen
    { key: "final", lead: FINAL_STEP_LEAD, label: FINAL_STEP_LABEL, tail: FINAL_STEP_TAIL }, // langkah terakhir: tekan Kirim Sekarang
  ];
}

/**
 * Mengubah satu butir menjadi satu kalimat teks biasa: `lead`, `label`, `tail` digabung dengan spasi.
 * `.filter(Boolean)` membuang bagian yang kosong (undefined atau teks kosong) sebelum digabung `.join(" ")`.
 * Dipakai tes dan pembaca layar; tampilan visual memakai komponen sendiri (label dicetak tebal).
 * Kalau diubah: bila `.filter(Boolean)` dibuang, butir tanpa `label` menghasilkan spasi ganda atau kata "undefined".
 */
/** Butir sebagai satu kalimat teks biasa (untuk uji dan pembaca layar). */
export function nextStepItemText(item: NextStepItem): string {
  return [item.lead, item.label, item.tail].filter(Boolean).join(" "); // gabungkan bagian kalimat yang ada
}

/**
 * Daftar yang tampil di kartu agen: hanya untuk log Ekstensi Browser yang berhenti sebelum kirim (nada "ready") dan
 * membawa `next_steps`. Selain itu null, dan kartu memakai kalimat lamanya.
 */
// Gerbang: daftar hanya tampil bila baris datang dari log Ekstensi Browser (`channel === "extension"`) DAN nada kartu
// "ready" (formulir terisi, belum terkirim). Selain itu null. Kalau salah satu syarat dilonggarkan, kartu worker
// atau kartu "sudah terkirim" bisa ikut menampilkan daftar langkah yang tidak relevan.
export function nextStepGuideFor(row: AgentApplyRow | null | undefined, tone: AgentApplyTone): NextStepItem[] | null {
  if (!row || row.channel !== "extension" || tone !== "ready") return null; // hanya jalur Ekstensi dengan nada ready
  return buildNextStepGuide(row.next_steps); // bangun panduan dari langkah berikutnya milik agen
}
