import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import type { ReactNode } from "react";

import { AddressBook, MY_ACCOUNT_KEY } from "@/components/account/address-book";
import { PreferencesPanel } from "@/components/account/preferences-panel";
import { MyCatering } from "@/components/catering/my-catering";
import { MyFoodOrders } from "@/components/food/my-food-orders";
import { MyMiniBuffet } from "@/components/mini-buffet/my-mini-buffet";
import { MyReservations } from "@/components/reservations/my-reservations";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatSgPhone } from "@/lib/account";
import { getMyAccount } from "@/lib/account.functions";

export const Route = createFileRoute("/_customer/account")({
  head: () => ({
    meta: [
      { title: "My account — PU3 Restaurant" },
      { name: "description", content: "Your PU3 Restaurant account." },
      { property: "og:title", content: "My account — PU3 Restaurant" },
      { property: "og:description", content: "Your PU3 Restaurant account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const load = useServerFn(getMyAccount);
  const query = useQuery({ queryKey: MY_ACCOUNT_KEY, queryFn: () => load() });
  const data = query.data;

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/sign-in", replace: true });
  };

  // Signed in but not yet connected to a PU3 customer record: finish on the sign-in page.
  if (data && !data.linked) return <Navigate to="/sign-in" replace />;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader
        action={
          <Button variant="outline" size="sm" onClick={signOut}>
            Sign out
          </Button>
        }
      />
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-10 px-4 py-8 sm:px-6 sm:py-12">
        {query.isPending && <p className="text-muted-foreground">Loading your account…</p>}
        {query.isError && !data && (
          <div>
            <p className="text-destructive">We couldn't load your account.</p>
            <Button className="mt-3" onClick={() => query.refetch()}>
              Try again
            </Button>
          </div>
        )}
        {data?.linked && (
          <>
            <div>
              <h1 className="text-3xl font-semibold sm:text-4xl">My account</h1>
              <p className="mt-1 text-sm text-muted-foreground">Hello, {data.customer.fullName}.</p>
            </div>

            <section aria-labelledby="details-heading">
              <h2 id="details-heading" className="text-xl font-semibold">
                Your details
              </h2>
              <dl className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
                <Row label="Name">{data.customer.fullName}</Row>
                <Row label="Email">{data.customer.email}</Row>
                <Row label="Mobile">{formatSgPhone(data.customer.phone)}</Row>
              </dl>
              <p className="mt-2 text-xs text-muted-foreground">
                Need to change your name or mobile number? Contact PU3 Restaurant and we'll update
                it for you.
              </p>
            </section>

            <MyFoodOrders />

            <MyReservations />

            <MyCatering />

            <MyMiniBuffet />

            <AddressBook addresses={data.addresses} />

            <PreferencesPanel saved={data.preferences} />

            <section className="flex flex-wrap items-center gap-3 border-t border-border pt-6">
              <Button variant="outline" onClick={signOut}>
                Sign out
              </Button>
              <Link
                to="/order"
                className="text-sm text-muted-foreground underline-offset-4 hover:underline"
              >
                Order Ramadan Tingkat
              </Link>
            </section>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 p-4 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}
