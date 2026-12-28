import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { MiniBuffetBuilder, type MiniCreated } from "@/components/mini-buffet/builder";
import { rememberMiniOrder } from "@/components/mini-buffet/remembered";
import { PageHero } from "@/components/page-hero";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { PHOTOS } from "@/lib/food-photos";
import { getMiniBuffetPackages } from "@/lib/mini-buffet.functions";

export const Route = createFileRoute("/mini-buffet/")({
  head: () => ({
    meta: [
      { title: "Mini Buffet — PU3 Restaurant, Singapore" },
      {
        name: "description",
        content:
          "Mini Buffet packages from PU3 Restaurant for smaller gatherings: Nasi Kampong, Nasi Ambeng and Nasi Rawon, delivered.",
      },
      { property: "og:title", content: "Mini Buffet — PU3 Restaurant" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: MiniBuffetPage,
});

function MiniBuffetPage() {
  const load = useServerFn(getMiniBuffetPackages);
  const query = useQuery({ queryKey: ["mini-buffet-packages"], queryFn: () => load() });
  const navigate = useNavigate();

  // The new order gets its own address (/mini-buffet/order?ref=…), so a reload or a shared link
  // still finds it; the details themselves travel in memory only.
  const onCreated = (c: MiniCreated) => {
    rememberMiniOrder({ ...c, justCreated: true });
    window.scrollTo({ top: 0 });
    void navigate({ to: "/mini-buffet/order", search: { ref: c.order.order_reference } });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <PageHero
        title="Mini Buffet"
        lead="Group buffet packages for smaller gatherings, delivered to you."
        photo={PHOTOS.ayamBumbu}
      >
        <p className="text-sm text-night-muted">
          Already ordered?{" "}
          <Link
            to="/mini-buffet/order"
            className="font-semibold text-brass underline-offset-4 hover:underline"
          >
            Find my Mini Buffet order
          </Link>
        </p>
      </PageHero>
      <main className="mx-auto w-full max-w-5xl min-h-[50vh] flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <div>
          {query.isPending ? (
            <p className="text-muted-foreground">Loading packages…</p>
          ) : query.isError || !query.data ? (
            <div>
              <p className="text-destructive">We couldn't load the Mini Buffet packages.</p>
              <Button className="mt-3" onClick={() => query.refetch()}>
                Try again
              </Button>
            </div>
          ) : query.data.packages.length === 0 ? (
            <p className="text-muted-foreground">
              No Mini Buffet packages are available right now.
            </p>
          ) : (
            <MiniBuffetBuilder data={query.data} onCreated={onCreated} />
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
