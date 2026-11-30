import { useEffect, useState } from "react";
import { AnswersTableMissingError, listAnswers, type SavedAnswer } from "@/services/formAnswerService";

export interface SavedAnswersState {
  /** Jawaban tersimpan milik pengguna; null selama belum dimuat atau bila muatannya milik percobaan sebelumnya. */
  rows: SavedAnswer[] | null;
  tableMissing: boolean;
}

/**
 * Jawaban tersimpan dimuat satu kali per percobaan (`reloadKey`), dipakai untuk mengisi isian lebih dulu dan untuk
 * mengenali pertanyaan yang sudah dijawab tetapi tetap dilaporkan belum terjawab (penjaga pengulangan).
 * Dipakai AgentQuestions (kolom jawaban) dan OutcomeActions (tindakan kartu ekstensi yang jawabannya sudah tersimpan).
 */
export function useSavedAnswers(enabled: boolean, reloadKey: string): SavedAnswersState {
  const [state, setState] = useState<SavedAnswersState & { key: string }>({ rows: null, tableMissing: false, key: "" });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    listAnswers()
      .then((rows) => {
        if (alive) setState({ rows, tableMissing: false, key: reloadKey });
      })
      .catch((err) => {
        if (!alive) return;
        if (err instanceof AnswersTableMissingError) setState({ rows: [], tableMissing: true, key: reloadKey });
        else {
          console.warn("[agentQuestions] jawaban tersimpan belum bisa dimuat:", err);
          setState({ rows: [], tableMissing: false, key: reloadKey });
        }
      });
    return () => {
      alive = false;
    };
  }, [enabled, reloadKey]);
  return state.key === reloadKey ? { rows: state.rows, tableMissing: state.tableMissing } : { rows: null, tableMissing: false };
}
