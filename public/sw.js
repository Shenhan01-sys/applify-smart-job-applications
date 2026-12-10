/**
 * Self-unregistering cleanup Service Worker (audit 47.6 FE-01).
 *
 * Replaces the legacy cache-first `applify-v2` worker that cached navigation URLs
 * (including query strings like `/auth/callback?code=...`). Returning users whose browser
 * still had the old worker registered will download this file, wipe all caches,
 * unregister the worker, and release control back to the network.
 */
// Peristiwa install: Service Worker baru baru saja diunduh peramban.
self.addEventListener('install', () => { // pendaftar pendengar peristiwa install pada Service Worker (self = lingkup global worker)
  self.skipWaiting(); // skipWaiting: langsung aktif tanpa menunggu tab lama ditutup
});

// Peristiwa activate: worker ini mulai berkuasa; di sinilah pembersihan dilakukan.
self.addEventListener('activate', (event) => { // pendengar activate; parameter event dipakai untuk waitUntil
  event.waitUntil( // waitUntil: peramban menunggu rantai promise di bawah selesai sebelum menganggap worker aktif
    caches // caches = Cache Storage peramban tempat worker lama menyimpan jawaban
      .keys() // keys(): daftar nama cache yang ada
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key)))) // hapus setiap cache berdasarkan namanya, tunggu semuanya selesai (Promise.all)
      .then(() => self.registration.unregister()) // lalu batalkan pendaftaran worker ini sendiri (self-unregister)
      .then(() => self.clients.matchAll({ type: 'window' })) // lalu ambil semua tab yang masih dikendalikan worker ini
      .then((clients) => { // untuk setiap tab (client)
        for (const client of clients) { // lewati satu per satu
          if ('navigate' in client) client.navigate(client.url).catch(() => {}); // muat ulang tab ke URL-nya sendiri supaya lepas dari worker lama; galat diabaikan
        }
      })
  );
});
