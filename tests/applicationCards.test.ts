// TES kartu Lamaran Saya: tanggal dibuat, penanda lamaran kembar, dan teks cadangan judul atau perusahaan.
// Menguji: src/lib/applicationCards.ts (formatCreated, duplicateApplications, duplicateLabel, jobDisplay) dan teks src/routes/applications.tsx.
// Jenis: unit + pembacaan teks. Cara jalan: `node --test tests/applicationCards.test.ts`. Zona waktu dipaku ke Asia/Jakarta agar tes stabil di mesin mana pun.
// Padanan Laravel: tes accessor Eloquent dan pengelompokan Collection (groupBy) untuk menandai baris kembar.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
// Teks cadangan, penanda kembar, format tanggal, dan penampil judul/perusahaan.
import { NO_COMPANY_LABEL, NO_TITLE_LABEL, duplicateApplications, duplicateLabel, formatCreated, jobDisplay } from "../src/lib/applicationCards.ts";

// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
// Zona waktu tetap supaya jam yang tercetak tidak bergantung mesin.
const TZ = "Asia/Jakarta";

// Uji E2E klik 20 November 2026 (temuan 18): dua kartu berjudul sama di satu kolom tidak bisa dibedakan.

// Yang dijamin: tanggal ditulis singkat dengan jam; kosong bila tanggal tak terbaca.
test("temuan 18: formatCreated menulis tanggal dan jam singkat, kosong bila tanggal tidak terbaca", () => {
  assert.equal(formatCreated("2026-11-20T16:10:00Z", TZ), "20 Nov, 23.10"); // 16.10 UTC menjadi 23.10 WIB
  assert.equal(formatCreated("2026-11-20T23:05:00Z", TZ), "21 Nov, 06.05"); // melewati tengah malam: ganti hari
  assert.equal(formatCreated("bukan tanggal", TZ), ""); // teks bukan tanggal: kosong
  assert.equal(formatCreated(null, TZ), ""); // null: kosong
  assert.equal(formatCreated(undefined, TZ), "");
});

// Yang dijamin: dua lamaran untuk lowongan yang sama diberi nomor menurut waktu dibuat, bukan urutan daftar.
test("temuan 18: dua lamaran untuk lowongan yang sama diberi urutan menurut waktu dibuat, bukan menurut urutan daftar", () => {
  // daftar dari server terbaru lebih dulu
  const apps = [ // tiga lamaran: dua kembar (a dan b), satu lain (c)
    { id: "b", created_at: "2026-11-20T16:10:00Z", job_id: "j1", title: "Strategic Account Executive", company: "Datadog" },
    { id: "a", created_at: "2026-11-20T15:20:00Z", job_id: "j1", title: "Strategic Account Executive", company: "Datadog" },
    { id: "c", created_at: "2026-11-20T15:30:00Z", job_id: "j2", title: "Web3 Developer", company: "Acme" },
  ];
  const d = duplicateApplications(apps, TZ); // hitung penanda kembar
  assert.deepEqual(d.get("a"), { position: 1, total: 2, created: "20 Nov, 22.20" }); // a dibuat lebih dulu: nomor 1 dari 2
  assert.deepEqual(d.get("b"), { position: 2, total: 2, created: "20 Nov, 23.10" }); // b nomor 2 dari 2
  // kartu tanpa kembaran tidak diberi apa pun
  assert.equal(d.has("c"), false); // kartu tanpa kembaran tidak diberi apa pun
  assert.equal(d.size, 2); // hanya dua entri
  assert.equal(duplicateLabel(d.get("b")!), "Lamaran ke-2 dari 2 · dibuat 20 Nov, 23.10"); // label teks lengkap untuk kartu b
});

// Yang dijamin: lowongan sama dikenali dari judul dan perusahaan (huruf besar-kecil dan spasi diabaikan), walau job_id berbeda.
test("temuan 18: lowongan yang sama dikenali dari judul dan perusahaan (huruf besar-kecil dan spasi diabaikan), walau job_id beda", () => {
  const d = duplicateApplications( // tiga lamaran
    [
      { id: "1", created_at: "2026-11-01T01:00:00Z", job_id: "j1", title: "Data Analyst", company: "Gojek" },
      { id: "2", created_at: "2026-11-02T01:00:00Z", job_id: "j9", title: "  data  analyst ", company: "GOJEK" },
      { id: "3", created_at: "2026-11-03T01:00:00Z", job_id: "j1", title: "Data Analyst", company: "Tokopedia" },
    ],
    TZ,
  );
  assert.deepEqual([...d.keys()].sort(), ["1", "2"]); // hanya 1 dan 2 yang kembar (3 beda perusahaan)
  assert.equal(d.get("1")?.position, 1); // yang lebih dulu nomor 1
  assert.equal(d.get("2")?.position, 2); // yang lebih baru nomor 2
});

// Yang dijamin: tanggal tak terbaca ditaruh di akhir; kartu tanpa judul memakai id lowongan.
test("temuan 18: tiga lamaran, tanggal tak terbaca di akhir, kartu tanpa judul memakai id lowongan", () => {
  const d = duplicateApplications( // x tanpa tanggal, y dan z bertanggal
    [
      { id: "x", created_at: null, title: "Writer", company: "Kompas" },
      { id: "y", created_at: "2026-11-05T01:00:00Z", title: "Writer", company: "Kompas" },
      { id: "z", created_at: "2026-11-04T01:00:00Z", title: "Writer", company: "Kompas" },
    ],
    TZ,
  );
  assert.deepEqual([d.get("z")?.position, d.get("y")?.position, d.get("x")?.position], [1, 2, 3]); // urutan: z (paling lama), y, lalu x yang tanpa tanggal
  assert.equal(d.get("x")?.total, 3); // total tiga
  assert.equal(d.get("x")?.created, ""); // tanggal kosong
  assert.equal(duplicateLabel(d.get("x")!), "Lamaran ke-3 dari 3"); // label tanpa teks "dibuat"
  // tanpa judul dan perusahaan: dua lamaran dengan job_id sama dianggap satu lowongan, id lowongan beda tidak
  const noTitle = duplicateApplications([ // tanpa judul dan perusahaan, hanya job_id
    { id: "p", job_id: "j1", created_at: "2026-11-01T00:00:00Z" },
    { id: "q", job_id: "j1", created_at: "2026-11-02T00:00:00Z" },
    { id: "r", job_id: "j2", created_at: "2026-11-02T00:00:00Z" },
  ], TZ);
  assert.deepEqual([...noTitle.keys()].sort(), ["p", "q"]); // p dan q (job_id sama) kembar, r tidak
  assert.equal(duplicateApplications([], TZ).size, 0); // daftar kosong menghasilkan peta kosong
});

// Yang dijamin: papan dan daftar memasang baris pembeda hanya lewat peta duplicates, tanpa mengubah kartu lain.
test("temuan 18: papan dan daftar memasang baris pembeda hanya lewat duplicates, tanpa mengubah kartu lain", () => {
  const src = read("../src/routes/applications.tsx"); // baca source halaman
  assert.match(src, /const duplicates = useMemo\(\s*\n\s*\(\) => duplicateApplications\(applications\.map/); // peta dihitung sekali dengan useMemo
  assert.equal([...src.matchAll(/duplicate=\{duplicates\.get\(app\.id\)\}/g)].length, 3, "kartu papan, daftar layar sempit, daftar utama"); // dipasang di tiga tempat: papan, daftar layar sempit, daftar utama
  assert.match(src, /<DuplicateNote info=\{duplicate\} className="mt-1 leading-snug" \/>/); // komponen catatan kecil
  assert.match(src, /if \(!info\) return null;/); // tanpa kembaran: tidak merender apa pun
  // kecil dan pudar, bukan lencana
  assert.match(src, /text-xs text-muted-foreground\/80/);
});

// Uji E2E 24 November 2026: kartu berjudul "Lowongan" dan "Perusahaan". Penyebabnya RLS tabel jobs (hanya status active):
// lamaran untuk lowongan yang sudah closed kembali dengan jobs: null.
// Yang dijamin: judul dan perusahaan dari join dipakai apa adanya (dirapikan), bukan teks cadangan.
test("jobDisplay: judul dan perusahaan dari join dipakai apa adanya (dirapikan), bukan teks cadangan", () => {
  assert.deepEqual(jobDisplay({ title: "  Data Scientist Intern ", company: "GoToGroup" }), { title: "Data Scientist Intern", company: "GoToGroup", known: true }); // spasi di judul dipangkas, known true
});

// Yang dijamin: bila lowongan tidak terbawa join atau kolom kosong, dipakai teks cadangan yang jelas.
test("jobDisplay: lowongan tidak terbawa join atau kolomnya kosong -> teks cadangan yang jelas, bukan 'Lowongan' atau 'Perusahaan'", () => {
  for (const job of [null, undefined, {}, { title: "", company: "" }, { title: "   ", company: null }, { title: 5, company: {} }]) { // enam bentuk data buruk
    const d = jobDisplay(job as any); // ubah menjadi tampilan
    assert.equal(d.title, NO_TITLE_LABEL); // judul cadangan
    assert.equal(d.company, NO_COMPANY_LABEL); // perusahaan cadangan
    assert.equal(d.known, false); // ditandai tidak dikenal
  }
  assert.equal(NO_TITLE_LABEL, "Lowongan tanpa judul"); // teks cadangan judul tepat ini
  assert.notEqual(NO_TITLE_LABEL, "Lowongan"); // bukan kata polos "Lowongan"
  assert.notEqual(NO_COMPANY_LABEL, "Perusahaan"); // bukan kata polos "Perusahaan"
  // judul ada, perusahaan kosong: judul asli tetap tampil
  assert.deepEqual(jobDisplay({ title: "Web3 Developer", company: "" }), { title: "Web3 Developer", company: NO_COMPANY_LABEL, known: true }); // judul ada, perusahaan kosong: judul asli tetap tampil
});

// Yang dijamin: kartu, baris, seretan, pembaca layar, dan jendela detail memakai jobDisplay.
test("Lamaran Saya: kartu, baris, seretan, pembaca layar, dan jendela detail memakai jobDisplay, tanpa teks 'Lowongan' atau 'Perusahaan' polos", () => {
  const src = read("../src/routes/applications.tsx"); // baca source halaman
  assert.match(src, /import \{[^}]*\bjobDisplay\b[^}]*\} from "@\/lib\/applicationCards"/); // jobDisplay diimpor
  assert.doesNotMatch(src, /\|\| "(Lowongan|Perusahaan|Posisi|Lamaran)"/); // tidak ada lagi teks cadangan polos seperti "Lowongan"
  assert.ok(src.split("jobDisplay(").length - 1 >= 9); // jobDisplay dipanggil minimal sembilan kali
});

// Yang dijamin: lamaran kembar tetap dikenali walau lowongan tersembunyi (jobs null): kuncinya job_id.
test("kembaran tetap dikenali walau lowongannya tersembunyi (jobs null): kuncinya job_id", () => {
  const d = duplicateApplications([ // tiga lamaran tanpa judul dan perusahaan
    { id: "a", created_at: "2026-11-20T15:20:00Z", job_id: "j1", title: undefined, company: undefined },
    { id: "b", created_at: "2026-11-20T16:10:00Z", job_id: "j1", title: undefined, company: undefined },
    { id: "c", created_at: "2026-11-20T16:10:00Z", job_id: "j2", title: undefined, company: undefined },
  ], TZ);
  assert.deepEqual([...d.keys()].sort(), ["a", "b"]); // a dan b (job_id sama) kembar
});
