// Menguji kartu Kunci API Sendiri: src/components/LlmKeysCard.tsx, src/lib/llmKeys.ts, src/mocks/llmKeysMock.ts, routes/settings.tsx,
// dan services/automationApi.ts. Jenis: pembaca teks (readFileSync + regex) untuk menjaga kunci tidak bocor, ditambah unit untuk fungsi murni llmKeys.
// Padanan Laravel: PHPUnit yang memeriksa isi file Blade (assertStringContainsString) dan kelas layanan kunci API terenkripsi.
import { test } from "node:test";  // tes dari node:test
import assert from "node:assert/strict";  // assert mode strict
import { readFileSync } from "node:fs";  // pembaca file sumber
import { ApiError } from "../src/lib/apiErrors.ts";  // kelas galat HTTP dari klien API
import {  // daftar yang diimpor dari modul kunci LLM
  LLM_KEYS_UNAVAILABLE_TEXT,  // teks fitur belum tersedia
  LLM_KEYS_UNAVAILABLE_TITLE,  // judul fitur belum tersedia
  LLM_PROVIDER_IDS,  // daftar id penyedia
  byokUnavailable,  // penentu fitur belum tersedia
  isByokUnavailableError,  // pendeteksi galat fitur belum tersedia
  parseLlmKeysResponse,  // pengurai respons daftar kunci
} from "../src/lib/llmKeys.ts";  // sumber modul

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // baca file relatif terhadap tes ini
const card = read("../src/components/LlmKeysCard.tsx");  // teks sumber komponen kartu
const lib = read("../src/lib/llmKeys.ts");  // teks sumber modul kunci LLM
const mock = read("../src/mocks/llmKeysMock.ts");  // teks sumber data contoh mode demo
const settings = read("../src/routes/settings.tsx");  // teks sumber halaman Pengaturan
const api = read("../src/services/automationApi.ts");  // teks sumber klien API otomasi

/** Bagian automationApi.ts yang menangani kunci LLM (dari penanda sampai akhir berkas). */
const apiKeysBlock = api.slice(api.indexOf("// Kunci API LLM milik pengguna (BYOK)"));  // potongan klien API yang khusus kunci LLM
/** Isi fungsi submit di komponen (dari "async function submit" sampai fungsi berikutnya). */
const submit = card.slice(card.indexOf("async function submit"), card.indexOf("async function retest"));  // potongan fungsi submit di komponen

// Kolom kunci memakai type password dan menolak isi otomatis pengelola sandi.
test("kolom kunci: type=password, autoComplete=new-password (peramban mengabaikan off pada password), spellCheck mati, pengelola kata sandi diminta tidak ikut", () => {
  assert.match(card, /type="password"\s*autoComplete="new-password"/);  // kolom sandi tanpa isi otomatis
  assert.match(card, /spellCheck=\{false\}/);  // tanpa pemeriksa ejaan
  assert.match(card, /autoCapitalize="none"/);  // tanpa huruf kapital otomatis
  assert.match(card, /data-1p-ignore/);  // tanda abaikan untuk 1Password
  assert.match(card, /data-lpignore/);  // tanda abaikan untuk LastPass
  // tepat satu kolom rahasia; selain itu hanya kolom model (teks biasa) dan kotak centang persetujuan
  assert.equal((card.match(/type="password"/g) ?? []).length, 1);  // tepat satu kolom rahasia
  assert.equal((card.match(/type="text"/g) ?? []).length, 1);  // satu kolom teks untuk model
  assert.equal((card.match(/type="checkbox"/g) ?? []).length, 1);  // satu kotak centang persetujuan
  assert.equal((card.match(/<input\b/g) ?? []).length, 3);  // total tiga input
});

// Kolom, label, dan tombol punya tinggi sentuh 44px.
test("kolom, label, dan tombol punya tinggi sentuh 44px", () => {
  assert.match(card, /<label htmlFor=\{inputId\}/);  // label kolom kunci terhubung
  assert.match(card, /<label htmlFor=\{modelId\}/);  // label kolom model terhubung
  assert.match(card, /className=\{`\$\{INPUT_CLASS\} min-h-11`\}/);  // kolom memakai kelas tinggi minimum
  for (const name of ["PRIMARY_BUTTON", "SECONDARY_BUTTON", "DANGER_BUTTON"]) {  // tiga kelas tombol
    const m = card.match(new RegExp(`const ${name} =\\s*"([^"]+)"`));  // ambil kelas tombol dari sumber
    assert.ok(m, name);  // kelas tombol ditemukan
    assert.match(m[1], /min-h-11/, name);  // kelas memuat tinggi minimum
  }
  assert.match(card, /<label htmlFor=\{`\$\{uid\}-consent`\} className="mt-3 flex min-h-11/, "seluruh baris persetujuan bisa disentuh");  // label persetujuan terhubung
  assert.doesNotMatch(card, /text-\[(8|9|10|11)px\]/);  // tidak ada huruf lebih kecil dari 12 px
});

// Kartu tidak memakai penyimpanan browser, console, cookie, alamat, toast, atau clipboard.
test("kartu tidak memakai penyimpanan browser, console, cookie, alamat halaman, atau toast", () => {
  for (const [name, src] of [["LlmKeysCard.tsx", card], ["llmKeys.ts", lib], ["llmKeysMock.ts", mock], ["blok API kunci", apiKeysBlock]] as const) {  // dua sumber yang diperiksa
    assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB/, name);  // tidak ada localStorage atau sejenisnya
    assert.doesNotMatch(src, /\bconsole\.(log|info|warn|error|debug|trace|table|dir)\b/, name);  // tidak ada console
    assert.doesNotMatch(src, /document\.cookie/, name);  // tidak ada cookie
    assert.doesNotMatch(src, /location\.(search|hash|href)|history\.(push|replace)State|navigate\(/, name);  // tidak ada alamat atau riwayat
    assert.doesNotMatch(src, /toast/i, name);  // tidak ada toast
    assert.doesNotMatch(src, /navigator\.clipboard/, name);  // tidak ada clipboard
  }
});

// Kolom kunci dikosongkan sebelum pemeriksaan dan permintaan, hanya satu tempat.
test("kolom kunci dikosongkan segera sesudah tombol ditekan, sebelum permintaan, apa pun hasilnya", () => {
  const clear = submit.indexOf('setValue("")');  // posisi pengosongan kolom
  const precheck = submit.indexOf("precheckLlmKey(");  // posisi pemeriksaan awal
  const request = submit.indexOf("automationApi.saveLlmKey(");  // posisi permintaan simpan
  assert.ok(clear > 0 && precheck > 0 && request > 0, "ketiganya ada");  // ketiganya ada
  assert.ok(clear < precheck, "dikosongkan sebelum pemeriksaan bentuk, jadi juga saat pemeriksaan gagal");  // kosongkan sebelum pemeriksaan
  assert.ok(clear < request, "dikosongkan sebelum permintaan dikirim, jadi juga saat permintaan gagal");  // kosongkan sebelum permintaan
  assert.equal((submit.match(/setValue\(/g) ?? []).length, 1, "satu-satunya setValue di submit adalah pengosongan");  // hanya satu pemanggilan setValue di submit
  // Tidak ada jalur yang mengisi kolom lagi dengan kunci yang baru dikirim.
  assert.doesNotMatch(card, /setValue\((typed|check|saved)/);  // tidak ada jalur yang mengisi kolom lagi dengan kunci
});

// Kunci tidak pernah ditampilkan sebagai teks.
test("kunci tidak pernah ditampilkan sebagai teks: tidak di pesan, tidak di JSX, tidak di atribut selain value kolom", () => {
  assert.doesNotMatch(card, /\{typed\}|\{check\.key\}/);  // tidak ada tampilan nilai ketikan
  assert.doesNotMatch(card, /text:\s*[^,}]*\b(typed|check\.key|value)\b/, "teks pemberitahuan tidak memuat kunci");  // tidak ada kunci di pesan
  assert.doesNotMatch(card, /title=\{(typed|value|check)/);  // tidak ada kunci di atribut title
  assert.match(card, /value=\{value\}/, "isi kolom hanya lewat atribut value dari kolom kunci");  // isi kolom hanya lewat atribut value
  // yang ditampilkan dari kunci tersimpan hanya hasil maskLast4
  assert.match(card, /maskLast4\(row\.last4\)/);  // kunci tersimpan hanya ditampilkan 4 karakter terakhir bertopeng
});

// Persetujuan: kotak centang kosong bawaannya dan tidak ada jalur yang mencentang sendiri.
test("persetujuan: kotak centang kosong bawaannya, dan tidak ada jalur yang mencentangnya selain pengguna", () => {
  assert.match(card, /const \[consent, setConsent\] = useState\(false\)/);  // keadaan awal persetujuan
  assert.match(card, /type="checkbox"\s+checked=\{consent\}/);  // kotak centang terhubung ke keadaan
  assert.match(card, /onChange=\{\(e\) => setConsent\(e\.target\.checked\)\}/);  // perubahan mengikuti centang pengguna
  assert.doesNotMatch(card, /defaultChecked|useState\(true\)|setConsent\(true\)|checked=\{true\}|checked\s*$/m);  // tidak ada nilai awal tercentang
  // satu-satunya yang mengubah persetujuan: centang pengguna dan pengosongan sesudah kirim
  const setters = card.match(/setConsent\([^)]*\)/g) ?? [];  // semua pemanggil setConsent
  assert.deepEqual([...setters].sort(), ["setConsent(e.target.checked)", "setConsent(false)"].sort());  // hanya dari centang pengguna dan reset
});

// Tombol Simpan mati sampai dicentang, dan kirim lewat Enter tidak melewati gerbang.
test("persetujuan: tombol Simpan mati sampai dicentang, dan kirim juga ditahan di submit", () => {
  assert.match(card, /const canSave = canSaveLlmKey\(\{ usable, consent, key: value, requiresModel, model \}\);/);  // gerbang simpan dari fungsi murni
  assert.match(card, /disabled=\{working \|\| !canSave\}/);  // tombol mati bila sedang bekerja atau belum boleh simpan
  // submit (Enter di kolom) tidak boleh melewati gerbang yang sama dengan tombol
  const guard = submit.indexOf("if (working || !canSave) return;");  // posisi pemeriksaan gerbang di submit
  assert.ok(guard > 0, "submit memeriksa canSave");  // submit memeriksa gerbang
  assert.ok(guard < submit.indexOf('setValue("")'), "gerbang sebelum apa pun dilakukan");  // gerbang sebelum pengosongan kolom
  assert.ok(guard < submit.indexOf("automationApi.saveLlmKey("), "gerbang sebelum permintaan");  // gerbang sebelum permintaan
  // satu-satunya penentu tombol dan submit adalah canSave (tidak ada syarat lain yang bisa menyimpang)
  assert.equal((card.match(/canSaveLlmKey\(/g) ?? []).length, 1);  // satu penentu gerbang saja
});

// Persetujuan berlaku untuk satu penyimpanan: direset sebelum pemeriksaan dan permintaan.
test("persetujuan berlaku untuk satu penyimpanan: dikosongkan lagi sebelum permintaan, apa pun hasilnya", () => {
  const reset = submit.indexOf("setConsent(false)");  // posisi reset persetujuan
  assert.ok(reset > 0, "persetujuan di-reset di submit");  // reset ada di submit
  assert.ok(reset < submit.indexOf("precheckLlmKey("), "reset sebelum pemeriksaan, jadi juga saat pemeriksaan gagal");  // reset sebelum pemeriksaan awal
  assert.ok(reset < submit.indexOf("automationApi.saveLlmKey("), "reset sebelum permintaan, jadi juga saat permintaan gagal");  // reset sebelum permintaan
  assert.equal((submit.match(/setConsent\(/g) ?? []).length, 1);  // hanya satu reset di submit
});

// Teks persetujuan menyebut penyedia pilihan dan permintaan membawa persetujuan.
test("persetujuan: teks menyebut penyedia pilihan, dan permintaan membawa consent: true", () => {
  assert.match(card, /<span>\{llmConsentText\(info\.label\)\}<\/span>/);  // teks persetujuan memakai label penyedia
  assert.match(lib, /Data CV dan profilku akan dikirim ke \$\{label\} \(bisa di luar negeri\)/);  // teks menyebut data CV dan profil dikirim ke penyedia
  assert.match(lib, /tagihan dari \$\{label\} kutanggung sendiri/);  // teks menyebut tagihan ditanggung pengguna
  assert.match(submit, /automationApi\.saveLlmKey\(provider, check\.key, \{ consent: true, model: modelCheck\.model \}\)/);  // permintaan simpan membawa persetujuan
  assert.match(apiKeysBlock, /options: \{ consent: true; model\?: string \| null \}/, "tipe memaksa consent: true");  // tipe opsi memuat persetujuan benar
  assert.match(apiKeysBlock, /JSON\.stringify\(\{ apiKey, consent: options\.consent, model \}\)/);  // badan permintaan memuat persetujuan
  assert.doesNotMatch(card, /consent:\s*(false|consent)/);  // persetujuan tidak dikirim bernilai palsu
});

// Model: kolom teks dibatasi 100 karakter dan diperiksa sebelum permintaan.
test("model: kolom teks dibatasi 100 karakter, diperiksa sebelum kirim, dan hanya ikut lewat PUT", () => {
  assert.match(card, /maxLength=\{MODEL_MAX_LENGTH\}/);  // panjang maksimum kolom model
  assert.match(card, /precheckLlmModel\(model, \{ required: requiresModel \}\)/);  // pemeriksaan model sebelum simpan
  assert.match(apiKeysBlock, /const model = options\.model \|\| undefined/);  // model dari opsi atau bawaan
  // model tidak masuk alamat
  assert.doesNotMatch(apiKeysBlock, /\?model=|\$\{model\}/);  // model tidak masuk alamat
});

// Model wajib: label, petunjuk, aria-required, dan gerbang mengikuti penyedia.
test("model wajib: label, petunjuk, aria-required, dan gerbang Simpan mengikuti requiresModel di registri", () => {
  assert.match(card, /const requiresModel = info\.requiresModel === true;/);  // penyedia menentukan model wajib
  assert.match(card, /\{llmModelLabel\(requiresModel\)\}/);  // label model dari fungsi
  assert.doesNotMatch(card, /Model \(opsional\)|Model \(wajib\)/, "teks label hanya dari llmModelLabel");  // tidak ada label opsional atau wajib tetap
  assert.match(card, /aria-required=\{requiresModel\}/);  // aria-required mengikuti penyedia
  assert.match(card, /\{requiresModel \? LLM_MODEL_REQUIRED_HINT : LLM_MODEL_HINT\}/);  // petunjuk model wajib bersyarat
  // gerbang Simpan memakai model dan requiresModel; submit juga memeriksa ulang dengan required
  assert.match(card, /canSaveLlmKey\(\{ usable, consent, key: value, requiresModel, model \}\)/);  // gerbang simpan memakai model dan status wajib
  assert.match(submit, /precheckLlmModel\(model, \{ required: requiresModel \}\)/);  // submit memeriksa model dulu
  // komponen tidak menyebut penyedia tertentu: wajib atau tidak hanya dari registri
  assert.doesNotMatch(card, /needsModel/);  // komponen tidak menyebut penyedia tertentu
  assert.match(lib, /requiresModel\?: boolean/);  // modul memuat penanda model wajib
  assert.match(lib, /case "model_required":/);  // modul memuat kode galat model wajib
});

// Alamat tujuan tidak pernah input pengguna.
test("alamat tujuan tidak pernah input pengguna: UI tidak membaca baseUrl atau alamat uji dari registri", () => {
  for (const [name, src] of [["LlmKeysCard.tsx", card], ["blok API kunci", apiKeysBlock], ["llmKeysMock.ts", mock]] as const) {  // dua sumber yang diperiksa
    assert.doesNotMatch(src, /baseUrl|validate\.url|\.validate\b/, name);  // tidak ada alamat dasar atau validasi alamat
    assert.doesNotMatch(src, /fetch\(/, `${name}: tidak memanggil penyedia langsung dari browser`);  // tidak ada fetch langsung
  }
  assert.doesNotMatch(card, /type="url"|name="baseUrl"|placeholder="https?:/i);  // tidak ada kolom alamat
});

// Daftar penyedia hanya dari registri.
test("daftar penyedia hanya dari registri: komponen, API, mock, dan settings tidak menulis id penyedia", () => {
  for (const [name, src] of [["LlmKeysCard.tsx", card], ["blok API kunci", apiKeysBlock], ["llmKeysMock.ts", mock], ["settings.tsx", settings]] as const) {  // tiga sumber yang diperiksa
    for (const id of LLM_PROVIDER_IDS) {  // tiap id penyedia
      assert.doesNotMatch(src, new RegExp(`["'\`]${id}["'\`]`), `${name} menulis id ${id}`);  // id penyedia tidak ditulis keras
    }
  }
  assert.match(card, /visibleProviders\(data\.providers\)/);  // komponen memakai daftar penyedia yang terlihat
  assert.match(mock, /\[\.\.\.LLM_PROVIDER_IDS\]/);  // mock memakai daftar id dari registri
});

// Penyedia yang belum diperiksa tampil mati dengan lencana Segera.
test("penyedia yang belum diperiksa tampil mati: lencana Segera hadir, tanpa kolom kunci, centang, atau simpan", () => {
  assert.match(card, /const usable = enabled && info\.verified/);  // penyedia dapat dipakai bila fitur aktif dan terverifikasi
  assert.match(card, /info\.verified \|\| row \? <StatusBadge view=\{view\} \/> : <SoonBadge \/>/);  // lencana status mengikuti keadaan
  assert.match(card, /LLM_PROVIDER_SOON_LABEL/);  // label Segera
  assert.match(card, /LLM_PROVIDER_SOON_TEXT/);  // teks Segera
  assert.match(card, /const showForm = info\.verified \|\| row !== null/);  // formulir tampil bila terverifikasi atau sudah ada baris
  // kolom kunci, model, centang, dan tombol simpan semuanya di dalam cabang info.verified
  const form = card.slice(card.indexOf("{showForm && ("));  // potongan formulir
  const verifiedBlock = form.indexOf("{info.verified && (");  // posisi blok terverifikasi
  assert.ok(verifiedBlock > 0);  // blok ada
  for (const marker of ['type="password"', 'type="checkbox"', 'type="text"', "Simpan dan uji"]) {  // penanda yang harus di dalam blok
    assert.ok(form.indexOf(marker) > verifiedBlock, `${marker} hanya untuk penyedia verified`);  // penanda berada di dalam blok terverifikasi
  }
  // membukanya hanya perubahan data di registri
  assert.match(lib, /`verified: false` = penyedia belum diperiksa/);  // registri menjelaskan arti verified false
  assert.match(lib, /tanpa mengubah komponen/);  // registri menjelaskan tanpa ubah komponen
  assert.match(lib, /Urutan tampil: OpenAI dan Anthropic dulu/);  // registri menjelaskan urutan tampil
});

// Kunci dikirim hanya lewat badan PUT.
test("kunci dikirim hanya lewat badan PUT: tidak di alamat, tidak di kepala, tidak di GET", () => {
  const save = apiKeysBlock.slice(apiKeysBlock.indexOf("async saveLlmKey"), apiKeysBlock.indexOf("async testLlmKey"));  // potongan fungsi simpan
  assert.match(save, /method: 'PUT'/);  // metode PUT
  assert.match(save, /\/api\/llm-keys\/\$\{encodeURIComponent\(provider\)\}`/);  // alamat memakai id penyedia yang di-encode
  assert.doesNotMatch(save, /\?apiKey|\$\{apiKey\}|headers:\s*\{[^}]*apiKey/);  // tidak ada kunci di alamat atau header
  // satu-satunya tempat apiKey masuk ke permintaan
  assert.equal((apiKeysBlock.match(/JSON\.stringify\(\{ apiKey,/g) ?? []).length, 1);  // satu tempat kunci masuk permintaan
  const listStart = apiKeysBlock.indexOf("async getLlmKeys");  // awal fungsi daftar
  const list = apiKeysBlock.slice(listStart, apiKeysBlock.indexOf("  /**", listStart)); // sampai komentar fungsi berikutnya
  assert.match(list, /\/api\/llm-keys`/);  // daftar memanggil rute daftar
  assert.doesNotMatch(list, /apiKey/);  // daftar tidak memuat kunci
});

// API: daftar, simpan, uji, hapus ke rute kontrak dengan fungsi contoh.
test("API: daftar, simpan, uji, hapus ke rute kontrak, dengan fallback mode demo", () => {
  assert.match(apiKeysBlock, /async getLlmKeys\(\)/);  // fungsi daftar
  assert.match(apiKeysBlock, /async saveLlmKey\(/);  // fungsi simpan
  assert.match(apiKeysBlock, /async testLlmKey\(provider: LlmProvider\)/);  // fungsi uji
  assert.match(apiKeysBlock, /async deleteLlmKey\(provider: LlmProvider\)/);  // fungsi hapus
  assert.match(apiKeysBlock, /\/api\/llm-keys\/\$\{encodeURIComponent\(provider\)\}\/test`/);  // rute per penyedia
  assert.match(apiKeysBlock, /method: 'DELETE'/);  // metode DELETE
  assert.match(apiKeysBlock, /method: 'POST'[^\n]*body: '\{\}'/);  // metode POST dengan badan kosong
  // semua lewat apiFetch dengan fungsi contoh, sehingga di luar mode demo galat dilempar dan tidak diganti data palsu
  assert.equal((apiKeysBlock.match(/apiFetch<unknown>\(/g) ?? []).length, 4);  // semua lewat apiFetch
  assert.match(api, /from '@\/mocks\/llmKeysMock'/);  // mode demo memakai mock
  // mode demo juga menolak penyedia yang belum diperiksa, seperti server (400 provider_unverified)
  assert.match(apiKeysBlock, /if \(!info\.verified\) throw new ApiError\(400, JSON\.stringify\(\{ code: 'provider_unverified' \}\)\)/);  // mode demo menolak penyedia belum diperiksa
  assert.match(apiKeysBlock, /if \(info\.requiresModel && !model\) throw new ApiError\(400, JSON\.stringify\(\{ code: 'model_required' \}\)\)/);  // mode demo menolak model wajib yang kosong
  // galat dari server dilempar apa adanya ke komponen; tidak ditelan
  assert.doesNotMatch(apiKeysBlock, /catch\s*\{|catch \(/);  // galat dari server tidak ditangkap
});

// Mock tidak menyimpan kunci utuh.
test("mock tidak menyimpan kunci utuh", () => {
  assert.match(mock, /last4: apiKey\.trim\(\)\.slice\(-4\)/);  // mock hanya menyimpan 4 karakter terakhir
  assert.doesNotMatch(mock, /key:\s*apiKey/);  // mock tidak menyimpan kunci
  assert.match(api, /let mockLlmKeyRows: LlmKeyRow\[\] = \[\]/);  // baris mock berada di keadaan modul
});

// Tiga tombol per penyedia dengan teks yang diminta, dan hapus butuh konfirmasi.
test("tiga tombol per penyedia dengan teks yang diminta, dan hapus meminta konfirmasi", () => {
  assert.match(card, /Simpan dan uji/);  // teks Simpan dan uji
  assert.match(card, /Uji ulang/);  // teks Uji ulang
  assert.match(card, /Hapus/);  // teks Hapus
  assert.match(card, /Ya, hapus/);  // teks konfirmasi Ya hapus
  assert.match(card, /Batal/);  // teks Batal
  // tombol Hapus di baris hanya membuka konfirmasi; penghapusan hanya dari tombol "Ya, hapus"
  assert.equal((card.match(/automationApi\.deleteLlmKey\(/g) ?? []).length, 1);  // penghapusan hanya dipanggil dari konfirmasi
  assert.match(card, /onClick=\{remove\}[^>]*>\s*\{busy === "delete"/);  // tombol konfirmasi memakai fungsi hapus
  assert.doesNotMatch(card, /onClick=\{\(\) => remove\(/);  // tombol di baris tidak langsung menghapus
});

// Status dan tanggal: label status, 4 karakter terakhir bertopeng, tanggal periksa, dan model.
test("status dan tanggal: label status, 4 karakter terakhir bertopeng, tanggal diperiksa terakhir, model", () => {
  assert.match(card, /LLM_KEY_STATUS_LABEL\[view\]/);  // label status dari tampilan
  assert.match(card, /maskLast4\(row\.last4\)/);  // topeng 4 karakter terakhir
  assert.match(card, /formatKeyDate\(row\.lastValidatedAt\)/);  // tanggal terakhir diperiksa
  assert.match(card, /terakhir diperiksa/);  // teks terakhir diperiksa
  assert.match(card, /row\.model && /);  // model tampil bila ada
  // status tidak hanya warna: ikon dan teks
  assert.match(card, /<Icon className="h-3\.5 w-3\.5" aria-hidden="true" \/> \{LLM_KEY_STATUS_LABEL\[view\]\}/);  // status memakai ikon dan teks
});

// Fitur mati: pemberitahuan tampil, kolom dan simpan dimatikan, hapus tetap bisa.
test("fitur mati: pemberitahuan tampil, kolom dan simpan dimatikan, tetapi Hapus tetap bisa", () => {
  assert.match(card, /!enabled && \(/);  // cabang fitur mati
  assert.match(card, /LLM_KEYS_DISABLED_TEXT/);  // teks fitur mati
  assert.match(card, /LLM_KEYS_DISABLED_DELETE_TEXT/);  // teks fitur mati untuk hapus
  assert.match(card, /disabled=\{working \|\| !usable\}/, "kolom dan centang mati bila fitur mati atau penyedia belum diperiksa");  // kolom mati bila fitur tidak dapat dipakai
  const retest = card.slice(card.indexOf("async function retest"), card.indexOf("async function remove"));  // potongan fungsi uji ulang
  assert.match(retest, /!usable/, "uji ulang butuh fitur aktif");  // uji ulang butuh fitur aktif
  const remove = card.slice(card.indexOf("async function remove"), card.indexOf("return (\n    <li"));  // potongan fungsi hapus
  assert.doesNotMatch(remove, /enabled|usable/, "hapus tidak bergantung pada fitur aktif");  // hapus tidak bergantung fitur aktif
  assert.match(card, /onClick=\{\(\) => \{ setConfirming\(true\); setNotice\(null\); \}\}\s*disabled=\{working\}/);  // tombol hapus membuka konfirmasi
});

// Catatan kuota, enkripsi, dan 4 karakter terakhir tampil di kartu.
test("catatan kuota, enkripsi, dan 4 karakter terakhir tampil di kartu", () => {
  assert.match(card, /LLM_KEYS_STORAGE_NOTE/);  // catatan penyimpanan
  assert.match(card, /LLM_KEYS_QUOTA_NOTE/);  // catatan kuota
  assert.match(lib, /terenkripsi/);  // modul menyebut terenkripsi
  assert.match(lib, /tidak dihitung ke kuota draf bulanan, tetapi tetap dibatasi laju/);  // modul menyebut kunci sendiri tidak dihitung ke kuota
  assert.match(lib, /hanya 4 karakter terakhir yang ditampilkan/);  // modul menyebut hanya 4 karakter terakhir tampil
});

// Pesan galat dari kode backend, bukan teks mentah.
test("pesan galat dari kode backend, bukan teks mentah; pemberitahuan dibacakan pembaca layar", () => {
  assert.match(card, /describeLlmKeyApiError\(err\)/);  // galat diterjemahkan dari kode
  assert.doesNotMatch(card, /err\.message|\(err as/);  // tidak menampilkan pesan mentah
  assert.match(card, /role=\{notice\.tone === "error" \? "alert" : "status"\}/);  // pemberitahuan galat memakai role alert
  assert.match(card, /describeTestResult\(res\.result\)/);  // hasil uji diterjemahkan
  assert.match(lib, /case "provider_unverified":/);  // kode penyedia belum diperiksa
  assert.match(lib, /case "consent_required":/);  // kode persetujuan diperlukan
});

// Tautan ke halaman pembuat kunci terbuka di tab baru tanpa jendela asal.
test("tautan ke halaman pembuat kunci terbuka di tab baru tanpa referrer opener, dan hanya bila alamatnya ada", () => {
  assert.match(card, /href=\{info\.keyUrl\}/);  // tautan dari data penyedia
  assert.match(card, /\{info\.keyUrl && \(/);  // tautan hanya bila ada alamatnya
  assert.match(card, /target="_blank"/);  // terbuka di tab baru
  assert.match(card, /rel="noopener noreferrer"/);  // tanpa referrer atau opener
  assert.match(card, /\(buka di tab baru\)/);  // teks petunjuk tab baru
});

// Daftar kunci diperbarui dengan pembaruan fungsional dan memuat ulang bila gagal.
test("daftar kunci diperbarui dengan pembaruan fungsional dan memuat ulang bila gagal", () => {
  assert.match(card, /setData\(\(d\) => \(d \? \{ \.\.\.d, keys: update\(d\.keys\) \} : d\)\)/);  // pembaruan keadaan fungsional
  assert.match(card, /automationApi\s*\.getLlmKeys\(\)/);  // pemuatan daftar dari API
  assert.match(card, /Coba lagi/);  // tombol coba lagi
  assert.match(card, /Memuat kunci\.\.\./);  // teks memuat
});

// Pengaturan menampilkan kartu Kunci API Sendiri dengan LlmKeysCard.
test("settings.tsx menampilkan kartu Kunci API Sendiri dengan LlmKeysCard", () => {
  assert.match(settings, /import LlmKeysCard from "@\/components\/LlmKeysCard";/);  // kartu diimpor
  assert.match(settings, /title="Kunci API Sendiri"/);  // judul kartu
  assert.doesNotMatch(settings, /BYOK/);  // tidak memakai istilah teknis BYOK
  const at = settings.indexOf('title="Kunci API Sendiri"');  // posisi judul
  const close = settings.indexOf("</Card>", at);  // posisi penutup kartu
  assert.ok(at > 0 && close > at);  // keduanya ditemukan
  assert.match(settings.slice(at, close), /<LlmKeysCard \/>/);  // komponen berada di dalam kartu
  assert.match(settings, /KeyRound/);  // ikon KeyRound dipakai
});

// Fitur mati tanpa kunci tersimpan menampilkan keadaan belum tersedia.
test("fitur mati tanpa kunci tersimpan ({ enabled:false, keys:[] }): keadaan Belum tersedia, bukan galat merah", () => {
  const off = parseLlmKeysResponse({ enabled: false, keys: [] });  // respons fitur mati tanpa kunci
  assert.ok(off);  // respons berhasil diurai
  assert.equal(byokUnavailable(off), true);  // dinilai belum tersedia
  assert.equal(LLM_KEYS_UNAVAILABLE_TITLE, "Belum tersedia");  // judul belum tersedia
  assert.doesNotMatch(LLM_KEYS_UNAVAILABLE_TEXT, /server|administrator|BYOK|env/i);  // teks tidak menyebut server atau admin
  // Fitur mati tetapi masih ada kunci tersimpan: kartu tetap tampil supaya kunci bisa dihapus.
  const withKey = parseLlmKeysResponse({ enabled: false, keys: [{ provider: "openai", last4: "abcd", status: "valid" }] });  // fitur mati tetapi masih ada kunci
  assert.ok(withKey);  // respons berhasil diurai
  assert.equal(byokUnavailable(withKey), false);  // dinilai masih tersedia
  const on = parseLlmKeysResponse({ enabled: true, keys: [] });  // fitur aktif tanpa kunci
  assert.ok(on);  // respons berhasil diurai
  assert.equal(byokUnavailable(on), false);  // dinilai tersedia
  // Bagian tampilan: dicek sebelum daftar penyedia, memakai data-testid, tanpa role="alert".
  assert.match(card, /byokUnavailable\(data\)/);  // komponen memanggil penentu ini
  const at = card.indexOf("byokUnavailable(data)");  // posisi pemanggilan
  assert.ok(at > 0 && at < card.indexOf("visibleProviders(data.providers)"));  // dicek sebelum daftar penyedia
  const block = card.slice(at, card.indexOf("const { enabled, keys } = data;"));  // potongan blok belum tersedia
  assert.match(block, /data-testid="llm-keys-unavailable"/);  // penanda uji blok
  assert.doesNotMatch(block, /role="alert"|text-red/);  // bukan peringatan merah
});

// Galat memuat: rute tidak ada atau fitur dimatikan dianggap belum tersedia.
test("galat memuat: rute tidak ada (404) atau byok_disabled dianggap Belum tersedia; gangguan sungguhan tetap galat dengan Coba lagi", () => {
  assert.equal(isByokUnavailableError(new ApiError(404, "{}")), true);  // 404 dianggap belum tersedia
  assert.equal(isByokUnavailableError(new ApiError(403, JSON.stringify({ code: "byok_disabled" }))), true);  // 403 byok_disabled dianggap belum tersedia
  assert.equal(isByokUnavailableError(new ApiError(403, JSON.stringify({ code: "lain" }))), false);  // 403 lain bukan belum tersedia
  assert.equal(isByokUnavailableError(new ApiError(500, JSON.stringify({ code: "internal_error" }))), false);  // 500 bukan belum tersedia
  assert.equal(isByokUnavailableError(new TypeError("Failed to fetch")), false);  // galat jaringan bukan belum tersedia
  assert.match(card, /isByokUnavailableError\(err\)/);  // komponen memakai pendeteksi ini
  assert.match(card, /LLM_KEYS_LOAD_ERROR_TEXT/);  // teks galat memuat
});
