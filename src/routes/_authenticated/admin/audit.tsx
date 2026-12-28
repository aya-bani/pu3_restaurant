import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import {
  AUDIT_ENTITY_TYPES,
  actorName,
  describeAuditEvent,
  entityLabel,
  summariseChanges,
  type AuditEntityType,
  type AuditNames,
  type AuditRow,
} from "@/lib/audit";
import { getAuditLog } from "@/lib/staff.functions";

export const Route = createFileRoute("/_authenticated/admin/audit")({
  head: () => ({
    meta: [
      { title: "Audit log — PU3 Operations System" },
      { name: "description", content: "A read-only record of account and permission changes." },
      { property: "og:title", content: "Audit log — PU3 Operations System" },
      {
        property: "og:description",
        content: "A read-only record of account and permission changes.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuditPage,
});

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-SG", { dateStyle: "medium", timeStyle: "short" });
}

function AuditPage() {
  const load = useServerFn(getAuditLog);
  const [entityType, setEntityType] = useState<AuditEntityType | null>(null);

  const query = useInfiniteQuery({
    queryKey: ["admin-audit", entityType],
    queryFn: ({ pageParam }) => load({ data: { cursor: pageParam, entityType } }),
    initialPageParam: null as { createdAt: string; id: string } | null,
    getNextPageParam: (last) => (last.allowed ? last.nextCursor : null),
  });

  const pages = query.data?.pages ?? [];
  if (pages[0] && !pages[0].allowed) return <NoPermission what="the audit log" />;

  const entries: { row: AuditRow; names: AuditNames }[] = pages.flatMap((p) =>
    p.allowed ? p.rows.map((row) => ({ row, names: p.names })) : [],
  );

  return (
    <div>
      <PageHeading
        title="Audit log"
        description="Every change to customer logins, saved addresses, marketing preferences and staff permissions. Read-only."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label htmlFor="audit-filter" className="text-sm font-medium">
          Show
        </label>
        <select
          id="audit-filter"
          value={entityType ?? ""}
          onChange={(e) =>
            setEntityType(
              (AUDIT_ENTITY_TYPES as readonly string[]).includes(e.target.value)
                ? (e.target.value as AuditEntityType)
                : null,
            )
          }
          className="h-9 rounded-md border border-input bg-card px-2 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All changes</option>
          {AUDIT_ENTITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {entityLabel(t)}
            </option>
          ))}
        </select>
      </div>

      {query.isPending && <p className="text-muted-foreground">Loading the audit log…</p>}
      {query.isError && entries.length === 0 && (
        <p className="text-destructive">The audit log didn't load. Please try again.</p>
      )}
      {!query.isPending && entries.length === 0 && !query.isError && (
        <p className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          Nothing recorded yet.
        </p>
      )}

      {entries.length > 0 && (
        <ol className="divide-y divide-border rounded-xl border border-border bg-card">
          {entries.map(({ row, names }) => (
            <AuditEntry key={row.id} row={row} names={names} />
          ))}
        </ol>
      )}

      {query.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? "Loading…" : "Show older changes"}
        </Button>
      )}
    </div>
  );
}

function AuditEntry({ row, names }: { row: AuditRow; names: AuditNames }) {
  const changes = summariseChanges(row);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-2 p-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <div className="text-xs text-muted-foreground">
        <time dateTime={row.createdAt}>{formatWhen(row.createdAt)}</time>
        <p className="mt-0.5 font-medium text-foreground">{actorName(row, names)}</p>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium break-words">{describeAuditEvent(row, names)}</p>
        <p className="text-xs text-muted-foreground">{entityLabel(row.entityType)}</p>
        {changes.length > 0 && (
          <dl className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-1 text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
            {changes.map((c) => (
              <div key={c.field} className="contents">
                <dt className="text-muted-foreground">{c.field}</dt>
                <dd className="[overflow-wrap:anywhere]">
                  {c.from !== null && c.to !== null ? (
                    <>
                      <span className="text-muted-foreground line-through">{c.from}</span>
                      {" → "}
                      <span>{c.to}</span>
                    </>
                  ) : (
                    (c.to ?? c.from)
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  );
}
