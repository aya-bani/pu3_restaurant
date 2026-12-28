import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { z } from "zod";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { CATERING_TODOS_KEY } from "@/components/admin/catering-todos";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatSgPhone } from "@/lib/account";
import {
  PRIORITY_LABELS,
  STAFF_PAYMENT_LABELS,
  STAFF_STATUS_LABELS,
  formatCents,
} from "@/lib/catering";
import { formatDateShort, formatTime12 } from "@/lib/reservations";
import { getCateringList, getCateringTodos } from "@/lib/staff-catering.functions";
import {
  CATERING_VIEWS,
  CATERING_VIEW_IDS,
  balanceState,
  isOverpaid,
  invoiceIssue,
  type CateringView,
  type StaffCateringOrder,
} from "@/lib/staff-catering";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  view: z.enum(CATERING_VIEW_IDS).optional().catch(undefined),
  q: z.string().max(80).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/admin/catering/")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Catering — PU3 Operations System" },
      { name: "description", content: "Catering requests for PU3 Restaurant staff." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CateringPage,
});

const EMPTY: Record<CateringView, string> = {
  new: "No new catering requests to review.",
  urgent: "No urgent or capacity-check requests.",
  corporate: "No corporate requests waiting for review.",
  awaiting: "Nothing is waiting for the customer.",
  deposit: "No approved requests are waiting for a deposit.",
  upcoming: "No upcoming confirmed events.",
  balances: "No balances or payments need attention.",
  invoices: "No invoice issues.",
  closed: "No completed, declined or cancelled requests.",
  all: "No catering requests yet.",
};

function Tag({ tone, children }: { tone: "warn" | "alert" | "info"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[11px] font-semibold",
        tone === "alert" && "bg-destructive/10 text-destructive",
        tone === "warn" && "bg-brass/25 text-brass-foreground",
        tone === "info" && "bg-secondary text-secondary-foreground",
      )}
    >
      {children}
    </span>
  );
}

function Tags({
  o,
  overlaps,
  today,
}: {
  o: StaffCateringOrder;
  overlaps: string[] | undefined;
  today: string;
}) {
  const bal = balanceState(o, today);
  const inv = invoiceIssue(o);
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {o.priority !== "STANDARD" && (
        <Tag tone={o.priority === "URGENT" ? "alert" : "warn"}>{PRIORITY_LABELS[o.priority]}</Tag>
      )}
      {o.corporate && <Tag tone="info">Corporate</Tag>}
      {o.logisticsAttention && <Tag tone="warn">Access check</Tag>}
      {overlaps && overlaps.length > 0 && (
        <span title={`Overlaps with ${overlaps.join(", ")}`}>
          <Tag tone="warn">Overlap</Tag>
        </span>
      )}
      {o.paymentAttention && <Tag tone="alert">Payment attention</Tag>}
      {isOverpaid(o) && <Tag tone="alert">Overpaid</Tag>}
      {bal === "OVERDUE" && <Tag tone="alert">Balance overdue</Tag>}
      {bal === "SOON" && <Tag tone="warn">Balance due soon</Tag>}
      {inv && <Tag tone="warn">Invoice</Tag>}
    </span>
  );
}

function CateringPage() {
  const { view = "new", q } = Route.useSearch();
  const navigate = useNavigate();
  const load = useServerFn(getCateringList);
  const loadCounts = useServerFn(getCateringTodos);
  const [term, setTerm] = useState(q ?? "");
  const query = useQuery({
    queryKey: ["admin-catering", view, q ?? ""],
    queryFn: () => load({ data: q ? { view, q } : { view } }),
    refetchInterval: 30_000,
  });
  const counts = useQuery({
    queryKey: CATERING_TODOS_KEY,
    queryFn: () => loadCounts(),
    refetchInterval: 30_000,
  });
  const data = query.data;
  const c = counts.data?.allowed ? counts.data : null;
  const badge: Partial<Record<CateringView, number>> = c
    ? {
        new: c.fresh,
        urgent: c.urgent,
        corporate: c.corporate,
        deposit: c.awaitingDeposit,
        balances: c.paymentAttention + c.overdue + c.overpaid,
        invoices: c.invoiceIssues,
      }
    : {};

  if (data && !data.allowed) return <NoPermission what="catering" />;

  return (
    <div>
      <PageHeading
        title="Catering"
        description={
          data?.allowed && !data.canManage
            ? "You can view catering requests. Approving, pricing and payments need “Manage catering”."
            : "Urgent, corporate and new requests come first."
        }
      />
      <form
        role="search"
        className="mb-4 flex max-w-xl gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void navigate({
            to: "/admin/catering",
            search: { view, ...(term.trim() ? { q: term.trim() } : {}) },
          });
        }}
      >
        <Input
          aria-label="Search catering requests"
          className="h-10"
          placeholder="Reference, name, company or mobile"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <Button type="submit" variant="outline" className="h-10">
          Search
        </Button>
        {q && (
          <Button
            type="button"
            variant="ghost"
            className="h-10"
            onClick={() => {
              setTerm("");
              void navigate({ to: "/admin/catering", search: { view } });
            }}
          >
            Clear
          </Button>
        )}
      </form>
      <nav aria-label="Catering views" className="-mx-4 mb-4 overflow-x-auto px-4">
        <ul className="flex gap-1.5">
          {CATERING_VIEWS.map((v) => (
            <li key={v.id} className="shrink-0">
              <Link
                to="/admin/catering"
                search={{ view: v.id, ...(q ? { q } : {}) }}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-9 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                  view === v.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground",
                )}
                aria-current={view === v.id ? "page" : undefined}
              >
                {v.label}
                {badge[v.id] ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs font-bold",
                      view === v.id
                        ? "bg-brass text-brass-foreground"
                        : "bg-brass/30 text-brass-foreground",
                    )}
                  >
                    {badge[v.id]}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {query.isPending && <p className="text-muted-foreground">Loading catering requests…</p>}
      {query.isError && !data && (
        <div>
          <p className="text-destructive">Catering requests didn't load.</p>
          <Button className="mt-3" onClick={() => query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data?.allowed && data.orders.length === 0 && (
        <p className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          {q ? "No requests match that search." : EMPTY[view]}
        </p>
      )}
      {data?.allowed && data.orders.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="border-b border-border bg-muted/70 text-left text-xs text-muted-foreground [&_th]:py-3 [&_th]:font-semibold">
              <tr>
                <th className="p-3">Reference</th>
                <th className="p-3">Event</th>
                <th className="p-3">Package</th>
                <th className="p-3">Contact</th>
                <th className="p-3">Status</th>
                <th className="p-3">Payment</th>
                <th className="p-3 text-right">Total incl. GST</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.orders.map((o) => (
                <tr key={o.id} className="align-top hover:bg-accent/40">
                  <td className="p-3">
                    <Link
                      to="/admin/catering/$cateringId"
                      params={{ cateringId: o.id }}
                      className="font-mono font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline"
                    >
                      {o.reference}
                    </Link>
                    <Tags o={o} overlaps={data.overlaps[o.id]} today={data.today} />
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    <span className="block font-medium">{formatDateShort(o.eventDate)}</span>
                    <span className="block text-xs text-muted-foreground">
                      Serve {formatTime12(o.serveTime)}
                    </span>
                  </td>
                  <td className="p-3">
                    <span className="block">{o.packageName}</span>
                    <span className="block text-xs text-muted-foreground">{o.pax} pax</span>
                  </td>
                  <td className="p-3">
                    <span className="block font-medium">{o.companyName ?? o.contactName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {o.companyName ? `${o.contactName} · ` : ""}
                      {formatSgPhone(o.contactMobile)}
                    </span>
                  </td>
                  <td className="p-3">{STAFF_STATUS_LABELS[o.status]}</td>
                  <td className="p-3">{STAFF_PAYMENT_LABELS[o.paymentStatus]}</td>
                  <td className="p-3 text-right tabular-nums">{formatCents(o.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
