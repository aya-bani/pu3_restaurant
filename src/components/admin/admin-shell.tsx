import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  ChefHat,
  ClipboardList,
  ExternalLink,
  House,
  Salad,
  ScrollText,
  ShieldCheck,
  ShoppingBag,
  UtensilsCrossed,
  Users,
} from "lucide-react";
import { Fragment, useEffect, useRef, type ReactNode } from "react";

import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { hasAnyStaffAccess, visibleSections, type AdminSection } from "@/lib/permissions";
import { customerPageForAdminPath, rememberStaffDevice } from "@/lib/staff-links";
import { useStaffContext } from "./staff-context";

const ICONS: Record<AdminSection["to"], typeof Users> = {
  "/admin": House,
  "/admin/reservations": CalendarDays,
  "/admin/orders": ShoppingBag,
  "/admin/mini-buffet": Salad,
  "/admin/catering": ChefHat,
  "/admin/menu": UtensilsCrossed,
  "/admin/tingkat": ClipboardList,
  "/admin/customers": Users,
  "/admin/staff": ShieldCheck,
  "/admin/audit": ScrollText,
};

/** How the sections are grouped in the sidebar. The order itself comes from ADMIN_SECTIONS. */
const GROUPS: Record<AdminSection["to"], string> = {
  "/admin": "Today",
  "/admin/reservations": "Bookings and orders",
  "/admin/orders": "Bookings and orders",
  "/admin/mini-buffet": "Bookings and orders",
  "/admin/catering": "Bookings and orders",
  "/admin/menu": "Menu and season",
  "/admin/tingkat": "Menu and season",
  "/admin/customers": "People and records",
  "/admin/staff": "People and records",
  "/admin/audit": "People and records",
};

export function AdminShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useStaffContext();
  const data = query.data;
  const { pathname } = useLocation();

  // Lets the customer site offer staff the way back here (a shortcut, never a permission).
  const isStaff = data ? hasAnyStaffAccess(data.access) : null;
  useEffect(() => {
    if (isStaff !== null) rememberStaffDevice(isStaff);
  }, [isStaff]);

  // On phones the sections are one scrolling strip: keep the open one in view.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const link = nav?.querySelector<HTMLElement>('[data-status="active"]');
    if (nav && link) nav.scrollLeft = link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
  }, [pathname, isStaff]);

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    rememberStaffDevice(false);
    navigate({ to: "/auth", replace: true });
  };

  let body: ReactNode;
  let sections: AdminSection[] = [];
  if (query.isPending) {
    body = <p className="text-muted-foreground">Loading…</p>;
  } else if (!data) {
    body = (
      <div>
        <p className="text-destructive">The dashboard didn't load.</p>
        <Button className="mt-3" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  } else if (!hasAnyStaffAccess(data.access)) {
    body = (
      <div className="mx-auto max-w-md py-12 text-center">
        <h1 className="text-2xl font-semibold">No access yet</h1>
        <p className="mt-2 text-muted-foreground">
          {data.me.email ?? "This account"} is signed in but hasn't been given access to the
          dashboard. Ask a PU3 admin to add you.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild variant="outline">
            <Link to="/">Back to the ordering site</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/account">Go to my account</Link>
          </Button>
        </div>
      </div>
    );
  } else {
    sections = visibleSections(data.access);
    body = <Outlet />;
  }

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="relative isolate bg-sidebar text-sidebar-foreground lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="absolute inset-0 -z-10 bg-batik opacity-40" aria-hidden="true" />
        <div className="px-4 py-4 lg:px-5 lg:py-6">
          <Wordmark sub="Operations System" tone="night" />
        </div>
        {sections.length > 0 && (
          <nav
            ref={navRef}
            aria-label="Admin sections"
            className="[scrollbar-width:none] overflow-x-auto lg:[scrollbar-width:thin] lg:min-h-0 lg:flex-1 lg:overflow-x-hidden lg:overflow-y-auto"
          >
            <ul className="flex gap-1 px-4 pb-3 lg:flex-col lg:gap-0.5 lg:px-3">
              {sections.map((s, i) => {
                const Icon = ICONS[s.to];
                const group = GROUPS[s.to];
                const starts = i > 0 && group !== GROUPS[sections[i - 1]!.to];
                return (
                  <Fragment key={s.to}>
                    {starts && (
                      <li
                        aria-hidden="true"
                        className="hidden px-3 pt-5 pb-1.5 text-xs text-night-muted lg:block"
                      >
                        {group}
                      </li>
                    )}
                    <li className="shrink-0">
                      <Link
                        to={s.to}
                        activeOptions={{ exact: s.to === "/admin" }}
                        className="flex min-h-10 items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap text-night-muted transition-colors hover:bg-sidebar-accent hover:text-night-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-hidden focus-visible:ring-inset data-[status=active]:bg-brass data-[status=active]:font-semibold data-[status=active]:text-brass-foreground"
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        {s.label}
                      </Link>
                    </li>
                  </Fragment>
                );
              })}
            </ul>
          </nav>
        )}
        {data && sections.length > 0 && (
          <p className="hidden border-t border-sidebar-border px-5 py-4 text-xs text-night-muted lg:block">
            {data.access.isAdmin
              ? "Signed in as an admin."
              : "You see the sections your permissions allow."}
          </p>
        )}
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <Link
              to={customerPageForAdminPath(pathname)}
              target="_blank"
              className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              View customer page
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
            <div className="flex min-w-0 items-center gap-3">
              {data?.me.avatarUrl && (
                <img
                  src={data.me.avatarUrl}
                  alt=""
                  width={32}
                  height={32}
                  referrerPolicy="no-referrer"
                  className="size-8 rounded-full"
                />
              )}
              <span className="hidden max-w-48 truncate text-sm font-medium sm:block">
                {data?.me.name ?? data?.me.email ?? ""}
              </span>
              <Button variant="outline" size="sm" onClick={signOut}>
                Sign out
              </Button>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {body}
        </main>
      </div>
    </div>
  );
}

/** Shown when the server says the caller lacks the permission a page needs. */
export function NoPermission({ what }: { what: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
      <h1 className="text-xl font-semibold">You don't have access to {what}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Ask a PU3 admin if you need it.</p>
    </div>
  );
}

export function PageHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-3xl font-medium sm:text-4xl">{title}</h1>
      {description && <p className="mt-1.5 max-w-2xl text-muted-foreground">{description}</p>}
    </div>
  );
}
