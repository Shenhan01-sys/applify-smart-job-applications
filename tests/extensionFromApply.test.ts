// Tes pembaca-source untuk src/components/AIApplyModal.tsx dan src/routes/settings.tsx: tombol sambung ekstensi di modal Lamar.
// Jalankan: node --test pada file tes ini. Hanya lowongan yang butuh ekstensi yang boleh menampilkan tautan ke bagian Ekstensi di Pengaturan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// REQ-051 Fase 1 (3 Des 2026): lowongan jalur ekstensi punya tombol langsung ke pemasangan ekstensi di modal Lamar.
// Tes: modal Lamar menautkan ke bagian Ekstensi di Pengaturan hanya untuk lowongan yang butuh ekstensi.
test("REQ-051: modal Lamar menautkan ke bagian Ekstensi di Pengaturan hanya untuk lowongan yang butuh ekstensi", () => {
  const modal = read("../src/components/AIApplyModal.tsx"); // source modal Lamar
  const block = modal.slice(modal.indexOf("{needsExtension && ("), modal.indexOf("{error && (")); // ambil potongan antara blok needsExtension dan blok galat
  assert.match(block, /to="\/settings"\s+hash="ekstensi"/); // wajib: tautan ke /settings dengan hash ekstensi
  assert.match(block, /data-testid="apply-connect-extension"/); // wajib: penanda testid tombol
  assert.match(block, /Sambungkan ekstensi/); // wajib: teks tombol Sambungkan ekstensi
  // Sesudah draf diajukan, Pengaturan menampilkan tautan kembali ke Persetujuan (lib/returnTo.ts).
  assert.match(block, /search=\{approvalId \? \{ dari: "persetujuan" \} : \{\}\}/); // wajib: pengguna bisa kembali ke Persetujuan sesudah itu
  assert.match(block, /onClick=\{onClose\}/); // wajib: modal menutup saat tautan diklik
  // Bagian Ekstensi di Pengaturan memang ber-id "ekstensi".
  assert.match(read("../src/routes/settings.tsx"), /<Card id="ekstensi"/); // bagian Ekstensi di Pengaturan memang ber-id ekstensi
});
