// TES keadaan kosong tab "Menunggu" di halaman Persetujuan: belum pernah ada lamaran versus semua sudah diperiksa.
// Menguji: src/lib/approvalsEmpty.ts (pendingEmptyState dan teks) dan teks src/routes/approvals.tsx. Jenis: unit + pembacaan teks.
// Cara jalan: `node --test tests/approvalsEmpty.test.ts`. Bug yang dicegah: pesan "semua sudah diperiksa" muncul untuk pengguna baru yang belum punya apa pun.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
// Teks dan fungsi penentu keadaan kosong.
import {
  ALL_CHECKED_BODY,
  ALL_CHECKED_TITLE,
  NEVER_HAD_ANY_BODY,
  NEVER_HAD_ANY_TITLE,
  pendingEmptyState,
} from "../src/lib/approvalsEmpty.ts";

// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Yang dijamin: tanpa riwayat = belum pernah ada; dengan riwayat = semua sudah diperiksa.
test("tab Menunggu kosong: tanpa riwayat = belum pernah ada, dengan riwayat = semua sudah diperiksa", () => {
  const never = pendingEmptyState(0); // jumlah riwayat 0
  assert.equal(never.kind, "never_had_any"); // jenis never_had_any
  assert.equal(never.title, "Belum ada lamaran yang menunggu persetujuan"); // judul belum ada lamaran menunggu
  assert.match(never.body, /Jalankan pencarian lowongan dulu/); // isi menyarankan menjalankan pencarian lowongan
  assert.doesNotMatch(never.title + never.body, /Semua sudah diperiksa|sudah kamu periksa/i); // tidak ada kata "semua sudah diperiksa"

  for (const n of [1, 5, 50]) { // jumlah riwayat 1, 5, dan 50
    const some = pendingEmptyState(n); // keadaan kosong untuk n riwayat
    assert.equal(some.kind, "all_checked", String(n)); // jenis all_checked; argumen terakhir = pesan bila gagal
    assert.equal(some.title, ALL_CHECKED_TITLE); // judul memakai konstanta
    assert.equal(ALL_CHECKED_TITLE, "Semua sudah diperiksa"); // teks judul tepat
  }
  assert.match(ALL_CHECKED_BODY, /Ajukan ke Persetujuan/); // isi menyebut cara mengajukan ke Persetujuan
  assert.notEqual(NEVER_HAD_ANY_BODY, ALL_CHECKED_BODY); // isi dua keadaan berbeda
  assert.notEqual(NEVER_HAD_ANY_TITLE, ALL_CHECKED_TITLE); // judul dua keadaan berbeda
});

// Yang dijamin: halaman memakai keadaan kosong dari jumlah riwayat, bukan kalimat tetap.
test("halaman Persetujuan memakai keadaan kosong dari jumlah riwayat, bukan kalimat tetap", () => {
  const page = read("../src/routes/approvals.tsx"); // baca source halaman
  assert.match(page, /pendingEmptyState\(tabs\.history\.length\)/); // halaman memanggil pendingEmptyState dengan jumlah riwayat
  assert.doesNotMatch(page, /Tidak ada yang perlu disetujui/); // kalimat tetap lama sudah dihapus
  assert.doesNotMatch(page, /Semua permintaan sudah kamu periksa/); // kalimat lama kedua sudah dihapus
});
