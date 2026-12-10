// TES draf suntingan surat di jendela Persetujuan: disimpan per id persetujuan di session storage, dan tombol cukup besar untuk disentuh.
// Menguji: src/lib/approvalDraft.ts (approvalDraftKey, readApprovalDraft, saveApprovalDraft, clearApprovalDraft) dan teks ApprovalReviewModal.tsx.
// Jenis: unit dengan storage palsu + pembacaan teks. Cara jalan: `node --test tests/approvalDraft.test.ts`.
// Konsep: mock = objek pengganti. MemoryStorage meniru sessionStorage peramban dengan Map di memori, jadi tes tidak butuh peramban.
// Padanan Laravel: seperti memakai Cache::fake() atau array session driver pada tes, bukan Redis sungguhan.
import { test } from "node:test"; // `test` = satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
// Fungsi draf dan tipe antarmuka penyimpanan yang diuji.
import { approvalDraftKey, clearApprovalDraft, readApprovalDraft, saveApprovalDraft, type ApprovalDraftStorage } from "../src/lib/approvalDraft.ts";

// Mock penyimpanan: mengimplementasikan getItem, setItem, removeItem memakai Map (bukan sessionStorage asli).
class MemoryStorage implements ApprovalDraftStorage {
  values = new Map<string, string>(); // penampung pasangan kunci-nilai
  getItem(key: string) { return this.values.get(key) ?? null; } // ambil nilai; null bila tidak ada (sama seperti Storage asli)
  setItem(key: string, value: string) { this.values.set(key, value); } // simpan nilai
  removeItem(key: string) { this.values.delete(key); } // hapus nilai
}

// Yang dijamin: draf dipisah per id persetujuan dan dipulihkan dari session storage.
test("approval drafts are isolated by approval ID and restored from session storage", () => {
  const storage = new MemoryStorage(); // penyimpanan kosong baru
  assert.equal(approvalDraftKey("a-1"), "applify:approval-draft:a-1"); // kunci penyimpanan berformat tetap per id
  assert.equal(readApprovalDraft("a-1", "Original", storage), "Original"); // tanpa draf: kembalikan teks asli
  assert.equal(saveApprovalDraft("a-1", "Edited", "Original", storage), true); // simpan suntingan (true = berhasil)
  assert.equal(readApprovalDraft("a-1", "Original", storage), "Edited"); // baca lagi: suntingan dikembalikan
  assert.equal(readApprovalDraft("a-2", "Other", storage), "Other"); // persetujuan lain tidak terpengaruh
});

// Yang dijamin: menyimpan teks asli atau membersihkan menghapus draf; penyimpanan yang diblokir gagal dengan aman.
test("saving the original or clearing removes the draft; blocked storage fails safely", () => {
  const storage = new MemoryStorage(); // penyimpanan kosong baru
  saveApprovalDraft("a", "Edited", "Original", storage); // simpan suntingan
  assert.equal(saveApprovalDraft("a", "Original", "Original", storage), true); // menyimpan teks yang sama dengan asli berhasil dan menghapus draf
  assert.equal(readApprovalDraft("a", "Original", storage), "Original"); // draf hilang, kembali ke teks asli
  saveApprovalDraft("a", "Edited", "Original", storage); // simpan suntingan lagi
  assert.equal(clearApprovalDraft("a", storage), true); // clear menghapus draf
  assert.equal(readApprovalDraft("a", "Original", storage), "Original"); // kembali ke teks asli
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } }; // mock penyimpanan yang selalu melempar galat (mode privat atau diblokir peramban)
  assert.equal(readApprovalDraft("a", "Original", blocked), "Original"); // baca saat diblokir: kembalikan teks asli, tidak melempar
  assert.equal(saveApprovalDraft("a", "Edited", "Original", blocked), false); // simpan saat diblokir: mengembalikan false
  assert.equal(clearApprovalDraft("a", blocked), false); // hapus saat diblokir: mengembalikan false
});

// Yang dijamin: modal menyimpan suntingan, bertanya sebelum membuang, dan memakai target sentuh 44px.
test("approval modal persists edits, asks before discarding, and uses 44px touch targets", () => {
  const src = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8"); // baca source modal
  assert.match(src, /saveApprovalDraft\(request\.id, value, originalCoverLetter\)/); // suntingan disimpan saat teks berubah
  assert.match(src, /readApprovalDraft\(request\.id, originalCoverLetter\)/); // draf dibaca saat modal dibuka
  assert.match(src, /clearApprovalDraft\(request\.id\)/); // draf dibersihkan setelah disetujui atau dibuang
  assert.match(src, /AlertDialogTitle>Ada editan yang belum disetujui/); // ada dialog konfirmasi saat ada editan belum disetujui
  assert.match(src, /min-h-11 items-center gap-1 rounded-lg border-2/); // tombol tinggi minimal 44px
  assert.match(src, /min-h-11 rounded-full border/); // tombol bulat tinggi minimal 44px
  assert.doesNotMatch(src, /(?:h-8|min-h-8)/); // tidak ada kelas tinggi kecil
});
