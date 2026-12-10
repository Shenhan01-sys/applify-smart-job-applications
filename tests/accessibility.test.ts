// TES AKSESIBILITAS dan pola UI dasar. Jenis: pembaca teks (regex atas source), tanpa DOM dan tanpa browser.
// Yang dibaca: src/styles.css, seluruh file .ts dan .tsx di folder src, serta beberapa komponen yang disebut per tes.
// Cara jalan: `node --test tests/accessibility.test.ts` (node:test bawaan Node; TypeScript dibaca langsung oleh Node).
// Konsep: tes ini tidak menjalankan aplikasi. Ia membaca file sebagai string lalu memeriksa dengan regex,
// mirip tes PHPUnit yang memanggil file_get_contents() pada Blade lalu assertMatchesRegularExpression().
// Kalau diubah: bila aturan di CSS atau komponen dilanggar, regex tidak cocok dan tes ini gagal sebelum rilis.
// Daftar isi: gaya global (CSS), batas ukuran teks, larangan modal buatan sendiri, halaman Mode Anonim, tombol sakelar.
import { test } from "node:test"; // `test` mendaftarkan satu kasus uji (padanan `it()` di Pest, method test di PHPUnit)
import assert from "node:assert/strict"; // assert mode strict: perbandingan tanpa konversi tipe (padanan assertSame di PHPUnit)
import { readFileSync, readdirSync, statSync } from "node:fs"; // fungsi file system Node: baca file, daftar isi folder, info file
import { join } from "node:path"; // `join` menyambung potongan path secara aman antar-OS

// Pembantu: baca file source relatif terhadap file tes ini, hasilnya string UTF-8.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Landing page dan popup waitinglist sengaja dipertahankan dengan desain asli atas keputusan Hans (2026-11-19).
// Aturan teks minimal dan modal Radix diberlakukan untuk halaman aplikasi, bukan untuk landing ini.
// Daftar dua file landing yang dikecualikan dari aturan UI (keputusan desain, lihat komentar di atas).
const LANDING_DESAIN_ASLI = ["/src/routes/index.tsx", "/src/components/WaitinglistPopup.tsx"];
// Benar bila path file berakhir dengan salah satu path landing di atas.
const isLanding = (f: string) => LANDING_DESAIN_ASLI.some((x) => f.endsWith(x));

// Menelusuri folder secara rekursif dan mengumpulkan file .ts/.tsx/.css ke `out`.
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) { // satu nama entri (file atau subfolder) di dalam folder
    const p = join(dir, name); // path lengkap entri
    if (statSync(p).isDirectory()) walk(p, out); // subfolder: telusuri lagi (rekursi)
    else if (/\.(tsx?|css)$/.test(name)) out.push(p); // file kode atau CSS: dimasukkan ke hasil
  }
  return out; // kembalikan semua path yang terkumpul
}

// Yang dijamin: CSS global menghormati prefers-reduced-motion, fokus keyboard terlihat, dan input 16px di ponsel.
// Bug yang dicegah: pengguna dengan gangguan gerak atau pengguna iPhone (zoom otomatis saat font input < 16px).
test("gaya global: prefers-reduced-motion, fokus keyboard terlihat, kolom 16px di ponsel", () => {
  const css = read("../src/styles.css"); // isi seluruh styles.css sebagai satu string
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 0\.01ms !important/); // ada blok reduced-motion yang memperpendek animasi jadi 0,01 ms
  assert.match(css, /animation-iteration-count: 1 !important/); // iterasi animasi dipaksa 1 kali di mode reduced-motion
  assert.match(css, /\.animate-popUI \{ animation: none !important; opacity: 1 !important; \}/); // kelas animate-popUI dimatikan total di mode reduced-motion
  assert.match(css, /:focus-visible \{\s*outline: 3px solid/); // ada gaya :focus-visible dengan garis tebal 3px agar fokus keyboard terlihat
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*font-size: 16px/); // di layar <= 767px font input 16px (mencegah zoom otomatis iOS)
});

// Yang dijamin: tidak ada teks Tailwind text-[8px] sampai text-[11px] di kode aplikasi (terlalu kecil dibaca).
// Input: semua file di src/. Hasil diharapkan: daftar pelanggar kosong.
test("tidak ada teks di bawah 12px (text-[8..11px]) di kode aplikasi", () => {
  const offenders: string[] = []; // penampung path file yang melanggar
  for (const f of walk(new URL("../src", import.meta.url).pathname)) { // telusuri seluruh folder src
    if (f.includes("/components/ui/") || isLanding(f)) continue; // shadcn bawaan pustaka; landing desain asli
    const src = readFileSync(f, "utf8"); // baca isi file
    if (/text-\[(8|9|10|11)px\]/.test(src)) offenders.push(f.replace(/.*\/src\//, "src/")); // regex mencari kelas ukuran 8-11px; bila ada, catat path-nya
  }
  assert.deepEqual(offenders, []); // deepEqual ke array kosong: gagal dan mencetak daftar pelanggar bila ada
});

// Yang dijamin: semua dialog memakai Radix (Dialog/Sheet) yang sudah mengurus fokus dan tombol Esc.
// Bug yang dicegah: modal buatan sendiri (div fixed inset-0) tanpa perangkap fokus dan tanpa aria.
test("tidak ada modal buatan sendiri: semua dialog memakai Radix (Dialog atau Sheet)", () => {
  for (const f of ["../src/components/AIApplyModal.tsx", "../src/routes/applications.tsx", "../src/components/ApprovalReviewModal.tsx"]) { // tiga komponen yang wajib memakai dialog Radix
    assert.match(read(f), /@\/components\/ui\/dialog/, f); // file harus mengimpor komponen dialog shadcn; argumen terakhir = pesan bila gagal
  }
  assert.match(read("../src/components/app/AppShell.tsx"), /@\/components\/ui\/sheet/); // AppShell (menu samping ponsel) wajib memakai komponen sheet
  for (const f of walk(new URL("../src", import.meta.url).pathname)) { // semua file src diperiksa satu per satu
    if (f.includes("/components/ui/") || !f.endsWith(".tsx") || isLanding(f)) continue; // lewati komponen ui bawaan, file non-tsx, dan landing
    assert.doesNotMatch(readFileSync(f, "utf8"), /fixed inset-0/, `${f} masih memakai overlay buatan sendiri`); // doesNotMatch: tidak boleh ada kelas `fixed inset-0` (overlay buatan sendiri)
  }
});

// Yang dijamin: halaman Mode Anonim jujur, hanya menjanjikan pratinjau karena fiturnya belum ada.
test("Mode Anonim: halaman hanya menjanjikan pratinjau, bukan fitur yang belum ada", () => {
  const src = read("../src/routes/blind-mode.tsx"); // isi route blind-mode
  assert.doesNotMatch(src, /Blind Merit|Recruiter melihat|identitas dibuka setelah shortlist|agen otomatis menyesuaikan/); // klaim fitur yang belum ada tidak boleh muncul
  assert.match(src, /baru berupa pratinjau|Segera hadir/); // harus ada kata "baru berupa pratinjau" atau "Segera hadir"
  assert.match(src, /to="\/profile"/); // harus ada tautan ke /profile
});

// Yang dijamin: tombol geser (toggle) dapat dibaca pembaca layar lewat role=switch dan aria-checked.
test("sakelar: semua tombol geser memakai role=switch dengan aria-checked", () => {
  const src = read("../src/routes/automation-settings.tsx"); // isi halaman pengaturan otomasi
  assert.match(src, /role="switch"/); // elemen berperan sakelar
  assert.match(src, /aria-checked=\{checked\}/); // status hidup/mati diumumkan lewat aria-checked
  assert.match(src, /htmlFor=\{id\}/); // label terhubung ke kontrol lewat htmlFor
});
