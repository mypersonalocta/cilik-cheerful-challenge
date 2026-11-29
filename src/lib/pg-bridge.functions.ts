import { createServerFn } from "@tanstack/react-start";
import type { PgQuerySpec } from "@/server/pg-engine.server";

export const pgQueryServerFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => data as { spec: PgQuerySpec; token?: string | null })
  .handler(async ({ data }) => {
    const { executePgQuery, getAuthFromRequest } = await import("@/server/pg-engine.server");
    const auth = getAuthFromRequest(data.token);
    if (!auth?.user) {
      return {
        data: null,
        error: { message: "Akses ditolak: Silakan login sebagai staf/guru terlebih dahulu." },
        count: null,
      };
    }
    return executePgQuery(data.spec, auth.user.id);
  });

export const pgRpcServerFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => data as { fnName: string; args?: Record<string, any>; token?: string | null })
  .handler(async ({ data }) => {
    const { executePgRpc } = await import("@/server/pg-engine.server");
    return executePgRpc(data.fnName, data.args ?? {}, data.token);
  });

export const pgSignInServerFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => data as { email: string; password: string })
  .handler(async ({ data }) => {
    const { signInWithPgPassword } = await import("@/server/pg-engine.server");
    return signInWithPgPassword(data.email, data.password);
  });

export const pgGetSessionServerFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => (data || {}) as { token?: string | null })
  .handler(async ({ data }) => {
    const { getAuthFromRequest } = await import("@/server/pg-engine.server");
    const auth = getAuthFromRequest(data?.token);
    if (!auth) {
      return { data: { user: null, session: null }, error: null };
    }
    const session = {
      access_token: auth.token,
      token_type: "bearer" as const,
      expires_in: 604800,
      expires_at: auth.claims["exp"] ?? Math.floor(Date.now() / 1000) + 604800,
      user: auth.user,
    };
    return { data: { user: auth.user, session }, error: null };
  });

export const pgUpdateUserServerFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => data as { password: string; token?: string | null })
  .handler(async ({ data }) => {
    const { updatePgUserPassword } = await import("@/server/pg-engine.server");
    return updatePgUserPassword(data.password, data.token);
  });

export const pgSignOutServerFn = createServerFn({ method: "POST" }).handler(async () => {
  const { clearAuthCookie } = await import("@/server/pg-engine.server");
  clearAuthCookie();
  return { error: null };
});
