import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type RequestStatus = "pending" | "approved" | "rejected";

/** Own roles + own request status. Access itself is enforced by the database. */
export function useMyAccess(userId: string) {
  return useQuery({
    queryKey: ["my-access", userId],
    queryFn: async () => {
      const [roles, req] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", userId),
        supabase.from("teacher_requests").select("status").eq("user_id", userId).maybeSingle(),
      ]);
      if (roles.error) throw roles.error;
      if (req.error) throw req.error;
      const list = roles.data.map((r) => r.role);
      return {
        isTeacher: list.includes("teacher"),
        isAdmin: list.includes("admin"),
        status: (req.data?.status ?? "pending") as RequestStatus,
      };
    },
  });
}

/** Pending requests count for the admin's badge. */
export function usePendingCount(enabled: boolean) {
  return useQuery({
    queryKey: ["teacher-requests", "pending-count"],
    enabled,
    queryFn: async () => {
      const { count, error } = await supabase.from("teacher_requests").select("user_id", { count: "exact", head: true }).eq("status", "pending");
      if (error) throw error;
      return count ?? 0;
    },
  });
}
