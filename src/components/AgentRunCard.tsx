/*
 * =====================================================================================================
 * AgentRunCard.tsx : kartu "jalan agen" ekstensi di halaman /approvals
 * =====================================================================================================
 *
 * PERAN FILE
 * Menampilkan apa yang sedang dikerjakan atau ditunggu agen AI di ekstensi browser untuk satu persetujuan: ringkasan agen,
 * petunjuk bila agen butuh bantuan (takeover: pengguna mengetik password/OTP/CAPTCHA sendiri, atau input: pengguna menjawab
 * pertanyaan), tombol "Lanjutkan"/"Kirim jawaban", dan pemakaian token model. Komponen ini membaca baris terbaru dari tabel
 * `extension_agent_runs` dan mengeceknya ulang berkala (polling) selama jalan agen belum selesai.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/approvals.tsx (`<AgentRunCard approvalId={request.id} formFacts={...} />`).
 *   - Memanggil: loadLatestAgentRun dan replyAgentRun di src/services/agentRunService.ts; agentRunCardView, shouldPollAgentRun,
 *     AGENT_RUN_POLL_MS di src/lib/agentRunCard.ts (logika tampilan murni, ada di sana supaya mudah dites).
 *   - Tes: tests/uat055ElevenLabsCard.test.ts dan tests/agentRunCardReq048.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip komponen Livewire dengan `wire:poll.5s` yang membaca model `ExtensionAgentRun` terbaru lalu menampilkannya, dan form
 * kecil untuk membalas. `agentRunCardView` ~ ViewModel/Presenter yang mengubah baris database menjadi data siap tampil.
 *
 * KONSEP REACT DI FILE INI
 *   - Komponen = fungsi yang mengembalikan JSX; props = argumen dari induk; useState = variabel yang memicu render ulang bila diubah;
 *     render ulang = fungsi komponen dipanggil lagi dengan state baru.
 *   - useEffect = kode yang jalan sesudah tampil dan setiap kali isi daftar dependensinya berubah; fungsi yang di-return = pembersih.
 *   - useId = pembuat id unik stabil, dipakai untuk menghubungkan <label> dengan <textarea>.
 *
 * DAFTAR ISI
 *   - PRIMARY : kelas CSS tombol utama.
 *   - TONE    : peta nada kartu -> kelas warna.
 *   - AgentRunCard (export default) : komponen; berisi efek polling dan handler `submit`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Bagaimana kartu tahu harus mengecek ulang?
 *   J: Efek `useEffect` memanggil `tick`, yang membaca baris terbaru dan, selama shouldPollAgentRun(row) true (status belum "finished"),
 *      menjadwalkan dirinya lagi tiap AGENT_RUN_POLL_MS (5 detik) lewat setTimeout. Pembersih efek menghentikan penjadwalan.
 *   T: Kenapa `busy` ada di daftar dependensi useEffect?
 *   J: Setiap kali `busy` berubah (misal sesudah jawaban terkirim) efek dijalankan ulang sehingga baris baru langsung dibaca,
 *      bukan menunggu giliran polling berikutnya. Alasan pastinya tidak tercatat di kode; ini kesimpulan dari susunan dependensinya.
 *   T: Apakah Applify mengetik password pengguna?
 *   J: Tidak. Pada ask_kind "takeover" pengguna mengetik sendiri di tab lowongan lalu menekan Lanjutkan (lihat src/lib/agentRunCard.ts).
 *   T: Apa fungsi flag `alive` di dalam efek?
 *   J: Mencegah setRow dipanggil sesudah komponen dilepas atau efek dibuat ulang, karena hasil jaringan bisa datang terlambat.
 */

// Hook React: useEffect = kode sesudah tampil / saat dependensi berubah; useId = id unik stabil; useState = state komponen.
import { useEffect, useId, useState } from "react";
// lucide-react = pustaka ikon SVG berbentuk komponen React: Bot (agen) dan Loader2 (spinner).
import { Bot, Loader2 } from "lucide-react";
// Dari src/lib/agentRunCard.ts: jeda polling (5 detik), pembuat data tampilan kartu dari baris database, penentu apakah perlu polling,
// dan tipe (AgentRunRow = satu baris extension_agent_runs; AgentRunFormFacts = fakta log isian untuk pemeriksaan silang).
import { AGENT_RUN_POLL_MS, agentRunCardView, shouldPollAgentRun, type AgentRunFormFacts, type AgentRunRow } from "@/lib/agentRunCard";
// Layanan data: loadLatestAgentRun (SELECT baris terbaru dari Supabase) dan replyAgentRun (mengirim jawaban/lanjutkan ke backend).
import { loadLatestAgentRun, replyAgentRun } from "@/services/agentRunService";

// PRIMARY = kelas Tailwind tombol utama (biru, tinggi minimal 44 px untuk sasaran sentuh). TONE = kamus nada kartu -> warna garis dan latar:
// info (biru), action (kuning, butuh pengguna), success (hijau), warning (oranye). `Record<string, string>` = objek kamus teks ke teks.
// STATUS REQ-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentRunCardReq048.test.ts) | E2E BELUM
const PRIMARY = "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:cursor-not-allowed disabled:opacity-60";
const TONE: Record<string, string> = { // peta nada kartu -> kelas warna Tailwind
  info: "border-blue-100 bg-blue-50", // informasi: biru
  action: "border-amber-200 bg-amber-50", // perlu tindakan pengguna: kuning
  success: "border-green-200 bg-green-50", // berhasil: hijau
  warning: "border-orange-200 bg-orange-50", // peringatan: oranye
};

// Props (destructuring): approvalId = id persetujuan yang dipantau; formFacts = log isian ekstensi untuk persetujuan ini (opsional,
// bawaan null) yang dipakai memeriksa silang klaim "selesai" dari model.
// Nilai kembali: null (belum ada jalan agen atau tak ada tampilan) atau JSX kartu berwarna.
// Efek samping: membaca Supabase berkala (polling), mengirim jawaban ke backend saat tombol ditekan.
// Kalau diubah: menghapus `[approvalId, busy]` dari dependensi menjadikan efek hanya jalan sekali; baris tidak ikut ter-refresh setelah balasan.
/** Kartu jalan agen ekstensi (REQ-048): apa yang ditunggu agen, tombol Lanjutkan, jawaban fakta pribadi, dan token. */
export default function AgentRunCard({ approvalId, formFacts = null }: { approvalId: string; formFacts?: AgentRunFormFacts | null }) {
  // row = baris jalan agen terbaru (atau null); answer = isi kotak jawaban; busy = sedang mengirim jawaban; error = pesan galat (atau null).
  // Generics `<AgentRunRow | null>` memberi tipe nilai state. `useId()` menghasilkan id unik untuk pasangan label-kolom isian.
  const [row, setRow] = useState<AgentRunRow | null>(null);
  const [answer, setAnswer] = useState(""); // teks jawaban pengguna untuk agen
  const [busy, setBusy] = useState(false); // true saat balasan sedang dikirim
  const [error, setError] = useState<string | null>(null); // pesan galat pengiriman balasan
  const inputId = useId(); // id unik untuk menghubungkan label dan kotak jawaban

  // Efek polling. Dijalankan saat pertama tampil dan tiap `approvalId` atau `busy` berubah. Langkah: (1) `alive` = penanda efek masih berlaku,
  // `timer` = pegangan setTimeout; (2) tick(): baca baris terbaru dari Supabase (galat dianggap null lewat .catch); (3) bila efek sudah
  // tidak berlaku, berhenti; (4) simpan ke state; (5) bila jalan agen belum selesai, jadwalkan tick lagi 5 detik kemudian.
  // KONSEP: agen ekstensi (browser) mencatat tiap sesi kerjanya di tabel extension_agent_runs. Kartu ini membaca run terbaru lewat loadLatestAgentRun (SELECT ... FROM extension_agent_runs WHERE approval_id = :id ORDER BY created_at DESC LIMIT 1), mengulang tiap AGENT_RUN_POLL_MS selama run masih berjalan (polling), dan memberi pengguna kotak jawaban bila agen bertanya.
  // Pola polling: setTimeout yang memanggil dirinya sendiri hanya bila shouldPollAgentRun(next) true; cleanup mematikan timer dan menandai alive false supaya hasil lambat tidak mengubah state. Cara lain yang hasilnya sama: setInterval (bisa menumpuk bila satu permintaan lambat), atau TanStack Query dengan refetchInterval. Kalau diubah: tanpa cleanup timer berjalan terus setelah kartu hilang; dependency [approvalId, busy] membuat data dimuat ulang tepat setelah pengguna membalas.
  useEffect(() => {
    let alive = true; // penanda bahwa efek belum dibersihkan
    let timer: ReturnType<typeof setTimeout> | null = null; // id timer berikutnya
    const tick = async () => { // satu putaran: ambil run terbaru
      const next = await loadLatestAgentRun(approvalId).catch(() => null); // galat jaringan dianggap "belum ada run" (tidak melempar)
      if (!alive) return; // komponen sudah dilepas: abaikan hasil
      setRow(next); // simpan run terbaru
      if (shouldPollAgentRun(next)) timer = setTimeout(tick, AGENT_RUN_POLL_MS); // lanjutkan polling hanya bila run belum selesai
    };
    // `void` = sengaja tidak menunggu Promise (fire and forget); tick menjadwalkan dirinya sendiri.
    void tick();
    // Pembersih efek: dijalankan sebelum efek dibuat ulang atau saat komponen dilepas. Menandai `alive` false dan membatalkan timer yang tertunda.
    return () => {
      alive = false; // cleanup: tandai tidak hidup lagi
      if (timer) clearTimeout(timer); // batalkan timer yang menunggu
    };
  }, [approvalId, busy]); // dependency: ulangi saat persetujuan berganti atau selesai membalas

  // Bagian di bawah dihitung ulang tiap render: `view` = data tampilan siap pakai (judul, nada warna, teks, apakah perlu input/bisa lanjut).
  // Return awal `null`: tidak menggambar apa pun bila belum ada baris atau agentRunCardView menjawab null.
  // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
  // formFacts = log isian ekstensi untuk persetujuan ini: kolom wajib yang kosong mengalahkan klaim "sudah lengkap" dari model.
  const view = agentRunCardView(row, formFacts);
  if (!row || !view) return null; // tidak ada run atau tidak ada yang ditampilkan: tidak menggambar apa pun

  // Handler tombol: (1) tandai sibuk dan kosongkan galat; (2) kirim balasan ke backend (hanya mengirim isi jawaban bila kartu memang meminta input,
  // yang dipangkas spasinya lewat `.trim()`); (3) kosongkan kotak jawaban; (4) galat: simpan pesan, cadangan "Gagal mengirim. Coba lagi.";
  // (5) finally: sibuk dimatikan. `err instanceof Error` memeriksa bahwa objek galat memang Error sebelum membaca .message.
  const submit = async () => {
    setBusy(true); // tandai sedang mengirim
    setError(null); // hapus galat lama
    try { // pengiriman bisa gagal
      await replyAgentRun(row.id, view.needsInput ? answer.trim() : undefined); // POST balasan ke backend; kirim teks bila agen bertanya, selain itu kirim tanpa isi (tombol Lanjutkan)
      setAnswer(""); // kosongkan kotak jawaban
    } catch (err) { // galat dari backend atau jaringan
      setError(err instanceof Error ? err.message : "Gagal mengirim. Coba lagi."); // tampilkan pesan galat
    } finally { // selalu jalan: lepas penanda kirim
      setBusy(false); // lepas penanda sibuk
    }
  };

  // Struktur JSX di bawah: <div data-testid="agent-run-card"> berwarna sesuai view.tone > judul dengan ikon > pesan agen (bila ada) > badan teks >
  // kolom jawaban (hanya bila view.needsInput) > tombol Lanjutkan atau Kirim jawaban (hanya bila view.canContinue; mati selagi busy atau jawaban kosong
  // saat butuh input) > galat bila ada > teks pemakaian token. `{x && (...)}` = render bersyarat; `onChange={(e) => setAnswer(e.target.value)}`
  // = tiap ketikan memperbarui state `answer` (input terkendali / controlled input).
  return (
    // Wadah (penanda tes agent-run-card; kelas Tailwind).
    <div className={`mt-3 rounded-lg border-2 p-3 text-sm ${TONE[view.tone]}`} data-testid="agent-run-card">
      {/* Judul kartu dengan ikon robot. */}
      <p className="flex items-center gap-1.5 font-semibold">
        {/* Ikon robot dan judul. */}
        <Bot className="h-4 w-4" aria-hidden /> {view.title}
      </p>
      {/* Pesan agen (pertanyaan atau penjelasan), hanya bila ada. */}
      {view.agentMessage && <p className="mt-1 whitespace-pre-line rounded bg-white/70 p-2 text-gray-800">{view.agentMessage}</p>}
      {/* Isi penjelasan. */}
      <p className="mt-1 text-gray-700">{view.body}</p>
      {/* Kotak jawaban, hanya bila agen meminta masukan. */}
      {view.needsInput && (
        // Wadah (kelas Tailwind).
        <div className="mt-2">
          {/* Label kotak jawaban. */}
          <label htmlFor={inputId} className="block text-xs font-semibold text-gray-700">
            {/* Label kolom jawaban. */}
            Jawabanmu
          </label>
          {/* Kotak jawaban pengguna (maksimal 2000 karakter). */}
          <textarea id={inputId} className="mt-1 w-full rounded-lg border-2 border-black/10 p-2" rows={2} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </div>
      )}
      {/* Tombol Kirim jawaban atau Lanjutkan, hanya bila agen boleh dilanjutkan. */}
      {view.canContinue && (
        // Tombol (bisa diklik; kelas Tailwind).
        <button type="button" className={`${PRIMARY} mt-2`} disabled={busy || (view.needsInput && !answer.trim())} onClick={submit}>
          {/* Spinner saat proses. */}
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {/* Teks tombol sesuai ada tidaknya pertanyaan. */}
          {view.needsInput ? "Kirim jawaban" : "Lanjutkan"}
        </button>
      )}
      {/* Galat pengiriman, hanya bila ada. */}
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      {/* Ringkasan pemakaian token run. */}
      <p className="mt-2 text-xs text-gray-500">{view.tokenText}</p>
    </div>
  );
}
