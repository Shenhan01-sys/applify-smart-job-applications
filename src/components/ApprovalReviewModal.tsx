import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { automationApi } from '@/services/automationApi'
import { describeApiError } from '@/lib/apiErrors'
import { consentRequiredFrom } from '@/lib/extensionConsent'
import { HitlTrack } from '@/components/HitlTrack'
import { platformLabel } from '@/lib/platforms'
import { afterApproveText, approvedToast, notQueuedRouteFrom, type NotQueuedRoute } from '@/lib/approveOutcome'
import { PERSONAL_DATA_LINK_LABEL, personalDataHint } from '@/lib/personalData'
import {
  PERSONAL_FORM_TEXT,
  buildPersonalPatch,
  missingPersonalFields,
  personalFieldCovered,
  personalFieldKeys,
  validatePersonalValues,
  type PersonalFieldKey,
} from '@/lib/personalDataFields'
import {
  LEVEL_LABEL,
  MAX_ANSWER_EDIT_LENGTH,
  SOURCE_LABEL,
  answerDraftChanged,
  answerDraftError,
  applyLocalAnswerEdit,
  canEditAnswer,
  confidenceLevel,
  editableQuestionSet,
  countNeedingAttention,
  needsAttention,
  normalizeAnswers,
  rejectReasonHint,
  showsConfidence,
} from '@/lib/answerReview'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { clearApprovalDraft, readApprovalDraft, saveApprovalDraft } from '@/lib/approvalDraft'
import { ShieldCheck, XCircle, Clock, AlertTriangle, Loader2, Edit3, Eye, Sparkles } from 'lucide-react'
import { toast } from 'sonner'

interface ApprovalRequest {
  id: string
  job_title: string
  company: string
  platform: string
  /** approval_requests.apply_channel: 'extension' berarti Setujui mengantre ke Ekstensi Browser (BL-018, REQ-061). */
  apply_channel?: string | null
  cover_letter?: string
  /** jsonb from approval_requests.answers; cleaned by normalizeAnswers() before use */
  answers?: unknown
  /** UAT-062: teks pertanyaan kartu yang boleh disunting (diisi server pada persetujuan pending). */
  editable_questions?: unknown
  resume_url?: string
  status: string
  expires_at: string
  created_at: string
}

interface ApprovalReviewModalProps {
  request: ApprovalRequest
  /** Tautan lowongan dari data halaman Persetujuan; menentukan teks jalur kirim (Ashby, Lever, SmartRecruiters lewat ekstensi). */
  jobUrl?: string | null
  open: boolean
  onClose: () => void
  /** `consentRequired`: lamaran belum diantre; pengguna harus mengizinkan Ekstensi Browser di kartu persetujuan (tab Menunggu). */
  onApproved: (result?: { consentRequired: boolean; notQueued?: NotQueuedRoute | null }) => void
  onRejected: () => void
  /** UAT-062: daftar jawaban terbaru sesudah satu jawaban disunting dan tersimpan, supaya daftar di halaman ikut diperbarui. */
  onAnswersChanged?: (approvalId: string, answers: unknown) => void
}

/** Pengaturan agen apa adanya dari GET /api/automation/settings (kunci dikenali lewat lib/personalDataFields). */
type PersonalSettingsRow = Record<string, unknown>
type PersonalLoad = 'idle' | 'loading' | 'ready' | 'error'

const REJECT_PRESETS = [
  "Posisi kurang cocok",
  "Gaji belum sesuai",
  "Lokasi atau model kerja tidak cocok",
  "Butuh skill yang belum kupunya",
] as const;

export default function ApprovalReviewModal({
  request,
  jobUrl,
  open,
  onClose,
  onApproved,
  onRejected,
  onAnswersChanged,
}: ApprovalReviewModalProps) {
  const [loading, setLoading] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [showRejectForm, setShowRejectForm] = useState(false)
  const rejectReasonRef = useRef<HTMLTextAreaElement>(null)
  const originalCoverLetter = request.cover_letter || ''
  const [editedCoverLetter, setEditedCoverLetter] = useState(() => readApprovalDraft(request.id, originalCoverLetter))
  const [isEditing, setIsEditing] = useState(false)
  const [draftSaved, setDraftSaved] = useState(false)
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false)
  // Peringatan dari penjaga mutu backend setelah "Tulis ulang": angka yang tidak ada di surat asli.
  const [regenWarnings, setRegenWarnings] = useState<string[]>([])
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const restored = readApprovalDraft(request.id, originalCoverLetter)
    setEditedCoverLetter(restored)
    setDraftSaved(restored !== originalCoverLetter)
    setIsEditing(false)
  }, [request.id, originalCoverLetter])

  const updateCoverLetterDraft = (value: string) => {
    setEditedCoverLetter(value)
    setDraftSaved(saveApprovalDraft(request.id, value, originalCoverLetter))
  }

  const handleCloseRequest = () => {
    if (editedCoverLetter !== originalCoverLetter) setConfirmDiscardOpen(true)
    else {
      clearApprovalDraft(request.id)
      setDraftSaved(false)
      onClose()
    }
  }

  const closeAndKeepDraft = () => {
    saveApprovalDraft(request.id, editedCoverLetter, originalCoverLetter)
    setConfirmDiscardOpen(false)
    onClose()
  }

  const discardDraftAndClose = () => {
    clearApprovalDraft(request.id)
    setEditedCoverLetter(originalCoverLetter)
    setDraftSaved(false)
    setConfirmDiscardOpen(false)
    onClose()
  }

  useEffect(() => {
    if (!open) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [open, request.expires_at])

  const timeRemaining = new Date(request.expires_at).getTime() - now
  const isExpired = Number.isFinite(timeRemaining) && timeRemaining <= 0
  const isExpiringSoon = timeRemaining < 15 * 60 * 1000 // 15 minutes
  const minutesLeft = Math.max(0, Math.round(timeRemaining / 60000))
  const timeLeft = minutesLeft >= 120
    ? { value: Math.round(minutesLeft / 60), unit: 'jam' }
    : { value: minutesLeft, unit: 'menit' }
  const edited = editedCoverLetter !== (request.cover_letter || '')
  // STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
  // Jawaban formulir yang bisa disunting: salinan lokal dari request.answers, diganti daftar terbaru dari server sesudah simpan.
  const [answersRaw, setAnswersRaw] = useState<unknown>(request.answers)
  const [editingQuestion, setEditingQuestion] = useState<string | null>(null)
  const [answerDraft, setAnswerDraft] = useState('')
  const [answerError, setAnswerError] = useState<string | null>(null)
  const [savingAnswer, setSavingAnswer] = useState(false)
  useEffect(() => {
    setAnswersRaw(request.answers)
  }, [request.id, request.answers])
  useEffect(() => {
    setEditingQuestion(null)
    setAnswerError(null)
  }, [request.id])
  const answers = normalizeAnswers(answersRaw)
  const editableQuestions = editableQuestionSet(request.editable_questions)
  const needAttention = countNeedingAttention(answers)
  const editedSaved = answers.find((a) => a.question === editingQuestion)
  // Suntingan yang belum disimpan tidak ikut terkirim: Setujui ditahan sampai disimpan atau dibatalkan.
  const unsavedAnswerEdit = editingQuestion !== null && answerDraftChanged(editedSaved?.answer ?? '', answerDraft)

  const startAnswerEdit = (question: string, current: string) => {
    setEditingQuestion(question)
    setAnswerDraft(current)
    setAnswerError(null)
  }
  const cancelAnswerEdit = () => {
    setEditingQuestion(null)
    setAnswerError(null)
  }
  const saveAnswerEdit = async () => {
    if (editingQuestion === null) return
    const problem = answerDraftError(answerDraft)
    if (problem) {
      setAnswerError(problem)
      return
    }
    setSavingAnswer(true)
    setAnswerError(null)
    try {
      const result = await automationApi.updateApprovalAnswer(request.id, editingQuestion, answerDraft.trim())
      const fromServer = result?.approval?.answers
      const next = Array.isArray(fromServer) ? fromServer : applyLocalAnswerEdit(answersRaw, editingQuestion, answerDraft)
      setAnswersRaw(next)
      onAnswersChanged?.(request.id, next)
      setEditingQuestion(null)
      toast.success('Jawaban disimpan.')
    } catch (error: any) {
      setAnswerError(describeApiError(error, 'Jawaban belum tersimpan. Coba lagi.'))
    } finally {
      setSavingAnswer(false)
    }
  }
  // Jawaban kosong untuk isian Data Pribadi (telepon, negara, kota, ...): tab itu di Pengaturan Agen belum diisi.
  const personalHint = personalDataHint(answers.filter((a) => a.answer.trim() === '').map((a) => a.question))
  // STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM
  // Formulir Data Pribadi di dalam modal: pengaturan dimuat sekali saat modal terbuka dan hanya bila ada isian kosong
  // yang dipetakan ke satu kolom (telepon, kota, negara, ...). Menyimpan tidak menyetujui apa pun.
  const emptyQuestions = answers.filter((a) => a.answer.trim() === '').map((a) => a.question)
  const personalNeedKey = personalFieldKeys(emptyQuestions).join(',')
  const [personalSettings, setPersonalSettings] = useState<PersonalSettingsRow | null>(null)
  const [personalLoad, setPersonalLoad] = useState<PersonalLoad>('idle')
  useEffect(() => {
    if (!open || !personalNeedKey) return
    let cancelled = false
    setPersonalLoad('loading')
    automationApi
      .getSettings()
      .then((row) => {
        if (cancelled) return
        setPersonalSettings(row && typeof row === 'object' ? (row as PersonalSettingsRow) : {})
        setPersonalLoad('ready')
      })
      .catch(() => {
        if (!cancelled) setPersonalLoad('error')
      })
    return () => {
      cancelled = true
    }
  }, [open, request.id, personalNeedKey])
  const personalCovered = (label: string) => personalLoad === 'ready' && personalFieldCovered(label, personalSettings)
  const rejectHint = rejectReasonHint(showRejectForm, rejectReason)

  // Kolom alasan ada di dasar isi yang panjang: setelah "Tolak", gulir ke sana dan beri fokus supaya terlihat dan bisa langsung diketik.
  useEffect(() => {
    if (!showRejectForm) return
    const field = rejectReasonRef.current
    if (!field) return
    field.scrollIntoView({ block: 'center' })
    field.focus({ preventScroll: true })
  }, [showRejectForm])

  const handleApprove = async () => {
    setLoading(true)
    try {
      // The version on screen (including edits) is the one being approved.
      const result = await automationApi.approveApplication(request.id, edited ? editedCoverLetter : undefined)
      clearApprovalDraft(request.id)
      setDraftSaved(false)
      // Situs yang perlu login: lamaran belum diantre sampai pengguna mengizinkan ekstensi (kartu di tab Menunggu).
      const consentRequired = consentRequiredFrom(result)
      // LinkedIn dan lowongan email langsung tidak diantre (queued false): toast dan kartu tidak boleh menjanjikan antrean agen.
      toast.success(approvedToast(result))
      onApproved({ consentRequired, notQueued: notQueuedRouteFrom(result) })
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menyetujui'))
    } finally {
      setLoading(false)
    }
  }

  const handleReject = async () => {
    setLoading(true)
    try {
      await automationApi.rejectApplication(request.id, rejectReason)
      clearApprovalDraft(request.id)
      setDraftSaved(false)
      toast.success('Ditolak. Alasanmu tersimpan di riwayat persetujuan.')
      onRejected()
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menolak'))
    } finally {
      setLoading(false)
    }
  }

  const handleRegenerate = async () => {
    setLoading(true)
    try {
      const result: any = await automationApi.regenerateCoverLetter(
        request.id,
        'Make it more concise and highlight relevant experience'
      )
      if (result?.cover_letter) {
        // Lewat updateCoverLetterDraft supaya draf tersimpan ikut diganti hasil tulis ulang, bukan suntingan lama.
        updateCoverLetterDraft(result.cover_letter)
        setRegenWarnings(
          Array.isArray(result.warnings)
            ? result.warnings.map((w: any) => String(w?.message ?? '')).filter(Boolean)
            : []
        )
        toast.success('Surat lamaran ditulis ulang.')
      } else {
        // The backend answered without a new letter: keep the current text, never pretend it was rewritten.
        toast.info('AI tidak mengembalikan surat baru. Edit langsung lalu setujui.')
        setIsEditing(true)
      }
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menulis ulang'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleCloseRequest()}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col gap-4 rounded-2xl border-2 border-[#16150F]/15 bg-white p-0">
        <DialogHeader className="px-6 pt-6">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="font-display text-2xl text-[#16150F]">Persetujuan Lamaran</DialogTitle>
            <span
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-2 px-2.5 py-1 text-xs font-semibold ${
                isExpired || isExpiringSoon
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-[#16150F]/15 bg-[#F4F1E8] text-[#16150F]'
              }`}
            >
              <Clock className="h-3 w-3" />
              {isExpired ? 'Sudah kedaluwarsa' : <><span className="font-mono">{timeLeft.value}</span> {timeLeft.unit} lagi</>}
            </span>
          </div>
          <DialogDescription className="text-sm text-[#16150F]/70">
            Tidak ada yang terkirim sebelum kamu menyetujui. Edit dulu bila perlu: versi di layar inilah yang disetujui.
          </DialogDescription>
          <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="real-submit-warning">
            {afterApproveText(request.platform, { applyChannel: request.apply_channel, jobUrl })}
          </p>
        </DialogHeader>

        {/* Radix renders the viewport child as display:table, which lets content overflow sideways */}
        {/* Div biasa, bukan ScrollArea Radix: DialogContent hanya punya max-h, sehingga h-full pada viewport Radix
            tidak pernah terselesaikan dan isi di bawah surat (jawaban formulir dan keyakinannya) tidak bisa digulir.
            Ditemukan saat uji klik produksi 19 November 2026. */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6" data-testid="approval-review-scroll">
          <HitlTrack
            stage="gate"
            caption="Setujui untuk memasukkan lamaran ke antrean agen, atau tolak bila tidak sesuai."
            className="mb-4"
          />

          {/* Job */}
          <div className="mb-4 flex items-start justify-between gap-3 rounded-2xl border-2 border-[#16150F]/10 bg-[#F4F1E8] p-4">
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold text-[#16150F] truncate">{request.job_title}</h3>
              <p className="text-sm text-[#16150F]/70">{request.company}</p>
            </div>
            <span className="shrink-0 rounded-full border-2 border-[#16150F]/15 bg-white px-2.5 py-1 text-xs font-semibold text-[#16150F]">
              {platformLabel(request.platform)}
            </span>
          </div>

          {/* Cover letter */}
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-[#16150F]">
                Surat Lamaran
                {edited && (
                  <span className="rounded-full bg-[#D2F801] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[#16150F]">
                    diedit
                  </span>
                )}
              </h4>
              <div className="flex gap-2">
                <button
                  onClick={() => setIsEditing(!isEditing)}
                  className="flex min-h-11 items-center gap-1 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] transition hover:border-[#0A5BE0]"
                >
                  {isEditing ? <Eye className="h-3 w-3" /> : <Edit3 className="h-3 w-3" />}
                  {isEditing ? 'Pratinjau' : 'Edit'}
                </button>
                <button
                  onClick={handleRegenerate}
                  disabled={loading}
                  className="flex min-h-11 items-center gap-1 rounded-lg bg-[#0A5BE0]/10 px-3 text-xs font-semibold text-[#0A5BE0] transition hover:bg-[#0A5BE0]/20 disabled:opacity-60"
                >
                  <Sparkles className="h-3 w-3" />
                  Tulis ulang
                </button>
              </div>
            </div>
            {isEditing ? (
              <textarea
                value={editedCoverLetter}
                onChange={(e) => updateCoverLetterDraft(e.target.value)}
                rows={10}
                className="w-full resize-none rounded-xl border-2 border-[#16150F]/15 p-4 text-sm leading-relaxed focus:border-[#0A5BE0] focus:outline-none"
              />
            ) : (
              <div className="whitespace-pre-wrap rounded-xl border-2 border-[#16150F]/10 bg-white p-4 text-sm leading-relaxed">
                {editedCoverLetter || 'Belum ada surat lamaran.'}
              </div>
            )}
            {edited && (
              <p className="mt-1 text-xs text-[#16150F]/60" role="status" aria-live="polite">
                {draftSaved ? 'Draf tersimpan di sesi browser ini.' : 'Draf belum bisa disimpan lokal. Jangan tutup halaman bila ingin mempertahankan editan.'}
              </p>
            )}
            {regenWarnings.length > 0 && (
              <div role="alert" className="mt-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]">
                <p className="mb-1 flex items-center gap-1 font-semibold text-[#D9741A]">
                  <AlertTriangle className="h-3 w-3" />
                  Periksa dulu sebelum menyetujui
                </p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {regenWarnings.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Form answers prepared by the agent, with how sure it is about each one */}
          {answers.length > 0 && (
            <div className="mb-4">
              <h4 className="mb-1 text-sm font-semibold text-[#16150F]">Jawaban formulir</h4>
              <p className="mb-2 text-xs text-[#16150F]/60">
                Jawaban standar yang disiapkan agen dari Profil dan Pengaturan Agen-mu.{' '}
                {needAttention > 0 ? (
                  <span className="font-semibold text-[#D9741A]">
                    {needAttention} dari {answers.length} perlu dicek sebelum kamu menyetujui.
                  </span>
                ) : (
                  <span>Semua berkeyakinan tinggi.</span>
                )}{' '}
                Isian pada formulir lowongan yang sebenarnya dibaca agen setelah persetujuan.
                {answers.some((a) => canEditAnswer(a, editableQuestions)) && ' Jawaban tulisan AI bisa kamu sunting dengan tombol Edit.'}
              </p>
              {/* STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM */}
              {personalHint && (
                <PersonalDataInline
                  emptyLabels={emptyQuestions}
                  settings={personalSettings}
                  loadState={personalLoad}
                  onSaved={(patch) => setPersonalSettings((prev) => ({ ...(prev ?? {}), ...patch }))}
                  onClose={onClose}
                  fallback={
                    <div
                      data-testid="approval-personal-data-hint"
                      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]"
                    >
                      <span className="min-w-0 flex-1 basis-56">{personalHint}</span>
                      <Link
                        to="/automation-settings"
                        search={{ dari: 'persetujuan' }}
                        onClick={onClose}
                        className="inline-flex min-h-11 shrink-0 items-center rounded-lg border-2 border-[#16150F]/15 bg-white px-3 font-semibold text-[#0A5BE0] hover:border-[#0A5BE0]"
                      >
                        {PERSONAL_DATA_LINK_LABEL}
                      </Link>
                    </div>
                  }
                />
              )}
              <div className="space-y-2">
                {answers.map((answer, index) => {
                  const level = confidenceLevel(answer.confidence)
                  const attention = needsAttention(answer)
                  return (
                    <div
                      key={index}
                      data-confidence={level}
                      className={`rounded-xl border-2 p-3 ${
                        attention ? 'border-[#D9741A]/50 bg-[#D9741A]/5' : 'border-[#16150F]/10'
                      }`}
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 break-words text-sm font-medium">{answer.question}</span>
                        <span className="flex shrink-0 items-center gap-2">
                          {attention && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#D9741A]">
                              <AlertTriangle className="h-3 w-3" />
                              Perlu dicek
                            </span>
                          )}
                          {/* STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah */}
                          {canEditAnswer(answer, editableQuestions) && editingQuestion !== answer.question && (
                            <button
                              type="button"
                              data-testid="answer-edit-button"
                              aria-label={`Edit jawaban: ${answer.question}`}
                              onClick={() => startAnswerEdit(answer.question, answer.answer)}
                              disabled={loading || savingAnswer}
                              className="flex min-h-11 items-center gap-1 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] transition hover:border-[#0A5BE0] disabled:opacity-60"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                          )}
                        </span>
                      </div>
                      {editingQuestion === answer.question ? (
                        <div className="mt-1" data-testid="answer-edit-form">
                          <textarea
                            data-testid="answer-edit-input"
                            aria-label={`Jawaban untuk: ${answer.question}`}
                            aria-invalid={answerError ? true : undefined}
                            value={answerDraft}
                            onChange={(e) => {
                              setAnswerDraft(e.target.value)
                              if (answerError) setAnswerError(null)
                            }}
                            rows={8}
                            disabled={savingAnswer}
                            className="w-full resize-y rounded-xl border-2 border-[#16150F]/15 p-3 text-sm leading-relaxed focus:border-[#0A5BE0] focus:outline-none disabled:opacity-60"
                          />
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#16150F]/60">
                            <span className={answerDraft.trim().length > MAX_ANSWER_EDIT_LENGTH ? 'font-semibold text-red-700' : ''}>
                              <span className="font-mono">{answerDraft.trim().length.toLocaleString('id-ID')}</span> / {MAX_ANSWER_EDIT_LENGTH.toLocaleString('id-ID')} karakter
                            </span>
                            <span className="flex gap-2">
                              <button
                                type="button"
                                data-testid="answer-edit-cancel"
                                onClick={cancelAnswerEdit}
                                disabled={savingAnswer}
                                className="min-h-11 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] disabled:opacity-60"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                data-testid="answer-edit-save"
                                onClick={saveAnswerEdit}
                                disabled={savingAnswer || answerDraftError(answerDraft) !== null}
                                className="flex min-h-11 items-center gap-1 rounded-lg bg-[#16150F] px-3 text-xs font-semibold text-white disabled:opacity-60"
                              >
                                {savingAnswer && <Loader2 className="h-3 w-3 animate-spin" />}
                                Simpan jawaban
                              </button>
                            </span>
                          </div>
                          {answerError && (
                            <p role="alert" data-testid="answer-edit-error" className="mt-1 text-xs font-semibold text-red-700">
                              {answerError}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap text-sm text-[#16150F]/80">
                          {answer.answer.trim() ? (
                            answer.answer
                          ) : personalCovered(answer.question) ? (
                            <em className="text-[#16150F]/50" data-testid="approval-answer-personal-covered">{PERSONAL_FORM_TEXT.covered}</em>
                          ) : (
                            <em className="text-[#16150F]/50">(kosong: isi dulu di Profil atau Pengaturan Agen)</em>
                          )}
                        </p>
                      )}
                      {answer.note && (
                        <p data-testid="answer-note" className="mt-1 text-xs font-medium text-[#D9741A]">
                          {answer.note}
                        </p>
                      )}
                      {/* STATUS UAT-049: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/answerReason.test.ts) | E2E BELUM */}
                      {answer.reason && (
                        <p data-testid="answer-reason" className="mt-1 text-xs text-[#16150F]/70">
                          {answer.reason}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-[#16150F]/50">
                        {showsConfidence(answer) && (
                          <span>
                            Keyakinan: <span className="font-mono">{Math.round(answer.confidence * 100)}%</span> ({LEVEL_LABEL[level]})
                          </span>
                        )}
                        {answer.source && <span>{SOURCE_LABEL[answer.source]}</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {request.resume_url && (
            <a
              href={request.resume_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-4 inline-block text-sm font-semibold text-[#0A5BE0] hover:underline"
            >
              Lihat CV terlampir
            </a>
          )}

          {showRejectForm && (
            <div className="mb-4 rounded-xl border-2 border-red-200 bg-red-50 p-4">
              <h4 id="reject-reason-label" className="mb-1 text-sm font-semibold text-red-800">
                Kenapa ditolak? <span className="text-xs font-normal">(wajib diisi)</span>
              </h4>
              <p className="mb-2 text-xs text-red-700">
                Alasanmu disimpan di riwayat persetujuan sebagai catatan keputusanmu.
              </p>
              <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Pilihan alasan cepat">
                {REJECT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReason(preset)}
                    className={`min-h-11 rounded-full border px-3 py-2 text-xs font-medium transition ${
                      rejectReason === preset
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-red-200 bg-white text-red-800 hover:border-red-400'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                ref={rejectReasonRef}
                aria-labelledby="reject-reason-label"
                aria-required="true"
                aria-describedby={rejectHint ? 'reject-reason-hint' : undefined}
                placeholder="mis. tidak cocok, gaji terlalu rendah, butuh skill yang belum kupunya..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                className="w-full resize-none rounded-lg border-2 border-red-200 bg-white p-3 text-sm focus:outline-none focus:border-red-400"
              />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t-2 border-[#16150F]/10 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-[#16150F]/60">
              Berlaku sampai {new Date(request.expires_at).toLocaleString('id-ID')}
            </span>
            {rejectHint && (
              <span id="reject-reason-hint" role="status" className="text-xs font-semibold text-red-700">
                {rejectHint}
              </span>
            )}
            {unsavedAnswerEdit && !showRejectForm && (
              <span role="status" data-testid="answer-edit-unsaved-hint" className="text-xs font-semibold text-[#D9741A]">
                Simpan atau batalkan suntingan jawabanmu dulu, supaya yang disetujui sama dengan yang di layar.
              </span>
            )}
          </div>
          <div className="flex gap-3 [&>button]:flex-1 sm:[&>button]:flex-none">
            {!showRejectForm ? (
              <>
                <button
                  onClick={() => setShowRejectForm(true)}
                  disabled={loading}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-red-200 px-4 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-60"
                >
                  <XCircle className="h-4 w-4" />
                  Tolak
                </button>
                <button
                  onClick={handleApprove}
                  disabled={loading || isExpired || unsavedAnswerEdit || savingAnswer}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#16150F] px-5 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-60 disabled:hover:translate-y-0"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4 text-[#D2F801]" />}
                  <span className="sm:hidden">{isExpired ? 'Kedaluwarsa' : 'Setujui'}</span>
                  <span className="hidden sm:inline">{isExpired ? 'Masa Berlaku Habis' : 'Setujui & Masukkan Antrean'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setShowRejectForm(false)}
                  disabled={loading}
                  className="h-11 rounded-xl border-2 border-[#16150F]/15 px-4 text-sm font-semibold text-[#16150F] disabled:opacity-60"
                >
                  Batal
                </button>
                <button
                  onClick={handleReject}
                  disabled={loading || !rejectReason.trim()}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                  Konfirmasi Tolak
                </button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
    <AlertDialog open={confirmDiscardOpen} onOpenChange={setConfirmDiscardOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ada editan yang belum disetujui</AlertDialogTitle>
          <AlertDialogDescription>
            Draf tersimpan hanya di sesi browser ini. Simpan untuk nanti agar bisa dipulihkan saat modal dibuka lagi, atau buang editannya.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={closeAndKeepDraft} className="min-h-11">Simpan untuk nanti</AlertDialogAction>
          <AlertDialogAction onClick={discardDraftAndClose} className="min-h-11 bg-red-600 hover:bg-red-700">Buang editan</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  )
}

// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM
/**
 * Formulir mini untuk isian Data Pribadi yang kosong di jawaban formulir. Menyimpan lewat PUT /api/automation/settings
 * (hanya kolom yang diisi; backend memperbarui kolom itu saja), tempat yang sama dengan tab Data Pribadi di Pengaturan
 * Agen. Menyimpan tidak menyetujui lamaran: tombol Setujui tetap terpisah di dasar modal.
 * `fallback` (petunjuk lama dengan tautan) dipakai bila tidak ada isian yang jelas dipetakan atau pengaturan gagal dimuat.
 */
function PersonalDataInline({
  emptyLabels,
  settings,
  loadState,
  onSaved,
  onClose,
  fallback,
}: {
  emptyLabels: string[]
  settings: PersonalSettingsRow | null
  loadState: PersonalLoad
  onSaved: (patch: Partial<Record<PersonalFieldKey, string>>) => void
  onClose: () => void
  fallback: ReactNode
}) {
  const idBase = useId()
  const [values, setValues] = useState<Partial<Record<PersonalFieldKey, string>>>({})
  const [errors, setErrors] = useState<Partial<Record<PersonalFieldKey, string>>>({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')
  // STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewPolish.test.ts, e2e approvals.spec) | E2E BELUM
  // Sesudah tersimpan, isian dan tombol Simpan hilang (kolomnya tidak kosong lagi): fokus dipindah ke kabar tersimpan,
  // bukan jatuh ke body (review REQ-053).
  const savedRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (saved) savedRef.current?.focus()
  }, [saved])

  if (personalFieldKeys(emptyLabels).length === 0 || loadState === 'error') return <>{fallback}</>
  if (loadState !== 'ready') {
    return (
      <div
        data-testid="approval-personal-data-loading"
        role="status"
        aria-live="polite"
        className="mb-2 flex items-center gap-2 rounded-xl border-2 border-[#16150F]/10 bg-[#F4F1E8] p-3 text-xs text-[#16150F]/70"
      >
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        {PERSONAL_FORM_TEXT.loading}
      </div>
    )
  }

  const fields = missingPersonalFields(emptyLabels, settings)
  if (fields.length === 0 && !saved) return null

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    setSaved(false)
    setSaveError('')
    const found = validatePersonalValues(fields, values)
    setErrors(found)
    const firstInvalid = fields.find((f) => found[f.key])
    if (firstInvalid) {
      document.getElementById(`${idBase}-${firstInvalid.key}`)?.focus()
      return
    }
    const patch = buildPersonalPatch(fields, values)
    if (Object.keys(patch).length === 0) {
      setSaveError(PERSONAL_FORM_TEXT.nothingToSave)
      return
    }
    setSaving(true)
    try {
      await automationApi.updateSettings(patch)
      onSaved(patch)
      setSaved(true)
    } catch (error) {
      setSaveError(describeApiError(error, PERSONAL_FORM_TEXT.saveFailed))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      data-testid="approval-personal-data-form"
      aria-labelledby={`${idBase}-title`}
      noValidate
      onSubmit={submit}
      className="mb-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]"
    >
      <h5 id={`${idBase}-title`} className="mb-1 text-sm font-semibold">
        {PERSONAL_FORM_TEXT.title}
      </h5>
      {fields.length > 0 && <p className="mb-3">{PERSONAL_FORM_TEXT.intro}</p>}
      {fields.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map((field) => {
            const id = `${idBase}-${field.key}`
            const error = errors[field.key]
            return (
              <div key={field.key} className="min-w-0">
                <label htmlFor={id} className="mb-1 block font-semibold">
                  {field.label}
                </label>
                <input
                  id={id}
                  name={field.key}
                  data-testid={`personal-field-${field.key}`}
                  type={field.type}
                  inputMode={field.inputMode}
                  autoComplete={field.autoComplete}
                  maxLength={field.maxLength}
                  placeholder={field.placeholder}
                  value={values[field.key] ?? ''}
                  onChange={(e) => {
                    const next = e.target.value
                    setValues((prev) => ({ ...prev, [field.key]: next }))
                    if (errors[field.key]) setErrors((prev) => ({ ...prev, [field.key]: undefined }))
                  }}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${id}-error` : `${id}-for`}
                  className={`min-h-11 w-full rounded-lg border-2 bg-white px-3 text-sm focus:border-[#0A5BE0] focus:outline-none ${
                    error ? 'border-red-400' : 'border-[#16150F]/15'
                  }`}
                />
                <p id={`${id}-for`} className="mt-1 break-words text-[#16150F]/60">
                  {PERSONAL_FORM_TEXT.formLabelsPrefix} {field.formLabels.join(', ')}
                </p>
                {error && (
                  <p id={`${id}-error`} role="alert" className="mt-1 font-semibold text-red-700">
                    {error}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {fields.length > 0 && (
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:opacity-60 sm:w-auto"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {saving ? PERSONAL_FORM_TEXT.saving : PERSONAL_FORM_TEXT.save}
          </button>
        )}
        <Link
          to="/automation-settings"
          search={{ dari: 'persetujuan' }}
          onClick={onClose}
          className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] underline"
        >
          {PERSONAL_FORM_TEXT.openSettings}
        </Link>
      </div>
      {saveError && (
        <p role="alert" data-testid="approval-personal-data-error" className="mt-2 font-semibold text-red-700">
          {saveError}
        </p>
      )}
      <div role="status" aria-live="polite">
        {saved && (
          <p ref={savedRef} tabIndex={-1} data-testid="approval-personal-data-saved" className="mt-2 font-semibold text-emerald-800 focus:outline-none">
            {PERSONAL_FORM_TEXT.saved}
          </p>
        )}
      </div>
    </form>
  )
}
