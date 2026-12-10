// KOMPONEN UI shadcn/ui: form. Fungsi: pembungkus formulir react-hook-form (label, kontrol, pesan galat).
// shadcn/ui BUKAN library npm yang dipasang: kode komponen disalin ke repo (perintah shadcn add), jadi proyek ini memilikinya dan boleh mengubahnya.
// Membungkus primitive Radix UI: label, slot (perilaku, fokus keyboard, dan atribut aria sudah ditangani Radix; gaya ditambah di sini).
// cn() (dari src/lib/utils) = clsx + tailwind-merge: menggabungkan daftar kelas dan membuang kelas Tailwind yang bentrok, sehingga className dari pemanggil menang.
// cva (class-variance-authority) membuat fungsi varian: pilihan seperti variant atau size dipetakan ke string kelas Tailwind.
// forwardRef meneruskan ref dari induk ke elemen DOM asli; displayName memberi nama komponen di React DevTools dan pesan galat.
// Padanan Laravel: komponen Blade anonim (resources/views/components/*.blade.php) dengan @props dan $attributes->merge(['class' => ...]).
// Dipakai oleh halaman dan komponen lain lewat import dari "@/components/ui/form". Berkas hasil salinan shadcn; hanya komentar yang ditambahkan.
import * as React from "react"; // React dipakai untuk forwardRef, tipe props, dan hook.
import * as LabelPrimitive from "@radix-ui/react-label"; // Primitive Radix "label" diimpor sebagai namespace LabelPrimitive: komponen tanpa gaya dengan perilaku dan aria siap pakai.
import { Slot } from "@radix-ui/react-slot"; // Slot Radix: dengan asChild, props diteruskan ke elemen anak alih-alih membuat elemen baru.
import { // Impor  dari "".
  Controller, // Impor Controller dari modul yang disebut di baris penutup daftar impor.
  FormProvider, // Impor FormProvider dari modul yang disebut di baris penutup daftar impor.
  useFormContext, // Impor useFormContext dari modul yang disebut di baris penutup daftar impor.
  type ControllerProps, // Tipe TypeScript ControllerProps: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  type FieldPath, // Tipe TypeScript FieldPath: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  type FieldValues, // Tipe TypeScript FieldValues: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
} from "react-hook-form"; // Akhir daftar impor: semua nama di atas berasal dari "react-hook-form".

import { cn } from "@/lib/utils"; // cn() menggabungkan kelas Tailwind (clsx + tailwind-merge); alias "@" menunjuk ke folder src.
import { Label } from "@/components/ui/label"; // Impor { Label } dari "@/components/ui/label".

const Form = FormProvider; // Konstanta Form = FormProvider.

type FormFieldContextValue< // Tipe TypeScript FormFieldContextValue: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  TFieldValues extends FieldValues = FieldValues, // parameter tipe generik: bentuk nilai seluruh formulir
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>, // parameter tipe generik: nama kolom yang valid di formulir itu
> = { // nilai konteks: objek berisi nama kolom
  name: TName; // Prop name bertipe TName.
};

const FormFieldContext = React.createContext<FormFieldContextValue | null>(null); // Konteks React FormFieldContext: cara induk membagikan nilai ke komponen anak tanpa props berantai.

const FormField = < // FormField: pembungkus Controller react-hook-form yang juga memasang nama kolom ke konteks
  TFieldValues extends FieldValues = FieldValues, // generik: bentuk nilai formulir
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>, // generik: nama kolom
>({ // menerima semua props Controller
  ...props // Sisa props (...props) dikumpulkan dan diteruskan ke elemen.
}: ControllerProps<TFieldValues, TName>) => { // tipe props = ControllerProps milik react-hook-form
  return ( // Kembalikan JSX komponen.
    // konteks nama kolom diberikan ke anak-anaknya
    <FormFieldContext.Provider value={{ name: props.name }}>
      {/* Elemen <Controller/> dalam satu baris. */}
      <Controller {...props} />
    </FormFieldContext.Provider>
  );
};

const useFormField = () => { // Fungsi useFormField didefinisikan sebagai arrow function.
  const fieldContext = React.useContext(FormFieldContext); // Baca nilai konteks FormFieldContext ke fieldContext.
  const itemContext = React.useContext(FormItemContext); // Baca nilai konteks FormItemContext ke itemContext.
  const { getFieldState, formState } = useFormContext(); // ambil fungsi pembaca status kolom dan state formulir dari react-hook-form

  if (!fieldContext) { // Cabang: bila !fieldContext terpenuhi, jalankan blok di bawah.
    throw new Error("useFormField should be used within <FormField>"); // Lempar galat bila komponen dipakai di luar induk yang diwajibkan: "useFormField should be used within <FormField>".
  }

  if (!itemContext) { // Cabang: bila !itemContext terpenuhi, jalankan blok di bawah.
    throw new Error("useFormField should be used within <FormItem>"); // Lempar galat bila komponen dipakai di luar induk yang diwajibkan: "useFormField should be used within <FormItem>".
  }

  const fieldState = getFieldState(fieldContext.name, formState); // Konstanta fieldState = getFieldState(fieldContext.name, formState).

  const { id } = itemContext; // ambil id unik item dari konteks FormItem

  return { // kembalikan objek berisi id turunan dan status kolom
    id, // Nilai id (ditulis dengan nama yang sama sebagai properti atau parameter).
    name: fieldContext.name, // Properti name = fieldContext.name.
    formItemId: `${id}-form-item`, // Properti formItemId = `${id}-form-item`.
    formDescriptionId: `${id}-form-item-description`, // Properti formDescriptionId = `${id}-form-item-description`.
    formMessageId: `${id}-form-item-message`, // Properti formMessageId = `${id}-form-item-message`.
    ...fieldState, // sebar status kolom (galat, sentuhan, dst.)
  };
};

type FormItemContextValue = { // Tipe TypeScript FormItemContextValue: hanya dipakai saat kompilasi, tidak ada di hasil JavaScript.
  id: string; // Prop id bertipe string.
};

const FormItemContext = React.createContext<FormItemContextValue | null>(null); // Konteks React FormItemContext: cara induk membagikan nilai ke komponen anak tanpa props berantai.

const FormItem = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>( // Komponen FormItem dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  ({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props = sisa props yang diteruskan ke elemen.
    const id = React.useId(); // Konstanta id = React.useId().

    return ( // Kembalikan JSX komponen.
      // konteks id diberikan ke anak-anaknya
      <FormItemContext.Provider value={{ id }}>
        {/* Elemen <div/> dalam satu baris; kelas: tata letak flex atau grid. */}
        <div ref={ref} className={cn("space-y-2", className)} {...props} />
      </FormItemContext.Provider>
    );
  },
);
FormItem.displayName = "FormItem"; // Nama tampilan FormItem untuk React DevTools dan pesan galat.

const FormLabel = React.forwardRef< // Komponen FormLabel dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof LabelPrimitive.Root>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const { error, formItemId } = useFormField(); // ambil galat dan id kontrol dari hook

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Label; atribut: ref diteruskan dari forwardRef; className digabung lewat cn(); htmlFor; sisa props pemanggil disebar ke elemen.
    // htmlFor = id kolom isian, jadi mengklik label memfokuskan kolom itu; teks menjadi merah bila ada error.
    <Label
      ref={ref}
      className={cn(error && "text-destructive", className)}
      htmlFor={formItemId}
      {...props}
    />
  );
});
FormLabel.displayName = "FormLabel"; // Nama tampilan FormLabel untuk React DevTools dan pesan galat.

const FormControl = React.forwardRef< // Komponen FormControl dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  React.ElementRef<typeof Slot>, // Tipe ref: jenis elemen DOM yang dihasilkan bagian Radix ini.
  React.ComponentPropsWithoutRef<typeof Slot> // Tipe props: semua props bagian Radix ini kecuali ref (ref diurus forwardRef).
>(({ ...props }, ref) => { // Fungsi render menerima ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const { error, formItemId, formDescriptionId, formMessageId } = useFormField(); // ambil galat dan semua id (kontrol, deskripsi, pesan)

  return ( // Kembalikan JSX komponen.
    // Elemen komponen Slot; atribut: ref diteruskan dari forwardRef; id = penanda elemen; aria-describedby; aria-invalid; sisa props pemanggil disebar ke elemen.
    // id menyambungkan kolom dengan label; aria-describedby menunjuk teks bantuan (ditambah pesan galat bila ada error); aria-invalid true bila validasi gagal. Slot menempelkan semua ini ke elemen anak.
    <Slot
      ref={ref}
      id={formItemId}
      aria-describedby={!error ? `${formDescriptionId}` : `${formDescriptionId} ${formMessageId}`}
      aria-invalid={!!error}
      {...props}
    />
  );
});
FormControl.displayName = "FormControl"; // Nama tampilan FormControl untuk React DevTools dan pesan galat.

const FormDescription = React.forwardRef< // Komponen FormDescription dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLParagraphElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLParagraphElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, ...props }, ref) => { // Fungsi render menerima className, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const { formDescriptionId } = useFormField(); // ambil id deskripsi

  return ( // Kembalikan JSX komponen.
    // Elemen HTML <p>; atribut: ref diteruskan dari forwardRef; id = penanda elemen; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // id dipakai oleh aria-describedby kolom isian untuk menunjuk teks bantuan ini.
    <p
      ref={ref}
      id={formDescriptionId}
      className={cn("text-[0.8rem] text-muted-foreground", className)}
      {...props}
    />
  );
});
FormDescription.displayName = "FormDescription"; // Nama tampilan FormDescription untuk React DevTools dan pesan galat.

const FormMessage = React.forwardRef< // Komponen FormMessage dibungkus forwardRef agar ref dari induk sampai ke elemen DOM di dalamnya.
  HTMLParagraphElement, // Argumen tipe generik forwardRef: tipe elemen DOM untuk ref.
  React.HTMLAttributes<HTMLParagraphElement> // Pewarisan tipe: props HTML bawaan elemen ditambah props khusus komponen.
>(({ className, children, ...props }, ref) => { // Fungsi render menerima className, children, ...props serta ref dari forwardRef; ...props adalah sisa props yang diteruskan ke elemen.
  const { error, formMessageId } = useFormField(); // ambil galat dan id pesan
  const body = error ? String(error?.message ?? "") : children; // Konstanta body = error ? String(error?.message ?? "") : children.

  if (!body) { // Cabang: bila !body terpenuhi, jalankan blok di bawah.
    return null; // Kembalikan null.
  }

  return ( // Kembalikan JSX komponen.
    // Elemen HTML <p>; atribut: ref diteruskan dari forwardRef; id = penanda elemen; className digabung lewat cn(); sisa props pemanggil disebar ke elemen.
    // id dipakai oleh aria-describedby kolom isian untuk menunjuk pesan galat ini.
    <p
      ref={ref}
      id={formMessageId}
      className={cn("text-[0.8rem] font-medium text-destructive", className)}
      {...props}
    >
      {/* isi pesan galat atau children */}
      {body}
    </p>
  );
});
FormMessage.displayName = "FormMessage"; // Nama tampilan FormMessage untuk React DevTools dan pesan galat.

export { // Daftar ekspor: komponen di file ini diimpor halaman lain dari "@/components/ui/form".
  useFormField, // Ekspor useFormField dari file ini.
  Form, // Ekspor Form dari file ini.
  FormItem, // Ekspor FormItem dari file ini.
  FormLabel, // Ekspor FormLabel dari file ini.
  FormControl, // Ekspor FormControl dari file ini.
  FormDescription, // Ekspor FormDescription dari file ini.
  FormMessage, // Ekspor FormMessage dari file ini.
  FormField, // Ekspor FormField dari file ini.
};
