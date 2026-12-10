// Menguji src/lib/statusVocabulary.ts: satu keadaan satu kata di semua layar (Persetujuan, Antrean Agen, Lamaran Saya, Beranda).
// Jenis: unit + pemindai seluruh folder src sebagai teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: tes konsistensi file lang/*.php.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readdirSync, readFileSync, statSync } from "node:fs";  // daftar folder, baca file, info file
import { join } from "node:path";  // gabung path
import { fileURLToPath } from "node:url";  // ubah URL ke path
import { RETIRED_STATUS_LABELS, STATUS_TERM } from "../src/lib/statusVocabulary.ts";  // kamus istilah baku dan daftar label lama yang dipensiunkan
import { APPLICATION_STATUS_LABEL, FILL_YOURSELF_LABEL, QUEUE_NEEDS_MANUAL_LABEL, QUEUE_STATUS_LABEL } from "../src/lib/statusLabels.ts";  // label status antrean dan lamaran
import { EXPIRED_NOT_SENT_LABEL, FAILED_CLOSED_LABEL, STAGE_LABEL } from "../src/lib/approvalTabs.ts";  // label tahap kartu Persetujuan
import { AGENT_PARTIAL_LABEL, AGENT_VALIDATION_LABEL } from "../src/lib/agentApplyStatus.ts";  // label status agen
import { STATUS_LABEL } from "../src/lib/dashboardStats.ts";  // label status Beranda

const SRC = fileURLToPath(new URL("../src", import.meta.url));  // folder src aplikasi

function sourceFiles(dir: string): string[] {  // helper: kumpulkan semua file ts dan tsx di bawah folder
  return readdirSync(dir).flatMap((name) => {  // baca isi folder
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);  // masuk subfolder
    return /\.(ts|tsx)$/.test(name) ? [path] : [];  // hanya ts dan tsx
  });
}

/** Isi berkas tanpa komentar: label lama boleh tetap disebut di komentar sebagai riwayat. */
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");  // helper: buang komentar dari teks kode

// Satu keadaan, satu kata di semua layar.
test("ON-10: satu keadaan, satu kata di Persetujuan, Antrean Agen, Lamaran Saya, dan Beranda", () => {
  assert.equal(STAGE_LABEL.not_started, QUEUE_STATUS_LABEL.pending);  // Menunggu giliran sama di Persetujuan dan Antrean
  assert.equal(STAGE_LABEL.processing, QUEUE_STATUS_LABEL.processing);  // Diproses sama
  assert.equal(FILL_YOURSELF_LABEL, QUEUE_NEEDS_MANUAL_LABEL);  // Isi sendiri sama
  assert.equal(FAILED_CLOSED_LABEL, EXPIRED_NOT_SENT_LABEL);  // Kedaluwarsa tidak terkirim sama
  assert.equal(STAGE_LABEL.failed_retry, STATUS_TERM.retryable);  // bisa dicoba lagi sama dengan kamus
  // Disetujui tetapi tidak diantre (LinkedIn): kata yang sama dengan Antrean Agen dan Lamaran Saya untuk "isi sendiri".
  assert.equal(STAGE_LABEL.fill_yourself, FILL_YOURSELF_LABEL);  // LinkedIn: kata sama dengan Antrean dan Lamaran
  assert.equal(STAGE_LABEL.send_by_email, STATUS_TERM.sendByEmail);  // kirim email sama dengan kamus
  assert.equal(AGENT_PARTIAL_LABEL, STATUS_TERM.partlyFilled);  // terisi sebagian sama
  assert.equal(AGENT_VALIDATION_LABEL, STATUS_TERM.rejectedByForm);  // ditolak form sama
  // Kanban dan Beranda memakai kata yang sama untuk setiap status lamaran.
  for (const key of Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]) {  // tiap status lamaran Kanban sama dengan Beranda
    assert.equal(STATUS_LABEL[key], APPLICATION_STATUS_LABEL[key], key);  // label sama
  }
});

// Label lama tidak boleh tampil lagi di kode layar.
test("ON-10: label lama tidak tampil lagi di kode layar", () => {
  const hits: string[] = [];  // daftar temuan
  for (const file of sourceFiles(SRC)) {  // tiap file src
    if (file.endsWith("statusVocabulary.ts")) continue;  // lewati file kamusnya
    const code = withoutComments(readFileSync(file, "utf8"));  // kode tanpa komentar
    for (const label of RETIRED_STATUS_LABELS) if (code.includes(label)) hits.push(`${file.slice(SRC.length)}: ${label}`);  // cari label lama
  }
  assert.deepEqual(hits, []);  // tidak ada temuan
});

// Kamus tanpa em dash dan tanda seru.
test("ON-10: kamus tanpa em dash dan tanda seru", () => {
  for (const term of Object.values(STATUS_TERM)) assert.doesNotMatch(term, /—|!/);  // tiap istilah bersih
});
