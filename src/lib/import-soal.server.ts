import { createOpenAI } from "@ai-sdk/openai";
import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import { normalizeQuestions, type ImportKind, type ImportResult } from "./import-soal";

// Matikan log warning deprecation AI SDK jika diperlukan
if (typeof process !== "undefined" && process.env) {
  process.env["AI_SDK_LOG_WARNINGS"] = "false";
}

const schema = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.array(z.string()),
      categories: z.array(z.string()).nullable(),
      answer: z.number().nullable(),
      answers: z.array(z.number()).nullable(),
      image_ref: z.string().nullable(),
    }),
  ),
});

const COMMON_INSTRUCTIONS = `
PANDUAN KHUSUS BAHASA ARAB DAN MATEMATIKA:
- BAHASA ARAB & HARAKAT:
  * Pertahankan huruf Arab asli berserta SELURUH harakatnya (fathah, kasrah, dhammah, sukun, tasydid, tanwin / fathatain ً) secara utuh, rapi, dan benar sesuai kaidah ejaan bahasa Arab standar (contoh: صَبَاحُ الخَيْرِ, أَهْلًا وَسَهْلًا, شُكْرًا, كَيْفَ حَالُكَ؟).
  * PERHATIKAN HARAKAT FATHAH GANDA / TANWIN (Fathatain):
    - Pada PDF seringkali tanda fathatain (tanwin -an) terekstrak salah menjadi huruf alif ganda ("اا") atau alif diapit huruf lain (contoh: "شكراا" atau "ش كارا" atau "عفواا" atau "ع ف اوا").
    - Kamu HARUS memperbaiki kesalahan ekstraksi ini menjadi harakat tanwin (fathatain) yang benar:
      * "شكراا" / "ش كارا" -> "شُكْرًا" (syukran, dengan huruf ra berharakat fathatain di atas alif: رًا, BUKAN alif ganda "راا").
      * "عفواا" / "ع ف اوا" -> "عَفْوًا" (afwan, dengan huruf wau berharakat fathatain di atas alif: وًا).
      * "اهلاا" / "لًها" -> "أَهْلًا" (ahlan).
  * Seringkali dokumen PDF mengekstrak huruf Arab terpisah-pisah spasi (contoh: "َ هاًل َو َس هاًل" atau "َصبَا ُح ال َخي ر" atau "كارا شُ"). Tugasmu adalah MEREKONSTRUKSI dan MENYATUKAN KEMBALI huruf dan harakat yang terpecah tersebut menjadi kata dan kalimat bahasa Arab yang benar, menyatu, bersambung, dan mudah dibaca (contoh: "أَهْلًا وَسَهْلًا", "صَبَاحُ الخَيْرِ", "شُكْرًا").
  * Jangan membalik urutan kata/huruf Arab yang terbalik akibat RTL/LTR pada PDF.
  * Jangan mengganti atau menerjemahkan teks Arab ke huruf latin jika di soal/opsi aslinya berbentuk Arab.
- MATEMATIKA & RUMUS EQUATION: Rumus dari Equation Word sudah dikonversi menjadi LaTeX yang diapit tanda dolar, contoh: $\\frac{1}{2}$, $x^{2}$, $\\sqrt{16}$. WAJIB salin bagian $...$ tersebut PERSIS apa adanya (termasuk tanda $ dan backslash) ke dalam teks soal/opsi. Untuk rumus yang ditulis biasa (bukan Equation), tuliskan juga sebagai LaTeX dalam $...$, contoh: x² -> $x^{2}$, 3/4 -> $\\frac{3}{4}$, √25 -> $\\sqrt{25}$. Jangan hilangkan rumus matematika.
- TABEL DAN GAMBAR SOAL:
  * TABEL: Jika teks soal memiliki data tabel (tabel markdown dengan tanda pipe '|' dan baris divider '|---|'), PERTAHANKAN seluruh isi struktur tabel tersebut secara utuh di dalam teks "question". Jangan menghapus atau menghilangkan tabel karena siswa memerlukan tabel untuk membaca soal!
  * GAMBAR LAMPIRAN: Jika pada soal ada penanda [GAMBAR: id] (contoh: [GAMBAR: img_1]), masukkan nilai "img_1" tersebut ke dalam field "image_ref", dan HAPUS tag teks [GAMBAR: ...] dari pertanyaan agar teks rapi.
- KELENGKAPAN NARASI / STIMULUS SOAL (SANGAT PENTING):
  * Jika sebuah soal memiliki beberapa baris atau beberapa paragraf (misalnya: paragraf 1 berisi cerita/wacana/data seperti "Pak Tono memiliki sebidang kebun...", diikuti paragraf 2 berisi instruksi/pertanyaan seperti "Berdasarkan keterangan tersebut..."), WAJIB sertakan SEMUA baris dan paragraf tersebut secara UTUH ke dalam field "question" (gunakan baris baru "\\n" antar paragraf).
  * DILARANG KERAS memotong, meringkas, atau membuang kalimat/paragraf pengantar di atas kata "Berdasarkan...", "Dari teks tersebut...", "Perhatikan...", dll.
`;

const PG_RULES = `Kamu adalah asisten pengajar yang mengekstrak soal ujian sekolah dari teks dokumen Word atau PDF.
Tugas: Ekstrak SEMUA soal pilihan ganda (jawaban tunggal) dari dokumen guru berikut, berapa pun formatnya.
${COMMON_INSTRUCTIONS}
Aturan:
- "question": SELURUH teks soal secara utuh termasuk semua paragraf cerita/wacana/stimulus pengantar dan kalimat pertanyaannya, tanpa nomor soal di depannya dan TANPA tag [GAMBAR: id] di dalam redaksi teks pertanyaan.
- "options": daftar pilihan jawaban sesuai urutan di file (bisa A-C, A-D, atau A-E), tanpa huruf opsi "A." / "a)" di depannya.
- "answer": indeks (angka mulai 0, di mana A=0, B=1, C=2, dst) dari jawaban benar HANYA jika file secara eksplisit menuliskan kunci jawaban (mis. "Kunci Jawaban: 1. B", "Jawaban: C", tanda checklist/bintang, atau teks tebal/garis bawah). Jika tidak ada kunci untuk soal itu, isi null. Jangan menebak jawaban!
- "image_ref": jika pada butir soal terdapat tag/tanda lampiran gambar seperti [GAMBAR: img_1] atau [GAMBAR: id], ambil dan isi id tersebut (misal "img_1"). Jika tidak ada gambar pada soal, isi null.
- Jangan mengubah redaksi pertanyaan atau substansi materi.
- Abaikan judul lembar ujian, identitas sekolah, petunjuk umum pengerjaan, dan kop surat.`;

const MC_RULES = `Kamu adalah asisten pengajar yang mengekstrak soal ujian sekolah dari teks dokumen Word atau PDF.
Tugas: Ekstrak SEMUA soal Multiple Choice / Pilihan Ganda Kompleks (di mana jawaban benar bisa LEBIH DARI SATU) dari dokumen guru.
${COMMON_INSTRUCTIONS}
Aturan:
- "question": SELURUH teks soal secara utuh termasuk semua paragraf cerita/wacana/stimulus pengantar dan kalimat pertanyaannya, tanpa nomor soal di depannya dan TANPA tag [GAMBAR: id] di dalam redaksi teks pertanyaan.
- "options": daftar pilihan jawaban sesuai urutan di file (A, B, C, D, dst), tanpa huruf opsi di depannya.
- "answers": array indeks angka (mulai 0, di mana A=0, B=1, C=2, dst) dari SEMUA jawaban benar yang tertera di dokumen (misal kunci jawaban: "A dan C" -> [0, 2], atau beberapa opsi bertanda centang/tebal). Jika kunci tidak tertera, isi array kosong [].
- "image_ref": jika pada butir soal terdapat tag/tanda lampiran gambar seperti [GAMBAR: img_1] atau [GAMBAR: id], ambil dan isi id tersebut (misal "img_1"). Jika tidak ada gambar pada soal, isi null.
- Jangan mengubah redaksi pertanyaan atau substansi materi.
- Abaikan judul lembar ujian, identitas sekolah, petunjuk umum pengerjaan, dan kop surat.`;

const ESAI_RULES = `Kamu adalah asisten pengajar yang mengekstrak soal ujian sekolah dari teks dokumen Word atau PDF.
Tugas: Ekstrak SEMUA soal esai/uraian/isian dari dokumen guru berikut, berapa pun formatnya.
${COMMON_INSTRUCTIONS}
Aturan:
- "question": SELURUH teks soal secara utuh termasuk semua paragraf cerita/wacana/stimulus pengantar dan kalimat pertanyaannya, tanpa nomor soal di depannya dan TANPA tag [GAMBAR: id] di dalam redaksi teks pertanyaan.
- "options": selalu array kosong [].
- "answer": selalu null.
- "image_ref": jika pada butir soal terdapat tag/tanda lampiran gambar seperti [GAMBAR: img_1] atau [GAMBAR: id], ambil dan isi id tersebut (misal "img_1"). Jika tidak ada gambar pada soal, isi null.
- Jangan mengubah substansi pertanyaan.
- Abaikan judul lembar ujian, identitas sekolah, petunjuk umum, dan kop surat.`;

const KATEGORI_RULES = `Kamu adalah asisten pengajar yang mengekstrak soal ujian sekolah dari teks dokumen Word atau PDF.
Tugas: Ekstrak SEMUA soal tipe Kategori / Matriks Benar-Salah (tabel pernyataan vs pilihan Benar/Salah atau kategori lainnya) dari dokumen guru.
${COMMON_INSTRUCTIONS}
Aturan:
- "question": WAJIB berisi SELURUH teks soal secara utuh sebelum tabel pernyataan, menggabungkan SEMUA paragraf cerita/stimulus/data awal DAN kalimat instruksi/perintah soal (contoh: "Pak Tono memiliki sebidang kebun. Sebanyak 0,45 bagian ditanami jagung, $\\frac{2}{5}$ bagian ditanami cabai, dan 15% bagian ditanami singkong.\\nBerdasarkan keterangan tersebut, berilah tanda centang (V) pada kolom Benar atau Salah untuk setiap pernyataan berikut."), tanpa nomor soal utama di depannya dan TANPA tag [GAMBAR: id]. JANGAN PERNAH membuang paragraf cerita/stimulus di atas kata "Berdasarkan..."!
- "options": array teks baris-baris pernyataan yang akan dikategorikan (contoh: ["Gaya dapat mengubah bentuk benda.", "Gaya dapat mengubah arah gerak benda.", "Gaya tidak dapat membuat benda diam menjadi bergerak."]).
- "categories": array nama kategori kolom (biasanya ["Benar", "Salah"]). Jika dokumen menggunakan kategori lain seperti ["Sesuai", "Tidak Sesuai"] atau ["Fakta", "Opini"], gunakan nama tersebut.
- "answers": array indeks kategori (angka mulai 0) yang merupakan kunci jawaban benar untuk SETIAP baris pernyataan. Indeks 0 merujuk ke kategori pertama (misal Benar), indeks 1 merujuk ke kategori kedua (misal Salah). Contoh: jika pernyataan 1 Benar, pernyataan 2 Benar, pernyataan 3 Salah, maka answers = [0, 0, 1]. Jika kunci tidak tertulis di dokumen, default-kan [0, 0, ...].
- "image_ref": jika pada butir soal terdapat tag/tanda lampiran gambar seperti [GAMBAR: img_1] atau [GAMBAR: id], ambil dan isi id tersebut (misal "img_1"). Jika tidak ada gambar pada soal, isi null.
- Jangan mengubah redaksi pertanyaan atau substansi materi.
- Abaikan judul lembar ujian, identitas sekolah, petunjuk umum pengerjaan, dan kop surat.`;

function getAiModel(): { model: LanguageModel; error: string | null } {
  // 1. Dukungan Google Gemini API (menggunakan OpenAI-compatible endpoint Google)
  const geminiKey = process.env["GEMINI_API_KEY"];
  if (geminiKey) {
    const gemini = createOpenAI({
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
      apiKey: geminiKey,
    });

    // Gunakan gemini-2.5-flash / gemini-2.5-flash-lite sebagai default tercepat dan stabil
    let modelName = process.env["GEMINI_MODEL"] || "gemini-2.5-flash";
    if (modelName === "gemini-1.5-flash") {
      modelName = "gemini-2.5-flash";
    }

    return {
      model: gemini.chat(modelName),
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

export async function runExtraction(
  text: string,
  kind: ImportKind,
  imageMap?: Record<string, string>,
): Promise<ImportResult> {
    const { model, error } = getAiModel();
    if (error || !model) {
      return { questions: [], error };
    }

    try {
      let systemPrompt = PG_RULES;
      if (kind === "esai") systemPrompt = ESAI_RULES;
      else if (kind === "mc") systemPrompt = MC_RULES;
      else if (kind === "kategori") systemPrompt = KATEGORI_RULES;

      const result = await generateText({
        model,
        temperature: 0,
        system: systemPrompt,
        prompt: `DOKUMEN SOAL UJIAN:\n\n${text}`,
        output: Output.object({ schema }),
      });

      const parsedQuestions = result.output.questions;
      const questions = normalizeQuestions(parsedQuestions, kind, imageMap);

      if (questions.length === 0) {
        return {
          questions: [],
          error:
            kind === "pg"
              ? "Tidak ditemukan soal pilihan ganda di file ini."
              : kind === "mc"
                ? "Tidak ditemukan soal multiple choice (PG kompleks) di file ini."
                : kind === "kategori"
                  ? "Tidak ditemukan soal kategori (Benar/Salah) di file ini."
                  : "Tidak ditemukan soal esai di file ini.",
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
      if (message.includes("404") || message.includes("not found")) {
        return { questions: [], error: "Model AI tidak ditemukan (404). Sistem merekomendasikan model 'gemini-2.5-flash' pada GEMINI_MODEL." };
      }
      return { questions: [], error: `Gagal memproses dokumen dengan AI: ${message}` };
    }
  }
