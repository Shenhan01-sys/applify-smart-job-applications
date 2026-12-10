// KOMPONEN UI shadcn/ui: carousel. Fungsi: carousel geser (embla-carousel).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Tidak membungkus primitive Radix; hanya elemen HTML atau pustaka lain, diberi gaya Tailwind.
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/carousel". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import useEmblaCarousel, { type UseEmblaCarouselType } from "embla-carousel-react"; // Impor useEmblaCarousel, { type UseEmblaCarouselType } dari "embla-carousel-react".
import { ArrowLeft, ArrowRight } from "lucide-react"; // Ikon ArrowLeft, ArrowRight dari lucide-react (SVG sebagai komponen React).

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { Button } from "@/components/ui/button"; // Impor { Button } dari "@/components/ui/button".

type CarouselApi = UseEmblaCarouselType[1]; // Tipe TypeScript CarouselApi: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
type UseCarouselParameters = Parameters<typeof useEmblaCarousel>; // Tipe TypeScript UseCarouselParameters: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
type CarouselOptions = UseCarouselParameters[0]; // Tipe TypeScript CarouselOptions: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
type CarouselPlugin = UseCarouselParameters[1]; // Tipe TypeScript CarouselPlugin: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.

type CarouselProps = { // Tipe TypeScript CarouselProps: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  opts?: CarouselOptions; // Prop opts (opsional) bertipe CarouselOptions.
  plugins?: CarouselPlugin; // Prop plugins (opsional) bertipe CarouselPlugin.
  orientation?: "horizontal" | "vertical"; // Prop orientation (opsional) bertipe "horizontal" | "vertical".
  setApi?: (api: CarouselApi) => void; // setApi opsional: callback agar induk menerima objek API embla
};

type CarouselContextProps = { // Tipe TypeScript CarouselContextProps: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  carouselRef: ReturnType<typeof useEmblaCarousel>[0]; // Prop carouselRef bertipe ReturnType<typeof useEmblaCarousel>[0].
  api: ReturnType<typeof useEmblaCarousel>[1]; // Prop api bertipe ReturnType<typeof useEmblaCarousel>[1].
  scrollPrev: () => void; // fungsi geser ke slide sebelumnya
  scrollNext: () => void; // fungsi geser ke slide berikutnya
  canScrollPrev: boolean; // Prop canScrollPrev bertipe boolean.
  canScrollNext: boolean; // Prop canScrollNext bertipe boolean.
} & CarouselProps; // nilai konteks juga memuat semua prop CarouselProps

const CarouselContext = React.createContext<CarouselContextProps | null>(null); // Konteks React CarouselContext: cara induk membagikan nilai ke komponen anak tanpa props berantai.

function useCarousel() { // Fungsi komponen useCarousel (deklarasi biasa, bukan forwardRef).
  const context = React.useContext(CarouselContext); // Baca nilai konteks CarouselContext ke context.

  if (!context) { // Cabang: bila !context terpenuhi, jalankan blok di bawah.
    throw new Error("useCarousel must be used within a <Carousel />"); // Lempar galat bila komponen dipakai di luar induk yang diwajibkan: "useCarousel must be used within a <Carousel />".
  }

  return context; // Kembalikan context.
}

const Carousel = React.forwardRef< // Komponen Carousel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLDivElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLDivElement> & CarouselProps // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ orientation = "horizontal", opts, setApi, plugins, className, children, ...props }, ref) => { // Fungsi render menerima orientation = "horizontal", opts, setApi, plugins, className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const [carouselRef, api] = useEmblaCarousel( // useEmblaCarousel: hook embla; mengembalikan ref untuk elemen viewport dan objek api
    { // Argumen pertama useEmblaCarousel: objek opsi gabungan.
      ...opts, // sebar opsi dari pemanggil ke embla
      axis: orientation === "horizontal" ? "x" : "y", // Properti axis = orientation === "horizontal" ? "x" : "y".
    },
    plugins, // Nilai plugins (ditulis dengan nama yang sama sebagai properti atau parameter).
  );
  const [canScrollPrev, setCanScrollPrev] = React.useState(false); // State React: canScrollPrev = nilai saat ini, setCanScrollPrev = fungsi pengubah; render ulang saat nilai berubah.
  const [canScrollNext, setCanScrollNext] = React.useState(false); // State React: canScrollNext = nilai saat ini, setCanScrollNext = fungsi pengubah; render ulang saat nilai berubah.

  const onSelect = React.useCallback((api: CarouselApi) => { // onSelect dibuat dengan useCallback: referensi fungsi stabil antar render selama dependency tidak berubah.
    if (!api) { // Cabang: bila !api terpenuhi, jalankan blok di bawah.
      return; // api belum siap: berhenti
    }

    setCanScrollPrev(api.canScrollPrev()); // simpan apakah bisa geser ke belakang
    setCanScrollNext(api.canScrollNext()); // simpan apakah bisa geser ke depan
  }, []); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

  const scrollPrev = React.useCallback(() => { // scrollPrev dibuat dengan useCallback: referensi fungsi stabil antar render selama dependency tidak berubah.
    api?.scrollPrev(); // geser ke slide sebelumnya (tanda ? aman bila api belum ada)
  }, [api]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

  const scrollNext = React.useCallback(() => { // scrollNext dibuat dengan useCallback: referensi fungsi stabil antar render selama dependency tidak berubah.
    api?.scrollNext(); // geser ke slide berikutnya
  }, [api]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

  const handleKeyDown = React.useCallback( // handleKeyDown dibuat dengan useCallback: referensi fungsi stabil antar render selama dependency tidak berubah.
    (event: React.KeyboardEvent<HTMLDivElement>) => { // penangan keyboard untuk elemen carousel
      if (event.key === "ArrowLeft") { // Cabang: bila event.key === "ArrowLeft" terpenuhi, jalankan blok di bawah.
        event.preventDefault(); // cegah gulir bawaan peramban
        scrollPrev(); // geser ke belakang
      } else if (event.key === "ArrowRight") { // Cabang lain: bila syarat sebelumnya tidak terpenuhi dan syarat ini terpenuhi.
        event.preventDefault(); // cegah gulir bawaan peramban
        scrollNext(); // geser ke depan
      }
    },
    [scrollPrev, scrollNext], // dependency: dibuat ulang bila fungsi geser berubah
  );

  React.useEffect(() => { // Efek samping: jalan setelah render; dependency array di akhir blok menentukan kapan diulang.
    if (!api || !setApi) { // Cabang: bila !api || !setApi terpenuhi, jalankan blok di bawah.
      return; // tanpa api atau tanpa callback: berhenti
    }

    setApi(api); // beri objek api ke induk lewat setApi
  }, [api, setApi]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

  React.useEffect(() => { // Efek samping: jalan setelah render; dependency array di akhir blok menentukan kapan diulang.
    if (!api) { // Cabang: bila !api terpenuhi, jalankan blok di bawah.
      return; // api belum siap: berhenti
    }

    onSelect(api); // sinkronkan tombol panah dengan posisi awal
    api.on("reInit", onSelect); // saat embla diinisialisasi ulang, hitung ulang tombol
    api.on("select", onSelect); // saat slide berganti, hitung ulang tombol

    return () => { // Fungsi pembersih efek: dijalankan saat komponen dilepas atau dependency berubah, untuk membatalkan pendaftaran di atas.
      api?.off("select", onSelect); // pembersih: lepas pendengar saat dibongkar
    };
  }, [api, onSelect]); // Dependency array: blok di atas diulang bila salah satu nilai di dalam [ ] berubah.

  return ( // Kembalikan JSX komponen.
    // value berisi semua yang dibagikan ke anak lewat context: ref wadah geser, api Embla, opsi, arah, fungsi geser, dan status boleh geser. Arah memakai prop orientation, atau ditebak dari opts.axis.
    <CarouselContext.Provider
      value={{
        carouselRef, // Nilai carouselRef (ditulis dengan nama yang sama sebagai properti atau parameter).
        api: api, // Properti api = api.
        opts, // Nilai opts (ditulis dengan nama yang sama sebagai properti atau parameter).
        orientation: orientation || (opts?.axis === "y" ? "vertical" : "horizontal"), // Properti orientation = orientation || (opts?.axis === "y" ? "vertical" : "horizo....
        scrollPrev, // Nilai scrollPrev (ditulis dengan nama yang sama sebagai properti atau parameter).
        scrollNext, // Nilai scrollNext (ditulis dengan nama yang sama sebagai properti atau parameter).
        canScrollPrev, // Nilai canScrollPrev (ditulis dengan nama yang sama sebagai properti atau parameter).
        canScrollNext, // Nilai canScrollNext (ditulis dengan nama yang sama sebagai properti atau parameter).
      }}
    >
      {/* Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; onKeyDownCapture; className digabung lewat cn(); role; aria-roledescription; sisa props pemanggil disebar ke elemen. */}
      {/* onKeyDownCapture menangkap tombol panah sebelum anak memprosesnya; role="region" dan aria-roledescription="carousel" membuat pembaca layar menyebutnya carousel. */}
      <div
        ref={ref}
        onKeyDownCapture={handleKeyDown}
        className={cn("relative", className)}
        role="region"
        aria-roledescription="carousel"
        {...props}
      >
        {/* children = isi yang diberikan pemanggil di antara tag komponen; ditaruh di sini. */}
        {children}
      </div>
    </CarouselContext.Provider>
  );
});
Carousel.displayName = "Carousel"; // Nama tampilan Carousel untuk React DevTools dan pesan galat.

const CarouselContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen CarouselContent dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    const { carouselRef, orientation } = useCarousel(); // ambil ref viewport dan orientasi dari konteks carousel

    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: tanpa atribut tambahan.
      <div ref={carouselRef} className="overflow-hidden">
        {/* Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); sisa props pemanggil disebar ke elemen. */}
        <div
          ref={ref}
          className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
            "flex", // kelas dasar: baris flex
            orientation === "horizontal" ? "-ml-4" : "-mt-4 flex-col", // geser horizontal memakai margin kiri negatif; vertikal margin atas dan kolom
            className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
          )}
          {...props}
        />
      </div>
    );
  },
);
CarouselContent.displayName = "CarouselContent"; // Nama tampilan CarouselContent untuk React DevTools dan pesan galat.

const CarouselItem = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen CarouselItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    const { orientation } = useCarousel(); // ambil orientasi dari konteks

    return ( // Kembalikan JSX komponen.
      // Elemen HTML <div>; atribut: ref diteruskan dari forwardRef; role; aria-roledescription; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
      // role="group" dan aria-roledescription="slide" membuat pembaca layar menyebut tiap isi sebagai slide.
      <div
        ref={ref}
        role="group"
        aria-roledescription="slide"
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "min-w-0 shrink-0 grow-0 basis-full", // Kelas Tailwind: ukuran.
          orientation === "horizontal" ? "pl-4" : "pt-4", // horizontal: padding kiri; vertikal: padding atas
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        {...props}
      />
    );
  },
);
CarouselItem.displayName = "CarouselItem"; // Nama tampilan CarouselItem untuk React DevTools dan pesan galat.

const CarouselPrevious = React.forwardRef<HTMLButtonElement, React.ComponentProps<typeof Button>>( // Komponen CarouselPrevious dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, variant = "outline", size = "icon", ...props }, ref) => { // Fungsi render menerima className, variant = "outline", size = "icon", ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    const { orientation, scrollPrev, canScrollPrev } = useCarousel(); // ambil orientasi, fungsi geser mundur, dan status bisa mundur

    return ( // Kembalikan JSX komponen.
      // Elemen komponen Button; atribut: ref diteruskan dari forwardRef; variant = pilihan varian gaya; size = pilihan ukuran; className digabung lewat cn(); disabled = menonaktifkan kontrol; onClick = penangan klik; sisa props pemanggil disebar ke elemen.
      // disabled saat tidak bisa geser ke belakang (!canScrollPrev); onClick = scrollPrev menggeser satu slide ke belakang; variant dan size diteruskan ke Button.
      <Button
        ref={ref}
        variant={variant}
        size={size}
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "absolute  h-8 w-8 rounded-full", // Kelas Tailwind: posisi dan lapisan, ukuran, sudut dan bayangan.
          orientation === "horizontal" // posisi tombol sebelumnya: horizontal di kiri tengah
            ? "-left-12 top-1/2 -translate-y-1/2" // kelas posisi horizontal
            : "-top-12 left-1/2 -translate-x-1/2 rotate-90", // kelas posisi vertikal (diputar 90 derajat)
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        disabled={!canScrollPrev}
        onClick={scrollPrev}
        {...props}
      >
        {/* Elemen <ArrowLeft/> dalam satu baris; kelas: ukuran. */}
        <ArrowLeft className="h-4 w-4" />
        {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
        <span className="sr-only">Previous slide</span>
      </Button>
    );
  },
);
CarouselPrevious.displayName = "CarouselPrevious"; // Nama tampilan CarouselPrevious untuk React DevTools dan pesan galat.

const CarouselNext = React.forwardRef<HTMLButtonElement, React.ComponentProps<typeof Button>>( // Komponen CarouselNext dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, variant = "outline", size = "icon", ...props }, ref) => { // Fungsi render menerima className, variant = "outline", size = "icon", ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    const { orientation, scrollNext, canScrollNext } = useCarousel(); // ambil orientasi, fungsi geser maju, dan status bisa maju

    return ( // Kembalikan JSX komponen.
      // Elemen komponen Button; atribut: ref diteruskan dari forwardRef; variant = pilihan varian gaya; size = pilihan ukuran; className digabung lewat cn(); disabled = menonaktifkan kontrol; onClick = penangan klik; sisa props pemanggil disebar ke elemen.
      // disabled saat tidak bisa geser ke depan (!canScrollNext); onClick = scrollNext menggeser satu slide ke depan; variant dan size diteruskan ke Button.
      <Button
        ref={ref}
        variant={variant}
        size={size}
        className={cn( // className digabung lewat cn(): kelas dasar komponen + className dari pemanggil.
          "absolute h-8 w-8 rounded-full", // Kelas Tailwind: posisi dan lapisan, ukuran, sudut dan bayangan.
          orientation === "horizontal" // posisi tombol berikutnya: horizontal di kanan tengah
            ? "-right-12 top-1/2 -translate-y-1/2" // kelas posisi horizontal
            : "-bottom-12 left-1/2 -translate-x-1/2 rotate-90", // kelas posisi vertikal (diputar 90 derajat)
          className, // className dari pemanggil ditaruh terakhir supaya menimpa kelas dasar.
        )}
        disabled={!canScrollNext}
        onClick={scrollNext}
        {...props}
      >
        {/* Elemen <ArrowRight/> dalam satu baris; kelas: ukuran. */}
        <ArrowRight className="h-4 w-4" />
        {/* Elemen HTML <span>; atribut: tanpa atribut tambahan. */}
        <span className="sr-only">Next slide</span>
      </Button>
    );
  },
);
CarouselNext.displayName = "CarouselNext"; // Nama tampilan CarouselNext untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/carousel".
  type CarouselApi, // Tipe TypeScript CarouselApi: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  Carousel, // Ekspor Carousel dari file ini.
  CarouselContent, // Ekspor CarouselContent dari file ini.
  CarouselItem, // Ekspor CarouselItem dari file ini.
  CarouselPrevious, // Ekspor CarouselPrevious dari file ini.
  CarouselNext, // Ekspor CarouselNext dari file ini.
};
