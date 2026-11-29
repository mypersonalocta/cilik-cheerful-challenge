import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import postgres from "postgres";

/**
 * Mengonversi data dari Supabase (`hdjupzdfwavnksatnrwf`) menjadi `db/02-seed.sql`
 * yang kompatibel 100% dengan skema `db/init.sql`.
 */

const SUBJECT_MAP = {
  bindo: "bindo",
  mtk: "mtk",
  mathematics_icp: "mtk",
  ppkn: "ppkn",
  pancasila: "ppkn",
  pai: "pai",
  ipas: "ipas",
  binggris: "binggris",
  pjok: "pjok",
  seni: "seni",
  bjawa: "bjawa",
};

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function sqlString(value) {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlTextArray(arr) {
  if (!Array.isArray(arr)) return "NULL";
  return `ARRAY[${arr.map((item) => sqlString(item)).join(", ")}]::text[]`;
}

async function main() {
  const sourceUrl = process.env["SUPABASE_DB_URL"];
  if (!sourceUrl) {
    throw new Error("SUPABASE_DB_URL belum diatur.");
  }

  const sql = postgres(sourceUrl, { max: 2, connect_timeout: 20 });
  const defaultPassword = process.env["DEFAULT_TEACHER_PASSWORD"] || "UjianCeria123!";
  const defaultHash = hashPassword(defaultPassword);

  try {
    const authUsers = await sql`
      SELECT id, email, created_at
      FROM auth.users
      WHERE email IS NOT NULL
      ORDER BY created_at ASC
    `;

    const rawQuestions = await sql`
      SELECT q.id, c.grade, q.subject_id, q.kind, q.question, q.options, q.answer, q.created_by, q.created_at
      FROM public.questions q
      JOIN public.classes c ON c.id = q.class_id
      ORDER BY q.created_at ASC
    `;

    const lines = [
      `-- Seed PostgreSQL dari Supabase (${new Date().toISOString()})`,
      `-- Password default akun guru hasil migrasi: ${defaultPassword}`,
      "BEGIN;",
      "",
    ];

    const teacherIds = new Set();
    for (const u of authUsers) {
      if (!u.id || !u.email) continue;
      teacherIds.add(u.id);
      lines.push(
        `INSERT INTO public.teachers (id, email, password_hash, created_at) VALUES (${sqlString(u.id)}, ${sqlString(String(u.email).toLowerCase())}, ${sqlString(defaultHash)}, ${sqlString(u.created_at?.toISOString?.() ?? new Date().toISOString())}) ON CONFLICT (id) DO NOTHING;`,
      );
    }

    let insertedQuestions = 0;
    let skippedSubject = 0;
    let skippedKindOrInvalid = 0;
    const questionLines = [];

    for (const q of rawQuestions) {
      const mappedSubject = SUBJECT_MAP[q.subject_id];
      if (!mappedSubject) {
        skippedSubject++;
        continue;
      }

      if (q.grade < 1 || q.grade > 6) {
        skippedKindOrInvalid++;
        continue;
      }

      if (q.kind === "pg") {
        if (
          !Array.isArray(q.options) ||
          q.options.length < 2 ||
          q.options.length > 6 ||
          typeof q.answer !== "number" ||
          q.answer < 0 ||
          q.answer >= q.options.length
        ) {
          skippedKindOrInvalid++;
          continue;
        }
      } else if (q.kind !== "esai") {
        skippedKindOrInvalid++;
        continue;
      }

      if (q.created_by && !teacherIds.has(q.created_by)) {
        teacherIds.add(q.created_by);
        lines.push(
          `INSERT INTO public.teachers (id, email, password_hash) VALUES (${sqlString(q.created_by)}, ${sqlString(`guru-${q.created_by.slice(0, 8)}@local.invalid`)}, ${sqlString(defaultHash)}) ON CONFLICT (id) DO NOTHING;`,
        );
      }

      const opts = q.kind === "pg" ? sqlTextArray(q.options) : "NULL";
      const ans = q.kind === "pg" ? Number(q.answer) : "NULL";

      questionLines.push(
        `INSERT INTO public.questions (id, grade, subject, kind, question, options, answer, created_by, created_at) VALUES (${sqlString(q.id)}, ${Number(q.grade)}, ${sqlString(mappedSubject)}, ${sqlString(q.kind)}, ${sqlString(q.question)}, ${opts}, ${ans}, ${sqlString(q.created_by)}, ${sqlString(q.created_at?.toISOString?.() ?? new Date().toISOString())}) ON CONFLICT (id) DO NOTHING;`,
      );
      insertedQuestions++;
    }

    lines.push("", ...questionLines, "", "COMMIT;", "");

    const outDir = resolve(process.cwd(), "db");
    mkdirSync(outDir, { recursive: true });
    const outPath = resolve(outDir, "02-seed.sql");
    writeFileSync(outPath, lines.join("\n"), "utf8");

    console.log(`Seed tersimpan di: ${outPath}`);
    console.log(`Guru: ${teacherIds.size}`);
    console.log(`Soal termigrasi: ${insertedQuestions}`);
    console.log(`Dilewati (mapel di luar 9 mapel aplikasi): ${skippedSubject}`);
    console.log(`Dilewati (tipe bukan pg/esai atau opsi tidak valid): ${skippedKindOrInvalid}`);
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("Gagal membuat seed:", err);
  process.exit(1);
});
