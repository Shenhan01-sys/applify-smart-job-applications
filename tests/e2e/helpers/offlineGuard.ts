// Penjaga lalu lintas untuk tes e2e: semua permintaan browser ke host luar dibatalkan dan dicatat; tes gagal bila ada pelanggaran.
// Dipasang oleh tests/e2e/helpers/test.ts ke setiap tes. Padanan Laravel: Http::preventStrayRequests() + penampung request palsu.
import type { BrowserContext, ConsoleMessage, Page } from "@playwright/test"; // tipe Playwright: konteks, pesan konsol, halaman

/**
 * Penjaga lalu lintas. Semua permintaan peramban ke host selain 127.0.0.1 atau localhost dibatalkan di peramban
 * (tidak pernah keluar dari mesin) dan dicatat; tes GAGAL bila ada yang tercatat (assertClean).
 *
 * Satu pengecualian yang disebut terang-terangan: index.html memuat CSS font dari fonts.googleapis.com dan
 * fonts.gstatic.com. Itu perilaku produk (bukan panggilan data), jadi permintaan ke dua host itu juga dibatalkan
 * tetapi hanya dicatat sebagai `tolerated`, bukan kegagalan. Host lain, atau metode selain GET, tetap gagal.
 */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]); // host lokal yang diizinkan
const TOLERATED_FONT_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]); // dua host font yang ditoleransi

export interface SeenRequest { // bentuk satu permintaan yang dicatat
  method: string;
  url: string;
  postData: string | null;
}

export class OfflineGuard { // kelas pencatat pelanggaran
  /** Permintaan ke host non-lokal yang dibatalkan dan membuat tes gagal. */
  readonly blocked: string[] = []; // permintaan ke host luar yang dibatalkan (tes gagal)
  /** Permintaan font eksternal yang dibatalkan tanpa membuat tes gagal. */
  readonly tolerated: string[] = []; // permintaan font luar (hanya dicatat)
  /** Semua permintaan yang dilihat peramban (lokal maupun tidak), untuk pemeriksaan kebocoran. */
  readonly requests: SeenRequest[] = []; // semua permintaan, untuk cek kebocoran
  readonly consoleMessages: string[] = []; // pesan konsol browser
  readonly pageErrors: string[] = []; // galat halaman
  /** Setiap alamat yang pernah dipakai bingkai utama. */
  readonly navigations: string[] = []; // alamat yang dipakai bingkai utama

  async install(context: BrowserContext, page: Page): Promise<void> { // pasang penjaga pada konteks dan halaman
    // Didaftarkan lebih dulu daripada tiruan backend: route yang tidak ditangani tiruan (fallback) jatuh ke sini.
    await context.route("**/*", async (route) => { // cegat semua permintaan
      const request = route.request(); // ambil permintaannya
      let url: URL; // alamat terurai
      try {
        url = new URL(request.url()); // parse alamat
      } catch {
        this.blocked.push(`${request.method()} ${request.url()} (alamat tidak terbaca)`); // alamat rusak dicatat
        await route.abort("blockedbyclient"); // dibatalkan di browser
        return; // selesai
      }
      if (url.protocol === "ws:" || url.protocol === "wss:" || LOCAL_HOSTS.has(url.hostname)) { // WebSocket dan host lokal diteruskan
        await route.continue(); // lanjutkan permintaan
        return; // selesai
      }
      if (TOLERATED_FONT_HOSTS.has(url.hostname) && request.method() === "GET") { // font Google lewat GET hanya dicatat
        this.tolerated.push(request.url()); // catat sebagai ditoleransi
      } else {
        this.blocked.push(`${request.method()} ${request.url()}`); // selain itu pelanggaran
      }
      await route.abort("blockedbyclient"); // tetap dibatalkan
    });

    page.on("request", (request) => { // catat semua permintaan
      this.requests.push({ method: request.method(), url: request.url(), postData: request.postData() }); // simpan metode, alamat, isi
    });
    page.on("console", (msg: ConsoleMessage) => { // catat pesan konsol
      this.consoleMessages.push(`[${msg.type()}] ${msg.text()}`);
    });
    page.on("pageerror", (err) => { // catat galat halaman
      this.pageErrors.push(String(err?.message ?? err));
    });
    page.on("framenavigated", (frame) => { // catat navigasi bingkai utama
      if (frame === page.mainFrame()) this.navigations.push(frame.url()); // hanya bingkai utama
    });
  }

  /** Permintaan yang isi atau alamatnya memuat `secret`. */
  requestsContaining(secret: string): { inUrl: SeenRequest[]; inBody: SeenRequest[] } { // cari permintaan yang memuat rahasia
    return { // di alamat (mentah dan ter-encode)
      inUrl: this.requests.filter((r) => r.url.includes(secret) || r.url.includes(encodeURIComponent(secret))), // di alamat
      inBody: this.requests.filter((r) => (r.postData ?? "").includes(secret)), // di isi
    };
  }
}
