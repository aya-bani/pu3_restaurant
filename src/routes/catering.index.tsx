import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { CateringBuilder } from "@/components/catering/builder";
import { PageHero } from "@/components/page-hero";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { formatCents, gstPercentLabel, perPaxInclusive } from "@/lib/catering";
import { getCateringCatalogue } from "@/lib/catering.functions";
import { PHOTOS } from "@/lib/food-photos";

export const Route = createFileRoute("/catering/")({
  head: () => ({
    meta: [
      { title: "Catering — PU3 Restaurant" },
      {
        name: "description",
        content:
          "Buffet catering from PU3 Restaurant, Singapore. Choose a package and request a quote online.",
      },
      { property: "og:title", content: "Catering — PU3 Restaurant" },
      {
        property: "og:description",
        content:
          "Buffet catering from PU3 Restaurant, Singapore. Choose a package and request a quote online.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CateringPage,
});

function CateringPage() {
  const load = useServerFn(getCateringCatalogue);
  const query = useQuery({ queryKey: ["catering-catalogue"], queryFn: () => load() });
  const [code, setCode] = useState<string | null>(null);
  const catalogue = query.data;

  const choose = (c: string) => {
    setCode(c);
    document.getElementById("catering-builder")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader
        action={
          <Link
            to="/catering/request"
            search={{}}
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Find my request
          </Link>
        }
      />
      <PageHero
        title="Catering"
        lead="Buffet catering for gatherings and events, delivered and set up by PU3. Choose a package, tell us about your event and send a request. PU3 reviews every request before anything is confirmed."
        photo={PHOTOS.sambalUdang}
      />
      <main className="mx-auto w-full max-w-6xl min-h-[50vh] flex-1 space-y-12 px-4 py-10 sm:px-6 sm:py-14">
        {query.isPending && <p className="text-muted-foreground">Loading packages…</p>}
        {query.isError && (
          <div className="space-y-3">
            <p className="text-destructive" role="alert">
              We couldn't load the catering packages. Please try again.
            </p>
            <Button onClick={() => query.refetch()}>Try again</Button>
          </div>
        )}

        {catalogue && (
          <>
            <section aria-label="Packages" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {catalogue.packages.map((p) => (
                <article
                  key={p.code}
                  aria-label={p.name}
                  className="flex flex-col rounded-xl border border-border bg-card p-6 transition-colors hover:border-primary/50"
                >
                  <h2 className="text-2xl font-medium">{p.name}</h2>
                  {p.courseLabel && (
                    <p className="text-sm text-muted-foreground">{p.courseLabel}</p>
                  )}
                  <p className="mt-5 font-display text-3xl font-medium text-primary">
                    From {perPaxInclusive(p.basePriceCents, catalogue.pricing.gstRateBp)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    incl. {gstPercentLabel(catalogue.pricing.gstRateBp)} GST ·{" "}
                    {formatCents(p.basePriceCents)}/pax before GST
                  </p>
                  <p className="mt-2 text-sm">Minimum {p.minPax} pax</p>
                  <div className="mt-auto pt-5">
                    <Button className="h-11 w-full" onClick={() => choose(p.code)}>
                      Start a request
                    </Button>
                  </div>
                </article>
              ))}
            </section>

            <div id="catering-builder" className="scroll-mt-6">
              <h2 className="mb-6 text-3xl font-medium sm:text-4xl">Your catering request</h2>
              <CateringBuilder catalogue={catalogue} packageCode={code} onPackageChange={setCode} />
            </div>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
