/**
 * =====================================================================================================
 * authSession.ts : menunggu sesi login Supabase benar-benar siap setelah pengguna kembali dari OAuth/email
 * =====================================================================================================
 *
 * PERAN FILE
 * Saat pengguna menekan "Masuk dengan Google" atau tautan verifikasi email, browser kembali ke Applify dengan
 * token di alamat (URL). Library Supabase di browser memproses token itu secara asinkron (di latar), jadi
 * sesaat setelah halaman terbuka `getSession()` bisa saja masih kosong. File ini berisi satu fungsi,
 * `waitForSession`, yang menunggu sampai sesi muncul dengan dua cara sekaligus (event dan pembacaan berkala)
 * dan berhenti pada batas waktu atau saat dibatalkan.
 *
 * POSISI DI ALUR APPLIFY
 *   src/routes/auth.callback.tsx (halaman /auth/callback)
 *     -> waitForSession(supabase, { signal })      (file ini)
 *     -> bila sesi ada: halaman callback mengarahkan ke /profile (pengguna baru) atau /dashboard
 *        atau alamat tujuan yang disimpan sebelum login; bila tidak: tampil pesan galat.
 *   Tes: tests/authSession.test.ts (memakai klien Supabase tiruan, makanya tipe `AuthClientLike` ada).
 *
 * ANALOGI LARAVEL
 * Mirip pengguna yang kembali dari callback Socialite. Bedanya, di Laravel sesi dibuat oleh server pada request
 * yang sama (langsung siap), sedangkan di aplikasi satu halaman (SPA) seperti Applify sesinya dibuat oleh
 * library JS di browser dan butuh waktu. Pola "tunggu sampai siap, dengan batas waktu" ini mirip polling
 * status sebuah job di antrean.
 *
 * DAFTAR ISI
 *   SessionLike, AuthClientLike<S>   : bentuk minimal sesi dan klien auth (supaya mudah ditiru di tes)
 *   WaitForSessionOptions            : timeoutMs, pollMs, signal
 *   WaitForSessionResult<S>          : { session, error, cancelled }
 *   SESSION_EVENTS                   : nama event auth yang dianggap "sesi sudah ada"
 *   waitForSession()                 : fungsi utama
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak cukup memanggil getSession() sekali setelah jeda 1 detik?"
 *    Jawab: di koneksi lambat 1 detik tidak cukup, dan hasilnya "sesimu tidak ditemukan" padahal login sebenarnya
 *    berhasil. Menunggu event ditambah pembacaan berkala lebih tahan terhadap kecepatan jaringan.
 * 2. "Kenapa langganan event harus selalu dilepas (unsubscribe)?"
 *    Jawab: kalau tidak, listener tetap hidup setelah selesai (kebocoran memori) dan bisa memicu efek ganda.
 *    Semua jalur akhir lewat fungsi `finish`, yang selalu melepasnya.
 * 3. "Apa yang terjadi bila 9 detik habis tanpa sesi?"
 *    Jawab: Promise selesai dengan `{ session: null, error: null, cancelled: false }`. Pemanggil memperlakukan
 *    ini sebagai "sesi tidak ditemukan" dan menampilkan pesan agar pengguna mencoba masuk lagi.
 * 4. "Kenapa file ini tidak mengimpor Supabase?"
 *    Jawab: sesuai catatan lama di bawah, agar bisa dites langsung dengan `node --test` memakai klien palsu.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

/**
 * Menunggu sesi Supabase sesudah pengguna kembali dari OAuth atau tautan email.
 *
 * Token di alamat diproses Supabase secara asinkron. Membaca `getSession()` satu kali sesudah jeda tetap 1 detik gagal
 * di koneksi lambat ("sesimu tidak ditemukan"). Di sini sesi ditunggu lewat peristiwa `onAuthStateChange`
 * (SIGNED_IN, INITIAL_SESSION, TOKEN_REFRESHED) ditambah pembacaan berkala, sampai batas waktu. Berlangganan selalu
 * dilepas, juga saat dibatalkan.
 *
 * TypeScript murni tanpa impor Supabase, supaya bisa diuji langsung oleh `node --test`.
 */

/**
 * SessionLike: bentuk MINIMAL sebuah sesi yang dibutuhkan fungsi ini, yaitu ada tidaknya `user`.
 * Sesi asli Supabase punya lebih banyak field (access_token dan lain-lain), tetapi file ini hanya peduli `user`.
 * TypeScript memakai "structural typing": objek apa pun yang punya bentuk ini dianggap cocok, tanpa perlu
 * `implements` seperti di PHP.
 */
export interface SessionLike {
  user?: { id?: string } | null; // pengguna yang login (id), bila ada
}

/**
 * AuthClientLike<S>: bentuk minimal klien Supabase yang dipakai: hanya `auth.getSession` dan
 * `auth.onAuthStateChange`. Klien Supabase asli memenuhi bentuk ini, dan tes cukup memberi objek palsu.
 *
 * `<S extends SessionLike>` adalah generic: S adalah tipe sesi yang akan dikembalikan apa adanya
 * (minimal SessionLike). Efeknya, pemanggil yang memberi klien Supabase mendapat sesi bertipe Supabase
 * lengkap tanpa perlu casting. Mirip `@template T` di docblock PHP.
 *  - getSession(): membaca sesi saat ini; menjawab Promise berisi `{ data: { session }, error? }`.
 *  - onAuthStateChange(cb): mendaftarkan callback yang dipanggil tiap status login berubah; mengembalikan
 *    objek langganan yang punya `unsubscribe()` untuk berhenti mendengarkan.
 */
export interface AuthClientLike<S extends SessionLike> {
  auth: { // bagian auth dari klien Supabase
    getSession(): Promise<{ data: { session: S | null }; error?: unknown }>; // baca sesi sekarang
    onAuthStateChange(cb: (event: string, session: S | null) => void): { data: { subscription: { unsubscribe(): void } } }; // berlangganan perubahan status login
  };
}

/**
 * Opsi `waitForSession`. Semua opsional (tanda `?`). `signal` adalah AbortSignal bawaan browser:
 * pemanggil membuat `new AbortController()` lalu memanggil `controller.abort()` untuk membatalkan
 * (di auth.callback.tsx dipanggil saat komponen dilepas/unmount).
 */
export interface WaitForSessionOptions {
  /** Batas tunggu total (ms). Bawaan 9000. */
  timeoutMs?: number;
  /** Jarak pembacaan berkala `getSession()` (ms). Bawaan 400. */
  pollMs?: number;
  /** Batalkan penantian (komponen dilepas). Hasilnya `{ session: null, error: null, cancelled: true }`. */
  signal?: AbortSignal;
}

/**
 * Hasil `waitForSession`. Ada empat kemungkinan yang bisa dibedakan pemanggil:
 *  - sesi ada            : `{ session: S, error: null, cancelled: false }`
 *  - galat dari Supabase : `{ session: null, error: <galat>, cancelled: false }`
 *  - dibatalkan          : `{ session: null, error: null, cancelled: true }`
 *  - waktu habis         : `{ session: null, error: null, cancelled: false }` (tanpa sesi dan tanpa galat)
 * Fungsi ini tidak pernah melempar galat (reject); semua keadaan dilaporkan lewat objek ini.
 */
export interface WaitForSessionResult<S> {
  session: S | null; // sesi yang didapat (null bila tidak ada)
  /** Galat dari `getSession()` bila ada. Penantian berhenti pada galat pertama. */
  error: unknown | null;
  cancelled: boolean; // true bila penantian dibatalkan
}

/**
 * SESSION_EVENTS: nama event dari `onAuthStateChange` yang dianggap berarti "sesi sudah ada".
 *  - SIGNED_IN        : pengguna baru saja masuk.
 *  - INITIAL_SESSION  : sesi awal terbaca saat library dimulai.
 *  - TOKEN_REFRESHED  : token diperbarui (berarti sesi valid).
 * Event lain (mis. SIGNED_OUT) diabaikan. `Set` dipakai agar pengecekan `.has()` cepat dan tanpa duplikat.
 * Kalau diubah: menghapus "INITIAL_SESSION" membuat penantian bergantung pada pembacaan berkala saja bila
 * sesi sudah ada sejak awal.
 */
const SESSION_EVENTS = new Set(["SIGNED_IN", "INITIAL_SESSION", "TOKEN_REFRESHED"]);

/**
 * Menunggu sampai `client` punya sesi dengan `user`, atau sampai waktu habis, galat, atau dibatalkan.
 *
 * Parameter:
 *  - client: klien dengan `auth.getSession` dan `auth.onAuthStateChange` (klien Supabase asli di aplikasi).
 *  - opts: timeoutMs (bawaan 9000 ms), pollMs (bawaan 400 ms, minimal 10), signal (AbortSignal untuk batal).
 * Nilai kembali: Promise<WaitForSessionResult<S>>. Promise ini tidak pernah di-reject; selalu resolve satu kali.
 *
 * Langkah kerja:
 *  1. Normalkan opsi: timeout tidak negatif, jarak baca minimal 10 ms (`??` memakai bawaan bila opsi tidak diisi).
 *  2. Siapkan keadaan bersama (`finished`, dua timer, langganan) dan fungsi `finish` yang hanya bekerja SEKALI:
 *     menandai selesai, mematikan timer, melepas langganan, lalu meresolve hasil.
 *  3. Bila signal sudah dibatalkan sejak awal, langsung selesai sebagai `cancelled`. Bila baru dibatalkan nanti,
 *     pasang listener `abort` (sekali pakai) yang memanggil `finish`.
 *  4. Berlangganan event auth. Begitu event yang termasuk SESSION_EVENTS datang dengan `session.user`, selesai.
 *  5. Mulai pembacaan berkala `poll`: baca `getSession()`; ada sesi = selesai; ada galat = selesai dengan galat;
 *     belum ada = jadwalkan `poll` lagi setelah pollMs.
 *  6. Pasang timer batas waktu (`deadline`) yang menyelesaikan dengan sesi null bila tidak ada hasil lain.
 *
 * Efek samping: mendaftarkan listener dan timer, lalu SELALU membersihkan keduanya saat selesai. Memanggil
 * `getSession()` berulang. Tidak mengubah state apa pun di luar fungsi ini.
 * Kalau diubah: bila `finish` tidak lagi memakai penjaga `finished`, hasil bisa diresolve ganda dan timer
 * bocor. Bila langganan tidak dilepas, callback tetap hidup setelah halaman berpindah.
 */
export function waitForSession<S extends SessionLike>(client: AuthClientLike<S>, opts: WaitForSessionOptions = {}): Promise<WaitForSessionResult<S>> {
  // Langkah 1. `opts.timeoutMs ?? 9000` = pakai 9000 bila opsi tidak diisi (null/undefined).
  const timeoutMs = Math.max(0, opts.timeoutMs ?? 9000);
  const pollMs = Math.max(10, opts.pollMs ?? 400); // jarak pembacaan berkala, minimal 10 ms
  // `new Promise((resolve) => {...})` membungkus kode berbasis timer/callback menjadi Promise yang bisa di-`await`.
  // `resolve(x)` dipanggil tepat sekali untuk "menyelesaikan" Promise dengan nilai x.
  return new Promise((resolve) => {
    // Keadaan bersama yang dibaca/ditulis oleh banyak callback di bawah (closure).
    let finished = false;
    // ReturnType<typeof setTimeout>: tipe "pegangan timer" apa pun yang dipakai lingkungan (browser atau Node).
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let deadline: ReturnType<typeof setTimeout> | null = null; // timer batas waktu
    let subscription: { unsubscribe(): void } | null = null; // langganan event auth

    // Langkah 2: satu-satunya pintu keluar. Idempoten: pemanggilan kedua dan seterusnya tidak berbuat apa-apa.
    const finish = (result: WaitForSessionResult<S>) => {
      // Sudah selesai: abaikan panggilan kedua dan seterusnya.
      if (finished) return;
      // Tandai selesai.
      finished = true;
      // Hentikan timer pembacaan berkala.
      if (pollTimer) clearTimeout(pollTimer);
      // Hentikan timer batas waktu.
      if (deadline) clearTimeout(deadline);
      try { // melepas langganan bisa melempar galat
        // `?.` (optional chaining): panggil unsubscribe hanya bila subscription tidak null.
        subscription?.unsubscribe();
      } catch { // galat saat melepas langganan
        // Melepas langganan yang sudah lepas tidak boleh menggagalkan hasil.
      }
      // Selesaikan Promise dengan hasil.
      resolve(result);
    };

    // Langkah 3: pembatalan. `{ once: true }` membuat listener otomatis dicabut setelah dipanggil satu kali.
    if (opts.signal?.aborted) return finish({ session: null, error: null, cancelled: true });
    // Pasang pendengar pembatalan sekali pakai.
    opts.signal?.addEventListener("abort", () => finish({ session: null, error: null, cancelled: true }), { once: true });

    // Langkah 4: berlangganan event. Callback hanya dipanggil Supabase saat status login berubah.
    // Callback hanya mencatat sesi; tidak memanggil Supabase lagi di dalamnya (bisa saling mengunci).
    try {
      // onAuthStateChange mengembalikan { data: { subscription } }; yang disimpan hanya `subscription`
      // supaya bisa dilepas lewat `finish`. `session?.user` memastikan sesi ada DAN punya user (bukan sesi kosong).
      subscription = client.auth.onAuthStateChange((event, session) => {
        // Event masuk yang sah (SIGNED_IN dan sejenisnya) dengan user: selesai.
        if (SESSION_EVENTS.has(event) && session?.user) finish({ session, error: null, cancelled: false });
      }).data.subscription; // ambil objek subscription dari hasil
      // Callback yang dipanggil sinkron sudah menyelesaikan sebelum langganan tersimpan: lepas sekarang.
      // (Saat itu `finish` sudah jalan tetapi `subscription` masih null, jadi belum sempat melepasnya.)
      if (finished) subscription?.unsubscribe();
    } catch { // berlangganan gagal
      // Bila berlangganan gagal, penantian tetap jalan hanya dengan pembacaan berkala di bawah.
      subscription = null;
    }
    // Sudah selesai (mis. event datang sinkron): jangan mulai poll atau timer lagi.
    if (finished) return;

    // Langkah 5: pembacaan berkala. Fungsi async menjadwalkan dirinya sendiri lagi lewat setTimeout
    // (rekursi lewat timer), bukan setInterval, sehingga dua pembacaan tidak pernah tumpang tindih.
    const poll = async () => {
      // Sudah selesai: berhenti.
      if (finished) return;
      try { // getSession bisa melempar galat
        // Destructuring: ambil `data` dan `error` dari objek hasil. `await` menunggu Promise getSession selesai.
        const { data, error } = await client.auth.getSession();
        // Selama menunggu jawaban, penantian bisa saja sudah selesai (event atau batal): periksa lagi.
        if (finished) return;
        // Galat dari Supabase menghentikan penantian pada galat pertama (tidak diulang).
        if (error) return finish({ session: null, error, cancelled: false });
        // `data?.session?.user`: aman bila data atau session null.
        if (data?.session?.user) return finish({ session: data.session, error: null, cancelled: false });
      } catch (err) { // getSession melempar galat
        // getSession melempar (bukan mengembalikan galat): laporkan sebagai galat, kecuali sudah selesai.
        if (!finished) return finish({ session: null, error: err, cancelled: false });
        // Berhenti; tidak menjadwalkan pembacaan lagi.
        return;
      }
      // Belum ada sesi: jadwalkan pembacaan berikutnya setelah pollMs.
      if (!finished) pollTimer = setTimeout(poll, pollMs);
    };

    // Langkah 6: batas waktu. Bila sampai di sini tanpa hasil lain, selesai tanpa sesi dan tanpa galat.
    deadline = setTimeout(() => finish({ session: null, error: null, cancelled: false }), timeoutMs);
    // `void` menegaskan bahwa Promise dari poll() sengaja tidak ditunggu (hasilnya lewat `finish`).
    void poll();
  });
}
