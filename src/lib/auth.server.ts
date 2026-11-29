import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";

export type TeacherUser = {
  id: string;
  email: string;
};

type SessionPayload = {
  sub: string;
  email: string;
  exp: number;
};

const SESSION_COOKIE_NAME = "ujian_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 hari

function getSessionSecret(): string {
  const secret = process.env["SESSION_SECRET"];
  if (secret && secret.length >= 16) return secret;
  if (process.env["NODE_ENV"] === "production") {
    throw new Error("SESSION_SECRET wajib diatur di environment produksi (minimal 16 karakter).");
  }
  return "ujian-ceria-dev-secret-jangan-dipakai-di-produksi";
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export function createSessionToken(user: TeacherUser, nowMs = Date.now()): string {
  const payload: SessionPayload = {
    sub: user.id,
    email: user.email,
    exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string, nowMs = Date.now()): TeacherUser | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (!parsed.sub || !parsed.email || typeof parsed.exp !== "number") return null;
    if (parsed.exp <= Math.floor(nowMs / 1000)) return null;
    return { id: parsed.sub, email: parsed.email };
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

export function getSessionUser(): TeacherUser | null {
  const request = getRequest();
  if (!request?.headers) return null;
  const token = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (!token) return null;
  return verifySessionToken(token);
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
    // ignore outside request context
  }
  return false;
}

export function setSessionCookie(user: TeacherUser): void {
  const token = createSessionToken(user);
  const secure = isSecureRequest() ? "; Secure" : "";
  setResponseHeader(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
  );
}

export function clearSessionCookie(): void {
  const secure = isSecureRequest() ? "; Secure" : "";
  setResponseHeader(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  );
}
