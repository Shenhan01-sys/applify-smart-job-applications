// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/boardLayout.test.ts) | E2E BELUM
/**
 * Tata letak kolom papan Lamaran Saya (REQ-049, permintaan Hans 3 Des 2026): kolom tidak boleh memanjang ke bawah
 * mengikuti jumlah kartu. Tinggi kolom dibatasi tinggi layar (dvh, supaya bilah alamat ponsel/tablet ikut dihitung),
 * dengan batas bawah 20rem agar layar pendek tetap punya ruang lepas kartu. Kepala kolom tidak ikut digulir;
 * hanya daftar kartunya yang punya bilah gulir sendiri.
 */
export const BOARD_COLUMN_MAX_HEIGHT = "max-h-[max(20rem,calc(100dvh-7rem))]";

export const BOARD_COLUMN_CLASS = `flex min-h-[12rem] ${BOARD_COLUMN_MAX_HEIGHT} flex-col rounded-2xl border p-2 transition-colors`;

/** min-h-0 wajib: tanpa itu anak flex tidak mau menyusut di bawah tinggi isinya dan overflow tidak pernah terjadi. */
export const BOARD_LIST_CLASS = "mt-1 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-0.5 [scrollbar-width:thin]";
