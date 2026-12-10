// Tes pembaca-source + unit: public/sw.js, src/services/automationQueue.ts, dan src/lib/profileDocuments.ts (hasDocumentMagicBytes).
// Jalankan: node --test pada file tes ini. Tujuan: service worker lama tidak boleh menyimpan cache, antrean otomasi harus lewat backend, dan unggahan dokumen dicek isi aslinya.
// Konsep magic bytes: byte pertama file menunjukkan tipe sebenarnya (PDF diawali %PDF, DOCX adalah zip berawalan PK, DOC lama berawalan penanda OLE2).
// Padanan Laravel: mirip validasi mimetypes: pada FormRequest yang membaca isi file, bukan hanya ekstensinya.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: equal, match, doesNotMatch
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hasDocumentMagicBytes } from "../src/lib/profileDocuments.ts"; // fungsi yang diuji: cek byte awal dokumen terhadap tipe yang diklaim

const __dirname = path.dirname(fileURLToPath(import.meta.url)); // __dirname manual (ES module)
const root = path.resolve(__dirname, ".."); // root = folder repo frontend

// Tes pembaca-source: sw.js hanya membatalkan pendaftaran dan menghapus cache, tidak lagi melayani cache-first (yang bisa menyajikan aplikasi lama).
test("FE-01: public/sw.js adalah pembatal pendaftaran & pembersih cache tanpa cache-first lama", () => {
  const sw = readFileSync(path.join(root, "public", "sw.js"), "utf8"); // baca public/sw.js
  assert.match(sw, /self\.registration\.unregister\(\)/); // wajib: service worker membatalkan pendaftarannya sendiri
  assert.match(sw, /caches\.delete/); // wajib: menghapus cache lama
  assert.doesNotMatch(sw, /caches\.open\(/); // dilarang: membuka cache baru
  assert.doesNotMatch(sw, /addEventListener\(['"]fetch['"]/); // dilarang: mencegat event fetch
});

// Tes pembaca-source: antrean otomasi lewat endpoint backend, bukan insert langsung dari browser ke tabel (agar aturan kuota dan validasi server berlaku).
test("FE-04 / BS-U4-02: automationQueue.enqueueAutoApply lewat backend /api/queue/apply bukan insert langsung ke automation_queue", () => {
  const src = readFileSync(path.join(root, "src", "services", "automationQueue.ts"), "utf8"); // baca source layanan antrean
  assert.match(src, /\/api\/queue\/apply/); // wajib: memanggil endpoint backend
  assert.doesNotMatch(src, /\.from\(["']automation_queue["']\)\s*\.\s*insert\(/); // dilarang: .from('automation_queue').insert langsung
});

// Tes unit: PDF boleh berawalan sampai 1024 byte, DOCX harus berawalan PK, DOC harus berawalan OLE2; tipe tidak cocok ditolak.
test("BS-U1-04: hasDocumentMagicBytes memverifikasi PDF (offset <= 1024), DOCX (PK), dan DOC (OLE2)", () => {
  assert.equal(hasDocumentMagicBytes(new TextEncoder().encode("%PDF-1.7 body"), "pdf"), true); // teks berawalan %PDF dikenali sebagai pdf
  const offsetPdf = new Uint8Array(64); // buffer 64 byte kosong
  offsetPdf.set(new TextEncoder().encode("%PDF-1.4"), 24); // penanda PDF diletakkan di offset 24 (masih dalam batas 1024)
  assert.equal(hasDocumentMagicBytes(offsetPdf, "pdf"), true); // tetap dikenali sebagai pdf
  assert.equal(hasDocumentMagicBytes(new TextEncoder().encode("<html>not pdf</html>"), "pdf"), false); // HTML yang diberi nama pdf harus ditolak

  assert.equal(hasDocumentMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]), "docx"), true); // byte PK 03 04 = zip, sah untuk docx
  assert.equal(hasDocumentMagicBytes(new TextEncoder().encode("%PDF-1.4"), "docx"), false); // file PDF yang diklaim docx ditolak

  assert.equal(hasDocumentMagicBytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), "doc"), true); // byte D0 CF 11 E0 = OLE2, sah untuk doc
  assert.equal(hasDocumentMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), "doc"), false); // file zip yang diklaim doc ditolak
});
