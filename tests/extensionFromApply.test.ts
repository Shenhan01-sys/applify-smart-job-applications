import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// REQ-051 Fase 1 (3 Des 2026): lowongan jalur ekstensi punya tombol langsung ke pemasangan ekstensi di modal Lamar.
test("REQ-051: modal Lamar menautkan ke bagian Ekstensi di Pengaturan hanya untuk lowongan yang butuh ekstensi", () => {
  const modal = read("../src/components/AIApplyModal.tsx");
  const block = modal.slice(modal.indexOf("{needsExtension && ("), modal.indexOf("{error && ("));
  assert.match(block, /to="\/settings"\s+hash="ekstensi"/);
  assert.match(block, /data-testid="apply-connect-extension"/);
  assert.match(block, /Sambungkan ekstensi/);
  // Sesudah draf diajukan, Pengaturan menampilkan tautan kembali ke Persetujuan (lib/returnTo.ts).
  assert.match(block, /search=\{approvalId \? \{ dari: "persetujuan" \} : \{\}\}/);
  assert.match(block, /onClick=\{onClose\}/);
  // Bagian Ekstensi di Pengaturan memang ber-id "ekstensi".
  assert.match(read("../src/routes/settings.tsx"), /<Card id="ekstensi"/);
});
