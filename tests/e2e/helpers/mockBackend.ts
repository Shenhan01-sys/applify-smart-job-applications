// Berkas pembantu: tests/e2e/helpers/mockBackend.ts. Backend tiruan untuk tes Playwright e2e (tes yang menggerakkan browser sungguhan). Dipakai file *.spec.ts, bukan tes sendiri.
// Perbandingan Laravel (Applify tidak memakai PHP): mirip Http::fake ditambah database tiruan untuk tes Dusk.
// Tipe halaman dan rute Playwright; hanya dipakai TypeScript.
import type { Page, Route } from "@playwright/test";
// Awalan alamat tiruan dan identitas pengguna uji.
import { API_PREFIX, SUPABASE_PREFIX, TEST_USER_EMAIL, TEST_USER_ID } from "./constants";

/**
 * Tiruan backend Fastify (/mock-api/*) dan Supabase (/mock-supabase/auth|rest/*), dipasang dengan page.route.
 * Aplikasi menjalankan kode sungguhan; hanya jaringannya yang palsu. Jalur dan bentuk badan permintaan mengikuti
 * src/services/automationApi.ts, jadi bila kontraknya berubah, tes ikut gagal.
 *
 * Permintaan yang tidak dikenal TIDAK dijawab diam-diam: dicatat di `unmocked`, dijawab 501, dan tes gagal
 * lewat assertClean().
 */

// Penghitung global agar urutan panggilan bisa diperiksa.
let callSeq = 0;

// Bentuk satu panggilan yang direkam.
export interface RecordedCall {
  /** Urutan global panggilan (API dan penulisan PostgREST), untuk menguji urutan. */
  seq: number;
  // Metode HTTP.
  method: string;
  /** jalur tanpa awalan, misalnya /api/approvals/apr-1/rerun */
  path: string;
  // Query string.
  search: string;
  // Isi permintaan.
  body: unknown;
  // Header otorisasi, untuk memastikan token ikut terkirim.
  authorization: string | null;
}

// Satu baris tabel dengan kolom bebas.
type Row = Record<string, any>;

// Seluruh "database" tiruan; tiap tes mengisinya sesuai kebutuhan.
export interface BackendState {
  // Persetujuan yang menunggu keputusan.
  pending: Row[];
  // Persetujuan yang sudah diputuskan.
  history: Row[];
  /** automation_queue */
  // Antrean tugas otomatisasi.
  queue: Row[];
  /** application_logs */
  // Riwayat lamaran.
  logs: Row[];
  // Lowongan.
  jobs: Row[];
  /** profiles (nama, CV, dokumen opsional). Kosong: profil tanpa berkas. */
  profiles: Row[];
  /** user_form_answers */
  answers: Row[];
  /** extension_agent_runs (kartu jalan agen ekstensi, REQ-048). Kosong: belum ada jalan agen, kartu tidak tampil. */
  agentRuns: Row[];
  /** ai_applications, dengan `jobs` tertanam seperti hasil select("*, jobs(*)") */
  applications: Row[];
  /** GET /api/approvals/:id */
  approvalDetail: Record<string, Row>;
  /**
   * POST /api/approvals/claim-statuses: status klaim per id persetujuan ({ approvalId, state, channel }). Kosong: tidak ada
   * klaim. Rute not-sent dan close mengisinya (abandoned, closed), seperti backend sungguhan yang mencatatnya di log.
   */
  claims: Record<string, Row>;
  // Apakah Gmail tersambung.
  gmail: boolean;
  /** Connected Gmail sender returned by GET /api/oauth/status; never inferred from TEST_USER_EMAIL. */
  gmailEmail?: string | null;
  /** Bidang tambahan di jawaban POST /api/approvals/:id/approve, mis. { apply_channel: "extension", extension_consent_required: true }. */
  approveExtra: Row;
  /** Pengaturan agen (GET dan PUT /api/automation/settings). */
  settings: Row;
  /** GET /api/llm-keys. Bawaan: fitur kunci sendiri mati. */
  llmKeys: Row;
  /** GET /api/notifications/status dan /preferences. */
  notificationStatus: Row;
  notificationPrefs: Row;
  /** GET /api/notifications/in-app */
  inAppNotifications: Row[];
  /** subscriptions (baca) dan jawaban RPC get_quota_status. */
  subscriptions: Row[];
  /** Tabel profil yang dibaca dan ditulis halaman Profil. Penulisan (POST dan PATCH) mengubah isinya, seperti PostgREST. */
  workExperiences: Row[];
  education: Row[];
  certifications: Row[];
  achievements: Row[];
  userSkills: Row[];
  projects: Row[];
  /** Objek Storage yang diunggah (`bucket/path`). */
  storage: string[];
  /** Jawaban POST /api/profile/import/linkedin-pdf. null = tidak ditiru (tercatat sebagai panggilan yang tidak ditiru). */
  importPreview: Row | null;
  /** Jawaban POST /api/jobs/off-portal/parse dan /save untuk tes E2E impor off-portal. */
  offPortalParse: Row | null;
  offPortalSave: Row | null;
  /** saved_jobs */
  savedJobs: Row[];
  /** UAT-023: isi `statuses` jawaban POST /api/jobs/applied-status (id lowongan -> penanda). Hanya id yang diminta yang dikembalikan. */
  appliedStatuses: Row;
  /** UAT-023: true = POST /api/jobs/applied-status dijawab 500 (penanda gagal dimuat). */
  appliedStatusFail: boolean;
  /** UAT-023: daftar id yang diminta tiap panggilan POST /api/jobs/applied-status (untuk memeriksa satu panggilan per daftar). */
  appliedStatusCalls: string[][];
}

// Jawaban paksa untuk satu jalur, dipakai menguji keadaan galat.
export interface Override {
  // Kode status HTTP.
  status: number;
  // Isi jawaban.
  body?: unknown;
}

// Membentuk jawaban JSON untuk Playwright.
const json = (status: number, body: unknown) => ({
  // Kode status.
  status,
  // Tipe isi.
  contentType: "application/json",
  // Objek diubah menjadi teks JSON.
  body: JSON.stringify(body),
});

/** Nilai kolom untuk filter PostgREST, termasuk jalur JSON satu tingkat (`details->>queue_job_id`). */
// Mengambil nilai kolom; ->> berarti masuk satu tingkat ke JSON, seperti operator Postgres.
function columnValue(row: Row, key: string): unknown {
  // Pisahkan nama kolom dan kunci JSON.
  const [col, path] = key.split("->>");
  // Ambil nilai kolom.
  const value = row[col];
  // Kolom biasa.
  if (path === undefined) return value;
  // Ambil kunci di dalam objek bila ada.
  return value && typeof value === "object" ? value[path] : undefined;
}

// Operator filter yang dikenal tiruan ini.
const isSupportedOperator = (key: string, expr: string): boolean => {
  // or ditulis sebagai (a,b).
  if (key === "or") return expr.startsWith("(") && expr.endsWith(")");
  // Selain itu hanya eq. dan in.(...).
  return expr.startsWith("eq.") || (expr.startsWith("in.(") && expr.endsWith(")"));
};

// Memecah daftar kondisi di dalam or tanpa memotong koma yang berada dalam kurung.
function splitTopLevelCommas(inner: string): string[] {
  // Hasil.
  const parts: string[] = [];
  // Kedalaman kurung.
  let depth = 0;
  // Awal potongan.
  let start = 0;
  // Telusuri tiap karakter.
  for (let i = 0; i < inner.length; i++) {
    // Karakter saat ini.
    const ch = inner[i];
    // Masuk kurung.
    if (ch === "(") depth++;
    // Keluar kurung.
    else if (ch === ")") depth = Math.max(0, depth - 1);
    // Koma di tingkat luar memisahkan.
    else if (ch === "," && depth === 0) {
      // Simpan potongan.
      parts.push(inner.slice(start, i));
      // Geser awal.
      start = i + 1;
    }
  }
  // Potongan terakhir.
  parts.push(inner.slice(start));
  // Kembalikan.
  return parts;
}

// Mengevaluasi satu kondisi di dalam or. Padanan SQL: bagian dari WHERE a OR b.
function matchesOrClause(row: Row, clause: string): boolean {
  // Titik pertama memisahkan kolom dan operator.
  const firstDot = clause.indexOf(".");
  // Format salah dianggap tidak cocok.
  if (firstDot <= 0) return false;
  // Nama kolom.
  const col = clause.slice(0, firstDot);
  // Sisa: operator dan nilai.
  const rest = clause.slice(firstDot + 1);
  // Nilai pada baris.
  const actual = columnValue(row, col);
  // IS NULL.
  if (rest === "is.null") return actual === null || actual === undefined;
  // IS NOT NULL.
  if (rest === "not.is.null") return actual !== null && actual !== undefined;
  // >= untuk teks tanggal ISO.
  if (rest.startsWith("gte.")) return actual !== null && actual !== undefined && String(actual) >= rest.slice(4);
  // Sama dengan.
  if (rest.startsWith("eq.")) return String(actual) === rest.slice(3);
  // IN (daftar).
  if (rest.startsWith("in.(") && rest.endsWith(")")) {
    // Ambil isi kurung.
    const list = rest
      .slice(4, -1)
      .split(",")
      .map((s) => s.replace(/^"|"$/g, ""));
    // Ada di daftar.
    return list.includes(String(actual));
  }
  // Operator baru dilempar agar kontrak yang berubah ketahuan.
  throw new Error(`Operator PostgREST belum ditiru: or=${clause}`);
}

/**
 * Hanya operator yang dipakai aplikasi: eq, in, dan or. Operator lain dianggap kontrak berubah dan dilempar,
 * juga saat tabelnya kosong (diperiksa lebih dulu di selectRows, tanpa menunggu ada baris yang dicocokkan).
 */
// Mencocokkan satu parameter filter terhadap baris.
function matchesFilter(row: Row, key: string, expr: string): boolean {
  // Kelompok OR.
  if (key === "or" && expr.startsWith("(") && expr.endsWith(")")) {
    // Pecah kondisinya.
    const clauses = splitTopLevelCommas(expr.slice(1, -1));
    // some: cukup satu benar.
    return clauses.some((c) => matchesOrClause(row, c));
  }
  // Nilai kolom.
  const actual = columnValue(row, key);
  // eq.
  if (expr.startsWith("eq.")) return String(actual) === expr.slice(3);
  // in.
  if (expr.startsWith("in.(") && expr.endsWith(")")) {
    const list = expr
      .slice(4, -1)
      .split(",")
      .map((s) => s.replace(/^"|"$/g, ""));
    return list.includes(String(actual));
  }
  // Selain itu galat.
  throw new Error(`Operator PostgREST belum ditiru: ${key}=${expr}`);
}

// Parameter yang bukan filter baris.
const NON_FILTER_PARAMS = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

/** Tabel yang ditulis halaman Profil (tulisan dan impor PDF). */
// Tabel yang boleh ditulis halaman Profil.
const PROFILE_TABLES = new Set(["profiles", "work_experiences", "education", "certifications", "achievements", "user_skills"]);

// Kelas backend tiruan.
export class MockBackend {
  // Data tiruan yang bisa diubah tes.
  readonly state: BackendState;
  /** Panggilan ke backend Fastify. */
  // Catatan panggilan.
  readonly apiCalls: RecordedCall[] = [];
  /** Panggilan tulis ke PostgREST (POST, PATCH, DELETE). */
  // Catatan penulisan.
  readonly restWrites: RecordedCall[] = [];
  /** Panggilan baca ke PostgREST (GET): tabel dan filter yang dikirim aplikasi, untuk memeriksa bentuk kueri. */
  // Catatan pembacaan.
  readonly restReads: RecordedCall[] = [];
  /** Semua panggilan yang tidak dikenal. Harus kosong di akhir tes. */
  // Panggilan tak dikenal.
  readonly unmocked: string[] = [];
  // Jawaban paksa per jalur.
  private readonly overrides = new Map<string, Override>();

  // Constructor: data awal menimpa bawaan kosong.
  constructor(initial?: Partial<BackendState>) {
    // Nilai bawaan: semua tabel kosong.
    this.state = {
      // Antrean persetujuan.
      pending: [],
      history: [],
      queue: [],
      logs: [],
      jobs: [],
      profiles: [],
      answers: [],
      agentRuns: [],
      applications: [],
      approvalDetail: {},
      claims: {},
      // Gmail belum tersambung.
      gmail: false,
      gmailEmail: null,
      approveExtra: {},
      settings: {},
      // Fitur kunci AI sendiri mati.
      llmKeys: { enabled: false, providers: [], keys: [] },
      // Status notifikasi bawaan.
      notificationStatus: { telegram: false, notificationsEnabled: true, whatsappKapso: true, email: true },
      // Preferensi notifikasi contoh.
      notificationPrefs: {
        userId: "11111111-1111-4111-8111-111111111111",
        whatsappPhone: null,
        whatsappVerified: false,
        whatsappEnabled: false,
        whatsappLastInboundAt: null,
        emailAddress: "penguji@example.test",
        emailEnabled: false,
        notifyEvents: { ready: true, submitted: true, awaiting_code: true, follow_up: true, locked_claim: true },
      },
      inAppNotifications: [],
      subscriptions: [],
      workExperiences: [],
      education: [],
      certifications: [],
      achievements: [],
      userSkills: [],
      projects: [],
      storage: [],
      importPreview: null,
      offPortalParse: null,
      offPortalSave: null,
      savedJobs: [],
      appliedStatuses: {},
      appliedStatusFail: false,
      appliedStatusCalls: [],
      // Spread menimpa bawaan dengan data tes.
      ...initial,
    };
  }

  /** Paksa jawaban untuk satu panggilan, misalnya "POST /api/approvals/apr-1/rerun" -> 409. */
  // Memasang jawaban paksa, misalnya untuk menguji galat.
  override(methodAndPath: string, response: Override): void {
    // Simpan menurut metode dan jalur.
    this.overrides.set(methodAndPath, response);
  }

  /**
   * Filter kueri baca PostgREST ke satu tabel, sebagai pasangan kunci-nilai (misalnya `details->>channel` -> `eq.extension`),
   * satu objek per panggilan. Kunci select, order, dan limit ikut dicatat apa adanya.
   */
  // Filter yang dikirim aplikasi untuk satu tabel.
  readsOf(table: string): Array<Record<string, string>> {
    // Ambil pembacaan tabel itu.
    return this.restReads
      // Cocokkan jalur.
      .filter((c) => c.path === `/rest/v1/${table}`)
      // Ubah query string menjadi objek.
      .map((c) => Object.fromEntries(new URLSearchParams(c.search).entries()));
  }

  /** Panggilan ke jalur tertentu, sesuai urutan terjadinya. */
  // Panggilan API ke jalur tertentu.
  callsTo(method: string, path: string): RecordedCall[] {
    // Saring menurut metode dan jalur.
    return this.apiCalls.filter((c) => c.method === method && c.path === path);
  }

  // Memasang pencegat jaringan di halaman.
  async install(page: Page): Promise<void> {
    // Semua permintaan API ditangani di sini (page.route menggantikan server).
    await page.route(`**${API_PREFIX}/**`, (route) => this.handleApi(route));
    // Permintaan Supabase juga.
    await page.route(`**${SUPABASE_PREFIX}/**`, (route) => this.handleSupabase(route));
  }

  // ---------------------------------------------------------------- backend Fastify

  // Penangan permintaan ke backend Fastify.
  private async handleApi(route: Route): Promise<void> {
    // Permintaan.
    const request = route.request();
    // URL.
    const url = new URL(request.url());
    // Jalur tanpa awalan.
    const path = url.pathname.slice(API_PREFIX.length);
    // Metode.
    const method = request.method();
    // Isi permintaan.
    let body: unknown = undefined;
    // Teks mentah.
    const raw = request.postData();
    if (raw) {
      // Coba baca sebagai JSON.
      try {
        body = JSON.parse(raw);
      // Bila bukan JSON simpan teks apa adanya.
      } catch {
        body = raw;
      }
    }
    // Rekam panggilan.
    this.apiCalls.push({ seq: ++callSeq, method, path, search: url.search, body, authorization: request.headers()["authorization"] ?? null });

    // Cek jawaban paksa dulu.
    const forced = this.overrides.get(`${method} ${path}`);
    if (forced) {
      await route.fulfill(json(forced.status, forced.body ?? {}));
      return;
    }

    // Singkatan state.
    const s = this.state;
    // Daftar persetujuan menunggu.
    if (method === "GET" && path === "/api/approvals/pending") return route.fulfill(json(200, s.pending));
    // Riwayat persetujuan.
    if (method === "GET" && path === "/api/approvals/history") return route.fulfill(json(200, s.history));
    // Status Gmail.
    if (method === "GET" && path === "/api/oauth/status") return route.fulfill(json(200, { gmail: s.gmail, email: s.gmailEmail ?? null }));
    // Daftar kunci AI.
    if (method === "GET" && path === "/api/llm-keys") return route.fulfill(json(200, s.llmKeys));
    // Status notifikasi.
    if (method === "GET" && path === "/api/notifications/status") return route.fulfill(json(200, s.notificationStatus));
    // Preferensi notifikasi.
    if (method === "GET" && path === "/api/notifications/preferences") return route.fulfill(json(200, s.notificationPrefs));
    // Notifikasi dalam aplikasi.
    if (method === "GET" && path === "/api/notifications/in-app") {
      // Hitung yang belum dibaca.
      const unreadCount = s.inAppNotifications.filter((n) => !n.read_at).length;
      return route.fulfill(json(200, { items: s.inAppNotifications, unreadCount, migrationPending: false }));
    }
    // Tandai dibaca.
    if (method === "POST" && path === "/api/notifications/in-app/read") {
      // Isi permintaan.
      const payload = (body ?? {}) as { ids?: string[]; all?: boolean };
      // Id yang ditandai.
      const idSet = new Set(Array.isArray(payload.ids) ? payload.ids : []);
      // Penghitung.
      let updated = 0;
      // Waktu sekarang.
      const nowIso = new Date().toISOString();
      // Salin tiap notifikasi, ubah yang dipilih.
      s.inAppNotifications = s.inAppNotifications.map((n) => {
        if (!n.read_at && (payload.all || idSet.has(String(n.id)))) {
          updated += 1;
          return { ...n, read_at: nowIso };
        }
        return n;
      });
      return route.fulfill(json(200, { updated, migrationPending: false }));
    }
    // Token ekstensi tiruan.
    if (method === "POST" && path === "/api/extension/token") {
      return route.fulfill(json(200, { token: "ext_tok_v1.e2e-test-token-value.e2e-signature", expiresAt: new Date(Date.now() + 8 * 3600_000).toISOString(), scope: "extension:apply", ttlSeconds: 28800 }));
    }
    // Pengaturan agen.
    if (path === "/api/automation/settings") {
      // Baca.
      if (method === "GET") return route.fulfill(json(200, s.settings));
      // Tulis: gabungkan perubahan.
      if (method === "PUT") {
        s.settings = { ...s.settings, ...(body as Row) };
        return route.fulfill(json(200, s.settings));
      }
    }
    // Status klaim kirim.
    // v2: halaman Persetujuan menanyakan status klaim kirim untuk banner klaim macet. Bawaannya tidak ada klaim.
    if (method === "POST" && path === "/api/approvals/claim-statuses") {
      // Id yang ditanyakan.
      const asked = (body as { approval_ids?: unknown } | undefined)?.approval_ids;
      const ids = Array.isArray(asked) ? new Set(asked.map(String)) : null;
      const claims = Object.fromEntries(Object.entries(s.claims).filter(([id]) => !ids || ids.has(id)));
      return route.fulfill(json(200, { claims }));
    }

    // Ubah surat lamaran.
    const patchCover = path.match(/^\/api\/approvals\/([^/]+)\/cover-letter$/);
    // Hanya metode PATCH.
    if (method === "PATCH" && patchCover) {
      // Id dari alamat.
      const id = decodeURIComponent(patchCover[1]);
      // Surat baru.
      const nextLetter = String((body as Row)?.cover_letter ?? "");
      // Cari yang masih menunggu.
      const pendingRow = s.pending.find((a) => a.id === id);
      // Bila ada, ubah.
      if (pendingRow) {
        pendingRow.cover_letter = nextLetter;
        return route.fulfill(json(200, { success: true, approval: pendingRow }));
      }
      // Sudah diproses: 409 konflik.
      if (s.history.some((a) => a.id === id)) {
        return route.fulfill(json(409, { error: "Approval request was already processed", code: "already_processed" }));
      }
      // Tidak ada: 404.
      return route.fulfill(json(404, { error: "Approval request not found" }));
    }

    // UAT-062: PATCH /api/approvals/:id/answers, aturan sama dengan backend: hanya pending, hanya kartu di editable_questions.
    // Ubah jawaban pada kartu persetujuan.
    const patchAnswer = path.match(/^\/api\/approvals\/([^/]+)\/answers$/);
    // Hanya PATCH.
    if (method === "PATCH" && patchAnswer) {
      // Id.
      const id = decodeURIComponent(patchAnswer[1]);
      // Pertanyaan dan jawaban.
      const { question, answer } = (body ?? {}) as { question?: string; answer?: string };
      // Cari baris menunggu.
      const row = s.pending.find((a) => a.id === id);
      // Tidak ada: bedakan sudah diproses atau tak dikenal.
      if (!row) {
        return route.fulfill(
          s.history.some((a) => a.id === id)
            ? json(409, { error: "Approval request was already processed", code: "already_processed" })
            : json(404, { error: "Approval request not found" }),
        );
      }
      // Kartu jawaban.
      const cards = (Array.isArray(row.answers) ? row.answers : []) as Row[];
      // Cari pertanyaannya.
      const card = cards.find((c) => c.question === question);
      // Tidak ditemukan.
      if (!card) return route.fulfill(json(404, { error: "Jawaban untuk pertanyaan itu tidak ditemukan", code: "answer_not_found" }));
      // Jawaban dari profil tidak boleh diubah.
      if (!Array.isArray(row.editable_questions) || !row.editable_questions.includes(question)) {
        return route.fulfill(json(422, { error: "Jawaban ini diambil dari Profil atau Pengaturan Agen", code: "answer_not_editable" }));
      }
      // Buang catatan lama.
      const { note: _note, ...rest } = card;
      // Tandai jawaban dari pengguna.
      row.answers = cards.map((c) => (c === card ? { ...rest, answer: String(answer ?? "").trim(), source: "user", needs_review: false, confidence: 1 } : c));
      return route.fulfill(json(200, { success: true, approval: row }));
    }

    // Rincian satu persetujuan.
    const detail = path.match(/^\/api\/approvals\/([^/]+)$/);
    // Hanya GET.
    if (method === "GET" && detail) {
      // Cari.
      const row = s.approvalDetail[decodeURIComponent(detail[1])];
      return row ? route.fulfill(json(200, row)) : route.fulfill(json(404, { error: "not_found" }));
    }

    // Izin Ekstensi Browser: mengantre tugas extension_apply untuk persetujuan itu, seperti backend sungguhan.
    // Persetujuan jalur ekstensi.
    const consent = path.match(/^\/api\/approvals\/([^/]+)\/extension-consent$/);
    // Hanya POST.
    if (method === "POST" && consent) {
      // Id.
      const id = decodeURIComponent(consent[1]);
      // Id tugas antrean.
      const queueJobId = `queue-ext-${id}`;
      // Tambahkan tugas di depan antrean.
      this.state.queue.unshift({
        id: queueJobId,
        job_type: "extension_apply",
        status: "pending",
        error_message: null,
        created_at: new Date().toISOString(),
        payload: { approval_request_id: id },
      });
      return route.fulfill(json(200, { queued: true, queue_job_id: queueJobId }));
    }

    // Tindakan pada persetujuan.
    const action = path.match(/^\/api\/approvals\/([^/]+)\/(approve|reject|rerun|mark-sent|not-sent|close)$/);
    // Hanya POST.
    if (method === "POST" && action) {
      // Id.
      const id = decodeURIComponent(action[1]);
      // Jenis tindakan.
      const kind = action[2];
      // Setujui atau tolak memindahkan baris.
      if (kind === "approve" || kind === "reject") this.settle(id, kind, body);
      // Ulangi: kembalikan id tugas baru.
      if (kind === "rerun") return route.fulfill(json(200, { success: true, queue_job_id: `queue-rerun-${id}` }));
      // Tandai sudah terkirim secara manual.
      if (kind === "mark-sent") {
        // Seperti markApprovalSent di backend: satu log success milik pengguna, bukan konfirmasi sistem.
        // Cari persetujuan.
        const row = [...s.history, ...s.pending].find((a) => a.id === id);
        // Tambah riwayat sukses.
        s.logs.push({
          action: "apply",
          status: "success",
          job_id: row?.job_id ?? null,
          created_at: new Date().toISOString(),
          details: { approval_request_id: id, manual: true, confirmed_by: "user", reason: "manual_submit" },
        });
        return route.fulfill(json(200, { success: true }));
      }
      // Laporkan tidak terkirim.
      if (kind === "not-sent") {
        // Seperti reportNotSent: persetujuan lama dilepas (abandoned) dan satu persetujuan baru menunggu keputusan.
        // Persetujuan lama.
        const old = [...s.history, ...s.pending].find((a) => a.id === id);
        // Id persetujuan baru.
        const newId = `fresh-${id}`;
        // Klaim lama dilepas.
        s.claims[id] = { approvalId: id, state: "abandoned", channel: null };
        // Buat persetujuan baru yang menunggu.
        if (old && !s.pending.some((a) => a.id === newId)) {
          s.pending.unshift({ ...old, id: newId, status: "pending", reviewed_at: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 24 * 3600_000).toISOString() });
        }
        return route.fulfill(json(200, { success: true, new_approval_id: newId }));
      }
      // Tutup.
      if (kind === "close") {
        // Tandai ditutup.
        s.claims[id] = { approvalId: id, state: "closed", channel: null };
        return route.fulfill(json(200, { success: true }));
      }
      // Jawaban umum setujui atau tolak.
      return route.fulfill(json(200, { success: true, id, status: kind === "approve" ? "approved" : "rejected", ...(kind === "approve" ? this.state.approveExtra : {}) }));
    }

    // Kode keamanan diterima.
    if (method === "POST" && path === "/api/agent/security-code") return route.fulfill(json(202, { accepted: true }));

    // Impor profil dari PDF: hanya mengembalikan pratinjau, seperti backend sungguhan (tidak menulis apa pun).
    // Pratinjau impor profil.
    if (method === "POST" && path === "/api/profile/import/linkedin-pdf" && s.importPreview) {
      return route.fulfill(json(200, { success: true, preview: s.importPreview }));
    }

    // UAT-023: penanda sudah dilamar untuk seluruh daftar /jobs (satu panggilan). Bentuk jawaban = backend sungguhan.
    // Penanda lowongan yang sudah dilamar.
    if (method === "POST" && path === "/api/jobs/applied-status") {
      // Id yang diminta.
      const ids = Array.isArray((body as Row | null)?.job_ids) ? ((body as Row).job_ids as string[]) : [];
      // Rekam.
      s.appliedStatusCalls.push(ids);
      // Simulasi gagal.
      if (s.appliedStatusFail) return route.fulfill(json(500, { error: "Penanda sudah dilamar belum bisa dimuat.", code: "applied_status_failed" }));
      // Kembalikan hanya id yang diminta.
      const statuses = Object.fromEntries(Object.entries(s.appliedStatuses).filter(([id]) => ids.includes(id)));
      return route.fulfill(json(200, { statuses }));
    }

    // Impor lowongan off-portal (Gelombang 3): pratinjau & simpan privat aman-migrasi.
    // Pratinjau lowongan dari luar portal.
    if (method === "POST" && path === "/api/jobs/off-portal/parse" && s.offPortalParse) {
      return route.fulfill(json(200, s.offPortalParse));
    }
    // Simpan lowongan itu.
    if (method === "POST" && path === "/api/jobs/off-portal/save" && s.offPortalSave) {
      return route.fulfill(json(200, s.offPortalSave));
    }

    // Jalur tak dikenal dicatat.
    this.unmocked.push(`API ${method} ${path}`);
    // Dijawab 501 supaya kelihatan.
    return route.fulfill(json(501, { error: "not_mocked", path }));
  }

  /** Setujui atau tolak memindahkan baris dari daftar pending ke daftar history backend, seperti backend sungguhan. */
  // Memindahkan persetujuan dari menunggu ke riwayat.
  private settle(id: string, kind: "approve" | "reject", body: unknown): void {
    // Cari posisinya.
    const idx = this.state.pending.findIndex((a) => a.id === id);
    // Tidak ada: abaikan.
    if (idx < 0) return;
    // splice mengeluarkan baris.
    const [row] = this.state.pending.splice(idx, 1);
    // Alasan hanya untuk penolakan.
    const reason = kind === "reject" && body && typeof body === "object" ? (body as Row).reason : undefined;
    // Masukkan ke depan riwayat.
    this.state.history.unshift({
      ...row,
      status: kind === "approve" ? "approved" : "rejected",
      reviewed_at: new Date().toISOString(),
      ...(reason ? { rejection_reason: reason } : {}),
    });
  }

  // ---------------------------------------------------------------- Supabase

  // Penangan permintaan Supabase.
  private async handleSupabase(route: Route): Promise<void> {
    // Permintaan.
    const request = route.request();
    // URL.
    const url = new URL(request.url());
    // Jalur.
    const path = url.pathname.slice(SUPABASE_PREFIX.length);
    // Metode.
    const method = request.method();

    // Data pengguna yang sedang masuk.
    if (path === "/auth/v1/user" && method === "GET") {
      return route.fulfill(json(200, authUser()));
    }

    // Jawaban paksa untuk jalur Supabase tertentu, misalnya "GET /rest/v1/profiles" -> 500.
    // Jawaban paksa.
    const forced = this.overrides.get(`${method} ${path}`);
    if (forced) {
      await route.fulfill(json(forced.status, forced.body ?? {}));
      return;
    }

    // Kuota draf AI bulan ini (halaman Pengaturan): RPC, bukan tabel.
    // Kuota draf lewat RPC (fungsi database).
    if (path === "/rest/v1/rpc/get_quota_status" && method === "POST") {
      return route.fulfill(json(200, [{ limit_qty: 10, used: 2, remaining: 8, allowed: true }]));
    }

    // Storage: unggah dan hapus berkas CV. Isinya tidak disimpan; hanya jalurnya dicatat.
    // Unggah berkas ke Storage.
    const object = path.match(/^\/storage\/v1\/object\/([a-z_]+)\/(.+)$/);
    // Hanya POST.
    if (object && method === "POST") {
      // Kunci bucket dan jalur.
      const key = `${object[1]}/${decodeURIComponent(object[2])}`;
      // Catat berkas.
      this.state.storage.push(key);
      // Rekam penulisan.
      this.restWrites.push({ seq: ++callSeq, method, path, search: url.search, body: key, authorization: request.headers()["authorization"] ?? null });
      return route.fulfill(json(200, { Key: key, Id: `obj-${this.state.storage.length}` }));
    }
    // Hapus berkas.
    if (/^\/storage\/v1\/object\/[a-z_]+$/.test(path) && method === "DELETE") {
      // Rekam.
      this.restWrites.push({ seq: ++callSeq, method, path, search: url.search, body: this.parseBody(request.postData()), authorization: request.headers()["authorization"] ?? null });
      return route.fulfill(json(200, []));
    }

    // Nama tabel dari jalur REST.
    const table = path.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
    // Bukan tabel: tak ditiru.
    if (!table) {
      this.unmocked.push(`SUPABASE ${method} ${path}`);
      return route.fulfill(json(501, { message: "not_mocked", path }));
    }

    // Pembacaan tabel (SELECT).
    if (method === "GET" || method === "HEAD") {
      // Rekam.
      this.restReads.push({ seq: ++callSeq, method, path, search: url.search, body: undefined, authorization: request.headers()["authorization"] ?? null });
      // Jalankan filter.
      return this.selectRows(route, table, url, method === "HEAD");
    }

    // Insert atau update tabel profil.
    if ((method === "POST" || method === "PATCH") && PROFILE_TABLES.has(table)) return this.writeProfileTable(route, table, url);

    // Upsert jawaban tersimpan. Padanan SQL: INSERT ... ON CONFLICT (question_key) DO UPDATE.
    if (method === "POST" && table === "user_form_answers") {
      // Isi permintaan.
      let body: unknown = undefined;
      try {
        // Baca JSON.
        body = JSON.parse(request.postData() ?? "null");
      } catch {
        // Cadangan teks.
        body = request.postData();
      }
      // Rekam.
      this.restWrites.push({ seq: ++callSeq, method, path, search: url.search, body, authorization: request.headers()["authorization"] ?? null });
      // Upsert: ganti baris dengan kunci yang sama, tambah yang baru.
      // Ulangi tiap baris yang dikirim.
      for (const r of Array.isArray(body) ? (body as Row[]) : []) {
        // Ganti baris dengan kunci sama.
        this.state.answers = [
          { id: `ans-${r.question_key}`, ...r },
          ...this.state.answers.filter((a) => a.question_key !== r.question_key),
        ];
      }
      // 201 = berhasil dibuat.
      return route.fulfill({ status: 201, body: "" });
    }

    // REQ-053: Hapus jawaban tersimpan di Pengaturan (formAnswerService.deleteAnswer: delete().eq("id", id)).
    // Hapus jawaban tersimpan. Padanan SQL: DELETE FROM user_form_answers WHERE id = ...
    if (method === "DELETE" && table === "user_form_answers") {
      // Ambil id dari filter eq.
      const id = url.searchParams.get("id")?.replace(/^eq\./, "") ?? "";
      // Rekam.
      this.restWrites.push({ seq: ++callSeq, method, path, search: url.search, body: null, authorization: request.headers()["authorization"] ?? null });
      // filter membuang baris itu.
      this.state.answers = this.state.answers.filter((a) => a.id !== id);
      // 204 = berhasil tanpa isi.
      return route.fulfill({ status: 204, body: "" });
    }

    // Operasi lain tak ditiru.
    this.unmocked.push(`SUPABASE ${method} ${path}`);
    return route.fulfill(json(501, { message: "not_mocked", path }));
  }

  // Membaca isi JSON dengan aman.
  private parseBody(raw: string | null): unknown {
    // Kosong.
    if (!raw) return undefined;
    // try/catch: JSON rusak tidak membuat tes jatuh.
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  // Menulis ke tabel profil.
  /**
   * POST (insert atau upsert) dan PATCH (update) ke tabel profil. Baris disimpan di state, jadi bacaan berikutnya
   * (getFullProfile sesudah impor) melihat hasilnya. `.select().single()` menerima satu objek, `.select("id")` daftar.
   */
  private async writeProfileTable(route: Route, table: string, url: URL): Promise<void> {
    // Permintaan.
    const request = route.request();
    // Metode.
    const method = request.method();
    // Isi.
    const body = this.parseBody(request.postData());
    // Rekam.
    this.restWrites.push({ seq: ++callSeq, method, path: `/rest/v1/${table}`, search: url.search, body, authorization: request.headers()["authorization"] ?? null });
    // Baris tabel sasaran.
    const rows = this.profileTableRows(table);
    // single() meminta satu objek.
    const wantsObject = (request.headers()["accept"] ?? "").includes("vnd.pgrst.object+json");
    // Apakah baris hasil diminta kembali.
    const returnsRows = (request.headers()["prefer"] ?? "").includes("return=representation");

    // Baris yang tersentuh.
    let touched: Row[] = [];
    // PATCH = UPDATE dengan filter.
    if (method === "PATCH") {
      // Ambil filter dari query.
      const filters = [...url.searchParams.entries()].filter(([k]) => !NON_FILTER_PARAMS.has(k));
      // Saring baris yang cocok semua filter.
      touched = rows.filter((r) => filters.every(([k, expr]) => matchesFilter(r, k, expr)));
      // Gabungkan perubahan.
      for (const r of touched) Object.assign(r, body as Row);
    // Selain itu POST = INSERT.
    } else {
      // Satu atau banyak baris.
      for (const item of Array.isArray(body) ? (body as Row[]) : [body as Row]) {
        // Profil: cari yang sudah ada (upsert).
        const existing = table === "profiles" ? rows.find((r) => r.id === item.id) : undefined;
        // Perbarui.
        if (existing) {
          Object.assign(existing, item);
          touched.push(existing);
        // Baris baru.
        } else {
          // Beri id.
          const row = { id: `${table}-${rows.length + 1}`, ...item };
          // Taruh di depan.
          rows.unshift(row);
          touched.push(row);
        }
      }
    }
    // Tanpa isi bila tidak diminta.
    if (!returnsRows) return route.fulfill({ status: method === "POST" ? 201 : 204, body: "" });
    // Status sesuai metode.
    const status = method === "POST" ? 201 : 200;
    // Kembalikan satu objek atau daftar.
    return route.fulfill(json(status, wantsObject ? (touched[0] ?? null) : touched));
  }

  // Memetakan nama tabel ke data state.
  private profileTableRows(table: string): Row[] {
    // Singkatan.
    const s = this.state;
    // Peta nama tabel.
    const map: Record<string, Row[]> = {
      profiles: s.profiles,
      work_experiences: s.workExperiences,
      education: s.education,
      certifications: s.certifications,
      achievements: s.achievements,
      user_skills: s.userSkills,
    };
    // Kembalikan daftarnya.
    return map[table];
  }

  /**
   * Bacaan PostgREST. `headOnly` = HEAD dengan `count=exact` (select(..., { count: "exact", head: true })): hanya
   * jumlah baris yang cocok yang dijawab, lewat header Content-Range, tanpa isi.
   */
  // Melayani SELECT: filter, urutan, batas.
  private async selectRows(route: Route, table: string, url: URL, headOnly = false): Promise<void> {
    // State.
    const s = this.state;
    // Sumber data tiap tabel.
    const sources: Record<string, Row[] | undefined> = {
      // Dibaca Beranda untuk menghitung persetujuan yang disetujui (checklist pengguna baru).
      // Persetujuan = gabungan menunggu dan riwayat.
      approval_requests: [...s.pending, ...s.history],
      automation_queue: s.queue,
      application_logs: s.logs,
      jobs: s.jobs,
      saved_jobs: s.savedJobs,
      profiles: s.profiles,
      user_form_answers: s.answers,
      ai_applications: s.applications,
      // Dibaca halaman Lamaran untuk menyaring skill yang disorot, dan halaman Profil (getFullProfile).
      user_skills: s.userSkills,
      work_experiences: s.workExperiences,
      education: s.education,
      certifications: s.certifications,
      achievements: s.achievements,
      projects: s.projects,
      events_activities: [],
      subscriptions: s.subscriptions,
      // REQ-048: kartu jalan agen ekstensi di /approvals. Kosong: belum ada jalan agen, kartu tidak tampil.
      extension_agent_runs: s.agentRuns,
    };
    // Tabel yang dipilih.
    const rows = sources[table];
    // Tabel tak dikenal: gagal.
    if (!rows) {
      this.unmocked.push(`SUPABASE GET ${table}`);
      return route.fulfill(json(501, { message: "not_mocked", table }));
    }

    // Hasil.
    let out: Row[];
    try {
      // Periksa dulu semua operator, juga saat tabel kosong.
      for (const [key, expr] of url.searchParams.entries()) {
        if (!NON_FILTER_PARAMS.has(key) && !isSupportedOperator(key, expr)) throw new Error(`Operator PostgREST belum ditiru: ${key}=${expr}`);
      }
      // Saring baris.
      out = rows.filter((row) => {
        // Tiap parameter filter.
        for (const [key, expr] of url.searchParams.entries()) {
          // Lewati yang bukan filter.
          if (NON_FILTER_PARAMS.has(key)) continue;
          // Sesi uji hanya punya satu pengguna: baris tanpa user_id dianggap milik pengguna itu.
          // Data uji milik satu pengguna.
          if (key === "user_id" && row.user_id === undefined) continue;
          // Tidak cocok: buang.
          if (!matchesFilter(row, key, expr)) return false;
        }
        return true;
      });
    // Operator tak dikenal dicatat.
    } catch (err) {
      this.unmocked.push(`SUPABASE GET ${table}: ${(err as Error).message}`);
      return route.fulfill(json(501, { message: (err as Error).message }));
    }

    // HEAD: hanya jumlah.
    if (headOnly) {
      // Rentang berformat PostgREST.
      const range = out.length === 0 ? "*/0" : `0-${out.length - 1}/${out.length}`;
      return route.fulfill({ status: 200, headers: { "content-type": "application/json", "content-range": range }, body: "" });
    }

    // ORDER BY.
    const order = url.searchParams.get("order");
    // Urai kolom dan arah.
    const orderMatch = order?.match(/^([a-z_]+)\.(asc|desc)/);
    // Bila ada.
    if (orderMatch) {
      // Destructuring hasil regex.
      const [, col, dir] = orderMatch;
      // Salin lalu urutkan.
      out = [...out].sort((a, b) => String(a[col] ?? "").localeCompare(String(b[col] ?? "")) * (dir === "desc" ? -1 : 1));
    }
    // LIMIT.
    const limit = Number(url.searchParams.get("limit"));
    // Potong sesuai batas.
    if (Number.isFinite(limit) && limit > 0) out = out.slice(0, limit);

    // Satu objek atau daftar.
    const wantsObject = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object+json");
    return route.fulfill(json(200, wantsObject ? (out[0] ?? null) : out));
  }
}

/** Isi GET /auth/v1/user: pengguna uji. */
// Data pengguna uji untuk endpoint auth.
export function authUser() {
  // Objek pengguna.
  return {
    // Id pengguna.
    id: TEST_USER_ID,
    aud: "authenticated",
    role: "authenticated",
    // Email uji.
    email: TEST_USER_EMAIL,
    email_confirmed_at: "2026-01-01T00:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}
