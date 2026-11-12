import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getCurrentUserRole } from "@/lib/role-redirect";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const roleInfo = await getCurrentUserRole();
    if (!roleInfo?.user) throw redirect({ to: "/auth" });
    return { user: roleInfo.user, role: roleInfo.role, profile: roleInfo.profile };
  },
  component: () => <Outlet />,
});
