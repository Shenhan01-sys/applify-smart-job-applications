import { expect, test } from "./helpers/test";
import { applicationRow } from "./helpers/fixtures";

// REQ-053 (3 Des 2026, review sesi utama): di tablet sentuh, jari di atas kartu harus bisa menggulir daftar kartu
// kolom papan (kolom dibatasi tinggi layar sejak REQ-049). Dulu `touch-none` pada pegangan kartu menahan gulir.
//
// Batas tes ini: di Chrome headless mesin ini gestur sentuh sintetis (CDP Input.dispatchTouchEvent dan
// Input.synthesizeScrollGesture) tidak menggulir apa pun, termasuk halaman itu sendiri (dicoba 3 Des 2026). Karena itu
// yang diperiksa adalah syarat yang dipakai peramban untuk mengizinkan gulir sentuh (touch-action hasil hitung dan
// kolom yang memang bisa digulir), ditambah geser cepat yang tidak boleh memulai seretan. Gulir dengan jari sungguhan
// tetap dicek pada uji E2E manual di tablet.
test.use({ viewport: { width: 800, height: 700 }, hasTouch: true });

test("papan di 800 px dengan sentuhan: pegangan kartu mengizinkan gulir sentuh, kolom bisa digulir, geser cepat tidak menyeret", async ({ app, backend }) => {
  backend.state.applications = Array.from({ length: 14 }, (_, i) => applicationRow(`app-${i}`, `job-${i}`, { status: "ready" }));
  await app.goto("/applications");
  await app.getByRole("button", { name: "Papan" }).click();
  const list = app.getByTestId("board-column-list-ready");
  await expect(list.getByRole("button", { name: "Lihat detail", exact: true })).toHaveCount(14);

  // Daftar kartu kolom lebih tinggi daripada kolomnya dan boleh digulir sendiri.
  const box = await list.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight, overflowY: getComputedStyle(el).overflowY }));
  expect(box.scroll).toBeGreaterThan(box.client);
  expect(box.overflowY).toBe("auto");

  // Semua pegangan seret kartu memakai touch-action: manipulation (gulir dan cubit tetap jalan), tidak satu pun none.
  const actions = await list.locator("[aria-roledescription]").evaluateAll((els) => els.map((el) => getComputedStyle(el).touchAction));
  expect(actions.length).toBe(14);
  expect(new Set(actions)).toEqual(new Set(["manipulation"]));

  // Geser cepat di atas kartu (kurang dari 250 ms, lebih dari 8 px) bukan seretan: tidak ada kartu bayangan dan
  // tidak ada perubahan status lamaran.
  await list.scrollIntoViewIfNeeded();
  const card = await list.locator("[aria-roledescription]").first().boundingBox();
  if (!card) throw new Error("kartu tidak terlihat");
  const cdp = await app.context().newCDPSession(app);
  const x = Math.round(card.x + card.width / 2);
  const y = Math.round(card.y + card.height / 2);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let step = 1; step <= 5; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - step * 20 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await app.waitForTimeout(400);
  await expect(app.locator(".rotate-2")).toHaveCount(0);
  expect(backend.restWrites.filter((c) => c.path === "/rest/v1/ai_applications")).toEqual([]);
});
