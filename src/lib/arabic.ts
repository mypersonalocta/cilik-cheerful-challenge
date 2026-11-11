// Splits text into Arabic and non-Arabic runs so Arabic can be shown right-to-left
// in a larger Arabic font while the rest of the sentence stays as it is.

const AR = "\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF";
const RUN = new RegExp(`([${AR}](?:[${AR}\\s]*[${AR}])?)`, "g");
const HAS = new RegExp(`[${AR}]`);

export type TextRun = { text: string; arabic: boolean };

export function hasArabic(text: string): boolean {
  return HAS.test(text);
}

export function splitArabic(text: string): TextRun[] {
  return text.split(RUN).filter(Boolean).map((t) => ({ text: t, arabic: HAS.test(t) }));
}
