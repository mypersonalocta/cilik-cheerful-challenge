import { createMiddleware } from "@tanstack/react-start";
import { getStoredSession } from "./pg-client";

export const attachPgAuth = createMiddleware({ type: "function" }).client(async ({ next }) => {
  const session = getStoredSession();
  return next({
    headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
  });
});

export const requirePgAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { getAuthFromRequest } = await import("@/server/pg-engine.server");
  const auth = getAuthFromRequest();
  if (!auth?.user) {
    throw new Error("Unauthorized: Silakan login terlebih dahulu.");
  }
  return next({
    context: {
      userId: auth.user.id,
      claims: auth.claims,
    },
  });
});
