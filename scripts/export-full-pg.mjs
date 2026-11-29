import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import postgres from "postgres";

const TABLE_ORDER = [
  "_schema_migrations",
  "app_settings",
  "profiles",
  "classes",
  "subjects",
  "students",
  "teacher_classes",
  "teacher_subjects",
  "teacher_assignments",
  "questions",
  "archived_questions",
  "exam_schedules",
  "exam_proctors",
  "exam_sessions",
  "exam_session_secrets",
  "violations",
  "student_login_attempts",
];

function formatSqlValue(value, dataType, udtName) {
  if (value === null || value === undefined) return "NULL";

  if (Array.isArray(value)) {
    const elemType = udtName?.startsWith("_") ? udtName.slice(1) : "text";
    if (value.length === 0) return `ARRAY[]::${elemType}[]`;
    return `ARRAY[${value.map((v) => formatSqlValue(v, elemType, elemType)).join(", ")}]::${elemType}[]`;
  }

  if (dataType === "jsonb" || dataType === "json") {
    const json = typeof value === "string" ? value : JSON.stringify(value);
    return `'${json.replace(/'/g, "''")}'::${dataType}`;
  }

  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }

  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }

  if (value instanceof Date) {
    return `'${value.toISOString()}'::timestamptz`;
  }

  if (typeof value === "object") {
    const json = JSON.stringify(value);
    return `'${json.replace(/'/g, "''")}'::jsonb`;
  }

  return `'${String(value).replace(/'/g, "''")}'`;
}

async function main() {
  const sourceUrl = process.env["SUPABASE_DB_URL"];
  if (!sourceUrl) throw new Error("SUPABASE_DB_URL belum diatur.");

  const sql = postgres(sourceUrl, { max: 2, connect_timeout: 20 });

  try {
    // 1. Build db/init.sql
    const initLines = [
      "-- Full 17-Table PostgreSQL Schema untuk Ujian Ceria Cilik (Self-Hosted)",
      "CREATE SCHEMA IF NOT EXISTS extensions;",
      "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;",
      "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;",
      "",
      "DO $$ BEGIN",
      "  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;",
      "  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;",
      "  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;",
      "END $$;",
      "",
      "CREATE SCHEMA IF NOT EXISTS auth;",
      "",
      "CREATE TABLE IF NOT EXISTS auth.users (",
      "  instance_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,",
      "  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),",
      "  aud varchar(255) DEFAULT 'authenticated',",
      "  role varchar(255) DEFAULT 'authenticated',",
      "  email varchar(255) UNIQUE,",
      "  encrypted_password varchar(255),",
      "  email_confirmed_at timestamptz DEFAULT now(),",
      "  invited_at timestamptz,",
      "  confirmation_token varchar(255) DEFAULT '',",
      "  confirmation_sent_at timestamptz,",
      "  recovery_token varchar(255) DEFAULT '',",
      "  recovery_sent_at timestamptz,",
      "  email_change_token_new varchar(255) DEFAULT '',",
      "  email_change varchar(255) DEFAULT '',",
      "  email_change_sent_at timestamptz,",
      "  last_sign_in_at timestamptz,",
      "  raw_app_meta_data jsonb DEFAULT '{\"provider\":\"email\",\"providers\":[\"email\"]}'::jsonb,",
      "  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,",
      "  is_super_admin boolean DEFAULT false,",
      "  created_at timestamptz DEFAULT now(),",
      "  updated_at timestamptz DEFAULT now(),",
      "  phone text,",
      "  phone_confirmed_at timestamptz,",
      "  phone_change text DEFAULT '',",
      "  phone_change_token varchar(255) DEFAULT '',",
      "  phone_change_sent_at timestamptz,",
      "  email_change_token_current varchar(255) DEFAULT '',",
      "  email_change_confirm_status smallint DEFAULT 0,",
      "  banned_until timestamptz,",
      "  reauthentication_token varchar(255) DEFAULT '',",
      "  reauthentication_sent_at timestamptz,",
      "  is_sso_user boolean DEFAULT false,",
      "  deleted_at timestamptz",
      ");",
      "",
      "CREATE TABLE IF NOT EXISTS auth.identities (",
      "  id uuid DEFAULT gen_random_uuid(),",
      "  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,",
      "  identity_data jsonb NOT NULL DEFAULT '{}'::jsonb,",
      "  provider text NOT NULL DEFAULT 'email',",
      "  provider_id text NOT NULL DEFAULT '',",
      "  last_sign_in_at timestamptz,",
      "  created_at timestamptz DEFAULT now(),",
      "  updated_at timestamptz DEFAULT now(),",
      "  PRIMARY KEY (provider, id)",
      ");",
      "",
      "CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$",
      "  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;",
      "$$;",
      "",
      "CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$",
      "  SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'authenticated');",
      "$$;",
      "",
      "CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$",
      "  SELECT '{}'::jsonb;",
      "$$;",
      "",
      "-- Drop old 3-table schema if it lacks class_id on questions",
      "DO $$ BEGIN",
      "  IF EXISTS (",
      "    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'questions'",
      "  ) AND NOT EXISTS (",
      "    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'questions' AND column_name = 'class_id'",
      "  ) THEN",
      "    DROP TABLE IF EXISTS public.submissions CASCADE;",
      "    DROP TABLE IF EXISTS public.questions CASCADE;",
      "    DROP TABLE IF EXISTS public.teachers CASCADE;",
      "  END IF;",
      "END $$;",
      "",
    ];

    // Fetch exact column definitions and primary/unique constraints for each table in TABLE_ORDER
    for (const tableName of TABLE_ORDER) {
      const cols = await sql`
        SELECT column_name, data_type, udt_name, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${tableName}
        ORDER BY ordinal_position ASC
      `;

      const pks = await sql`
        SELECT kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
        WHERE tc.table_schema = 'public' AND tc.table_name = ${tableName} AND tc.constraint_type = 'PRIMARY KEY'
        ORDER BY kcu.ordinal_position ASC
      `;

      const colDefs = cols.map((c) => {
        let typeStr = c.data_type;
        if (c.data_type === "ARRAY") {
          const elem = c.udt_name.startsWith("_") ? c.udt_name.slice(1) : "text";
          typeStr = `${elem}[]`;
        } else if (c.data_type === "USER-DEFINED") {
          typeStr = c.udt_name;
        }

        let defStr = "";
        if (c.column_default) {
          if (c.column_default.startsWith("nextval(")) {
            typeStr = c.data_type === "bigint" ? "bigserial" : "serial";
          } else {
            defStr = ` DEFAULT ${c.column_default}`;
          }
        }
        const nullStr = c.is_nullable === "NO" && !typeStr.includes("serial") ? " NOT NULL" : "";
        return `  "${c.column_name}" ${typeStr}${defStr}${nullStr}`;
      });

      if (pks.length > 0) {
        colDefs.push(`  PRIMARY KEY (${pks.map((p) => `"${p.column_name}"`).join(", ")})`);
      }

      initLines.push(`CREATE TABLE IF NOT EXISTS public."${tableName}" (`);
      initLines.push(colDefs.join(",\n"));
      initLines.push(");");
      initLines.push("");
    }

    initLines.push(
      'CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_key ON public."profiles" ("email");',
      'CREATE UNIQUE INDEX IF NOT EXISTS classes_grade_section_key ON public."classes" ("grade", "section");',
      'CREATE UNIQUE INDEX IF NOT EXISTS students_nis_key ON public."students" ("nis");',
      'CREATE UNIQUE INDEX IF NOT EXISTS exam_sessions_schedule_student_key ON public."exam_sessions" ("schedule_id", "student_id");',
      'CREATE INDEX IF NOT EXISTS questions_class_subject_idx ON public."questions" ("class_id", "subject_id");',
      'CREATE INDEX IF NOT EXISTS exam_sessions_schedule_idx ON public."exam_sessions" ("schedule_id");',
      'CREATE INDEX IF NOT EXISTS exam_sessions_student_idx ON public."exam_sessions" ("student_id");',
      "",
    );

    // Fetch all public functions from Supabase
    const funcs = await sql`
      SELECT pg_get_functiondef(p.oid) AS def
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.prokind = 'f'
      ORDER BY p.proname ASC
    `;
    for (const f of funcs) {
      if (f.def) {
        initLines.push(`${f.def.trim()};`, "");
      }
    }

    // Fetch all non-internal triggers on public tables from Supabase
    const trigs = await sql`
      SELECT tgname, relname, pg_get_triggerdef(t.oid) AS def
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND NOT t.tgisinternal
      ORDER BY relname ASC, tgname ASC
    `;
    for (const tr of trigs) {
      if (tr.def) {
        initLines.push(`DROP TRIGGER IF EXISTS "${tr.tgname}" ON public."${tr.relname}";`);
        initLines.push(`${tr.def.trim()};`, "");
      }
    }

    const outDir = resolve(process.cwd(), "db");
    mkdirSync(outDir, { recursive: true });
    const initPath = resolve(outDir, "init.sql");
    writeFileSync(initPath, initLines.join("\n"), "utf8");
    console.log(`Wrote full 17-table schema to: ${initPath}`);

    if (process.argv.includes("--schema-only")) {
      return;
    }

    // 2. Build db/02-seed.sql (auth.users + all 17 public tables)
    const seedLines = [
      `-- Full Data Seed dari Supabase (${new Date().toISOString()})`,
      "BEGIN;",
      "SET LOCAL session_replication_role = 'replica';",
      "",
    ];

    const authUsers = await sql`
      SELECT id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      FROM auth.users
      WHERE email IS NOT NULL
      ORDER BY created_at ASC
    `;
    seedLines.push(`-- auth.users (${authUsers.length} rows)`);
    for (const u of authUsers) {
      seedLines.push(
        `INSERT INTO auth.users (id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) VALUES (${formatSqlValue(u.id, "uuid")}, ${formatSqlValue(u.email, "text")}, ${formatSqlValue(u.encrypted_password, "text")}, ${formatSqlValue(u.raw_app_meta_data, "jsonb")}, ${formatSqlValue(u.raw_user_meta_data, "jsonb")}, ${formatSqlValue(u.created_at, "timestamptz")}, ${formatSqlValue(u.updated_at, "timestamptz")}) ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, encrypted_password = EXCLUDED.encrypted_password, raw_user_meta_data = EXCLUDED.raw_user_meta_data;`,
      );
    }
    seedLines.push("");

    for (const tableName of TABLE_ORDER) {
      const cols = await sql`
        SELECT column_name, data_type, udt_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${tableName}
        ORDER BY ordinal_position ASC
      `;
      const rows = await sql.unsafe(`SELECT * FROM public."${tableName}"`);
      seedLines.push(`-- public.${tableName} (${rows.length} rows)`);
      if (rows.length > 0) {
        const colNames = cols.map((c) => `"${c.column_name}"`).join(", ");
        for (const r of rows) {
          const vals = cols
            .map((c) => formatSqlValue(r[c.column_name], c.data_type, c.udt_name))
            .join(", ");
          seedLines.push(
            `INSERT INTO public."${tableName}" (${colNames}) VALUES (${vals}) ON CONFLICT DO NOTHING;`,
          );
        }
      }
      seedLines.push("");
      console.log(`Exported public.${tableName}: ${rows.length} rows`);
    }

    // Reset bigserial sequences so future inserts don't collide
    seedLines.push(
      `SELECT setval(pg_get_serial_sequence('public.student_login_attempts', 'id'), COALESCE((SELECT max(id) FROM public.student_login_attempts), 1), true);`,
      `SELECT setval(pg_get_serial_sequence('public.violations', 'id'), COALESCE((SELECT max(id) FROM public.violations), 1), true);`,
      "",
      "COMMIT;",
      "",
    );

    const seedPath = resolve(outDir, "02-seed.sql");
    writeFileSync(seedPath, seedLines.join("\n"), "utf8");
    console.log(`Wrote full 17-table seed to: ${seedPath}`);
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("Export failed:", err);
  process.exit(1);
});
