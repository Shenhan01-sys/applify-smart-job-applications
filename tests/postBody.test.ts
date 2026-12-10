// Tes pembaca-source lintas file: memindai semua .ts dan .tsx di src untuk memastikan setiap fetch dengan method POST, PUT, atau PATCH ikut mengirim body.
// Jalankan: node --test pada file tes ini. Alasan: backend Fastify menolak POST tanpa body (header JSON sudah terpasang) dengan galat 400 body kosong; tombol Hubungkan Gmail pernah gagal karena itu.
// Padanan Laravel: arch test yang memindai folder app untuk pola terlarang.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; // fs: membaca isi file dan isi folder
import path from "node:path";
import { fileURLToPath } from "node:url"; // fileURLToPath: mengubah import.meta.url menjadi path

const __dirname = path.dirname(fileURLToPath(import.meta.url)); // __dirname manual (ES module tidak punya bawaan)
const SRC = path.resolve(__dirname, "../src"); // folder src yang dipindai

function walk(dir: string): string[] { // fungsi walk: menelusuri folder secara rekursif
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : []; // folder ditelusuri lagi, hanya berkas .ts dan .tsx diambil
  });
}

// Header bawaan getAuthHeaders memuat Content-Type JSON. POST/PUT/PATCH tanpa body ditolak Fastify dengan
// 400 FST_ERR_CTP_EMPTY_JSON_BODY: tombol Hubungkan Gmail sempat gagal karena ini (24 Nov 2026).
// Tes: setiap fetch POST, PUT, atau PATCH di src mengirim body.
test("setiap fetch POST/PUT/PATCH di src mengirim body", () => {
  const offenders: string[] = []; // daftar pelanggar (file dan nomor baris)
  for (const file of walk(SRC)) { // tiap file source
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/method:\s*['"](POST|PUT|PATCH)['"]/g)) { // cari setiap method POST, PUT, atau PATCH
      const seg = src.slice(m.index!, m.index! + 400); // ambil 400 karakter sesudahnya sebagai blok panggilan
      const end = seg.indexOf("})");
      const block = end > 0 ? seg.slice(0, end) : seg;
      if (!/\bbody\b/.test(block)) offenders.push(`${path.relative(SRC, file)}:${src.slice(0, m.index!).split("\n").length}`); // bila blok tidak menyebut body, catat sebagai pelanggar
    }
  }
  assert.deepEqual(offenders, []); // tidak boleh ada pelanggar
});
