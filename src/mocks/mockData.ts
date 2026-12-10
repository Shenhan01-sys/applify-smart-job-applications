// DATA CONTOH untuk mode demo (VITE_MOCK_MODE=true): seluruh isi file ini palsu dan dibuat tangan; tidak ada yang berasal dari database atau server.
// Dipakai oleh src/services/* dan halaman di src/routes saat mode demo menyala, supaya tampilan bisa dicoba tanpa backend dan tanpa mengubah data produksi.
// Bentuk tiap objek meniru kolom tabel Supabase asli (nama kolom snake_case); beberapa objek memakai nama camelCase karena meniru balasan API.
// Padanan Laravel: Seeder atau Factory yang mengisi data palsu, tetapi di sini statis (konstanta TypeScript) dan hanya hidup di memori peramban.
// Kalau diubah: hanya tampilan mode demo yang berubah; mode produksi tidak membaca file ini.
export const MOCK_USER_ID = "00000000-0000-0000-0000-000000000001"; // konstanta teks tetap
export const MOCK_USER_EMAIL = "demo@applify.id"; // konstanta teks tetap
export const MOCK_SESSION_TOKEN = "mock-session-token-12345"; // konstanta teks tetap

// mockUser: objek pengguna palsu berbentuk seperti pengguna Supabase Auth.
export const mockUser = { // satu objek data contoh
  id: MOCK_USER_ID, // id = id unik data contoh
  email: MOCK_USER_EMAIL, // email = alamat email
  user_metadata: { full_name: "Demo User" }, // user_metadata = metadata pengguna; full_name = nama lengkap
  app_metadata: {}, // app_metadata = metadata aplikasi
  aud: "authenticated", // aud = audiens token
  created_at: "2025-01-01T00:00:00Z", // created_at = waktu data dibuat
};

// mockSession: sesi login palsu (token palsu) agar mode demo tidak memanggil server.
export const mockSession = { // satu objek data contoh
  access_token: MOCK_SESSION_TOKEN, // access_token = token akses sesi palsu
  refresh_token: "mock-refresh-token", // refresh_token = token pembaruan sesi
  expires_in: 3600, // expires_in = masa berlaku (detik)
  expires_at: Date.now() + 3600000, // expires_at = waktu kedaluwarsa
  token_type: "bearer", // token_type = jenis token
  user: mockUser, // user = objek pengguna
};

// mockProfile: baris tabel profiles untuk pengguna demo.
export const mockProfile = { // satu objek data contoh
  id: MOCK_USER_ID, // id = id unik data contoh
  full_name: "Demo User", // full_name = nama lengkap
  current_title: "Senior Full Stack Engineer", // current_title = jabatan saat ini
  experience_years: 5, // experience_years = lama pengalaman (tahun)
  location: "Jakarta, Indonesia", // location = lokasi
  skills: ["TypeScript", "React", "Node.js", "Go", "PostgreSQL", "Docker", "Kubernetes", "AWS", "Python", "GraphQL"], // skills = daftar skill
  bio: "Passionate software engineer with 5+ years building scalable web applications and distributed systems.", // bio = biografi singkat
  avatar_url: null, // avatar_url = tautan foto profil
  phone: "+6281234567890", // phone = nomor telepon
  linkedin_url: "https://linkedin.com/in/demo-user", // linkedin_url = tautan LinkedIn
  portfolio_url: "https://demo-user.com/portfolio", // portfolio_url = tautan portofolio
  created_at: "2025-01-01T00:00:00Z", // created_at = waktu data dibuat
  updated_at: "2025-05-25T00:00:00Z", // updated_at = waktu data terakhir diubah
};

// mockSubscription: langganan palsu untuk pengguna demo.
export const mockSubscription = { // satu objek data contoh
  id: "sub-001", // id = id unik data contoh
  user_id: MOCK_USER_ID, // user_id = id pemilik data (pengguna demo)
  ai_model_tier: "pro", // ai_model_tier = tingkat model AI
  daily_apply_quota: 20, // daily_apply_quota = kuota lamaran harian
  monthly_quota: 100, // monthly_quota = kuota bulanan
  used_quota: 12, // used_quota = kuota terpakai
  status: "active", // status = status data (misal draft, ready, submitted, pending)
  created_at: "2025-01-01T00:00:00Z", // created_at = waktu data dibuat
  updated_at: "2025-05-25T00:00:00Z", // updated_at = waktu data terakhir diubah
};

// Waktu acuan tetap saat file dimuat; semua tanggal contoh dihitung mundur dari sini.
const now = new Date();
// daysAgo(d): waktu d hari lalu dalam format ISO (86400000 ms = 1 hari).
const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();
// hoursAgo(h): waktu h jam lalu dalam format ISO (3600000 ms = 1 jam).
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600000).toISOString();

// mockJobs: daftar lowongan contoh di halaman Lowongan (mode demo).
export const mockJobs = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "job-001", // id = id unik data contoh
    title: "Senior Backend Engineer", // title = judul
    company: "Gojek", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "hybrid", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 35000000, // salary_min = gaji minimum
    salary_max: 50000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "We are looking for a Senior Backend Engineer to join our growing team. You will be responsible for designing and implementing scalable backend services that serve millions of users across Southeast Asia.", // description = deskripsi teks
    requirements: ["5+ years experience with Go/Node.js", "Experience with microservices architecture", "Strong knowledge of PostgreSQL and Redis", "Experience with AWS/GCP", "Understanding of distributed systems"], // requirements = daftar persyaratan
    responsibilities: ["Design and implement backend services", "Optimize database performance", "Mentor junior developers", "Collaborate with product team", "Participate in code reviews"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["Health insurance", "Remote work options", "Learning budget", "Stock options", "Annual bonus"], // benefits = daftar tunjangan
    platform_source: "LinkedIn", // platform_source = portal asal lowongan
    external_url: "https://linkedin.com/jobs/view/123", // external_url = tautan lowongan di portal asal
    match_score: 92, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 85, // acceptance_potential = skor peluang diterima
    company_culture_score: 88, // company_culture_score = skor budaya perusahaan
    growth_potential: 90, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan mengoptimasi CV kamu dengan menekankan pengalaman backend dan leadership. Cover letter akan disesuaikan dengan kultur Gojek yang agile. Applify mengingatkanmu 4 hari setelah lamaran terkirim agar kamu bisa follow-up sendiri.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "CV Optimization", description: "Menyesuaikan CV dengan keywords dari job description", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 2, title: "Cover Letter AI", description: "Generate cover letter yang personal dan relevan", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Isi Form & Kirim", description: "Mengisi form lamaran; tombol kirim hanya ditekan setelah kamu menyetujui", status: "pending", estimated_time: "1 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 4, title: "Follow-up Strategy", description: "Pengingat follow-up 4 hari kemudian (kamu yang mengirim follow-up)", status: "pending", estimated_time: "30 detik" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [{ skill: "Go Language", required_level: 8, user_level: 6, gap: 2 }], // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Backend Tech", level: 90, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 88, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 75, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 42000000, market_high: 60000000, market_low: 28000000, percentile: 65 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: hoursAgo(2), // posted_at = waktu lowongan dipasang
  },
  { // awal satu objek data contoh
    id: "job-002", // id = id unik data contoh
    title: "Product Manager - Fintech", // title = judul
    company: "Tokopedia", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "hybrid", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 40000000, // salary_min = gaji minimum
    salary_max: 60000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "Lead product development for our fintech initiatives. You will work cross-functionally to deliver products that impact millions of users across Indonesia.", // description = deskripsi teks
    requirements: ["4+ years in product management", "Experience in fintech/payments", "Data-driven decision making", "Strong stakeholder management", "Experience with Agile/Scrum"], // requirements = daftar persyaratan
    responsibilities: ["Define product roadmap", "Analyze user data and metrics", "Coordinate with engineering and design", "Present to leadership", "Conduct user research"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["Competitive salary", "Performance bonus", "Health & dental", "Flexible working hours", "Stock options"], // benefits = daftar tunjangan
    platform_source: "Jobstreet", // platform_source = portal asal lowongan
    match_score: 84, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 72, // acceptance_potential = skor peluang diterima
    company_culture_score: 82, // company_culture_score = skor budaya perusahaan
    growth_potential: 88, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan menyoroti pengalaman product management dan data analysis kamu. Portfolio akan di-highlight dengan case studies yang relevan dengan fintech.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "Portfolio Curation", description: "Pilih case studies yang paling relevan dengan fintech", status: "pending", estimated_time: "5 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 2, title: "CV Tailoring", description: "Highlight product metrics dan achievements", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Research & Personalize", description: "Research produk Tokopedia Pay untuk cover letter", status: "pending", estimated_time: "4 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 4, title: "Submit & Track", description: "Submit dan setup tracking untuk response", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [{ skill: "Fintech Domain", required_level: 7, user_level: 5, gap: 2 }], // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Backend Tech", level: 70, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 90, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 75, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 48000000, market_high: 70000000, market_low: 32000000, percentile: 58 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: hoursAgo(5), // posted_at = waktu lowongan dipasang
  },
  { // awal satu objek data contoh
    id: "job-003", // id = id unik data contoh
    title: "Data Analyst", // title = judul
    company: "Shopee", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "on-site", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 18000000, // salary_min = gaji minimum
    salary_max: 25000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "Analyze large datasets to provide actionable insights for business decisions. Work with SQL, Python, and visualization tools.", // description = deskripsi teks
    requirements: ["2+ years in data analysis", "Proficient in SQL and Python", "Experience with Tableau/PowerBI", "Strong analytical thinking"], // requirements = daftar persyaratan
    responsibilities: ["Analyze user behavior data", "Create dashboards and reports", "Support business decisions", "Collaborate cross-functionally"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["Competitive package", "Meal allowance", "Transport allowance", "Gym membership"], // benefits = daftar tunjangan
    platform_source: "Glints", // platform_source = portal asal lowongan
    match_score: 76, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 68, // acceptance_potential = skor peluang diterima
    company_culture_score: 75, // company_culture_score = skor budaya perusahaan
    growth_potential: 82, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan membuat CV yang menonjolkan proyek data analysis dan visualisasi kamu.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "Skills Highlight", description: "Soroti SQL, Python, dan visualization skills", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
            { step: 2, title: "Portfolio Enhancement", description: "Tambahkan link ke portfolio", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Submit", description: "Submit dengan format ATS-friendly", status: "pending", estimated_time: "1 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [ // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
      { skill: "Python Advanced", required_level: 7, user_level: 5, gap: 2 }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tableau", required_level: 6, user_level: 4, gap: 2 }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Tech", level: 60, matched: false }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 70, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 75, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 70, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 65, matched: false }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 20000000, market_high: 30000000, market_low: 14000000, percentile: 55 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: hoursAgo(8), // posted_at = waktu lowongan dipasang
  },
  { // awal satu objek data contoh
    id: "job-004", // id = id unik data contoh
    title: "UI/UX Designer", // title = judul
    company: "BCA Digital", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "on-site", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 20000000, // salary_min = gaji minimum
    salary_max: 30000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "Design intuitive and beautiful user interfaces for digital banking products.", // description = deskripsi teks
    requirements: ["3+ years in UI/UX design", "Proficient in Figma", "Experience with design systems", "Understanding of accessibility"], // requirements = daftar persyaratan
    responsibilities: ["Design user interfaces", "Create prototypes and wireframes", "Conduct user research", "Maintain design system"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["Health insurance", "Annual bonus", "Training budget", "Work-life balance"], // benefits = daftar tunjangan
    platform_source: "Kalibrr", // platform_source = portal asal lowongan
    match_score: 88, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 78, // acceptance_potential = skor peluang diterima
    company_culture_score: 85, // company_culture_score = skor budaya perusahaan
    growth_potential: 80, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan membuat portfolio showcase yang menonjolkan design thinking process kamu.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "Portfolio Curation", description: "Pilih 3 case studies terbaik", status: "pending", estimated_time: "5 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 2, title: "Design Case Study", description: "Format case study dengan struktur jelas", status: "pending", estimated_time: "4 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Brand Alignment", description: "Sesuaikan portfolio dengan estetik BCA Digital", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 4, title: "Submit Portfolio", description: "Submit CV dan portfolio link", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [], // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Tech", level: 50, matched: false }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 88, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 75, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 90, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 24000000, market_high: 35000000, market_low: 16000000, percentile: 52 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: daysAgo(1), // posted_at = waktu lowongan dipasang
  },
  { // awal satu objek data contoh
    id: "job-005", // id = id unik data contoh
    title: "DevOps Engineer", // title = judul
    company: "Traveloka", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "remote", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 30000000, // salary_min = gaji minimum
    salary_max: 45000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "Build and maintain CI/CD pipelines, manage cloud infrastructure, and ensure 99.9% uptime for our services.", // description = deskripsi teks
    requirements: ["3+ years DevOps/SRE experience", "Expert in Docker & Kubernetes", "AWS/Azure certification", "Terraform experience", "Linux administration"], // requirements = daftar persyaratan
    responsibilities: ["Manage Kubernetes clusters", "Automate deployment pipelines", "Monitor system health", "Incident response"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["Remote-first", "Unlimited PTO", "Health insurance", "Home office budget"], // benefits = daftar tunjangan
    platform_source: "LinkedIn", // platform_source = portal asal lowongan
    match_score: 80, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 75, // acceptance_potential = skor peluang diterima
    company_culture_score: 78, // company_culture_score = skor budaya perusahaan
    growth_potential: 85, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan menyusun CV yang menonjolkan pengalaman infrastruktur dan automation kamu.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "CV Optimization", description: "Highlight DevOps certifications and projects", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 2, title: "Cover Letter", description: "Generate cover letter fokus pada reliability", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Auto-Submit", description: "Submit ke portal Traveloka", status: "pending", estimated_time: "1 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [ // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
      { skill: "Terraform", required_level: 7, user_level: 4, gap: 3 }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Kubernetes", required_level: 8, user_level: 6, gap: 2 }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Tech", level: 78, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 75, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 70, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 72, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 36000000, market_high: 50000000, market_low: 25000000, percentile: 60 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: daysAgo(2), // posted_at = waktu lowongan dipasang
  },
  { // awal satu objek data contoh
    id: "job-006", // id = id unik data contoh
    title: "Frontend Engineer - React", // title = judul
    company: "Bukalapak", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "hybrid", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 25000000, // salary_min = gaji minimum
    salary_max: 38000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "Develop and maintain our React-based web application serving millions of users.", // description = deskripsi teks
    requirements: ["3+ years React experience", "TypeScript proficiency", "Experience with state management", "CSS-in-JS knowledge"], // requirements = daftar persyaratan
    responsibilities: ["Build UI components", "Optimize performance", "Write unit tests", "Code review"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["BPJS Kesehatan", "THR", "Bonus tahunan", "Asuransi"], // benefits = daftar tunjangan
    platform_source: "Jobstreet", // platform_source = portal asal lowongan
    match_score: 91, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 82, // acceptance_potential = skor peluang diterima
    company_culture_score: 80, // company_culture_score = skor budaya perusahaan
    growth_potential: 86, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan mengoptimasi CV dengan menonjolkan project React dan performa web.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "CV Optimization", description: "Soroti pengalaman frontend dan metrics", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 2, title: "Portfolio Link", description: "Tambahkan link ke project terbaik", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Cover Letter", description: "Generate cover letter tentang UI/UX", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 4, title: "Submit", description: "Submit via portal", status: "pending", estimated_time: "1 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [{ skill: "React Native", required_level: 5, user_level: 3, gap: 2 }], // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Tech", level: 95, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 88, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 90, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 30000000, market_high: 42000000, market_low: 20000000, percentile: 62 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: daysAgo(3), // posted_at = waktu lowongan dipasang
  },
  { // awal satu objek data contoh
    id: "job-007", // id = id unik data contoh
    title: "Backend Engineer - Node.js", // title = judul
    company: "Xendit", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "remote", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 28000000, // salary_min = gaji minimum
    salary_max: 42000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "Build payment infrastructure that powers thousands of businesses across Southeast Asia.", // description = deskripsi teks
    requirements: ["3+ years Node.js experience", "Experience with payment systems", "PostgreSQL expertise", "Microservices architecture"], // requirements = daftar persyaratan
    responsibilities: ["Develop payment APIs", "Design database schemas", "Write integration tests", "Document APIs"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["Remote work", "Equity", "Health insurance", "Learning stipend"], // benefits = daftar tunjangan
    platform_source: "LinkedIn", // platform_source = portal asal lowongan
    match_score: 87, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 80, // acceptance_potential = skor peluang diterima
    company_culture_score: 84, // company_culture_score = skor budaya perusahaan
    growth_potential: 92, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan menonjolkan pengalaman payment system dan Node.js kamu.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "CV Tailoring", description: "Highlight payment integration experience", status: "pending", estimated_time: "2 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 2, title: "Cover Letter", description: "Focus on fintech/payment expertise", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Submit", description: "Submit application", status: "pending", estimated_time: "1 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [], // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Tech", level: 88, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 82, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 75, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 85, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 33000000, market_high: 48000000, market_low: 22000000, percentile: 58 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: daysAgo(4), // posted_at = waktu lowongan dipasang
  },
  { // awal satu objek data contoh
    id: "job-008", // id = id unik data contoh
    title: "Mobile Engineer - Flutter", // title = judul
    company: "Blibli", // company = nama perusahaan
    location: "Jakarta", // location = lokasi
    type: "full-time", // type = jenis (misal full-time)
    workplace_type: "on-site", // workplace_type = jenis tempat kerja (remote, hybrid, onsite)
    salary_min: 22000000, // salary_min = gaji minimum
    salary_max: 35000000, // salary_max = gaji maksimum
    salary_currency: "IDR", // salary_currency = mata uang gaji
    salary_period: "monthly", // salary_period = periode gaji (bulan atau tahun)
    description: "Develop cross-platform mobile applications using Flutter for our e-commerce platform.", // description = deskripsi teks
    requirements: ["2+ years Flutter/Dart experience", "Published app on Play Store", "State management (Riverpod/BLoC)", "API integration experience"], // requirements = daftar persyaratan
    responsibilities: ["Develop Flutter apps", "Integrate REST APIs", "UI implementation", "App store deployment"], // responsibilities = daftar tanggung jawab pekerjaan
    benefits: ["Competitive salary", "BPJS", "Bonus", "Training"], // benefits = daftar tunjangan
    platform_source: "Glints", // platform_source = portal asal lowongan
    match_score: 73, // match_score = skor kecocokan 0 sampai 100
    acceptance_potential: 65, // acceptance_potential = skor peluang diterima
    company_culture_score: 72, // company_culture_score = skor budaya perusahaan
    growth_potential: 78, // growth_potential = skor potensi berkembang
    ai_strategy: "AI akan membantu menonjolkan project mobile dan app store metrics.", // ai_strategy = strategi lamaran dari AI
    ai_actions: [ // ai_actions = aksi yang disarankan AI
      { step: 1, title: "Portfolio", description: "Soroti published apps dan rating", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 2, title: "Cover Letter", description: "Generate tentang mobile expertise", status: "pending", estimated_time: "3 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
      { step: 3, title: "Submit", description: "Submit application", status: "pending", estimated_time: "1 menit" }, // title = judul; description = deskripsi teks; status = status data (misal draft, ready, submitted, pending)
    ],
    skill_gaps: [ // skill_gaps = skill yang diminta tetapi belum dimiliki pelamar
      { skill: "Flutter Advanced", required_level: 7, user_level: 4, gap: 3 }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Riverpod", required_level: 6, user_level: 3, gap: 3 }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    skill_matches: [ // skill_matches = skill pelamar yang cocok dengan lowongan
      { skill: "Tech", level: 55, matched: false }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Experience", level: 65, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Education", level: 80, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Soft Skills", level: 72, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Language", level: 70, matched: true }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
      { skill: "Tools", level: 60, matched: false }, // satu entri skill: nama skill dan tingkat kemahiran dalam angka
    ],
    salary_benchmark: { market_average: 27000000, market_high: 40000000, market_low: 18000000, percentile: 45 }, // salary_benchmark = perbandingan dengan gaji pasar
    status: "active", // status = status data (misal draft, ready, submitted, pending)
    posted_at: daysAgo(5), // posted_at = waktu lowongan dipasang
  },
];

// mockSavedJobIds: id lowongan yang dianggap sudah disimpan pengguna demo.
export const mockSavedJobIds = ["job-001", "job-003", "job-006"];

// mockApplications: lamaran contoh untuk papan Lamaran Saya.
export const mockApplications = [ // daftar data contoh, satu objek per baris atau blok
  { company_name: "Gojek", role_title: "Senior Backend Engineer", platform: "LinkedIn", status: "ATS Lolos", is_golden: true, applied_at: daysAgo(1) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
  { company_name: "Tokopedia", role_title: "Product Manager - Fintech", platform: "Jobstreet", status: "Terkirim", is_golden: false, applied_at: daysAgo(2) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
  { company_name: "Shopee", role_title: "Data Analyst", platform: "Glints", status: "Callback", is_golden: true, applied_at: daysAgo(3) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
  { company_name: "BCA Digital", role_title: "UI/UX Designer", platform: "Kalibrr", status: "Interview", is_golden: false, applied_at: daysAgo(5) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
  { company_name: "Traveloka", role_title: "DevOps Engineer", platform: "LinkedIn", status: "Terkirim", is_golden: false, applied_at: daysAgo(6) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
  { company_name: "Bukalapak", role_title: "Frontend Engineer", platform: "Jobstreet", status: "Ditolak", is_golden: false, applied_at: daysAgo(8) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
  { company_name: "Xendit", role_title: "Backend Engineer", platform: "LinkedIn", status: "ATS Lolos", is_golden: true, applied_at: daysAgo(9) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
  { company_name: "Blibli", role_title: "Mobile Engineer", platform: "Glints", status: "Manual", is_golden: false, applied_at: daysAgo(10) }, // platform = portal tujuan; status = status data (misal draft, ready, submitted, pending)
];

// generateCoverLetter: membuat surat lamaran contoh dari judul dan perusahaan (templat teks, bukan AI sungguhan).
function generateCoverLetter(jobTitle: string, company: string): string {
  // Templat surat lamaran contoh: teks tetap dengan nama perusahaan dan posisi disisipkan lewat ${...} (template literal); isi baris di bawah adalah teks surat itu.
  return `Dear Hiring Manager at ${company},

I am writing to express my strong interest in the ${jobTitle} position. With my background in software engineering and hands-on experience with modern technologies, I am excited about the opportunity to contribute to ${company}'s innovative projects.

In my current role, I have developed key technical skills and delivered impactful results. My expertise in full-stack development, system design, and team collaboration directly aligns with your requirements.

I am eager to bring my unique perspective and dedication to your team.

Best regards,
Demo User`;
}

// generateAiNotes: membuat catatan strategi contoh (teks tetap, bukan hasil AI).
function generateAiNotes(jobTitle: string, company: string): string {
  // Templat catatan strategi contoh: teks tetap bertema analisis AI (bukan hasil panggilan model sungguhan); isinya baris-baris di bawah.
  return `AI STRATEGY ANALYSIS:

RECOMMENDED APPROACH:
1. Emphasize technical expertise in cover letter
2. Reference previous experience as proof of capability
3. Address any gaps with learning initiatives
4. Follow up in 3-5 business days if no response

TONE: professional
ESTIMATED SUCCESS RATE: 82%`;
}

// mockAIApplications: draf lamaran AI contoh (surat, CV, skill, strategi).
export const mockAIApplications = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "app-001", user_id: MOCK_USER_ID, job_id: "job-001", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: { summary: "Experienced backend engineer with 5+ years..." }, // optimized_cv = ringkasan CV hasil optimasi AI; summary = ringkasan
    cover_letter: generateCoverLetter("Senior Backend Engineer", "Gojek"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["Go", "Node.js", "PostgreSQL", "Redis"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("Senior Backend Engineer", "Gojek"), // ai_notes = catatan analisis AI
    status: "submitted" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: daysAgo(1), // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: daysAgo(-3), // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: null, // company_response = balasan perusahaan
    response_received_at: null, // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(1), // created_at = waktu data dibuat
    updated_at: daysAgo(1), // updated_at = waktu data terakhir diubah
    jobs: { title: "Senior Backend Engineer", company: "Gojek" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-002", user_id: MOCK_USER_ID, job_id: "job-002", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("Product Manager - Fintech", "Tokopedia"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["Product Management", "Fintech", "Data Analysis"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("Product Manager - Fintech", "Tokopedia"), // ai_notes = catatan analisis AI
    status: "submitted" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: daysAgo(2), // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: daysAgo(-2), // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: true, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: "Thank you for your application. We will review and get back to you.", // company_response = balasan perusahaan
    response_received_at: daysAgo(1), // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(2), // created_at = waktu data dibuat
    updated_at: daysAgo(1), // updated_at = waktu data terakhir diubah
    jobs: { title: "Product Manager - Fintech", company: "Tokopedia" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-003", user_id: MOCK_USER_ID, job_id: "job-003", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("Data Analyst", "Shopee"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["SQL", "Python", "Tableau"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("Data Analyst", "Shopee"), // ai_notes = catatan analisis AI
    status: "responded" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: daysAgo(5), // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: null, // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: "We'd like to invite you for an interview.", // company_response = balasan perusahaan
    response_received_at: daysAgo(2), // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(5), // created_at = waktu data dibuat
    updated_at: daysAgo(2), // updated_at = waktu data terakhir diubah
    jobs: { title: "Data Analyst", company: "Shopee" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-004", user_id: MOCK_USER_ID, job_id: "job-004", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("UI/UX Designer", "BCA Digital"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["Figma", "Design Systems", "User Research"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("UI/UX Designer", "BCA Digital"), // ai_notes = catatan analisis AI
    status: "draft" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: null, // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: null, // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: null, // company_response = balasan perusahaan
    response_received_at: null, // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(1), // created_at = waktu data dibuat
    updated_at: daysAgo(1), // updated_at = waktu data terakhir diubah
    jobs: { title: "UI/UX Designer", company: "BCA Digital" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-005", user_id: MOCK_USER_ID, job_id: "job-005", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("DevOps Engineer", "Traveloka"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["Docker", "Kubernetes", "AWS"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("DevOps Engineer", "Traveloka"), // ai_notes = catatan analisis AI
    status: "ready" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: null, // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: null, // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: null, // company_response = balasan perusahaan
    response_received_at: null, // response_received_at = waktu perusahaan membalas
    created_at: hoursAgo(12), // created_at = waktu data dibuat
    updated_at: hoursAgo(12), // updated_at = waktu data terakhir diubah
    jobs: { title: "DevOps Engineer", company: "Traveloka" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-006", user_id: MOCK_USER_ID, job_id: "job-006", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("Frontend Engineer - React", "Bukalapak"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["React", "TypeScript", "CSS-in-JS"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("Frontend Engineer - React", "Bukalapak"), // ai_notes = catatan analisis AI
    status: "submitted" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: daysAgo(3), // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: daysAgo(1), // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: null, // company_response = balasan perusahaan
    response_received_at: null, // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(3), // created_at = waktu data dibuat
    updated_at: daysAgo(3), // updated_at = waktu data terakhir diubah
    jobs: { title: "Frontend Engineer - React", company: "Bukalapak" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-007", user_id: MOCK_USER_ID, job_id: "job-007", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("Backend Engineer - Node.js", "Xendit"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["Node.js", "PostgreSQL", "Microservices"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("Backend Engineer - Node.js", "Xendit"), // ai_notes = catatan analisis AI
    status: "responded" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: daysAgo(7), // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: null, // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: "We have reviewed your application and would like to proceed.", // company_response = balasan perusahaan
    response_received_at: daysAgo(3), // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(7), // created_at = waktu data dibuat
    updated_at: daysAgo(3), // updated_at = waktu data terakhir diubah
    jobs: { title: "Backend Engineer - Node.js", company: "Xendit" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-008", user_id: MOCK_USER_ID, job_id: "job-008", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("Mobile Engineer - Flutter", "Blibli"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["Flutter", "Dart", "REST APIs"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("Mobile Engineer - Flutter", "Blibli"), // ai_notes = catatan analisis AI
    status: "closed" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: daysAgo(10), // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: null, // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: "Position has been filled.", // company_response = balasan perusahaan
    response_received_at: daysAgo(5), // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(10), // created_at = waktu data dibuat
    updated_at: daysAgo(5), // updated_at = waktu data terakhir diubah
    jobs: { title: "Mobile Engineer - Flutter", company: "Blibli" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
  { // awal satu objek data contoh
    id: "app-009", user_id: MOCK_USER_ID, job_id: "job-001", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); job_id = id lowongan terkait
    optimized_cv: {}, // optimized_cv = ringkasan CV hasil optimasi AI
    cover_letter: generateCoverLetter("Senior Backend Engineer", "Gojek"), // cover_letter = isi surat lamaran contoh
    tailored_skills: ["Go", "Distributed Systems"], // tailored_skills = skill yang disorot AI untuk lowongan ini
    ai_notes: generateAiNotes("Senior Backend Engineer", "Gojek"), // ai_notes = catatan analisis AI
    status: "follow_up" as const, // status = status data (misal draft, ready, submitted, pending)
    submitted_at: daysAgo(14), // submitted_at = waktu lamaran dikirim
    follow_up_scheduled: daysAgo(7), // follow_up_scheduled = jadwal tindak lanjut
    follow_up_sent: false, // follow_up_sent = apakah pesan tindak lanjut sudah dikirim
    company_response: null, // company_response = balasan perusahaan
    response_received_at: null, // response_received_at = waktu perusahaan membalas
    created_at: daysAgo(14), // created_at = waktu data dibuat
    updated_at: daysAgo(7), // updated_at = waktu data terakhir diubah
    jobs: { title: "Senior Backend Engineer", company: "Gojek" }, // jobs = data lowongan terkait (hasil join); title = judul; company = nama perusahaan
  },
];

// mockApprovals: permintaan persetujuan contoh di halaman Persetujuan.
export const mockApprovals = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "apr-001", // id = id unik data contoh
    job_title: "Senior Backend Engineer", // job_title = judul lowongan
    company: "Gojek", // company = nama perusahaan
    platform: "LinkedIn", // platform = portal tujuan
    status: "pending", // status = status data (misal draft, ready, submitted, pending)
    expires_at: daysAgo(-2), // expires_at = waktu kedaluwarsa
    created_at: daysAgo(-3), // created_at = waktu data dibuat
    reviewed_at: null, // reviewed_at = waktu ditinjau
    rejection_reason: null, // rejection_reason = alasan penolakan
    cover_letter: generateCoverLetter("Senior Backend Engineer", "Gojek"), // cover_letter = isi surat lamaran contoh
    answers: [ // answers = jawaban pertanyaan formulir
      { question: "Why do you want to work at Gojek?", answer: "I am passionate about solving problems at scale...", confidence: 0.92, needs_review: false }, // satu pasang pertanyaan formulir dan jawaban contoh dengan tingkat keyakinan
      { question: "Describe your experience with microservices", answer: "I have designed and implemented microservices...", confidence: 0.88, needs_review: false }, // satu pasang pertanyaan formulir dan jawaban contoh dengan tingkat keyakinan
    ],
    resume_url: null, // resume_url = tautan CV
  },
  { // awal satu objek data contoh
    id: "apr-002", // id = id unik data contoh
    job_title: "Product Manager - Fintech", // job_title = judul lowongan
    company: "Tokopedia", // company = nama perusahaan
    platform: "Jobstreet", // platform = portal tujuan
    status: "pending", // status = status data (misal draft, ready, submitted, pending)
    expires_at: daysAgo(-5), // expires_at = waktu kedaluwarsa
    created_at: daysAgo(-6), // created_at = waktu data dibuat
    reviewed_at: null, // reviewed_at = waktu ditinjau
    rejection_reason: null, // rejection_reason = alasan penolakan
    cover_letter: generateCoverLetter("Product Manager - Fintech", "Tokopedia"), // cover_letter = isi surat lamaran contoh
    answers: [ // answers = jawaban pertanyaan formulir
      { question: "What is your experience in fintech?", answer: "I have led product development...", confidence: 0.75, needs_review: true }, // satu pasang pertanyaan formulir dan jawaban contoh dengan tingkat keyakinan
    ],
    resume_url: null, // resume_url = tautan CV
  },
  { // awal satu objek data contoh
    id: "apr-003", // id = id unik data contoh
    job_title: "Data Analyst", // job_title = judul lowongan
    company: "Shopee", // company = nama perusahaan
    platform: "Glints", // platform = portal tujuan
    status: "pending", // status = status data (misal draft, ready, submitted, pending)
    expires_at: daysAgo(-1), // expires_at = waktu kedaluwarsa
    created_at: daysAgo(-4), // created_at = waktu data dibuat
    reviewed_at: null, // reviewed_at = waktu ditinjau
    rejection_reason: null, // rejection_reason = alasan penolakan
    cover_letter: generateCoverLetter("Data Analyst", "Shopee"), // cover_letter = isi surat lamaran contoh
    answers: [ // answers = jawaban pertanyaan formulir
      { question: "What data tools are you proficient in?", answer: "I am proficient in SQL, Python...", confidence: 0.95, needs_review: false }, // satu pasang pertanyaan formulir dan jawaban contoh dengan tingkat keyakinan
      { question: "Describe a challenging data problem", answer: "At my previous company...", confidence: 0.70, needs_review: true }, // satu pasang pertanyaan formulir dan jawaban contoh dengan tingkat keyakinan
    ],
    resume_url: null, // resume_url = tautan CV
  },
];

// mockApprovalHistory: riwayat persetujuan contoh.
export const mockApprovalHistory = [ // daftar data contoh, satu objek per baris atau blok
  { id: "apr-h1", job_title: "Frontend Engineer", company: "Bukalapak", status: "approved", created_at: daysAgo(10), reviewed_at: daysAgo(9) }, // id = id unik data contoh; job_title = judul lowongan; company = nama perusahaan; status = status data (misal draft, ready, submitted, pending); created_at = waktu data dibuat
  { id: "apr-h2", job_title: "Backend Engineer", company: "Xendit", status: "rejected", created_at: daysAgo(14), reviewed_at: daysAgo(13), rejection_reason: "Need more experience with payment systems" }, // id = id unik data contoh; job_title = judul lowongan; company = nama perusahaan; status = status data (misal draft, ready, submitted, pending); created_at = waktu data dibuat
];

// mockAutomationSettings: pengaturan otomasi contoh.
export const mockAutomationSettings = { // satu objek data contoh
  first_name: "Demo", // first_name = nama depan
  last_name: "User", // last_name = nama belakang
  phone_number: "+6281234567890", // phone_number = nomor telepon
  current_city: "Jakarta", // current_city = kota saat ini
  street: "Jl. Sudirman No. 123", // street = jalan
  state: "DKI Jakarta", // state = provinsi atau negara bagian
  zipcode: "10220", // zipcode = kode pos
  country: "Indonesia", // country = negara
  ethnicity: "", // ethnicity = etnis (isian formulir)
  gender: "male", // gender = jenis kelamin (isian formulir)
  disability_status: "", // disability_status = status disabilitas (isian formulir)
  veteran_status: "", // veteran_status = status veteran (isian formulir)
  years_of_experience: "5", // years_of_experience = lama pengalaman (tahun)
  require_visa: "no", // require_visa = butuh sponsor visa atau tidak
  website: "https://demo-user.com", // website = situs web
  linkedin_url: "https://linkedin.com/in/demo-user", // linkedin_url = tautan LinkedIn
  us_citizenship: "no", // us_citizenship = status kewarganegaraan AS (isian formulir)
  desired_salary: 40000000, // desired_salary = gaji yang diinginkan
  current_ctc: 30000000, // current_ctc = gaji saat ini
  notice_period: 30, // notice_period = masa pemberitahuan
  linkedin_headline: "Senior Full Stack Engineer", // linkedin_headline = judul profil LinkedIn
  linkedin_summary: "Passionate engineer building scalable solutions.", // linkedin_summary = ringkasan LinkedIn
  cover_letter: "", // cover_letter = isi surat lamaran contoh
  recent_employer: "Tech Company Inc.", // recent_employer = perusahaan terakhir
  confidence_level: "high", // confidence_level = tingkat keyakinan
  search_keywords: ["software engineer", "backend", "full stack"], // search_keywords = kata kunci pencarian
  search_location: "Jakarta", // search_location = lokasi pencarian
  experience_level_filter: ["mid", "senior"], // experience_level_filter = filter level pengalaman
  job_type_filter: ["full-time"], // job_type_filter = filter tipe pekerjaan
  work_type_filter: ["hybrid", "remote"], // work_type_filter = filter jenis kerja
  easy_apply_only: false, // easy_apply_only = hanya lowongan lamar mudah
  blacklist_companies: [], // blacklist_companies = perusahaan yang dihindari
  blacklist_words: ["intern", "junior"], // blacklist_words = kata yang dihindari
  whitelist_words: ["senior", "lead"], // whitelist_words = kata yang diprioritaskan
  pause_before_submit: true, // pause_before_submit = berhenti sebelum kirim
  pause_at_failed_question: true, // pause_at_failed_question = berhenti saat ada pertanyaan gagal
  overwrite_previous_answers: false, // overwrite_previous_answers = timpa jawaban lama
  ai_provider: "openai", // ai_provider = penyedia AI
  ai_model: "gpt-4", // ai_model = model AI
};

// mockLinkedInStatus: status sesi LinkedIn contoh.
export const mockLinkedInStatus = { // satu objek data contoh
  hasSession: true, // hasSession = sudah punya sesi
  isValid: true, // isValid = sesi masih valid
  lastUsed: daysAgo(0), // lastUsed = terakhir dipakai
  expiresAt: daysAgo(-30), // expiresAt = waktu kedaluwarsa
};

// mockRateLimits: batas laju contoh.
export const mockRateLimits = { // satu objek data contoh
  quota: { // quota = kuota
    daily_limit: 20, // daily_limit = batas harian
    daily_used: 3, // daily_used = terpakai hari ini
    daily_remaining: 17, // daily_remaining = sisa hari ini
  },
  platforms: { // platforms = daftar portal
    linkedin: { limit: 30, used: 5, remaining: 25 }, // linkedin = data LinkedIn
    jobstreet: { limit: 20, used: 2, remaining: 18 }, // jobstreet = data portal JobStreet
    greenhouse: { limit: 100, used: 0, remaining: 100 }, // greenhouse = data portal Greenhouse
  },
};

// mockPlatforms: daftar portal contoh dan status sesinya.
export const mockPlatforms = [ // daftar data contoh, satu objek per baris atau blok
  { id: "greenhouse", name: "Greenhouse", enabled: true, type: "api" }, // id = id unik data contoh; name = nama; type = jenis (misal full-time)
  { id: "lever", name: "Lever", enabled: true, type: "api" }, // id = id unik data contoh; name = nama; type = jenis (misal full-time)
  { id: "ashby", name: "Ashby", enabled: true, type: "api" }, // id = id unik data contoh; name = nama; type = jenis (misal full-time)
  { id: "workable", name: "Workable", enabled: true, type: "api" }, // id = id unik data contoh; name = nama; type = jenis (misal full-time)
  { id: "linkedin", name: "LinkedIn", enabled: true, type: "browser" }, // id = id unik data contoh; name = nama; type = jenis (misal full-time)
  { id: "jobstreet", name: "JobStreet", enabled: true, type: "browser" }, // id = id unik data contoh; name = nama; type = jenis (misal full-time)
];

// mockWorkExperiences: pengalaman kerja contoh untuk halaman Profil.
export const mockWorkExperiences = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "exp-001", user_id: MOCK_USER_ID, company_name: "Tech Company Inc.", role_title: "Senior Full Stack Engineer", // id = id unik data contoh; user_id = id pemilik data (pengguna demo)
    employment_type: "full-time", location_type: "hybrid", start_date: "2022-03-01", end_date: null, // employment_type = jenis kontrak kerja
    is_current: true, description: "Leading development of microservices architecture and mentoring junior engineers.", // is_current = masih berlangsung; description = deskripsi teks
    achievements: ["Reduced API response time by 40%", "Migrated 10+ services to Kubernetes", "Led team of 5 engineers"], // achievements = daftar pencapaian
    skills_used: ["TypeScript", "Go", "PostgreSQL", "Kubernetes"], // skills_used = skill yang dipakai
    company_size: "200-500", industry: "Technology", created_at: daysAgo(365), updated_at: daysAgo(1), // company_size = ukuran perusahaan; created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
  { // awal satu objek data contoh
    id: "exp-002", user_id: MOCK_USER_ID, company_name: "StartupXYZ", role_title: "Full Stack Developer", // id = id unik data contoh; user_id = id pemilik data (pengguna demo)
    employment_type: "full-time", location_type: "remote", start_date: "2020-06-01", end_date: "2022-02-28", // employment_type = jenis kontrak kerja
    is_current: false, description: "Built and maintained React/Node.js applications from scratch.", // is_current = masih berlangsung; description = deskripsi teks
    achievements: ["Developed MVP that secured Series A funding", "Built real-time analytics dashboard", "Implemented CI/CD pipeline"], // achievements = daftar pencapaian
    skills_used: ["React", "Node.js", "MongoDB", "Docker"], // skills_used = skill yang dipakai
    company_size: "10-50", industry: "Technology", created_at: daysAgo(730), updated_at: daysAgo(365), // company_size = ukuran perusahaan; created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
];

// mockEducation: riwayat pendidikan contoh.
export const mockEducation = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "edu-001", user_id: MOCK_USER_ID, institution: "Universitas Indonesia", degree: "Bachelor", field_of_study: "Computer Science", // id = id unik data contoh; user_id = id pemilik data (pengguna demo)
    start_year: 2016, end_year: 2020, is_current: false, gpa: 3.6, max_gpa: 4.0, // start_year = tahun mulai; is_current = masih berlangsung
    description: "Focused on software engineering and distributed systems.", created_at: daysAgo(1500), updated_at: daysAgo(365), // description = deskripsi teks; created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
];

// mockCertifications: sertifikasi contoh.
export const mockCertifications = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "cert-001", user_id: MOCK_USER_ID, name: "AWS Solutions Architect", issuer: "Amazon", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama
    issue_date: "2023-06-15", expiry_date: "2026-06-15", credential_id: "AWS-12345", // issue_date = tanggal terbit
    credential_url: "https://aws.amazon.com/verify", is_verified: true, category: "Cloud", // credential_url = tautan kredensial; category = kategori
    created_at: daysAgo(365), updated_at: daysAgo(365), // created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
  { // awal satu objek data contoh
    id: "cert-002", user_id: MOCK_USER_ID, name: "CKAD", issuer: "CNCF", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama
    issue_date: "2024-01-20", expiry_date: null, credential_id: "CKAD-67890", // issue_date = tanggal terbit
    credential_url: null, is_verified: true, category: "Kubernetes", // credential_url = tautan kredensial; category = kategori
    created_at: daysAgo(120), updated_at: daysAgo(120), // created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
];

export const mockProjects = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "proj-001", user_id: MOCK_USER_ID, title: "E-commerce Platform", description: "Full-stack e-commerce platform serving 100k+ daily users.", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); title = judul; description = deskripsi teks
    role: "Lead Developer", tech_stack: ["React", "Node.js", "PostgreSQL", "Redis"], project_url: "https://example.com", // role = peran
    repo_url: "https://demo-user.com/project/ecommerce", image_url: null, start_date: "2023-01-01", end_date: "2023-06-30", // repo_url = tautan repositori
    is_featured: true, impact_metrics: { users: "100k+", revenue: "$500k+" }, created_at: daysAgo(500), updated_at: daysAgo(200), // is_featured = ditandai unggulan; created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
  { // awal satu objek data contoh
    id: "proj-002", user_id: MOCK_USER_ID, title: "Real-time Dashboard", description: "Analytics dashboard with real-time data processing.", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); title = judul; description = deskripsi teks
    role: "Backend Engineer", tech_stack: ["Go", "WebSocket", "Redis", "React"], project_url: null, // role = peran
    repo_url: "https://demo-user.com/project/dashboard", image_url: null, start_date: "2024-01-01", end_date: "2024-03-31", // repo_url = tautan repositori
    is_featured: false, impact_metrics: { data_points: "1M+/day" }, created_at: daysAgo(100), updated_at: daysAgo(50), // is_featured = ditandai unggulan; created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
];

export const mockAchievements = [ // daftar data contoh, satu objek per baris atau blok
  { // awal satu objek data contoh
    id: "ach-001", user_id: MOCK_USER_ID, title: "Best Innovation Award", description: "Won company-wide innovation award for microservices migration.", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); title = judul; description = deskripsi teks
    category: "award", issuer: "Tech Company Inc.", achievement_date: "2024-01-01", url: null, is_featured: true, // category = kategori; is_featured = ditandai unggulan
    created_at: daysAgo(100), updated_at: daysAgo(100), // created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
  { // awal satu objek data contoh
    id: "ach-002", user_id: MOCK_USER_ID, title: "Open Source Contributor", description: "Contributed to 5 open source projects.", // id = id unik data contoh; user_id = id pemilik data (pengguna demo); title = judul; description = deskripsi teks
    category: "community", issuer: null, achievement_date: null, url: "https://demo-user.com", is_featured: false, // category = kategori; is_featured = ditandai unggulan
    created_at: daysAgo(200), updated_at: daysAgo(200), // created_at = waktu data dibuat; updated_at = waktu data terakhir diubah
  },
];

export const mockUserSkills = [ // daftar data contoh, satu objek per baris atau blok
  { id: "sk-001", user_id: MOCK_USER_ID, name: "TypeScript", category: "language", proficiency_level: 5, years_experience: 5, is_verified: false, source: "self", created_at: daysAgo(365), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-002", user_id: MOCK_USER_ID, name: "React", category: "framework", proficiency_level: 5, years_experience: 5, is_verified: false, source: "self", created_at: daysAgo(365), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-003", user_id: MOCK_USER_ID, name: "Node.js", category: "runtime", proficiency_level: 4, years_experience: 4, is_verified: false, source: "self", created_at: daysAgo(365), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-004", user_id: MOCK_USER_ID, name: "Go", category: "language", proficiency_level: 4, years_experience: 3, is_verified: false, source: "self", created_at: daysAgo(365), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-005", user_id: MOCK_USER_ID, name: "PostgreSQL", category: "database", proficiency_level: 4, years_experience: 4, is_verified: false, source: "self", created_at: daysAgo(365), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-006", user_id: MOCK_USER_ID, name: "Docker", category: "tool", proficiency_level: 4, years_experience: 3, is_verified: false, source: "self", created_at: daysAgo(365), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-007", user_id: MOCK_USER_ID, name: "Kubernetes", category: "orchestration", proficiency_level: 3, years_experience: 2, is_verified: false, source: "self", created_at: daysAgo(200), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-008", user_id: MOCK_USER_ID, name: "AWS", category: "cloud", proficiency_level: 3, years_experience: 3, is_verified: false, source: "self", created_at: daysAgo(200), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-009", user_id: MOCK_USER_ID, name: "Python", category: "language", proficiency_level: 3, years_experience: 2, is_verified: false, source: "self", created_at: daysAgo(150), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
  { id: "sk-010", user_id: MOCK_USER_ID, name: "GraphQL", category: "api", proficiency_level: 3, years_experience: 2, is_verified: false, source: "self", created_at: daysAgo(150), updated_at: daysAgo(1) }, // id = id unik data contoh; user_id = id pemilik data (pengguna demo); name = nama; category = kategori; created_at = waktu data dibuat
];

export const mockFullProfile = { // satu objek data contoh
  profile: mockProfile, // profile = objek profil
  workExperiences: mockWorkExperiences, // workExperiences = daftar pengalaman kerja
  education: mockEducation, // education = riwayat pendidikan
  certifications: mockCertifications, // certifications = daftar sertifikasi
  projects: mockProjects, // projects = daftar proyek
  achievements: mockAchievements, // achievements = daftar pencapaian
  skills: mockUserSkills, // skills = daftar skill
  events: [], // events = daftar peristiwa
};

/** Pratinjau impor PDF LinkedIn untuk mode demo. Tokoh dan perusahaannya fiktif; sebagian sengaja sama dengan profil demo supaya "Sudah ada" terlihat. */
export const mockLinkedInImportPreview = { // satu objek data contoh
  profile: { full_name: "Demo User", current_title: "Senior Full Stack Engineer", location: "Jakarta, Indonesia", linkedin_url: "https://www.linkedin.com/in/demo-user" }, // profile = objek profil; full_name = nama lengkap; current_title = jabatan saat ini; location = lokasi; linkedin_url = tautan LinkedIn
  experiences: [ // experiences = daftar pengalaman
    { company_name: "Tech Company Inc.", role_title: "Senior Full Stack Engineer", employment_type: "full-time", location_type: "hybrid", start_date: "2022-03-01", end_date: null, is_current: true, description: null, notes: [] }, // employment_type = jenis kontrak kerja; is_current = masih berlangsung; description = deskripsi teks
    { company_name: "Agensi Digital Contoh", role_title: "Frontend Developer", employment_type: "full-time", location_type: "on-site", start_date: "2018-07-01", end_date: "2020-05-01", is_current: false, description: "Membangun antarmuka web untuk klien ritel.", notes: [] }, // employment_type = jenis kontrak kerja; is_current = masih berlangsung; description = deskripsi teks
  ],
  education: [ // education = riwayat pendidikan
    { institution: "Universitas Indonesia", degree: "Bachelor", field_of_study: "Computer Science", start_year: 2016, end_year: 2020, is_current: false, notes: [] }, // start_year = tahun mulai; is_current = masih berlangsung
    { institution: "Sekolah Menengah Atas Contoh 1", degree: "SMA", field_of_study: "IPA", start_year: 2013, end_year: 2016, is_current: false, notes: [] }, // start_year = tahun mulai; is_current = masih berlangsung
  ],
  certifications: [{ name: "Google Data Analytics Professional Certificate", issuer: "" }], // certifications = daftar sertifikasi; name = nama
  // Judul di PDF LinkedIn terpotong beberapa baris; di pratinjau sudah digabung. Item pertama sudah ada di mockAchievements ("Sudah ada").
  achievements: [ // achievements = daftar pencapaian
    { title: "Best Innovation Award", category: "award", issuer: "Tech Company Inc.", achievement_date: "2024-01-01", description: null, notes: ["Hanya tahun yang tercantum di PDF, tanggal diisi 1 Januari."] }, // title = judul; category = kategori; description = deskripsi teks
    { title: "Juara 2 Lomba Karya Tulis Ilmiah (Nasional)", category: "award", issuer: null, achievement_date: "2023-01-01", description: null, notes: ["Hanya tahun yang tercantum di PDF, tanggal diisi 1 Januari."] }, // title = judul; category = kategori; description = deskripsi teks
    { title: "Analisis Sentimen Ulasan Aplikasi Transportasi Daring Menggunakan Metode Naive Bayes", category: "publication", issuer: null, achievement_date: null, description: null, notes: [] }, // title = judul; category = kategori; description = deskripsi teks
  ],
  skills: [ // skills = daftar skill
    { name: "TypeScript", category: "technical", proficiency_level: 3 }, // name = nama; category = kategori
    { name: "Next.js", category: "technical", proficiency_level: 3 }, // name = nama; category = kategori
    { name: "Indonesian", category: "language", proficiency_level: 5 }, // name = nama; category = kategori
    { name: "English", category: "language", proficiency_level: 4 }, // name = nama; category = kategori
  ],
  meta: { method: "ai", model: "demo", pages: 2, truncated: false, dropped: { experiences: 0, education: 0, certifications: 0, achievements: 0, skills: 0 } }, // meta = metadata; experiences = daftar pengalaman; education = riwayat pendidikan; certifications = daftar sertifikasi; achievements = daftar pencapaian
  warnings: [], // warnings = daftar peringatan
};

export const mockAiAnalysis = { // satu objek data contoh
  coverLetter: generateCoverLetter("Senior Backend Engineer", "Gojek"), // coverLetter = surat lamaran (nama camelCase)
  optimizedCV: { // optimizedCV = hasil CV optimasi (nama camelCase)
    summary: "Experienced software engineer with expertise in full-stack development and distributed systems.", // summary = ringkasan
    highlighted_skills: ["TypeScript", "React", "Node.js", "Go"], // highlighted_skills = skill yang disorot
    relevant_experiences: [{ company: "Tech Company Inc.", role: "Senior Full Stack Engineer", highlights: ["Reduced API response time by 40%"] }], // relevant_experiences = pengalaman yang relevan; company = nama perusahaan; role = peran
    education_summary: "Bachelor in Computer Science from Universitas Indonesia", // education_summary = ringkasan pendidikan
    certifications: ["AWS Solutions Architect", "CKAD"], // certifications = daftar sertifikasi
  },
  tailoredSkills: ["TypeScript", "React", "Node.js", "Go", "PostgreSQL"], // tailoredSkills = skill yang disorot AI (nama camelCase)
  aiNotes: generateAiNotes("Senior Backend Engineer", "Gojek"), // aiNotes = catatan AI (nama camelCase)
};
