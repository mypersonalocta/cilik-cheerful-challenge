import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

// Baca .env manual
const envPath = path.join(rootDir, ".env");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  for (const line of envContent.split("\n")) {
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
const getArg = (name, def) => {
  const found = args.find((a) => a.startsWith(`--${name}=`));
  return found ? Number(found.split("=")[1]) : def;
};

const TOTAL_USERS = getArg("users", 100);
const TOTAL_QUESTIONS = getArg("questions", 10);
const ANSWERS_PER_USER = getArg("answers", 3);
const BATCH_CONCURRENCY = getArg("concurrency", TOTAL_USERS); // default semua paralel serentak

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

async function main() {
  console.log(`==========================================================`);
  console.log(`SIMULASI BEBAN UJIAN: ${TOTAL_USERS} SISWA BERSAMAAN`);
  console.log(`(Soal: ${TOTAL_QUESTIONS}, Jawaban/siswa: ${ANSWERS_PER_USER}, Concurrency: ${BATCH_CONCURRENCY})`);
  console.log(`==========================================================`);

  const runTag = `LT${Date.now().toString().slice(-5)}`;
  let testClassId = null;
  let testScheduleId = null;
  let testQuestionIds = [];
  let testStudentIds = [];

  try {
    // 1. Setup data dummy terisolasi
    console.log("\n1. Menyiapkan data dummy terisolasi...");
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

    // Buat N soal PG dummy
    const qPayload = Array.from({ length: TOTAL_QUESTIONS }, (_, i) => ({
      class_id: testClassId,
      subject_id: subjectId,
      kind: "pg",
      question: `[LOADTEST ${runTag}] Soal uji coba nomor ${i + 1}?`,
      options: ["Pilihan A", "Pilihan B", "Pilihan C", "Pilihan D"],
      answer: i % 4,
    }));
    const { data: qRows, error: qErr } = await admin.from("questions").insert(qPayload).select("id");
    if (qErr || !qRows?.length) throw new Error(`Gagal membuat soal dummy: ${qErr?.message}`);
    testQuestionIds = qRows.map((r) => r.id);

    // Buat jadwal ujian aktif
    const now = Date.now();
    const token = "LT9999";
    const { data: sched, error: schedErr } = await admin
      .from("exam_schedules")
      .insert({
        class_id: testClassId,
        subject_id: subjectId,
        starts_at: new Date(now - 5 * 60 * 1000).toISOString(),
        ends_at: new Date(now + 60 * 60 * 1000).toISOString(),
        duration_minutes: 60,
        room: "Ruang Uji",
        access_token: token,
      })
      .select("id")
      .single();
    if (schedErr || !sched) throw new Error(`Gagal membuat jadwal dummy: ${schedErr?.message}`);
    testScheduleId = sched.id;

    // Buat N siswa dummy dalam batch 200 (NIS angka murni agar lolos students_nis_check)
    const nisPrefix = `999${runTag.slice(-3)}`;
    const studentList = Array.from({ length: TOTAL_USERS }, (_, i) => ({
      nis: `${nisPrefix}${String(i + 1).padStart(4, "0")}`,
      name: `Siswa Uji ${i + 1}`,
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
    console.log(`   Siap: 1 kelas, ${testQuestionIds.length} soal, 1 jadwal, ${testStudentIds.length} siswa dummy.`);

    // 2. Simulasi Tahap 1: LOGIN SERENTAK
    console.log(`\n2. Menjalankan LOGIN SERENTAK (${TOTAL_USERS} siswa)...`);
    const loginDurations = [];
    const loginErrors = [];
    const tLoginStart = Date.now();

    const sessions = await runPool(testStudentIds, BATCH_CONCURRENCY, async (st) => {
      const t0 = Date.now();
      try {
        // Simulasi persis alur loginStudentWithNisAndToken
        const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
        await admin
          .from("student_login_attempts")
          .select("id", { count: "exact", head: true })
          .eq("nis", st.nis)
          .eq("success", false)
          .gte("created_at", fiveMinAgo);

        const { data: student, error: stErr } = await admin
          .from("students")
          .select("id, nis, name, class_id, is_active, classes(id, name, grade)")
          .eq("nis", st.nis)
          .maybeSingle();
        if (stErr || !student) throw new Error(stErr?.message || "Student not found");

        const nowIso = new Date().toISOString();
        const { data: schedules, error: scErr } = await admin
          .from("exam_schedules")
          .select("id, access_token, duration_minutes, subject_id")
          .eq("class_id", student.class_id)
          .lte("starts_at", nowIso)
          .gte("ends_at", nowIso);
        if (scErr || !schedules?.length) throw new Error(scErr?.message || "No schedule");

        const activeSched = schedules.find((s) => s.access_token === token);
        if (!activeSched) throw new Error("Token mismatch");

        const deadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        const { data: newSess, error: sessErr } = await admin
          .from("exam_sessions")
          .insert({
            schedule_id: activeSched.id,
            student_id: student.id,
            status: "active",
            question_ids: testQuestionIds,
            answers: {},
            violation_count: 0,
            deadline_at: deadline,
          })
          .select("id")
          .single();
        if (sessErr || !newSess) throw new Error(sessErr?.message || "Create session failed");

        const rawToken = crypto.randomBytes(16).toString("hex");
        const secretHash = crypto.createHash("sha256").update(rawToken).digest("hex");
        const { error: secErr } = await admin
          .from("exam_session_secrets")
          .upsert({ session_id: newSess.id, secret_hash: secretHash });
        if (secErr) throw new Error(secErr.message);

        loginDurations.push(Date.now() - t0);
        return { sessionId: newSess.id, secretHash };
      } catch (err) {
        loginErrors.push(err?.message || String(err));
        return null;
      }
    });
    const loginTotalMs = Date.now() - tLoginStart;
    summarize(`LOGIN SERENTAK (total ${loginTotalMs}ms)`, loginDurations, loginErrors);

    const activeSessions = sessions.filter(Boolean);

    // 3. Simulasi Tahap 2: AMBIL SOAL SERENTAK
    console.log(`\n3. Menjalankan AMBIL PAKET SOAL SERENTAK (${activeSessions.length} siswa)...`);
    const fetchDurations = [];
    const fetchErrors = [];
    const tFetchStart = Date.now();

    await runPool(activeSessions, BATCH_CONCURRENCY, async (sess) => {
      const t0 = Date.now();
      try {
        const { data: sec } = await admin
          .from("exam_session_secrets")
          .select("session_id")
          .eq("secret_hash", sess.secretHash)
          .maybeSingle();
        if (!sec) throw new Error("Secret not found");

        const { data: sRow, error: sErr } = await admin
          .from("exam_sessions")
          .select("id, question_ids, answers, status, last_seen_at")
          .eq("id", sec.session_id)
          .single();
        if (sErr || !sRow) throw new Error(sErr?.message || "Session not found");

        const { data: qs, error: qErr } = await admin
          .from("questions")
          .select("id, kind, question, options, categories, image_url, option_images")
          .eq("class_id", testClassId)
          .eq("subject_id", subjectId);
        if (qErr || !qs?.length) throw new Error(qErr?.message || "Questions not found");

        fetchDurations.push(Date.now() - t0);
      } catch (err) {
        fetchErrors.push(err?.message || String(err));
      }
    });
    summarize(`AMBIL SOAL SERENTAK (total ${Date.now() - tFetchStart}ms)`, fetchDurations, fetchErrors);

    // 4. Simulasi Tahap 3: AUTOSAVE JAWABAN SERENTAK
    console.log(`\n4. Menjalankan AUTOSAVE JAWABAN SERENTAK (${activeSessions.length} siswa × ${ANSWERS_PER_USER} soal)...`);
    const saveDurations = [];
    const saveErrors = [];
    const tSaveStart = Date.now();

    await runPool(activeSessions, BATCH_CONCURRENCY, async (sess) => {
      for (let k = 0; k < Math.min(ANSWERS_PER_USER, testQuestionIds.length); k++) {
        const t0 = Date.now();
        try {
          const { error } = await admin
            .from("exam_sessions")
            .update({ answers: { [testQuestionIds[k]]: k % 4 } })
            .eq("id", sess.sessionId);
          if (error) throw new Error(error.message);
          saveDurations.push(Date.now() - t0);
        } catch (err) {
          saveErrors.push(err?.message || String(err));
        }
      }
    });
    summarize(`AUTOSAVE JAWABAN (total ${Date.now() - tSaveStart}ms)`, saveDurations, saveErrors);

    // 5. Simulasi Tahap 4: SUBMIT SELESAI UJIAN SERENTAK
    console.log(`\n5. Menjalankan SUBMIT SELESAI UJIAN SERENTAK (${activeSessions.length} siswa)...`);
    const finishDurations = [];
    const finishErrors = [];
    const tFinStart = Date.now();

    await runPool(activeSessions, BATCH_CONCURRENCY, async (sess) => {
      const t0 = Date.now();
      try {
        const { error } = await admin
          .from("exam_sessions")
          .update({
            status: "finished",
            mc_correct: 8,
            mc_total: 10,
            final_score: 80,
            finished_at: new Date().toISOString(),
          })
          .eq("id", sess.sessionId);
        if (error) throw new Error(error.message);
        finishDurations.push(Date.now() - t0);
      } catch (err) {
        finishErrors.push(err?.message || String(err));
      }
    });
    summarize(`SUBMIT SELESAI UJIAN (total ${Date.now() - tFinStart}ms)`, finishDurations, finishErrors);
  } finally {
    console.log("\n6. Membersihkan seluruh data dummy uji coba...");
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
    await admin.from("student_login_attempts").delete().like("nis", `999${runTag.slice(-3)}%`);
    console.log("   Bersih! Seluruh data dummy sudah dihapus.");
  }
}

main().catch((err) => {
  console.error("Load test error:", err);
  process.exit(1);
});
