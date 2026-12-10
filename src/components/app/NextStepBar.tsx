/*
 * =====================================================================================================
 * NextStepBar.tsx : bilah satu baris "Langkah berikutnya" di atas isi halaman
 * =====================================================================================================
 *
 * PERAN FILE
 * Menuntun pengguna baru lewat checklist awal (lengkapi profil, unggah CV, buat draf, setujui, terkirim). Bilah ini menampilkan SATU
 * langkah yang belum selesai ("Langkah 2 dari 5: Unggah CV"), tombol menuju halamannya, dan tombol X untuk menyembunyikan langkah itu
 * selama sesi browser. Bila data checklist gagal dibaca, bilah cukup tidak tampil; halaman tetap jalan.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/app/AppShell.tsx (`<NextStepBar path={path} />` tepat sebelum isi halaman).
 *   - Memanggil: useAuth (src/contexts/AuthContext.tsx); loadChecklistFacts (src/services/checklistService.ts, membaca fakta dari Supabase);
 *     buildChecklist (src/lib/onboardingChecklist.ts, menyusun langkah dari fakta); nextStepBarState dan shouldRefreshChecklist
 *     (src/lib/nextStepBar.ts, aturan tampil); isMockMode (src/lib/appConfig.ts).
 *   - Tes: tests/nextStepBar.test.ts dan tests/reviewPolish.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-next-step-bar :path="request()->path()" />` di layout utama, yang menanyakan service "onboarding checklist"
 * lalu menampilkan banner sekali per langkah. State disembunyikan di sessionStorage mirip `session()->put('hidden_step', $id)`.
 *
 * KONSEP REACT DI FILE INI
 *   - Komponen = fungsi yang mengembalikan JSX; props = argumen dari induk (di sini `path`, alamat halaman aktif).
 *   - useState = variabel yang membuat komponen dirender ulang bila diubah lewat setter (checklist, hidden).
 *   - useEffect = kode yang jalan sesudah tampil dan setiap kali dependensinya berubah (di sini: membaca checklist tiap pindah halaman).
 *   - render ulang = fungsi komponen dipanggil lagi dengan state baru; layar hanya memperbarui bagian yang berbeda.
 *
 * DAFTAR ISI
 *   - HIDDEN_KEY            : kunci sessionStorage untuk id langkah yang disembunyikan.
 *   - lastPath, lastStepTo  : variabel tingkat modul, ingatan halaman dan tujuan langkah terakhir.
 *   - readHidden            : membaca id langkah tersembunyi dengan aman.
 *   - NextStepBar           : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa lastPath dan lastStepTo variabel modul, bukan useRef atau state?
 *   J: Komentar lama: setiap halaman memasang AppShell sendiri, sehingga bilah dibuat ulang tiap pindah halaman dan ref/state komponen
 *      ikut hilang. Variabel tingkat modul hidup selama aplikasi terbuka.
 *   T: Kapan checklist dibaca ulang tanpa cache?
 *   J: Saat pengguna baru meninggalkan halaman tujuan langkah yang tampil (misal selesai unggah CV di Profil): shouldRefreshChecklist true,
 *      sehingga loadChecklistFacts dipanggil dengan { force: true } dan bilah tidak tertinggal satu langkah.
 *   T: Kenapa ada `alive` di efek?
 *   J: Hasil pembacaan bisa datang setelah efek dibatalkan (pindah halaman cepat). `alive` mencegah setChecklist pada efek lama.
 *   T: Mengapa bilah tidak tampil di /dashboard?
 *   J: NEXT_STEP_HIDDEN_PATHS berisi "/dashboard" karena Beranda sudah memuat checklist yang sama; bilah akan menggandakannya.
 */

// Hook React: useEffect = kode sesudah tampil / saat dependensi berubah; useState = state komponen.
import { useEffect, useState } from "react";
// Link dari TanStack Router = tautan antar halaman tanpa muat ulang penuh.
import { Link } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG berbentuk komponen React: panah kanan dan ikon tutup.
import { ArrowRight, X } from "lucide-react";
// useAuth = hook penyedia data login (src/contexts/AuthContext.tsx).
import { useAuth } from "@/contexts/AuthContext";
// buildChecklist(fakta) = susun daftar langkah onboarding dan tentukan langkah berikutnya; `type Checklist` = bentuk hasilnya (hanya tipe).
import { buildChecklist, type Checklist } from "@/lib/onboardingChecklist";
// nextStepBarState = aturan tampil bilah; shouldRefreshChecklist = kapan harus baca ulang tanpa cache; NEXT_STEP_HIDDEN_PATHS = halaman tanpa bilah.
import { nextStepBarState, shouldRefreshChecklist, NEXT_STEP_HIDDEN_PATHS } from "@/lib/nextStepBar";
// isMockMode() = true bila aplikasi berjalan di mode demo (VITE_MOCK_MODE); bilah tidak dipasang di mode itu.
import { isMockMode } from "@/lib/appConfig";
// Pembaca fakta checklist dari Supabase dengan cache dua menit (src/services/checklistService.ts).
import { loadChecklistFacts } from "@/services/checklistService";

// Nama kunci di sessionStorage (penyimpanan per tab, hilang saat tab ditutup) untuk id langkah yang disembunyikan pengguna.
const HIDDEN_KEY = "applify-next-step-hidden";

// Dua variabel di bawah dibaca dan ditulis oleh semua pemasangan NextStepBar karena letaknya di luar komponen (tingkat modul):
// lastPath = alamat halaman pada pemasangan sebelumnya; lastStepTo = tujuan langkah yang terakhir ditampilkan.
// Setiap halaman memasang AppShell sendiri, jadi bilah dipasang ulang tiap pindah halaman: jalur terakhir dan tujuan
// langkah yang tampil disimpan di tingkat modul, bukan di ref komponen.
let lastPath: string | null = null;
let lastStepTo: string | null = null; // tujuan langkah yang terakhir ditampilkan; dipakai shouldRefreshChecklist untuk tahu pengguna baru meninggalkan halaman tujuan itu

/**
 * Membaca id langkah yang disembunyikan dari sessionStorage.
 * Nilai kembali: id (teks) atau null. Blok try/catch ada karena akses sessionStorage bisa melempar galat (misal mode privat tertentu
 * atau penyimpanan diblokir); saat itu fungsi menganggap tidak ada yang disembunyikan.
 */
function readHidden(): string | null {
  try { // try/catch karena sessionStorage bisa melempar galat (mode privat atau diblokir)
    return window.sessionStorage.getItem(HIDDEN_KEY); // id langkah yang disembunyikan di tab ini, atau null bila belum ada
  // catch: sessionStorage bisa melempar galat; kembalikan null (tidak ada langkah yang disembunyikan).
  } catch {
    // Tanpa galat, anggap tidak ada langkah yang disembunyikan.
    return null;
  }
}

// Props (destructuring dari objek argumen): `path` = alamat halaman aktif (misal "/jobs"), dari AppShell.
// Nilai kembali: null (bilah tidak tampil) atau JSX bilah. Efek samping: membaca Supabase (lewat cache), menulis sessionStorage saat disembunyikan.
// Kalau diubah: menghapus `skip` membuat bilah mencoba membaca data untuk pengguna yang belum login atau di mode demo.
// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts, e2e next-step-bar.spec) | E2E BELUM
/**
 * Satu baris di atas isi halaman: langkah checklist yang belum selesai dan tombol ke halamannya (lib/nextStepBar.ts).
 * Galat membaca data cukup menyembunyikan bilah; halaman tetap jalan.
 */
// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewPolish.test.ts) | E2E BELUM (target sentuh 44 px)
export function NextStepBar({ path }: { path: string }) {
  // Pengguna yang sedang login (null bila belum). Context diisi oleh AuthProvider di src/main.tsx.
  const { user } = useAuth();
  // checklist = hasil buildChecklist (null selagi belum dibaca atau gagal). Generics `<Checklist | null>` = tipe nilai state.
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  // hidden = id langkah yang disembunyikan. Argumen berbentuk fungsi = initializer malas: dijalankan sekali saat render pertama.
  // `typeof window === "undefined"` melindungi dari lingkungan tanpa browser; `readHidden()` baru dipanggil bila window ada.
  const [hidden, setHidden] = useState<string | null>(() => (typeof window === "undefined" ? null : readHidden()));
  // skip = true bila bilah tidak boleh bekerja: belum ada user.id, mode demo, atau halaman yang masuk daftar tanpa bilah (/dashboard).
  const skip = !user?.id || isMockMode() || NEXT_STEP_HIDDEN_PATHS.includes(path);

  // Efek di bawah, setiap `user?.id`, `path`, atau `skip` berubah (bukan hanya sekali): ambil fakta checklist lalu simpan sebagai state.
  // Pengguna baru saja meninggalkan halaman tujuan langkah yang tampil (mis. selesai mengunggah CV di Profil):
  // baca ulang supaya bilah tidak tertinggal satu langkah (review REQ-053).
  useEffect(() => {
    // Berhenti bila bilah dilewati. `!user?.id` diulang agar TypeScript tahu `user.id` aman dipakai di bawah (penyempitan tipe).
    if (skip || !user?.id) return;
    // force = true bila pengguna baru keluar dari halaman tujuan langkah yang tampil; dipakai melewati cache dua menit.
    const force = shouldRefreshChecklist(lastPath, path, lastStepTo);
    lastPath = path; // ingat halaman ini untuk pemasangan berikutnya; variabel tingkat modul, bukan state, karena bilah dipasang ulang tiap pindah halaman
    // `alive` = penanda efek masih berlaku; diubah false oleh fungsi pembersih agar hasil terlambat tidak mengubah state.
    let alive = true;
    // Rantai Promise: .then = bila berhasil susun checklist, ingat tujuan langkah berikutnya (`next?.to ?? null`), simpan ke state (bila alive);
    // .catch = bila gagal, kosongkan checklist sehingga bilah tidak tampil (galat sengaja tidak ditampilkan ke pengguna).
    loadChecklistFacts(user.id, { force })
      .then((facts) => { // berhasil memuat fakta (profil, CV, lamaran): susun checklist
        const next = buildChecklist(facts); // buildChecklist mengubah fakta menjadi daftar langkah dan menentukan langkah berikutnya
        lastStepTo = next.next?.to ?? null; // ingat tujuan langkah berikutnya untuk pemeriksaan di perpindahan halaman berikutnya
        if (alive) setChecklist(next); // simpan checklist ke state hanya bila efek masih berlaku
      })
      .catch(() => { if (alive) setChecklist(null); }); // gagal memuat: kosongkan checklist sehingga bilah tidak tampil; halaman tetap jalan
    // Pembersih efek: dijalankan sebelum efek berikutnya atau saat komponen dilepas.
    return () => { alive = false; };
  }, [user?.id, path, skip]); // efek jalan ulang bila akun, halaman, atau status skip berubah

  // state = data bilah siap tampil ({ step, number, total, showButton }) atau null bila bilah tidak perlu tampil
  // (checklist belum ada, langkah ini disembunyikan, sudah selesai semua, atau halaman tujuannya sedang dibuka).
  const state = skip ? null : nextStepBarState(checklist, path, hidden);
  // Return awal null = komponen tidak menggambar apa pun.
  if (!state) return null;

  // Handler tombol X: simpan id langkah ke sessionStorage (dalam try/catch; bila diblokir, cukup disembunyikan sampai muat ulang) lalu
  // perbarui state `hidden` supaya bilah langsung hilang.
  const hide = () => {
    try { // try/catch karena sessionStorage bisa diblokir
      window.sessionStorage.setItem(HIDDEN_KEY, state.step.id); // simpan id langkah yang disembunyikan; hilang saat tab ditutup (bukan localStorage)
    // catch: penyimpanan diblokir; langkah tetap disembunyikan sampai halaman dimuat ulang.
    } catch {
      /* tanpa sessionStorage: cukup disembunyikan sampai muat ulang */
    }
    setHidden(state.step.id); // perbarui state agar bilah langsung hilang tanpa menunggu muat ulang
  };

  // Struktur JSX di bawah: <div role="region"> > <p> "Langkah N dari M: judul" > tautan <Link to={state.step.to}> bertombol bila showButton >
  // tombol X menyembunyikan. `{x && (...)}` = render bersyarat (seperti @if). Elemen interaktif punya tinggi minimal 44 px (sasaran sentuh).
  return (
    // Kontainer bilah: wilayah ARIA dengan data-testid untuk tes.
    <div
      // role=region: penanda wilayah untuk teknologi bantu.
      role="region"
      // aria-label: nama wilayah yang dibacakan pembaca layar.
      aria-label="Langkah berikutnya"
      // data-testid: penanda untuk tes end-to-end.
      data-testid="next-step-bar"
      // className: tata letak flex dan warna biru bilah (Tailwind).
      className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#0A5BE0]/20 bg-[#0A5BE0]/[4%] px-3 py-2 text-sm"
    >
      {/* Teks bilah: nomor langkah dan judulnya. */}
      <p className="min-w-0 flex-1 basis-56">
        {/* Penanda urutan, misalnya Langkah 2 dari 5. */}
        <span className="text-muted-foreground tabular-nums">Langkah {state.number} dari {state.total}: </span>
        {/* Judul langkah yang belum selesai. */}
        <span className="font-semibold">{state.step.title}</span>
      </p>
      {/* Tombol menuju halaman langkah hanya tampil bila showButton benar (tidak tampil di halaman tujuan itu sendiri). */}
      {state.showButton && (
        // Tautan ke halaman langkah; hanya dirender bila showButton benar.
        <Link
          // to: alamat tujuan langkah (state.step.to).
          to={state.step.to}
          // className: tombol biru dengan tinggi minimal 44 px (min-h-11) untuk sasaran sentuh.
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-3 text-sm font-semibold text-white hover:bg-[#0256d3]"
        >
          {/* Teks ajakan (CTA) dan ikon panah. */}
          {state.step.cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      {/* Tombol X menyembunyikan bilah untuk langkah ini selama tab terbuka; area sentuh 44 px. */}
      <button
        // Tombol X: type=button supaya tidak mengirim form.
        type="button"
        // onClick: sembunyikan langkah ini (fungsi hide di atas).
        onClick={hide}
        // aria-label: nama tombol untuk pembaca layar.
        aria-label="Sembunyikan langkah berikutnya"
        // className: area sentuh 44 px (h-11 w-11).
        className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:bg-black/[5%]"
      >
        {/* Ikon X dekoratif. */}
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
