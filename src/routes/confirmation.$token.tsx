import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound, type ErrorComponentProps } from "@tanstack/react-router";
import { CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { getOrderConfirmation } from "@/lib/orders.functions";
import { PROGRAMME, formatSGD } from "@/lib/tingkat";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const confirmationQuery = (token: string) =>
  queryOptions({
    queryKey: ["order-confirmation", token],
    queryFn: async () => {
      const order = await getOrderConfirmation({ data: { token } });
      if (!order) throw notFound();
      return order;
    },
  });

export const Route = createFileRoute("/confirmation/$token")({
  loader: ({ context, params }) => {
    if (!UUID.test(params.token)) throw notFound();
    return context.queryClient.ensureQueryData(confirmationQuery(params.token));
  },
  head: () => ({
    meta: [
      { title: "Order received — PU3 Restaurant" },
      { name: "description", content: "Your Ramadan Tingkat 2027 order with PU3 Restaurant." },
      { property: "og:title", content: "Order received — PU3 Restaurant" },
      {
        property: "og:description",
        content: "Your Ramadan Tingkat 2027 order with PU3 Restaurant.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ConfirmationPage,
  notFoundComponent: OrderNotFound,
  errorComponent: OrderError,
});

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-10 sm:px-6 sm:py-14">{children}</main>
      <SiteFooter />
    </div>
  );
}

function OrderNotFound() {
  return (
    <Shell>
      <h1 className="text-3xl font-semibold">We couldn't find that order</h1>
      <p className="mt-2 text-muted-foreground">
        Check the link you were given, or place a new order.
      </p>
      <Button asChild className="mt-6 h-12">
        <Link to="/order">Order your tingkat</Link>
      </Button>
    </Shell>
  );
}

function OrderError({ reset }: ErrorComponentProps) {
  return (
    <Shell>
      <h1 className="text-3xl font-semibold">This order didn't load</h1>
      <p className="mt-2 text-muted-foreground">Please try again in a moment.</p>
      <Button className="mt-6 h-12" onClick={() => reset()}>
        Try again
      </Button>
    </Shell>
  );
}

function ConfirmationPage() {
  const { token } = Route.useParams();
  const { data: order } = useSuspenseQuery(confirmationQuery(token));

  return (
    <Shell>
      <CircleCheck className="size-12 text-primary" aria-hidden="true" />
      <h1 className="mt-4 text-3xl font-semibold sm:text-4xl">Order received</h1>
      <p className="mt-2 text-muted-foreground">
        Thank you, {order.fullName}. Keep your order number — you'll need it if you contact us.
      </p>

      <div className="mt-6 rounded-xl bg-primary p-5 text-primary-foreground">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-foreground/75">
          Order number
        </p>
        <p
          className="mt-1 font-display text-4xl font-semibold tracking-tight"
          data-testid="order-number"
        >
          {order.orderNumber}
        </p>
        <p className="mt-3 inline-flex rounded-full bg-brass px-3 py-1 text-xs font-bold tracking-wide text-brass-foreground">
          {order.status}
        </p>
      </div>

      <dl className="mt-6 divide-y divide-border rounded-xl border border-border bg-card">
        <Row label="Package">
          {PROGRAMME.name}, {order.pax} pax
          <span className="block text-sm text-muted-foreground">
            {PROGRAMME.deliveryDays} delivery days · {PROGRAMME.dates} · {PROGRAMME.days}
          </span>
        </Row>
        <Row label="Total">{formatSGD(order.priceCents)} nett</Row>
        <Row label="Contact">
          {order.phone}
          <span className="block text-sm text-muted-foreground">{order.email}</span>
        </Row>
        <Row label="Deliver to">
          {order.address}
          {order.unitNumber && `, ${order.unitNumber}`}
          <span className="block text-sm text-muted-foreground">Singapore {order.postalCode}</span>
        </Row>
        {order.instructions && <Row label="Instructions">{order.instructions}</Row>}
      </dl>

      <p className="mt-6 text-sm text-muted-foreground">
        No payment has been taken. Our team will contact you about payment to confirm your order.
        Need to change something?{" "}
        <Link
          to="/change-request"
          className="font-semibold text-primary underline underline-offset-4"
        >
          Send a change request
        </Link>
        .
      </p>
    </Shell>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 p-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
        {label}
      </dt>
      <dd className="min-w-0 break-words font-medium">{children}</dd>
    </div>
  );
}
