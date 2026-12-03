import { HELP_EXTRA_FAQ, HELP_FAQ } from "./helpContent";
import { HelpDisclosure } from "./HelpDisclosure";

// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/helpDisclosure.test.ts) | E2E BELUM
// Pertanyaan tampil sebagai daftar ringkas; jawaban dibuka per butir (REQ-049). Teks jawaban tidak berubah.
export function HelpFaq() {
  const items = [...HELP_FAQ, ...HELP_EXTRA_FAQ];
  return <HelpDisclosure items={items.map((item) => ({ title: item.question, body: item.answer }))} />;
}
