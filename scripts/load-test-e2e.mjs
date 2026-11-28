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

const BASE_URL = getStrArg("url");
if (!BASE_URL) {
  console.error(
    "Penggunaan:\n  node scripts/load-test-e2e.mjs --url=https://domain-anda.com --users=500 --questions=30 --answers=10 --concurrency=100 --submit-jitter=6000"
  );
  process.exit(1);
}

const TOTAL_USERS = getNumArg("users", 50);
const TOTAL_QUESTIONS = getNumArg("questions", 30);
const ANSWERS_PER_USER = getNumArg("answers", 10);
const CONCURRENCY = getNumArg("concurrency", Math.min(100, TOTAL_USERS));
const SUBMIT_CONCURRENCY = getNumArg("submit-concurrency", TOTAL_USERS);
const SUBMIT_JITTER_MS = getNumArg("submit-jitter", 6000);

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

  const res = await fetch(`${BASE_URL}/_serverFn/${fnId}`, {
    method: "POST",
    headers,
    body,
  });
  const result = await parseTssResponse(res);
  return { res, result };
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

  const res = await fetch(`${BASE_URL}/_serverFn/${fnId}`, {
    method: "GET",
    headers,
  });
  const result = await parseTssResponse(res);
  return { res, result };
}

async function main() {
  console.log(`================================================================`);
  console.log(`SIMULASI END-TO-END KE TARGET URL: ${BASE_URL}`);
  console.log(
    `Siswa: ${TOTAL_USERS} | Soal: ${TOTAL_QUESTIONS} | Jawab/siswa: ${ANSWERS_PER_USER} | Concurrency: ${CONCURRENCY} | Submit Storm: ${SUBMIT_CONCURRENCY} (jitter 0-${SUBMIT_JITTER_MS}ms)`
  );
  console.log(`================================================================`);

  const runTag = `E2E${Date.now().toString().slice(-5)}`;
  const nisPrefix = `998${runTag.slice(-3)}`;
  let testClassId = null;
  let testScheduleId = null;
  let testStudentIds = [];

  try {
    // 1. Setup data dummy terisolasi
    console.log("\n1. Menyiapkan kelas, soal, jadwal, dan siswa dummy...");
    const { data: subjRows, error: subjErr } = await admin.from("subjects").select("id").limit(1);
    if (subjErr || !subjRows?.length) throw new Error("Tidak ada mata pelajaran di database.");
    const subjectId = subjRows[0].id;

    const { data: cls, error: clsErr } = await admin
      .from("classes")
      .insert({ name: `UJI_${runTag}`, grade: 6, section: "Z" })
      .select("id")
      .single();
    if (clsErr || !cls) throw new Error(`Gagal membuat kelas dummy: ${clsErr?.message}`);
    testClassId = cls.id;

    const qPayload = Array.from({ length: TOTAL_QUESTIONS }, (_, i) => ({
      class_id: testClassId,
      subject_id: subjectId,
      kind: "pg",
      question: `[E2E ${runTag}] Soal nomor ${i + 1}: Berapakah hasil ${i + 1} + 1?`,
      options: ["Pilihan A", "Pilihan B", "Pilihan C", "Pilihan D"],
      answer: 0, // Semua kunci = A (indeks 0) agar mudah verifikasi akurasi penilaian
    }));
    const { error: qErr } = await admin.from("questions").insert(qPayload);
    if (qErr) throw new Error(`Gagal membuat soal dummy: ${qErr.message}`);

    const now = Date.now();
    const token = "E2E999";
    const { data: sched, error: schedErr } = await admin
      .from("exam_schedules")
      .insert({
        class_id: testClassId,
        subject_id: subjectId,
        starts_at: new Date(now - 5 * 60 * 1000).toISOString(),
        ends_at: new Date(now + 60 * 60 * 1000).toISOString(),
        duration_minutes: 60,
        room: "Ruang E2E",
        access_token: token,
      })
      .select("id")
      .single();
    if (schedErr || !sched) throw new Error(`Gagal membuat jadwal dummy: ${schedErr?.message}`);
    testScheduleId = sched.id;

    const studentList = Array.from({ length: TOTAL_USERS }, (_, i) => ({
      nis: `${nisPrefix}${String(i + 1).padStart(4, "0")}`,
      name: `Siswa E2E ${i + 1}`,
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
    console.log(`   Siap: ${testStudentIds.length} siswa dummy, ${TOTAL_QUESTIONS} soal, token=${token}.`);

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
        if (qs.some((q) => q.answer !== undefined && q.answer !== null)) {
          leakedKeys++;
        }

        loginDurations.push(Date.now() - t0);
        return {
          nis: st.nis,
          cookie,
          sessionId: sessionInfo.sessionId,
          questionIds: qs.map((q) => q.id),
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

    // 4. Uji Tahap 3: Jawab / Autosave Soal via HTTP Domain Hosting
    const answersCount = Math.min(ANSWERS_PER_USER, TOTAL_QUESTIONS);
    console.log(`\n4. Menjalankan AUTOSAVE JAWABAN HTTP (${readyUsers.length} siswa × ${answersCount} soal)...`);
    const saveDurations = [];
    const saveErrors = [];
    const tSave = Date.now();

    await runPool(readyUsers, CONCURRENCY, async (u) => {
      for (let k = 0; k < answersCount; k++) {
        const t0 = Date.now();
        try {
          const { result } = await callServerFnPost(
            FN_IDS.saveAnswer,
            { questionId: u.questionIds[k], answer: 0 }, // Jawab A (benar)
            u.cookie,
          );
          if (!result?.success) {
            throw new Error(result?.error || "Autosave gagal");
          }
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
    let perfectScoreCount = 0;
    const expectedScore = Math.round((answersCount / TOTAL_QUESTIONS) * 100);
    const tFin = Date.now();

    await runPool(readyUsers, SUBMIT_CONCURRENCY, async (u) => {
      if (SUBMIT_JITTER_MS > 0) {
        await new Promise((r) => setTimeout(r, Math.floor(Math.random() * SUBMIT_JITTER_MS)));
      }
      const t0 = Date.now();
      try {
        const { result } = await callServerFnPost(FN_IDS.finishExam, undefined, u.cookie);
        if (!result?.success) {
          throw new Error(result?.error || "Submit gagal");
        }
        if (result.score === expectedScore) {
          perfectScoreCount++;
        }
        finishDurations.push(Date.now() - t0);
      } catch (err) {
        finishErrors.push(err?.message || String(err));
      }
    });
    summarize(`4. SUBMIT SERENTAK HTTP (total ${Date.now() - tFin}ms)`, finishDurations, finishErrors);
    console.log(
      `   Verifikasi Nilai Akhir: ${perfectScoreCount} / ${finishDurations.length} siswa mendapat nilai persis sesuai kunci (${expectedScore}).`
    );
  } finally {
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
    await admin.from("student_login_attempts").delete().like("nis", `${nisPrefix}%`);
    console.log("   Bersih! Database kembali seperti semula.");
  }
}

main().catch((err) => {
  console.error("E2E Load test error:", err);
  process.exit(1);
});

