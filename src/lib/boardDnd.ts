/**
 * boardDnd.ts : logika murni di balik seret-dan-lepas kartu pada papan Kanban "Lamaran Saya".
 *
 * PERAN
 * Papan Lamaran Saya memakai pustaka dnd-kit (drag and drop untuk React). Komponen yang menggambar papan ada di `src/routes/applications.tsx`;
 * semua keputusan yang tidak butuh React ada di file ini: daftar kolom, ambang seret, menentukan kolom tujuan, melarang pindah ke "Terkirim",
 * dan teks pengumuman untuk pembaca layar. Karena murni, semuanya bisa dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/routes/applications.tsx` (sensor, deteksi tabrakan, hasil seretan, teks pembaca layar, dialog "Status Terkirim diisi oleh Applify").
 * - `assertClientStatusChangeAllowed` dipanggil oleh `src/services/aiApplicationService.ts` sebelum menulis status ke database.
 * - Memakai `APPLICATION_STATUS_LABEL` dari `src/lib/statusLabels.ts` untuk nama kolom.
 * - Tes penjaga: `tests/boardDnd.test.ts` dan `tests/needsCheck.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Kolom papan setara nilai kolom `status` pada tabel `ai_applications`; memindahkan kartu = `UPDATE ai_applications SET status = :kolom WHERE id = :kartu`.
 * File ini bagian "validasi dan aturan"-nya (seperti FormRequest atau Policy), sementara pembaruan basis datanya dikerjakan service.
 *
 * DAFTAR ISI
 * - `BOARD_STATUSES`, `BoardStatus`                  : enam kolom papan dan tipenya.
 * - `BOARD_MOUSE_CONSTRAINT`, `BOARD_TOUCH_CONSTRAINT`: ambang mulai seret (mouse dan sentuhan).
 * - `boardStatusOf(data)`                            : kolom dari data sebuah area lepas.
 * - `BoardDragEndInput`, `dragEndMove(event)`        : hasil akhir seretan (kartu mana ke kolom mana).
 * - `boardCollisionDetection(args)`                  : memilih kolom tujuan dari posisi penunjuk.
 * - `dropIntoSubmittedBlocked`, `SUBMITTED_BLOCKED_TEXT`, `assertClientStatusChangeAllowed` : larangan pindah manual ke Terkirim.
 * - `BOARD_SCREEN_READER_INSTRUCTIONS`, `BOARD_ROLE_DESCRIPTION`, `boardAnnouncements` : teks aksesibilitas berbahasa Indonesia.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa pengguna tidak boleh menyeret kartu ke Terkirim?"
 *    Jawab: lamaran dijalankan agen di peramban server yang tidak bisa dilihat pengguna. Status Terkirim hanya boleh datang dari bukti
 *    pengiriman (log agen atau email), jadi pindah manual ke sana diblokir di antarmuka (`dropIntoSubmittedBlocked`) dan di lapisan service
 *    (`assertClientStatusChangeAllowed`), dua lapis supaya tidak bisa dilewati.
 * 2. "Kenapa mouse perlu bergeser 8 piksel dan sentuhan perlu ditahan 250 ms?"
 *    Jawab: supaya klik biasa tidak menjadi seretan dan supaya menggulir halaman dengan jari tidak memindahkan kartu.
 * 3. "Kenapa kolom tujuan ditentukan dari posisi penunjuk, bukan dari tumpang tindih kartu?"
 *    Jawab: bawaan dnd-kit memilih kolom yang paling tertimpa kartu; karena overlay kartu pernah bergeser, kartu mendarat di kolom yang salah
 *    (temuan uji klik 21 November 2026, dijelaskan di komentar lama di atas `RectLike`).
 */
/**
 * Logika murni di balik seret kartu pada papan Lamaran Saya (dnd-kit).
 *
 * Sensor: mouse (setelah bergeser 8 piksel, supaya klik biasa tidak jadi seretan), sentuhan (setelah ditahan
 * 250 ms, supaya menggulir halaman dengan jari tidak memindahkan kartu), dan keyboard (Spasi atau Enter
 * mengangkat, panah menggeser, Spasi atau Enter menjatuhkan, Esc membatalkan). PointerSensor tidak dipakai:
 * tanpa `touch-action: none` peramban membatalkan seretan jari (pointercancel) begitu halaman mulai
 * menggulir, jadi papan di tablet (layar 768 piksel ke atas) tidak bisa dipindah dengan jari.
 *
 * Catatan untuk uji otomatis: dnd-kit memakai gerakan pertama yang melewati batas jarak hanya untuk memulai
 * seretan, dan baru gerakan berikutnya yang menggeser kartu. Seretan sintetis yang hanya mengirim tekan,
 * satu gerakan, lalu lepas menjatuhkan kartu di kolom asalnya, jadi tidak memindahkan apa pun.
 *
 * Hanya impor relatif, supaya jalan di bawah `node --test` tanpa bundler.
 */

// `APPLICATION_STATUS_LABEL` = kamus kode status -> label Indonesia (mis. "follow_up" -> "Perlu tindak lanjut"). Dipakai untuk menyebut nama kolom di pengumuman pembaca layar.
// Ekstensi `.ts` ditulis eksplisit supaya file ini jalan di bawah `node --test` tanpa bundler (lihat komentar lama di atas).
import { APPLICATION_STATUS_LABEL } from "./statusLabels.ts";

/**
 * Enam kolom papan, dari kiri ke kanan. Urutannya harus sama dengan `APPLICATION_STATUSES` di `src/services/aiApplicationService.ts`.
 * `as const` membuat array hanya-baca dengan tipe tupel literal, sehingga `BoardStatus` di bawah menjadi gabungan tepat enam teks itu.
 * Kalau diubah: menambah atau mengurangi status di sini tanpa mengubah service membuat kolom papan dan status database tidak sinkron.
 */
/** Kolom papan, urutannya sama dengan APPLICATION_STATUSES di services/aiApplicationService.ts. */
export const BOARD_STATUSES = ["draft", "ready", "submitted", "follow_up", "responded", "closed"] as const;
// `typeof BOARD_STATUSES` = tipe array di atas; `[number]` = tipe elemen sembarang indeks, jadi hasilnya union "draft" | "ready" | "submitted" | "follow_up" | "responded" | "closed".
export type BoardStatus = (typeof BOARD_STATUSES)[number];

/**
 * Ambang mulai seret untuk mouse (sensor dnd-kit): `{ distance: 8 }` = penunjuk harus bergeser 8 piksel dulu. Kalau diubah: angka 0 membuat setiap klik
 * (membuka detail kartu) berpotensi dihitung sebagai seretan.
 */
/** Mouse: bergeser 8 piksel baru dianggap seretan. */
export const BOARD_MOUSE_CONSTRAINT = { distance: 8 } as const;
/**
 * Ambang sentuhan: ditahan `delay` 250 ms, dengan `tolerance` 8 piksel gerak yang masih dimaafkan selama menahan. Bergeser lebih dulu berarti pengguna sedang
 * menggulir halaman. Kalau diubah: delay terlalu kecil membuat kartu terangkat saat menggulir.
 */
/** Sentuhan: tahan 250 ms tanpa bergeser lebih dari 8 piksel; bergeser lebih dulu berarti menggulir. */
export const BOARD_TOUCH_CONSTRAINT = { delay: 250, tolerance: 8 } as const;

/**
 * Membaca status kolom dari `data` sebuah area lepas (droppable).
 *
 * Parameter: `data` (`unknown`, bentuk yang dipasang komponen: `{ status }`). Nilai kembali: `BoardStatus`, atau `null` bila bukan kolom papan yang dikenal.
 * Langkah: bila `data` objek, ambil `status`-nya (type assertion `as { status?: unknown }`); lalu pastikan berupa teks dan termasuk `BOARD_STATUSES`
 * (`as readonly string[]` melebarkan tipe supaya `.includes(status)` boleh dipanggil dengan teks biasa); selain itu null.
 * Efek samping: tidak ada.
 * Kalau diubah: bila pemeriksaan `includes` dihapus, data sembarang bisa dianggap kolom valid.
 */
/** Status kolom dari `data` sebuah droppable (`{ status }`); null bila bukan kolom papan yang dikenal. */
export function boardStatusOf(data: unknown): BoardStatus | null {
  // Ambil `status` dari data kolom tujuan bila berupa objek.
  const status = data && typeof data === "object" ? (data as { status?: unknown }).status : undefined;
  // Hanya status yang ada di BOARD_STATUSES diterima; selain itu null.
  return typeof status === "string" && (BOARD_STATUSES as readonly string[]).includes(status) ? (status as BoardStatus) : null;
}

/**
 * Bentuk minimal event "seretan berakhir" dari dnd-kit: `active` = kartu yang diseret, `over` = area tempat dilepas (null bila dilepas di luar kolom).
 */
export interface BoardDragEndInput {
  active: { id: string | number }; // kartu yang diseret (id)
  over: { data: { current?: unknown } } | null; // kolom tujuan (datanya memuat status); null bila dijatuhkan di luar kolom
}

/**
 * Menerjemahkan event seretan menjadi satu perintah pindah.
 *
 * Nilai kembali: `{ appId, status }` (kartu mana, ke kolom mana) atau `null` bila dilepas di luar kolom atau di atas sesuatu yang bukan kolom.
 * Efek samping: tidak ada; pemanggil (`applications.tsx`) yang kemudian memanggil service untuk menulis ke database. Pindah ke kolom yang sama diabaikan
 * pemanggil. `String(event.active.id)` karena id dnd-kit bisa angka atau teks.
 * Kalau diubah: mengembalikan objek walau `status` null membuat kartu dipindah ke kolom tak dikenal.
 */
/**
 * Hasil akhir seretan: kartu mana pindah ke kolom mana. null bila kartu dilepas di luar kolom, atau di atas
 * sesuatu yang bukan kolom. Pindah ke kolom yang sama ditangani pemanggil (moveApplication mengabaikannya).
 */
export function dragEndMove(event: BoardDragEndInput): { appId: string; status: BoardStatus } | null {
  // Dijatuhkan di luar kolom: tidak ada pemindahan.
  if (!event.over) return null;
  // Status kolom tujuan.
  const status = boardStatusOf(event.over.data.current);
  // Kolom sah: kembalikan id lamaran (teks) dan status baru; selain itu null.
  return status ? { appId: String(event.active.id), status } : null;
}

// ---- deteksi tabrakan: kolom di bawah penunjuk, bukan kolom yang paling tertimpa kartu -----------------------
// Temuan 21 (uji klik 21 November 2026): kartu dari "Draf" yang dilepas di "Siap dikirim" mendarat di kolom lain.
// Penyebabnya terlihat saat diulang di mode demo: DragOverlay dirender di dalam wadah `.animate-slide-*`. Animasi itu
// memakai fill-mode `both`, jadi `transform: translateX(0)` terakhir menetap dan membuat wadah itu menjadi
// containing block bagi `position: fixed`. Overlay tergeser sejauh posisi wadah, dan dnd-kit mengukur tabrakan dari
// persegi overlay (bukan dari penunjuk). Bawaan `rectIntersection` lalu memilih kolom yang salah.
// Dua perbaikan: overlay dirender di document.body (portal), dan kolom ditentukan dari posisi penunjuk.

// Bentuk persegi dan wadah secukupnya yang dibutuhkan fungsi deteksi tabrakan. Hanya bidang yang dipakai yang dideklarasikan (structural typing), supaya mudah dibuat palsu di tes.
interface RectLike { left: number; right: number; top: number; bottom: number }
interface ContainerLike { id: string | number; disabled?: boolean } // kolom penerima: id dan penanda nonaktif

export interface BoardCollisionArgs {
  droppableContainers: readonly ContainerLike[]; // daftar kolom penerima
  droppableRects: { get(id: string | number): RectLike | undefined }; // kotak posisi tiap kolom
  pointerCoordinates: { x: number; y: number } | null; // posisi kursor atau jari (null bila tidak ada)
  collisionRect: RectLike | null; // kotak kartu yang diseret
}

/**
 * Luas irisan dua persegi, 0 bila tidak bersinggungan. Lebar irisan = (batas kanan terkecil) dikurangi (batas kiri terbesar); tinggi irisan dengan cara serupa.
 * Irisan hanya bernilai bila lebar dan tinggi sama-sama positif.
 */
/** Luas irisan dua persegi; 0 bila tidak bersinggungan. */
function overlapArea(a: RectLike, b: RectLike): number {
  // Lebar irisan kedua kotak.
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  // Tinggi irisan kedua kotak.
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  // Luas irisan bila keduanya positif; selain itu 0.
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Deteksi tabrakan khusus papan: menentukan kolom tujuan seretan. Dipasang ke `DndContext` lewat prop `collisionDetection`.
 *
 * Parameter: `args` (kolom yang bisa menerima lepas, persegi tiap kolom, koordinat penunjuk, persegi kartu).
 * Nilai kembali: daftar `{ id }` kolom yang cocok, yang paling cocok di depan (bentuk yang diminta dnd-kit).
 * Langkah:
 * 1. Kumpulkan kolom yang punya persegi dan tidak dinonaktifkan.
 * 2. Mouse atau sentuhan (ada `pointerCoordinates`): kolom yang MEMUAT titik penunjuk. Di sela kolom atau di luar papan: daftar kosong, jadi kartu
 *    kembali ke tempat semula.
 * 3. Keyboard (tanpa penunjuk): hitung luas irisan persegi kartu dengan tiap kolom, buang yang 0, urutkan dari terbesar (`sort((a, b) => b.area - a.area)`).
 * Efek samping: tidak ada.
 * Kalau diubah: memakai irisan juga untuk mouse mengembalikan bug kartu mendarat di kolom yang salah.
 */
/**
 * Kolom tujuan seretan. Mouse dan sentuhan: kolom yang berisi titik penunjuk; di sela kolom atau di luar papan
 * tidak ada tujuan, jadi kartu kembali ke tempat semula. Keyboard (tanpa penunjuk): kolom yang paling tertimpa
 * persegi kartu. Mengembalikan senarai `{ id }` terurut dari yang paling cocok, bentuk yang dipakai dnd-kit.
 */
export function boardCollisionDetection(args: BoardCollisionArgs): { id: string | number }[] {
  // Destructuring objek: mengambil empat bidang dari `args` menjadi variabel lokal bernama sama.
  const { droppableContainers, droppableRects, pointerCoordinates, collisionRect } = args;
  // Daftar kolom aktif beserta kotaknya.
  const columns: { id: string | number; rect: RectLike }[] = [];
  // Telusuri tiap kolom penerima.
  for (const c of droppableContainers) {
    // Kotak kolom.
    const rect = droppableRects.get(c.id);
    // Hanya kolom yang punya kotak dan tidak nonaktif.
    if (rect && !c.disabled) columns.push({ id: c.id, rect });
  }
  // Bila posisi pointer diketahui:
  if (pointerCoordinates) {
    // Ambil koordinat x dan y.
    const { x, y } = pointerCoordinates;
    // Kembalikan kolom yang kotaknya memuat titik pointer.
    return columns
      .filter(({ rect }) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) // titik berada di dalam kotak
      .map(({ id }) => ({ id })); // hanya id yang dikembalikan
  }
  // Tanpa pointer dan tanpa kotak kartu: tidak ada tabrakan.
  if (!collisionRect) return [];
  // Cadangan: hitung luas irisan kartu dengan tiap kolom.
  return columns
    .map(({ id, rect }) => ({ id, area: overlapArea(collisionRect, rect) })) // pasangan id dan luas irisan
    .filter((c) => c.area > 0) // buang yang tidak beririsan
    .sort((a, b) => b.area - a.area) // urutkan dari irisan terbesar
    .map(({ id }) => ({ id })); // hanya id yang dikembalikan
}

// ---- status "Terkirim" hanya lewat konfirmasi -------------------------------------------------------------

/**
 * Apakah pemindahan ini diblokir karena tujuannya "Terkirim"?
 *
 * Parameter: `fromStatus` (kolom asal, boleh undefined), `toStatus` (kolom tujuan). Nilai kembali: true bila tujuan `submitted` dan asalnya bukan `submitted`.
 * Pindah keluar dari Terkirim ke kolom lain tetap boleh; menjatuhkan di kolom Terkirim yang sama tidak diblokir.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus fungsi ini dari `applications.tsx` membuat pengguna bisa menandai lamaran terkirim tanpa bukti agen.
 */
/**
 * Kartu tidak bisa dipindah ke "Terkirim" oleh pengguna (Hans, 25 November 2026). Sesi agen berjalan di peramban
 * worker yang tidak bisa dibuka pengguna, jadi status Terkirim hanya datang dari log pengiriman agen atau email.
 * Pindah dari "Terkirim" ke kolom lain tetap boleh.
 */
export function dropIntoSubmittedBlocked(fromStatus: string | undefined, toStatus: BoardStatus | string): boolean {
  // True bila tujuan "submitted" dan asalnya bukan "submitted": status Terkirim hanya diisi Applify.
  return toStatus === "submitted" && fromStatus !== "submitted";
}

/**
 * Teks dialog yang muncul saat pengguna mencoba memindahkan kartu ke Terkirim (`title`, `description`, `ok`). `description` juga dipakai sebagai pesan galat
 * oleh `assertClientStatusChangeAllowed`.
 */
export const SUBMITTED_BLOCKED_TEXT = {
  title: "Status Terkirim diisi oleh Applify", // judul peringatan
  // Isi penjelasan peringatan.
  description:
    "Kartu pindah ke Terkirim sendiri setelah agen benar-benar mengirim lamaran. Untuk mengirim, setujui lamarannya di halaman Persetujuan.", // kalimat: kartu pindah sendiri setelah agen mengirim
  ok: "Mengerti", // label tombol penutup
} as const; // objek tetap (as const)

/**
 * Penjaga tingkat layanan: melempar galat bila kode klien mencoba menulis status `submitted` langsung ke database.
 *
 * Parameter: `targetStatus`. Nilai kembali: tidak ada (`void`); bila `targetStatus === "submitted"` melempar `Error` berisi `SUBMITTED_BLOCKED_TEXT.description`.
 * Efek samping: melempar galat (pemanggil, `aiApplicationService`, tidak melanjutkan penulisan).
 * Kalau diubah: menghapus penjaga ini membuat blokir hanya ada di antarmuka, sehingga pemanggil lain di browser bisa melewatinya.
 */
/**
 * Penjaga tingkat layanan (FE-05): mencegah pemanggil browser menulis status `submitted` secara langsung ke DB
 * maupun memicu notifikasi Telegram/email tanpa bukti pengiriman agen atau email resmi.
 */
export function assertClientStatusChangeAllowed(targetStatus: string): void {
  // Menolak perubahan manual ke "submitted".
  if (targetStatus === "submitted") {
    // Lempar galat berisi alasan.
    throw new Error(SUBMITTED_BLOCKED_TEXT.description);
  }
}

// ---- teks pembaca layar (bawaan dnd-kit berbahasa Inggris) -------------------------------------------------

/**
 * Petunjuk untuk pembaca layar (diberikan ke dnd-kit lewat prop `accessibility`). Bawaan dnd-kit berbahasa Inggris, jadi diganti dengan teks Indonesia.
 */
export const BOARD_SCREEN_READER_INSTRUCTIONS =
  "Untuk memindahkan kartu, tekan Spasi atau Enter, geser dengan tombol panah, lalu tekan Spasi atau Enter lagi untuk menjatuhkannya di kolom. Tekan Esc untuk membatalkan."; // teks petunjuk untuk pembaca layar

/**
 * Deskripsi peran elemen untuk pembaca layar (atribut ARIA `roleDescription`) pada kartu yang bisa diseret.
 */
export const BOARD_ROLE_DESCRIPTION = "kartu yang bisa dipindahkan";

// Bentuk event seretan secukupnya untuk pengumuman: kartu aktif, dan area tempat penunjuk berada (boleh kosong).
interface DragRef {
  active: { id: string | number }; // kartu yang diseret
  over?: { id: string | number } | null; // kolom di bawahnya (bila ada)
}

/**
 * Membuat empat pengumuman pembaca layar (angkat, di atas kolom, jatuh, batal) berbahasa Indonesia.
 *
 * Parameter: `titleOf` (fungsi yang memberi judul kartu dari id; disediakan komponen). Nilai kembali: objek berisi `onDragStart`, `onDragOver`,
 * `onDragEnd`, `onDragCancel`, masing-masing fungsi `event -> teks`.
 * Langkah: nama kartu dari `titleOf`; nama kolom dari `APPLICATION_STATUS_LABEL` (bila tidak ada, `?? String(id)` memakai id apa adanya).
 * Efek samping: tidak ada. `??` = pakai nilai kanan bila kiri null/undefined.
 */
/** Pengumuman seretan berbahasa Indonesia; `titleOf` memberi judul kartu, label kolom dari statusLabels. */
export function boardAnnouncements(titleOf: (id: string) => string) {
  // Judul kartu dari id.
  const title = (e: DragRef) => titleOf(String(e.active.id));
  // Nama kolom (label status, atau id bila tak dikenal); kosong bila tidak di atas kolom.
  const column = (e: DragRef) => (e.over ? APPLICATION_STATUS_LABEL[String(e.over.id)] ?? String(e.over.id) : "");
  // Kembalikan teks pengumuman untuk pembaca layar.
  return {
    onDragStart: (e: DragRef) => `Kartu ${title(e)} diangkat.`, // kartu diangkat
    onDragOver: (e: DragRef) => (e.over ? `Kartu ${title(e)} ada di atas kolom ${column(e)}.` : `Kartu ${title(e)} tidak berada di atas kolom mana pun.`), // kartu di atas kolom atau tidak di atas kolom
    onDragEnd: (e: DragRef) => (e.over ? `Kartu ${title(e)} dijatuhkan di kolom ${column(e)}.` : `Kartu ${title(e)} dikembalikan ke tempat semula.`), // kartu dijatuhkan atau dikembalikan
    onDragCancel: (e: DragRef) => `Pemindahan dibatalkan. Kartu ${title(e)} kembali ke tempat semula.`, // pemindahan dibatalkan
  };
}
