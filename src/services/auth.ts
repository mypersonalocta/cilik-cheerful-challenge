import { supabase } from "@/integrations/supabase/client";

/**
 * Clean Auth Service using Supabase
 */
export const authService = {
  signInWithGoogle: async (redirectTo?: string) => {
    return supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo ?? (typeof window !== "undefined" ? window.location.origin + "/auth" : undefined),
      },
    });
  },
  signOut: async () => {
    return supabase.auth.signOut();
  },
};
