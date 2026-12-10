// Tes unit + pembaca-source untuk src/lib/inAppNotifications.ts (shareInflight, formatUnreadBadge, safeNotificationHref, applyReadLocally).
// Jalankan: node --test pada file tes ini. Tes async memakai async/await; assert.rejects dipakai untuk memastikan Promise gagal.
// Padanan Laravel: unit test helper notifikasi, plus arch test yang melarang komponen menulis langsung ke database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes terakhir (pembaca-source)
import { applyReadLocally, formatUnreadBadge, safeNotificationHref, shareInflight } from "../src/lib/inAppNotifications.ts"; // empat fungsi murni yang diuji

// Tes: dua pemanggil bersamaan berbagi satu permintaan jaringan (hemat request), setelah selesai permintaan baru boleh dibuat.
test("shareInflight: pemanggil serentak berbagi satu permintaan, setelah selesai permintaan baru dibuat", async () => {
  let calls = 0; // penghitung berapa kali fetcher asli dipanggil
  let release: (v: number) => void = () => {}; // penyelesai Promise yang dipegang tes, agar tes yang menentukan kapan permintaan selesai
  const fetcher = shareInflight( // bungkus fetcher dengan shareInflight
    () =>
      new Promise<number>((resolve) => { // Promise yang menggantung sampai release() dipanggil
        calls += 1; // hitung pemanggilan asli
        release = resolve; // simpan resolve supaya bisa dipanggil dari luar
      }),
  );
  const a = fetcher(); // pemanggil pertama
  const b = fetcher(); // pemanggil kedua saat yang pertama masih jalan
  assert.equal(calls, 1); // cek: fetcher asli hanya dipanggil sekali
  release(7); // selesaikan permintaan dengan nilai 7
  assert.deepEqual(await Promise.all([a, b]), [7, 7]); // cek: kedua pemanggil menerima hasil sama
  const c = fetcher();
  assert.equal(calls, 2); // cek: setelah selesai, pemanggilan baru memicu permintaan kedua
  release(8);
  assert.equal(await c, 8); // cek: hasil permintaan kedua terpisah (8)
});

// Tes: bila permintaan gagal, state tidak menyangkut; panggilan berikutnya dicoba lagi.
test("shareInflight: galat tidak menyangkut, permintaan berikutnya jalan lagi", async () => {
  let calls = 0;
  const fetcher = shareInflight(async () => { // fetcher yang gagal pada panggilan pertama
    calls += 1;
    if (calls === 1) throw new Error("gagal"); // panggilan pertama melempar galat
    return "ok"; // panggilan kedua sukses
  });
  await assert.rejects(fetcher(), /gagal/); // cek: panggilan pertama ditolak dengan pesan 'gagal'
  assert.equal(await fetcher(), "ok"); // cek: panggilan berikutnya jalan lagi dan sukses
});

// Tes: lencana notifikasi belum dibaca; 0 atau negatif disembunyikan, lebih dari 99 ditulis 99+.
test("formatUnreadBadge: nol null, 1..99 string angka, >99 menjadi 99+", () => {
  assert.equal(formatUnreadBadge(0), null); // nol: tidak ada lencana (null)
  assert.equal(formatUnreadBadge(-3), null); // negatif: tidak ada lencana
  assert.equal(formatUnreadBadge(5), "5"); // 5 menjadi teks '5'
  assert.equal(formatUnreadBadge(99), "99");
  assert.equal(formatUnreadBadge(100), "99+"); // 100 menjadi '99+'
});

// Tes: tautan notifikasi hanya boleh internal; URL luar, protocol-relative, dan javascript: ditolak (anti open redirect dan XSS).
test("safeNotificationHref: menolak URL eksternal atau protocol-relative", () => {
  assert.equal(safeNotificationHref("/approvals"), "/approvals"); // jalur internal lolos
  assert.equal(safeNotificationHref("https://evil.example"), null); // domain luar ditolak
  assert.equal(safeNotificationHref("//evil.example"), null); // '//host' dianggap domain luar oleh browser: ditolak
  assert.equal(safeNotificationHref("javascript:alert(1)"), null); // skema javascript ditolak
});

// Tes: menandai dibaca secara lokal (tanpa menunggu server) dan menghitung ulang jumlah belum dibaca.
test("applyReadLocally: menandai sebagian atau semua item dan menghitung ulang unreadCount", () => {
  const initial = { // data awal: dua notifikasi belum dibaca
    items: [
      { id: "n1", event: "ready", title: "Siap", body: "Cek persetujuan", href: "/approvals", read_at: null, created_at: "2026-11-26T09:00:00Z" },
      { id: "n2", event: "submitted", title: "Terkirim", body: "Terkirim", href: "/applications", read_at: null, created_at: "2026-11-26T08:00:00Z" },
    ],
    unreadCount: 2,
  };
  const one = applyReadLocally(initial, { ids: ["n1"] }, "2026-11-26T10:00:00Z"); // tandai hanya n1 dibaca
  assert.equal(one.unreadCount, 1); // sisa belum dibaca menjadi 1
  assert.equal(one.items[0].read_at, "2026-11-26T10:00:00Z"); // n1 mendapat waktu baca
  assert.equal(one.items[1].read_at, null); // n2 tetap belum dibaca

  const all = applyReadLocally(one, { all: true }, "2026-11-26T10:05:00Z"); // tandai semua dibaca
  assert.equal(all.unreadCount, 0); // jumlah belum dibaca menjadi 0
  assert.equal(all.items[1].read_at, "2026-11-26T10:05:00Z"); // n2 ikut mendapat waktu baca
});

// Tes pembaca-source: lonceng terpasang di AppShell, dan tidak menulis langsung ke tabel user_notifications dari browser (harus lewat backend).
test("InAppNotificationsBell terpasang di AppShell dan tidak menulis langsung ke Supabase dari browser", () => {
  const shell = readFileSync(new URL("../src/components/app/AppShell.tsx", import.meta.url), "utf8"); // source AppShell
  const bell = readFileSync(new URL("../src/components/app/InAppNotificationsBell.tsx", import.meta.url), "utf8");
  assert.match(shell, /InAppNotificationsBell/); // wajib: AppShell memakai komponen lonceng
  assert.doesNotMatch(bell, /supabase\s*\.\s*from\s*\(\s*["']user_notifications["']\s*\)\s*\.\s*(insert|update|delete)/); // dilarang: supabase.from('user_notifications').insert/update/delete di komponen lonceng
});
