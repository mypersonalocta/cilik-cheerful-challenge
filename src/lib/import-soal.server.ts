import { createOpenAI } from "@ai-sdk/openai";
import { NoObjectGeneratedError, Output, streamText } from "ai";
import { z } from "zod";
import { getRequest } from "@tanstack/react-start/server";
import { createLovableAiGatewayRunIdFetch, getLovableAiGatewayRunId } from "./ai/run-id.server";
import { normalizeQuestions, type ImportKind, type ImportResult } from "./import-soal";

const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1";
const MODEL = "openai/gpt-6-astra";

const schema = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.array(z.string()),
      answers: z.array(z.number()),
    }),
  ),
});

const PG_RULES = `Ekstrak SEMUA soal pilihan ganda dari dokumen guru berikut, berapa pun formatnya.
- "question": teks pertanyaan saja, tanpa nomor soal di depannya.
- "options": daftar pilihan jawaban sesuai urutan di file (bisa A–C, A–D, atau A–E), tanpa huruf "A." / "a)" di depannya.
- "answers": array berisi SATU indeks (mulai 0) dari jawaban benar HANYA jika file menuliskan kunci jawaban (mis. bagian "Kunci Jawaban: 1. B", tulisan "Jawaban: C", tanda ✓/*, atau pilihan yang dicetak tebal **...** / digarisbawahi __...__). Jika tidak ada kunci untuk soal itu, isi []. Jangan menebak.
- Jangan mengubah isi soal; perbaiki hanya spasi yang berantakan.
- Abaikan judul, identitas sekolah, petunjuk umum, dan bagian kunci jawaban itu sendiri (jangan jadikan soal).
- Teks Arab (termasuk harakat dan tanda baca Arab) disalin persis seperti yang TERLIHAT di halaman; jangan diterjemahkan, ditransliterasi, atau diperbaiki ejaannya.
- Pada PDF, lapisan teks Arab sering rusak (harakat terlepas, huruf terbalik/terpotong, tanda arah teks). Jangan menyalin teks rusak itu: baca tampilan halaman dan tulis kata Arab utuh dengan urutan huruf dan harakat yang benar seperti terlihat.
- Rumus matematika (pecahan, pangkat, akar, integral, sigma, dll.) ditulis sebagai LaTeX di antara tanda $...$, mis. $\\frac{2}{5}$, $\\frac{(2a^3b^{-2})^2}{4a^{-1}b^3}$, $\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$, $\\iint_{44}^{43} 2$, $\\sum_e^e x_{y^2}$. Teks biasa dan angka tunggal tetap biasa.
- Ambil hanya soal yang punya pilihan jawaban; abaikan bagian isian, terjemahan, dan esai.
- Jika huruf pilihan di file salah urut atau dobel (mis. "c." dua kali), tetap ambil semua pilihan sesuai urutan tampilnya.`;

const MCMA_RULES = `Ekstrak SEMUA soal pilihan ganda kompleks (MCMA — jawaban benar bisa lebih dari satu) dari dokumen guru berikut, berapa pun formatnya.
- "question": teks pertanyaan saja, tanpa nomor soal di depannya.
- "options": daftar pilihan jawaban sesuai urutan di file (bisa A–F atau berupa daftar pernyataan), tanpa huruf "A." / "a)" / kotak centang di depannya.
- "answers": SEMUA indeks (mulai 0) jawaban benar HANYA jika file menuliskan kuncinya (mis. "Kunci Jawaban: 1. A, C", "Jawaban: B dan D", tanda ✓/☑/*, atau pilihan yang dicetak tebal **...** / digarisbawahi __...__). Jika tidak ada kunci untuk soal itu, isi []. Jangan menebak.
- Jangan mengubah isi soal; perbaiki hanya spasi yang berantakan.
- Abaikan judul, identitas sekolah, petunjuk umum, dan bagian kunci jawaban itu sendiri (jangan jadikan soal).
- Teks Arab (termasuk harakat dan tanda baca Arab) disalin persis seperti yang TERLIHAT di halaman; jangan diterjemahkan, ditransliterasi, atau diperbaiki ejaannya.
- Pada PDF, lapisan teks Arab sering rusak (harakat terlepas, huruf terbalik/terpotong, tanda arah teks). Jangan menyalin teks rusak itu: baca tampilan halaman dan tulis kata Arab utuh dengan urutan huruf dan harakat yang benar seperti terlihat.
- Rumus matematika (pecahan, pangkat, akar, integral, sigma, dll.) ditulis sebagai LaTeX di antara tanda $...$, mis. $\\frac{2}{5}$, $\\frac{(2a^3b^{-2})^2}{4a^{-1}b^3}$, $\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$, $\\iint_{44}^{43} 2$, $\\sum_e^e x_{y^2}$. Teks biasa dan angka tunggal tetap biasa.
- Ambil hanya soal yang punya pilihan jawaban; abaikan bagian isian, terjemahan, dan esai.
- Jika huruf pilihan di file salah urut atau dobel (mis. "c." dua kali), tetap ambil semua pilihan sesuai urutan tampilnya.`;

function errorMessage(status: number | undefined): string {
  if (status === 402) return "Kuota AI habis. Tambahkan kredit di pengaturan workspace, lalu coba lagi.";
  if (status === 403) return "Akses AI sedang dibatasi untuk workspace ini. Hubungi admin workspace.";
  if (status === 429) return "AI sedang sibuk. Tunggu sebentar lalu coba unggah lagi.";
  return "AI gagal membaca file. Coba lagi beberapa saat lagi.";
}

export type ImportSource = { text: string } | { pdf: { name: string; base64: string } };

export async function runExtraction(source: ImportSource, kind: ImportKind): Promise<ImportResult> {
  const apiKey = process.env["LOVABLE_API_KEY"];
  if (!apiKey) return { questions: [], error: "Fitur AI belum dikonfigurasi." };

  const request = getRequest();
  const runIdFetch = createLovableAiGatewayRunIdFetch(getLovableAiGatewayRunId(request));
  const provider = createOpenAI({
    baseURL: GATEWAY_URL,
    apiKey,
    headers: { "Lovable-API-Key": apiKey, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
    fetch: runIdFetch.fetch,
  });

  let streamError: unknown = null;
  try {
    const result = streamText({
      model: provider.responses(MODEL),
      instructions: kind === "pg" ? PG_RULES : MCMA_RULES,
      messages: [
        "text" in source
          ? { role: "user", content: `ISI DOKUMEN:\n\n${source.text}` }
          : { role: "user", content: [
              { type: "text", text: "Dokumen guru terlampir sebagai PDF." },
              { type: "file", filename: source.pdf.name, data: source.pdf.base64, mediaType: "application/pdf" },
            ] },
      ],
      output: Output.object({ schema }),
      abortSignal: request.signal,
      onError: ({ error }) => { streamError = error; },
      providerOptions: {
        openai: {
          store: false,
          forceReasoning: true,
          reasoningEffort: "low",
          reasoningSummary: "auto",
          include: ["reasoning.encrypted_content"],
        },
      },
    });
    const output = await result.output;
    const questions = normalizeQuestions(output.questions, kind);
    if (questions.length === 0) {
      return { questions: [], error: kind === "pg" ? "Tidak ditemukan soal pilihan ganda di file ini." : "Tidak ditemukan soal PG kompleks (MCMA) di file ini." };
    }
    return { questions, error: null };
  } catch (error) {
    const err = (streamError ?? error) as { statusCode?: number; responseBody?: string };
    console.error("Question import AI error", err?.statusCode, err?.responseBody ?? error, "stream:", streamError, "aborted:", request.signal.aborted);
    if (NoObjectGeneratedError.isInstance(error)) {
      return { questions: [], error: "AI tidak bisa memahami isi file. Pastikan file berisi soal." };
    }
    return { questions: [], error: errorMessage(err?.statusCode) };
  }
}
