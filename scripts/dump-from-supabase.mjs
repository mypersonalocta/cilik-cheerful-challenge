import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import postgres from "postgres";

/**
 * Mengekspor seluruh data dari semua tabel schema `public` (serta `auth.users`)
 * di Supabase ke file `db/supabase-dump.sql` di dalam workspace.
 */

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
  if (!sourceUrl) {
    throw new Error("SUPABASE_DB_URL belum diatur.");
  }

  const sql = postgres(sourceUrl, { max: 2, connect_timeout: 20 });
  const lines = [
    `-- Full data dump dari Supabase (${new Date().toISOString()})`,
    "BEGIN;",
    "",
  ];

  try {
    // 1. Export auth.users (id, email, created_at)
    const authUsers = await sql`
      SELECT id, email, created_at
      FROM auth.users
      WHERE email IS NOT NULL
      ORDER BY created_at ASC
    `;
    lines.push(`-- auth.users (${authUsers.length} rows)`);
    for (const u of authUsers) {
      lines.push(
        `-- teacher: ${u.id} | ${u.email}`,
      );
    }
    lines.push("");

    // 2. Discover all base tables in public schema
    const tables = await sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC
    `;

    const summary = [];

    for (const { table_name: tableName } of tables) {
      const cols = await sql`
        SELECT column_name, data_type, udt_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${tableName}
        ORDER BY ordinal_position ASC
      `;

      const rows = await sql.unsafe(`SELECT * FROM public."${tableName}"`);
      summary.push(`${tableName}: ${rows.length}`);

      lines.push(`-- Table: public.${tableName} (${rows.length} rows)`);
      if (rows.length === 0) {
        lines.push("");
        continue;
      }

      const colNames = cols.map((c) => `"${c.column_name}"`).join(", ");

      for (const row of rows) {
        const vals = cols
          .map((c) => formatSqlValue(row[c.column_name], c.data_type, c.udt_name))
          .join(", ");
        lines.push(
          `INSERT INTO public."${tableName}" (${colNames}) VALUES (${vals}) ON CONFLICT DO NOTHING;`,
        );
      }
      lines.push("");
    }

    lines.push("COMMIT;", "");

    const outDir = resolve(process.cwd(), "db");
    mkdirSync(outDir, { recursive: true });
    const outPath = resolve(outDir, "supabase-dump.sql");
    writeFileSync(outPath, lines.join("\n"), "utf8");

    console.log(`Dump berhasil disimpan ke: ${outPath}`);
    console.log(`auth.users: ${authUsers.length}`);
    for (const item of summary) {
      console.log(`  - ${item}`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("Gagal membuat dump:", err);
  process.exit(1);
});
