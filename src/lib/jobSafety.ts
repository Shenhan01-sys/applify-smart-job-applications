/**
 * ============================================================================================================
 * jobSafety.ts  (src/lib/jobSafety.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * "Pemeriksa kewaspadaan" untuk satu lowongan. Dari teks lowongan (judul, deskripsi, tautan, email, tanggal tayang) ia
 * mencari tanda-tanda yang sering muncul pada penipuan: permintaan biaya, pola perekrutan berjenjang (MLM) atau penghasilan tak
 * wajar, email rekruter dari domain gratis (gmail dan sejenisnya), tautan pendek atau tautan chat langsung, serta lowongan yang
 * terlalu lama tayang (kemungkinan sudah tutup, sering disebut "ghost job"). Hasilnya berupa tingkat risiko (low, caution,
 * high) dan daftar peringatan siap tampil. Semuanya aturan tetap (regex dan daftar kata), BUKAN model AI, jadi hasilnya
 * selalu sama untuk masukan yang sama (deterministik).
 *
 * POSISI DI ALUR APPLIFY
 * Dipakai saat pengguna menelusuri lowongan di /jobs:
 *  - src/components/JobCard.tsx : assessJobSafety(job) untuk lencana dan daftar peringatan pada kartu lowongan,
 *  - src/routes/jobs.tsx        : isHighRiskJob(job) untuk menyembunyikan lowongan berisiko tinggi bila pengguna menyalakan
 *                                 saringan "sembunyikan lowongan berisiko",
 *  - src/lib/offPortal.ts       : memakai tipe JobSafetyReport.
 * File ini memanggil src/lib/emailApply.ts (extractRecruiterEmails) dan src/lib/jobCardData.ts (postedDate). Menurut komentar
 * lama, aturannya dibuat selaras dengan backend/services/job-safety.service.ts. Tes: tests/jobSafety.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Setara Service class di Laravel yang menjalankan beberapa "rule" (mirip Custom Validation Rule) lalu mengumpulkan pesan
 * peringatannya ke sebuah array. Regex di sini mirip `preg_match` di PHP; flag `i` = tidak membedakan huruf besar kecil.
 *
 * DAFTAR ISI
 * - Tipe: SafetyRiskLevel, SafetyFlagCode, JobSafetyFlag, JobFreshnessInfo, JobSafetyReport, JobSafetyInput.
 * - STALE_POSTING_DAYS (30), FREEMAIL_DOMAINS, SHORTLINK_OR_MESSAGING_HOSTS : daftar acuan.
 * - FEE_INDICATOR_RE, FEE_DISCLAIMER_RE, MLM_OR_UNREALISTIC_RE              : regex pola teks.
 * - hasFeeRisk(text), extractUrls(text), hostOf(url)                        : pembantu pribadi.
 * - assessJobFreshness(postedAt, now, savedAt) : hitung umur lowongan.
 * - assessJobSafety(job, now)                  : fungsi utama, hasilkan JobSafetyReport.
 * - isHighRiskJob(job, now)                    : true bila tingkat risiko "high".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa tidak memakai AI untuk mendeteksi penipuan?
 * J: Aturan tetap cepat, gratis, bisa dites dan hasilnya selalu sama. Kelemahannya hanya menangkap pola yang sudah dikenal,
 *    jadi hasilnya berupa "indikasi", bukan vonis. Teks peringatan pun berbunyi "indikasi" dan "pastikan".
 * T: Bagaimana mencegah lowongan resmi yang menulis "tidak dipungut biaya" ikut ditandai?
 * J: Teks dipecah menjadi kalimat (klausa). Sebuah kalimat hanya ditandai bila memuat penanda biaya DAN TIDAK memuat kalimat
 *    penyangkal ("tidak dipungut biaya", "bebas biaya", "waspada penipuan", dst.). Lihat hasFeeRisk.
 * T: Kenapa email gratisan hanya "caution", bukan "high"?
 * J: Banyak usaha kecil yang sah memakai gmail, jadi cukup diberi peringatan. Penipuan biaya dan MLM jauh lebih kuat sebagai
 *    sinyal, jadi diberi "high". Tingkat akhir diambil dari peringatan terparah (lihat riskLevel di assessJobSafety).
 * T: Apa arti "stale"?
 * J: Lowongan lebih dari 30 hari sejak tanggal tayang (atau sejak tersimpan di Applify bila sumber tidak mencantumkan tanggal).
 */

/**
 * Detektor indikasi risiko lowongan (anti-scam, freemail, tautan pendek) dan umur lowongan (ghost job)
 * untuk tampilan halaman Lowongan dan kartu lowongan (47.3 P1-05, P2-05).
 *
 * Selaras deterministik dengan `backend/services/job-safety.service.ts` tanpa memerlukan migrasi DB.
 */
// extractRecruiterEmails: mengambil alamat email rekruter yang tertulis di teks lowongan (menyaring alamat tak berguna seperti
// noreply). Dipakai bila lowongan tidak menyediakan kolom apply_email. Akhiran ".ts" eksplisit supaya bisa dijalankan `node --test`.
import { extractRecruiterEmails } from "./emailApply.ts";
// postedDate: memilih tanggal yang dicetak kartu lowongan (posted_at dulu, lalu created_at), atau null bila keduanya rusak.
// Dipakai agar umur lowongan dihitung dari tanggal yang sama dengan yang dilihat pengguna di kartu.
import { postedDate } from "./jobCardData.ts";

/**
 * SafetyRiskLevel: tiga tingkat risiko akhir. low = tidak ada peringatan berarti, caution = ada hal yang perlu dicek,
 * high = ada sinyal kuat (pungutan biaya atau pola perekrutan tidak wajar). Tipe union: hanya tiga teks itu yang sah.
 */
export type SafetyRiskLevel = "low" | "caution" | "high";
/**
 * SafetyFlagCode: kode tetap tiap jenis peringatan (dipakai sebagai kunci dan untuk tes). Artinya berurutan:
 * permintaan biaya, MLM atau penghasilan tak wajar, email rekruter domain gratis, tautan pendek atau chat langsung,
 * lowongan lama, dan tanggal tayang tidak ada.
 */
export type SafetyFlagCode =
  | "fee_requested"
  | "mlm_or_unrealistic"
  | "freemail_recruiter"
  | "shortlink_or_messaging"
  | "stale_posting"
  | "missing_posted_date";

/**
 * JobSafetyFlag: satu peringatan siap tampil. severity: "high" dan "caution" menaikkan tingkat risiko; "info" hanya
 * informasi (tidak menaikkan). label = judul pendek, detail = penjelasan satu atau dua kalimat untuk pengguna.
 */
export interface JobSafetyFlag {
  code: SafetyFlagCode;
  severity: "caution" | "high" | "info";
  label: string;
  detail: string;
}

/**
 * JobFreshnessInfo: hasil penilaian umur lowongan. status: "fresh" (30 hari atau kurang), "stale" (lebih dari 30 hari),
 * "unknown" (tidak ada tanggal yang valid). ageDays = umur dalam hari (null bila tidak diketahui); label = kalimat
 * peringatan atau null bila tidak perlu.
 */
export interface JobFreshnessInfo {
  status: "fresh" | "stale" | "unknown";
  ageDays: number | null;
  label: string | null;
  /** Asal tanggal: `posted` = tanggal tayang dari sumber; `saved` = tanggal baris disimpan (cadangan yang sama dengan kartu). */
  source?: "posted" | "saved" | null;
}

/** JobSafetyReport: keluaran assessJobSafety. riskLevel = tingkat akhir, flags = semua peringatan, freshness = detail umur lowongan. */
export interface JobSafetyReport {
  riskLevel: SafetyRiskLevel;
  flags: JobSafetyFlag[];
  freshness: JobFreshnessInfo;
}

/**
 * JobSafetyInput: kolom lowongan yang dibaca penilai. Semua opsional dan boleh null, karena baris lowongan dari berbagai
 * sumber (portal, impor off-portal, manual) tidak selalu lengkap. Nama kolom sama dengan tabel jobs.
 */
export interface JobSafetyInput {
  title?: string | null;
  company?: string | null;
  description?: string | null;
  external_url?: string | null;
  url?: string | null;
  apply_url?: string | null;
  apply_email?: string | null;
  posted_at?: string | null;
  /** Cadangan bila posted_at kosong atau tidak valid, sama seperti tanggal yang dicetak kartu lowongan. */
  created_at?: string | null;
}

// Lowongan dianggap "lama" bila umurnya LEBIH DARI 30 hari (lihat `ageDays > STALE_POSTING_DAYS` di assessJobFreshness).
// Kalau diubah: angka ini hanya menggeser batas; teks peringatan di assessJobSafety masih menulis "30 hari" secara
// tertanam, jadi harus ikut disesuaikan agar tidak berbohong.
export const STALE_POSTING_DAYS = 30;

// Daftar domain email gratis. `new Set([...])` = kumpulan nilai unik dengan pencarian cepat (`.has(x)`), setara
// in_array() tetapi lebih cepat untuk daftar besar. Dipakai untuk menandai email rekruter yang bukan email perusahaan.
// Kalau diubah: menambah domain (mis. "icloud.com") membuat email itu ikut diberi peringatan.
const FREEMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.id",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "rocketmail.com",
]);

// Daftar host tautan pendek (bit.ly, tinyurl, dll.) dan layanan chat langsung (WhatsApp, Telegram). Tujuan tautan pendek
// tidak terlihat, dan rekrutmen lewat chat sering dipakai penipu. Dicocokkan persis dengan hostname (tanpa "www.").
const SHORTLINK_OR_MESSAGING_HOSTS = new Set([
  "bit.ly",
  "tinyurl.com",
  "s.id",
  "cutt.ly",
  "rebrand.ly",
  "shorturl.at",
  "t.ly",
  "rb.gy",
  "wa.me",
  "api.whatsapp.com",
  "chat.whatsapp.com",
  "t.me",
  "telegram.me",
]);

// FEE_INDICATOR_RE: regex penanda frasa PERMINTAAN BIAYA. Cara membaca:
//   \b ... \b          = batas kata di kedua ujung (hanya kata utuh yang cocok)
//   ( a | b | c )       = salah satu alternatif, dipisah "|" (atau)
//   \s+                 = satu atau lebih spasi, tab, atau baris baru
//   biaya\s+(pendaftaran|administrasi|admin|seragam|training|pelatihan|tes|test|materai|registrasi) = "biaya" + salah satu jenis biaya
//   uang\s+(pendaftaran|jaminan|muka|deposit)    = "uang pendaftaran", "uang muka", dst.
//   wajib\s+(transfer|membayar|bayar)            = "wajib transfer", "wajib bayar"
//   transfer\s+(uang|biaya|dana), rekening\s+pribadi, bayar\s+di\s+muka, deposit\s+awal, dipungut\s+biaya = frasa lain
//   flag i (di akhir)   = huruf besar kecil tidak dibedakan
const FEE_INDICATOR_RE =
  /\b(biaya\s+(pendaftaran|administrasi|admin|seragam|training|pelatihan|tes|test|materai|registrasi)|uang\s+(pendaftaran|jaminan|muka|deposit)|wajib\s+(transfer|membayar|bayar)|transfer\s+(uang|biaya|dana)|rekening\s+pribadi|bayar\s+di\s+muka|deposit\s+awal|dipungut\s+biaya)\b/i;

// FEE_DISCLAIMER_RE: regex frasa PENYANGKALAN biaya ("tidak dipungut biaya", "bebas biaya", "waspada penipuan"), yang
// biasa ditulis perusahaan resmi. Bagian yang perlu dijelaskan:
//   tidak\s+(pernah\s+)?(dipungut|memungut|dikenakan|ada|meminta) = "tidak" + ("pernah" opsional, tanda ? setelah kelompok) + kata kerja
//   tanpa\s+(dipungut\s+)?biaya  = "tanpa biaya" atau "tanpa dipungut biaya"
//   hati-?hati\s+penipuan         = tanda "-?" artinya tanda hubung boleh ada boleh tidak ("hati-hati" atau "hatihati")
//   gratis, free of charge, no fee, bebas biaya, dilarang meminta, bukan untuk dipungut = frasa sejenis
const FEE_DISCLAIMER_RE =
  /\b(tidak\s+(pernah\s+)?(dipungut|memungut|dikenakan|ada|meminta)|tanpa\s+(dipungut\s+)?biaya|bebas\s+biaya|gratis|free\s+of\s+charge|no\s+fee|waspada\s+penipuan|hati-?hati\s+penipuan|dilarang\s+meminta|bukan\s+untuk\s+dipungut)\b/i;

// MLM_OR_UNREALISTIC_RE: regex pola perekrutan berjenjang atau klaim penghasilan tidak wajar. Bagian rumit:
//   tanpa\s+ijazah[^.\n]{0,40}(gaji|penghasilan)\s*(rp\s*)?(1\d|2\d|3\d|5\d)\s*(jt|juta)
//     = "tanpa ijazah", lalu 0 sampai 40 karakter apa pun KECUALI titik dan baris baru ([^.\n]{0,40}, tanda ^ di dalam kurung siku
//       berarti "selain"), lalu "gaji" atau "penghasilan", spasi opsional (\s*), "rp" opsional, angka dua digit yang berawalan
//       1, 2, 3, atau 5 (\d = satu digit; jadi 10-39 dan 50-59), lalu "jt" atau "juta". Contoh cocok: "tanpa ijazah gaji 25 juta".
//   penghasilan\s+(puluhan|ratusan)\s+juta\s+per\s*(hari|minggu) = "penghasilan puluhan juta per hari"
//   member get member, rekrut downline, skema piramida, modal awal rp = frasa khas MLM atau investasi bodong
const MLM_OR_UNREALISTIC_RE =
  /\b(member\s+get\s+member|rekrut\s+downline|skema\s+piramida|modal\s+awal\s+rp|tanpa\s+ijazah[^.\n]{0,40}(gaji|penghasilan)\s*(rp\s*)?(1\d|2\d|3\d|5\d)\s*(jt|juta)|penghasilan\s+(puluhan|ratusan)\s+juta\s+per\s*(hari|minggu))\b/i;

/**
 * hasFeeRisk: apakah teks lowongan memuat permintaan biaya yang TIDAK disangkal?
 *
 * Parameter: text (judul + deskripsi digabung). Nilai kembali: boolean.
 * Langkah kerja
 * 1. Teks kosong -> false.
 * 2. Pecah teks menjadi klausa (kalimat) di setiap baris baru, titik, tanda seru, tanda tanya, atau titik koma (regex
 *    /[\n.!?;]+/ = satu atau lebih karakter pemisah berturut-turut).
 * 3. Untuk tiap klausa: tidak ada penanda biaya -> lewati; ada penanda biaya TETAPI klausa yang sama memuat penyangkalan -> lewati;
 *    selain itu -> true (langsung berhenti).
 * 4. Tidak ada klausa yang memenuhi -> false.
 * Kasus tepi: penyangkal di kalimat LAIN tidak membatalkan penanda biaya (hanya penyangkal di klausa yang sama). Karena titik juga
 * memecah angka seperti "Rp 200.000", klausanya terpotong, tetapi frasa "wajib transfer" tetap berada di potongan pertama.
 * Efek samping: tidak ada. Kalau diubah: bila pemeriksaan per klausa diganti pemeriksaan seluruh teks, satu kata "gratis" di
 * mana pun akan membatalkan semua penanda biaya dan penipuan lolos lebih mudah.
 */
function hasFeeRisk(text: string): boolean {
  if (!text) return false;
  const clauses = text.split(/[\n.!?;]+/);
  for (const clause of clauses) {
    if (!FEE_INDICATOR_RE.test(clause)) continue;
    if (FEE_DISCLAIMER_RE.test(clause)) continue;
    return true;
  }
  return false;
}

/**
 * extractUrls: mengambil semua tautan http atau https dari sebuah teks.
 *
 * Regex /https?:\/\/[^\s<>"'\])}`]+/gi dibaca: "http" + "s" opsional (s?) + "://" (garis miring ditulis \/ karena "/"
 * adalah pembatas literal regex), lalu SATU ATAU LEBIH karakter yang BUKAN spasi, <, >, tanda petik, kurung tutup, kurung
 * kurawal tutup, atau backtick ([^...]+). Flag g = ambil semua kecocokan, i = abaikan huruf besar kecil.
 * Lalu tiap tautan dirapikan: tanda baca di ujung ([.,;:!?)]+$) dibuang karena biasanya bagian kalimat, bukan tautan.
 * `?? []` = bila tidak ada kecocokan (match mengembalikan null), pakai array kosong. Nilai kembali: string[]. Efek samping: tidak ada.
 */
function extractUrls(text: string): string[] {
  if (!text) return [];
  return (text.match(/https?:\/\/[^\s<>"'\])}`]+/gi) ?? []).map((u) => u.replace(/[.,;:!?)]+$/, ""));
}

/**
 * hostOf: mengambil nama host dari sebuah tautan (huruf kecil, tanpa awalan "www."), atau "" bila tautan tidak sah.
 * Contoh: "https://www.Bit.ly/abc" menjadi "bit.ly". `new URL(...)` melempar galat bila teks bukan URL sah, maka dibungkus
 * try/catch. Regex /^www\./ = awalan "www." di awal teks. Efek samping: tidak ada.
 */
function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * assessJobFreshness: menilai apakah lowongan masih segar atau sudah lama.
 *
 * Parameter
 * - postedAt: tanggal tayang dari sumber (teks ISO, boleh kosong).
 * - now: "sekarang" sebagai Date; bawaan `new Date()`. Dijadikan parameter agar tes bisa memakai tanggal tetap.
 * - savedAt: tanggal lowongan tersimpan di Applify (created_at), cadangan bila tanggal tayang kosong atau rusak.
 * Nilai kembali: JobFreshnessInfo.
 *
 * Langkah kerja
 * 1. Cari tanggal tayang lewat postedDate; bila gagal, tanggal simpan.
 * 2. Keduanya tidak ada -> status "unknown" dengan label "Tanggal tayang tidak tercantum".
 * 3. Umur dalam hari = (sekarang - tanggal) / 86.400.000 milidetik per hari, dibulatkan ke bawah, minimal 0 (tanggal di masa depan
 *    tidak menghasilkan umur negatif).
 * 4. Umur LEBIH DARI 30 hari -> "stale" dengan label "Tayang N hari lalu" atau, bila tanggalnya dari simpan, "Tersimpan N hari lalu"
 *    (tidak mengaku "tayang" karena tanggal tayang sebenarnya tidak diketahui). Selain itu "fresh".
 * Efek samping: tidak ada. Kalau diubah: bila `>` diganti `>=`, lowongan berumur tepat 30 hari ikut ditandai lama. Bila
 * 86_400_000 diganti, umur dalam hari menjadi salah skala.
 */
export function assessJobFreshness(
  postedAt: string | null | undefined,
  now: Date = new Date(),
  savedAt?: string | null,
): JobFreshnessInfo {
  // Tanggal yang dihitung harus tanggal yang dicetak kartu (postedDate: posted_at, lalu created_at).
  const posted = postedDate({ posted_at: postedAt });
  const shown = posted ?? postedDate({ created_at: savedAt });
  if (!shown) {
    return { status: "unknown", ageDays: null, label: "Tanggal tayang tidak tercantum", source: null };
  }
  const source = posted ? "posted" : "saved";
  // 86_400_000 = 24 jam x 60 menit x 60 detik x 1000 milidetik (garis bawah hanya pemisah angka agar mudah dibaca).
  const ageDays = Math.max(0, Math.floor((now.getTime() - shown.getTime()) / 86_400_000));
  if (ageDays > STALE_POSTING_DAYS) {
    // Dari tanggal simpan, jangan mengaku "tayang": tanggal tayang sebenarnya tidak diketahui.
    const label =
      source === "posted"
        ? `Tayang ${ageDays} hari lalu (mungkin sudah tutup)`
        : `Tersimpan ${ageDays} hari lalu (mungkin sudah tutup)`;
    return { status: "stale", ageDays, label, source };
  }
  return { status: "fresh", ageDays, label: null, source };
}

/**
 * assessJobSafety: FUNGSI UTAMA. Menilai satu lowongan dan mengembalikan laporan risiko lengkap.
 *
 * Parameter: job (JobSafetyInput), now (Date; bawaan sekarang, dijadikan parameter agar bisa dites). Nilai kembali: JobSafetyReport.
 * Langkah kerja
 * 1. Gabungkan judul dan deskripsi menjadi satu teks (`combined`) untuk dicari polanya.
 * 2. Cek pungutan biaya (hasFeeRisk) -> peringatan "fee_requested" (high).
 * 3. Cek pola MLM atau penghasilan tak wajar (MLM_OR_UNREALISTIC_RE) -> "mlm_or_unrealistic" (high).
 * 4. Tentukan email rekruter: kolom apply_email bila terisi, jika tidak email pertama yang ditemukan di deskripsi. Bila domainnya
 *    termasuk FREEMAIL_DOMAINS -> "freemail_recruiter" (caution).
 * 5. Kumpulkan semua tautan (external_url, url, apply_url, plus tautan di deskripsi). Bila ada host yang termasuk
 *    SHORTLINK_OR_MESSAGING_HOSTS -> "shortlink_or_messaging" (caution).
 * 6. Nilai umur lowongan (assessJobFreshness): "stale" -> "stale_posting" (caution); "unknown" -> "missing_posted_date" (info).
 * 7. Tingkat akhir diambil dari peringatan terparah: ada "high" -> high; jika tidak ada tetapi ada "caution" -> caution; selain itu low.
 *    Peringatan "info" tidak menaikkan tingkat.
 * Efek samping: tidak ada (tidak mengubah `job`, tidak ada jaringan). Kalau diubah: urutan peringatan di array `flags` menentukan
 * urutan tampil di kartu. Menaikkan severity "freemail_recruiter" ke "high" membuat lowongan dengan email gmail ikut tersembunyi
 * saat saringan "sembunyikan lowongan berisiko" menyala.
 */
export function assessJobSafety(job: JobSafetyInput, now: Date = new Date()): JobSafetyReport {
  // `job.title ?? ""` : nilai null atau undefined diganti teks kosong; String(...) memastikan hasilnya teks.
  const title = String(job.title ?? "");
  const desc = String(job.description ?? "");
  // Template literal dengan "\n" (baris baru) agar akhir judul dan awal deskripsi tidak menyatu menjadi kata palsu.
  const combined = `${title}\n${desc}`.trim();
  const flags: JobSafetyFlag[] = [];

  if (hasFeeRisk(combined)) {
    flags.push({
      code: "fee_requested",
      severity: "high",
      label: "Indikasi pungutan biaya",
      detail: "Teks lowongan menyebut biaya pendaftaran, admin, atau transfer. Rekrutmen resmi tidak memungut biaya dari pelamar.",
    });
  }

  if (MLM_OR_UNREALISTIC_RE.test(combined)) {
    flags.push({
      code: "mlm_or_unrealistic",
      severity: "high",
      label: "Pola perekrutan tidak wajar",
      detail: "Teks lowongan mengandung pola modal awal, rekrut downline, atau klaim penghasilan tidak wajar.",
    });
  }

  // Rantai `||` mengambil nilai pertama yang tidak kosong: apply_email (bila teks tidak kosong), kalau tidak email pertama
  // di deskripsi (`[0]` = elemen pertama; undefined bila array kosong), kalau tidak null.
  const email = (typeof job.apply_email === "string" && job.apply_email.trim()) || extractRecruiterEmails(desc, 1)[0] || null;
  if (email) {
    // split("@")[1] = bagian sesudah "@" (domain). `?? ""` menjaga agar tidak undefined bila "@" tidak ada.
    const domain = email.toLowerCase().split("@")[1] ?? "";
    if (FREEMAIL_DOMAINS.has(domain)) {
      flags.push({
        code: "freemail_recruiter",
        severity: "caution",
        label: "Email rekruter domain gratis",
        detail: `Alamat tujuan memakai domain gratis (${domain}). Pastikan identitas perusahaan sebelum mengirim data sensitif.`,
      });
    }
  }

  // Spread `...` memasukkan isi dua array ke satu array. `(u): u is string =>` adalah TYPE GUARD (penjaga tipe): bila fungsi
  // mengembalikan true, TypeScript menganggap `u` bertipe string, sehingga hasil filter bertipe string[] (bukan (string | null | undefined)[]).
  const urls = [
    ...[job.external_url, job.url, job.apply_url].filter((u): u is string => typeof u === "string" && u.trim() !== ""),
    ...extractUrls(desc),
  ];
  // map(hostOf) mengubah tiap tautan menjadi hostname; find mengambil yang PERTAMA bernilai tidak kosong dan terdaftar berisiko.
  const riskyHost = urls.map(hostOf).find((h) => h && SHORTLINK_OR_MESSAGING_HOSTS.has(h));
  if (riskyHost) {
    flags.push({
      code: "shortlink_or_messaging",
      severity: "caution",
      label: "Tautan pendek atau chat langsung",
      detail: `Lowongan mengarahkan ke ${riskyHost}. Periksa tujuan tautan dan hindari mengirim data sensitif (KTP atau OTP) lewat chat.`,
    });
  }

  const freshness = assessJobFreshness(job.posted_at, now, job.created_at);
  if (freshness.status === "stale") {
    flags.push({
      code: "stale_posting",
      severity: "caution",
      label: `Lowongan lama (${freshness.ageDays} hari)`,
      detail:
        freshness.source === "saved"
          ? "Sumber tidak mencantumkan tanggal tayang; umur dihitung dari tanggal lowongan tersimpan di Applify (tanggal yang tampil di kartu), jadi lowongan ini sudah ada lebih dari 30 hari. Pastikan posisi masih dibuka sebelum melamar."
          : "Lowongan sudah tayang lebih dari 30 hari; pastikan posisi masih dibuka sebelum melamar.",
    });
  } else if (freshness.status === "unknown") {
    flags.push({
      code: "missing_posted_date",
      severity: "info",
      label: "Tanggal tayang tidak tercantum",
      detail: "Sumber lowongan tidak mencantumkan tanggal terbit.",
    });
  }

  // Ternary bersarang: periksa "high" dulu, lalu "caution", selain itu "low". `some` = true bila SETIDAKNYA satu elemen memenuhi syarat.
  const riskLevel: SafetyRiskLevel = flags.some((f) => f.severity === "high")
    ? "high"
    : flags.some((f) => f.severity === "caution")
      ? "caution"
      : "low";

  return { riskLevel, flags, freshness };
}

/**
 * isHighRiskJob: jalan pintas yang mengembalikan true bila tingkat risiko lowongan "high". Dipakai src/routes/jobs.tsx
 * (`hideRiskyJobs && isHighRiskJob(job)`) untuk menyembunyikan lowongan berisiko tinggi dari daftar. Efek samping: tidak ada.
 * Kalau diubah: menyamakan dengan `!== "low"` membuat lowongan berstatus "caution" (mis. email gmail) ikut tersembunyi.
 */
/** True bila lowongan memiliki sinyal risiko tinggi (pungutan biaya atau pola perekrutan tidak wajar). */
export function isHighRiskJob(job: JobSafetyInput, now: Date = new Date()): boolean {
  return assessJobSafety(job, now).riskLevel === "high";
}
