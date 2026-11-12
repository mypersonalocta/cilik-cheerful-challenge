import { splitArabic } from "@/lib/arabic";

/** Shows Arabic words right-to-left in a clear Arabic font, mixed with normal text.
 *  Short Arabic phrases are kept on one line so they do not split mid-phrase. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {splitArabic(text).map((r, i) =>
        r.arabic ? (
          <bdi key={i} dir="rtl" lang="ar" className={`font-arabic text-[1.35em] leading-relaxed ${r.text.length <= 30 ? "whitespace-nowrap" : ""}`}>{r.text}</bdi>
        ) : (
          <span key={i}>{r.text}</span>
        ),
      )}
    </>
  );
}
