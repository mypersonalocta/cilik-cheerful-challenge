import postgres, { type Sql } from "postgres";

const globalForDb = globalThis as unknown as {
  __pgSql?: Sql | undefined;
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
