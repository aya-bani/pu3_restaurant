import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { rememberStaffReturn } from "@/lib/staff-return";

// Signed-in pages only. Client-only: the session lives in the browser, so a server-side
// gate would bounce signed-in staff on refresh.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      // Come back to this exact admin page after signing in (checked again when used).
      rememberStaffReturn(location.href);
      throw redirect({ to: "/auth" });
    }
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  return <Outlet />;
}
