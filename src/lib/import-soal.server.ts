import { createOpenAI } from "@ai-sdk/openai";
import { generateObject, type LanguageModel } from "ai";
import { z } from "zod";
import { normalizeQuestions, type ImportKind, type ImportResult } from "./import-soal";

const schema = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.array(z.string()),
      answer: z.number().nullable(),
    }),
  ),
});

const PG_RULES = `Kamu adalah asisten pengajar yang mengekstrak soal ujian sekolah dari teks dokumen Word.
Tugas: Ekstrak SEMUA soal pilihan ganda dari dokumen guru berikut, berapa pun formatnya.
Aturan:
- "question": teks pertanyaan saja, tanpa nomor soal di depannya.
- "options": daftar pilihan jawaban sesuai urutan di file (bisa A-C, A-D, atau A-E), tanpa huruf opsi "A." / "a)" di depannya.
- "answer": indeks (angka mulai 0, di mana A=0, B=1, C=2, dst) dari jawaban benar HANYA jika file secara eksplisit menuliskan kunci jawaban (mis. "Kunci Jawaban: 1. B", "Jawaban: C", tanda checklist/bintang, atau teks tebal/garis bawah). Jika tidak ada kunci untuk soal itu, isi null. Jangan menebak jawaban!
- Jangan mengubah redaksi pertanyaan atau substansi materi.
- Abaikan judul lembar ujian, identitas sekolah, petunjuk umum pengerjaan, dan kop surat.`;

const ESAI_RULES = `Kamu adalah asisten pengajar yang mengekstrak soal ujian sekolah dari teks dokumen Word.
Tugas: Ekstrak SEMUA soal esai/uraian/isian dari dokumen guru berikut, berapa pun formatnya.
Aturan:
- "question": teks pertanyaan saja, tanpa nomor soal di depannya.
- "options": selalu array kosong [].
- "answer": selalu null.
- Jangan mengubah substansi pertanyaan.
- Abaikan judul lembar ujian, identitas sekolah, petunjuk umum, dan kop surat.`;

function getAiModel(): { model: LanguageModel; error: string | null } {
  // 1. Dukungan Google Gemini API (menggunakan OpenAI-compatible endpoint Google atau OpenRouter / direct)
  const geminiKey = process.env["GEMINI_API_KEY"];
  if (geminiKey) {
    const gemini = createOpenAI({
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
      apiKey: geminiKey,
    });
    // Menggunakan model Gemini 2.5 Flash / 1.5 Flash yang cepat dan akurat
    return {
      model: gemini.chat(process.env["GEMINI_MODEL"] || "gemini-1.5-flash"),
      error: null,
    };
  }

  // 2. Dukungan OpenAI API langsung
  const openAiKey = process.env["OPENAI_API_KEY"];
  if (openAiKey) {
    const openai = createOpenAI({
      baseURL: process.env["OPENAI_BASE_URL"] || "https://api.openai.com/v1",
      apiKey: openAiKey,
    });
    return {
      model: openai.chat(process.env["OPENAI_MODEL"] || "gpt-4o-mini"),
      error: null,
    };
  }

  return {
    model: null as unknown as LanguageModel,
    error: "Kunci API AI belum dikonfigurasi. Harap tambahkan GEMINI_API_KEY atau OPENAI_API_KEY di file .env server.",
  };
}

export async function runExtraction(text: string, kind: ImportKind): Promise<ImportResult> {
  const { model, error } = getAiModel();
  if (error || !model) {
    return { questions: [], error };
  }

  try {
    const result = await generateObject({
      model,
      system: kind === "pg" ? PG_RULES : ESAI_RULES,
      prompt: `DOKUMEN SOAL UJIAN:\n\n${text}`,
      schema,
    });

    const parsedQuestions = result.object.questions;
    const questions = normalizeQuestions(parsedQuestions, kind);

    if (questions.length === 0) {
      return {
        questions: [],
        error: kind === "pg" ? "Tidak ditemukan soal pilihan ganda di file ini." : "Tidak ditemukan soal esai di file ini.",
      };
    }

    return { questions, error: null };
  } catch (err: unknown) {
    console.error("[AI Extraction Error]", err);
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("quota") || message.includes("429")) {
      return { questions: [], error: "Kuota atau rate limit AI tercapai. Coba beberapa saat lagi." };
    }
    if (message.includes("API key") || message.includes("401") || message.includes("403")) {
      return { questions: [], error: "API Key AI tidak valid atau tidak memiliki izin akses." };
    }
    return { questions: [], error: `Gagal memproses dokumen dengan AI: ${message}` };
  }
}
