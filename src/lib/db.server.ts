import postgres, { type Sql } from "postgres";

const globalForDb = globalThis as unknown as {
  __pgSql?: Sql | undefined;
  __pgSchemaPromise?: Promise<void> | undefined;
};

export function getDb(): Sql {
  if (globalForDb.__pgSql) return globalForDb.__pgSql;

  const url = process.env["DATABASE_URL"];
  if (!url) {
    throw new Error(
      "DATABASE_URL belum diatur. Tambahkan DATABASE_URL di file .env untuk menghubungkan ke PostgreSQL.",
    );
  }

  const maxPool = Number(process.env["PG_POOL_MAX"] ?? 25);
  const sql = postgres(url, {
    max: Number.isFinite(maxPool) && maxPool > 0 ? maxPool : 25,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  if (process.env["NODE_ENV"] !== "production") {
    globalForDb.__pgSql = sql;
  }

  return sql;
}

export async function ensureSchema(): Promise<void> {
  if (!globalForDb.__pgSchemaPromise) {
    globalForDb.__pgSchemaPromise = (async () => {
      const sql = getDb();
      await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`;
      await sql`
        CREATE TABLE IF NOT EXISTS public.teachers (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          email text NOT NULL UNIQUE,
          password_hash text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS public.questions (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          grade int NOT NULL CHECK (grade BETWEEN 1 AND 6),
          subject text NOT NULL CHECK (subject IN ('bindo','mtk','ppkn','pai','ipas','binggris','pjok','seni','bjawa')),
          kind text NOT NULL DEFAULT 'pg' CHECK (kind IN ('pg','esai')),
          question text NOT NULL,
          options text[] CHECK (options IS NULL OR array_length(options, 1) BETWEEN 2 AND 6),
          answer int CHECK (answer IS NULL OR (answer >= 0 AND answer < 6)),
          created_by uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
          created_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT questions_kind_fields CHECK (kind = 'esai' OR (options IS NOT NULL AND answer IS NOT NULL))
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS questions_grade_subject ON public.questions (grade, subject)`;
      await sql`
        CREATE TABLE IF NOT EXISTS public.submissions (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          grade int NOT NULL CHECK (grade BETWEEN 1 AND 6),
          subject text NOT NULL,
          student_name text NOT NULL CHECK (char_length(student_name) BETWEEN 1 AND 100),
          student_no text NOT NULL CHECK (char_length(student_no) BETWEEN 1 AND 50),
          mc_correct int NOT NULL DEFAULT 0,
          mc_total int NOT NULL DEFAULT 0,
          essays jsonb NOT NULL DEFAULT '[]'::jsonb,
          final_score int,
          graded_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS submissions_created ON public.submissions (created_at DESC)`;
    })().catch((err) => {
      globalForDb.__pgSchemaPromise = undefined;
      throw err;
    });
  }

  return globalForDb.__pgSchemaPromise;
}
