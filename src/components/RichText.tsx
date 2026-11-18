import katex from "katex";
import "katex/dist/katex.min.css";
import { splitArabic } from "@/lib/arabic";
import { splitMath } from "@/lib/math";

function Arabic({ text }: { text: string }) {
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

/** Shows math written as $...$ (LaTeX) as real formulas, and Arabic words right-to-left
 *  in a clear Arabic font, mixed with normal text. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {splitMath(text).map((p, i) =>
        p.math ? (
          <span key={i} className="mx-0.5 inline-block align-middle text-[1.1em]" dangerouslySetInnerHTML={{ __html: katex.renderToString(p.text, { throwOnError: false, output: "html" }) }} />
        ) : (
          <Arabic key={i} text={p.text} />
        ),
      )}
    </>
  );
}

/** Live preview under an input when it contains a $...$ formula. */
export function MathPreview({ text }: { text: string }) {
  if (!/\$[^$]+\$/.test(text)) return null;
  return <div className="rounded-lg bg-muted px-3 py-1 text-sm">Tampilan: <RichText text={text} /></div>;
}
