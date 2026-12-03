import { ChevronDown } from "lucide-react";

// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/helpDisclosure.test.ts) | E2E BELUM
/**
 * Daftar lipat untuk halaman Bantuan (REQ-049): judul selalu terlihat, isi dibuka per butir. Memakai <details>
 * bawaan peramban supaya bisa dibuka dengan keyboard, dibaca pembaca layar, dan dicari dengan Ctrl+F (peramban
 * modern membuka butir yang cocok). Isi tetap ada di DOM, jadi tidak ada informasi yang hilang.
 */
export function HelpDisclosure({ items }: { items: readonly { title: string; body: string }[] }) {
  return (
    <div className="mt-3 divide-y divide-black/[7%] rounded-xl border border-black/[8%] bg-white">
      {items.map((item) => (
        <details key={item.title} className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-3 py-2 text-sm font-medium hover:bg-black/[2.5%] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A5BE0]/50 [&::-webkit-details-marker]:hidden">
            <span className="flex-1">{item.title}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="px-3 pb-3 text-sm leading-relaxed text-foreground/85">{item.body}</p>
        </details>
      ))}
    </div>
  );
}
