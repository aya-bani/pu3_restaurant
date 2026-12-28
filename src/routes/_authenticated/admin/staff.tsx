import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Search, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { NoPermission, PageHeading } from "@/components/admin/admin-shell";
import { STAFF_CONTEXT_KEY } from "@/components/admin/staff-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PERMISSION_CATALOGUE, isPermissionName, type PermissionName } from "@/lib/permissions";
import {
  getStaffList,
  grantPermission,
  revokePermission,
  searchAccounts,
} from "@/lib/staff.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/staff")({
  head: () => ({
    meta: [
      { title: "Staff & permissions — PU3 Operations System" },
      { name: "description", content: "Who can open which parts of the PU3 dashboard." },
      { property: "og:title", content: "Staff & permissions — PU3 Operations System" },
      {
        property: "og:description",
        content: "Who can open which parts of the PU3 dashboard.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: StaffPage,
});

const STAFF_LIST_KEY = ["admin-staff"] as const;

type Member = {
  userId: string;
  name: string | null;
  email: string | null;
  isAdmin: boolean;
  isMe: boolean;
  permissions: { name: string; grantedAt: string }[];
};

const AREAS = [...new Set(PERMISSION_CATALOGUE.map((p) => p.area))];

function StaffPage() {
  const queryClient = useQueryClient();
  const load = useServerFn(getStaffList);
  const grant = useServerFn(grantPermission);
  const revoke = useServerFn(revokePermission);
  const query = useQuery({ queryKey: STAFF_LIST_KEY, queryFn: () => load() });
  const [added, setAdded] = useState<Member[]>([]);
  // Set in the click handler itself so the controlled checkbox shows the new state at once;
  // the mutation's own pending state only arrives after React has re-rendered.
  const [pending, setPending] = useState<{
    userId: string;
    permission: PermissionName;
    on: boolean;
  } | null>(null);

  const change = useMutation({
    mutationFn: (input: { userId: string; permission: PermissionName; on: boolean }) =>
      (input.on ? grant : revoke)({
        data: { userId: input.userId, permission: input.permission },
      }),
    onSuccess: (result, input) => {
      if (!result.ok) toast.error(result.message);
      else toast.success(input.on ? "Permission granted" : "Permission revoked");
    },
    onError: () => toast.error("Couldn't change this permission. Please try again."),
    // Returning the refresh keeps the change "pending" until the new list has arrived, so the
    // checkbox never flips back in between.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: STAFF_LIST_KEY }),
        queryClient.invalidateQueries({ queryKey: STAFF_CONTEXT_KEY }),
      ]).finally(() => setPending(null)),
  });

  const data = query.data;
  if (query.isPending) return <p className="text-muted-foreground">Loading staff…</p>;
  if (!data) return <p className="text-destructive">Staff didn't load. Please try again.</p>;
  if (!data.allowed) return <NoPermission what="staff permissions" />;

  const listed = new Set(data.members.map((m) => m.userId));
  const members = [...data.members, ...added.filter((m) => !listed.has(m.userId))];

  return (
    <div>
      <PageHeading
        title="Staff & permissions"
        description="Admins can open everything. Give other staff only the areas they need."
      />

      {data.canManage ? (
        <AddStaff
          exclude={new Set(members.map((m) => m.userId))}
          onPick={(m) => setAdded((list) => [...list, m])}
        />
      ) : (
        <p className="mb-6 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
          You can view permissions. Only admins can change them.
        </p>
      )}

      <ul className="space-y-4">
        {members.map((m) => (
          <li key={m.userId}>
            <MemberCard
              member={m}
              canManage={data.canManage}
              busy={pending !== null}
              pending={pending?.userId === m.userId ? pending : null}
              onToggle={(permission, on) => {
                const input = { userId: m.userId, permission, on };
                setPending(input);
                change.mutate(input);
              }}
            />
          </li>
        ))}
      </ul>
      <p className="mt-6 text-xs text-muted-foreground">
        The admin role itself is not changed here. Permissions marked "Coming later" prepare
        sections that don't exist yet.
      </p>
    </div>
  );
}

function MemberCard({
  member,
  canManage,
  busy,
  pending,
  onToggle,
}: {
  member: Member;
  canManage: boolean;
  busy: boolean;
  pending: { permission: PermissionName; on: boolean } | null;
  onToggle: (permission: PermissionName, on: boolean) => void;
}) {
  const held = new Set(member.permissions.map((p) => p.name));
  const unknown = member.permissions.filter((p) => !isPermissionName(p.name));
  const title = member.name ?? member.email ?? "Staff account";

  return (
    <article className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{title}</h2>
        {member.isMe && <span className="text-xs text-muted-foreground">(you)</span>}
        {member.isAdmin && (
          <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
            Admin
          </span>
        )}
      </div>
      {member.name && member.email && (
        <p className="text-sm text-muted-foreground">{member.email}</p>
      )}

      {member.isAdmin ? (
        <p className="mt-3 text-sm text-muted-foreground">Admins have every permission.</p>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {AREAS.map((area) => (
            <fieldset key={area}>
              <legend className="text-sm font-medium text-muted-foreground">{area}</legend>
              <div className="mt-1.5 space-y-1.5">
                {PERMISSION_CATALOGUE.filter((p) => p.area === area).map((p) => {
                  const on = pending?.permission === p.name ? pending.on : held.has(p.name);
                  return (
                    <label
                      key={p.name}
                      className={cn(
                        "flex items-start gap-2 text-sm",
                        canManage ? "cursor-pointer" : "cursor-default",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={on}
                        disabled={!canManage || busy}
                        onChange={(e) => onToggle(p.name, e.target.checked)}
                      />
                      <span>
                        {p.label}
                        {!p.inUse && (
                          <span className="ml-1 text-xs text-muted-foreground">· Coming later</span>
                        )}
                        <span className="block font-mono text-[11px] text-muted-foreground">
                          {p.name}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      )}

      {unknown.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Also holds permissions outside the catalogue: {unknown.map((p) => p.name).join(", ")}
        </p>
      )}
    </article>
  );
}

function AddStaff({ exclude, onPick }: { exclude: Set<string>; onPick: (member: Member) => void }) {
  const search = useServerFn(searchAccounts);
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const query = useQuery({
    queryKey: ["admin-account-search", term],
    queryFn: () => search({ data: { query: term } }),
    enabled: term.length >= 2,
  });
  const accounts = query.data?.allowed ? query.data.accounts : [];

  return (
    <section
      aria-labelledby="add-staff-heading"
      className="mb-6 rounded-xl border border-border bg-card p-4"
    >
      <h2 id="add-staff-heading" className="flex items-center gap-2 font-semibold">
        <UserPlus className="size-4" aria-hidden="true" />
        Give someone access
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        They must have signed in once with Google (at /auth or /sign-in). Search by name or email,
        then tick the permissions they need.
      </p>
      <form
        role="search"
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(text.trim());
        }}
      >
        <Input
          aria-label="Search accounts"
          placeholder="Name or email"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="max-w-sm"
        />
        <Button type="submit" variant="outline">
          <Search className="size-4" aria-hidden="true" />
          Find
        </Button>
      </form>
      {term.length >= 2 && query.isPending && (
        <p className="mt-3 text-sm text-muted-foreground">Searching…</p>
      )}
      {term.length >= 2 && query.data?.allowed && accounts.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">No signed-in accounts match.</p>
      )}
      {accounts.length > 0 && (
        <ul className="mt-3 divide-y divide-border rounded-md border border-border">
          {accounts.map((a) => (
            <li
              key={a.userId}
              className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium">{a.name ?? a.email ?? "Account"}</span>
                {a.name && a.email && (
                  <span className="block text-xs text-muted-foreground">{a.email}</span>
                )}
                {a.isCustomerLogin && (
                  <span className="block text-xs text-brass-foreground">Also a customer login</span>
                )}
              </span>
              {exclude.has(a.userId) ? (
                <span className="text-xs text-muted-foreground">Listed below</span>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onPick({
                      userId: a.userId,
                      name: a.name,
                      email: a.email,
                      isAdmin: false,
                      isMe: false,
                      permissions: [],
                    })
                  }
                >
                  Add
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
