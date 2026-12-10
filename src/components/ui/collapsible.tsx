"use client"; // Direktif dari templat shadcn: komponen ini dijalankan di sisi klien (peramban). Di proyek Vite tidak berefek, dipertahankan agar sama dengan templat.

import * as CollapsiblePrimitive from "@radix-ui/react-collapsible"; // Primitive Radix "collapsible" diimpor sebagai namespace CollapsiblePrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.

const Collapsible = CollapsiblePrimitive.Root; // Collapsible hanya alias ke bagian Root dari Radix: dipakai apa adanya tanpa gaya tambahan.

const CollapsibleTrigger = CollapsiblePrimitive.CollapsibleTrigger; // CollapsibleTrigger hanya alias ke bagian CollapsibleTrigger dari Radix: dipakai apa adanya tanpa gaya tambahan.

const CollapsibleContent = CollapsiblePrimitive.CollapsibleContent; // CollapsibleContent hanya alias ke bagian CollapsibleContent dari Radix: dipakai apa adanya tanpa gaya tambahan.

export { Collapsible, CollapsibleTrigger, CollapsibleContent }; // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/collapsible".
