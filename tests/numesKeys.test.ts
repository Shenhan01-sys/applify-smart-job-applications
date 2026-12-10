// Tes unit untuk supabase/functions/_shared/numes-keys.ts: kolam beberapa kunci API Numes (penyedia model AI gratis) dengan putaran giliran, pendinginan kunci dan model, serta anggaran waktu.
// Jenisnya unit murni tanpa jaringan: jam diganti jam palsu (fakeClock) dan panggilan diganti naskah balasan (harness), sehingga nilai kunci hanyalah penanda.
// Konsep: status 401/402/403/429 berarti masalah pada KUNCI, jadi kunci lain dicoba. Status 5xx, batas waktu, dan galat jaringan berarti masalah pada MODEL, jadi model dilepas tanpa menghabiskan semua kunci.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test dengan Carbon::setTestNow dan Http::fake untuk logika retry dan backoff pada klien HTTP.
import { test } from 'node:test' // test runner bawaan Node
import assert from 'node:assert/strict' // assert mode ketat
import { // konstanta, kelas, dan fungsi dari modul yang diuji
  DEFAULT_NUMES_CALL_TIMEOUT_MS,
  MAX_NUMES_KEYS,
  MIN_NUMES_CALL_MS,
  NUMES_BUDGET_SHARE,
  NUMES_COOLDOWN_AUTH_MS,
  NUMES_COOLDOWN_RATE_MS,
  NUMES_MAX_TOTAL_MS,
  NUMES_MODEL_COOLDOWN_MS,
  NumesBudget,
  NumesKeyPool,
  classifyNumesFailure,
  classifyTransportError,
  numesErrorType,
  numesPoolFor,
  parseNumesKeys,
  resetNumesPools,
  runWithNumesKeys,
  type NumesReply,
} from '../supabase/functions/_shared/numes-keys.ts'

/**
 * Kolam kunci Numes tanpa jaringan: attempt() diganti naskah, jam diganti jam palsu. Nilai kunci di sini palsu.
 * Salinan tes ini ada di worker/tests/numes-keys.test.ts dan applify-smart-job-applications/tests/numesKeys.test.ts.
 */

const K1 = 'nk-one-not-real' // kunci palsu 1
const K2 = 'nk-two-not-real' // kunci palsu 2
const K3 = 'nk-three-not-real' // kunci palsu 3

// Jam palsu: waktu hanya berubah bila dimajukan manual, jadi tes tidak bergantung pada jam sungguhan.
function fakeClock() {
  let t = 1_000_000 // waktu awal tetap
  return { now: () => t, advance: (ms: number) => (t += ms) } // pembaca waktu dan pemaju waktu
}

// parseNumesKeys: urutan NUMES_API_KEY, _2, _3, lalu NUMES_API_KEYS. Duplikat dan nilai kosong dibuang.
test('parseNumesKeys: urutan NUMES_API_KEY, _2, _3, lalu NUMES_API_KEYS; duplikat dan kosong dibuang', () => {
  assert.deepEqual(parseNumesKeys({}), []) // tanpa variabel: kosong
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEY: K1 }), [K1]) // satu kunci
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEY: K1, NUMES_API_KEY_2: K2, NUMES_API_KEY_3: K3 }), [K1, K2, K3]) // tiga variabel bernomor
  // kosong dan spasi diabaikan, kunci yang sama di dua variabel dihitung sekali
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEY: '  ', NUMES_API_KEY_2: ` ${K2} `, NUMES_API_KEY_3: K2 }), [K2]) // spasi dan nilai kosong diabaikan, kunci kembar dihitung sekali
  // format daftar dipisah koma
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEYS: `${K1}, ${K2},,  ,${K3}` }), [K1, K2, K3]) // format daftar dipisah koma
  // gabungan: variabel tunggal lebih dulu, lalu daftar, tanpa duplikat
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEY: K1, NUMES_API_KEYS: `${K1},${K2}` }), [K1, K2]) // variabel tunggal lebih dulu, lalu daftar, tanpa duplikat
  // paling banyak MAX_NUMES_KEYS
  assert.equal(MAX_NUMES_KEYS, 5) // batas jumlah kunci
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEYS: 'a,b,c,d,e,f,g' }), ['a', 'b', 'c', 'd', 'e']) // kelebihan kunci dibuang
  // tanpa NUMES_API_KEY: _2 sampai _5 tetap terbaca (setelan worker production 24 Nov 2026)
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEY_2: K1, NUMES_API_KEY_3: K2, NUMES_API_KEY_4: K3 }), [K1, K2, K3]) // tanpa kunci pertama, nomor 2 sampai 4 tetap terbaca
  assert.deepEqual(parseNumesKeys({ NUMES_API_KEY: 'a', NUMES_API_KEY_2: 'b', NUMES_API_KEY_3: 'c', NUMES_API_KEY_4: 'd', NUMES_API_KEY_5: 'e' }), ['a', 'b', 'c', 'd', 'e'])
})

// plan: indeks awal berputar tiap panggilan (round-robin).
test('plan: indeks awal berputar tiap panggilan (round-robin)', () => {
  const pool = new NumesKeyPool([K1, K2, K3]) // kolam tiga kunci
  assert.deepEqual(pool.plan(), [0, 1, 2]) // putaran pertama
  assert.deepEqual(pool.plan(), [1, 2, 0]) // mulai dari kunci berikutnya
  assert.deepEqual(pool.plan(), [2, 0, 1])
  assert.deepEqual(pool.plan(), [0, 1, 2]) // kembali ke awal
  assert.deepEqual(new NumesKeyPool([]).plan(), []) // kolam kosong: rencana kosong
  assert.deepEqual(new NumesKeyPool([K1]).plan(), [0]) // satu kunci: selalu indeks 0
})

// plan: kunci yang sedang didinginkan dilewati, putaran tetap merata, dan kunci kembali setelah masa dingin.
test('plan: kunci yang sedang didinginkan dilewati, putaran tetap merata, dan kunci kembali setelah masa dingin', () => {
  const clock = fakeClock() // jam palsu
  const pool = new NumesKeyPool([K1, K2, K3], clock.now) // kolam memakai jam palsu
  pool.cool(0, 60_000) // dinginkan kunci 0 selama 60 detik
  assert.equal(pool.isCooling(0), true) // kunci 0 sedang dingin
  assert.deepEqual(pool.plan(), [1, 2]) // hanya kunci 1 dan 2 dipakai
  assert.deepEqual(pool.plan(), [2, 1])
  assert.deepEqual(pool.plan(), [1, 2])
  clock.advance(60_001) // majukan jam melewati masa dingin
  assert.equal(pool.isCooling(0), false) // kunci 0 sudah tidak dingin
  assert.equal(pool.coolingLeftMs(0), 0)
  assert.ok(pool.plan().includes(0)) // kunci 0 masuk rencana lagi
  // semua dingin: kosong
  pool.cool(0, 1000) // dinginkan ketiga kunci
  pool.cool(1, 1000)
  pool.cool(2, 1000)
  assert.deepEqual(pool.plan(), []) // semua dingin: rencana kosong
  assert.equal(pool.coolingLeftMs(1), 1000)
})

// numesPoolFor: daftar kunci yang sama berbagi satu kolam, sehingga putaran dan pendinginan bertahan antarpanggilan.
test('numesPoolFor: daftar kunci yang sama berbagi kolam (putaran dan pendinginan bertahan)', () => {
  resetNumesPools() // kosongkan peta kolam
  const a = numesPoolFor([K1, K2]) // kolam untuk dua kunci
  const b = numesPoolFor([K1, K2]) // daftar yang sama
  assert.equal(a, b) // objek kolam sama persis
  assert.notEqual(a, numesPoolFor([K1])) // daftar berbeda: kolam berbeda
  resetNumesPools() // kosongkan lagi
  assert.notEqual(a, numesPoolFor([K1, K2])) // setelah reset: kolam baru
})

// numesErrorType membaca error.metadata.error_type dan tahan terhadap bentuk badan lain.
test('numesErrorType membaca error.metadata.error_type dan tahan terhadap badan lain', () => {
  assert.equal(numesErrorType({ error: { code: 402, message: 'x', metadata: { error_type: 'insufficient_credits' } } }), 'insufficient_credits') // jenis galat dibaca dari metadata
  for (const body of [null, undefined, 'teks biasa', {}, { error: 'x' }, { error: { metadata: {} } }, { error: { metadata: { error_type: 5 } } }]) { // badan yang bukan format galat Numes
    assert.equal(numesErrorType(body), null) // hasilnya null
  }
})

// classifyNumesFailure: hanya 401/402/403/429 berganti kunci. Status 5xx, 408, kesalahan permintaan, dan blokir isi tidak.
test('classifyNumesFailure: hanya 401/402/403/429 berganti kunci; 5xx, 408, kesalahan permintaan, dan blokir isi tidak', () => {
  const v = (status: number, extra: Partial<NumesReply> = {}) => classifyNumesFailure({ status, ...extra }) // pembantu: klasifikasi dari status dan tambahan
  assert.deepEqual(v(401), { rotate: true, coolMs: NUMES_COOLDOWN_AUTH_MS, slow: false }) // 401: ganti kunci, dinginkan lama
  assert.deepEqual(v(402), { rotate: true, coolMs: NUMES_COOLDOWN_RATE_MS, slow: false }) // 402: ganti kunci, dinginkan sedang
  assert.deepEqual(v(402, { errorType: 'funding_held' }), { rotate: true, coolMs: NUMES_COOLDOWN_RATE_MS, slow: false })
  assert.deepEqual(v(403), { rotate: true, coolMs: NUMES_COOLDOWN_AUTH_MS, slow: false }) // 403: ganti kunci, dinginkan lama
  assert.deepEqual(v(403, { errorType: 'verified_email_required' }), { rotate: true, coolMs: NUMES_COOLDOWN_AUTH_MS, slow: false })
  // isi diblokir kebijakan: kunci lain gagal sama, dan kunci ini tidak boleh didinginkan
  assert.deepEqual(v(403, { errorType: 'input_blocked' }), { rotate: false, coolMs: 0, slow: false }) // isi diblokir kebijakan: tanpa ganti kunci dan tanpa pendinginan
  assert.deepEqual(v(403, { errorType: 'cors_forbidden' }), { rotate: false, coolMs: 0, slow: false })
  assert.deepEqual(v(429), { rotate: true, coolMs: 60_000, slow: false }) // 429: dinginkan 60 detik bawaan
  assert.deepEqual(v(429, { retryAfter: '7' }), { rotate: true, coolMs: 7_000, slow: false }) // Retry-After 7 detik dipakai
  assert.deepEqual(v(429, { retryAfter: 0 }), { rotate: true, coolMs: 1_000, slow: false }, 'batas bawah 1 detik')
  assert.deepEqual(v(429, { retryAfter: '86400' }), { rotate: true, coolMs: 300_000, slow: false }, 'batas atas 5 menit')
  assert.deepEqual(v(429, { retryAfter: 'bukan angka atau tanggal' }), { rotate: true, coolMs: 60_000, slow: false })
  // galat server dan batas waktu server adalah soal modelnya, bukan kuncinya: kunci lain tidak menolong
  for (const status of [500, 502, 503, 504]) assert.deepEqual(v(status), { rotate: false, coolMs: 0, slow: false }) // galat server: bukan soal kunci
  assert.deepEqual(v(408, { errorType: 'timeout' }), { rotate: false, coolMs: 0, slow: true }) // 408 timeout: model lambat
  assert.deepEqual(v(408), { rotate: false, coolMs: 0, slow: true })
  assert.deepEqual(v(408, { errorType: 'cancelled' }), { rotate: false, coolMs: 0, slow: false }) // dibatalkan: bukan lambat
  for (const status of [400, 404, 413, 415, 422]) assert.deepEqual(v(status), { rotate: false, coolMs: 0, slow: false }) // kesalahan permintaan: tidak ganti kunci
})

// classifyTransportError: batas waktu, tidak terjangkau, dan galat jaringan lain.
test('classifyTransportError: batas waktu, tidak terjangkau, dan galat jaringan lain', () => {
  assert.equal(classifyTransportError(Object.assign(new Error('x'), { code: 'ECONNABORTED' })), 'timeout') // kode ECONNABORTED: timeout
  assert.equal(classifyTransportError(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'timeout') // nama TimeoutError: timeout
  assert.equal(classifyTransportError(new Error('timeout of 25000ms exceeded')), 'timeout') // pesan berisi timeout: timeout
  assert.equal(classifyTransportError(Object.assign(new Error('x'), { code: 'ENOTFOUND' })), 'unreachable') // DNS gagal: tidak terjangkau
  assert.equal(classifyTransportError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })), 'unreachable') // koneksi ditolak: tidak terjangkau
  assert.equal(classifyTransportError(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })), 'network') // koneksi terputus: galat jaringan
  assert.equal(classifyTransportError(null), 'network') // null: galat jaringan
})

// ───────────────────────────────────────────────────────────── runWithNumesKeys

// Harness: panggilan palsu yang menjawab menurut naskah per kunci, sambil merekam kunci yang dipakai dan log.
function harness(keys: string[], script: Record<string, NumesReply | Error | ((n: number) => NumesReply | Error)>) {
  const clock = fakeClock() // jam palsu
  const pool = new NumesKeyPool(keys, clock.now) // kolam memakai jam palsu
  const used: number[] = [] // indeks kunci yang dipakai
  const logs: string[] = [] // baris log
  const counts: Record<string, number> = {} // hitungan panggilan per kunci
  const attempt = async (key: string, index: number) => { // panggilan palsu menggantikan permintaan HTTP
    used.push(index) // catat indeks kunci
    counts[key] = (counts[key] ?? 0) + 1 // naikkan hitungan kunci ini
    let reply = script[key] ?? { status: 200 } // ambil balasan dari naskah, bawaan status 200
    if (typeof reply === 'function') reply = reply(counts[key]) // balasan boleh fungsi dari nomor panggilan
    if (reply instanceof Error) throw reply // galat dilempar seperti kegagalan jaringan
    return reply
  }
  return { clock, pool, used, logs, attempt, run: () => runWithNumesKeys(pool, attempt, { label: 'numes:test/model:free', log: (l) => logs.push(l) }) } // jalankan runWithNumesKeys dengan harness ini
}

// Kunci pertama berhasil: kunci lain tidak disentuh.
test('run: kunci pertama berhasil, kunci lain tidak disentuh', async () => {
  const h = harness([K1, K2, K3], {}) // naskah kosong: semua sukses
  const out = await h.run()
  assert.equal(out.reply?.status, 200) // sukses
  assert.equal(out.keyIndex, 0) // kunci indeks 0 yang menjawab
  assert.deepEqual(h.used, [0]) // hanya kunci 0 dipakai
  assert.deepEqual(h.logs, []) // tidak ada log
})

// Tabel kasus kegagalan karena kunci. Satu tes dibuat untuk tiap baris tabel.
for (const [status, extra] of [
  [429, { retryAfter: '5' }], // 429 dengan Retry-After
  [402, { errorType: 'insufficient_credits' }], // 402 kredit habis
  [401, { errorType: 'invalid_credentials' }], // 401 kunci tidak sah
  [403, { errorType: 'verified_email_required' }], // 403 email belum terverifikasi
] as Array<[number, Partial<NumesReply>]>) {
  // Kunci pertama gagal karena kunci: model yang sama dicoba lagi dengan kunci berikutnya.
  test(`run: ${status} pada kunci pertama = model yang sama dicoba lagi dengan kunci berikutnya`, async () => {
    const h = harness([K1, K2, K3], { [K1]: { status, ...extra } }) // hanya kunci pertama yang gagal
    const out = await h.run()
    assert.equal(out.reply?.status, 200) // jawaban akhir sukses
    assert.deepEqual(h.used, [0, 1]) // kunci 0 lalu kunci 1
    assert.equal(out.keyIndex, 1) // kunci 1 yang menjawab
    assert.match(h.logs[0], /key 1\/3 -> HTTP \d{3}/) // regex: log menyebut kunci 1 dari 3
    assert.match(h.logs[0], /trying next key/) // regex: log menyebut pindah ke kunci berikutnya
  })
}

// Tabel kasus galat server.
for (const [status, extra] of [
  [500, {}], // 500 tanpa jenis
  [503, { errorType: 'service_unavailable' }], // 503 layanan tidak tersedia
] as Array<[number, Partial<NumesReply>]>) {
  // Galat server melepas model itu dan kunci berikutnya tidak dicoba, karena kunci lain tidak menolong.
  test(`run: ${status} (galat server) melepas model itu, kunci berikutnya TIDAK dicoba`, async () => {
    const h = harness([K1, K2, K3], { [K1]: { status, ...extra } })
    const out = await h.run()
    assert.equal(out.reply?.status, status) // jawaban akhir tetap galat server
    assert.deepEqual(h.used, [0]) // hanya kunci 0 dipakai
    assert.match(h.logs[0], /not caused by the key/) // regex: log menyebut bukan salah kunci
    assert.equal(h.pool.modelCoolingLeftMs('numes:test/model:free'), 0, '5xx tidak mendinginkan model')
  })
}

// Batas waktu pada kunci pertama melepas model, dan kunci kedua tidak dicoba.
test('run: batas waktu pada kunci pertama = model dilepas, kunci kedua TIDAK dicoba', async () => {
  const slow = Object.assign(new Error('timeout of 12000ms exceeded'), { code: 'ECONNABORTED' }) // galat timeout gaya axios
  const h = harness([K1, K2], { [K1]: slow })
  const out = await h.run() // jalankan
  assert.equal(out.reply, null) // tanpa jawaban
  assert.equal(out.error, slow) // galat timeout dikembalikan apa adanya
  assert.equal(out.attempts, 1) // satu percobaan saja
  assert.deepEqual(h.used, [0]) // kunci kedua tidak dipakai
  assert.match(h.logs[0], /key 1\/2 -> timeout, giving up on this model/) // regex: log menyebut menyerah pada model
  assert.doesNotMatch(h.logs.join('\n'), /trying next key/) // regex: tidak ada percobaan kunci berikutnya
})

// TimeoutError dari fetch (AbortSignal.timeout) juga melepas model dan mendinginkannya.
test('run: TimeoutError dari fetch (AbortSignal.timeout) juga melepas model dan mendinginkannya', async () => {
  const h = harness([K1, K2, K3], { [K1]: new DOMException('The operation timed out.', 'TimeoutError') }) // galat bawaan fetch saat batas waktu
  const out = await h.run()
  assert.equal(out.reply, null) // tanpa jawaban
  assert.deepEqual(h.used, [0]) // hanya kunci 0
  assert.equal(h.pool.modelCoolingLeftMs('numes:test/model:free'), NUMES_MODEL_COOLDOWN_MS) // model didinginkan 5 menit
})

// Galat sambungan (bukan batas waktu) melepas model tanpa mencoba kunci lain dan tanpa mendinginkan model.
test('run: galat sambungan (bukan batas waktu) melepas model tanpa mencoba kunci lain dan tanpa mendinginkan model', async () => {
  const reset = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) // koneksi diputus server
  const h = harness([K1, K2], { [K1]: reset })
  const out = await h.run()
  assert.equal(out.error, reset) // galat dikembalikan
  assert.deepEqual(h.used, [0]) // kunci kedua tidak dipakai
  assert.equal(h.pool.modelCoolingLeftMs('numes:test/model:free'), 0) // model tidak didinginkan
})

// Status 408 dari server berarti model lambat: dilepas dan didinginkan, kunci lain tidak dicoba.
test('run: 408 dari server = model lambat: dilepas dan didinginkan, kunci lain tidak dicoba', async () => {
  const h = harness([K1, K2], { [K1]: { status: 408, errorType: 'timeout' } })
  const out = await h.run()
  assert.equal(out.reply?.status, 408) // jawaban akhir 408
  assert.deepEqual(h.used, [0]) // hanya kunci 0
  assert.equal(h.pool.modelCoolingLeftMs('numes:test/model:free'), NUMES_MODEL_COOLDOWN_MS) // model didinginkan
  assert.match(h.logs[0], /giving up on this model/) // regex: log menyebut menyerah pada model
})

// Model yang kena batas waktu dilewati tanpa percobaan sampai pendinginannya selesai (5 menit), lalu dicoba lagi.
test('run: model yang kena batas waktu dilewati tanpa percobaan sampai pendinginannya selesai (5 menit), lalu dicoba lagi', async () => {
  const slow = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }) // galat timeout
  const h = harness([K1, K2], { [K1]: slow, [K2]: slow }) // kedua kunci lambat
  const first = await h.run() // panggilan pertama
  assert.equal(first.error, slow) // galat timeout dikembalikan
  assert.deepEqual(h.used, [0]) // hanya kunci 0
  h.used.length = 0 // kosongkan catatan kunci
  h.logs.length = 0
  h.clock.advance(60_000) // majukan jam 60 detik
  const second = await h.run() // panggilan kedua
  assert.deepEqual([second.reply, second.error, second.attempts, second.skipped], [null, null, 0, 'model_cooling']) // dilewati: tanpa jawaban, galat, atau percobaan, alasan model_cooling
  assert.deepEqual(h.used, [], 'tidak ada panggilan jaringan selama model didinginkan')
  assert.match(h.logs[0], /too slow, cooling down 240s more, skipping/) // regex: log menyebut sisa pendinginan
  // model lain di kolam yang sama tidak terpengaruh
  const other = await runWithNumesKeys(h.pool, async (_k, i) => (h.used.push(i), { status: 200 }), { label: 'numes:other/model:free', log: () => {} }) // model lain di kolam yang sama dicoba seperti biasa
  assert.equal(other.reply?.status, 200) // model lain sukses
  // sesudah 5 menit model dicoba lagi
  h.clock.advance(NUMES_MODEL_COOLDOWN_MS) // majukan jam sampai pendinginan selesai
  h.used.length = 0
  await h.run() // panggilan ketiga
  assert.equal(h.used.length, 1) // model dicoba lagi
})

// Status 429 pada semua kunci tidak mendinginkan modelnya, karena itu urusan kunci.
test('run: 429 pada semua kunci tidak mendinginkan modelnya (itu urusan kunci)', async () => {
  const h = harness([K1, K2], { [K1]: { status: 429 }, [K2]: { status: 429 } }) // kedua kunci kena batas
  await h.run()
  assert.equal(h.pool.modelCoolingLeftMs('numes:test/model:free'), 0) // model tidak didinginkan
})

// Panggilan menerima batas waktu: bawaan 12 detik, callTimeoutMs, dan limitMs (sisa anggaran pemanggil) bila lebih kecil.
test('run: attempt menerima batas waktu: bawaan 12 detik, callTimeoutMs, dan limitMs (sisa anggaran pemanggil) yang lebih kecil', async () => {
  const seen: number[] = [] // batas waktu yang diterima tiap panggilan
  const go = (extra: Record<string, unknown>) => { // pembantu: satu panggilan dengan opsi tambahan
    seen.length = 0 // kosongkan catatan
    return runWithNumesKeys(new NumesKeyPool([K1]), async (_k, _i, ms) => (seen.push(ms), { status: 200 }), { label: 'x', log: () => {}, ...extra }) // panggilan palsu merekam batas waktu
  }
  assert.equal(DEFAULT_NUMES_CALL_TIMEOUT_MS, 12_000) // batas bawaan 12 detik
  const all: number[] = []
  for (const extra of [{}, { callTimeoutMs: 7_000 }, { callTimeoutMs: 20_000, limitMs: () => 9_000 }, { limitMs: () => 30_000 }]) { // empat variasi: bawaan, callTimeoutMs, limitMs lebih kecil, limitMs lebih besar
    await go(extra)
    all.push(seen[0]) // catat batas yang diterima
  }
  assert.deepEqual(all, [12_000, 7_000, 9_000, 12_000]) // hasil: 12, 7, 9, lalu 12 detik
  // pemanggil bilang waktunya habis: tidak ada percobaan
  const none = await go({ limitMs: () => 0 }) // waktu pemanggil sudah habis
  assert.deepEqual([none.attempts, none.skipped], [0, 'budget']) // tanpa percobaan, alasan budget
})

// ───────────────────────────────────────────────────────────── NumesBudget

// NumesBudget: batas adalah yang terkecil antara 15 detik dan 40 persen anggaran total. Tanpa anggaran total hanya batas tetap.
test('NumesBudget: batas = min(15 detik, 40% anggaran total); tanpa anggaran total hanya batas tetap', () => {
  assert.equal(NUMES_MAX_TOTAL_MS, 15_000) // batas tetap 15 detik
  assert.equal(NUMES_BUDGET_SHARE, 0.4) // jatah 40 persen
  assert.equal(new NumesBudget({ totalBudgetMs: 34_000 }).limitMs, 13_600, 'Edge generate-application: 40% dari 34 detik') // 40 persen dari 34 detik
  assert.equal(new NumesBudget({ totalBudgetMs: 100_000 }).limitMs, 15_000, 'green-career-assessment: batas tetap 15 detik') // anggaran besar: batas tetap
  assert.equal(new NumesBudget({ totalBudgetMs: 10_000 }).limitMs, 4_000) // 40 persen dari 10 detik
  assert.equal(new NumesBudget({}).limitMs, 15_000) // tanpa anggaran total
  assert.equal(new NumesBudget({ totalBudgetMs: 0 }).limitMs, 0) // anggaran nol: batas nol
  assert.equal(new NumesBudget({ totalBudgetMs: 34_000, share: 0.5, maxTotalMs: 20_000 }).limitMs, 17_000) // jatah dan batas kustom
})

// NumesBudget: callTimeoutMs dipangkas ke sisa anggaran, dan menjadi 0 bila sisa terlalu sedikit untuk satu panggilan.
test('NumesBudget: callTimeoutMs dipangkas ke sisa anggaran dan 0 bila sisa terlalu sedikit untuk satu panggilan', () => {
  let t = 0 // jam palsu manual
  const b = new NumesBudget({ totalBudgetMs: 34_000, clock: () => t }) // anggaran 34 detik
  assert.equal(b.callTimeoutMs(12_000), 12_000) // sisa cukup: 12 detik penuh
  b.spend(12_000) // pakai 12 detik
  assert.equal(b.spentMs, 12_000) // terpakai 12 detik
  assert.equal(b.remainingMs, 1_600) // sisa 1,6 detik
  assert.equal(MIN_NUMES_CALL_MS, 4_000) // minimal satu panggilan 4 detik
  assert.equal(b.callTimeoutMs(12_000), 0, 'sisa 1,6 detik < 4 detik: dilewati')
  const c = new NumesBudget({ totalBudgetMs: 100_000 }) // anggaran besar
  c.spend(9_000) // pakai 9 detik
  assert.equal(c.callTimeoutMs(12_000), 6_000, 'sisa 6 detik: percobaan dipangkas ke 6 detik')
  // batas per percobaan yang lebih kecil dari ambang minimum tetap bisa dipakai
  const d = new NumesBudget({ totalBudgetMs: 100_000 }) // anggaran besar lain
  assert.equal(d.callTimeoutMs(2_000), 2_000) // batas kecil tetap bisa dipakai
  d.spend(14_000) // pakai 14 detik
  assert.equal(d.callTimeoutMs(2_000), 0, 'sisa 1 detik < 2 detik')
  d.spend(-5) // nilai negatif diabaikan
  assert.equal(d.spentMs, 14_000, 'nilai negatif diabaikan')
})

// Numes lambat di semua entri: jatah Numes habis dan entri berikutnya dilewati tanpa percobaan, jadi Gemini tidak terdesak.
test('run: Numes lambat di semua entri = jatah Numes habis, entri berikutnya dilewati tanpa percobaan (Gemini tidak terdesak)', async () => {
  const slow = Object.assign(new Error('timeout of 12000ms exceeded'), { code: 'ECONNABORTED' }) // galat timeout
  let t = 0 // jam palsu
  const budget = new NumesBudget({ totalBudgetMs: 34_000, clock: () => t }) // anggaran 34 detik dengan jam palsu
  const pool = new NumesKeyPool([K1, K2, K3]) // tiga kunci
  const used: string[] = [] // catatan percobaan
  const logs: string[] = [] // catatan log
  const call = (label: string) => // pembantu: satu model per panggilan
    runWithNumesKeys(
      pool,
      async (_key, index, timeoutMs) => { // percobaan palsu
        used.push(`${label} key${index + 1} ${timeoutMs}ms`) // catat label, kunci, dan batas waktu
        t += timeoutMs // tiap percobaan memakai seluruh batas waktunya
        throw slow // selalu timeout
      },
      { label, budget, log: (l) => logs.push(l) }
    )
  const glm = await call('numes:glm:free') // model pertama menghabiskan jatah
  assert.equal(glm.error, slow) // galat timeout
  const deepseek = await call('numes:deepseek:free') // model kedua
  assert.deepEqual(used, ['numes:glm:free key1 12000ms'], 'model kedua tidak memanggil jaringan sama sekali')
  assert.deepEqual([deepseek.reply, deepseek.error, deepseek.attempts, deepseek.skipped], [null, null, 0, 'budget']) // model kedua dilewati karena jatah habis
  assert.ok(t <= 13_600, `Numes memakai ${t} ms, lebih dari jatahnya`)
  assert.ok(34_000 - t >= 20_000, 'sisa anggaran total cukup untuk satu panggilan Gemini penuh (20 detik)')
  assert.match(logs.at(-1)!, /Numes time budget used up, skipping/) // regex: log menyebut jatah waktu habis
})

// Jatah Numes yang tersisa memangkas batas waktu percobaan, dan percobaan tambahan tidak melewati jatah.
test('run: jatah Numes yang tersisa memangkas batas waktu percobaan, dan percobaan tambahan tidak melewati jatah', async () => {
  let t = 0 // jam palsu
  const budget = new NumesBudget({ totalBudgetMs: 34_000, clock: () => t }) // anggaran 34 detik
  const pool = new NumesKeyPool([K1, K2, K3]) // tiga kunci
  const seen: number[] = [] // batas waktu yang diterima
  const out = await runWithNumesKeys(
    pool,
    async (_key, _index, timeoutMs) => {
      seen.push(timeoutMs) // catat batas waktu
      t += 6_000 // 429 setelah 6 detik, tiap kali
      return { status: 429 } // balasan 429
    },
    { label: 'x', budget, log: () => {} }
  )
  // 13,6 detik: percobaan 1 (12 detik, memakai 6), percobaan 2 (7,6 detik, memakai 6), sisa 1,6 detik < 4 detik: berhenti
  assert.deepEqual(seen, [12_000, 7_600]) // percobaan pertama 12 detik, kedua 7,6 detik
  assert.equal(out.reply?.status, 429) // jawaban akhir 429
  assert.equal(out.attempts, 2) // dua percobaan
})

// Server tidak terjangkau: berhenti di kunci pertama, karena kunci lain gagal sama.
test('run: server tidak terjangkau = berhenti di kunci pertama (kunci lain gagal sama)', async () => {
  const down = Object.assign(new Error('getaddrinfo ENOTFOUND api.numes.ai'), { code: 'ENOTFOUND' }) // galat DNS
  const h = harness([K1, K2], { [K1]: down }) // kunci pertama tidak terjangkau
  const out = await h.run()
  assert.equal(out.error, down) // galat dikembalikan
  assert.deepEqual(h.used, [0]) // hanya kunci 0
})

// Semua kunci gagal: jawaban gagal terakhir dikembalikan agar pemanggil pindah ke model berikutnya.
test('run: semua kunci gagal mengembalikan jawaban gagal terakhir, supaya pemanggil pindah ke model berikutnya', async () => {
  const h = harness([K1, K2, K3], { [K1]: { status: 429 }, [K2]: { status: 402 }, [K3]: { status: 503 } }) // tiga kunci gagal dengan status berbeda
  const out = await h.run()
  assert.equal(out.reply?.status, 503) // jawaban gagal terakhir
  assert.equal(out.error, null) // tanpa galat jaringan
  assert.equal(out.attempts, 3) // tiga percobaan
  assert.deepEqual(h.used, [0, 1, 2]) // semua kunci dicoba berurutan
})

// Status 400 atau blokir isi tidak berganti kunci dan tidak mendinginkan kunci.
test('run: 400 atau blokir isi tidak berganti kunci dan tidak mendinginkan kunci', async () => {
  const h = harness([K1, K2], { [K1]: { status: 403, errorType: 'input_blocked' } }) // isi diblokir kebijakan
  const out = await h.run()
  assert.equal(out.reply?.status, 403) // jawaban akhir 403
  assert.deepEqual(h.used, [0]) // hanya kunci 0
  assert.equal(h.pool.isCooling(0), false) // kunci tidak didinginkan
  assert.match(h.logs[0], /not caused by the key/) // regex: log menyebut bukan salah kunci
  const bad = harness([K1, K2], { [K1]: { status: 400, errorType: 'invalid_request' } }) // permintaan salah
  assert.equal((await bad.run()).reply?.status, 400)
  assert.deepEqual(bad.used, [0])
})

// Status 429 mendinginkan kunci 60 detik. Panggilan berikutnya melewatinya, lalu kunci kembali.
test('run: 429 mendinginkan kunci 60 detik; panggilan berikutnya melewatinya, lalu kunci kembali', async () => {
  const h = harness([K1, K2, K3], { [K1]: { status: 429 }, [K2]: { status: 429 } }) // dua kunci pertama kena batas
  await h.run() // K1 429, K2 429, K3 ok
  assert.deepEqual(h.used, [0, 1, 2]) // kunci 0 dan 1 gagal, kunci 2 menjawab
  assert.equal(h.pool.isCooling(0), true) // kunci 0 dingin
  assert.equal(h.pool.isCooling(1), true) // kunci 1 dingin
  h.used.length = 0 // kosongkan catatan
  await h.run() // panggilan kedua
  assert.deepEqual(h.used, [2], 'K1 dan K2 dilewati selama pendinginan')
  h.clock.advance(NUMES_COOLDOWN_RATE_MS + 1) // majukan jam melewati masa dingin
  h.used.length = 0
  await h.run() // panggilan ketiga
  assert.equal(h.used[0], 0, 'K1 dicoba lagi setelah masa dingin berakhir')
})

// Status 402 mendinginkan 60 detik, dan 401 mendinginkan lebih lama karena kunci kemungkinan dicabut.
test('run: 402 mendinginkan 60 detik, 401 mendinginkan lebih lama (kunci dicabut)', async () => {
  const h = harness([K1, K2, K3], { [K1]: { status: 402 }, [K2]: { status: 401 } }) // kunci 0 kehabisan kredit, kunci 1 tidak sah
  await h.run()
  assert.equal(h.pool.coolingLeftMs(0), NUMES_COOLDOWN_RATE_MS) // masa dingin sedang
  assert.equal(h.pool.coolingLeftMs(1), NUMES_COOLDOWN_AUTH_MS) // masa dingin lama
})

// Retry-After dipakai sebagai lama pendinginan.
test('run: Retry-After dipakai sebagai lama pendinginan', async () => {
  const h = harness([K1, K2], { [K1]: { status: 429, retryAfter: '12' } }) // kunci 0 minta tunggu 12 detik
  await h.run()
  assert.equal(h.pool.coolingLeftMs(0), 12_000) // masa dingin 12 detik
})

// Tanpa kunci atau bila semua kunci dingin, tidak ada panggilan: hasil kosong dan log jelas.
test('run: tanpa kunci atau semua kunci dingin = tidak ada panggilan, hasil kosong dan log jelas', async () => {
  const none = harness([], {}) // tanpa kunci sama sekali
  const out = await none.run()
  assert.deepEqual([out.reply, out.error, out.keyIndex, out.attempts], [null, null, null, 0]) // semua kosong dan percobaan nol
  assert.deepEqual(none.used, []) // tidak ada panggilan
  assert.match(none.logs[0], /no Numes key configured/) // regex: log menyebut tidak ada kunci
  const cold = harness([K1, K2], {}) // dua kunci
  cold.pool.cool(0, 5000) // dinginkan kunci 0
  cold.pool.cool(1, 5000) // dinginkan kunci 1
  await cold.run()
  assert.deepEqual(cold.used, []) // tidak ada panggilan
  assert.match(cold.logs[0], /cooling down/) // regex: log menyebut pendinginan
})

// canContinue=false menghentikan percobaan tambahan karena anggaran waktu habis.
test('run: canContinue=false menghentikan percobaan tambahan (anggaran waktu habis)', async () => {
  const h = harness([K1, K2, K3], { [K1]: { status: 429 } }) // kunci 0 kena batas
  let budget = true // saklar anggaran waktu
  const out = await runWithNumesKeys( // jalankan dengan percobaan palsu
    h.pool,
    async (key, index) => {
      h.used.push(index) // catat kunci yang dipakai
      budget = false // waktu habis sesudah percobaan pertama
      return { status: 429 } // kembalikan 429
    },
    { label: 'x', log: () => {}, canContinue: () => budget }
  )
  assert.equal(out.reply?.status, 429) // jawaban akhir 429
  assert.deepEqual(h.used, [0]) // hanya satu percobaan
})

// Log hanya memuat nomor kunci, tidak pernah nilainya.
test('run: log hanya memuat nomor kunci, tidak pernah nilainya', async () => {
  const h = harness([K1, K2, K3], { // tiga kunci gagal dengan cara berbeda
    [K1]: { status: 429, retryAfter: '3' },
    [K2]: { status: 401 },
    [K3]: Object.assign(new Error(`socket hang up (Bearer ${K3})`), { code: 'ECONNRESET' }), // pesan galat sengaja memuat nilai kunci
  })
  await h.run()
  assert.ok(h.logs.length >= 3) // minimal tiga baris log
  const all = h.logs.join('\n') // gabungkan semua log
  for (const key of [K1, K2, K3]) assert.ok(!all.includes(key), `log memuat nilai kunci: ${all}`)
  assert.match(all, /key 1\/3/) // regex: nomor kunci 1
  assert.match(all, /key 2\/3/) // regex: nomor kunci 2
  assert.match(all, /key 3\/3/) // regex: nomor kunci 3
})
