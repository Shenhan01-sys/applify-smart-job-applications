// Menguji src/lib/skillRadar.ts (pemetaan skill pengguna ke enam bidang, celah terhadap patokan, pencocokan kata kunci utuh)
// serta teks sumber routes/skill-radar.tsx dan routes/green-career.tsx. Jenis: unit murni, ditambah pembaca teks (readFileSync + regex).
// Padanan Laravel: PHPUnit untuk kelas layanan pemetaan skill (data masuk, hasil keluar) dan assertStringContainsString untuk Blade.
import { test } from "node:test";  // tes dari node:test
import assert from "node:assert/strict";  // assert mode strict
import { readFileSync } from "node:fs";  // pembaca file sumber
import { AXES, buildRadarData, findGaps, describeRadar, hasKeyword, unmatchedSkillLabels, DEMO_SKILLS, UNMATCHED_SECTION_TEXT, UNMATCHED_SECTION_TITLE } from "../src/lib/skillRadar.ts";  // pembentuk data radar, pencari celah, deskripsi, dan pencocok kata kunci

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // baca file relatif terhadap tes ini

// Tanpa skill hasilnya kosong, bukan data contoh.
test("peta skill: tanpa skill hasilnya kosong, bukan data contoh karangan", () => {
  const r = buildRadarData([]);  // radar dari daftar kosong
  assert.equal(r.status, "empty");  // status empty
  assert.deepEqual(r.data, []);  // tidak ada data
});

// Skill yang tidak cocok bidang mana pun dilaporkan terpisah.
test("peta skill: skill yang tidak cocok bidang manapun dilaporkan, tidak diganti data contoh", () => {
  const r = buildRadarData([{ name: "Memasak", category: "Dapur", proficiency_level: 4 }]);  // skill dapur tidak masuk enam bidang teknologi
  assert.equal(r.status, "unmatched");  // status unmatched
  assert.deepEqual(r.data, []);  // tidak ada data radar
});

// Skala 1 sampai 5 menjadi persen, skill dipetakan ke bidang.
test("peta skill: skala 1-5 menjadi persen dan skill dipetakan ke bidangnya", () => {
  const r = buildRadarData([  // dua skill dari bidang berbeda
    { name: "React", category: "Frontend", proficiency_level: 4 },
    { name: "Docker", category: "DevOps", proficiency_level: 2 },
  ]);  // penutup daftar
  assert.equal(r.status, "ok");  // status ok
  const by = Object.fromEntries(r.data.map((d) => [d.name, d.userLevel]));  // peta nama bidang ke tingkat pengguna
  assert.equal(by["Frontend"], 80);  // tingkat 4 menjadi 80 persen
  assert.equal(by["Cloud/DevOps"], 40);  // tingkat 2 menjadi 40 persen
  assert.equal(by["Backend"], 0);  // bidang tanpa skill bernilai 0
  assert.equal(r.matchedCount, 2);  // dua skill cocok
});

// Nilai di atas 5 dianggap sudah persen dan tidak dikali lagi.
test("peta skill: nilai di atas 5 dianggap sudah persen dan tidak lewat 100", () => {
  const r = buildRadarData([{ name: "SQL", category: "Data", proficiency_level: 150 }]);  // satu skill dengan nilai persen
  assert.equal(r.data.find((d) => d.name === "Data/AI")?.userLevel, 100);  // tingkat bidang Data/AI mengikuti nilai itu
});

// Celah dihitung bila selisih patokan dan pengguna lebih dari 10 poin.
test("peta skill: selisih lebih dari 10 poin dihitung sebagai gap, urut dari yang terbesar", () => {
  const gaps = findGaps(DEMO_SKILLS);  // celah dari data demo
  assert.deepEqual(gaps.map((g) => g.name), ["Cloud/DevOps", "UI/UX", "Backend", "Data/AI"].sort((a, b) => {  // urutan bidang menurut besar celah
    const f = (n: string) => DEMO_SKILLS.find((d) => d.name === n)!;  // pencari bidang menurut nama
    return f(b).marketDemand - f(b).userLevel - (f(a).marketDemand - f(a).userLevel);  // selisih patokan dikurangi tingkat pengguna
  }));
  assert.ok(!gaps.some((g) => g.name === "Frontend"));  // Frontend bukan celah
  assert.match(describeRadar(DEMO_SKILLS), /Frontend: skill kamu 85 persen, patokan 90 persen/);  // deskripsi radar menyebut Frontend
});

// Halaman Peta Skill tidak memuat klaim karangan dan grafiknya punya nama aksesibel.
test("halaman Peta Skill: tanpa klaim karangan, grafik punya nama dan tabel angka, mock hanya di mode demo", () => {
  const src = read("../src/routes/skill-radar.tsx");  // baca sumber halaman
  assert.doesNotMatch(src, /1\.200|Coursera|Udemy|Dicoding|Tutup Gap Ini|Market Divergence|ilustratif/);  // tidak ada angka atau nama kursus karangan
  assert.match(src, /role="img"/);  // grafik punya role img
  assert.match(src, /aria-label=\{`Grafik radar skill\./);  // label aria grafik radar
  assert.match(src, /<RadarTable/);  // tabel radar ada
  assert.match(src, /const demo = isMockMode\(\) && built\.status !== "ok"/);  // mode demo hanya bila data bukan dari pengguna
  assert.match(src, /patokan perkiraan/);  // teks patokan perkiraan
  assert.match(src, /<ErrorState/);  // komponen galat dipakai
  assert.doesNotMatch(src, /text-\[(8|9|10|11)px\]/);  // tidak ada huruf lebih kecil dari 12 px
});

// Karier Hijau tidak memuat biaya atau refund karangan dan punya langkah lanjut.
test("Karier Hijau: tanpa biaya dan refund karangan, ada langkah berikutnya, galat diterjemahkan", () => {
  const src = read("../src/routes/green-career.tsx");  // baca sumber halaman Karier Hijau
  assert.doesNotMatch(src, /Rp15\.000|refund|Commitment fee|Eksklusif|setError\(e\.message\)|setError\(e\?\.message\)/);  // tidak ada biaya, refund, atau komitmen karangan
  assert.match(src, /Lihat lowongan yang cocok/);  // tombol Lihat lowongan yang cocok
  assert.match(src, /to="\/jobs"/);  // tautan ke halaman lowongan
  assert.match(src, /safeJobUrl\(job\.external_url\)/);  // URL lowongan lewat penyaring aman
  assert.match(src, /describeError\(e,/);  // galat diterjemahkan
  assert.match(src, /<ErrorState/);  // komponen galat dipakai
  assert.match(src, /perkiraan AI/);  // teks hasil berlabel perkiraan AI
  // agen tidak mengirim lamaran sendiri: teks hasil tidak boleh menjanjikannya
  assert.doesNotMatch(src, /mengirim lamaran\./);  // tidak ada klaim agen mengirim lamaran sendiri
  assert.doesNotMatch(src, /text-\[(8|9|10)px\]/);  // tidak ada huruf lebih kecil dari 11 px
});

// Uji E2E klik 20 November 2026 (temuan 11): profil niche hanya melihat keadaan kosong.
// Skill di luar enam bidang dikembalikan, bukan hilang.
test("temuan 11: skill di luar enam bidang dikembalikan, bukan dibuang", () => {
  const skills = [  // dua skill non teknologi
    { name: "Fotografi", category: "Seni", proficiency_level: 4 },
    { name: "Memasak", category: "Dapur", proficiency_level: 3 },
  ];  // penutup daftar
  const r = buildRadarData(skills);  // radar dibangun dari skill itu
  assert.equal(r.status, "unmatched");  // status unmatched
  assert.deepEqual(r.data, []);  // tidak ada data radar
  assert.deepEqual(r.unmatched, skills);  // skill tak cocok dikembalikan utuh
  assert.deepEqual(unmatchedSkillLabels(r.unmatched), ["Fotografi (4/5)", "Memasak (3/5)"]);  // label skill tak cocok memuat nama
});

// Profil campuran: radar untuk yang cocok, sisanya dikembalikan.
test("temuan 11: profil campuran: radar untuk yang cocok, sisanya masuk daftar di luar enam bidang", () => {
  const r = buildRadarData([  // tiga skill dengan satu cocok
    { name: "React", category: "Frontend", proficiency_level: 4 },
    { name: "Fotografi", category: "Seni", proficiency_level: 5 },
    { name: "Hukum Kontrak", category: null, proficiency_level: 2 },
  ]);  // penutup daftar
  assert.equal(r.status, "ok");  // status ok
  assert.equal(r.data.find((d) => d.name === "Frontend")?.userLevel, 80);  // tingkat Frontend terisi
  assert.equal(r.matchedCount, 1);  // satu skill cocok
  assert.deepEqual(r.unmatched.map((s) => s.name), ["Fotografi", "Hukum Kontrak"]);  // dua skill tak cocok dikembalikan
  // semua cocok: tidak ada daftar tambahan
  assert.deepEqual(buildRadarData([{ name: "Docker", category: "DevOps", proficiency_level: 3 }]).unmatched, []);  // semua cocok maka daftar tak cocok kosong
  // tanpa skill: tidak ada apa pun
  assert.deepEqual(buildRadarData([]).unmatched, []);  // tanpa skill tidak ada yang tak cocok
});

// Label skill tak cocok membuang nama kosong dan ganda, lalu menormalkan tingkat.
test("temuan 11: unmatchedSkillLabels membuang nama kosong dan duplikat, dan hanya menulis tingkat 1-5", () => {
  assert.deepEqual(  // pemanggilan dengan hasil yang diharapkan
    unmatchedSkillLabels([  // daftar skill dengan berbagai bentuk
      { name: "  Solidity ", proficiency_level: 4 },  // nama dengan spasi dan huruf besar
      { name: "solidity", proficiency_level: 2 },  // nama sama beda huruf dibuang sebagai ganda
      { name: "", proficiency_level: 3 },  // nama kosong dibuang
      { name: null },  // nama null dibuang
      { name: "Rust Embedded", proficiency_level: 80 },  // nilai lebih dari lima tanpa label tingkat
      { name: "Copywriting", proficiency_level: "5" },  // tingkat berbentuk string
      { name: "Fotografi", proficiency_level: 0 },  // tingkat nol tanpa label tingkat
    ]),
    ["Solidity (4/5)", "Rust Embedded", "Copywriting (5/5)", "Fotografi"],
  );
  assert.deepEqual(unmatchedSkillLabels([]), []);  // daftar kosong menghasilkan daftar kosong
});

// Halaman Peta Skill menampilkan bagian Skill di luar enam bidang.
test("temuan 11: halaman Peta Skill menampilkan bagian Skill di luar enam bidang dengan penjelasan, termasuk saat tidak ada yang cocok", () => {
  assert.equal(UNMATCHED_SECTION_TITLE, "Skill di luar enam bidang");  // judul bagian
  assert.match(UNMATCHED_SECTION_TEXT, /enam bidang: Frontend, Backend, UI\/UX, Cloud\/DevOps, Data\/AI, dan Agile\/Soft/);  // teks menyebut enam bidang
  assert.match(UNMATCHED_SECTION_TEXT, /tidak ikut di grafik/);  // teks menyebut tidak ikut di grafik
  const src = read("../src/routes/skill-radar.tsx");  // baca sumber halaman
  // keadaan "belum cocok": daftar skill tampil di dalam kotak keadaan kosong
  assert.match(src, /built\.status === "unmatched" && <UnmatchedSkills skills=\{built\.unmatched\}/);  // keadaan belum cocok memakai komponen skill di luar bidang
  // profil campuran: daftar tampil di bawah radar dan tabel
  assert.match(src, /\{!demo && <UnmatchedSkills skills=\{built\.unmatched\}/);  // profil campuran memakai komponen yang sama di bawah radar
  assert.match(src, /UNMATCHED_SECTION_TITLE/);  // judul bagian dipakai di halaman
  assert.match(src, /<section aria-labelledby="skill-luar-bidang"/);  // bagian punya label aksesibel
  // profil tanpa skill tetap memakai keadaan kosong lama
  assert.match(src, /Skill-mu belum ada di profil/);  // profil tanpa skill tetap memakai keadaan kosong lama
});

// Halaman, landing, dan paket jujur bahwa peta hanya untuk enam bidang teknologi.
test("UX-P7-01: Peta Skill, landing, dan paket jujur bahwa petanya untuk bidang teknologi", () => {
  const page = read("../src/routes/skill-radar.tsx");  // baca sumber halaman Peta Skill
  const landing = read("../src/routes/index.tsx");  // baca sumber landing
  const plan = read("../src/lib/planInfo.ts");  // baca sumber info paket
  assert.match(page, /enam bidang teknologi\. Peta ini belum mencakup bidang non-teknologi/);  // halaman menyebut cakupan enam bidang
  // keadaan "belum cocok" tidak lagi menyuruh pengguna non-IT mengganti nama skill-nya
  assert.doesNotMatch(page, /Coba tambahkan skill dengan nama yang umum/);  // tidak lagi menyuruh pengguna non teknologi menambah skill
  assert.match(page, /Bila bidangmu di luar itu, skill-mu tetap tersimpan di profil/);  // halaman menjelaskan skill tetap tersimpan
  // kartu landing tidak mengaku membandingkan dengan lowongan: peta memakai patokan tetap
  assert.doesNotMatch(landing, /kecocokan skill profil dengan kebutuhan lowongan/);  // landing tidak mengaku membandingkan dengan lowongan
  assert.match(landing, /patokan perkiraan di enam bidang teknologi/);  // landing menyebut patokan perkiraan
  assert.match(plan, /"Skill radar dasar \(untuk bidang teknologi\)"/);  // paket menyebut skill radar dasar untuk bidang teknologi
});

// Tindak lanjut temuan 11: kata kunci dicocokkan sebagai kata utuh, bukan potongan kata.
const axisOf = (skill: { name: string; category?: string | null; proficiency_level?: number }) =>  // bidang hasil pemetaan satu skill
  buildRadarData([{ proficiency_level: 4, ...skill }]).data.filter((d) => d.userLevel > 0).map((d) => d.name);  // bangun radar dan ambil bidang yang terisi

// Kata kunci dicocokkan sebagai kata utuh, jadi Blockchain tidak masuk Data/AI.
test("kata kunci: Blockchain tidak masuk Data/AI karena memuat ai; sejak 21 November 2026 profil Web3 masuk Backend", () => {
  assert.equal(hasKeyword("Blockchain", "ai"), false);  // potongan ai di dalam kata lain tidak cocok
  // bukan Data/AI, melainkan Backend (kata kunci "blockchain", "solidity", "smart contract", "web3")
  assert.deepEqual(axisOf({ name: "Solidity", category: "Blockchain" }), ["Backend"]);  // Solidity masuk Backend
  assert.deepEqual(axisOf({ name: "Blockchain" }), ["Backend"]);  // Blockchain masuk Backend
  const r = buildRadarData([{ name: "Solidity", category: "Blockchain", proficiency_level: 5 }, { name: "Smart Contract", category: "Web3", proficiency_level: 4 }]);  // radar dari Solidity
  assert.equal(r.status, "ok");  // status ok
  assert.equal(r.unmatched.length, 0);  // tidak ada skill tak cocok
  assert.deepEqual(r.data.filter((d) => d.userLevel > 0).map((d) => d.name), ["Backend"]);  // hanya bidang terisi yang dicek
});

// Potongan kata lain yang dulu salah tangkap kini tidak cocok.
test("kata kunci: potongan kata lain yang dulu salah tangkap tidak lagi cocok", () => {
  const misses: Array<[string, string]> = [  // daftar pasangan teks dan kata kunci yang harus gagal
    ["Software Engineering", "soft"], // bukan soft skill
    ["JavaScript", "java"], // bukan Java
    ["HTML", "ml"], // bukan machine learning
    ["Maintenance", "ai"],
    ["Retail", "ai"],
    ["Email Marketing", "ai"],
    ["Metadata", "data"],
    ["Frontier Markets", "front"],
    ["Restaurant Management", "rest"],
    ["Serverless", "server"],
  ];
  for (const [text, kw] of misses) assert.equal(hasKeyword(text, kw), false, `${text} / ${kw}`);  // semua pasangan harus tidak cocok
  assert.deepEqual(axisOf({ name: "Software Engineering", category: "technical" }), []);  // Software Engineering tidak masuk bidang soft skill
  assert.deepEqual(axisOf({ name: "Email Marketing", category: "tool" }), []);  // Email Marketing tidak masuk Data/AI
  assert.deepEqual(axisOf({ name: "Pelayanan Pelanggan", category: "language" }), []);  // Pelayanan Pelanggan tidak masuk bidang teknologi
});

// Kata utuh, frasa, tanda hubung, garis miring, dan garis bawah tetap cocok.
test("kata kunci: kata utuh, frasa, tanda hubung, garis miring, dan jamak tetap cocok", () => {
  const hits: Array<[string, string]> = [  // daftar pasangan teks dan kata kunci yang harus cocok
    ["AI", "ai"],  // kata tunggal
    ["AI/ML Engineer", "ai"],  // garis miring memisahkan kata
    ["AI/ML Engineer", "ml"],  // kata kedua setelah garis miring
    ["Machine Learning", "machine"],  // kata di awal frasa
    ["Front-End Developer", "front end"],  // tanda hubung setara spasi
    ["Frontend", "frontend"],  // kata tunggal tanpa pemisah
    ["Back_End", "back end"],  // garis bawah setara spasi
    ["REST API", "api"],  // kata api dalam REST API
    ["REST APIs", "api"],  // bentuk jamak tetap cocok
    ["Cloud Computing", "cloud"],  // kata di tengah frasa
    ["Data Analytics", "analytic"],  // awalan analytic cocok dengan Analytics
    ["Rapid Prototyping", "prototyping"],  // awalan prototyping
    ["Project Management", "management"],  // kata management
    ["Soft skill", "soft"],  // frasa soft skill
  ];
  for (const [text, kw] of hits) assert.equal(hasKeyword(text, kw), true, `${text} / ${kw}`);  // semua pasangan harus cocok
  // frasa harus utuh dan berurutan
  assert.equal(hasKeyword("Back Office", "back end"), false);  // frasa harus utuh dan berurutan
  assert.equal(hasKeyword("end to back", "back end"), false);  // urutan terbalik tidak cocok
});

// Kata kunci bersimbol tetap bekerja: c++, c#, node.js, .net, ci/cd, ui/ux.
test("kata kunci bersimbol tetap bekerja: c++, c#, node.js, .net, ci/cd, ui/ux", () => {
  assert.equal(hasKeyword("C++ Developer", "c++"), true);  // c++ pada teks yang memuatnya
  assert.equal(hasKeyword("Embedded C++", "c++"), true);  // c++ di tengah teks
  assert.equal(hasKeyword("abc++", "c++"), false);  // c++ sebagai ujung kata lain tidak cocok
  assert.equal(hasKeyword("C#", "c#"), true);  // c# cocok
  assert.equal(hasKeyword("Node.js", "node.js"), true);  // node.js utuh cocok
  assert.equal(hasKeyword("Node.js", "node"), true, "node di dalam node.js");  // node tanpa titik cocok pada node.js
  assert.equal(hasKeyword("Backend (Node.js, Express)", "node.js"), true);
  assert.equal(hasKeyword("ASP.NET", ".net"), true);  // .net cocok pada ASP.NET
  assert.equal(hasKeyword("CI/CD Pipeline", "ci/cd"), true);  // ci/cd cocok
  assert.equal(hasKeyword("UI/UX Designer", "ui/ux"), true);  // ui/ux cocok
  assert.equal(hasKeyword("UI/UX Designer", "ux"), true);  // ux cocok pada ui/ux
  assert.equal(hasKeyword("anything", ""), false);  // kata kunci kosong tidak cocok
});

// Kasus nyata tetap masuk bidangnya, dan setiap kata kunci cocok dengan dirinya sendiri.
test("kata kunci: kasus nyata tetap masuk bidangnya, dan bentuk yang dulu awalan ditulis eksplisit", () => {
  assert.deepEqual(axisOf({ name: "React", category: "technical" }), ["Frontend"]);  // React ke Frontend
  assert.deepEqual(axisOf({ name: "Next.js", category: "Frontend" }), ["Frontend"]);  // Next.js ke Frontend
  assert.deepEqual(axisOf({ name: "Node.js", category: "technical" }), ["Backend"]);  // Node.js ke Backend
  assert.deepEqual(axisOf({ name: "Figma", category: "tool" }), ["UI/UX"]);  // Figma ke bidang desain
  assert.deepEqual(axisOf({ name: "Docker", category: "tool" }), ["Cloud/DevOps"]);  // Docker ke bidang cloud
  assert.deepEqual(axisOf({ name: "Kubernetes", category: "tool" }), ["Cloud/DevOps"]);  // Kubernetes ke bidang cloud
  assert.deepEqual(axisOf({ name: "PostgreSQL", category: "tool" }), ["Data/AI"]);  // PostgreSQL ke bidang data
  assert.deepEqual(axisOf({ name: "Pandas", category: "technical" }), ["Data/AI"]);  // Pandas ke bidang data
  assert.deepEqual(axisOf({ name: "Scrum", category: "tool" }), ["Agile/Soft"]);  // Scrum ke bidang soft skill
  assert.deepEqual(axisOf({ name: "Komunikasi", category: "soft" }), ["Agile/Soft"], "kategori soft memetakan ke Agile/Soft");  // Komunikasi ke bidang soft skill
  assert.deepEqual(axisOf({ name: "Wireframes", category: "tool" }), ["UI/UX"], "jamak");  // Wireframes ke bidang desain
  assert.deepEqual(axisOf({ name: "UX Prototyping", category: "technical" }), ["UI/UX"]);  // UX Prototyping ke bidang desain
  assert.deepEqual(axisOf({ name: "TensorFlow", category: "technical" }), ["Data/AI"]);  // TensorFlow ke bidang data
  assert.deepEqual(axisOf({ name: "Data Analytics", category: "technical" }), ["Data/AI"]);  // Data Analytics ke bidang data
  // semua kata kunci kata utuh cocok dengan dirinya sendiri
  for (const ax of AXES) for (const k of ax.kw) assert.equal(hasKeyword(k, k), true, `${ax.name}: ${k}`);  // tiap kata kunci cocok dengan dirinya
});

// Item J (21 November 2026): profil nyata dengan "Google Gemini", "Web3", dan "Privy Wallet" tidak memetakan ke bidang mana pun.
// Google Gemini masuk Data/AI, Web3 masuk Backend, Privy Wallet tak cocok.
test("J: Google Gemini masuk Data/AI, Web3 masuk Backend, Privy Wallet tetap di luar enam bidang", () => {
  assert.deepEqual(axisOf({ name: "Google Gemini" }), ["Data/AI"]);  // Gemini ke Data/AI
  assert.deepEqual(axisOf({ name: "Web3" }), ["Backend"]);  // Web3 ke Backend
  assert.deepEqual(axisOf({ name: "Privy Wallet" }), []);  // Privy Wallet tidak masuk bidang mana pun
  const r = buildRadarData([  // radar dari tiga skill
    { name: "Google Gemini", proficiency_level: 4 },
    { name: "Web3", proficiency_level: 3 },
    { name: "Privy Wallet", proficiency_level: 3 },
  ]);  // penutup daftar
  assert.equal(r.status, "ok", "radar tampil");  // radar tampil
  assert.equal(r.matchedCount, 2);  // dua skill cocok
  assert.equal(r.data.find((d) => d.name === "Data/AI")?.userLevel, 80);  // Data/AI terisi
  assert.equal(r.data.find((d) => d.name === "Backend")?.userLevel, 60);  // Backend terisi
  assert.deepEqual(r.unmatched.map((s) => s.name), ["Privy Wallet"]);  // Privy Wallet dikembalikan sebagai tak cocok
});

// Kata kunci baru tiap bidang memetakan ke bidang yang benar.
test("J: kata kunci baru tiap bidang memetakan ke bidang yang benar", () => {
  const cases: Array<[string, string]> = [  // daftar pasangan nama dan bidang
    ...["OpenAI", "ChatGPT", "GPT-4", "Claude", "Prompt Engineering", "Generative AI", "GenAI", "NLP", "Deep Learning", "Computer Vision", "LangChain", "RAG"].map((n): [string, string] => [n, "Data/AI"]),  // kata kunci bidang Data/AI
    ...["Blockchain", "Solidity", "Smart Contracts", "Ethereum", "Express", "Express.js", "Django", "Laravel", "Spring", "Spring Boot"].map((n): [string, string] => [n, "Backend"]),  // kata kunci bidang Backend
    ...["Next.js", "NextJS", "Svelte", "Angular"].map((n): [string, string] => [n, "Frontend"]),  // kata kunci bidang Frontend
    ...["Vercel", "Supabase", "Firebase", "Linux"].map((n): [string, string] => [n, "Cloud/DevOps"]),  // kata kunci bidang Cloud/DevOps
    ...["User Research", "Usability Testing"].map((n): [string, string] => [n, "UI/UX"]),  // kata kunci bidang Desain
    ...["Teamwork", "Problem Solving", "Presentation Skills", "Public Speaking", "Kerja Sama Tim"].map((n): [string, string] => [n, "Agile/Soft"]),  // kata kunci bidang soft skill
  ];
  for (const [name, axis] of cases) assert.deepEqual(axisOf({ name }), [axis], name);  // tiap nama masuk bidang yang diharapkan
});

// Kata kunci baru tetap kata utuh dan tidak menangkap potongan kata lain.
test("J: kata kunci baru tetap kata utuh dan tidak menangkap potongan kata atau kata ambigu", () => {
  for (const [text, kw] of [  // daftar pasangan teks dan kata kunci
    ["Drag and Drop", "rag"],  // rag bukan bagian Drag
    ["Fragment", "rag"],  // rag bukan bagian Fragment
    ["Springfield", "spring"],  // spring bukan bagian Springfield
    ["Expressive Writing", "express"],  // express bukan bagian Expressive
    ["Gptq", "gpt"],  // gpt bukan bagian Gptq
    ["Linuxy", "linux"],  // linux bukan bagian Linuxy
    ["Angularity", "angular"],  // angular bukan bagian Angularity
    ["Slagging", "ai"],  // ai bukan bagian Slagging
    ["Privy Wallet", "wallet"],  // wallet tidak ada di daftar bidang mana pun
  ] as const) {  // penutup daftar
    // "wallet" tidak ada di daftar mana pun; baris ini memastikan tidak ada kata kunci yang cocok dengan teks
    assert.equal(AXES.some((ax) => ax.kw.some((k) => k === kw && hasKeyword(text, k))), false, `${text} / ${kw}`);  // tidak ada bidang yang memuat kata kunci itu sebagai kata
  }
  assert.equal(AXES.some((ax) => (ax.kw as readonly string[]).includes("wallet")), false);  // Wallet tidak ada di daftar bidang mana pun
  // kata kunci baru bukan kata tunggal pendek yang ambigu
  const added = ["gemini", "openai", "chatgpt", "gpt", "claude", "genai", "nlp", "rag", "web3", "express", "spring", "vercel", "supabase", "firebase", "linux", "svelte", "angular"];  // daftar kata kunci baru
  for (const k of added) assert.ok(AXES.some((ax) => (ax.kw as readonly string[]).includes(k)), k);  // tiap kata kunci baru terdaftar di salah satu bidang
  // tidak ada kata kunci yang muncul di dua bidang sekaligus
  const all = AXES.flatMap((ax) => [...ax.kw]);  // gabungan semua kata kunci
  assert.equal(new Set(all).size, all.length, "kata kunci ganda di antar bidang");  // tidak ada kata kunci ganda antarbidang
});

// Beberapa skill sebidang memakai tingkat tertinggi, dan halaman memuat panduan bidang.
test("UX Wave 3: multi-skill memakai tingkat tertinggi per bidang (matchedSkills) dan Karier Hijau simpan hasil + konfirmasi keluar", () => {
  const r = buildRadarData([  // dua skill Frontend
    { name: "React", proficiency_level: 5 },
    { name: "Vue", proficiency_level: 1 },
  ]);  // penutup daftar
  const fe = r.data.find((d) => d.name === "Frontend");  // ambil bidang Frontend
  assert.equal(fe?.userLevel, 100);  // tingkat tertinggi 100 persen
  assert.deepEqual(fe?.matchedSkills, ["React", "Vue"]);  // kedua skill tercatat sebagai cocok

  const radarPage = read("../src/routes/skill-radar.tsx");  // baca sumber halaman Peta Skill
  assert.match(radarPage, /AXIS_GUIDANCE/);  // halaman memuat panduan per bidang
  assert.match(radarPage, /d\.matchedSkills/);  // halaman menampilkan skill yang cocok

  const gc = read("../src/routes/green-career.tsx");  // baca sumber halaman Karier Hijau
  assert.match(gc, /completedResults/);  // hasil asesmen yang selesai
  assert.match(gc, /Buka di Lowongan/);  // tombol Buka di Lowongan
  assert.match(gc, /Keluar dari asesmen ini\?/);  // konfirmasi keluar dari asesmen
});
