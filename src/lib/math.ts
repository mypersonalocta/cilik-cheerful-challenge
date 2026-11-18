/** Splits text into plain and $...$ math (LaTeX) parts. An unmatched $ stays plain text. */
export function splitMath(text: string): { text: string; math: boolean }[] {
  const out: { text: string; math: boolean }[] = [];
  const re = /\$([^$]+)\$/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index), math: false });
    out.push({ text: m[1], math: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), math: false });
  return out;
}
