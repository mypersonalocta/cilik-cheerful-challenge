import { supabase } from "@/integrations/supabase/client";

/**
 * Clean Auth Service using Supabase
 */
export const authService = {
  signOut: async () => {
    return supabase.auth.signOut();
  },
};
