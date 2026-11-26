import { createServerFn } from "@tanstack/react-start";
import { getCookie, setCookie, deleteCookie, getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

const STUDENT_COOKIE_NAME = "ucc_student_session";

function isHttpsRequest(): boolean {
  try {
    const req = getRequest();
    const forwardedProto = req?.headers?.get("x-forwarded-proto");
    if (forwardedProto) {
      return forwardedProto.split(",")[0]!.trim().toLowerCase() === "https";
    }
    return Boolean(req?.url?.startsWith("https://"));
  } catch {
    return process.env["NODE_ENV"] === "production";
  }
}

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
      setCookie(STUDENT_COOKIE_NAME, res.sessionToken, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: isHttpsRequest(),
        maxAge: 60 * 60 * 6, // 6 jam
      });
      return { success: true };
    }
    return { success: false, error: res.error, inactiveStudent: res.inactiveStudent };
  });

export const getStudentSessionFn = createServerFn({ method: "GET" }).handler(async () => {
  const token = getCookie(STUDENT_COOKIE_NAME);
  if (!token) return { sessionInfo: null, error: "Belum login" };
  const { getStudentExamData } = await import("@/server/student-exam.server");
  const res = await getStudentExamData(token);
  return { sessionInfo: res.sessionInfo || null, error: res.error || null };
});

const answerValueSchema = z.union([z.number(), z.string(), z.array(z.number())]);

export const studentAnswerFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        questionId: z.string(),
        answer: answerValueSchema,
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const token = getCookie(STUDENT_COOKIE_NAME);
    if (!token) return { success: false, error: "Sesi tidak ditemukan" };
    const { saveStudentAnswer } = await import("@/server/student-exam.server");
    return saveStudentAnswer(token, data.questionId, data.answer);
  });

export const studentAnswersBatchFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        answers: z.record(z.string(), answerValueSchema),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const token = getCookie(STUDENT_COOKIE_NAME);
    if (!token) return { success: false, error: "Sesi tidak ditemukan" };
    const { saveStudentAnswersBatch } = await import("@/server/student-exam.server");
    return saveStudentAnswersBatch(token, data.answers);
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
    if (!sessionToken) return { success: false, error: "Sesi tidak ditemukan" };
    const { unlockStudentExamSession } = await import("@/server/student-exam.server");
    return unlockStudentExamSession(sessionToken, data.token);
  });

export const studentFinishFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        answers: z.record(z.string(), answerValueSchema).optional(),
      })
      .optional()
      .parse(data)
  )
  .handler(async ({ data }) => {
    const token = getCookie(STUDENT_COOKIE_NAME);
    if (!token) return { success: false, error: "Sesi tidak ditemukan" };
    const { finishStudentExamSession } = await import("@/server/student-exam.server");
    return finishStudentExamSession(token, data?.answers);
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
