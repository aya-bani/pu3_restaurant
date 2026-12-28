import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

// Signed-in customer pages. Client-only, like the staff layout: the session lives in the
// browser. This only decides where to send people; the data itself is guarded by the
// server functions and the database's row rules.
export const Route = createFileRoute("/_customer")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/sign-in" });
    return { user: data.user };
  },
  component: CustomerLayout,
});

function CustomerLayout() {
  return <Outlet />;
}
