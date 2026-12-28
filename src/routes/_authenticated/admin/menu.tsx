import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { CatalogueEditor } from "@/components/admin/menu/catalogue-editor";
import { MENU_CATALOGUE_KEY } from "@/components/admin/menu/menu-dialogs";
import { MenuImport } from "@/components/admin/menu/menu-import";
import { Button } from "@/components/ui/button";
import { getMenuCatalogue } from "@/lib/menu-admin.functions";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  tab: z.enum(["catalogue", "import"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/admin/menu")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Menu & Catalogue — PU3 Operations System" },
      { name: "description", content: "PU3's Delivery and Takeaway menu, for management staff." },
      { property: "og:title", content: "Menu & Catalogue — PU3 Operations System" },
      {
        property: "og:description",
        content: "PU3's Delivery and Takeaway menu, for management staff.",
      },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MenuPage,
});

const TABS = [
  { id: "catalogue", label: "Catalogue" },
  { id: "import", label: "Bulk import" },
] as const;

function MenuPage() {
  const { tab = "catalogue" } = Route.useSearch();
  const load = useServerFn(getMenuCatalogue);
  const query = useQuery({ queryKey: MENU_CATALOGUE_KEY, queryFn: () => load() });
  const data = query.data;

  if (data && !data.allowed) return <NoPermission what="the menu" />;

  return (
    <div>
      <PageHeading
        title="Menu & Catalogue"
        description="The Delivery & Takeaway menu customers order from. Changes show on the customer menu straight away."
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Menu sections">
          <ul className="flex gap-1.5">
            {TABS.map((t) => (
              <li key={t.id}>
                <Link
                  to="/admin/menu"
                  search={{ tab: t.id }}
                  className={cn(
                    "inline-flex min-h-9 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                    tab === t.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground",
                  )}
                  aria-current={tab === t.id ? "page" : undefined}
                >
                  {t.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <a
          href="/order-food"
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Open the customer menu ↗
        </a>
      </div>

      {query.isPending && <p className="text-muted-foreground">Loading the menu…</p>}
      {query.isError && !data && (
        <div>
          <p className="text-destructive">The menu didn't load.</p>
          <Button className="mt-3" onClick={() => query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data?.allowed &&
        (tab === "import" ? (
          <MenuImport />
        ) : (
          <CatalogueEditor
            categories={data.categories}
            gstRateBp={data.gstRateBp}
            canSeeOrderHistory={data.canSeeOrderHistory}
          />
        ))}
    </div>
  );
}
