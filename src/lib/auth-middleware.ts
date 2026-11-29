import { createMiddleware } from "@tanstack/react-start";
import { getSessionUser } from "./auth.server";

export const requireTeacherAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const user = getSessionUser();
    if (!user) {
      throw new Error("Unauthorized: Silakan masuk sebagai guru terlebih dahulu.");
    }
    return next({ context: { user } });
  },
);
