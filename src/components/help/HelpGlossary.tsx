import { HELP_EXTRA_GLOSSARY, HELP_GLOSSARY } from "./helpContent";
import { HelpDisclosure } from "./HelpDisclosure";

// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/helpDisclosure.test.ts) | E2E BELUM
// Istilah tampil sebagai daftar ringkas; artinya dibuka per butir (REQ-049). Teks arti tidak berubah.
export function HelpGlossary() {
  const items = [...HELP_GLOSSARY, ...HELP_EXTRA_GLOSSARY];
  return <HelpDisclosure items={items.map((item) => ({ title: item.term, body: item.meaning }))} />;
}
