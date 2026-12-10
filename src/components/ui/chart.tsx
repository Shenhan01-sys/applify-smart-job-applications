// KOMPONEN UI shadcn/ui: chart. Fungsi: pembungkus grafik recharts dengan tema warna dan tooltip.
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/chart". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as RechartsPrimitive from "recharts"; // Impor * as RechartsPrimitive dari "recharts".

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.

// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: "", dark: ".dark" } as const; // Konstanta THEMES = { light: "", dark: ".dark" } as const.

export type ChartConfig = { // Tipe props komponen ini (perluasan dari props HTML bawaan elemennya).
  [k in string]: { // tipe peta: setiap kunci string punya konfigurasi seri
    label?: React.ReactNode; // Prop label (opsional) bertipe React.ReactNode.
    icon?: React.ComponentType; // Prop icon (opsional) bertipe React.ComponentType.
  } & ( // konfigurasi juga harus punya warna atau tema
    | { color?: string; theme?: never } // pilihan 1: satu warna, tanpa tema
    | { color?: never; theme: Record<keyof typeof THEMES, string> } // pilihan 2: tema (terang atau gelap), tanpa warna tunggal
  );
};

type ChartContextProps = { // Tipe TypeScript ChartContextProps: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  config: ChartConfig; // Prop config bertipe ChartConfig.
};

const ChartContext = React.createContext<ChartContextProps | null>(null); // Konteks React ChartContext: cara induk membagikan nilai ke komponen anak tanpa props berantai.

function useChart() { // Fungsi komponen useChart (deklarasi biasa, bukan forwardRef).
  const context = React.useContext(ChartContext); // Baca nilai konteks ChartContext ke context.

  if (!context) { // Cabang: bila !context terpenuhi, jalankan blok di bawah.
    throw new Error("useChart must be used within a <ChartContainer />"); // Lempar galat bila komponen dipakai di luar induk yang diwajibkan: "useChart must be used within a <ChartContainer />".
  }

  return context; // Kembalikan context.
}

const ChartContainer = React.forwardRef< // Komponen ChartContainer dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"div"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    config: ChartConfig; // Prop config bertipe ChartConfig.
    children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"]; // Prop children bertipe React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"].
  }
>(({ id, className, children, config, ...props }, ref) => { // Fungsi render menerima id, className, children, config, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const uniqueId = React.useId(); // Konstanta uniqueId = React.useId().
  const chartId = `chart-${id || uniqueId.replace(/:/g, "")}`; // Konstanta chartId = `chart-${id || uniqueId.replace(/:/g, "")}`.

  return ( // Kembalikan JSX komponen.
    // konteks grafik membagikan config ke anak
    <ChartContext.Provider value={{ config }}>
      {/* Elemen HTML <div>; atribut: data-chart; ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
      <div
        data-chart={chartId}
        ref={ref}
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "flex aspect-video justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-none [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border [&_.recharts-sector[stroke='#fff']]:stroke-transparent [&_.recharts-sector]:outline-none [&_.recharts-surface]:outline-none", // Kelas Tailwind: tata letak flex atau grid, warna dan tepi, tipografi, selector anak.
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        {...props}
      >
        {/* Elemen <ChartStyle/> dalam satu baris. */}
        <ChartStyle id={chartId} config={config} />
        {/* ResponsiveContainer recharts menyesuaikan ukuran grafik dengan induk */}
        <RechartsPrimitive.ResponsiveContainer>{children}</RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
});
ChartContainer.displayName = "Chart"; // Nama tampilan ChartContainer untuk React DevTools dan pesan galat.

const ChartStyle = ({ id, config }: { id: string; config: ChartConfig }) => { // Fungsi ChartStyle didefinisikan sebagai arrow function.
  const colorConfig = Object.entries(config).filter(([, config]) => config.theme || config.color); // Konstanta colorConfig = Object.entries(config).filter(([, config]) => config.them....

  if (!colorConfig.length) { // Cabang: bila !colorConfig.length terpenuhi, jalankan blok di bawah.
    return null; // Kembalikan null.
  }

  return ( // Kembalikan JSX komponen.
    // Elemen HTML <style>; atribut: dangerouslySetInnerHTML.
    <style
      dangerouslySetInnerHTML={{
        __html: Object.entries(THEMES) // bangun teks CSS dari semua tema
          .map( // untuk setiap tema (terang atau gelap)
            // templat CSS satu tema berupa string berbaris-baris
            ([theme, prefix]) => `
${prefix} [data-chart=${id}] {
${colorConfig
  .map(([key, itemConfig]) => {
    const color = itemConfig.theme?.[theme as keyof typeof itemConfig.theme] || itemConfig.color; // Konstanta color = itemConfig.theme?.[theme as keyof typeof itemConfig.theme....
    return color ? `  --color-${key}: ${color};` : null; // Kembalikan color ? `  --color-${key}: ${color};` : null.
  })
  .join("\n")}
}
`,
          )
          .join("\n"), // gabungkan semua blok CSS tema
      }}
    />
  );
};

const ChartTooltip = RechartsPrimitive.Tooltip; // ChartTooltip hanya alias ke bagian Tooltip dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ChartTooltipContent = React.forwardRef< // Komponen ChartTooltipContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<typeof RechartsPrimitive.Tooltip> & // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    React.ComponentProps<"div"> & { // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
      hideLabel?: boolean; // Prop hideLabel (opsional) bertipe boolean.
      hideIndicator?: boolean; // Prop hideIndicator (opsional) bertipe boolean.
      indicator?: "line" | "dot" | "dashed"; // Prop indicator (opsional) bertipe "line" | "dot" | "dashed".
      nameKey?: string; // Prop nameKey (opsional) bertipe string.
      labelKey?: string; // Prop labelKey (opsional) bertipe string.
    }
>(
  (
    {
      active, // Nilai active (ditulis dengan nama yang sama sebagai properti atau parameter).
      payload, // Nilai payload (ditulis dengan nama yang sama sebagai properti atau parameter).
      className, // className dari pemanggil diambil terpisah dari props lain supaya bisa digabung lewat cn().
      indicator = "dot", // Parameter indicator dengan nilai bawaan "dot" bila pemanggil tidak mengisinya.
      hideLabel = false, // Parameter hideLabel dengan nilai bawaan false bila pemanggil tidak mengisinya.
      hideIndicator = false, // Parameter hideIndicator dengan nilai bawaan false bila pemanggil tidak mengisinya.
      label, // Nilai label (ditulis dengan nama yang sama sebagai properti atau parameter).
      labelFormatter, // Nilai labelFormatter (ditulis dengan nama yang sama sebagai properti atau parameter).
      labelClassName, // Nilai labelClassName (ditulis dengan nama yang sama sebagai properti atau parameter).
      formatter, // Nilai formatter (ditulis dengan nama yang sama sebagai properti atau parameter).
      color, // Nilai color (ditulis dengan nama yang sama sebagai properti atau parameter).
      nameKey, // Nilai nameKey (ditulis dengan nama yang sama sebagai properti atau parameter).
      labelKey, // Nilai labelKey (ditulis dengan nama yang sama sebagai properti atau parameter).
    },
    ref, // ref dari forwardRef: diteruskan ke elemen DOM.
  ) => {
    const { config } = useChart(); // ambil config dari konteks grafik

    const tooltipLabel = React.useMemo(() => { // tooltipLabel dihitung dengan useMemo: dihitung ulang hanya bila dependency berubah.
      if (hideLabel || !payload?.length) { // Cabang: bila hideLabel || !payload?.length terpenuhi, jalankan blok di bawah.
        return null; // Kembalikan null.
      }

      const [item] = payload; // ambil item pertama dari payload tooltip
      const key = `${labelKey || item?.dataKey || item?.name || "value"}`; // Konstanta key = `${labelKey || item?.dataKey || item?.name || "value"}`.
      const itemConfig = getPayloadConfigFromPayload(config, item, key); // Konstanta itemConfig = getPayloadConfigFromPayload(config, item, key).
      const value = // nilai label tooltip
        !labelKey && typeof label === "string" // bila tidak ada labelKey dan label berupa teks
          ? config[label as keyof typeof config]?.label || label // ambil label dari config bila ada, selain itu pakai label asli
          : itemConfig?.label; // selain itu pakai label item

      if (labelFormatter) { // Cabang: bila labelFormatter terpenuhi, jalankan blok di bawah.
        return ( // Kembalikan JSX komponen.
          <div className={cn("font-medium", labelClassName)}>{labelFormatter(value, payload)}</div> // Elemen HTML <div>; atribut: tanpa atribut tambahan.
        );
      }

      if (!value) { // Cabang: bila !value terpenuhi, jalankan blok di bawah.
        return null; // Kembalikan null.
      }

      return <div className={cn("font-medium", labelClassName)}>{value}</div>; // Kembalikan <div className={cn("font-medium", labelClassName)}>{value....
    }, [label, labelFormatter, payload, hideLabel, labelClassName, config, labelKey]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

    if (!active || !payload?.length) { // Cabang: bila !active || !payload?.length terpenuhi, jalankan blok di bawah.
      return null; // Kembalikan null.
    }

    const nestLabel = payload.length === 1 && indicator !== "dot"; // Konstanta nestLabel = payload.length === 1 && indicator !== "dot".

    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn().
      <div
        ref={ref}
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "grid min-w-[8rem] items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl", // Kelas Tailwind: tata letak flex atau grid, ukuran, jarak, warna dan tepi, tipografi, dan lainnya.
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
      >
        {/* tampilkan label di sini hanya bila tidak digabung di bawah */}
        {!nestLabel ? tooltipLabel : null}
        {/* Elemen HTML <div>; atribut: tanpa atribut tambahan. */}
        <div className="grid gap-1.5">
          {payload // daftar baris isi tooltip, satu per seri
            .filter((item) => item.type !== "none") // buang item bertipe none
            .map((item, index) => { // petakan setiap item menjadi satu baris
              const key = `${nameKey || item.name || item.dataKey || "value"}`; // Konstanta key = `${nameKey || item.name || item.dataKey || "value"}`.
              const itemConfig = getPayloadConfigFromPayload(config, item, key); // Konstanta itemConfig = getPayloadConfigFromPayload(config, item, key).
              const indicatorColor = color || item.payload.fill || item.color; // Konstanta indicatorColor = color || item.payload.fill || item.color.

              return ( // Kembalikan JSX komponen.
                // Elemen HTML <div>; atribut: key; className digabung lewat cn().
                <div
                  key={item.dataKey}
                  className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
                    "flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi, selector anak.
                    indicator === "dot" && "items-center", // gaya perataan untuk indikator titik
                  )}
                >
                  {formatter && item?.value !== undefined && item.name ? ( // formatter dari pemanggil dipakai bila tersedia
                    formatter(item.value, item.name, item, index, item.payload) // panggil formatter dengan nilai, nama, item, indeks, dan payload
                  ) : ( // selain itu tampilan bawaan
                    // pembungkus fragmen tanpa elemen tambahan
                    <>
                      {itemConfig?.icon ? ( // ikon dari config bila ada
                        <itemConfig.icon /> // Elemen <itemConfig.icon/> dalam satu baris.
                      ) : ( // selain itu indikator warna
                        !hideIndicator && ( // indikator hanya bila tidak disembunyikan
                          // Elemen HTML <div>; atribut: className digabung lewat cn(); style.
                          <div
                            className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
                              "shrink-0 rounded-[2px] border-(--color-border) bg-(--color-bg)", // Kelas Tailwind: warna dan tepi, sudut dan bayangan.
                              { // kelas bersyarat dengan objek: kunci = kelas, nilai = syarat
                                "h-2.5 w-2.5": indicator === "dot", // ukuran titik
                                "w-1": indicator === "line", // ukuran garis
                                "w-0 border-[1.5px] border-dashed bg-transparent": // gaya garis putus-putus
                                  indicator === "dashed", // syarat garis putus-putus
                                "my-0.5": nestLabel && indicator === "dashed", // margin khusus bila label bersarang
                              },
                            )}
                            style={
                              { // objek gaya warna indikator
                                "--color-bg": indicatorColor, // variabel CSS warna isi
                                "--color-border": indicatorColor, // variabel CSS warna tepi
                              } as React.CSSProperties // as: cocokkan tipe CSSProperties
                            }
                          />
                        )
                      )}
                      {/* Elemen HTML <div>; atribut: className digabung lewat cn(). */}
                      <div
                        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
                          "flex flex-1 justify-between leading-none", // Kelas Tailwind: tata letak flex atau grid, tipografi.
                          nestLabel ? "items-end" : "items-center", // perataan menurut label bersarang
                        )}
                      >
                        {/* Elemen HTML <div>; atribut: tanpa atribut tambahan. */}
                        <div className="grid gap-1.5">
                          {/* label ditampilkan di sini bila bersarang */}
                          {nestLabel ? tooltipLabel : null}
                          {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
                          <span className="text-muted-foreground">
                            {/* nama seri: label config atau nama item */}
                            {itemConfig?.label || item.name}
                          </span>
                        </div>
                        {item.value && ( // nilai ditampilkan hanya bila ada
                          // Elemen HTML <span>; atribut: tanpa atribut tambahan.
                          <span className="font-mono font-medium tabular-nums text-foreground">
                            {/* nilai diformat sesuai bahasa lokal */}
                            {item.value.toLocaleString()}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
        </div>
      </div>
    );
  },
);
ChartTooltipContent.displayName = "ChartTooltip"; // Nama tampilan ChartTooltipContent untuk React DevTools dan pesan galat.

const ChartLegend = RechartsPrimitive.Legend; // ChartLegend hanya alias ke bagian Legend dari Radix: dipakai apa adanya tanpa gaya tambahan.

const ChartLegendContent = React.forwardRef< // Komponen ChartLegendContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.ComponentProps<"div"> & // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
    Pick<RechartsPrimitive.LegendProps, "payload" | "verticalAlign"> & { // tipe props: payload dan posisi vertikal legenda dari recharts
      hideIcon?: boolean; // Prop hideIcon (opsional) bertipe boolean.
      nameKey?: string; // Prop nameKey (opsional) bertipe string.
    }
>(({ className, hideIcon = false, payload, verticalAlign = "bottom", nameKey }, ref) => { // Fungsi render menerima className, hideIcon = false, payload, verticalAlign = "bottom", nameKey serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const { config } = useChart(); // ambil config dari konteks grafik

  if (!payload?.length) { // Cabang: bila !payload?.length terpenuhi, jalankan blok di bawah.
    return null; // Kembalikan null.
  }

  return ( // Kembalikan JSX komponen.
    // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn().
    <div
      ref={ref}
      className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
        "flex items-center justify-center gap-4", // Kelas Tailwind: tata letak flex atau grid.
        verticalAlign === "top" ? "pb-3" : "pt-3", // jarak menurut posisi legenda atas atau bawah
        className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
      )}
    >
      {payload // daftar item legenda
        .filter((item) => item.type !== "none") // buang item bertipe none
        .map((item) => { // petakan item menjadi satu entri legenda
          const key = `${nameKey || item.dataKey || "value"}`; // Konstanta key = `${nameKey || item.dataKey || "value"}`.
          const itemConfig = getPayloadConfigFromPayload(config, item, key); // Konstanta itemConfig = getPayloadConfigFromPayload(config, item, key).

          return ( // Kembalikan JSX komponen.
            // Elemen HTML <div>; atribut: key; className digabung lewat cn().
            <div
              key={item.value}
              className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
                "flex items-center gap-1.5 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:text-muted-foreground", // Kelas Tailwind: tata letak flex atau grid, ukuran, warna dan tepi, selector anak.
              )}
            >
              {itemConfig?.icon && !hideIcon ? ( // ikon dari config bila ada dan tidak disembunyikan
                <itemConfig.icon /> // Elemen <itemConfig.icon/> dalam satu baris.
              ) : ( // selain itu kotak warna
                // Elemen HTML <div>; atribut: className digabung lewat cn(); style.
                <div
                  className="h-2 w-2 shrink-0 rounded-[2px]"
                  style={{ // objek gaya warna kotak
                    backgroundColor: item.color, // Properti backgroundColor = item.color.
                  }}
                />
              )}
              {/* label seri dari config */}
              {itemConfig?.label}
            </div>
          );
        })}
    </div>
  );
});
ChartLegendContent.displayName = "ChartLegend"; // Nama tampilan ChartLegendContent untuk React DevTools dan pesan galat.

// Helper to extract item config from a payload.
function getPayloadConfigFromPayload(config: ChartConfig, payload: unknown, key: string) { // Fungsi komponen getPayloadConfigFromPayload (deklarasi biasa, bukan forwardRef).
  if (typeof payload !== "object" || payload === null) { // Cabang: bila typeof payload !== "object" || payload === null terpenuhi, jalankan blok di bawah.
    return undefined; // Kembalikan undefined.
  }

  const payloadPayload = // payload bersarang bila ada dan bertipe objek
    "payload" in payload && typeof payload.payload === "object" && payload.payload !== null // syarat: ada kunci payload bertipe objek dan bukan null
      ? payload.payload // pakai payload bersarang itu
      : undefined; // selain itu undefined

  let configLabelKey: string = key; // kunci pencarian config, awalnya sama dengan key

  if (key in payload && typeof payload[key as keyof typeof payload] === "string") { // Cabang: bila key in payload && typeof payload[key as keyof typeof payl... terpenuhi, jalankan blok di bawah.
    configLabelKey = payload[key as keyof typeof payload] as string; // bila payload utama punya string di kunci itu, pakai sebagai kunci config
  } else if ( // Cabang lain: bila syarat sebelumnya tidak terpenuhi dan syarat ini terpenuhi.
    payloadPayload && // atau, bila payload bersarang ada
    key in payloadPayload && // dan punya kunci itu
    typeof payloadPayload[key as keyof typeof payloadPayload] === "string" // dan nilainya string
  ) {
    configLabelKey = payloadPayload[key as keyof typeof payloadPayload] as string; // pakai nilai payload bersarang sebagai kunci config
  }

  return configLabelKey in config ? config[configLabelKey] : config[key as keyof typeof config]; // Kembalikan configLabelKey in config ? config[configLabelKey] : confi....
}

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/chart".
  ChartContainer, // Ekspor ChartContainer dari file ini.
  ChartTooltip, // Ekspor ChartTooltip dari file ini.
  ChartTooltipContent, // Ekspor ChartTooltipContent dari file ini.
  ChartLegend, // Ekspor ChartLegend dari file ini.
  ChartLegendContent, // Ekspor ChartLegendContent dari file ini.
  ChartStyle, // Ekspor ChartStyle dari file ini.
};
