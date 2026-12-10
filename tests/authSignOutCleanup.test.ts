// Tes unit + pembaca-source untuk src/lib/signOutCleanup.ts (clearUserBrowserState) dan src/contexts/AuthContext.tsx.
// Jalankan: node --test tests/authSignOutCleanup.test.ts. Runner bawaan Node `node:test`: test("nama", fn) mirip method test di PHPUnit/Pest.
// Tujuan: saat logout, draf dan status pengguna lama di browser harus hilang supaya tidak bocor ke pengguna berikutnya di perangkat yang sama.
// Padanan Laravel: PHPUnit test logout yang memastikan session()->flush() dan cache pengguna ikut terhapus.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: assert.equal(a, b) setara $this->assertSame(b, a) di PHPUnit (membandingkan dengan ===)
import { readFileSync } from "node:fs"; // readFileSync membaca source sebagai teks; dipakai tes ke-2 (tes pembaca-source)
import { clearUserBrowserState, type BrowserKeyStorage } from "../src/lib/signOutCleanup.ts"; // fungsi yang diuji, dan tipe BrowserKeyStorage (bentuk minimal dari Storage)

// fakeStorage: Storage palsu berbasis Map di memori. Dipalsukan karena Node tidak punya window.localStorage; memakai yang asli akan error.
function fakeStorage(initial: Record<string, string>): BrowserKeyStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial)); // Map penyimpan data awal
  return {
    data,
    get length() { // length dibutuhkan fungsi pembersih untuk loop menghapus kunci
      return data.size;
    },
    key(index: number) { // key(i) mengembalikan nama kunci ke-i seperti API Storage asli
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) { // removeItem menghapus satu kunci dari Map
      data.delete(key);
    },
  };
}

// Tes unit: kunci draf/status milik pengguna harus terhapus, kunci lain (tema, tab lain) harus tetap ada.
test("47.6 FE-28: clearUserBrowserState membersihkan draf dan status pengguna di sessionStorage & localStorage", () => {
  const session = fakeStorage({ // sessionStorage palsu: dua kunci milik pengguna dan satu kunci yang harus dibiarkan
    "applify:approval-draft:123": "surat lama",
    "green_career_draft:456": "jawaban lama",
    "other-tab-key": "biarkan",
  });
  const local = fakeStorage({ // localStorage palsu: dua kunci status dan satu kunci tema
    "applify_profile_welcome_seen_v1": "1",
    "applify_subscription_v1": "pro",
    "applify:waitinglist-joined": "1",
    "theme": "light",
  });

  clearUserBrowserState(session, local); // aksi yang diuji, dipanggil seperti saat signOut

  assert.equal(session.data.has("applify:approval-draft:123"), false); // cek: draf persetujuan terhapus
  assert.equal(session.data.has("green_career_draft:456"), false); // cek: draf Karier Hijau terhapus
  assert.equal(session.data.get("other-tab-key"), "biarkan"); // cek: kunci tab lain tidak disentuh

  assert.equal(local.data.has("applify_profile_welcome_seen_v1"), false); // cek: penanda sambutan profil terhapus
  assert.equal(local.data.has("applify_subscription_v1"), false); // cek: status langganan lokal terhapus
  assert.equal(local.data.get("theme"), "light"); // cek: preferensi tema tetap ada
});

// Tes pembaca-source: memastikan AuthContext benar-benar memanggil pembersih saat signOut (bila baris dihapus, draf pengguna lama tertinggal).
test("AuthContext memanggil clearUserBrowserState saat signOut", () => {
  const src = readFileSync(new URL("../src/contexts/AuthContext.tsx", import.meta.url), "utf8"); // baca isi AuthContext.tsx sebagai teks
  assert.match(src, /clearUserBrowserState\(\)/); // regex mencari pemanggilan clearUserBrowserState()
});
