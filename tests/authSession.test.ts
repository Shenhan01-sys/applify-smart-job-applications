// Tes unit + pembaca-source untuk src/lib/authSession.ts (waitForSession) dan src/routes/auth.callback.tsx.
// Jalankan: node --test pada file tes ini. waitForSession menunggu sesi login muncul setelah redirect OAuth: ia memeriksa getSession berkala dan juga mendengarkan peristiwa SIGNED_IN, sampai sesi ada, waktu habis, atau dibatalkan.
// Klien Supabase diganti objek palsu (fake) yang mencatat berapa kali dibaca dan apakah langganan dilepas; tanpa itu tes butuh jaringan dan akun sungguhan.
// Padanan Laravel: feature test pasca login OAuth dengan Socialite::shouldReceive() yang dimock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes terakhir untuk membaca source
import { waitForSession, type AuthClientLike } from "../src/lib/authSession.ts"; // fungsi yang diuji dan tipe klien tiruan

type S = { user: { id: string } }; // tipe sesi sederhana
const session: S = { user: { id: "u1" } }; // sesi contoh

/** Klien tiruan: `getSession` memberi null sebanyak `nullReads` kali, lalu sesi; peristiwa bisa dipicu lewat `emit`. */
function fakeClient(opts: { nullReads?: number; getError?: unknown } = {}) { // pembuat klien palsu; nullReads = berapa kali getSession kosong dulu, getError = paksa galat
  let reads = 0; // hitung pemanggilan getSession
  let listener: ((event: string, s: S | null) => void) | null = null;
  const state = { unsubscribed: 0, subscribed: 0 };
  const client: AuthClientLike<S> = { // klien palsu sesuai antarmuka
    auth: {
      async getSession() { // getSession palsu
        reads++;
        if (opts.getError) return { data: { session: null }, error: opts.getError }; // galat dipaksa bila diminta
        return { data: { session: reads > (opts.nullReads ?? 0) ? session : null }, error: null }; // kosong sebanyak nullReads, lalu sesi
      },
      onAuthStateChange(cb) { // onAuthStateChange palsu
        state.subscribed++; // catat bahwa ada langganan
        listener = cb;
        return { data: { subscription: { unsubscribe: () => { state.unsubscribed++; } } } }; // unsubscribe dicatat agar tes bisa memastikan langganan dilepas
      },
    },
  };
  return { client, state, emit: (event: string, s: S | null) => listener?.(event, s), reads: () => reads }; // emit memicu peristiwa auth secara manual
}

// Tes: sesi sudah ada; selesai segera dan langganan dilepas.
test("sesi sudah ada: selesai segera dan langganan dilepas", async () => {
  const f = fakeClient(); // klien tanpa pembacaan kosong
  const res = await waitForSession(f.client, { pollMs: 10, timeoutMs: 500 }); // tunggu sesi dengan interval 10 ms dan batas 500 ms
  assert.equal(res.session, session); // sesi didapat
  assert.equal(res.error, null);
  assert.equal(f.state.subscribed, 1); // ada tepat satu langganan
  assert.equal(f.state.unsubscribed, 1); // langganan dilepas setelah selesai
});

// Tes: koneksi lambat; getSession kosong beberapa kali lalu terisi, tidak gagal 'sesi tidak ditemukan'.
test("koneksi lambat: getSession kosong beberapa kali lalu terisi, tidak gagal 'sesi tidak ditemukan'", async () => {
  const f = fakeClient({ nullReads: 4 }); // empat bacaan pertama kosong
  const res = await waitForSession(f.client, { pollMs: 10, timeoutMs: 2000 }); // batas waktu 2 detik
  assert.equal(res.session, session);
  assert.ok(f.reads() >= 5); // minimal lima kali dibaca
});

// Tes: peristiwa SIGNED_IN menyelesaikan penantian tanpa menunggu pembacaan berikutnya.
test("peristiwa SIGNED_IN menyelesaikan penantian tanpa menunggu pembacaan berikutnya", async () => {
  const f = fakeClient({ nullReads: 1000 }); // pembacaan tidak akan pernah berisi
  const p = waitForSession(f.client, { pollMs: 5000, timeoutMs: 5000 }); // interval panjang 5 detik: selesai hanya mungkin lewat peristiwa
  await new Promise((r) => setTimeout(r, 20)); // beri jeda 20 ms agar langganan terpasang
  f.emit("SIGNED_OUT", null); // peristiwa SIGNED_OUT diabaikan
  f.emit("SIGNED_IN", session); // peristiwa SIGNED_IN menyelesaikan penantian
  const res = await p;
  assert.equal(res.session, session); // sesi dari peristiwa
  assert.equal(f.state.unsubscribed, 1); // langganan dilepas
});

// Tes: tanpa sesi sampai batas waktu; session null, tanpa galat, langganan dilepas.
test("tanpa sesi sampai batas waktu: session null tanpa galat, langganan dilepas", async () => {
  const f = fakeClient({ nullReads: 1000 });
  const res = await waitForSession(f.client, { pollMs: 10, timeoutMs: 80 }); // batas waktu hanya 80 ms
  assert.equal(res.session, null); // sesi null
  assert.equal(res.error, null);
  assert.equal(res.cancelled, false); // tidak dibatalkan
  assert.equal(f.state.unsubscribed, 1);
});

// Tes: galat getSession diteruskan, dan pembatalan lewat AbortController melepas langganan.
test("galat getSession diteruskan, dan pembatalan melepas langganan", async () => {
  const bad = fakeClient({ getError: new Error("boom") }); // klien yang selalu galat
  const r1 = await waitForSession(bad.client, { pollMs: 10, timeoutMs: 500 });
  assert.equal(r1.session, null);
  assert.ok(r1.error instanceof Error); // galat diteruskan
  assert.equal(bad.state.unsubscribed, 1);

  const f = fakeClient({ nullReads: 1000 }); // klien yang tidak pernah punya sesi
  const ctrl = new AbortController(); // AbortController untuk membatalkan penantian
  const p = waitForSession(f.client, { pollMs: 10, timeoutMs: 5000, signal: ctrl.signal });
  setTimeout(() => ctrl.abort(), 30); // batalkan setelah 30 ms
  const r2 = await p;
  assert.equal(r2.cancelled, true); // ditandai dibatalkan
  assert.equal(f.state.unsubscribed, 1);
});

// Tes pembaca-source: callback OAuth memakai waitForSession, bukan setTimeout 1 detik dengan sekali getSession (yang gagal di koneksi lambat).
test("auth.callback memakai waitForSession, bukan setTimeout 1 detik dengan satu getSession", () => {
  const src = readFileSync(new URL("../src/routes/auth.callback.tsx", import.meta.url), "utf8"); // source rute callback
  assert.match(src, /waitForSession\(supabase/); // wajib: memakai waitForSession dengan klien supabase
  assert.doesNotMatch(src, /setTimeout/); // dilarang: setTimeout
  assert.match(src, /controller\.abort\(\)/); // wajib: pembatalan saat komponen dilepas
});
