// TES kabel statis pada komponen jendela "Lamar dengan AI" (AIApplyModal.tsx). Jenis: pembaca teks (regex atas source), tanpa DOM.
// Membaca: src/components/AIApplyModal.tsx (utama), supabase/functions/generate-application/index.ts, src/routes/jobs.tsx,
// src/routes/profile.tsx, src/components/ApprovalReviewModal.tsx dan LinkedInImportCard.tsx. Cara jalan: `node --test tests/aiApplyModal.test.ts`.
// Konsep: suite frontend ini tidak punya DOM, jadi perilaku komponen dijaga dengan memastikan kode kunci masih tertulis di source.
// Kalau diubah: kode kunci yang dihapus atau diubah bentuknya membuat regex tidak cocok dan tes ini gagal. Itu tujuannya.
// Padanan Laravel: assertSee pada Blade yang dirender, tetapi di sini yang dicocokkan adalah teks source-nya.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file

// Pemeriksaan kabel statis pada komponen React (suite ini tidak punya DOM): membaca teks sumbernya.
// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Yang dijamin: tab CV tidak menampilkan optimizedCV.summary sebagai Ringkasan Profesional (isinya sebenarnya catatan AI, duplikat tab Strategi).
test("tab CV tidak menampilkan optimizedCV.summary sebagai Ringkasan Profesional (isinya aiNotes, duplikat tab Strategi)", () => {
  const src = read("../src/components/AIApplyModal.tsx"); // source komponen
  const edge = read("../supabase/functions/generate-application/index.ts"); // source Edge Function pembuat draf
  // Edge Function memang mengisi summary dengan aiNotes, jadi menampilkannya sebagai ringkasan profil menyesatkan.
  assert.match(edge, /optimizedCV: \{ summary: parsed\.aiNotes/); // Edge Function memang mengisi summary dengan aiNotes
  const cv = src.slice(src.indexOf('activeTab === "cv"'), src.indexOf('activeTab === "strategy"')); // ambil potongan JSX tab CV saja (antara tab cv dan tab strategy)
  assert.doesNotMatch(cv, /Ringkasan Profesional/); // judul "Ringkasan Profesional" tidak boleh ada
  assert.doesNotMatch(cv, /optimizedCV\?\.summary/); // tidak boleh membaca optimizedCV?.summary
  assert.match(cv, /Skill yang Disorot/); // yang tampil: Skill yang Disorot
});

// Yang dijamin: galat pengajuan persetujuan tampil di footer dekat tombol dan lewat toast.error.
// Bug yang dicegah: galat masuk ke area isi yang tergulir keluar layar sehingga pengguna tidak melihat kegagalan.
test("pengajuan persetujuan yang gagal: galat tampil di footer dekat tombol dan lewat toast.error", () => {
  const src = read("../src/components/AIApplyModal.tsx"); // source komponen
  const fn = src.slice(src.indexOf("const handleRequestApproval"), src.indexOf("// Fill-only run:")); // ambil fungsi handleRequestApproval
  // galat tidak lagi masuk ke setError (area isi yang bisa tergulir keluar layar)
  assert.doesNotMatch(fn, /setError\(`/); // galat tidak lagi masuk ke setError
  assert.match(fn, /setApprovalError\(message\)/); // galat disimpan di state khusus footer
  assert.match(fn, /toast\.error\(message\)/); // toast galat ditampilkan
  assert.match(fn, /describeApprovalError\(err, "Draf belum bisa diajukan\."\)/); // pesan galat disusun describeApprovalError
  // dibersihkan saat mencoba lagi, supaya galat lama tidak menempel
  assert.match(fn.slice(0, fn.indexOf("await persistPendingEdit")), /setApprovalError\(""\)/); // galat lama dibersihkan sebelum mencoba lagi

  // kotak galat ada di footer (setelah komentar "Footer Actions"), role=alert, tepat sebelum baris tombol
  const footer = src.slice(src.indexOf("{/* Footer Actions */}")); // ambil bagian footer
  const alertAt = footer.indexOf('id="apply-approval-error"'); // posisi kotak galat
  const buttonsAt = footer.indexOf("Ajukan ke Persetujuan"); // posisi tombol Ajukan
  assert.ok(alertAt > 0 && alertAt < buttonsAt, "kotak galat berada di atas tombol Ajukan ke Persetujuan"); // kotak galat di atas tombol
  assert.match(footer.slice(Math.max(0, alertAt - 60), alertAt + 80), /role="alert"/); // kotak galat berperan alert
  assert.match(footer, /aria-describedby=\{approvalError \? "apply-approval-error" : undefined\}/); // tombol menunjuk ke kotak galat lewat aria-describedby
});

// Yang dijamin: draf baru membuat lencana kuota di halaman Lowongan dibaca ulang; draf ulang gratis tidak.
test("temuan 32: draf baru membuat lencana kuota di halaman Lowongan dibaca ulang, draf ulang gratis tidak", () => {
  const modal = read("../src/components/AIApplyModal.tsx"); // source modal
  assert.match(modal, /onDraftCreated\?: \(\) => void;/); // prop onDraftCreated dideklarasikan
  assert.match(modal, /onSuccess, onDraftCreated \}: AIApplyModalProps/); // modal menerima prop itu
  const generate = modal.slice(modal.indexOf("const generate = async"), modal.indexOf("// Free preview-style regeneration")); // ambil fungsi generate
  assert.match(generate, /onDraftCreated\?\.\(\);/); // generate memanggil onDraftCreated
  // dipanggil sesudah draf berhasil dibuat, bukan sebelum atau saat gagal
  assert.ok(generate.indexOf("createDraftWithAnalysis") < generate.indexOf("onDraftCreated?.()")); // dipanggil sesudah draf dibuat
  assert.ok(generate.indexOf("onDraftCreated?.()") < generate.indexOf("} catch (err")); // dan sebelum blok catch (bukan saat gagal)
  // menulis ulang surat (mode analyze) tidak memakai kuota, jadi tidak membaca ulang kuota
  const regenerate = modal.slice(modal.indexOf("const regenerate = async"), modal.indexOf("const regenerate = async") + 1500); // ambil fungsi regenerate
  assert.doesNotMatch(regenerate.slice(0, regenerate.indexOf("finally")), /onDraftCreated/); // tulis ulang tidak memakai kuota, jadi tidak memanggil onDraftCreated

  const jobs = read("../src/routes/jobs.tsx"); // source halaman Lowongan
  assert.match(jobs, /const \{ quota: draftQuota, reload: reloadQuota \} = useSubscription\(\);/); // halaman mengambil kuota dan fungsi baca ulang dari useSubscription
  // UAT-023: sesudah draf dibuat, kuota dan penanda sudah dilamar sama-sama dibaca ulang
  assert.match(jobs, /onDraftCreated=\{\(\) => \{ reloadQuota\(\); reloadApplied\(\); \}\}/);
  assert.match(jobs, /\$\{draftQuota\.remaining\} draf AI tersisa bulan ini/); // lencana kuota menampilkan sisa draf
});

// Yang dijamin: jendela draf menyaring Skill yang Disorot dengan skill profil yang dimuat halaman Lowongan.
test("temuan 30: jendela draf menyaring Skill yang Disorot dengan skill profil dari halaman Lowongan", () => {
  const modal = read("../src/components/AIApplyModal.tsx"); // source modal
  const jobs = read("../src/routes/jobs.tsx"); // source halaman Lowongan
  // halaman Lowongan memuat skill profil dengan pemuat yang sama seperti Lamaran Saya dan meneruskannya ke jendela
  assert.match(jobs, /profileSkillList\(await profileService\.getSkillSource\(userId\)\)/); // halaman memuat skill profil
  assert.match(jobs, /<AIApplyModal[^>]*?profileSkills=\{profileSkills\}/s); // halaman meneruskan profileSkills ke modal
  assert.match(modal, /profileSkills\?: readonly string\[\] \| null;/); // modal mendeklarasikan prop profileSkills
  assert.match(modal, /match = null, profileSkills = null, applied, onClose/); // modal menerimanya
  // daftar yang tampil dihitung saat render dari isi mentah draf, dengan skill profil
  assert.match(modal, /highlightedSkills\(rawSkills, profileSkills\)/); // daftar tampil dihitung saat render dari isi mentah draf
  // ketiga jalur yang mengisi draf (draf lama, draf baru, tulis ulang) menyimpan isi mentahnya
  assert.equal(modal.split("setRawSkills(app.tailored_skills)").length - 1, 2, "draf lama dan draf baru"); // jalur draf lama dan draf baru sama-sama menyimpan isi mentah (tepat dua kemunculan)
  assert.match(modal, /setRawSkills\(insights\.tailoredSkills\)/); // jalur tulis ulang juga
  // tab CV dan hitungan "Skill disorot AI" memakai daftar yang sudah disaring, bukan isi mentah
  const cv = modal.slice(modal.indexOf('activeTab === "cv"'), modal.indexOf('activeTab === "strategy"')); // ambil JSX tab CV
  assert.match(cv, /shownSkills\.map\(/); // tab CV memakai daftar yang sudah disaring
  assert.match(modal, /\{shownSkills\.length\}/); // hitungan skill memakai daftar yang sama
  assert.doesNotMatch(modal, /aiGenerated\.tailoredSkills/); // tidak memakai isi mentah AI langsung
  // tidak ada pemanggilan tanpa skill profil yang tersisa di jendela ini
  assert.doesNotMatch(modal, /highlightedSkills\((?:app|insights)\./); // tidak ada pemanggilan tanpa skill profil
});

// Yang dijamin: klik ganda tidak membuat dua draf, dua pengajuan, atau dua pengisian karena dijaga ref sinkron (bukan hanya state).
// Konsep: state React baru berubah setelah render, sedangkan ref langsung berubah, jadi klik kedua yang cepat tetap terblokir.
test("klik ganda: buat draf, ajukan persetujuan, dan isi formulir dijaga ref sinkron, bukan hanya state", () => {
  const src = read("../src/components/AIApplyModal.tsx"); // source modal
  assert.match(src, /useRef\(\{ generate: false, request: false, enqueue: false \}\)/); // ref penjaga untuk tiga aksi
  for (const [fn, key, end] of [ // tiga fungsi yang dicek: [awal fungsi, kunci, penanda akhir]
    ["const generate = async", "generate", "// Free preview-style regeneration"],
    ["const handleRequestApproval", "request", "// Fill-only run:"],
    ["const handleAutoApply", "enqueue", "const tabs = ["],
  ] as const) {
    const body = src.slice(src.indexOf(fn), src.indexOf(end)); // ambil badan fungsi
    assert.match(body, new RegExp(`if \\(inFlight\\.current\\.${key}\\) return;`), `${key}: keluar bila sudah berjalan`); // keluar bila kunci aktif
    assert.ok(body.indexOf(`inFlight.current.${key} = true`) < body.indexOf("await "), `${key}: kunci dipasang sebelum await pertama`); // kunci dipasang sebelum await pertama
    assert.match(body, new RegExp(`finally \\{[^}]*inFlight\\.current\\.${key} = false`), `${key}: kunci dilepas di finally`); // kunci dilepas di finally supaya tidak macet setelah galat
  }
});

// Yang dijamin: tombol Isi Formulir Saja disembunyikan untuk portal login yang butuh ekstensi, dan peringatan ekstensi tampil.
test("Isi Formulir Saja disembunyikan untuk portal login yang butuh ekstensi, dan peringatan ekstensi tampil", () => {
  const src = read("../src/components/AIApplyModal.tsx"); // source modal
  assert.match(src, /needsBrowserExtension\(channelInfo\)/); // modal menanyakan apakah portal butuh Ekstensi
  assert.match(src, /!channelInfo\.manualOnly && !needsExtension && \(/); // tombol hanya bila portal tidak manual dan tidak butuh ekstensi
  assert.match(src, /<p id="apply-fill-hint"/); // ada teks petunjuk isi formulir
  assert.match(src, /jobData\?\.external_url && !channelInfo\.manualOnly && !needsExtension && \(\s*<>\s*Tombol/); // blok tombol dengan syarat yang sama
  assert.match(src, /Portal ini butuh Ekstensi Browser/); // peringatan butuh Ekstensi Browser
  assert.match(src, /lowongan berlabel \[UJI\]/); // penjelasan lowongan berlabel UJI
});

// Yang dijamin: tab CV menjelaskan isinya saran skill, bukan berkas PDF baru.
test("tab CV menjelaskan bahwa isinya saran skill, bukan berkas PDF baru", () => {
  const src = read("../src/components/AIApplyModal.tsx"); // source modal
  const cv = src.slice(src.indexOf('activeTab === "cv"'), src.indexOf('activeTab === "strategy"')); // ambil JSX tab CV
  assert.match(cv, /saran untuk CV/); // kata "saran untuk CV"
  assert.match(cv, /Bukan berkas PDF baru/); // kata "Bukan berkas PDF baru"
});

// Yang dijamin: tombol "tandai kirim manual" sudah dihapus, Batal edit mereset surat, dan tulis ulang meminta konfirmasi.
test("UX AIApplyModal: tombol tandai kirim manual dihapus, Batal edit mereset surat, dan tulis ulang menjaga editan manual", () => {
  const src = read("../src/components/AIApplyModal.tsx"); // source modal
  assert.doesNotMatch(src, /Sudah kukirim sendiri|handleMarkSentManually|submitApplication/); // nama lama tombol dan fungsi tidak boleh muncul lagi
  assert.match(src, /const handleCancelEdit = \(\) => \{\s*setEditedCoverLetter/); // handleCancelEdit mengembalikan teks surat
  assert.match(src, /setConfirmRewrite\(true\)/); // tulis ulang minta konfirmasi dulu
});

// Yang dijamin: sisa istilah Inggris di Persetujuan dan kartu profil sudah dirapikan ke bahasa Indonesia.
test("sisa istilah Inggris di Persetujuan dan kartu profil sudah dirapikan", () => {
  const modal = read("../src/components/ApprovalReviewModal.tsx"); // source modal persetujuan
  assert.doesNotMatch(modal, /Gerbang Persetujuan<\/DialogTitle>/); // judul lama "Gerbang Persetujuan" sudah tidak ada
  assert.doesNotMatch(modal, /Belum ada cover letter/); // teks "cover letter" Inggris sudah tidak ada
  const profile = read("../src/routes/profile.tsx"); // source halaman Profil
  assert.match(profile, /id="resume-section"/); // ada jangkar resume-section
  assert.match(profile, /Mulai dari sini/); // ada teks "Mulai dari sini"
  assert.match(read("../src/components/profile/LinkedInImportCard.tsx"), /href="#resume-section"/); // kartu impor LinkedIn menautkan ke jangkar itu
});
