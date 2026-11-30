import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, HelpCircle, Loader2 } from "lucide-react";
import { isAgentApplyActive, type AgentApplyRow } from "@/lib/agentApplyStatus";
import {
  ANSWERS_TABLE_MISSING_TEXT,
  ANSWER_NO,
  ANSWER_SAVED_NOT_FILLED_TEXT,
  ANSWER_YES,
  ERROR_NO_ANSWERS,
  MAX_ANSWER_LENGTH,
  RERUN_STARTED_TEXT,
  SELF_FILL_LABEL,
  answeredButStillAsked,
  answersToRows,
  fileUploadInstruction,
  initialAnswers,
  questionsToAnswer,
  questionsToSelfFill,
  questionsToUpload,
  validateAnswers,
  type PendingQuestion,
} from "@/lib/formQuestions";
import {
  AnswersTableMissingError,
  answersByKey,
  describeAnswerError,
  describeRerunError,
  listAnswers,
  rerunApproval,
  saveAnswers,
  type SavedAnswer,
} from "@/services/formAnswerService";

const INTRO =
  "Agen berhenti sebelum kirim karena pertanyaan ini tidak bisa dijawab dari profilmu. Jawabanmu disimpan dan dipakai lagi untuk lowongan lain.";
const EXTENSION_INTRO =
  "Ekstensi Browser berhenti sebelum kirim karena pertanyaan ini tidak bisa dijawab dari profilmu. Jawabanmu disimpan dan dipakai lagi untuk lowongan lain.";
const SELF_FILL_INTRO =
  "Kolom ini berisi data rahasia, jadi tidak diisi otomatis dan tidak disimpan di Applify. Isi sendiri langsung di halaman lowongan.";
const SUBMIT_LABEL = "Simpan jawaban dan jalankan agen lagi";
const EXTENSION_SUBMIT_LABEL = "Simpan jawaban dan jalankan ekstensi lagi";
const EXTENSION_RERUN_FALLBACK_TEXT = "Atau kembali ke tab lowongan lalu klik Isi ulang formulir di panel Applify.";
const SELECT_NO_OPTIONS_HINT = "Tulis persis seperti pilihan di formulir";

const INPUT_CLASS =
  "mt-1 w-full rounded-lg bg-white border-2 border-black/[10%] px-3 text-base md:text-sm focus:border-[#0A5BE0]/50 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 aria-[invalid=true]:border-red-400";

interface Props {
  approvalId: string;
  row: AgentApplyRow | null | undefined;
  /** Dipanggil sesudah backend menerima tugas ulang, supaya halaman memperbarui status agen dan memulai polling. */
  onRerun: (approvalId: string) => void;
}

interface SavedAnswersState {
  /** Jawaban tersimpan milik pengguna; null selama belum dimuat atau bila muatannya milik percobaan sebelumnya. */
  rows: SavedAnswer[] | null;
  tableMissing: boolean;
}

/**
 * Jawaban tersimpan dimuat satu kali per percobaan (`reloadKey`), dipakai untuk mengisi isian lebih dulu dan untuk
 * mengenali pertanyaan yang sudah dijawab tetapi tetap dilaporkan belum terjawab (penjaga pengulangan).
 */
function useSavedAnswers(enabled: boolean, reloadKey: string): SavedAnswersState {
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

/**
 * "Agen butuh jawabanmu": pertanyaan yang tidak bisa dijawab agen dari profil (log percobaan terbaru,
 * details.questions). Muncul hanya bila percobaan terbaru belum terkirim dan tidak ada tugas agen yang sedang
 * berjalan. Jawaban disimpan ke bank jawaban (user_form_answers).
 *
 * Log worker: lalu tugas apply yang sama diantrekan ulang (POST /api/approvals/:id/rerun).
 * Log Ekstensi Browser (`row.channel === "extension"`): tidak ada tugas worker yang dijalankan ulang. Pengguna
 * kembali ke tab lowongan dan mengisi ulang dari panel ekstensi.
 * Penjaga pengulangan: pertanyaan yang jawabannya sudah tersimpan sebelum percobaan terbaru tetapi tetap dilaporkan belum
 * terjawab (ekstensi tidak bisa mengisinya) tidak ditanyakan lagi. Kartu menjelaskan "Jawabanmu sudah tersimpan, tetapi
 * kolom ini belum bisa diisi otomatis. Isi langsung di halaman lalu kirim.", tanpa isian dan tanpa tombol jalankan ulang.
 * Jawaban persetujuan ditulis dengan kunci terikat persetujuan ini (sama dengan panel ekstensi), supaya perencana menemukannya.
 * Kolom rahasia (`kind: "secret_skip"`) tidak punya isian: hanya ditampilkan sebagai "Isi sendiri di halaman lowongan".
 * Berkas yang tidak terpasang (`kind: "file"`, mis. "Unggah CV secara manual") juga tanpa isian: ditampilkan sebagai
 * petunjuk untuk mengunggahnya sendiri di tab lowongan.
 */
export default function AgentQuestions({ approvalId, row, onRerun }: Props) {
  const questions = questionsToAnswer(row);
  const selfFill = questionsToSelfFill(row);
  const uploads = questionsToUpload(row);
  const extension = row?.channel === "extension";
  const active = isAgentApplyActive(row);
  const [started, setStarted] = useState(false);
  const saved = useSavedAnswers(!active && questions.length > 0, `${approvalId}|${row?.logged_at ?? ""}`);

  // Catatan "Agen berjalan lagi" hanya selama tugas ulang itu berjalan; sesudah selesai, formulir (bila masih
  // ada pertanyaan) atau tidak ada apa-apa yang tampil.
  const wasActive = useRef(false);
  useEffect(() => {
    if (active) wasActive.current = true;
    else if (wasActive.current) {
      wasActive.current = false;
      setStarted(false);
    }
  }, [active]);

  if (active) return started ? <StartedNote /> : null;
  if (questions.length === 0 && selfFill.length === 0 && uploads.length === 0) return null;
  // Hanya kolom rahasia dan berkas: tidak ada yang bisa dijawab di sini, jadi tidak ada formulir dan tombol simpan.
  if (questions.length === 0) return <SelfFillCard questions={selfFill} uploads={uploads} answered={[]} />;
  // Sudah dijawab sebelum percobaan ini, tetapi tetap belum terisi: tidak ditanyakan lagi (penjaga pengulangan).
  const answeredKeys = answeredButStillAsked(questions, saved.rows, { approvalId, ranAt: row?.logged_at });
  const open = questions.filter((q) => !answeredKeys.has(q.key));
  const answered = questions.filter((q) => answeredKeys.has(q.key));
  if (open.length === 0) return <SelfFillCard questions={selfFill} uploads={uploads} answered={answered} />;
  const formKey = `${[...questions, ...selfFill, ...uploads].map((q) => q.key).join("\u0001")}|${row?.logged_at ?? ""}`;
  return (
    <QuestionForm
      key={formKey}
      approvalId={approvalId}
      questions={open}
      answered={answered}
      saved={saved}
      selfFill={selfFill}
      uploads={uploads}
      extension={extension}
      onStarted={() => {
        setStarted(true);
        onRerun(approvalId);
      }}
    />
  );
}

function SelfFillCard({ questions, uploads, answered }: { questions: PendingQuestion[]; uploads: PendingQuestion[]; answered: PendingQuestion[] }) {
  const headingId = `${useId()}-heading`;
  return (
    <section aria-labelledby={headingId} className="mt-3 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5">
      <h4 id={headingId} className="inline-flex items-center gap-2 text-xs font-semibold">
        <HelpCircle className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> {SELF_FILL_LABEL}
      </h4>
      <AnsweredList questions={answered} />
      <SelfFillList questions={questions} />
      <UploadList questions={uploads} />
    </section>
  );
}

/**
 * Pertanyaan yang jawabannya sudah tersimpan tetapi tetap tidak terisi otomatis: hanya label dan penjelasan, tanpa
 * kolom isian, supaya pengguna tidak menjawab dan menjalankan ulang tanpa akhir.
 */
function AnsweredList({ questions }: { questions: PendingQuestion[] }) {
  if (questions.length === 0) return null;
  return (
    <div data-testid="agent-answered-not-filled" className="mt-3">
      <ul className="space-y-2">
        {questions.map((q) => (
          <li key={q.key} className="rounded-lg border-2 border-black/[8%] px-3 py-2">
            <span className="block text-xs font-semibold leading-snug break-words">
              {q.label}
              {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground leading-relaxed">{ANSWER_SAVED_NOT_FILLED_TEXT}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Kolom rahasia (`secret_skip`): hanya label dan keterangan, tanpa kolom isian. */
function SelfFillList({ questions }: { questions: PendingQuestion[] }) {
  if (questions.length === 0) return null;
  return (
    <div data-testid="agent-self-fill" className="mt-3">
      <p className="text-xs text-muted-foreground leading-relaxed">{SELF_FILL_INTRO}</p>
      <ul className="mt-2 space-y-2">
        {questions.map((q) => (
          <li key={q.key} className="rounded-lg border-2 border-black/[8%] px-3 py-2">
            <span className="block text-xs font-semibold leading-snug break-words">
              {q.label}
              {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
            </span>
            <span className="mt-1 inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
              {SELF_FILL_LABEL}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Berkas yang harus diunggah sendiri (`file`): hanya petunjuk, tanpa kolom isian. */
function UploadList({ questions }: { questions: PendingQuestion[] }) {
  if (questions.length === 0) return null;
  return (
    <div data-testid="agent-file-upload" className="mt-3">
      <ul className="space-y-2">
        {questions.map((q) => (
          <li key={q.key} className="rounded-lg border-2 border-black/[8%] px-3 py-2 text-xs font-semibold leading-snug break-words">
            {fileUploadInstruction(q.label)}
            {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function StartedNote() {
  return (
    <div role="status" className="mt-3 flex items-center gap-1.5 rounded-xl border-2 border-green-300 bg-green-50 px-3 py-2.5 text-xs font-semibold text-green-900">
      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> {RERUN_STARTED_TEXT}
    </div>
  );
}

function QuestionForm({
  approvalId,
  questions,
  answered,
  saved,
  selfFill,
  uploads,
  extension,
  onStarted,
}: {
  approvalId: string;
  questions: PendingQuestion[];
  answered: PendingQuestion[];
  saved: SavedAnswersState;
  selfFill: PendingQuestion[];
  uploads: PendingQuestion[];
  extension: boolean;
  onStarted: () => void;
}) {
  const uid = useId();
  const [answers, setAnswers] = useState<Record<string, string>>(() => initialAnswers(questions, null));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tableMissingOnSave, setTableMissingOnSave] = useState(false);
  const tableMissing = saved.tableMissing || tableMissingOnSave;

  // Isi lebih dulu dari jawaban tersimpan (kunci pertanyaan sama), tanpa menimpa yang sudah diketik pengguna.
  useEffect(() => {
    if (!saved.rows) return;
    const prefill = initialAnswers(questions, answersByKey(saved.rows));
    setAnswers((prev) => {
      const next = { ...prev };
      for (const q of questions) if (!prev[q.key] && prefill[q.key]) next[q.key] = prefill[q.key];
      return next;
    });
    // `questions` hanya menyusut (pertanyaan yang sudah dijawab dikeluarkan) selama formulir ini hidup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.rows]);

  const setAnswer = (key: string, value: string) => {
    setAnswers((a) => ({ ...a, [key]: value }));
    if (errors[key]) setErrors((e) => {
      const next = { ...e };
      delete next[key];
      return next;
    });
    if (formError) setFormError("");
  };

  const fieldId = (i: number) => `${uid}-q${i}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || tableMissing) return;
    setFormError("");
    const check = validateAnswers(questions, answers);
    setErrors(check.errors);
    if (!check.ok) {
      setFormError("Lengkapi semua jawaban dulu. Pertanyaan yang belum dijawab ditandai di atas.");
      const first = questions.findIndex((q) => check.errors[q.key]);
      if (first >= 0) document.getElementById(fieldId(first))?.focus();
      return;
    }
    const rows = answersToRows(questions, answers, approvalId);
    if (rows.length === 0) {
      setFormError(ERROR_NO_ANSWERS);
      return;
    }
    setBusy(true);
    try {
      await saveAnswers(rows);
    } catch (err) {
      if (err instanceof AnswersTableMissingError) setTableMissingOnSave(true);
      setFormError(describeAnswerError(err, "Jawabanmu belum bisa disimpan. Coba lagi."));
      setBusy(false);
      return;
    }
    try {
      await rerunApproval(approvalId);
    } catch (err) {
      const extra = extension ? ` ${EXTENSION_RERUN_FALLBACK_TEXT}` : "";
      setFormError(`Jawabanmu sudah tersimpan. ${describeRerunError(err)}${extra}`.trim());
      setBusy(false);
      return;
    }
    onStarted();
  }

  const headingId = `${uid}-heading`;
  return (
    <section aria-labelledby={headingId} className="mt-3 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={headingId} className="inline-flex items-center gap-2 text-xs font-semibold">
          <HelpCircle className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Agen butuh jawabanmu
        </h4>
        <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
          {questions.length} pertanyaan
        </span>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">{extension ? EXTENSION_INTRO : INTRO}</p>

      <form onSubmit={submit} noValidate className="mt-3 space-y-3">
        {questions.map((q, i) => {
          const id = fieldId(i);
          const errId = `${id}-err`;
          const hintId = `${id}-hint`;
          const err = errors[q.key];
          const value = answers[q.key] ?? "";
          const selectNoOptions = q.kind === "select" && !q.options;
          const describedBy = [err ? errId : "", selectNoOptions ? hintId : ""].filter(Boolean).join(" ") || undefined;
          const labelClass = "block text-xs font-semibold leading-snug break-words";
          // Penanda dari log ekstensi (`required`); log worker tidak punya kunci ini dan semuanya wajib.
          const labelText = (
            <>
              {q.label}
              {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
              {q.required === false && <span className="ml-1 font-normal text-muted-foreground">(opsional)</span>}
            </>
          );

          let control: React.ReactNode;
          if (q.kind === "check") {
            control = (
              <fieldset aria-describedby={describedBy} disabled={busy}>
                <legend className={labelClass}>{labelText}</legend>
                <div className="mt-1.5 flex gap-4">
                  {[
                    { v: ANSWER_YES, text: "Ya" },
                    { v: ANSWER_NO, text: "Tidak" },
                  ].map((opt, n) => (
                    <label key={opt.v} className="inline-flex min-h-11 items-center gap-2 text-sm">
                      <input
                        id={n === 0 ? id : undefined}
                        type="radio"
                        name={id}
                        value={opt.v}
                        checked={value === opt.v}
                        onChange={() => setAnswer(q.key, opt.v)}
                        aria-invalid={!!err}
                        className="h-4 w-4 accent-[#0A5BE0]"
                      />
                      {opt.text}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          } else if ((q.kind === "select" || q.kind === "radio") && q.options) {
            control = (
              <>
                <label htmlFor={id} className={labelClass}>{labelText}</label>
                <select
                  id={id}
                  value={value}
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  disabled={busy}
                  aria-invalid={!!err}
                  aria-describedby={describedBy}
                  className={`${INPUT_CLASS} min-h-11`}
                >
                  <option value="">Pilih jawaban</option>
                  {q.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </>
            );
          } else if (q.kind === "textarea") {
            control = (
              <>
                <label htmlFor={id} className={labelClass}>{labelText}</label>
                <textarea
                  id={id}
                  value={value}
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  disabled={busy}
                  rows={4}
                  maxLength={MAX_ANSWER_LENGTH}
                  aria-invalid={!!err}
                  aria-describedby={describedBy}
                  className={`${INPUT_CLASS} py-2 resize-y`}
                />
              </>
            );
          } else {
            control = (
              <>
                <label htmlFor={id} className={labelClass}>{labelText}</label>
                <input
                  id={id}
                  type="text"
                  value={value}
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  disabled={busy}
                  maxLength={MAX_ANSWER_LENGTH}
                  autoComplete="off"
                  aria-invalid={!!err}
                  aria-describedby={describedBy}
                  className={`${INPUT_CLASS} min-h-11`}
                />
                {selectNoOptions && <p id={hintId} className="mt-1 text-xs text-muted-foreground">{SELECT_NO_OPTIONS_HINT}</p>}
              </>
            );
          }

          return (
            <div key={q.key}>
              {q.context && (
                <p className="mb-1 inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {q.context}
                </p>
              )}
              {control}
              {err && (
                <p id={errId} className="mt-1 flex items-center gap-1 text-xs text-red-600">
                  <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" /> {err}
                </p>
              )}
            </div>
          );
        })}

        {tableMissing && (
          <p role="status" className="rounded-lg border-2 border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
            {ANSWERS_TABLE_MISSING_TEXT}
          </p>
        )}
        {formError && (
          <p role="alert" className="rounded-lg border-2 border-red-100 bg-red-50 p-2 text-xs text-red-700">
            {formError}
          </p>
        )}

        <div>
          <button
            type="submit"
            disabled={busy || tableMissing}
            aria-busy={busy}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? (extension ? "Menyimpan dan mengantrekan ekstensi..." : "Menyimpan dan menjalankan agen...") : extension ? EXTENSION_SUBMIT_LABEL : SUBMIT_LABEL}
          </button>
          <p className="mt-1.5 text-xs text-muted-foreground">Jangan menulis kata sandi di sini.</p>
        </div>
      </form>

      <AnsweredList questions={answered} />
      <SelfFillList questions={selfFill} />
      <UploadList questions={uploads} />
    </section>
  );
}
