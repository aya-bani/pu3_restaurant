import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatSgPhone } from "@/lib/account";
import { searchCustomerRecords } from "@/lib/staff.functions";

export const Route = createFileRoute("/_authenticated/admin/customers/")({
  validateSearch: (s: Record<string, unknown>): { q?: string } => {
    const q = typeof s["q"] === "string" ? s["q"].slice(0, 100) : "";
    return q ? { q } : {};
  },
  head: () => ({
    meta: [
      { title: "Customers — PU3 Operations System" },
      { name: "description", content: "Look up PU3 Restaurant customers." },
      { property: "og:title", content: "Customers — PU3 Operations System" },
      { property: "og:description", content: "Look up PU3 Restaurant customers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CustomersPage,
});

function CustomersPage() {
  const { q = "" } = Route.useSearch();
  const navigate = useNavigate({ from: "/admin/customers/" });
  const [text, setText] = useState(q);
  const search = useServerFn(searchCustomerRecords);

  useEffect(() => setText(q), [q]);

  const query = useQuery({
    queryKey: ["admin-customers", q],
    queryFn: () => search({ data: { query: q } }),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  if (data && !data.allowed) return <NoPermission what="customer records" />;

  return (
    <div>
      <PageHeading
        title="Customers"
        description="Search by name, email or mobile. Read-only: customers manage their own details."
      />
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const next = text.trim();
          navigate({ search: next ? { q: next } : {} });
        }}
      >
        <Input
          aria-label="Search customers"
          placeholder="e.g. Aisha, aisha@example.com or 9123 4567"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="max-w-md"
        />
        <Button type="submit">
          <Search className="size-4" aria-hidden="true" />
          Search
        </Button>
      </form>

      {query.isPending && <p className="mt-6 text-muted-foreground">Loading customers…</p>}
      {query.isError && !data && (
        <p className="mt-6 text-destructive">Customers didn't load. Please try again.</p>
      )}

      {data?.allowed && (
        <div className="mt-6">
          <p className="mb-2 text-xs text-muted-foreground">
            {q ? `Results for "${q}"` : "Most recent customers"} · {data.customers.length}
            {data.customers.length === 50 ? "+ (showing the first 50)" : ""}
          </p>
          {data.customers.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
              No customers match.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Customer
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Mobile
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Login
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Addresses
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.customers.map((c) => (
                    <tr key={c.id} className="align-top">
                      <td className="px-4 py-3">
                        <Link
                          to="/admin/customers/$customerId"
                          params={{ customerId: c.id }}
                          className="font-medium text-primary underline-offset-4 hover:underline"
                        >
                          {c.fullName}
                        </Link>
                        <p className="text-xs text-muted-foreground">{c.email}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatSgPhone(c.phone)}</td>
                      <td className="px-4 py-3">
                        {c.hasLogin ? (
                          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                            Linked
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Guest</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{c.addressCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
