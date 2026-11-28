import { createServerFn } from "@tanstack/react-start";
import { getCookie, setCookie, deleteCookie } from "@tanstack/react-start/server";
import { z } from "zod";

const STUDENT_COOKIE_NAME = "ucc_student_session";

export const studentLoginFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        nis: z.string().min(1, "NIS wajib diisi"),
        token: z.string().min(1, "Token ujian wajib diisi"),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const { loginStudentWithNisAndToken } = await import("@/server/student-exam.server");
    const res = await loginStudentWithNisAndToken(data.nis, data.token);
    if (res.success && res.sessionToken) {
      const isProd = process.env["NODE_ENV"] === "production";
      setCookie(STUDENT_COOKIE_NAME, res.sessionToken, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: isProd,
        maxAge: 60 * 60 * 6, // 6 jam
      });
      return { success: true, sessionInfo: res.sessionInfo || null };
    }
    return { success: false, error: res.error, inactiveStudent: res.inactiveStudent };
  });

export const getStudentSessionFn = createServerFn({ method: "GET" }).handler(async () => {
  const token = getCookie(STUDENT_COOKIE_NAME);
  if (!token) return { sessionInfo: null, sessionInvalidated: false, error: "Belum login" };
  const { getStudentExamData } = await import("@/server/student-exam.server");
  const res = await getStudentExamData(token);
  if (res.sessionInvalidated) {
    deleteCookie(STUDENT_COOKIE_NAME, { path: "/" });
  }
  return {
    sessionInfo: res.sessionInfo || null,
    sessionInvalidated: Boolean(res.sessionInvalidated),
    error: res.error || null,
  };
});

export const getStudentSessionStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const token = getCookie(STUDENT_COOKIE_NAME);
  if (!token) return { valid: false, sessionInvalidated: true, error: "Belum login" };
  const { getStudentSessionStatus } = await import("@/server/student-exam.server");
  const res = await getStudentSessionStatus(token);
  if (res.sessionInvalidated) {
    deleteCookie(STUDENT_COOKIE_NAME, { path: "/" });
  }
  return res;
});

export const studentAnswerFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        questionId: z.string(),
        answer: z.union([z.number(), z.string(), z.array(z.number())]),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const token = getCookie(STUDENT_COOKIE_NAME);
    if (!token) return { success: false, sessionInvalidated: true, error: "Sesi tidak ditemukan" };
    const { saveStudentAnswer } = await import("@/server/student-exam.server");
    const res = await saveStudentAnswer(token, data.questionId, data.answer);
    if (res.sessionInvalidated) {
      deleteCookie(STUDENT_COOKIE_NAME, { path: "/" });
    }
    return res;
  });

export const studentViolationFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        violationType: z.string(),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const token = getCookie(STUDENT_COOKIE_NAME);
    if (!token) return { locked: false, isWarning: false, violationCount: 0, error: "Sesi tidak ditemukan" };
    const { recordStudentViolationAndLock } = await import("@/server/student-exam.server");
    return recordStudentViolationAndLock(token, data.violationType);
  });

export const studentUnlockFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        token: z.string().min(1, "Masukkan token buka kunci"),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const sessionToken = getCookie(STUDENT_COOKIE_NAME);
    if (!sessionToken) return { success: false, sessionInvalidated: true, error: "Sesi tidak ditemukan" };
    const { unlockStudentExamSession } = await import("@/server/student-exam.server");
    const res = await unlockStudentExamSession(sessionToken, data.token);
    if (res.sessionInvalidated) {
      deleteCookie(STUDENT_COOKIE_NAME, { path: "/" });
    }
    return res;
  });

export const studentFinishFn = createServerFn({ method: "POST" }).handler(async () => {
  const token = getCookie(STUDENT_COOKIE_NAME);
  if (!token) return { success: false, error: "Sesi tidak ditemukan" };
  const { finishStudentExamSession } = await import("@/server/student-exam.server");
  return finishStudentExamSession(token);
});

export const studentLogoutFn = createServerFn({ method: "POST" }).handler(async () => {
  const token = getCookie(STUDENT_COOKIE_NAME);
  if (token) {
    const { logoutStudentExamSession } = await import("@/server/student-exam.server");
    await logoutStudentExamSession(token);
  }
  deleteCookie(STUDENT_COOKIE_NAME, { path: "/" });
  return { success: true };
});
