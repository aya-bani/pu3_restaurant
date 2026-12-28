import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarDays, MapPin, Truck } from "lucide-react";

import heroAsset from "@/assets/tingkat-hero.jpg.asset.json";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import {
  PAX_OPTIONS,
  PROGRAMME,
  formatSGD,
  perPersonPerDayCents,
  priceCentsForPax,
} from "@/lib/tingkat";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/ramadan-tingkat")({
  head: () => ({
    meta: [
      { title: "Ramadan Tingkat 2027 — PU3 Restaurant, Singapore" },
      {
        name: "description",
        content:
          "Iftar tingkat delivered to your home every weekday from 8 February to 5 March 2027. Packages for 2 to 6 pax from $678 nett.",
      },
      { property: "og:title", content: "Ramadan Tingkat 2027 — PU3 Restaurant" },
      {
        property: "og:description",
        content:
          "20 weekday tingkat deliveries across Ramadan 2027. Packages for 2 to 6 pax from $678 nett.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const FACTS = [
  { icon: CalendarDays, label: "Programme", value: PROGRAMME.dates },
  { icon: Truck, label: "Deliveries", value: `${PROGRAMME.deliveryDays} days, ${PROGRAMME.days}` },
  { icon: MapPin, label: "Where", value: "Delivered to your door in Singapore" },
];

const STEPS = [
  {
    title: "Choose your package",
    body: "Pick the size that fits your household, from 2 to 6 pax.",
  },
  {
    title: "Tell us where to deliver",
    body: "Share your contact details, address and any delivery notes.",
  },
  {
    title: "We confirm your order",
    body: "You get an order number straight away and our team follows up on payment.",
  },
];

function Index() {
  return (
    <div className="min-h-screen bg-background">
      <SiteHeader
        action={
          <Button asChild size="sm">
            <Link to="/order">Order now</Link>
          </Button>
        }
      />

      <main>
        <section className="relative isolate overflow-hidden bg-night text-night-foreground">
          <div className="absolute inset-0 -z-10 bg-batik opacity-60" aria-hidden="true" />
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 md:grid-cols-2 md:items-center md:gap-14 md:py-20">
            <div>
              <p className="font-semibold text-brass">Ramadan 2027</p>
              <h1 className="mt-3 text-4xl leading-[1.03] font-medium sm:text-5xl lg:text-6xl">
                Ramadan Tingkat, delivered for iftar.
              </h1>
              <p className="mt-5 max-w-md text-base leading-relaxed text-night-muted sm:text-lg">
                A tingkat from PU3 Restaurant at your door every weekday of the programme:{" "}
                {PROGRAMME.deliveryDays} deliveries from {PROGRAMME.dates}.
              </p>
              <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
                <Button asChild size="lg" variant="brass">
                  <Link to="/order">Order your tingkat</Link>
                </Button>
                <p className="text-night-muted">
                  From <span className="font-semibold text-night-foreground">$678 nett</span> for 2
                  pax
                </p>
              </div>
            </div>
            <div className="overflow-hidden rounded-xl bg-night-raised">
              <img
                src={heroAsset.url}
                alt="A brass tingkat opened on a table, its tiers filled with rice, rendang, prawns and vegetables, beside dates and a rose drink"
                width={1536}
                height={1024}
                fetchPriority="high"
                decoding="async"
                className="aspect-[3/2] w-full object-cover"
              />
            </div>
          </div>
        </section>

        <section className="border-y border-border/70 bg-card">
          <dl className="mx-auto grid max-w-6xl gap-5 px-4 py-6 sm:grid-cols-3 sm:px-6">
            {FACTS.map((fact) => (
              <div key={fact.label} className="flex items-start gap-3">
                <fact.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-sm text-muted-foreground">{fact.label}</dt>
                  <dd className="mt-0.5 font-medium text-foreground">{fact.value}</dd>
                </div>
              </div>
            ))}
          </dl>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 md:py-16">
          <h2 className="text-4xl font-medium sm:text-5xl">Packages</h2>
          <p className="mt-2 max-w-xl text-muted-foreground">
            One price covers all {PROGRAMME.deliveryDays} delivery days. All prices are nett.
          </p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {PAX_OPTIONS.map((pax) => (
              <li key={pax}>
                <Link
                  to="/order"
                  search={{ pax }}
                  className="flex h-full flex-row items-center justify-between gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:flex-col lg:items-start"
                >
                  <div>
                    <p className="font-display text-2xl font-semibold text-foreground">{pax} pax</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      About {formatSGD(perPersonPerDayCents(pax))} per person a day
                    </p>
                  </div>
                  <div className="text-right lg:text-left">
                    <p className="text-xl font-bold text-primary">
                      {formatSGD(priceCentsForPax(pax))}
                    </p>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      nett
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-t border-border bg-secondary/60">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 md:py-16">
            <h2 className="text-4xl font-medium sm:text-5xl">How ordering works</h2>
            <ol className="mt-8 grid gap-8 md:grid-cols-3">
              {STEPS.map((step, i) => (
                <li key={step.title}>
                  <span className="flex size-10 items-center justify-center rounded-full bg-primary font-display text-lg font-semibold text-primary-foreground">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 text-2xl font-medium">{step.title}</h3>
                  <p className="mt-1 text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
            <Button asChild size="lg" className="mt-10">
              <Link to="/order">Start your order</Link>
            </Button>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
