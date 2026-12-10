/**
 * approvalsRefresh.ts : aturan murni untuk "menyegarkan sendiri" halaman Persetujuan (/approvals).
 *
 * PERAN
 * Halaman /approvals perlu tahu bila ada kartu baru atau status agen berubah, tanpa pengguna menekan muat ulang.
 * Karena fitur realtime Supabase tidak dipakai (tidak ada tabel di publikasi `supabase_realtime` production, lihat
 * komentar lama di bawah), halaman memakai polling: membaca ulang data secara berkala. File ini berisi aturan
 * polling itu: seberapa sering membaca, kapan membaca saat kembali ke tab, bagaimana membuang hasil bacaan yang
 * kalah cepat, dan bagaimana mencegah gambar ulang kartu bila data tidak berubah.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/routes/approvals.tsx` di dalam sebuah `useEffect` yang menjalankan `setTimeout` bergantian
 *   (fungsi `nextRefreshDelayMs`), mendengarkan perpindahan tab (`shouldRefreshOnReturn`), memberi nomor urut bacaan
 *   (`createLoadSequencer`), dan membandingkan daftar (`keepListIfSame`, `heldApprovalIds`).
 * - Konstanta jeda diimpor dari `src/lib/securityCode.ts` (`AGENT_POLL_MS` = 15 detik, `CODE_POLL_MS` = 5 detik).
 * - Tes: `tests/uat024ApprovalsRefresh.test.ts`, `tests/securityCode.test.ts`.
 * - Tidak memakai React maupun Supabase di file ini; semuanya fungsi murni sehingga bisa diuji dengan `node --test`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Padanan paling dekat: halaman dengan JavaScript `setInterval` yang memanggil endpoint JSON (AJAX polling) dan memperbarui
 * tabel. Bagian "penutur urutan" mirip memberi nomor versi pada tiap permintaan dan hanya menerima yang terbaru.
 * Tidak ada padanan langsung di Laravel karena semua ini terjadi di sisi browser.
 *
 * DAFTAR ISI
 * - `BURST_WINDOW_MS`, `RETURN_REFRESH_MIN_GAP_MS` : dua konstanta waktu.
 * - `nextRefreshDelayMs`      : berapa lama menunggu sebelum bacaan berikutnya (5 atau 15 detik).
 * - `shouldRefreshOnReturn`   : apakah perlu membaca ulang saat pengguna kembali ke tab.
 * - `createLoadSequencer`     : pemberi nomor urut bacaan (membuang bacaan lama).
 * - `approvalListSignature`, `keepListIfSame` : mendeteksi apakah daftar benar-benar berubah.
 * - `heldApprovalIds`         : persetujuan yang disetujui tetapi status agennya belum terbaca (ditahan, belum ditempatkan di tab).
 * - `STATUS_LOADING_NOTE`, `statusLoadingCountText` : teks penanda "Memuat status...".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa polling dan bukan WebSocket/realtime?"
 *    Jawab: sesuai komentar lama, tidak satu pun tabel ada di publikasi `supabase_realtime` production saat dicek, jadi
 *    langganan realtime akan diam tanpa pesan galat. Polling berjalan tanpa perubahan di database.
 * 2. "Apa fungsi `createLoadSequencer`?"
 *    Jawab: dua bacaan bisa berjalan bersamaan dan yang lebih lama bisa selesai belakangan. Setiap bacaan mengambil nomor
 *    (`begin()`); hasilnya hanya dipakai bila nomornya masih yang terbaru (`isCurrent(token)`). Ini mencegah data lama
 *    menimpa kartu yang baru saja dipindah pengguna.
 * 3. "Kenapa daftar dibandingkan lewat `JSON.stringify`?"
 *    Jawab: cara paling sederhana membandingkan isi dua daftar dari server (sama isi tetapi beda objek). Bila sama,
 *    daftar lama dipakai ulang, jadi React tidak menggambar ulang kartu tanpa alasan. Kekurangannya: mahal bila daftarnya
 *    sangat besar, dan urutan kunci objek memengaruhi hasil.
 */

// Dua konstanta jeda dari `securityCode.ts`: `AGENT_POLL_MS` (15_000 ms = 15 detik, jeda biasa) dan `CODE_POLL_MS` (5_000 ms = 5 detik,
// dipakai saat ada agen yang menunggu kode keamanan). Angka `15_000` memakai pemisah garis bawah agar mudah dibaca; nilainya 15000.
import { AGENT_POLL_MS, CODE_POLL_MS } from "./securityCode.ts";

// STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
/**
 * Penyegaran halaman Persetujuan: aturan murni (tanpa React dan tanpa Supabase) supaya bisa dites dengan `node --test`.
 *
 * Latar belakang (UAT-024, laporan Hans 3 Desember, uji Dealls QA Intern): halaman hanya memuat daftar saat dibuka, dan hanya
 * memuat ulang status agen (bukan daftar persetujuannya) selama ada tugas agen atau email yang aktif. Akibatnya (a) kartu baru
 * dari "Ajukan ke Persetujuan" tidak muncul sampai halaman dimuat ulang, dan (b) kartu yang baru disetujui, yang belum punya baris
 * tugas, tidak pernah disegarkan karena tidak ada yang "aktif". Supabase Realtime tidak dipakai: tidak satu pun tabel ada di
 * publikasi `supabase_realtime` production (dicek 4 Desember 2026), jadi langganan akan diam tanpa pesan galat.
 *
 * Aturannya: daftar persetujuan dan status agen dibaca ulang bersama, dengan jeda 15 detik, atau 5 detik bila ada agen yang
 * menunggu kode keamanan, atau 5 detik selama jendela cepat (45 detik sejak halaman dibuka atau sejak pengguna menyetujui,
 * menjalankan ulang, atau memilih tindakan di kartu), supaya perubahan sesudah tindakan itu terlihat tanpa memuat ulang. Tab yang
 * tidak terlihat tidak memuat ulang, dan sekembalinya ke tab itu dibaca ulang segera. Hasil bacaan yang kalah cepat dari bacaan
 * yang lebih baru dibuang (penutur urutan), supaya data lama tidak menimpa kartu yang baru saja dipindah pengguna (UAT-012).
 */

// 45_000 ms = 45 detik. Selama jendela ini polling dipercepat ke 5 detik (`CODE_POLL_MS`).
// Kalau diubah: memperbesar menambah beban server karena lebih lama membaca tiap 5 detik; memperkecil membuat perubahan sesudah tindakan pengguna lebih lambat terlihat.
/** Jendela cepat sesudah halaman dibuka atau sesudah tindakan pengguna, tempat perubahan paling mungkin terjadi. */
export const BURST_WINDOW_MS = 45_000;
// 3_000 ms = 3 detik. Mencegah bacaan beruntun saat pengguna cepat pindah-pindah tab atau jendela.
/** Kembali ke tab atau jendela yang sudah segar kurang dari ini tidak memicu bacaan ulang. */
export const RETURN_REFRESH_MIN_GAP_MS = 3_000;

/**
 * Menentukan jeda ke bacaan berikutnya.
 * Parameter: objek `{ awaitingCode, burst }`; keduanya boolean. Nilai kembali: milidetik.
 * Aturan: bila ada agen menunggu kode keamanan ATAU sedang di jendela cepat -> `CODE_POLL_MS` (5 detik); selain itu -> `AGENT_POLL_MS` (15 detik).
 * Kalau diubah: menukar dua konstanta membuat polling lambat justru saat pengguna ditunggu memasukkan kode.
 */
/** Jeda ke bacaan berikutnya: 5 detik saat menunggu kode atau di jendela cepat, selain itu 15 detik. */
export function nextRefreshDelayMs(input: { awaitingCode: boolean; burst: boolean }): number {
  // Menunggu kode keamanan atau masih di jendela burst (45 detik sesudah aksi) berarti polling cepat (CODE_POLL_MS); selain itu polling santai (AGENT_POLL_MS). `||` berhenti di nilai true pertama.
  return input.awaitingCode || input.burst ? CODE_POLL_MS : AGENT_POLL_MS;
}

/**
 * Memutuskan perlu tidaknya membaca ulang saat pengguna kembali ke tab atau jendela.
 * Parameter: `lastRefreshAt` = waktu bacaan terakhir (ms, boleh null/undefined), `now` = waktu sekarang.
 * Nilai kembali: `true` bila belum pernah membaca, nilainya bukan angka berhingga, atau sudah lewat `RETURN_REFRESH_MIN_GAP_MS`.
 */
/** Kembali ke tab: baca ulang bila bacaan terakhir sudah lewat RETURN_REFRESH_MIN_GAP_MS (atau belum pernah ada). */
export function shouldRefreshOnReturn(lastRefreshAt: number | null | undefined, now: number): boolean {
  // Belum pernah ada bacaan (null/undefined/NaN): wajib membaca.
  if (typeof lastRefreshAt !== "number" || !Number.isFinite(lastRefreshAt)) return true;
  // Selisih waktu sekarang dengan bacaan terakhir (milidetik); baca ulang hanya bila sudah sama dengan atau lebih dari jeda minimum 3 detik.
  return now - lastRefreshAt >= RETURN_REFRESH_MIN_GAP_MS;
}

/**
 * Membuat "penutur urutan" bacaan (pola penjaga balapan permintaan).
 *
 * Nilai kembali: objek `{ begin, isCurrent }`.
 * - `begin()`           : dipanggil di awal sebuah bacaan; menaikkan pencacah dan mengembalikan nomor bacaan itu.
 * - `isCurrent(token)`  : true bila `token` masih nomor terakhir yang dibagikan (belum ada bacaan yang lebih baru).
 * Cara pakai di pemanggil: `const token = seq.begin(); ... await ...; if (!seq.isCurrent(token)) return;`.
 * `latest` hidup di dalam closure (variabel yang "terkurung" di dalam fungsi pembuat), jadi tiap sequencer punya pencacahnya sendiri.
 * Kalau diubah: mengganti `++latest` menjadi `latest++` membuat `begin()` mengembalikan nilai lama, dan `isCurrent` langsung salah.
 */
/**
 * Penutur urutan bacaan. Setiap bacaan memanggil `begin()` saat mulai; hasilnya hanya dipakai bila `isCurrent(token)` masih benar,
 * yaitu belum ada bacaan lain yang dimulai sesudahnya. Bacaan yang dimulai belakangan selalu dibaca sesudah penulisan yang
 * mendahuluinya, jadi tidak ada data lama yang menimpa data baru.
 */
export function createLoadSequencer(): { begin: () => number; isCurrent: (token: number) => boolean } {
  // Penghitung nomor bacaan terbaru. Variabel ini hidup di closure (ditangkap oleh dua fungsi di bawah), jadi tiap sequencer punya penghitung sendiri.
  let latest = 0;
  // Mengembalikan dua fungsi yang berbagi variabel `latest`.
  return {
    // `++latest` (pra-penambahan): naikkan dulu, lalu kembalikan nilai baru. Bacaan pertama mendapat 1, berikutnya 2, dan seterusnya.
    begin: () => ++latest,
    // Hanya bacaan dengan nomor terbaru yang dianggap berlaku.
    isCurrent: (token: number) => token === latest,
  };
}

// Bentuk minimal sebuah persetujuan yang dibandingkan. Semua `unknown` karena file ini tidak peduli tipenya, hanya isinya
// (dibandingkan sebagai JSON).
interface ListedApproval {
  id?: unknown; // id persetujuan (kolom approvals.id)
  status?: unknown; // status persetujuan (kolom approvals.status)
  expires_at?: unknown; // batas waktu persetujuan (kolom approvals.expires_at)
  reviewed_at?: unknown; // waktu pengguna memeriksa persetujuan (kolom approvals.reviewed_at)
  cover_letter?: unknown; // teks cover letter yang diajukan
  answers?: unknown; // jawaban formulir yang diajukan
  rejection_reason?: unknown; // alasan penolakan, bila ditolak
}

/**
 * Membuat "tanda tangan" daftar persetujuan: teks JSON dari tujuh kolom yang relevan (id, status, masa berlaku, waktu ditinjau,
 * surat, jawaban, alasan penolakan). Dua daftar dengan tanda tangan sama dianggap tidak berubah.
 * Parameter: daftar atau null/undefined. Nilai kembali: string ("" bila bukan array).
 * `list.map(a => [a?.id, ...])` mengubah tiap persetujuan menjadi array nilai; `a?.id` aman bila `a` null.
 * Kalau diubah: kolom yang tidak ikut di sini tidak memicu penggambaran ulang saat berubah. Menambah kolom baru yang ditampilkan
 * di kartu tanpa memasukkannya ke sini membuat perubahan kolom itu tidak terlihat sampai ada kolom lain yang berubah.
 */
/** Tanda daftar: berubah bila ada persetujuan baru, hilang, atau berubah statusnya, masa berlakunya, suratnya, atau jawabannya. */
export function approvalListSignature(list: readonly ListedApproval[] | null | undefined): string {
  // Bukan array (null atau undefined) berarti daftar belum ada; tanda tangannya string kosong.
  if (!Array.isArray(list)) return "";
  // Ubah daftar menjadi satu string JSON. Bila satu kolom di satu persetujuan berubah, string ikut berubah.
  return JSON.stringify(
    list.map((a) => [a?.id, a?.status, a?.expires_at, a?.reviewed_at, a?.cover_letter, a?.answers, a?.rejection_reason]), // tujuh kolom yang dibandingkan per persetujuan; `?.` mencegah galat bila elemennya null
  );
}

/**
 * Mengembalikan daftar lama bila isinya sama dengan daftar baru, supaya React tidak menggambar ulang.
 * Generic `<T extends ListedApproval>`: `T` adalah tipe elemen apa pun asalkan punya (minimal) bentuk `ListedApproval`; hasilnya
 * bertipe sama dengan masukan. Mengembalikan REFERENSI lama (`previous`) berarti `setState` menerima objek yang sama, dan
 * React melewatkan render ulang.
 */
/** Daftar yang sama isinya: pakai yang lama supaya React tidak menggambar ulang kartu tanpa alasan. */
export function keepListIfSame<T extends ListedApproval>(previous: readonly T[], next: readonly T[]): readonly T[] {
  // Tanda tangan sama berarti isi tidak berubah: pakai array lama supaya React tidak menggambar ulang. Beda berarti pakai yang baru.
  return approvalListSignature(previous) === approvalListSignature(next) ? previous : next;
}

/**
 * Mengumpulkan id persetujuan yang berstatus "approved" tetapi status agennya belum terbaca karena bacaan pertama masih berjalan.
 * Parameter: `approvals` (daftar persetujuan), `data` (`{ agentLoading?, agent }`; `agent` = peta id -> status agen).
 * Nilai kembali: `Set<string>`; kosong bila bacaan pertama sudah selesai (`agentLoading !== true`).
 * Gunanya: kartu seperti ini sengaja belum ditaruh di tab mana pun supaya tidak "meloncat" tab begitu data tiba.
 */
/**
 * Persetujuan yang sudah disetujui tetapi status agennya belum terbaca karena bacaan pertama masih berjalan (BL-023). Kartu itu belum
 * boleh ditempatkan di tab mana pun: tebakan apa pun (Menunggu atau Riwayat, "Status belum terbaca", "Kedaluwarsa") berganti begitu
 * data tiba, dan kartu yang sebenarnya sudah selesai tampak sebentar sebagai kartu yang perlu tindakan. Persetujuan yang belum
 * disetujui tidak butuh status agen dan tampil seketika.
 */
export function heldApprovalIds(
  approvals: readonly { id?: unknown; status?: unknown }[], // daftar persetujuan di layar; hanya id dan status yang dibaca
  data: { agentLoading?: boolean; agent: Record<string, unknown> }, // agentLoading = bacaan status agen pertama masih berjalan; agent = peta id persetujuan ke status agennya
): Set<string> { // hasil berupa Set (kumpulan id tanpa duplikat)
  // Wadah hasil: id persetujuan yang harus ditahan dulu.
  const held = new Set<string>();
  // Bacaan pertama sudah selesai (atau tidak ada): tidak ada yang perlu ditahan.
  if (data.agentLoading !== true) return held;
  // Telusuri satu per satu persetujuan yang tampil.
  for (const a of approvals) {
    // Tahan hanya persetujuan yang sudah disetujui dan belum punya status agen (`!data.agent[a.id]` = tidak ada entri untuk id itu).
    if (typeof a?.id === "string" && a.status === "approved" && !data.agent[a.id]) held.add(a.id);
  }
  // Kembalikan himpunan id yang ditahan.
  return held;
}

// Teks penanda dan penghitung dipisah dua agar teks "Memuat status..." bisa diuji sendiri (lihat komentar lama tepat di bawah).
// `statusLoadingCountText` adalah fungsi panah (arrow function) yang menyusun kalimat jumlah memakai template literal.
/** Teks penanda bacaan pertama. Dua bagian terpisah: "Memuat status..." berdiri sendiri (dipakai tes), jumlahnya di sampingnya. */
export const STATUS_LOADING_NOTE = "Memuat status...";
export const statusLoadingCountText = (n: number): string => `${n} lamaran yang sudah disetujui sedang diperiksa.`; // pembuat kalimat jumlah; n = banyak lamaran yang masih diperiksa
