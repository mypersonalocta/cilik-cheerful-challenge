import { randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postgres from "postgres";

/**
 * Skrip migrasi data dari Supabase ke PostgreSQL self-hosted.
 *
 * Mode 1 (Direkomendasikan — koneksi DB langsung):
 *   SUPABASE_DB_URL="postgresql://postgres.[ref]:[password]@aws-0-....pooler.supabase.com:6543/postgres"
 *   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ujian_ceria"
 *
 * Mode 2 (Supabase REST API):
 *   SUPABASE_URL="https://xxxx.supabase.co"
 *   SUPABASE_SERVICE_ROLE_KEY="eyJ..."   (atau SUPABASE_PUBLISHABLE_KEY hanya untuk tabel questions)
 *   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ujian_ceria"
 *
 * Opsional:
 *   DEFAULT_TEACHER_PASSWORD="PasswordSementara123!" (dipakai untuk akun guru yang dimigrasikan)
 */

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

async function ensureTargetSchema(targetSql) {
  const initSqlPath = resolve(process.cwd(), "db", "init.sql");
  const initSql = readFileSync(initSqlPath, "utf8");
  await targetSql.unsafe(initSql);
}

async function fetchFromSupabaseRest({ url, key }) {
  const isOpaqueKey = key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");
  const headers = {
    apikey: key,
    ...(isOpaqueKey ? {} : { Authorization: `Bearer ${key}` }),
    "Content-Type": "application/json",
  };

  const getJson = async (path) => {
    const res = await fetch(`${url}${path}`, { headers });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Supabase REST ${path} gagal (${res.status}): ${body}`);
    }
    return res.json();
  };

  let users = [];
  try {
    const adminRes = await getJson("/auth/v1/admin/users?per_page=1000");
    users = Array.isArray(adminRes?.users) ? adminRes.users : [];
  } catch (err) {
    console.warn(
      `[Peringatan] Tidak bisa membaca auth.users (butuh SUPABASE_SERVICE_ROLE_KEY): ${err.message}`,
    );
  }

  const questions = await getJson(
    "/rest/v1/questions?select=*&order=created_at.asc",
  );

  let submissions = [];
  try {
    submissions = await getJson(
      "/rest/v1/submissions?select=*&order=created_at.asc",
    );
  } catch (err) {
    console.warn(
      `[Peringatan] Tidak bisa membaca submissions (butuh SUPABASE_SERVICE_ROLE_KEY): ${err.message}`,
    );
  }

  return { users, questions, submissions };
}

async function fetchFromSupabaseDb(sourceUrl) {
  const sourceSql = postgres(sourceUrl, { max: 2, connect_timeout: 15 });
  try {
    const users = await sourceSql`
      SELECT id, email, created_at
      FROM auth.users
      WHERE email IS NOT NULL
      ORDER BY created_at ASC
    `;
    const questions = await sourceSql`
      SELECT id, grade, subject, kind, question, options, answer, created_by, created_at
      FROM public.questions
      ORDER BY created_at ASC
    `;
    const submissions = await sourceSql`
      SELECT id, grade, subject, student_name, student_no, mc_correct, mc_total, essays, final_score, graded_at, created_at
      FROM public.submissions
      ORDER BY created_at ASC
    `;
    return {
      users: [...users],
      questions: [...questions],
      submissions: [...submissions],
    };
  } finally {
    await sourceSql.end();
  }
}

async function main() {
  const targetUrl = process.env["DATABASE_URL"];
  if (!targetUrl) {
    throw new Error("DATABASE_URL tujuan belum diatur.");
  }

  const supabaseDbUrl = process.env["SUPABASE_DB_URL"];
  const supabaseUrl = process.env["SUPABASE_URL"];
  const supabaseKey =
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
    process.env["SUPABASE_PUBLISHABLE_KEY"];

  if (!supabaseDbUrl && (!supabaseUrl || !supabaseKey)) {
    throw new Error(
      "Atur SUPABASE_DB_URL, atau SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (atau SUPABASE_PUBLISHABLE_KEY).",
    );
  }

  console.log("1/4 Mengambil data dari Supabase...");
  const { users, questions, submissions } = supabaseDbUrl
    ? await fetchFromSupabaseDb(supabaseDbUrl)
    : await fetchFromSupabaseRest({ url: supabaseUrl, key: supabaseKey });

  console.log(
    `    Ditemukan: ${users.length} guru, ${questions.length} soal, ${submissions.length} hasil ujian.`,
  );

  const targetSql = postgres(targetUrl, { max: 5, connect_timeout: 15 });
  try {
    console.log("2/4 Menyiapkan skema PostgreSQL tujuan...");
    await ensureTargetSchema(targetSql);

    const defaultPassword =
      process.env["DEFAULT_TEACHER_PASSWORD"] || "UjianCeria123!";
    const defaultHash = hashPassword(defaultPassword);

    console.log("3/4 Memigrasikan akun guru...");
    const teacherIds = new Set();
    for (const u of users) {
      if (!u.id || !u.email) continue;
      await targetSql`
        INSERT INTO public.teachers (id, email, password_hash, created_at)
        VALUES (${u.id}, ${String(u.email).toLowerCase()}, ${defaultHash}, ${u.created_at ?? new Date().toISOString()})
        ON CONFLICT (id) DO NOTHING
      `;
      teacherIds.add(u.id);
    }

    // Pastikan setiap created_by pada questions memiliki baris di public.teachers
    const missingOwners = [
      ...new Set(questions.map((q) => q.created_by).filter((id) => id && !teacherIds.has(id))),
    ];
    for (let i = 0; i < missingOwners.length; i++) {
      const ownerId = missingOwners[i];
      const fallbackEmail = `guru-migrasi-${i + 1}@local.invalid`;
      await targetSql`
        INSERT INTO public.teachers (id, email, password_hash)
        VALUES (${ownerId}, ${fallbackEmail}, ${defaultHash})
        ON CONFLICT (id) DO NOTHING
      `;
      teacherIds.add(ownerId);
    }

    console.log("4/4 Memigrasikan soal & hasil ujian...");
    await targetSql.begin(async (tx) => {
      for (const q of questions) {
        await tx`
          INSERT INTO public.questions (id, grade, subject, kind, question, options, answer, created_by, created_at)
          VALUES (
            ${q.id},
            ${q.grade},
            ${q.subject},
            ${q.kind ?? "pg"},
            ${q.question},
            ${q.options ?? null},
            ${q.answer ?? null},
            ${q.created_by},
            ${q.created_at ?? new Date().toISOString()}
          )
          ON CONFLICT (id) DO NOTHING
        `;
      }

      for (const s of submissions) {
        await tx`
          INSERT INTO public.submissions (
            id, grade, subject, student_name, student_no, mc_correct, mc_total, essays, final_score, graded_at, created_at
          )
          VALUES (
            ${s.id},
            ${s.grade},
            ${s.subject},
            ${s.student_name},
            ${s.student_no},
            ${s.mc_correct ?? 0},
            ${s.mc_total ?? 0},
            ${tx.json(s.essays ?? [])},
            ${s.final_score ?? null},
            ${s.graded_at ?? null},
            ${s.created_at ?? new Date().toISOString()}
          )
          ON CONFLICT (id) DO NOTHING
        `;
      }
    });

    console.log("Migrasi selesai!");
    if (users.length > 0 || missingOwners.length > 0) {
      console.log(
        `Catatan: Kata sandi sementara untuk akun guru yang dimigrasikan adalah "${defaultPassword}".`,
      );
    }
  } finally {
    await targetSql.end();
  }
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
