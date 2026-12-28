import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { AddressCard } from "@/components/account/address-card";
import { NoPermission } from "@/components/admin/admin-shell";
import { formatSgPhone, sortAddresses } from "@/lib/account";
import { getCustomerRecord } from "@/lib/staff.functions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/_authenticated/admin/customers/$customerId")({
  head: () => ({
    meta: [
      { title: "Customer — PU3 Operations System" },
      { name: "description", content: "PU3 Restaurant customer record." },
      { property: "og:title", content: "Customer — PU3 Operations System" },
      { property: "og:description", content: "PU3 Restaurant customer record." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CustomerPage,
});

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("en-SG", { dateStyle: "medium", timeStyle: "short" });
}

function CustomerPage() {
  const { customerId } = Route.useParams();
  const load = useServerFn(getCustomerRecord);
  const valid = UUID.test(customerId);
  const query = useQuery({
    queryKey: ["admin-customer", customerId],
    queryFn: () => load({ data: { customerId } }),
    enabled: valid,
  });
  const data = query.data;

  const back = (
    <Link
      to="/admin/customers"
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Customers
    </Link>
  );

  if (data && !data.allowed) return <NoPermission what="customer records" />;
  if (!valid || (data?.allowed && !data.customer)) {
    return (
      <div>
        {back}
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
          This customer record isn't available.
        </p>
      </div>
    );
  }
  if (query.isPending) return <p className="text-muted-foreground">Loading customer…</p>;
  if (!data?.allowed || !data.customer) {
    return <p className="text-destructive">This customer didn't load. Please try again.</p>;
  }

  const c = data.customer;
  return (
    <div className="space-y-8">
      <div>
        {back}
        <h1 className="text-2xl font-semibold sm:text-3xl">{c.fullName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Customer since {formatDate(c.createdAt)}
        </p>
      </div>

      <section aria-labelledby="contact-heading">
        <h2 id="contact-heading" className="text-lg font-semibold">
          Contact
        </h2>
        <dl className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
          <Row label="Email">{c.email}</Row>
          <Row label="Mobile">{formatSgPhone(c.phone)}</Row>
          <Row label="Login">
            {c.login ? (
              <>
                Linked Google login{c.login.email ? ` (${c.login.email})` : ""} since{" "}
                {formatDate(c.login.linkedAt)}
              </>
            ) : (
              <span className="text-muted-foreground">No login — guest customer</span>
            )}
          </Row>
        </dl>
      </section>

      <section aria-labelledby="addresses-heading">
        <h2 id="addresses-heading" className="text-lg font-semibold">
          Saved addresses
        </h2>
        {c.addresses.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No saved addresses.</p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {sortAddresses(c.addresses).map((a) => (
              <li key={a.id}>
                <AddressCard address={a} className="h-full" />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="prefs-heading">
        <h2 id="prefs-heading" className="text-lg font-semibold">
          Marketing preferences
        </h2>
        <dl className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
          <Row label="Email">{c.preferences.emailMarketing ? "Opted in" : "Not opted in"}</Row>
          <Row label="WhatsApp/SMS">
            {c.preferences.whatsappMarketing ? "Opted in" : "Not opted in"}
          </Row>
          <Row label="Recorded">
            {c.preferences.updatedAt
              ? formatDate(c.preferences.updatedAt)
              : c.hasPreferenceRecord
                ? "Never opted in"
                : "No choice made yet (treated as not opted in)"}
          </Row>
        </dl>
      </section>

      <section aria-labelledby="orders-heading">
        <h2 id="orders-heading" className="text-lg font-semibold">
          Ramadan Tingkat orders
        </h2>
        {c.tingkatOrders === null ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Tingkat orders are visible to admins only.
          </p>
        ) : c.tingkatOrders.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No Tingkat orders.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card text-sm">
            {c.tingkatOrders.map((o) => (
              <li key={o.orderNumber} className="flex flex-wrap justify-between gap-2 p-3">
                <span className="font-bold">{o.orderNumber}</span>
                <span>{o.pax} pax</span>
                <span className="text-muted-foreground">{o.status}</span>
                <span className="text-muted-foreground">{formatDate(o.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 p-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}
