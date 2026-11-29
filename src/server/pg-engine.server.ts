import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { getDb } from "@/lib/db.server";

export interface AuthUser {
  id: string;
  email: string;
  user_metadata: Record<string, any>;
  app_metadata?: Record<string, any>;
  aud?: string;
  role?: string;
}

export interface AuthSession {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  expires_at: number;
  user: AuthUser;
}

export type PgFilter =
  | { op: "eq"; col: string; val: any }
  | { op: "neq"; col: string; val: any }
  | { op: "in"; col: string; val: any[] }
  | { op: "is"; col: string; val: any }
  | { op: "ilike"; col: string; val: string }
  | { op: "gte"; col: string; val: any }
  | { op: "lte"; col: string; val: any }
  | { op: "gt"; col: string; val: any }
  | { op: "lt"; col: string; val: any };

export interface PgQuerySpec {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  select?: string;
  head?: boolean;
  count?: "exact";
  values?: any;
  onConflict?: string;
  filters?: PgFilter[];
  orders?: Array<{ col: string; ascending: boolean }>;
  limit?: number;
  single?: "single" | "maybeSingle";
}

const ALLOWED_TABLES = new Set([
  "questions",
  "archived_questions",
  "profiles",
  "exam_sessions",
  "teacher_assignments",
  "classes",
  "subjects",
  "teacher_classes",
  "teacher_subjects",
  "app_settings",
  "students",
  "exam_schedules",
  "exam_proctors",
  "student_login_attempts",
  "exam_session_secrets",
  "violations",
]);

const DEFAULT_CONFLICT_TARGET: Record<string, string> = {
  app_settings: "key",
  exam_session_secrets: "session_id",
  exam_proctors: "schedule_id, proctor_id",
  teacher_assignments: "teacher_id, class_id, subject_id",
  teacher_classes: "teacher_id, class_id",
  teacher_subjects: "teacher_id, subject_id",
};

const SESSION_COOKIE_NAME = "ujian_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function getSessionSecret(): string {
  const secret = process.env["SESSION_SECRET"];
  if (secret && secret.length >= 16) return secret;
  return "ujian-ceria-dev-secret-jangan-dipakai-di-produksi";
}

export function createJwtToken(user: AuthUser, nowMs = Date.now()): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf8").toString("base64url");
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: "authenticated",
      aud: "authenticated",
      user_metadata: user.user_metadata ?? {},
      exp,
    }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", getSessionSecret())
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${sig}`;
}

export function verifyJwtToken(token: string, nowMs = Date.now()): { user: AuthUser; claims: Record<string, any> } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;

  const expectedSig = createHmac("sha256", getSessionSecret())
    .update(`${header}.${payload}`)
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!claims.sub || typeof claims.exp !== "number") return null;
    if (claims.exp <= Math.floor(nowMs / 1000)) return null;
    const user: AuthUser = {
      id: claims.sub,
      email: claims.email ?? "",
      user_metadata: claims.user_metadata ?? {},
      aud: "authenticated",
      role: "authenticated",
    };
    return { user, claims };
  } catch {
    return null;
  }
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function isSecureRequest(): boolean {
  const override = process.env["COOKIE_SECURE"];
  if (override === "true") return true;
  if (override === "false") return false;
  try {
    const req = getRequest();
    const proto = req?.headers?.get("x-forwarded-proto");
    if (proto) return proto.split(",")[0]?.trim() === "https";
    if (req?.url) return req.url.startsWith("https://");
  } catch {
    // ignore
  }
  return false;
}

export function getAuthFromRequest(explicitToken?: string | null): { user: AuthUser; claims: Record<string, any>; token: string } | null {
  if (explicitToken) {
    const clean = explicitToken.replace(/^Bearer\s+/i, "").trim();
    const verified = verifyJwtToken(clean);
    if (verified) return { ...verified, token: clean };
  }
  try {
    const req = getRequest();
    if (!req?.headers) return null;
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const t = authHeader.slice(7).trim();
      const verified = verifyJwtToken(t);
      if (verified) return { ...verified, token: t };
    }
    const cookieToken = parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
    if (cookieToken) {
      const verified = verifyJwtToken(cookieToken);
      if (verified) return { ...verified, token: cookieToken };
    }
  } catch {
    // ignore outside request context
  }
  return null;
}

export function setAuthCookie(token: string): void {
  try {
    const secure = isSecureRequest() ? "; Secure" : "";
    setResponseHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
    );
  } catch {
    // ignore
  }
}

export function clearAuthCookie(): void {
  try {
    const secure = isSecureRequest() ? "; Secure" : "";
    setResponseHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
    );
  } catch {
    // ignore
  }
}

function verifyScryptFallback(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, "hex");
    const actual = scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function assertIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

function buildWhereClause(table: string, filters: PgFilter[] | undefined, params: any[]): string {
  if (!filters || filters.length === 0) return "";
  const clauses: string[] = [];

  for (const f of filters) {
    let colName = f.col;
    if (table === "student_login_attempts" && colName === "attempted_at") {
      colName = "created_at";
    }
    const col = assertIdent(colName);

    switch (f.op) {
      case "eq":
        params.push(f.val);
        clauses.push(`${col} = $${params.length}`);
        break;
      case "neq":
        params.push(f.val);
        clauses.push(`${col} <> $${params.length}`);
        break;
      case "gt":
        params.push(f.val);
        clauses.push(`${col} > $${params.length}`);
        break;
      case "gte":
        params.push(f.val);
        clauses.push(`${col} >= $${params.length}`);
        break;
      case "lt":
        params.push(f.val);
        clauses.push(`${col} < $${params.length}`);
        break;
      case "lte":
        params.push(f.val);
        clauses.push(`${col} <= $${params.length}`);
        break;
      case "ilike":
        params.push(f.val);
        clauses.push(`${col} ILIKE $${params.length}`);
        break;
      case "is":
        if (f.val === null) {
          clauses.push(`${col} IS NULL`);
        } else if (typeof f.val === "boolean") {
          clauses.push(`${col} IS ${f.val ? "TRUE" : "FALSE"}`);
        } else {
          params.push(f.val);
          clauses.push(`${col} = $${params.length}`);
        }
        break;
      case "in":
        if (!Array.isArray(f.val) || f.val.length === 0) {
          clauses.push("FALSE");
        } else {
          const placeholders = f.val.map((v) => {
            params.push(v);
            return `$${params.length}`;
          });
          clauses.push(`${col} IN (${placeholders.join(", ")})`);
        }
        break;
    }
  }

  return clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
}

async function hydrateRelations(rows: any[], selectStr: string | undefined): Promise<any[]> {
  if (!selectStr || rows.length === 0) return rows;

  const sql = getDb();
  const wantsStudents = /\bstudents\s*\(/.test(selectStr);
  const wantsSchedules = /\bexam_schedules\s*\(/.test(selectStr);
  const wantsProfiles = /\bprofiles\s*\(/.test(selectStr);
  const wantsClasses = /\bclasses\s*\(/.test(selectStr);
  const wantsSubjects = /\bsubjects\s*\(/.test(selectStr);

  if (!wantsStudents && !wantsSchedules && !wantsProfiles && !wantsClasses && !wantsSubjects) {
    return rows;
  }

  // 1. Hydrate students
  let studentsMap = new Map<string, any>();
  if (wantsStudents) {
    const studentIds = [...new Set(rows.map((r) => r.student_id).filter(Boolean))];
    if (studentIds.length > 0) {
      const sRows = await sql.unsafe<any[]>(
        `SELECT * FROM public."students" WHERE "id" = ANY($1::uuid[])`,
        [studentIds],
      );
      for (const s of sRows) {
        studentsMap.set(s.id, { ...s });
      }
    }
  }

  // 2. Hydrate exam_schedules
  let schedulesMap = new Map<string, any>();
  if (wantsSchedules) {
    const scheduleIds = [...new Set(rows.map((r) => r.schedule_id).filter(Boolean))];
    if (scheduleIds.length > 0) {
      const schRows = await sql.unsafe<any[]>(
        `SELECT * FROM public."exam_schedules" WHERE "id" = ANY($1::uuid[])`,
        [scheduleIds],
      );
      for (const sch of schRows) {
        schedulesMap.set(sch.id, { ...sch });
      }
    }
  }

  // 3. Hydrate classes (for base rows, students, and exam_schedules)
  if (wantsClasses) {
    const classIds = new Set<string>();
    for (const r of rows) if (r.class_id) classIds.add(r.class_id);
    for (const s of studentsMap.values()) if (s.class_id) classIds.add(s.class_id);
    for (const sch of schedulesMap.values()) if (sch.class_id) classIds.add(sch.class_id);

    if (classIds.size > 0) {
      const cRows = await sql.unsafe(
        `SELECT * FROM public."classes" WHERE "id" = ANY($1::uuid[])`,
        [[...classIds]],
      );
      const classesMap = new Map<string, any>(cRows.map((c: any) => [c.id, { ...c }]));

      for (const s of studentsMap.values()) {
        if (s.class_id) s.classes = classesMap.get(s.class_id) ?? null;
      }
      for (const sch of schedulesMap.values()) {
        if (sch.class_id) sch.classes = classesMap.get(sch.class_id) ?? null;
      }
      for (const r of rows) {
        if ("class_id" in r && !wantsStudents && !wantsSchedules) {
          r.classes = r.class_id ? (classesMap.get(r.class_id) ?? null) : null;
        } else if ("class_id" in r && r.class_id && !("student_id" in r)) {
          r.classes = classesMap.get(r.class_id) ?? null;
        }
      }
    }
  }

  // 4. Hydrate subjects (for base rows and exam_schedules)
  if (wantsSubjects) {
    const subjectIds = new Set<string>();
    for (const r of rows) if (r.subject_id) subjectIds.add(r.subject_id);
    for (const sch of schedulesMap.values()) if (sch.subject_id) subjectIds.add(sch.subject_id);

    if (subjectIds.size > 0) {
      const subRows = await sql.unsafe(
        `SELECT * FROM public."subjects" WHERE "id" = ANY($1::text[])`,
        [[...subjectIds]],
      );
      const subjectsMap = new Map<string, any>(subRows.map((s: any) => [s.id, { ...s }]));

      for (const sch of schedulesMap.values()) {
        if (sch.subject_id) sch.subjects = subjectsMap.get(sch.subject_id) ?? null;
      }
      for (const r of rows) {
        if ("subject_id" in r && r.subject_id && !("student_id" in r)) {
          r.subjects = subjectsMap.get(r.subject_id) ?? null;
        }
      }
    }
  }

  // 5. Hydrate profiles (e.g. exam_proctors.proctor_id)
  let profilesMap = new Map<string, any>();
  if (wantsProfiles) {
    const proctorIds = [...new Set(rows.map((r) => r.proctor_id || r.teacher_id || r.created_by).filter(Boolean))];
    if (proctorIds.length > 0) {
      const pRows = await sql.unsafe<any[]>(
        `SELECT * FROM public."profiles" WHERE "id" = ANY($1::uuid[])`,
        [proctorIds],
      );
      for (const p of pRows) {
        profilesMap.set(p.id, { ...p });
      }
    }
  }

  // Attach hydrated objects to rows
  for (const r of rows) {
    if (wantsStudents) {
      r.students = r.student_id ? (studentsMap.get(r.student_id) ?? null) : null;
    }
    if (wantsSchedules) {
      r.exam_schedules = r.schedule_id ? (schedulesMap.get(r.schedule_id) ?? null) : null;
    }
    if (wantsProfiles) {
      const pid = r.proctor_id || r.teacher_id || r.created_by;
      r.profiles = pid ? (profilesMap.get(pid) ?? null) : null;
    }
  }

  return rows;
}

const QUESTIONS_CACHE_TTL_MS = 30_000;
const questionsQueryCache = new Map<string, { expiresAt: number; rows: any[] }>();

function stripUnselectedQuestionSecrets(rows: any[], selectStr: string | undefined): any[] {
  if (!selectStr || selectStr.trim() === "*") return rows;
  const wantsAnswer = /\banswer\b/.test(selectStr);
  const wantsAnswers = /\banswers\b/.test(selectStr);
  if (wantsAnswer && wantsAnswers) return rows;
  return rows.map((r) => {
    const copy = { ...r };
    if (!wantsAnswer) delete copy.answer;
    if (!wantsAnswers) delete copy.answers;
    return copy;
  });
}

export async function executePgQuery(
  spec: PgQuerySpec,
  callerId?: string | null,
): Promise<{ data: any; error: any; count?: number | null }> {
  try {
    if (!ALLOWED_TABLES.has(spec.table)) {
      throw new Error(`Tabel tidak dikenali: ${spec.table}`);
    }

    if (spec.table === "questions" && spec.action !== "select") {
      questionsQueryCache.clear();
    }

    const sql = getDb();
    const tbl = `public.${assertIdent(spec.table)}`;

    if (spec.action === "select") {
      const params: any[] = [];
      const whereSql = buildWhereClause(spec.table, spec.filters, params);

      if (spec.head && spec.count === "exact") {
        const countRows = await sql.unsafe<any[]>(
          `SELECT count(*)::int AS cnt FROM ${tbl}${whereSql}`,
          params,
        );
        return { data: null, error: null, count: countRows[0]?.cnt ?? 0 };
      }

      let orderSql = "";
      if (spec.orders && spec.orders.length > 0) {
        const parts = spec.orders.map(
          (o) => `${assertIdent(o.col)} ${o.ascending === false ? "DESC" : "ASC"}`,
        );
        orderSql = ` ORDER BY ${parts.join(", ")}`;
      }

      let limitSql = "";
      if (typeof spec.limit === "number" && spec.limit > 0) {
        limitSql = ` LIMIT ${Math.floor(spec.limit)}`;
      } else if (spec.single) {
        limitSql = " LIMIT 2";
      }

      const cacheKey =
        spec.table === "questions" && !spec.single
          ? JSON.stringify({ w: whereSql, p: params, o: orderSql, l: limitSql, s: spec.select })
          : null;
      if (cacheKey) {
        const hit = questionsQueryCache.get(cacheKey);
        if (hit && hit.expiresAt > Date.now()) {
          return {
            data: hit.rows,
            error: null,
            count: spec.count === "exact" ? hit.rows.length : null,
          };
        }
      }

      const rawRows = await sql.unsafe(
        `SELECT * FROM ${tbl}${whereSql}${orderSql}${limitSql}`,
        params,
      );
      let rows = await hydrateRelations(rawRows.map((r: any) => ({ ...r })), spec.select);
      if (spec.table === "questions") {
        rows = stripUnselectedQuestionSecrets(rows, spec.select);
        if (cacheKey) {
          questionsQueryCache.set(cacheKey, {
            expiresAt: Date.now() + QUESTIONS_CACHE_TTL_MS,
            rows,
          });
        }
      }

      if (spec.single === "single") {
        if (rows.length === 0) {
          return { data: null, error: { message: "Data tidak ditemukan.", code: "PGRST116" } };
        }
        return { data: rows[0], error: null };
      }
      if (spec.single === "maybeSingle") {
        return { data: rows[0] ?? null, error: null };
      }

      return { data: rows, error: null, count: spec.count === "exact" ? rows.length : null };
    }

    if (spec.action === "insert" || spec.action === "upsert") {
      const rawList = Array.isArray(spec.values) ? spec.values : [spec.values];
      if (rawList.length === 0) return { data: [], error: null };
      const list = rawList.map((item) => {
        if (
          spec.table === "questions" &&
          callerId &&
          item &&
          typeof item === "object" &&
          !item.created_by
        ) {
          return { ...item, created_by: callerId };
        }
        return item;
      });

      const colSet = new Set<string>();
      for (const item of list) {
        if (item && typeof item === "object") {
          for (const k of Object.keys(item)) {
            if (item[k] !== undefined) colSet.add(k);
          }
        }
      }
      const cols = [...colSet];
      const colIdents = cols.map(assertIdent).join(", ");

      const params: any[] = [];
      const rowPlaceholders: string[] = [];

      for (const item of list) {
        const vals = cols.map((c) => {
          let v = item[c] === undefined ? null : item[c];
          if (spec.table === "student_login_attempts" && c === "ip" && v === undefined) v = null;
          params.push(v);
          return `$${params.length}`;
        });
        rowPlaceholders.push(`(${vals.join(", ")})`);
      }

      let conflictSql = "";
      if (spec.action === "upsert") {
        const rawConflict = spec.onConflict || DEFAULT_CONFLICT_TARGET[spec.table] || "id";
        const conflictCols = rawConflict
          .split(",")
          .map((c) => assertIdent(c.trim()))
          .join(", ");
        const updateSet = cols
          .map((c) => `${assertIdent(c)} = EXCLUDED.${assertIdent(c)}`)
          .join(", ");
        conflictSql = ` ON CONFLICT (${conflictCols}) DO UPDATE SET ${updateSet}`;
      }

      const inserted = await sql.unsafe(
        `INSERT INTO ${tbl} (${colIdents}) VALUES ${rowPlaceholders.join(", ")}${conflictSql} RETURNING *`,
        params,
      );
      const rows = await hydrateRelations(inserted.map((r: any) => ({ ...r })), spec.select);

      if (spec.single === "single" || spec.single === "maybeSingle") {
        return { data: rows[0] ?? null, error: null };
      }
      return { data: rows, error: null };
    }

    if (spec.action === "update") {
      const patch = spec.values || {};
      const cols = Object.keys(patch).filter((k) => patch[k] !== undefined);
      if (cols.length === 0) return { data: [], error: null };

      const params: any[] = [];
      const setParts = cols.map((c) => {
        params.push(patch[c]);
        return `${assertIdent(c)} = $${params.length}`;
      });

      const whereSql = buildWhereClause(spec.table, spec.filters, params);
      const updated = await sql.unsafe(
        `UPDATE ${tbl} SET ${setParts.join(", ")}${whereSql} RETURNING *`,
        params,
      );
      const rows = await hydrateRelations(updated.map((r: any) => ({ ...r })), spec.select);

      if (spec.single === "single" || spec.single === "maybeSingle") {
        return { data: rows[0] ?? null, error: null };
      }
      return { data: rows, error: null };
    }

    if (spec.action === "delete") {
      const params: any[] = [];
      const whereSql = buildWhereClause(spec.table, spec.filters, params);
      const deleted = await sql.unsafe(
        `DELETE FROM ${tbl}${whereSql} RETURNING *`,
        params,
      );
      return { data: deleted.map((r: any) => ({ ...r })), error: null };
    }

    return { data: null, error: { message: "Action tidak didukung." } };
  } catch (err: any) {
    console.error(`[PG Engine] Error on ${spec.table}.${spec.action}:`, err);
    return {
      data: null,
      error: {
        message: err?.message || "Terjadi kesalahan database PostgreSQL.",
        code: err?.code,
      },
    };
  }
}

export async function executePgRpc(
  fnName: string,
  args: Record<string, any> = {},
  explicitToken?: string | null,
): Promise<{ data: any; error: any }> {
  const sql = getDb();
  const auth = getAuthFromRequest(explicitToken);
  const callerId = auth?.user?.id ?? "";

  try {
    return await sql.begin(async (tx) => {
      if (callerId) {
        await tx`SELECT set_config('request.jwt.claim.sub', ${callerId}, true)`;
      }

      if (fnName === "complete_forced_password_change") {
        if (!callerId) throw new Error("Sesi tidak ditemukan.");
        await tx`UPDATE public.profiles SET must_change_password = false WHERE id = ${callerId}::uuid`;
        return { data: null, error: null };
      }

      if (fnName === "rotate_access_token") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.rotate_access_token($1::uuid) AS res`,
          [args["p_schedule"]],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "proctor_unlock") {
        await tx.unsafe(`SELECT public.proctor_unlock($1::uuid)`, [args["p_session"]]);
        return { data: null, error: null };
      }

      if (fnName === "regenerate_unlock_code") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.regenerate_unlock_code($1::uuid) AS res`,
          [args["p_session"]],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "grade_session") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.grade_session($1::uuid, $2::jsonb) AS res`,
          [args["p_session"], JSON.stringify(args["p_scores"] ?? {})],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "admin_delete_user") {
        await tx.unsafe(`SELECT public.admin_delete_user($1::uuid)`, [args["p_user_id"]]);
        return { data: null, error: null };
      }

      if (fnName === "admin_create_user") {
        const rows = await tx.unsafe<any[]>(
          `SELECT public.admin_create_user(
            p_email := $1::text,
            p_password := $2::text,
            p_full_name := $3::text,
            p_role := $4::text,
            p_class_id := $5::uuid,
            p_is_proctor := $6::boolean,
            p_teacher_type := $7::text,
            p_assigned_class_ids := $8::uuid[],
            p_proctor_schedule_ids := $9::uuid[],
            p_assigned_subject_ids := $10::text[],
            p_assignments := $11::jsonb
          ) AS res`,
          [
            args["p_email"],
            args["p_password"],
            args["p_full_name"],
            args["p_role"],
            args["p_class_id"] ?? null,
            args["p_is_proctor"] ?? false,
            args["p_teacher_type"] ?? null,
            args["p_assigned_class_ids"] ?? null,
            args["p_proctor_schedule_ids"] ?? null,
            args["p_assigned_subject_ids"] ?? null,
            args["p_assignments"] ? JSON.stringify(args["p_assignments"]) : null,
          ],
        );
        return { data: rows[0]?.res ?? null, error: null };
      }

      if (fnName === "admin_update_user") {
        await tx.unsafe(
          `SELECT public.admin_update_user(
            p_user_id := $1::uuid,
            p_full_name := $2::text,
            p_role := $3::text,
            p_class_id := $4::uuid,
            p_password := $5::text,
            p_is_proctor := $6::boolean,
            p_teacher_type := $7::text,
            p_assigned_class_ids := $8::uuid[],
            p_proctor_schedule_ids := $9::uuid[],
            p_assigned_subject_ids := $10::text[],
            p_assignments := $11::jsonb
          )`,
          [
            args["p_user_id"],
            args["p_full_name"],
            args["p_role"],
            args["p_class_id"] ?? null,
            args["p_password"] ?? null,
            args["p_is_proctor"] ?? false,
            args["p_teacher_type"] ?? null,
            args["p_assigned_class_ids"] ?? null,
            args["p_proctor_schedule_ids"] ?? null,
            args["p_assigned_subject_ids"] ?? null,
            args["p_assignments"] ? JSON.stringify(args["p_assignments"]) : null,
          ],
        );
        return { data: null, error: null };
      }

      throw new Error(`RPC tidak dikenal: ${fnName}`);
    });
  } catch (err: any) {
    console.error(`[PG Engine] Error on RPC ${fnName}:`, err);
    return {
      data: null,
      error: {
        message: err?.message || `Gagal menjalankan RPC ${fnName}.`,
        code: err?.code,
      },
    };
  }
}

export async function signInWithPgPassword(
  email: string,
  password: string,
): Promise<{ data: { user: AuthUser | null; session: AuthSession | null }; error: any }> {
  try {
    const sql = getDb();
    const cleanEmail = email.trim().toLowerCase();
    const rows = await sql.unsafe<any[]>(
      `SELECT u.id, u.email, u.encrypted_password, u.raw_user_meta_data,
              (u.encrypted_password = extensions.crypt($2, u.encrypted_password)) AS bcrypt_ok,
              p.role AS profile_role, p.full_name AS profile_name, p.is_active
       FROM auth.users u
       LEFT JOIN public.profiles p ON p.id = u.id
       WHERE lower(u.email) = $1
       LIMIT 1`,
      [cleanEmail, password],
    );

    const row = rows[0];
    if (!row) {
      return {
        data: { user: null, session: null },
        error: { message: "Email atau kata sandi salah." },
      };
    }

    const passwordValid =
      Boolean(row.bcrypt_ok) || verifyScryptFallback(password, row.encrypted_password);

    if (!passwordValid) {
      return {
        data: { user: null, session: null },
        error: { message: "Email atau kata sandi salah." },
      };
    }

    if (row.is_active === false) {
      return {
        data: { user: null, session: null },
        error: { message: "Akun Anda sedang dinonaktifkan. Hubungi Administrator." },
      };
    }

    const meta =
      row.raw_user_meta_data && typeof row.raw_user_meta_data === "object"
        ? row.raw_user_meta_data
        : {};
    const user: AuthUser = {
      id: row.id,
      email: row.email,
      user_metadata: {
        ...meta,
        full_name: row.profile_name || meta.full_name || row.email,
        role: row.profile_role || meta.role || "guru",
      },
      aud: "authenticated",
      role: "authenticated",
    };

    const token = createJwtToken(user);
    setAuthCookie(token);

    const nowSec = Math.floor(Date.now() / 1000);
    const session: AuthSession = {
      access_token: token,
      token_type: "bearer",
      expires_in: SESSION_TTL_SECONDS,
      expires_at: nowSec + SESSION_TTL_SECONDS,
      user,
    };

    return { data: { user, session }, error: null };
  } catch (err: any) {
    console.error("[PG Auth] signInWithPgPassword error:", err);
    return {
      data: { user: null, session: null },
      error: { message: err?.message || "Gagal memverifikasi akun di PostgreSQL." },
    };
  }
}

export async function updatePgUserPassword(
  newPassword: string,
  explicitToken?: string | null,
): Promise<{ data: { user: AuthUser | null }; error: any }> {
  try {
    const auth = getAuthFromRequest(explicitToken);
    if (!auth?.user) {
      return { data: { user: null }, error: { message: "Sesi tidak sah." } };
    }
    const sql = getDb();
    await sql.unsafe(
      `UPDATE auth.users
       SET encrypted_password = extensions.crypt($1, extensions.gen_salt('bf')),
           updated_at = now()
       WHERE id = $2::uuid`,
      [newPassword, auth.user.id],
    );
    return { data: { user: auth.user }, error: null };
  } catch (err: any) {
    return {
      data: { user: null },
      error: { message: err?.message || "Gagal memperbarui kata sandi." },
    };
  }
}
