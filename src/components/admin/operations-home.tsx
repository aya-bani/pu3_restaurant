import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChefHat,
  Salad,
  ClipboardList,
  ExternalLink,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react";

import { getAdminDashboard } from "@/lib/admin.functions";
import {
  attentionItems,
  isAllCaughtUp,
  tingkatQueueItems,
  tingkatSnapshot,
  type ModuleQueue,
  type QueueItem,
  type QueueLink,
} from "@/lib/operations";
import type { StaffAccess } from "@/lib/permissions";
import { DELIVERY_ORDERING_LIVE, MINI_BUFFET_ORDERING_LIVE } from "@/lib/public-site";
import type { CustomerPage } from "@/lib/staff-links";
import { cn } from "@/lib/utils";
import { useCateringQueue } from "./catering-todos";
import { useMiniBuffetQueue } from "./mini-buffet-todos";
import { useOrderQueue } from "./order-todos";
import { useReservationQueue } from "./reservation-todos";
import { useStaffContext } from "./staff-context";
import { DASHBOARD_KEY } from "./tingkat-dashboard";

const MODULE_ICONS: Record<ModuleQueue["id"], LucideIcon> = {
  reservations: CalendarDays,
  orders: ShoppingBag,
  miniBuffet: Salad,
  catering: ChefHat,
  tingkat: ClipboardList,
};

/**
 * Tingkat's summary for Operations Home, admins only (the Tingkat tables open to admins
 * alone; the server function checks the role again). It reuses the Tingkat dashboard's
 * existing data load: no new Tingkat queries or backend changes.
 */
function useTingkatQueue(access: StaffAccess | undefined): ModuleQueue | null {
  const allowed = access?.isAdmin === true;
  const load = useServerFn(getAdminDashboard);
  const query = useQuery({
    queryKey: DASHBOARD_KEY,
    queryFn: () => load(),
    enabled: allowed,
    refetchInterval: 30_000,
  });
  if (!allowed) return null;
  const base = {
    id: "tingkat",
    title: "Ramadan Tingkat",
    open: { label: "Open Tingkat Orders", link: { to: "/admin/tingkat" } },
  } as const;
  const data = query.data;
  if (data?.isAdmin) {
    return {
      ...base,
      status: "ready",
      items: tingkatQueueItems(tingkatSnapshot(data.orders, data.changeRequests)),
    };
  }
  return { ...base, status: query.isPending ? "loading" : "error", items: [] };
}

/** PU3 Operations Home: what needs a person right now, module by module. */
export function OperationsHome() {
  const staff = useStaffContext();
  const access = staff.data?.access;
  // Add each new operational module's queue hook here (Mini Buffet, Catering, Drivers,
  // Invoicing) once that module exists.
  const reservations = useReservationQueue(access);
  const orders = useOrderQueue(access);
  const miniBuffet = useMiniBuffetQueue(access);
  const catering = useCateringQueue(access);
  const tingkat = useTingkatQueue(access);
  const modules = [reservations, orders, miniBuffet, catering, tingkat].filter(
    (m): m is ModuleQueue => m !== null,
  );

  const waiting = attentionItems(modules);
  const caughtUp = isAllCaughtUp(modules);
  const loading = modules.some((m) => m.status === "loading");

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-3xl font-medium sm:text-4xl">PU3 Operations Home</h1>
          <p className="mt-1.5 text-muted-foreground">What needs attention right now?</p>
        </div>
        <p className="font-display text-xl font-medium text-primary">{todayInSingapore()}</p>
      </header>

      <section aria-labelledby="attention-heading">
        <h2 id="attention-heading" className="sr-only">
          Needs attention
        </h2>
        {modules.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
            No operational queues are assigned to you. Use the menu to open the sections you have
            access to.
          </p>
        ) : caughtUp ? (
          <div
            role="status"
            className="flex items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-6"
          >
            <CheckCircle2 className="size-8 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-lg font-semibold">You're all caught up</p>
              <p className="text-sm text-muted-foreground">
                Nothing is waiting for a person right now. This page refreshes on its own.
              </p>
            </div>
          </div>
        ) : (
          <>
            {waiting.length > 0 && (
              <ul
                aria-label="Needs attention"
                className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3"
              >
                {waiting.map((item) => (
                  <li key={item.id}>
                    <AttentionCard item={item} module={item.module} />
                  </li>
                ))}
              </ul>
            )}
            {loading && <p className="mt-3 text-sm text-muted-foreground">Checking queues…</p>}
            {modules
              .filter((m) => m.status === "error")
              .map((m) => (
                <p key={m.id} role="alert" className="mt-3 text-sm text-destructive">
                  {m.title} queues couldn't be loaded. They'll retry shortly.
                </p>
              ))}
          </>
        )}
      </section>

      {modules.length > 0 && (
        <section aria-labelledby="modules-heading">
          <h2 id="modules-heading" className="mb-4 text-2xl font-medium">
            Every queue
          </h2>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {modules.map((m) => (
              <ModulePanel key={m.id} module={m} />
            ))}
          </div>
        </section>
      )}

      <CustomerSitePanel />
    </div>
  );
}

function todayInSingapore() {
  return new Intl.DateTimeFormat("en-SG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Singapore",
  }).format(new Date());
}

/** What customers can do on the public site right now, from the same switches the site uses. */
const CUSTOMER_PAGES: readonly { to: CustomerPage; label: string; live: boolean; state: string }[] =
  [
    { to: "/reserve", label: "Table reservations", live: true, state: "Taking bookings" },
    {
      to: "/order-food",
      label: "Delivery and takeaway page",
      live: DELIVERY_ORDERING_LIVE,
      state: DELIVERY_ORDERING_LIVE ? "Taking orders" : "Marked coming soon",
    },
    {
      to: "/mini-buffet",
      label: "Mini Buffet page",
      live: MINI_BUFFET_ORDERING_LIVE,
      state: MINI_BUFFET_ORDERING_LIVE ? "Taking orders" : "Marked coming soon",
    },
    { to: "/catering", label: "Catering requests", live: true, state: "Taking requests" },
    { to: "/ramadan-tingkat", label: "Ramadan Tingkat page", live: true, state: "Taking orders" },
  ];

function CustomerSitePanel() {
  return (
    <section aria-labelledby="customer-site-heading">
      <h2 id="customer-site-heading" className="text-2xl font-medium">
        What customers see
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Open any public page in a new tab. A bar at the top brings you back here.
      </p>
      <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
        {CUSTOMER_PAGES.map((p) => (
          <li key={p.to}>
            <Link
              to={p.to}
              target="_blank"
              className="flex items-center gap-3 px-5 py-3.5 text-sm transition-colors hover:bg-accent/50"
            >
              <span className="min-w-0 flex-1 font-semibold">{p.label}</span>
              <span className="flex items-center gap-2 text-muted-foreground">
                <span
                  className={cn("size-2 rounded-full", p.live ? "bg-primary" : "bg-brass")}
                  aria-hidden="true"
                />
                {p.state}
              </span>
              <ExternalLink className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function QueueAnchor({
  link,
  className,
  children,
  label,
}: {
  link: QueueLink;
  className: string;
  children: React.ReactNode;
  label?: string;
}) {
  if (link.to === "/admin/reservations") {
    return (
      <Link to={link.to} search={link.search} className={className} aria-label={label}>
        {children}
      </Link>
    );
  }
  if (link.to === "/admin/catering") {
    return (
      <Link to={link.to} search={link.search} className={className} aria-label={label}>
        {children}
      </Link>
    );
  }
  if (link.to === "/admin/orders") {
    return (
      <Link to={link.to} search={link.search} className={className} aria-label={label}>
        {children}
      </Link>
    );
  }
  if (link.to === "/admin/mini-buffet") {
    return (
      <Link to={link.to} search={link.search} className={className} aria-label={label}>
        {children}
      </Link>
    );
  }
  return (
    <Link to={link.to} className={className} aria-label={label}>
      {children}
    </Link>
  );
}

function AttentionCard({ item, module }: { item: QueueItem; module: string }) {
  return (
    <QueueAnchor
      link={item.link}
      label={`${item.label}: ${item.count} waiting`}
      className="group flex h-full items-center gap-4 rounded-xl border border-brass bg-brass/10 p-4 transition-colors hover:bg-brass/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
    >
      <span className="min-w-14 rounded-lg bg-brass px-2 py-2 text-center font-display text-3xl leading-none font-semibold tabular-nums text-brass-foreground">
        {item.count}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-muted-foreground">{module}</span>
        <span className="block font-semibold">{item.label}</span>
        <span className="block text-xs text-muted-foreground">{item.hint}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </QueueAnchor>
  );
}

function ModulePanel({ module: m }: { module: ModuleQueue }) {
  const Icon = MODULE_ICONS[m.id];
  return (
    <article
      aria-labelledby={`module-${m.id}`}
      className="flex flex-col rounded-xl border border-border bg-card p-5"
    >
      <header className="mb-3 flex items-center gap-2">
        <Icon className="size-5 text-primary" aria-hidden="true" />
        <h3 id={`module-${m.id}`} className="text-xl font-medium">
          {m.title}
        </h3>
      </header>
      {m.status === "loading" && <p className="text-sm text-muted-foreground">Loading…</p>}
      {m.status === "error" && (
        <p className="text-sm text-muted-foreground">Figures unavailable right now.</p>
      )}
      {m.status === "ready" && (
        <ul className="divide-y divide-border">
          {m.items.map((item) => (
            <li key={item.id}>
              <QueueAnchor
                link={item.link}
                label={`${item.label}: ${item.count}`}
                className="flex items-center gap-3 py-2 text-sm hover:text-primary"
              >
                <span className="min-w-0 flex-1">{item.label}</span>
                {item.detail && (
                  <span className="text-xs text-muted-foreground">{item.detail}</span>
                )}
                <span
                  className={cn(
                    "min-w-9 rounded-md px-2 py-0.5 text-center font-semibold tabular-nums",
                    item.kind === "action" && item.count > 0
                      ? "bg-brass text-brass-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {item.count}
                </span>
              </QueueAnchor>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto pt-3">
        <QueueAnchor
          link={m.open.link}
          className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline"
        >
          {m.open.label} <ArrowRight className="size-4" aria-hidden="true" />
        </QueueAnchor>
      </div>
    </article>
  );
}
