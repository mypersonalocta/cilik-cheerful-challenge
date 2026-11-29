import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";
import { toJSONAsync, fromCrossJSON } from "seroval";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

// Baca .env manual
const envPath = path.join(rootDir, ".env");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  for (const line of envContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error("ERROR: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di .env");
  process.exit(1);
}

const args = process.argv.slice(2);
const getStrArg = (name, def = "") => {
  const found = args.find((a) => a.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3).replace(/\/+$/, "") : def;
};
const getNumArg = (name, def) => {
  const found = args.find((a) => a.startsWith(`--${name}=`));
  return found ? Number(found.split("=")[1]) : def;
};
const getKeepHistoryMode = () => {
  if (args.includes("--keep-history")) return "full";
  const raw = getStrArg("keep-history", "false").toLowerCase();
  if (raw === "true" || raw === "1" || raw === "yes" || raw === "ya") return "full";
  if (raw === "snapshot" || raw === "orphan") return "snapshot";
  return "none";
};

let BASE_URL = getStrArg("url");
if (!BASE_URL) {
  console.error(
    "Penggunaan:\n  node scripts/load-test-e2e.mjs --url=https://domain-anda.com --users=300 --questions=30 --concurrency=30 --keep-history=true"
  );
  process.exit(1);
}

const TOTAL_USERS = getNumArg("users", 50);
const TOTAL_QUESTIONS = getNumArg("questions", 30);
// Default: siswa mengerjakan seluruh soal (30/30) sehingga riwayat jawaban penuh & nyata
const ANSWERS_PER_USER = getNumArg("answers", TOTAL_QUESTIONS);
// Default concurrency 15 aman untuk shared hosting CloudLinux (EP 20-30); naikkan mis. 50-100 jika di VPS
const CONCURRENCY = getNumArg("concurrency", Math.min(15, TOTAL_USERS));
const SUBMIT_CONCURRENCY = getNumArg("submit-concurrency", TOTAL_USERS);
const SUBMIT_JITTER_MS = getNumArg("submit-jitter", 15000);
const KEEP_HISTORY = getKeepHistoryMode();
let totalOverloadRetries = 0;

// Hash ID deterministik TanStack Start Server Functions (src/lib/student-exam.functions.ts)
const FN_IDS = {
  login: "fcfff84c090fbeaed3f564704624d933897e46b311acf389da197ff2cf00b7ac",
  getSession: "15bae44a4b12f57f4883738acca2798e5714f6dce26fc48f4be2d2922cf99984",
  getStatus: "4927e61f8f2ac10013c9bf5bbbf5a05ad6837d7433403382d0973da2e56991d7",
  saveAnswer: "eb223e62de79d3e39e435aa1daff2c9997ce86e661e2219d8a7791663c906cd7",
  finishExam: "c7b65337d5baa7373f22382746e3a08a45cd3eefcf78923a864b5c49c7d45f4c",
};

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function summarize(label, durations, errors) {
  const sorted = [...durations].sort((a, b) => a - b);
  const avg = sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : 0;
  console.log(`\n[${label}]`);
  console.log(`  Sukses : ${durations.length} / ${durations.length + errors.length} | Gagal: ${errors.length}`);
  console.log(
    `  Latensi: avg=${avg}ms | p50=${percentile(sorted, 50)}ms | p95=${percentile(sorted, 95)}ms | p99=${percentile(sorted, 99)}ms | max=${sorted[sorted.length - 1] ?? 0}ms`,
  );
  if (errors.length > 0) {
    console.log(`  Contoh error: ${errors[0]}`);
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

/** Ekstrak nilai cookie ucc_student_session dari header Set-Cookie */
function extractSessionCookie(res) {
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  for (const c of setCookies) {
    const m = c.match(/ucc_student_session=([^;]+)/);
    if (m) return `ucc_student_session=${m[1]}`;
  }
  return null;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function parseTssResponse(res) {
  const text = await res.text();
  if (!res.ok) {
    const srv = res.headers.get("server") || "";
    throw new Error(`HTTP ${res.status}${srv ? ` (${srv})` : ""}: ${text.slice(0, 150)}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    throw new Error(`Respons bukan JSON (${ct}): ${text.slice(0, 120)}`);
  }
  const raw = JSON.parse(text);
  const decoded = res.headers.get("x-tss-serialized") ? fromCrossJSON(raw, { refs: new Map() }) : raw;
  return decoded && typeof decoded === "object" && "result" in decoded ? decoded.result : decoded;
}

function isOverloadError(err) {
  const msg = String(err?.message || err || "");
  return /HTTP (508|502|503|504|429)|Resource Limit|fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg);
}

async function fetchWithOverloadRetry(doRequest, maxRetries = 4) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await doRequest();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isOverloadError(err)) {
        throw err;
      }
      totalOverloadRetries++;
      const backoffMs = (attempt + 1) * 900 + Math.floor(Math.random() * 1600);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  throw lastErr;
}

async function callServerFnPost(fnId, data, cookie) {
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    origin: BASE_URL,
    referer: `${BASE_URL}/`,
    "user-agent": BROWSER_UA,
    "x-tsr-serverFn": "true",
    "sec-fetch-site": "same-origin",
    "sec-fetch-mode": "cors",
    "sec-fetch-dest": "empty",
  };
  if (cookie) headers.cookie = cookie;

  const body =
    data !== undefined
      ? JSON.stringify(await toJSONAsync({ data }))
      : JSON.stringify(await toJSONAsync({}));

  return fetchWithOverloadRetry(async () => {
    const res = await fetch(`${BASE_URL}/_serverFn/${fnId}`, {
      method: "POST",
      headers,
      body,
    });
    const result = await parseTssResponse(res);
    return { res, result };
  });
}

async function callServerFnGet(fnId, cookie) {
  const headers = {
    accept: "application/json",
    origin: BASE_URL,
    referer: `${BASE_URL}/`,
    "user-agent": BROWSER_UA,
    "x-tsr-serverFn": "true",
    "sec-fetch-site": "same-origin",
    "sec-fetch-mode": "cors",
    "sec-fetch-dest": "empty",
  };
  if (cookie) headers.cookie = cookie;

  return fetchWithOverloadRetry(async () => {
    const res = await fetch(`${BASE_URL}/_serverFn/${fnId}`, {
      method: "GET",
      headers,
    });
    const result = await parseTssResponse(res);
    return { res, result };
  });
}

// Bank 30 soal SD realistis (20 PG + 5 PG Kompleks + 5 Kategori Benar/Salah)
const REALISTIC_QUESTION_TEMPLATES = [
  // 20 Soal Pilihan Ganda (pg) — kunci bervariasi A/B/C/D
  { kind: "pg", question: "Hasil dari 245 + 378 - 156 adalah ...", options: ["457", "467", "477", "487"], answer: 1 },
  { kind: "pg", question: "KPK dari bilangan 12 dan 18 adalah ...", options: ["24", "36", "48", "72"], answer: 1 },
  { kind: "pg", question: "Sebuah persegi memiliki panjang sisi 14 cm. Keliling persegi tersebut adalah ...", options: ["42 cm", "48 cm", "56 cm", "196 cm"], answer: 2 },
  { kind: "pg", question: "Bentuk pecahan paling sederhana dari 18/24 adalah ...", options: ["2/3", "3/4", "4/6", "6/8"], answer: 1 },
  { kind: "pg", question: "Hasil dari 15 × 12 : 6 adalah ...", options: ["25", "30", "35", "45"], answer: 1 },
  { kind: "pg", question: "Proses tumbuhan hijau memasak makanannya sendiri dengan bantuan cahaya matahari disebut ...", options: ["Respirasi", "Adaptasi", "Fotosintesis", "Metamorfosis"], answer: 2 },
  { kind: "pg", question: "Perubahan wujud benda dari cair menjadi gas disebut ...", options: ["Membeku", "Mencair", "Menguap", "Mengembun"], answer: 2 },
  { kind: "pg", question: "Alat pernapasan utama pada ikan adalah ...", options: ["Paru-paru", "Trakea", "Insang", "Kulit"], answer: 2 },
  { kind: "pg", question: "Planet terbesar di dalam tata surya kita adalah ...", options: ["Bumi", "Mars", "Saturnus", "Jupiter"], answer: 3 },
  { kind: "pg", question: "Gaya yang menyebabkan buah kelapa jatuh dari pohon ke tanah adalah gaya ...", options: ["Magnet", "Gesek", "Pegas", "Gravitasi"], answer: 3 },
  { kind: "pg", question: "Lambang sila keempat Pancasila adalah ...", options: ["Bintang", "Pohon Beringin", "Kepala Banteng", "Padi dan Kapas"], answer: 2 },
  { kind: "pg", question: "Semboyan bangsa Indonesia yang tertulis pada pita burung Garuda adalah ...", options: ["Tut Wuri Handayani", "Bhinneka Tunggal Ika", "Bersatu Kita Teguh", "Indonesia Raya"], answer: 1 },
  { kind: "pg", question: "Sikap menghargai perbedaan agama dan suku di lingkungan sekolah mencerminkan pengamalan Pancasila sila ke-...", options: ["Satu", "Dua", "Tiga", "Lima"], answer: 2 },
  { kind: "pg", question: "Ibukota Provinsi Jawa Timur adalah ...", options: ["Semarang", "Bandung", "Surabaya", "Yogyakarta"], answer: 2 },
  { kind: "pg", question: "Proklamasi Kemerdekaan Republik Indonesia dibacakan pada tanggal ...", options: ["1 Juni 1945", "17 Agustus 1945", "28 Oktober 1928", "10 November 1945"], answer: 1 },
  { kind: "pg", question: "Lawan kata (antonim) dari kata 'hemat' adalah ...", options: ["Rajin", "Boros", "Cermat", "Murah"], answer: 1 },
  { kind: "pg", question: "Kalimat yang berisi ajakan biasanya ditandai dengan kata ...", options: ["Mengapa", "Ayo", "Siapa", "Kapan"], answer: 1 },
  { kind: "pg", question: "Ide utama yang dibahas dalam suatu paragraf disebut ...", options: ["Kalimat penjelas", "Gagasan pokok", "Alur cerita", "Latar tempat"], answer: 1 },
  { kind: "pg", question: "Penulisan huruf kapital yang tepat terdapat pada kalimat ...", options: ["budi pergi ke pasar hari minggu.", "Ibu membeli jeruk di Pasar Baru.", "adik lahir pada bulan agustus.", "Sungai musi terletak di palembang."], answer: 1 },
  { kind: "pg", question: "Volume sebuah kubus yang memiliki panjang rusuk 5 cm adalah ...", options: ["25 cm³", "75 cm³", "100 cm³", "125 cm³"], answer: 3 },

  // 5 Soal Pilihan Ganda Kompleks (mc) — lebih dari 1 jawaban benar
  {
    kind: "mc",
    question: "Manakah di bawah ini yang termasuk hewan mamalia (menyusui anaknya)?",
    options: ["Kucing", "Ayam", "Lumba-lumba", "Katak"],
    answers: [0, 2],
  },
  {
    kind: "mc",
    question: "Pilihlah sumber energi terbarukan yang ramah lingkungan!",
    options: ["Energi surya (matahari)", "Batu bara", "Energi angin", "Minyak bumi"],
    answers: [0, 2],
  },
  {
    kind: "mc",
    question: "Manakah bilangan di bawah ini yang merupakan bilangan prima?",
    options: ["7", "9", "11", "13"],
    answers: [0, 2, 3],
  },
  {
    kind: "mc",
    question: "Contoh perilaku yang mencerminkan sila kedua Pancasila di sekolah adalah ...",
    options: ["Menjenguk teman yang sakit", "Mengejek teman yang berbeda suku", "Membantu teman yang terjatuh", "Menyontek saat ulangan"],
    answers: [0, 2],
  },
  {
    kind: "mc",
    question: "Manakah bangun ruang di bawah ini yang memiliki sisi berbentuk persegi atau persegi panjang?",
    options: ["Kubus", "Bola", "Balok", "Kerucut"],
    answers: [0, 2],
  },

  // 5 Soal Kategori Benar / Salah (kategori)
  {
    kind: "kategori",
    question: "Tentukan Benar atau Salah untuk setiap pernyataan tentang sifat benda berikut!",
    options: [
      "Benda padat memiliki bentuk dan volume yang tetap.",
      "Benda cair tidak dapat mengalir dari tempat tinggi ke tempat rendah.",
      "Udara termasuk benda gas yang mengisi seluruh ruangan.",
    ],
    categories: ["Benar", "Salah"],
    answers: [0, 1, 0],
  },
  {
    kind: "kategori",
    question: "Perhatikan pernyataan matematika berikut dan pilihlah Benar atau Salah!",
    options: [
      "Sudut siku-siku besarnya adalah 90 derajat.",
      "Segitiga sama sisi memiliki tiga sisi yang sama panjang.",
      "1 kilometer sama dengan 100 meter.",
    ],
    categories: ["Benar", "Salah"],
    answers: [0, 0, 1],
  },
  {
    kind: "kategori",
    question: "Tentukan Benar atau Salah mengenai tata tertib dan kewajiban siswa di sekolah!",
    options: [
      "Menjaga kebersihan kelas adalah tanggung jawab seluruh warga kelas.",
      "Datang terlambat ke sekolah merupakan hak setiap siswa.",
      "Mendengarkan penjelasan guru dengan tertib termasuk kewajiban siswa.",
    ],
    categories: ["Benar", "Salah"],
    answers: [0, 1, 0],
  },
  {
    kind: "kategori",
    question: "Tentukan Benar atau Salah tentang tata surya dan bumi!",
    options: [
      "Matahari adalah pusat tata surya.",
      "Bulan memancarkan cahayanya sendiri seperti bintang.",
      "Rotasi bumi menyebabkan terjadinya siang dan malam.",
    ],
    categories: ["Benar", "Salah"],
    answers: [0, 1, 0],
  },
  {
    kind: "kategori",
    question: "Tentukan Benar atau Salah mengenai penggunaan Bahasa Indonesia yang baik!",
    options: [
      "Tanda tanya (?) digunakan pada akhir kalimat tanya.",
      "Nama orang tidak perlu diawali dengan huruf kapital.",
      "Tanda titik (.) digunakan untuk mengakhiri kalimat berita.",
    ],
    categories: ["Benar", "Salah"],
    answers: [0, 1, 0],
  },
];

const FIRST_NAMES = [
  "Ahmad", "Siti", "Budi", "Nabila", "Rizky", "Aisyah", "Dimas", "Putri", "Fajar", "Zahra",
  "Reza", "ayu", "Ilham", "Kirana", "Bagas", "alsa", "rafi", "Khansa", "Galih", "Nadira",
];
const LAST_NAMES = [
  "Fauzan", "Rahmawati", "Santoso", "Pratama", "Lestari", "Saputra", "Wulandari", "Hidayat", "Permata", "Nugroho",
  "Kusuma", "Ramadhan", "Setiawan", "Azzahra", "Maulana",
];

function buildStudentName(idx) {
  const f = FIRST_NAMES[idx % FIRST_NAMES.length];
  const l = LAST_NAMES[Math.floor(idx / FIRST_NAMES.length) % LAST_NAMES.length];
  const capF = f.charAt(0).toUpperCase() + f.slice(1);
  return `${capF} ${l} (${idx + 1})`;
}

function buildQuestionPayload(totalQuestions, classId, subjectId, runTag) {
  return Array.from({ length: totalQuestions }, (_, i) => {
    const tpl = REALISTIC_QUESTION_TEMPLATES[i % REALISTIC_QUESTION_TEMPLATES.length];
    const suffix = i >= REALISTIC_QUESTION_TEMPLATES.length ? ` [Seri ${Math.floor(i / REALISTIC_QUESTION_TEMPLATES.length) + 1}]` : "";
    if (tpl.kind === "pg") {
      return {
        class_id: classId,
        subject_id: subjectId,
        kind: "pg",
        question: `${tpl.question}${suffix}`,
        options: tpl.options,
        answer: tpl.answer,
      };
    }
    if (tpl.kind === "mc") {
      return {
        class_id: classId,
        subject_id: subjectId,
        kind: "mc",
        question: `${tpl.question}${suffix}`,
        options: tpl.options,
        answers: tpl.answers,
      };
    }
    return {
      class_id: classId,
      subject_id: subjectId,
      kind: "kategori",
      question: `${tpl.question}${suffix}`,
      options: tpl.options,
      categories: tpl.categories,
      answers: tpl.answers,
    };
  });
}

/** Buat jawaban siswa realistis (sebagian besar benar, sebagian keliru wajar agar riwayat jawaban tampak nyata) */
function pickRealisticAnswer(qMeta, proficiency) {
  if (qMeta.kind === "pg") {
    if (Math.random() < proficiency) return qMeta.answer;
    const wrongChoices = qMeta.options.map((_, idx) => idx).filter((idx) => idx !== qMeta.answer);
    return wrongChoices[Math.floor(Math.random() * wrongChoices.length)];
  }
  if (qMeta.kind === "mc") {
    if (Math.random() < proficiency) return [...qMeta.answers];
    // Pilih sebagian kunci atau tambah 1 pengecoh
    const allIdx = qMeta.options.map((_, idx) => idx);
    const wrongIdx = allIdx.filter((idx) => !qMeta.answers.includes(idx));
    if (Math.random() < 0.5 && qMeta.answers.length > 1) {
      return [qMeta.answers[0]];
    }
    return [...qMeta.answers.slice(0, 1), wrongIdx[0] ?? 0].sort((a, b) => a - b);
  }
  // kategori: jawab tiap baris pernyataan
  return qMeta.answers.map((trueCat) => {
    if (Math.random() < proficiency) return trueCat;
    return trueCat === 0 ? 1 : 0;
  });
}

/** Hitung nilai akhir ekspektasi persis sesuai rumus server (src/lib/score-breakdown.ts) */
function computeExpectedFinalScore(questionBankById, allQuestionIds, studentAnswers) {
  let pgCorrect = 0, pgTotal = 0;
  let mcCorrect = 0, mcTotal = 0;
  let katCorrect = 0, katTotal = 0;

  for (const qid of allQuestionIds) {
    const q = questionBankById.get(qid);
    if (!q) continue;
    const ans = studentAnswers[qid];

    if (q.kind === "pg") {
      pgTotal += 1;
      if (ans !== undefined && ans !== null && Number(ans) === q.answer) {
        pgCorrect += 1;
      }
    } else if (q.kind === "mc") {
      const keySet = new Set((q.answers || []).map(Number));
      const totalKeys = keySet.size;
      mcTotal += totalKeys > 0 ? totalKeys : 1;
      if (Array.isArray(ans) && totalKeys > 0) {
        const studentSet = new Set(ans.map(Number));
        let right = 0, wrong = 0;
        studentSet.forEach((v) => {
          if (keySet.has(v)) right += 1;
          else wrong += 1;
        });
        mcCorrect += Math.max(0, right - wrong);
      }
    } else if (q.kind === "kategori") {
      const keys = q.answers || [];
      katTotal += keys.length > 0 ? keys.length : 1;
      if (Array.isArray(ans) && keys.length > 0) {
        for (let i = 0; i < keys.length; i++) {
          if (ans[i] !== undefined && ans[i] !== null && Number(ans[i]) === Number(keys[i])) {
            katCorrect += 1;
          }
        }
      }
    }
  }

  const totalEarned = Math.round((pgCorrect + mcCorrect + katCorrect) * 100) / 100;
  const totalMax = pgTotal + mcTotal + katTotal;
  return totalMax > 0 ? Math.round((totalEarned / totalMax) * 100) : 0;
}

async function resolveBaseUrl(rawUrl) {
  try {
    const probe = await fetch(`${rawUrl}/`, { method: "HEAD", redirect: "manual" });
    const loc = probe.headers.get("location");
    if ([301, 302, 307, 308].includes(probe.status) && loc) {
      const resolved = new URL(loc, rawUrl).origin;
      if (resolved !== rawUrl) {
        console.log(`   Info: Mengikuti redirect otomatis ${rawUrl} -> ${resolved} (mencegah POST berubah jadi GET pada HTTP 301/302).`);
        return resolved;
      }
    }
  } catch {
    // Abaikan jika HEAD tidak didukung
  }
  return rawUrl;
}

async function main() {
  BASE_URL = await resolveBaseUrl(BASE_URL);
  console.log(`================================================================`);
  console.log(`SIMULASI END-TO-END KE TARGET URL: ${BASE_URL}`);
  console.log(
    `Siswa: ${TOTAL_USERS} | Soal: ${TOTAL_QUESTIONS} | Jawab/siswa: ${ANSWERS_PER_USER} | Concurrency: ${CONCURRENCY} | Submit Storm: ${SUBMIT_CONCURRENCY} (jitter 0-${SUBMIT_JITTER_MS}ms) | Simpan History: ${KEEP_HISTORY === "none" ? "tidak" : KEEP_HISTORY}`
  );
  console.log(`================================================================`);

  const runTag = `E2E${Date.now().toString().slice(-5)}`;
  const nisPrefix = `998${runTag.slice(-3)}`;
  let testClassId = null;
  let testScheduleId = null;
  let testStudentIds = [];
  let subjectName = "-";

  try {
    // 1. Setup data dummy terisolasi
    console.log("\n1. Menyiapkan kelas, soal, jadwal, dan siswa dummy...");
    const { data: subjRows, error: subjErr } = await admin.from("subjects").select("id, name").limit(1);
    if (subjErr || !subjRows?.length) throw new Error("Tidak ada mata pelajaran di database.");
    const subjectId = subjRows[0].id;
    subjectName = subjRows[0].name || subjectId;

    // Pilih kombinasi (grade, section) yang belum terpakai agar --keep-history=true bisa dijalankan berkali-kali tanpa bentrok
    const { data: existingClasses } = await admin.from("classes").select("grade, section");
    const usedPairs = new Set((existingClasses || []).map((c) => `${c.grade}:${c.section}`));
    let chosenGrade = 6;
    let chosenSection = "Z";
    outer: for (let g = 6; g >= 1; g--) {
      for (const sec of "ZYXWVUTSRQPONMLKJIHGFEDCBA") {
        if (!usedPairs.has(`${g}:${sec}`)) {
          chosenGrade = g;
          chosenSection = sec;
          break outer;
        }
      }
    }

    const { data: cls, error: clsErr } = await admin
      .from("classes")
      .insert({ name: `UJI_${runTag}`, grade: chosenGrade, section: chosenSection })
      .select("id")
      .single();
    if (clsErr || !cls) throw new Error(`Gagal membuat kelas dummy: ${clsErr?.message}`);
    testClassId = cls.id;

    const qPayload = buildQuestionPayload(TOTAL_QUESTIONS, testClassId, subjectId, runTag);
    const { data: insertedQuestions, error: qErr } = await admin
      .from("questions")
      .insert(qPayload)
      .select("id, kind, options, categories, answer, answers");
    if (qErr || !insertedQuestions) throw new Error(`Gagal membuat soal dummy: ${qErr?.message}`);
    const questionBankById = new Map(insertedQuestions.map((q) => [q.id, q]));

    const now = Date.now();
    const token = `E2E${runTag.slice(-3)}`;
    const { data: sched, error: schedErr } = await admin
      .from("exam_schedules")
      .insert({
        class_id: testClassId,
        subject_id: subjectId,
        starts_at: new Date(now - 5 * 60 * 1000).toISOString(),
        ends_at: new Date(now + 60 * 60 * 1000).toISOString(),
        duration_minutes: 60,
        room: `Ruang ${runTag}`,
        access_token: token,
      })
      .select("id")
      .single();
    if (schedErr || !sched) throw new Error(`Gagal membuat jadwal dummy: ${schedErr?.message}`);
    testScheduleId = sched.id;

    const studentList = Array.from({ length: TOTAL_USERS }, (_, i) => ({
      nis: `${nisPrefix}${String(i + 1).padStart(4, "0")}`,
      name: buildStudentName(i),
      class_id: testClassId,
      is_active: true,
    }));
    for (let i = 0; i < studentList.length; i += 200) {
      const { data: sRows, error: sErr } = await admin
        .from("students")
        .insert(studentList.slice(i, i + 200))
        .select("id, nis");
      if (sErr) throw new Error(`Gagal membuat siswa dummy: ${sErr.message}`);
      testStudentIds.push(...(sRows || []));
    }
    const pgCnt = insertedQuestions.filter((q) => q.kind === "pg").length;
    const mcCnt = insertedQuestions.filter((q) => q.kind === "mc").length;
    const katCnt = insertedQuestions.filter((q) => q.kind === "kategori").length;
    console.log(
      `   Siap: ${testStudentIds.length} siswa, ${TOTAL_QUESTIONS} soal nyata (${pgCnt} PG, ${mcCnt} PGK, ${katCnt} Kategori) pada Kelas UJI_${runTag} (${subjectName}), token=${token}.`
    );

    // 2. Uji Tahap 1: Login + Ambil Paket Soal Langsung via HTTP (alur baru 1 request)
    console.log(`\n2. Menjalankan LOGIN + PAKET SOAL HTTP via ${BASE_URL}...`);
    const loginDurations = [];
    const loginErrors = [];
    let leakedKeys = 0;
    const tLogin = Date.now();

    const loggedInUsers = await runPool(testStudentIds, CONCURRENCY, async (st) => {
      const t0 = Date.now();
      try {
        const { res, result } = await callServerFnPost(FN_IDS.login, { nis: st.nis, token });
        if (!result?.success) {
          throw new Error(result?.error || `Login gagal: ${JSON.stringify(result)}`);
        }
        const cookie = extractSessionCookie(res);
        if (!cookie) throw new Error("Cookie ucc_student_session tidak dikembalikan server");

        let sessionInfo = result.sessionInfo || null;
        if (!sessionInfo) {
          // Fallback untuk build server lama yang belum menyertakan sessionInfo di respons login
          const sessRes = await callServerFnGet(FN_IDS.getSession, cookie);
          sessionInfo = sessRes.result?.sessionInfo || null;
        }
        const qs = sessionInfo?.questions || [];
        if (qs.length !== TOTAL_QUESTIONS) {
          throw new Error(`Jumlah soal tidak sesuai: dapat ${qs.length}, harusnya ${TOTAL_QUESTIONS}`);
        }
        if (
          qs.some(
            (q) =>
              (q.answer !== undefined && q.answer !== null) ||
              (q.answers !== undefined && q.answers !== null)
          )
        ) {
          leakedKeys++;
        }

        loginDurations.push(Date.now() - t0);
        return {
          nis: st.nis,
          cookie,
          sessionId: sessionInfo.sessionId,
          questionIds: qs.map((q) => q.id),
          userAnswers: {},
        };
      } catch (err) {
        loginErrors.push(err?.message || String(err));
        return null;
      }
    });
    summarize(`1. LOGIN + AMBIL SOAL HTTP (total ${Date.now() - tLogin}ms)`, loginDurations, loginErrors);
    if (leakedKeys > 0) {
      console.warn(`   PERINGATAN KEAMANAN: Terdeteksi ${leakedKeys} sesi membocorkan kunci jawaban!`);
    } else {
      console.log(`   Keamanan OK: 0 kunci jawaban bocor ke browser siswa.`);
    }

    const readyUsers = loggedInUsers.filter(Boolean);

    // 3. Uji Tahap 2: Polling Status Ringan (pengganti WebSocket Realtime di sisi siswa)
    console.log(`\n3. Menjalankan CEK STATUS RINGAN HTTP (${readyUsers.length} siswa)...`);
    const statusDurations = [];
    const statusErrors = [];
    const tStatus = Date.now();

    // Probe 1x terlebih dahulu: jika server hosting masih memakai build lama (HTTP 404), lewati tahap ini dengan info jelas
    let statusEndpointReady = true;
    if (readyUsers.length > 0) {
      try {
        await callServerFnGet(FN_IDS.getStatus, readyUsers[0].cookie);
      } catch (probeErr) {
        if (String(probeErr?.message || "").includes("HTTP 404")) {
          statusEndpointReady = false;
        }
      }
    }

    if (!statusEndpointReady) {
      console.log(
        `   Info: Endpoint getStudentSessionStatusFn belum ter-deploy di ${BASE_URL} (masih build lama) — melewati tahap 2.`
      );
    } else {
      await runPool(readyUsers, CONCURRENCY, async (u) => {
        const t0 = Date.now();
        try {
          const { result } = await callServerFnGet(FN_IDS.getStatus, u.cookie);
          if (!result?.valid) {
            throw new Error(result?.error || "Status sesi tidak valid");
          }
          statusDurations.push(Date.now() - t0);
        } catch (err) {
          statusErrors.push(err?.message || String(err));
        }
      });
      summarize(`2. CEK STATUS RINGAN HTTP (total ${Date.now() - tStatus}ms)`, statusDurations, statusErrors);
    }

    // 4. Uji Tahap 3: Mengerjakan & Autosave Seluruh Soal Secara Nyata (PG, PG Kompleks, Kategori)
    const answersCount = Math.min(ANSWERS_PER_USER, TOTAL_QUESTIONS);
    console.log(`\n4. Menjalankan PENGERJAAN & AUTOSAVE SOAL NYATA (${readyUsers.length} siswa × ${answersCount} soal)...`);
    const saveDurations = [];
    const saveErrors = [];
    const tSave = Date.now();

    await runPool(readyUsers, CONCURRENCY, async (u, userIdx) => {
      // Variasi kemampuan siswa realistis: ~15% siswa mendapat 100, sisanya berkisar 65-97
      const proficiency = userIdx % 7 === 0 ? 1.0 : 0.65 + ((userIdx * 17) % 33) / 100;
      for (let k = 0; k < answersCount; k++) {
        const qid = u.questionIds[k];
        const qMeta = questionBankById.get(qid);
        const chosenAnswer = pickRealisticAnswer(qMeta, proficiency);
        const t0 = Date.now();
        try {
          const { result } = await callServerFnPost(
            FN_IDS.saveAnswer,
            { questionId: qid, answer: chosenAnswer },
            u.cookie,
          );
          if (!result?.success) {
            throw new Error(result?.error || "Autosave gagal");
          }
          u.userAnswers[qid] = chosenAnswer;
          saveDurations.push(Date.now() - t0);
        } catch (err) {
          saveErrors.push(err?.message || String(err));
        }
      }
    });
    summarize(`3. AUTOSAVE JAWABAN HTTP (total ${Date.now() - tSave}ms)`, saveDurations, saveErrors);

    // 5. Uji Tahap 4: Simulasi Auto-Submit Serentak Saat Waktu Habis (ends_at) dengan jitter acak
    console.log(
      `\n5. Menjalankan SIMULASI SUBMIT SERENTAK (${readyUsers.length} siswa, concurrency=${SUBMIT_CONCURRENCY}, jitter=0-${SUBMIT_JITTER_MS}ms)...`
    );
    const finishDurations = [];
    const finishErrors = [];
    const achievedScores = [];
    let exactMatchCount = 0;
    const tFin = Date.now();

    await runPool(readyUsers, SUBMIT_CONCURRENCY, async (u) => {
      if (SUBMIT_JITTER_MS > 0) {
        await new Promise((r) => setTimeout(r, Math.floor(Math.random() * SUBMIT_JITTER_MS)));
      }
      const expectedScore = computeExpectedFinalScore(questionBankById, u.questionIds, u.userAnswers);
      const t0 = Date.now();
      try {
        const { result } = await callServerFnPost(FN_IDS.finishExam, undefined, u.cookie);
        if (!result?.success) {
          throw new Error(result?.error || "Submit gagal");
        }
        if (result.score === expectedScore) {
          exactMatchCount++;
        }
        if (typeof result.score === "number") {
          achievedScores.push(result.score);
        }
        finishDurations.push(Date.now() - t0);
      } catch (err) {
        finishErrors.push(err?.message || String(err));
      }
    });
    summarize(`4. SUBMIT SERENTAK HTTP (total ${Date.now() - tFin}ms)`, finishDurations, finishErrors);
    const sortedScores = [...achievedScores].sort((a, b) => a - b);
    const avgScore = sortedScores.length
      ? Math.round(sortedScores.reduce((a, b) => a + b, 0) / sortedScores.length)
      : 0;
    console.log(
      `   Verifikasi Akurasi Penilaian Server: ${exactMatchCount} / ${finishDurations.length} siswa nilainya 100% cocok dengan kunci!`
    );
    if (sortedScores.length > 0) {
      console.log(
        `   Distribusi Nilai Kelas: min=${sortedScores[0]} | rata-rata=${avgScore} | max=${sortedScores[sortedScores.length - 1]}`
      );
    }
    if (totalOverloadRetries > 0) {
      console.log(
        `   Info Resiliensi Hosting: ${totalOverloadRetries} request sempat terkena limit koneksi (HTTP 508/503) dan berhasil pulih otomatis lewat retry!`
      );
    }
  } finally {
    await admin.from("student_login_attempts").delete().like("nis", `${nisPrefix}%`);

    if (KEEP_HISTORY === "full") {
      console.log(
        `\n6. Menyimpan kelas & history ujian E2E (--keep-history=true), membersihkan siswa, jadwal & bank soal dummy...`
      );
      if (testScheduleId) {
        await admin.from("exam_schedules").delete().eq("id", testScheduleId);
      }
      if (testClassId) {
        // Soal otomatis diarsipkan ke archived_questions oleh trigger DB agar detail jawaban di history tetap bisa dibuka
        await admin.from("questions").delete().eq("class_id", testClassId);
        await admin.from("students").delete().eq("class_id", testClassId);
      }
      console.log(`   - Kelas          : UJI_${runTag} (dipertahankan untuk filter history)`);
      console.log(`   - Mata Pelajaran : ${subjectName}`);
      console.log(`   - Data Dihapus   : ${TOTAL_USERS} akun siswa dummy, jadwal dummy, & bank soal dummy`);
      console.log(`   - Tersisa        : Kelas UJI_${runTag} + ${TOTAL_USERS} riwayat pengerjaan (detail jawaban tetap tampil via arsip soal)`);
      console.log(`   Silakan buka menu Nilai / Riwayat Ujian (login Admin) lalu filter Kelas UJI_${runTag}!`);
    } else if (KEEP_HISTORY === "snapshot") {
      console.log(
        `\n6. Menyimpan snapshot history saja (--keep-history=snapshot): menghapus jadwal & siswa dummy, mempertahankan riwayat nilai exam_sessions...`
      );
      if (testScheduleId) {
        await admin.from("exam_schedules").delete().eq("id", testScheduleId);
      }
      if (testClassId) {
        await admin.from("questions").delete().eq("class_id", testClassId);
        await admin.from("students").delete().eq("class_id", testClassId);
        await admin.from("classes").delete().eq("id", testClassId);
      }
      console.log("   Selesai! Snapshot riwayat ujian tetap tersimpan di exam_sessions.");
    } else {
      console.log("\n6. Membersihkan seluruh data dummy E2E...");
      if (testClassId) {
        await admin.from("exam_sessions").delete().eq("class_id", testClassId);
      }
      if (testScheduleId) {
        await admin.from("exam_schedules").delete().eq("id", testScheduleId);
      }
      if (testClassId) {
        await admin.from("questions").delete().eq("class_id", testClassId);
        await admin.from("students").delete().eq("class_id", testClassId);
        await admin.from("classes").delete().eq("id", testClassId);
      }
      console.log("   Bersih! Database kembali seperti semula.");
    }
  }
}

main().catch((err) => {
  console.error("E2E Load test error:", err);
  process.exit(1);
});

