import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Clock, MapPin, Phone } from "lucide-react";

import { PhoneLink, WhatsAppLink } from "@/components/contact-links";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { CONTACT, HOURS } from "@/lib/contact";
import { PHOTOS, type FoodPhoto } from "@/lib/food-photos";
import {
  DELIVERY_COMING_SOON,
  DELIVERY_ORDERING_LIVE,
  MANAGE_LINKS,
  MINI_BUFFET_BLURB,
} from "@/lib/public-site";
import { cn } from "@/lib/utils";

const STRUCTURED_DATA = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Restaurant",
  name: "PU3 Restaurant",
  servesCuisine: "Malay",
  telephone: "+6592720034",
  address: {
    "@type": "PostalAddress",
    streetAddress: "111 Somerset Road, #02-20",
    addressLocality: "Singapore",
    postalCode: "238164",
    addressCountry: "SG",
  },
  openingHours: "Mo-Su 09:00-21:00",
  sameAs: [CONTACT.instagram, CONTACT.facebook],
});

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "PU3 Restaurant — Dine-in, Delivery, Takeaway & Catering | Somerset, Singapore" },
      {
        name: "description",
        content:
          "Nasi ambeng and Malay favourites at 111 Somerset, Singapore. Reserve a table, plan catering for your event, or order Ramadan Tingkat.",
      },
      { property: "og:title", content: "PU3 Restaurant — Somerset, Singapore" },
      {
        property: "og:description",
        content: "Malay favourites for dine-in, delivery, group orders and events.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    scripts: [{ type: "application/ld+json", children: STRUCTURED_DATA }],
  }),
  component: Home,
});

type Service = {
  to: "/reserve" | "/order-food" | "/catering" | "/mini-buffet" | "/ramadan-tingkat";
  title: string;
  body: string;
  cta: string;
  photo: FoodPhoto;
  gated?: true;
};

const SERVICES: readonly Service[] = [
  {
    to: "/reserve",
    title: "Reservations",
    body: "A table in Somerset for two, or for the whole family. Up to 9 guests are confirmed straight away.",
    cta: "Reserve a table",
    photo: PHOTOS.platterBasic,
  },
  {
    to: "/catering",
    title: "Catering",
    body: "Build your own menu for an office lunch, a kenduri or a big day, and send us your request.",
    cta: "Plan your event",
    photo: PHOTOS.sambalUdang,
  },
  {
    to: "/ramadan-tingkat",
    title: "Ramadan Tingkat",
    body: "Seasonal iftar tingkat delivered to your door during Ramadan.",
    cta: "See Tingkat packages",
    photo: PHOTOS.rendang,
  },
  {
    to: "/mini-buffet",
    title: "Mini Buffet",
    body: MINI_BUFFET_BLURB,
    cta: "Find out more",
    photo: PHOTOS.lontongKering,
  },
  {
    to: "/order-food",
    title: "Delivery & Takeaway",
    body: "Order PU3 favourites for delivery or self-collection.",
    cta: "Order now",
    photo: PHOTOS.bentoExecutive,
    gated: true,
  },
];

/** What comes on the Royal platter in the photo, as listed on PU3's own menu. */
const ON_THE_TRAY: readonly [name: string, what: string][] = [
  ["Nasi putih", "steamed rice, in the middle of it all"],
  ["Ayam lemak cili padi", "chicken in bird's eye chilli and coconut gravy"],
  ["Daging rendang", "beef rendang"],
  ["Udang belado hijau", "prawns in green chilli"],
  ["Sambal goreng tahu tempe", "spiced tofu, tempe and vegetables"],
  ["Terong belado", "aubergine in chilli"],
  ["Paru goreng rempah", "spiced fried beef lung"],
  ["Begedil", "potato patties"],
  ["Ikan kering", "crisp dried fish"],
  ["Sambal kacang & ikan bilis", "peanuts and anchovies"],
  ["Urap", "winged bean salad with spiced coconut"],
  ["Serunding", "toasted spiced coconut"],
  ["Sambal belacan", "chilli and shrimp paste"],
];

const DISHES: readonly { name: string; what: string; photo: FoodPhoto }[] = [
  { name: "Ayam lemak", what: "Chicken in bird's eye chilli gravy", photo: PHOTOS.ayamLemak },
  { name: "Sop ekor", what: "Oxtail soup", photo: PHOTOS.sopEkor },
  { name: "Tahu telur", what: "Tofu and egg, peanuts, sweet soy", photo: PHOTOS.tahuTelur },
  { name: "Nasi rawon", what: "Rice with rawon gravy and sambal", photo: PHOTOS.nasiRawon },
  { name: "Kueh lopis", what: "Glutinous rice, gula Melaka", photo: PHOTOS.kuehLopis },
];

const rise =
  "animate-in fade-in slide-in-from-bottom-4 duration-700 fill-mode-both motion-reduce:animate-none";

function Home() {
  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main>
        <section className="relative isolate overflow-hidden bg-night text-night-foreground">
          <img
            src={PHOTOS.platterRoyal.src}
            alt={PHOTOS.platterRoyal.alt}
            width={PHOTOS.platterRoyal.width}
            height={PHOTOS.platterRoyal.height}
            fetchPriority="high"
            className="h-72 w-full object-cover object-[55%_50%] sm:h-96 lg:absolute lg:inset-y-0 lg:right-0 lg:-z-10 lg:h-full lg:w-[72%]"
          />
          <div
            className="absolute inset-0 -z-10 hidden bg-linear-to-r from-night from-30% via-night/75 via-48% to-transparent to-72% lg:block"
            aria-hidden="true"
          />
          <div className="mx-auto max-w-6xl px-4 pt-8 pb-12 sm:px-6 lg:flex lg:min-h-[38rem] lg:flex-col lg:justify-center lg:py-20">
            <div className={cn("max-w-xl", rise)}>
              <h1 className="font-sans text-base font-semibold tracking-normal text-brass">
                PU3 Restaurant
              </h1>
              <p className="mt-3 font-display text-[2.6rem] leading-none font-medium tracking-tight text-balance sm:text-6xl lg:text-7xl">
                Nasi ambeng, made for sharing.
              </p>
              <p className="mt-5 max-w-md text-lg leading-relaxed text-night-muted">
                Malay favourites for dine-in, delivery, group orders and events, from our kitchen in
                Somerset.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg" variant="brass">
                  <Link to="/reserve">Reserve a Table</Link>
                </Button>
                {DELIVERY_ORDERING_LIVE ? (
                  <Button asChild size="lg" variant="night">
                    <Link to="/order-food">Order Delivery / Takeaway</Link>
                  </Button>
                ) : (
                  <Button asChild size="lg" variant="night">
                    <Link to="/catering">Plan Catering</Link>
                  </Button>
                )}
              </div>
              {!DELIVERY_ORDERING_LIVE && (
                <p className="mt-4 text-sm text-night-muted">
                  Delivery &amp; Takeaway: {DELIVERY_COMING_SOON.toLowerCase()}.
                </p>
              )}
            </div>
          </div>
        </section>

        <section aria-label="At a glance" className="border-b border-border bg-card">
          <ul className="mx-auto grid max-w-6xl gap-x-8 gap-y-3 px-4 py-5 text-sm font-medium sm:grid-cols-3 sm:px-6">
            <li className="flex items-center gap-2.5">
              <Clock className="size-4 shrink-0 text-primary" aria-hidden="true" />
              {HOURS.open}. {HOURS.lastOrder}.
            </li>
            <li className="flex items-center gap-2.5 sm:justify-center">
              <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
              111 Somerset, level 2
            </li>
            <li className="sm:text-right">Malay cuisine, 100% Muslim-owned</li>
          </ul>
        </section>

        <section
          aria-labelledby="tray"
          className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-14 sm:px-6 md:grid-cols-2 md:gap-14 md:py-24"
        >
          <img
            src={PHOTOS.platterRoyalCutout.src}
            alt={PHOTOS.platterRoyalCutout.alt}
            width={PHOTOS.platterRoyalCutout.width}
            height={PHOTOS.platterRoyalCutout.height}
            loading="lazy"
            decoding="async"
            className="mx-auto w-full max-w-md rounded-xl md:max-w-none"
          />
          <div>
            <h2 id="tray" className="text-4xl leading-[1.05] font-medium sm:text-5xl">
              Thirteen things on one tray
            </h2>
            <p className="mt-4 max-w-md text-muted-foreground">
              Nasi ambeng is Javanese festive food: one platter, set down in the middle, everyone
              eating from the same dish. This is our Royal.
            </p>
            <ul className="mt-6 divide-y divide-border border-y border-border">
              {ON_THE_TRAY.map(([name, what]) => (
                <li
                  key={name}
                  className="grid gap-x-4 py-2 text-sm sm:grid-cols-[12.5rem_minmax(0,1fr)]"
                >
                  <span className="font-semibold">{name}</span>
                  <span className="text-muted-foreground">{what}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">
              No beef? Ask for sambal sotong and sambal telur instead of the rendang and paru.
            </p>
          </div>
        </section>

        <section aria-labelledby="dishes" className="bg-night text-night-foreground">
          <div className="mx-auto max-w-6xl py-14 sm:px-6 md:py-20">
            <h2 id="dishes" className="px-4 text-4xl font-medium sm:px-0 sm:text-5xl">
              From the kitchen
            </h2>
            <ul className="mt-8 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:px-0 lg:grid lg:grid-cols-5 lg:overflow-visible">
              {DISHES.map((d) => (
                <li
                  key={d.name}
                  className="relative w-60 shrink-0 snap-start overflow-hidden rounded-xl lg:w-auto"
                >
                  <img
                    src={d.photo.src}
                    alt={d.photo.alt}
                    width={d.photo.width}
                    height={d.photo.height}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[2/3] w-full object-cover"
                  />
                  <div className="absolute inset-x-0 top-0 bg-linear-to-b from-night via-night/80 to-transparent p-4 pb-12">
                    <h3 className="text-xl font-medium">{d.name}</h3>
                    <p className="mt-0.5 text-sm text-night-muted">{d.what}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="services"
          className="mx-auto max-w-6xl px-4 py-14 sm:px-6 md:py-24"
        >
          <h2 id="services" className="text-4xl font-medium sm:text-5xl">
            How can we help?
          </h2>
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-6">
            {SERVICES.map((s, i) => (
              <ServiceCard key={s.to} service={s} large={i < 2} />
            ))}
          </ul>
        </section>

        <section aria-labelledby="manage" className="border-y border-border bg-secondary/60">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-center">
            <h2 id="manage" className="text-2xl font-medium">
              Manage an existing booking or order
            </h2>
            <ul className="grid gap-3 sm:grid-cols-3">
              {MANAGE_LINKS.map((m) => (
                <li key={m.to}>
                  <Link
                    to={m.to}
                    className="flex h-full min-h-14 items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm font-semibold transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  >
                    {m.label}
                    <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="visit"
          className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-14 sm:px-6 md:grid-cols-2 md:gap-14 md:py-24"
        >
          <div>
            <h2 id="visit" className="text-4xl font-medium sm:text-5xl">
              Find us
            </h2>
            <ul className="mt-6 space-y-4 text-lg">
              <li className="flex items-start gap-3">
                <MapPin className="mt-1 size-5 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  {CONTACT.address}
                  <a
                    href={CONTACT.maps}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block text-base font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    Open in Google Maps
                  </a>
                </span>
              </li>
              <li className="flex items-start gap-3">
                <Clock className="mt-1 size-5 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  {HOURS.open}
                  <span className="block text-base text-muted-foreground">{HOURS.lastOrder}</span>
                </span>
              </li>
              <li className="flex items-start gap-3">
                <Phone className="mt-1 size-5 shrink-0 text-primary" aria-hidden="true" />
                <span>Phone / WhatsApp: {CONTACT.phoneDisplay}</span>
              </li>
            </ul>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <WhatsAppLink>WhatsApp us</WhatsAppLink>
              </Button>
              <Button asChild size="lg" variant="outline">
                <PhoneLink>Call {CONTACT.phoneDisplay}</PhoneLink>
              </Button>
            </div>
          </div>
          <img
            src={PHOTOS.tehTarik.src}
            alt={PHOTOS.tehTarik.alt}
            width={PHOTOS.tehTarik.width}
            height={PHOTOS.tehTarik.height}
            loading="lazy"
            decoding="async"
            className="aspect-[4/3] w-full rounded-xl object-cover object-[50%_70%]"
          />
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function ServiceCard({ service: s, large }: { service: Service; large: boolean }) {
  const span = large ? "lg:col-span-3" : "lg:col-span-2";
  const card = "group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card";
  const image = (
    <div className={cn("overflow-hidden bg-night", large ? "aspect-[16/9]" : "aspect-[4/3]")}>
      <img
        src={s.photo.src}
        alt=""
        width={s.photo.width}
        height={s.photo.height}
        loading="lazy"
        decoding="async"
        className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none"
      />
    </div>
  );

  if (s.gated && !DELIVERY_ORDERING_LIVE) {
    return (
      <li id="delivery" className={cn("scroll-mt-6", span)}>
        <div className={card}>
          {image}
          <div className="flex flex-1 flex-col p-5">
            <h3 className="text-2xl font-medium">{s.title}</h3>
            <p className="mt-1.5 text-muted-foreground">{s.body}</p>
            <p className="mt-3 w-fit rounded-sm bg-brass/30 px-2 py-0.5 text-xs font-semibold text-brass-foreground">
              {DELIVERY_COMING_SOON}
            </p>
            <WhatsAppLink className="mt-auto pt-4 font-semibold text-primary underline-offset-4 hover:underline">
              WhatsApp {CONTACT.phoneDisplay} to ask about an order
            </WhatsAppLink>
          </div>
        </div>
      </li>
    );
  }
  return (
    <li className={span}>
      <Link
        to={s.to}
        className={cn(
          card,
          "transition-[border-color,box-shadow] hover:border-primary/50 hover:shadow-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden",
        )}
      >
        {image}
        <div className="flex flex-1 flex-col p-5">
          <h3 className="text-2xl font-medium">{s.title}</h3>
          <p className="mt-1.5 text-muted-foreground">{s.body}</p>
          <span className="mt-auto inline-flex items-center gap-1.5 pt-4 font-semibold text-primary">
            {s.cta}
            <ArrowRight
              className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transform-none"
              aria-hidden="true"
            />
          </span>
        </div>
      </Link>
    </li>
  );
}
