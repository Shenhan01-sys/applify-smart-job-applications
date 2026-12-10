/*
 * =====================================================================================================
 * agentRunService.ts : akses data "jalan agen" ekstensi (baca dari Supabase, balas lewat backend)
 * =====================================================================================================
 *
 * PERAN FILE
 * Dua fungsi tipis untuk kartu AgentRunCard: loadLatestAgentRun membaca baris terbaru `extension_agent_runs` milik persetujuan tertentu,
 * dan replyAgentRun meneruskan jawaban atau perintah "Lanjutkan" pengguna ke backend.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/AgentRunCard.tsx.
 *   - Memanggil: klien Supabase (src/lib/supabase.ts) untuk SELECT, dan automationApi.replyAgentRun (src/services/automationApi.ts)
 *     untuk menulis balasan lewat backend Fastify (backend yang berwenang mengubah status jalan agen).
 *
 * ANALOGI LARAVEL/MYSQL
 * File service ~ kelas Repository/Service. `supabase.from("x").select(...).eq(...).order(...).limit(1)` ~
 * `ExtensionAgentRun::select(...)->where('approval_id', $id)->latest()->first()`.
 * Padanan SQL: SELECT id, status, ... FROM extension_agent_runs WHERE approval_id = ? ORDER BY created_at DESC LIMIT 1.
 *
 * DAFTAR ISI
 *   - loadLatestAgentRun : baca baris terbaru (atau null).
 *   - replyAgentRun      : kirim balasan ke backend.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa frontend boleh langsung membaca tabel extension_agent_runs tetapi tidak menulisnya?
 *   J: Tabel dilindungi RLS (Row Level Security Postgres) yang hanya mengizinkan pengguna membaca baris miliknya; penulisan
 *      dilakukan backend yang memverifikasi aturan alur. (Komentar kode: "RLS: hanya baris milik pengguna".)
 *   T: Apa yang dikembalikan bila galat atau tidak ada baris?
 *   J: null, tanpa melempar galat; pemanggil memperlakukannya sebagai "belum ada jalan agen".
 */

// Klien Supabase untuk browser (src/lib/supabase.ts); `supabase.from(tabel)` memulai query ke Postgres lewat REST.
import { supabase } from "@/lib/supabase";
// Klien HTTP ke backend Fastify.
import { automationApi } from "@/services/automationApi";
// Tipe satu baris extension_agent_runs (hanya untuk TypeScript).
import type { AgentRunRow } from "@/lib/agentRunCard";

// Langkah: (1) SELECT kolom yang dibutuhkan kartu dari extension_agent_runs; (2) .eq filter WHERE approval_id; (3) .order urut created_at menurun;
// (4) .limit(1) hanya satu baris. Hasil `{ data, error }` didestruktur. Bila ada error atau data bukan array atau kosong -> null.
// `data[0] as AgentRunRow` = pemaksaan tipe: bentuk kolom dipercaya sesuai tipe. Kalau diubah: menghapus .order membuat baris yang diambil tak tentu.
/** Jalan agen terbaru untuk persetujuan ini (RLS: hanya baris milik pengguna). null bila belum ada atau tabel belum ada. */
export async function loadLatestAgentRun(approvalId: string): Promise<AgentRunRow | null> {
  // Padanan SQL: SELECT id, status, outcome, reason, summary, ask_kind, ask_message, user_replied_at, input_tokens, output_tokens, token_budget, updated_at FROM extension_agent_runs WHERE approval_id = :approvalId ORDER BY created_at DESC LIMIT 1. Memakai .limit(1) lalu data[0] supaya nol baris menghasilkan null. Kalau diubah: tanpa .order() baris yang terambil bisa bukan run terbaru.
  const { data, error } = await supabase
    // `.from(tabel)`: memilih tabel extension_agent_runs, setara ExtensionAgentRun::query() di Laravel. Belum ada data yang diambil di sini.
    .from("extension_agent_runs")
    // `.select(kolom)`: hanya mengambil kolom yang dipakai kartu. Padanan SQL: SELECT id, status, ... FROM extension_agent_runs. Kalau diubah: menambah kolom sensitif di sini ikut terkirim ke browser.
    .select("id, status, outcome, reason, summary, ask_kind, ask_message, user_replied_at, input_tokens, output_tokens, token_budget, updated_at")
    // `.eq(kolom, nilai)`: filter WHERE approval_id = nilai, setara ->where('approval_id', $id) di Laravel.
    .eq("approval_id", approvalId)
    // `.order(kolom, { ascending: false })`: urutkan terbaru dulu, padanan ORDER BY created_at DESC.
    .order("created_at", { ascending: false })
    // `.limit(1)`: ambil satu baris saja, padanan LIMIT 1. Cara lain yang hasilnya sama: .maybeSingle() (galat bila lebih dari satu baris). Kalau diubah: tanpa batas, data berisi banyak baris dan hanya data[0] yang dipakai.
    .limit(1);
  if (error || !Array.isArray(data) || data.length === 0) return null; // galat, bukan array, atau kosong: tidak ada run
  return data[0] as AgentRunRow; // kembalikan run terbaru
}

/**
 * Mengirim jawaban pengguna (reply, opsional) untuk jalan agen runId lewat backend; tanpa reply = perintah "Lanjutkan".
 * Nilai kembali: Promise dari automationApi.replyAgentRun (galat HTTP dilempar ke pemanggil, ditangani AgentRunCard.submit).
 */
export function replyAgentRun(runId: string, reply?: string) {
  return automationApi.replyAgentRun(runId, reply); // teruskan balasan pengguna ke backend (automationApi.replyAgentRun)
}
