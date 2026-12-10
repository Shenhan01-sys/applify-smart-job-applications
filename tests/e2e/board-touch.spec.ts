// Spec e2e Playwright untuk papan Kanban di /applications pada tablet sentuh: pegangan kartu mengizinkan gulir sentuh, kolom bisa digulir, dan geser cepat tidak menyeret kartu.
// Konsep: test.use mengatur viewport dan sentuhan; page.evaluate membaca CSS hasil hitung; CDP (Chrome DevTools Protocol) mengirim peristiwa sentuh mentah. Padanan Laravel: Laravel Dusk.
import { expect, test } from "./helpers/test";
import { applicationRow } from "./helpers/fixtures"; // expect dan test dari helper proyek
 // pembuat baris lamaran palsu
// REQ-053 (3 Des 2026, review sesi utama): di tablet sentuh, jari di atas kartu harus bisa menggulir daftar kartu
// kolom papan (kolom dibatasi tinggi layar sejak REQ-049). Dulu `touch-none` pada pegangan kartu menahan gulir.
//
// Batas tes ini: di Chrome headless mesin ini gestur sentuh sintetis (CDP Input.dispatchTouchEvent dan
// Input.synthesizeScrollGesture) tidak menggulir apa pun, termasuk halaman itu sendiri (dicoba 3 Des 2026). Karena itu
// yang diperiksa adalah syarat yang dipakai peramban untuk mengizinkan gulir sentuh (touch-action hasil hitung dan
// kolom yang memang bisa digulir), ditambah geser cepat yang tidak boleh memulai seretan. Gulir dengan jari sungguhan
// tetap dicek pada uji E2E manual di tablet.
test.use({ viewport: { width: 800, height: 700 }, hasTouch: true }); // viewport 800x700 dengan layar sentuh

// Tes: papan 800 piksel dengan sentuhan; pegangan kartu mengizinkan gulir sentuh, kolom bisa digulir, geser cepat tidak menyeret.
test("papan di 800 px dengan sentuhan: pegangan kartu mengizinkan gulir sentuh, kolom bisa digulir, geser cepat tidak menyeret", async ({ app, backend }) => {
  backend.state.applications = Array.from({ length: 14 }, (_, i) => applicationRow(`app-${i}`, `job-${i}`, { status: "ready" })); // empat belas lamaran berstatus siap
  await app.goto("/applications"); // buka halaman Lamaran
  await app.getByRole("button", { name: "Papan" }).click(); // pindah ke tampilan Papan
  const list = app.getByTestId("board-column-list-ready"); // daftar kartu kolom 'siap'
  await expect(list.getByRole("button", { name: "Lihat detail", exact: true })).toHaveCount(14); // ada 14 tombol Lihat detail

  // Daftar kartu kolom lebih tinggi daripada kolomnya dan boleh digulir sendiri.
  const box = await list.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight, overflowY: getComputedStyle(el).overflowY })); // ukur tinggi isi, tinggi tampak, dan overflow daftar
  expect(box.scroll).toBeGreaterThan(box.client); // isi lebih tinggi daripada kolomnya
  expect(box.overflowY).toBe("auto"); // daftar digulir sendiri (overflow auto)

  // Semua pegangan seret kartu memakai touch-action: manipulation (gulir dan cubit tetap jalan), tidak satu pun none.
  const actions = await list.locator("[aria-roledescription]").evaluateAll((els) => els.map((el) => getComputedStyle(el).touchAction)); // ambil touch-action tiap pegangan seret
  expect(actions.length).toBe(14); // ada 14 pegangan
  expect(new Set(actions)).toEqual(new Set(["manipulation"])); // semuanya manipulation (gulir dan cubit tetap jalan), tidak satu pun none

  // Geser cepat di atas kartu (kurang dari 250 ms, lebih dari 8 px) bukan seretan: tidak ada kartu bayangan dan
  // tidak ada perubahan status lamaran.
  await list.scrollIntoViewIfNeeded(); // gulir daftar ke terlihat
  const card = await list.locator("[aria-roledescription]").first().boundingBox(); // posisi kartu pertama
  if (!card) throw new Error("kartu tidak terlihat");
  const cdp = await app.context().newCDPSession(app); // buka sesi CDP untuk sentuhan mentah
  const x = Math.round(card.x + card.width / 2); // titik tengah kartu (x)
  const y = Math.round(card.y + card.height / 2); // titik tengah kartu (y)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); // sentuh awal
  for (let step = 1; step <= 5; step++) { // geser lima langkah ke atas
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - step * 20 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); // sentuh selesai
  await app.waitForTimeout(400); // tunggu 400 ms
  await expect(app.locator(".rotate-2")).toHaveCount(0); // tidak ada kartu bayangan seretan
  expect(backend.restWrites.filter((c) => c.path === "/rest/v1/ai_applications")).toEqual([]); // tidak ada penulisan status lamaran
});
