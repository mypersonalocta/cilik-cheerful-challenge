#!/usr/bin/env node
/**
 * Script Simulasi Beban / Load Test untuk Ujian Ceria Cilik
 * Dapat mensimulasikan 50 - 200+ siswa serentak hanya dari 1 komputer.
 *
 * Cara pakai:
 *   1. Uji HTTP Server (tanpa menyentuh database):
 *      npm run test:load -- --mode=http --url=http://localhost:3000 --users=50 --rounds=5
 *
 *   2. Uji Alur Ujian Penuh ke Supabase (Login -> Load Soal -> Autosave -> Submit + Auto-Cleanup):
 *      npm run test:load -- --mode=exam --users=50 --answers=5
 *
 *   3. Uji Gabungan (HTTP + Database bersamaan):
 *      npm run test:load -- --mode=both --url=http://localhost:3000 --users=50 --answers=5
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

// Baca .env manual agar tidak perlu dotenv tambahan
function loadEnv() {
  const envPath = path.join(rootDir, ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

function parseArgs() {
  const args = {};
  for (const arg of process.argv.slice(2)) {
    const m = arg.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) args[m[1]] = m[2] ?? "true";
  }
  return {
    mode: args.mode || "http", // http | exam | both
    url: (args.url || "http://localhost:3000").replace(/\/$/, ""),
    users: Math.max(1, parseInt(args.users || "50", 10)),
    rounds: Math.max(1, parseInt(args.rounds || "5", 10)),
    answers: Math.max(1, parseInt(args.answers || "5", 10)),
  };
}

function stats(latencies) {
  if (latencies.length === 0) return { min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  return {
    min: Math.round(sorted[0]),
    avg: Math.round(sum / sorted.length),
    p50: Math.round(pct(50)),
    p95: Math.round(pct(95)),
    p99: Math.round(pct(99)),
    max: Math.round(sorted[sorted.length - 1]),
  };
}

function printMetric(label, latencies, errors) {
  const s = stats(latencies);
  const status =
    errors > 0
      ? "\x1b[31mADA ERROR\x1b[0m"
      : s.p95 < 500
        ? "\x1b[32mCEPAT\x1b[0m"
        : s.p95 < 1500
          ? "\x1b[33mSEDANG\x1b[0m"
          : "\x1b[31mLAMBAT\x1b[0m";
  console.log(
    `  ${label.padEnd(22)} | ok=${String(latencies.length).padStart(4)} err=${String(errors).padStart(3)} | avg=${String(s.avg).padStart(4)}ms p50=${String(s.p50).padStart(4)}ms p95=${String(s.p95).padStart(4)}ms max=${String(s.max).padStart(4)}ms | ${status}`
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * MODE 1: Load test HTTP Server (halaman siswa `/` & `/auth`)
 */
async function runHttpLoadTest(baseUrl, users, rounds) {
  console.log(`\n\x1b[36m[HTTP LOAD TEST]\x1b[0m Target: ${baseUrl} | ${users} user paralel x ${rounds} ronde`);
  const latencies = [];
  let errors = 0;
  const startAll = performance.now();

  const virtualUser = async (uid) => {
    // Jitter awal kecil agar realistis (0-500ms)
    await sleep(Math.floor(Math.random() * 500));
    for (let r = 0; r < rounds; r++) {
      const target = r % 3 === 2 ? `${baseUrl}/auth` : `${baseUrl}/`;
      const t0 = performance.now();
      try {
        const res = await fetch(target, { headers: { "x-load-test-user": `u-${uid}` } });
        await res.text();
        if (!res.ok) errors++;
        else latencies.push(performance.now() - t0);
      } catch {
        errors++;
      }
      await sleep(100 + Math.floor(Math.random() * 200));
    }
  };

  await Promise.all(Array.from({ length: users }, (_, i) => virtualUser(i + 1)));
  const totalSec = (performance.now() - startAll) / 1000;
  const rps = ((latencies.length + errors) / Math.max(totalSec, 0.01)).toFixed(1);

  printMetric("HTTP GET / & /auth", latencies, errors);
  console.log(`  Durasi total: ${totalSec.toFixed(2)}s | Throughput: ${rps} req/detik`);
}

/**
 * MODE 2: Load test Alur Ujian Penuh ke Supabase (Auto-Cleanup)
 */
async function runExamDbLoadTest(users, answersPerUser) {
  loadEnv();
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("\x1b[31m[ERROR]\x1b[0m SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY diperlukan di .env untuk mode=exam.");
    process.exit(1);
  }

  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const runSuffix = Date.now().toString().slice(-6);
  const runTag = `LT-${runSuffix}`;
  console.log(`\n\x1b[36m[EXAM DB LOAD TEST]\x1b[0m ${users} siswa serentak | ${answersPerUser} autosave/siswa | Tag: ${runTag}`);

  // 1. Cari kelas & mapel yang sudah punya soal (atau kelas/mapel pertama)
  const { data: sampleQ } = await admin.from("questions").select("class_id, subject_id").limit(1).maybeSingle();
  let classId = sampleQ?.class_id;
  let subjectId = sampleQ?.subject_id;

  if (!classId || !subjectId) {
    const { data: cls } = await admin.from("classes").select("id").limit(1).single();
    const { data: sub } = await admin.from("subjects").select("id").limit(1).single();
    classId = cls?.id;
    subjectId = sub?.id;
  }

  if (!classId || !subjectId) {
    console.error("\x1b[31m[ERROR]\x1b[0m Tidak ditemukan data kelas/mapel di database.");
    process.exit(1);
  }

  const createdStudentIds = [];
  let createdScheduleId = null;
  const createdSessionIds = [];

  const cleanup = async () => {
    console.log(`\n  Membersihkan data sementara (${runTag})...`);
    if (createdSessionIds.length > 0) {
      for (let i = 0; i < createdSessionIds.length; i += 100) {
        await admin.from("exam_sessions").delete().in("id", createdSessionIds.slice(i, i + 100));
      }
    }
    if (createdScheduleId) {
      await admin.from("exam_schedules").delete().eq("id", createdScheduleId);
    }
    if (createdStudentIds.length > 0) {
      for (let i = 0; i < createdStudentIds.length; i += 100) {
        await admin.from("students").delete().in("id", createdStudentIds.slice(i, i + 100));
      }
    }
    console.log("  \x1b[32mBersih!\x1b[0m Semua data uji coba telah dihapus dari database.");
  };

  try {
    // 2. Buat jadwal uji coba sementara
    const now = Date.now();
    const { data: sched, error: schedErr } = await admin
      .from("exam_schedules")
      .insert({
        class_id: classId,
        subject_id: subjectId,
        starts_at: new Date(now - 60_000).toISOString(),
        ends_at: new Date(now + 3600_000).toISOString(),
        duration_minutes: 60,
        room: runTag,
        access_token: "TEST99",
      })
      .select("id")
      .single();
    if (schedErr) throw schedErr;
    createdScheduleId = sched.id;

    // 3. Buat N siswa uji coba sementara (batch per 200 baris agar lancar hingga 500-1000 user)
    const studentPayload = Array.from({ length: users }, (_, i) => ({
      nis: `${runTag}-${String(i + 1).padStart(4, "0")}`,
      name: `Siswa Uji ${i + 1}`,
      class_id: classId,
      is_active: true,
    }));
    const insertedStudents = [];
    for (let i = 0; i < studentPayload.length; i += 200) {
      const { data: batchRows, error: stErr } = await admin
        .from("students")
        .insert(studentPayload.slice(i, i + 200))
        .select("id, nis");
      if (stErr) throw stErr;
      for (const s of batchRows || []) {
        insertedStudents.push(s);
        createdStudentIds.push(s.id);
      }
    }

    const loginLoadLat = [];
    const autosaveLat = [];
    const submitLat = [];
    let loginErr = 0;
    let autosaveErr = 0;
    let submitErr = 0;

    const startAll = performance.now();

    // 4. Jalankan N siswa serentak!
    const simulateStudent = async (st) => {
      // Jitter login acak 0-1500ms seperti siswa mulai klik tombol Masuk bersamaan
      await sleep(Math.floor(Math.random() * 1500));

      // A. Login + Load Paket Soal + Buat Sesi
      let sessionId = null;
      let qIds = [];
      const t0 = performance.now();
      try {
        const { data: foundSt, error: e1 } = await admin
          .from("students")
          .select("id, class_id, is_active")
          .ilike("nis", st.nis)
          .maybeSingle();
        if (e1 || !foundSt) throw e1 || new Error("Student not found");

        const { data: qRows, error: e2 } = await admin
          .from("questions")
          .select("id, kind, question, options, categories, image_url, option_images")
          .eq("class_id", classId)
          .eq("subject_id", subjectId);
        if (e2) throw e2;
        qIds = (qRows || []).map((q) => q.id);

        const { data: sess, error: e3 } = await admin
          .from("exam_sessions")
          .insert({
            schedule_id: createdScheduleId,
            student_id: foundSt.id,
            status: "active",
            question_ids: qIds,
            answers: {},
            deadline_at: new Date(Date.now() + 3600_000).toISOString(),
          })
          .select("id")
          .single();
        if (e3 || !sess) throw e3 || new Error("Create session failed");
        sessionId = sess.id;
        createdSessionIds.push(sessionId);
        loginLoadLat.push(performance.now() - t0);
      } catch {
        loginErr++;
        return;
      }

      // B. Autosave jawaban beberapa kali
      const answersMap = {};
      for (let a = 0; a < answersPerUser; a++) {
        await sleep(300 + Math.floor(Math.random() * 600));
        const qKey = qIds[a % Math.max(1, qIds.length)] || `dummy_${a}`;
        answersMap[qKey] = a % 4;
        const ta = performance.now();
        try {
          const { error: ea } = await admin
            .from("exam_sessions")
            .update({ answers: answersMap, last_seen_at: new Date().toISOString() })
            .eq("id", sessionId);
          if (ea) throw ea;
          autosaveLat.push(performance.now() - ta);
        } catch {
          autosaveErr++;
        }
      }

      // C. Submit Ujian
      await sleep(200 + Math.floor(Math.random() * 500));
      const ts = performance.now();
      try {
        const { error: es } = await admin
          .from("exam_sessions")
          .update({
            status: "finished",
            final_score: 85,
            finished_at: new Date().toISOString(),
          })
          .eq("id", sessionId);
        if (es) throw es;
        submitLat.push(performance.now() - ts);
      } catch {
        submitErr++;
      }
    };

    await Promise.all(insertedStudents.map((st) => simulateStudent(st)));

    const totalSec = (performance.now() - startAll) / 1000;
    const totalOps =
      loginLoadLat.length + autosaveLat.length + submitLat.length + loginErr + autosaveErr + submitErr;

    console.log("");
    printMetric("1. Login & Load Soal", loginLoadLat, loginErr);
    printMetric("2. Autosave Jawaban", autosaveLat, autosaveErr);
    printMetric("3. Submit Ujian", submitLat, submitErr);
    console.log(
      `\n  Durasi total: ${totalSec.toFixed(2)}s | Total operasi: ${totalOps} | Throughput: ${(totalOps / Math.max(totalSec, 0.01)).toFixed(1)} ops/detik`
    );
  } finally {
    await cleanup();
  }
}

async function main() {
  const cfg = parseArgs();
  console.log("================================================================================");
  console.log("  UJIAN CERIA CILIK — SIMULASI BEBAN (LOAD TEST)");
  console.log("================================================================================");

  if (cfg.mode === "http" || cfg.mode === "both") {
    await runHttpLoadTest(cfg.url, cfg.users, cfg.rounds);
  }
  if (cfg.mode === "exam" || cfg.mode === "both") {
    await runExamDbLoadTest(cfg.users, cfg.answers);
  }
  console.log("\n================================================================================\n");
}

main().catch((err) => {
  console.error("Load test gagal:", err);
  process.exit(1);
});

