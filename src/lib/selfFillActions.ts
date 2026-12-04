// STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
import { isAgentApplyBusy } from "./agentApplyStatus.ts";
import { questionsToAnswer } from "./formQuestions.ts";
import { panelActions, questionsWithOwnForm, type PanelInput, type StatusActionId } from "./outcomeActions.ts";

/**
 * Kartu yang memberi tahu pengguna "lengkapi langsung di tab lowongan lalu kirim" (log Ekstensi Browser terisi sebagian,
 * atau pertanyaan yang jawabannya sudah tersimpan tetapi tidak bisa diisi otomatis). Pengguna yang menurutinya mengirim
 * sendiri di situs lowongan, jadi kartu wajib punya "Sudah terkirim". Tanpa itu status tidak pernah menjadi terkirim
 * (UAT-055, ElevenLabs Ashby: kolom Location tidak terisi, kartu hanya punya Coba lagi, Lanjutkan di ekstensi, dan Tutup).
 *
 * Fungsi ini dipisah dari `panelActions` (lib/outcomeActions.ts): blok needs_action di sana BEKU (UAT-009) dan tidak diubah.
 */
export function canFinishByHand(input: PanelInput): boolean {
  const { stage, row } = input;
  if (stage !== "needs_action" || input.approvalStatus !== "approved" || !row) return false;
  if (isAgentApplyBusy(row, input.now)) return false;
  // STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
  // Agen server gagal dan ekstensi tidak tersambung: kartu tetap menawarkan "Sudah terkirim" bagi yang mengirim sendiri.
  if (row.handoff_reason === "worker_failed" && row.handoff_skipped === "extension_not_connected") return true;
  // STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts) | E2E BELUM
  // Semua pertanyaan terbuka sudah dijawab tetapi tetap tidak terisi: kartu "Isi sendiri di halaman lowongan", juga pada log worker.
  const onlyAnsweredLeftAny = questionsToAnswer(row).length > 0 && questionsWithOwnForm(row, input.answeredKeys).length === 0;
  if (row.channel !== "extension") return onlyAnsweredLeftAny;
  const partlyFilled = row.log_status === "incomplete" && row.reason === "partly_filled" && (row.remaining_required?.length ?? 0) > 0;
  // Semua pertanyaan terbuka sudah dijawab sebelum percobaan ini tetapi tetap tidak terisi: tidak ada kolom jawaban lagi.
  const onlyAnsweredLeft = questionsToAnswer(row).length > 0 && questionsWithOwnForm(row, input.answeredKeys).length === 0;
  return partlyFilled || onlyAnsweredLeft;
}

/**
 * Daftar tindakan yang digambar OutcomeActions: `panelActions` ditambah "Sudah terkirim" (sebelum "Tutup") bila pengguna
 * diminta melengkapi sendiri di tab lowongan. Selebihnya sama persis dengan `panelActions`.
 */
export function cardActions(input: PanelInput): StatusActionId[] {
  const actions = panelActions(input);
  if (actions.includes("confirm_sent") || !canFinishByHand(input)) return actions;
  const next = [...actions];
  const at = next.indexOf("close");
  next.splice(at >= 0 ? at : next.length, 0, "confirm_sent");
  return next;
}
