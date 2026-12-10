/*
 * ===========================================================================
 * greenCareerUi.ts : teks pemberitahuan di halaman Karier Hijau (/green-career)
 * ===========================================================================
 *
 * PERAN FILE
 * Halaman Karier Hijau menampilkan lowongan di bidang lingkungan, energi terbarukan, dan keberlanjutan. Jumlahnya
 * sengaja sedikit karena disaring ketat. File kecil ini menyediakan judul dan isi kotak pemberitahuan yang
 * menjelaskan hal itu kepada pengguna, dan membedakan dua keadaan: daftar kosong dan daftar berisi.
 * Isinya fungsi murni (tanpa jaringan, tanpa React), sehingga mudah diuji (tests/greenCareerUi.test.ts).
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil src/routes/green-career.tsx: greenCareerListNotice(0) untuk keadaan "belum ada lowongan",
 *     greenCareerListNotice(shownJobs.length) untuk kotak di atas daftar.
 *   - Penyaringan lowongannya sendiri bukan di sini, tetapi di src/lib/greenEvidence.ts (fungsi hasGreenEvidence):
 *     lowongan hanya tampil bila judul atau deskripsinya sendiri memuat istilah lingkungan.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip helper atau file lang (resources/lang) di Laravel yang menyimpan teks tampilan, dengan sedikit logika pilihan
 * (kosong vs berisi), mirip `trans_choice()`.
 *
 * DAFTAR ISI
 *   GreenCareerListNotice : tipe { title, body }
 *   greenCareerListNotice : memilih teks sesuai jumlah lowongan
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa daftar Karier Hijau sedikit?
 * J: Disengaja. Lowongan wajib punya bukti topik lingkungan di judul atau deskripsinya sendiri (hasGreenEvidence), bukan
 *    sekadar ditebak dari nama perusahaan. Kotak pemberitahuan ini menjelaskan hal itu agar pengguna tidak mengira
 *    sistem rusak.
 * T: Apakah tombol Ikuti Asesmen mengirim lamaran?
 * J: Tidak. Teks pada kotak menyatakan asesmen hanya menilai kesiapan pengguna dan tidak mengirim lamaran.
 */

/**
 * Ringkasan status daftar lowongan Karier Hijau untuk tampilan UI.
 * Daftar di halaman /green-career sengaja disaring ketat oleh hasGreenEvidence (judul/deskripsi wajib
 * memuat bukti topik lingkungan/EBT), sehingga jumlahnya sedikit tetapi terverifikasi. Pesan ini membantu
 * peserta UAT memahami bahwa daftar yang sedikit memang disengaja dan asesmen tidak mengirim lamaran.
 */
export interface GreenCareerListNotice {
  title: string; // judul pemberitahuan
  body: string; // isi pemberitahuan
}

/*
 * greenCareerListNotice
 * Tujuan: memilih judul dan isi kotak pemberitahuan sesuai jumlah lowongan hijau yang tampil.
 * Parameter: count = jumlah lowongan yang sedang ditampilkan (green-career.tsx mengoper 0 untuk keadaan kosong).
 * Nilai kembali: { title, body }, dua string siap tampil.
 * Langkah: (1) count 0 atau kurang -> teks "belum ada" + saran muat ulang atau cari di halaman Lowongan;
 *   (2) selain itu -> judul dengan angka disisipkan ("Menampilkan N lowongan ...") + penjelasan penyaringan.
 * Kasus tepi: count negatif diperlakukan sama dengan 0 (`<= 0`).
 * Efek samping: tidak ada.
 * Kalau diubah: teks ini dibaca langsung oleh tes (tests/greenCareerUi.test.ts) dan oleh pengguna UAT; mengganti
 *   kata kuncinya bisa membuat tes gagal.
 */
export function greenCareerListNotice(count: number): GreenCareerListNotice {
  if (count <= 0) { // tidak ada lowongan terverifikasi:
    return { // pemberitahuan kosong
      title: "Belum ada lowongan karier hijau terverifikasi saat ini", // judul bila kosong
      body: "Halaman ini hanya menampilkan lowongan yang judul atau deskripsinya secara eksplisit memuat topik lingkungan, energi terbarukan, atau keberlanjutan. Kamu bisa memuat ulang daftar atau mencari lowongan lain di halaman Lowongan.", // isi bila kosong
    };
  }
  // Tanda kutip balik (template literal) memungkinkan menyisipkan nilai dengan ${count}, seperti "...{$count}..." di PHP.
  return {
    title: `Menampilkan ${count} lowongan karier hijau terverifikasi`, // judul dengan jumlah lowongan
    body: "Hanya lowongan yang secara eksplisit memuat topik lingkungan, energi terbarukan, atau keberlanjutan di judul atau deskripsinya yang ditampilkan di sini. Pilih salah satu kartu lalu tekan Ikuti Asesmen untuk menilai kesiapanmu — asesmen ini tidak mengirim lamaran.", // isi penjelasan kriteria
  };
}
