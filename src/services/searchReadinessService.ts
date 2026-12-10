/*
 * =====================================================================================================
 * searchReadinessService.ts : "bahan pencarian" pengguna sebelum memindai lowongan
 * =====================================================================================================
 *
 * PERAN FILE
 * Sebelum pengguna menekan Cari lowongan, panel pencarian perlu tahu dua hal: apakah ada kata kunci tersimpan atau jabatan di profil
 * (kalau tidak ada, backend tidak punya bahan pencarian), dan lokasi apa yang tersimpan di Pengaturan Agen (dipakai bila kolom kota dikosongkan).
 * File ini membaca keduanya dengan sesi pengguna sendiri. Sifatnya "best effort": bila sumber gagal dibaca, petunjuk tidak muncul dan pencarian
 * tetap boleh dicoba, karena backend yang memutuskan.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: panel pemindai lowongan (src/components/AIJobScanner.tsx) dan halaman Lowongan (src/routes/jobs.tsx).
 *   - Memanggil: klien Supabase (src/lib/supabase.ts), automationApi.getSettings (src/services/automationApi.ts, ke backend Fastify),
 *     searchInputMissing (src/lib/searchReadiness.ts), hasSavedKeywords (src/lib/scanKeywords.ts).
 *   - Tes: tests/searchReadiness.test.ts, tests/searchLocation.test.ts, tests/scanKeywordsUat063.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti method service `SearchReadiness::for($user)` yang memeriksa dua sumber (tabel pengaturan lewat API, dan kolom current_title di profiles)
 * lalu mengembalikan DTO kecil. `Promise.all` ~ menjalankan dua pembacaan bersamaan; blok try/catch yang mengembalikan nilai netral ~ rescue() di Laravel.
 *
 * DAFTAR ISI
 *   - isMockMode       : pembaca env lokal untuk mode demo.
 *   - SearchReadiness  : tipe hasil (inputMissing, savedLocation, savedKeywords).
 *   - loadSearchReadiness : fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa galat tidak ditampilkan ke pengguna?
 *   J: Ini hanya petunjuk tambahan. Bila gagal, nilai netral dikembalikan (inputMissing false, lokasi kosong) dan pencarian tetap dijalankan; backend memutuskan.
 *   T: Dari mana kata kunci pencarian berasal bila kolom kata kunci kosong?
 *   J: Backend memakai kata kunci tersimpan di Pengaturan Agen lebih dulu, baru jabatan di profil. `savedKeywords` memberi tahu panel agar bisa menyebut asalnya.
 *   T: Apa yang terjadi bila baris `if (profile.error)` dihapus?
 *   J: Galat baca profil akan dianggap "jabatan kosong", sehingga petunjuk "isi kata kunci" bisa muncul padahal profil hanya gagal dibaca.
 */

// Klien Supabase untuk browser (src/lib/supabase.ts).
import { supabase } from "@/lib/supabase";
// Klien HTTP ke backend Fastify; di sini dipakai getSettings() (pengaturan agen pengguna).
import { automationApi } from "@/services/automationApi";
// Aturan murni: true bila tidak ada kata kunci tersimpan dan tidak ada jabatan.
import { searchInputMissing } from "@/lib/searchReadiness";
// Memeriksa apakah ada kata kunci berisi di pengaturan (kosong atau spasi saja dianggap tidak ada).
import { hasSavedKeywords } from "@/lib/scanKeywords";

// Fungsi lokal: true bila variabel env VITE_MOCK_MODE persis "true". (Ada juga isMockMode di src/lib/appConfig.ts; file ini memakai salinan lokal sendiri.)
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

// Bentuk hasil. Tiga field dijelaskan di komentar masing-masing di bawah.
export interface SearchReadiness {
  /** Tidak ada kata kunci tersimpan dan tidak ada jabatan di profil. */
  inputMissing: boolean;
  /** user_automation_settings.search_location ("" bila belum diisi atau tidak terbaca). */
  savedLocation: string;
  // loadSearchReadiness mengembalikan Promise<SearchReadiness>. Langkah: (1) `unknown` = nilai netral; (2) mode demo: kembalikan netral; (3) ambil pengguna login,
  // bila tidak ada kembalikan netral; (4) baca pengaturan agen dan jabatan profil bersamaan (Promise.all); (5) rapikan lokasi: `typeof ... === "string" ? trim : ""`;
  // (6) bila baca profil error, kembalikan tanpa menilai jabatan; (7) hitung inputMissing; (8) bila ada galat tak terduga, kembalikan netral.
  // Padanan SQL jabatan: SELECT current_title FROM profiles WHERE id = :userId LIMIT 1 (maybeSingle: satu baris atau null).
  // `settings?.search_location` = optional chaining: aman bila settings null. Kalau diubah: mengganti nilai netral `unknown` menjadi inputMissing true akan memunculkan petunjuk palsu saat jaringan gagal.
  /**
   * Ada kata kunci tersimpan di Pengaturan Agen (false bila kosong atau tidak terbaca). Backend memakainya sebelum profil, jadi
   * panel pencarian memakainya untuk menyebut asal kata kunci yang dipakai saat kolom kata kunci kosong (UAT-063).
   */
  savedKeywords: boolean;
}

/**
 * Bahan pencarian pengguna: apakah kata kunci/jabatan ada, dan lokasi yang tersimpan di Pengaturan Agen (dipakai bila kolom kota
 * dikosongkan, UAT-040). Dibaca dengan sesi pengguna sendiri. Best effort: bila salah satu sumber tidak terbaca, petunjuk
 * tidak muncul (inputMissing false, savedLocation kosong) dan pencarian tetap dicoba; backend yang memutuskan.
 */
export async function loadSearchReadiness(): Promise<SearchReadiness> {
  const unknown: SearchReadiness = { inputMissing: false, savedLocation: "", savedKeywords: false }; // keadaan bawaan bila tidak bisa dicek: anggap siap
  if (isMockMode()) return unknown; // mode demo: anggap siap
  try { // galat tak terduga ditangkap di catch
    const { data: { user } } = await supabase.auth.getUser(); // pengguna yang login
    if (!user) return unknown; // tanpa login: keadaan bawaan
    const [settings, profile] = await Promise.all([ // dua pembacaan paralel: pengaturan pencarian dan profil
      // Baca pengaturan agen pengguna lewat backend Fastify (automationApi.getSettings), bukan langsung ke tabel. Hasilnya dibaca bersamaan dengan jabatan profil.
      automationApi.getSettings(),
      // Baca jabatan profil langsung dari Supabase: padanan SQL SELECT current_title FROM profiles WHERE id = ? LIMIT 1. .maybeSingle() mengembalikan satu baris atau null, tanpa galat bila kosong. Cara lain: .single(), yang melempar galat bila baris tidak ada.
      supabase.from("profiles").select("current_title").eq("id", user.id).maybeSingle(),
    ]);
    const savedLocation = typeof settings?.search_location === "string" ? settings.search_location.trim() : ""; // lokasi tersimpan, dipangkas; "" bila tidak ada
    // STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
    const savedKeywords = hasSavedKeywords(settings?.search_keywords);
    if (profile.error) return { inputMissing: false, savedLocation, savedKeywords }; // bila profil gagal dibaca, jangan menuduh input kurang
    return { // kembalikan hasil lengkap
      inputMissing: searchInputMissing({ // true bila kata kunci pencarian dan jabatan saat ini sama-sama kosong
        // Kata kunci pencarian tersimpan dari pengaturan agen. Bisa undefined bila pengaturan belum ada.
        searchKeywords: settings?.search_keywords,
        // Jabatan saat ini dari baris profil. Casting `as` memberi tahu TypeScript bentuk datanya; `?.` aman bila data null.
        currentTitle: (profile.data as { current_title?: string | null } | null)?.current_title,
      }),
      savedLocation, // lokasi tersimpan
      savedKeywords, // apakah ada kata kunci tersimpan
    };
  // Galat tak terduga ditelan di sini. Hasilnya nilai netral, sehingga petunjuk tidak muncul dan pencarian tetap dicoba (backend yang memutuskan).
  } catch {
    return unknown; // keadaan bawaan
  }
}
