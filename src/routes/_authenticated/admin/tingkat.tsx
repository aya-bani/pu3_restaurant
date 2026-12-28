import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { DASHBOARD_KEY, TingkatDashboard } from "@/components/admin/tingkat-dashboard";
import { Button } from "@/components/ui/button";
import { getAdminDashboard } from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/admin/tingkat")({
  head: () => ({
    meta: [
      { title: "Tingkat orders — PU3 Operations System" },
      { name: "description", content: "Ramadan Tingkat 2027 orders for PU3 Restaurant staff." },
      { property: "og:title", content: "Tingkat orders — PU3 Operations System" },
      {
        property: "og:description",
        content: "Ramadan Tingkat 2027 orders for PU3 Restaurant staff.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TingkatPage,
});

function TingkatPage() {
  const load = useServerFn(getAdminDashboard);

  // New customer orders show up without a reload: the list refreshes every few seconds.
  const query = useQuery({
    queryKey: DASHBOARD_KEY,
    queryFn: () => load(),
    refetchInterval: 5000,
  });
  const data = query.data;

  return (
    <>
      {query.isPending && <p className="text-muted-foreground">Loading dashboard…</p>}
      {query.isError && !data && (
        <div>
          <p className="text-destructive">The dashboard didn't load.</p>
          <Button className="mt-3" onClick={() => query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data && !data.isAdmin && (
        <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
          <h1 className="text-2xl font-medium">Tingkat orders are for admins</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Use the menu to open the sections you have access to.
          </p>
        </div>
      )}
      {data?.isAdmin && <TingkatDashboard data={data} />}
    </>
  );
}
