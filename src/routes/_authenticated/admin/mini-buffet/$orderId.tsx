import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { NoPermission } from "@/components/admin/admin-shell";
import { MINI_TODOS_KEY } from "@/components/admin/mini-buffet-todos";
import { MiniStatusBadge } from "@/components/mini-buffet/order-details";
import { PackageContents } from "@/components/mini-buffet/summary";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSgPhone } from "@/lib/account";
import {
  COMPLIMENTARY_LINE,
  deliveryWindowLabel,
  MINI_OUTCOME_LABELS,
  MINI_PAYMENT_LABELS,
} from "@/lib/mini-buffet";
import { gstPercent } from "@/lib/food-orders";
import { getMiniBuffetWindows } from "@/lib/mini-buffet.functions";
import { formatDateLong, formatDateTime } from "@/lib/reservations";
import {
  cancelStaffMiniOrder,
  getMiniOrderDetail,
  moveStaffMiniStatus,
  reconcileStaffMiniPaid,
  updateStaffMiniOrder,
} from "@/lib/staff-mini-buffet.functions";
import {
  dollarsToCents,
  miniActions,
  NEXT_STATUS,
  outstandingCents,
  type StaffActionResult,
  type StaffMiniOrderDetail,
} from "@/lib/staff-mini-buffet";
import { formatSGD } from "@/lib/tingkat";

export const Route = createFileRoute("/_authenticated/admin/mini-buffet/$orderId")({
  head: () => ({
    meta: [
      { title: "Mini Buffet order — PU3 Operations System" },
      { name: "description", content: "Mini Buffet order details for PU3 staff." },
      { property: "og:title", content: "Mini Buffet order — PU3 Operations System" },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MiniDetailPage,
});

const idSchema = z.string().uuid();

function MiniDetailPage() {
  const { orderId } = Route.useParams();
  const valid = idSchema.safeParse(orderId).success;
  const load = useServerFn(getMiniOrderDetail);
  const query = useQuery({
    queryKey: ["admin-mini-order", orderId],
    queryFn: () => load({ data: { id: orderId } }),
    enabled: valid,
  });
  const back = (
    <Link
      to="/admin/mini-buffet"
      search={{ view: "payment" }}
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Mini Buffet
    </Link>
  );
  const unavailable = (
    <div>
      {back}
      <p className="text-muted-foreground">This order isn't available.</p>
    </div>
  );
  if (!valid) return unavailable;
  if (query.isPending) return <p className="text-muted-foreground">Loading order…</p>;
  if (!query.data) {
    return (
      <div>
        {back}
        <p className="text-destructive">This order didn't load.</p>
        <Button className="mt-3" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!query.data.allowed) return <NoPermission what="orders" />;
  const o = query.data.order;
  if (!o) return unavailable;
  const outstanding = outstandingCents(o);

  return (
    <div className="space-y-6">
      <div>
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h1
            className="font-mono text-2xl font-semibold sm:text-3xl"
            data-testid="staff-reference"
          >
            {o.reference}
          </h1>
          <MiniStatusBadge status={o.status} />
          <span className="text-sm text-muted-foreground">
            Payment: {MINI_PAYMENT_LABELS[o.paymentStatus]}
          </span>
        </div>
        <p className="mt-1 text-muted-foreground">
          {formatDateLong(o.date)} ·{" "}
          {deliveryWindowLabel({
            window_start: o.windowStart,
            window_end: o.windowEnd,
            requested_specific_time: o.requestedTime,
          })}{" "}
          · {o.totalPax} pax
        </p>
      </div>

      <Actions o={o} canManage={query.data.canManage} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Customer">
          <Row label="Name">{o.name}</Row>
          <Row label="Email">{o.email}</Row>
          <Row label="Mobile">{formatSgPhone(o.mobile)}</Row>
          <Row label="Account">{o.isLinkedCustomer ? "Linked PU3 account" : "Guest"}</Row>
          {o.deliveryContactName && (
            <Row label="Delivery contact">
              {o.deliveryContactName}
              {o.deliveryContactMobile ? ` · ${formatSgPhone(o.deliveryContactMobile)}` : ""}
            </Row>
          )}
        </Panel>

        <Panel title="Delivery">
          <Row label="Date">{formatDateLong(o.date)}</Row>
          <Row label="Window">
            {deliveryWindowLabel({
              window_start: o.windowStart,
              window_end: o.windowEnd,
              requested_specific_time: o.requestedTime,
            })}
          </Row>
          <Row label="Address">
            {o.address}
            {o.unitNumber ? `, ${o.unitNumber}` : ""}
            <span className="block text-muted-foreground">Singapore {o.postalCode}</span>
          </Row>
          <Row label="Delivery notes">
            <span className="whitespace-pre-line">{o.deliveryNotes ?? "—"}</span>
          </Row>
          <Row label="Customer notes">
            <span className="whitespace-pre-line">{o.customerNotes ?? "—"}</span>
          </Row>
          <Row label="Internal notes">
            <span className="whitespace-pre-line">{o.internalNotes ?? "—"}</span>
          </Row>
        </Panel>

        <section
          aria-label="Packages"
          className="rounded-lg border border-border bg-card lg:col-span-2"
        >
          <h2 className="border-b border-border px-3 py-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Packages
          </h2>
          <ul className="divide-y divide-border">
            {o.packages.map((l) => (
              <li key={l.package_code} className="p-3 text-sm" data-testid="staff-package">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium">
                    {l.package_name} · {l.pax} pax
                  </p>
                  <p className="tabular-nums">
                    {formatSGD(l.line_subtotal_cents)}{" "}
                    <span className="text-xs text-muted-foreground">before GST</span>
                  </p>
                </div>
                <div className="mt-2">
                  <PackageContents items={l.included_items} />
                </div>
              </li>
            ))}
            {o.complimentaryTehTarik && (
              <li className="p-3 text-sm font-medium" data-testid="staff-complimentary">
                {COMPLIMENTARY_LINE} <span className="font-normal text-muted-foreground">· $0</span>
              </li>
            )}
          </ul>
          <p className="border-t border-border p-3 text-xs text-muted-foreground">
            Packages and pax can't be changed on an order. To change them, cancel this order and
            place a new one.
          </p>
        </section>

        <Panel title="Pricing & payment">
          <Row label="Food">{formatSGD(o.foodSubtotalCents)}</Row>
          <Row label="Delivery fee">{formatSGD(o.deliveryFeeCents)}</Row>
          <Row label={`GST (${gstPercent(o.gstRateBp)})`}>{formatSGD(o.gstCents)}</Row>
          <Row label="Total">
            <span className="text-base font-semibold" data-testid="staff-order-total">
              {formatSGD(o.totalCents)}
            </span>
          </Row>
          <Row label="Paid so far">
            <span data-testid="staff-paid">{formatSGD(o.paidCents)}</span>
            {o.paidAt && (
              <span className="block text-xs text-muted-foreground">
                Fully paid {formatDateTime(o.paidAt)}
              </span>
            )}
          </Row>
          <Row label={outstanding < 0 ? "Overpaid" : "Outstanding"}>
            <span data-testid="staff-outstanding">
              {outstanding < 0 ? formatSGD(-outstanding) : formatSGD(outstanding)}
            </span>
          </Row>
          {(o.paymentProvider || o.paymentReference || o.paymentNote) && (
            <Row label="Payment record">
              {[o.paymentProvider, o.paymentReference].filter(Boolean).join(" · ")}
              {o.paymentNote && (
                <span className="block text-xs text-muted-foreground">{o.paymentNote}</span>
              )}
            </Row>
          )}
        </Panel>

        {o.cancelledAt && (
          <Panel title="Cancellation">
            <Row label="Cancelled by">{o.cancelledBy}</Row>
            <Row label="When">{formatDateTime(o.cancelledAt)}</Row>
            <Row label="Reason">{o.cancellationReason ?? "—"}</Row>
            <Row label="Outcome">
              <span data-testid="staff-cancellation-outcome">
                {o.cancellationOutcome
                  ? (MINI_OUTCOME_LABELS[o.cancellationOutcome] ?? o.cancellationOutcome)
                  : "—"}
              </span>
            </Row>
            <p className="p-3 text-xs text-muted-foreground">
              Outcome is a label only. No refund or credit note is created by this system.
            </p>
          </Panel>
        )}

        {o.timeline && (
          <section
            aria-label="Audit"
            className="rounded-lg border border-border bg-card lg:col-span-2"
          >
            <h2 className="border-b border-border px-3 py-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Audit
            </h2>
            <ol className="divide-y divide-border text-sm">
              {o.timeline.map((t) => (
                <li key={t.id} className="flex flex-wrap gap-x-3 gap-y-0.5 p-3">
                  <span className="w-40 shrink-0 text-muted-foreground">
                    {formatDateTime(t.at)}
                  </span>
                  <span className="font-medium">{t.text}</span>
                  <span className="text-muted-foreground">{t.actor}</span>
                  {t.detail && (
                    <span className="w-full text-xs text-muted-foreground">{t.detail}</span>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-3 py-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <dl className="divide-y divide-border">{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-3 p-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}

// ===== Actions =====

type DialogKind = "edit" | "reconcile" | "cancel";

function Actions({ o, canManage }: { o: StaffMiniOrderDetail; canManage: boolean }) {
  const queryClient = useQueryClient();
  const fns = {
    update: useServerFn(updateStaffMiniOrder),
    move: useServerFn(moveStaffMiniStatus),
    reconcile: useServerFn(reconcileStaffMiniPaid),
    cancel: useServerFn(cancelStaffMiniOrder),
  };
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const actions = miniActions(o, canManage);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-mini-order", o.id] }),
      queryClient.invalidateQueries({ queryKey: ["admin-mini-orders"] }),
      queryClient.invalidateQueries({ queryKey: MINI_TODOS_KEY }),
    ]);
  };
  const finish = async (result: StaffActionResult, success: string) => {
    if (!result.ok) {
      setError(result.message);
      return false;
    }
    toast.success(result.message ? `${success}: ${result.message}` : success);
    setDialog(null);
    await refresh();
    return true;
  };

  const move = useMutation({
    mutationFn: (to: NonNullable<(typeof NEXT_STATUS)[typeof o.status]>[number]["to"]) =>
      fns.move({ data: { id: o.id, toStatus: to, note: null } }),
    onSuccess: (r) => void finish(r, "Status updated"),
    onError: () => setError("That didn't work. Please refresh and try again."),
  });

  if (!canManage) {
    return (
      <p className="text-xs text-muted-foreground">
        You can view this order. Actions need the “Manage orders” permission.
      </p>
    );
  }
  if (actions.length === 0) return null;
  const steps = NEXT_STATUS[o.status] ?? [];

  return (
    <section aria-label="Actions" className="space-y-3">
      {o.status === "PAID" && (
        <p className="text-sm">
          Payment is recorded in full; the order moves to Confirmed automatically.
        </p>
      )}
      <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-3">
        {actions.includes("edit") && (
          <Button
            onClick={() => {
              setError(null);
              setDialog("edit");
            }}
          >
            Edit delivery details
          </Button>
        )}
        {actions.includes("status") &&
          steps.map((s) => (
            <Button
              key={s.to}
              variant="outline"
              disabled={move.isPending}
              onClick={() => {
                setError(null);
                move.mutate(s.to);
              }}
            >
              {s.label}
            </Button>
          ))}
        {actions.includes("reconcile") && (
          <Button
            variant="outline"
            onClick={() => {
              setError(null);
              setDialog("reconcile");
            }}
          >
            Reconcile paid total
          </Button>
        )}
        {actions.includes("cancel") && (
          <Button
            variant="outline"
            className="text-destructive"
            onClick={() => {
              setError(null);
              setDialog("cancel");
            }}
          >
            Cancel order
          </Button>
        )}
        {error && dialog === null && (
          <p className="w-full text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>

      <Dialog open={dialog !== null} onOpenChange={(v) => !v && setDialog(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          {dialog === "edit" && (
            <EditForm
              o={o}
              error={error}
              onDone={(r) => finish(r, "Order updated")}
              onClose={() => setDialog(null)}
              update={fns.update}
            />
          )}
          {dialog === "reconcile" && (
            <ReconcileForm
              o={o}
              error={error}
              reconcile={fns.reconcile}
              onDone={(r) => finish(r, "Paid total recorded")}
              onClose={() => setDialog(null)}
            />
          )}
          {dialog === "cancel" && (
            <CancelForm
              o={o}
              error={error}
              cancel={fns.cancel}
              onDone={(r) => finish(r, "Order cancelled")}
              onClose={() => setDialog(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

type Done = (r: StaffActionResult) => Promise<boolean>;

function CancelForm({
  o,
  error,
  cancel,
  onDone,
  onClose,
}: {
  o: StaffMiniOrderDetail;
  error: string | null;
  cancel: ReturnType<typeof useServerFn<typeof cancelStaffMiniOrder>>;
  onDone: Done;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Cancel this order? <span className="font-mono">({o.reference})</span>
        </DialogTitle>
        <DialogDescription>
          The order is closed and the database records a cancellation outcome label. No refund or
          credit note is created here.
        </DialogDescription>
      </DialogHeader>
      <div>
        <Label htmlFor="cancel-reason">Reason (required)</Label>
        <Textarea
          id="cancel-reason"
          className="mt-1.5"
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Back
        </Button>
        <Button
          variant="destructive"
          disabled={busy || reason.trim() === ""}
          onClick={async () => {
            setBusy(true);
            try {
              await onDone(await cancel({ data: { id: o.id, reason } }));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Cancel order"}
        </Button>
      </DialogFooter>
    </>
  );
}

function ReconcileForm({
  o,
  error,
  reconcile,
  onDone,
  onClose,
}: {
  o: StaffMiniOrderDetail;
  error: string | null;
  reconcile: ReturnType<typeof useServerFn<typeof reconcileStaffMiniPaid>>;
  onDone: Done;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState((o.paidCents / 100).toFixed(2));
  const [method, setMethod] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Reconcile paid total <span className="font-mono">({o.reference})</span>
        </DialogTitle>
        <DialogDescription>
          Enter the <strong>cumulative total paid so far</strong>, not a new payment. Online payment
          isn't connected, so this is for admin, testing and reconciliation only. When the total
          reaches {formatSGD(o.totalCents)}, the order is marked paid and confirmed automatically.
        </DialogDescription>
      </DialogHeader>
      <p className="text-sm text-muted-foreground">Currently recorded: {formatSGD(o.paidCents)}.</p>
      <div>
        <Label htmlFor="paid-total">Cumulative paid total (S$, incl. GST)</Label>
        <Input
          id="paid-total"
          inputMode="decimal"
          className="mt-1.5 h-10 w-40"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="paid-method">Method (optional)</Label>
          <Input
            id="paid-method"
            className="mt-1.5 h-10"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="paid-ref">Reference (optional)</Label>
          <Input
            id="paid-ref"
            className="mt-1.5 h-10"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </div>
      </div>
      <div>
        <Label htmlFor="paid-note">Note (optional)</Label>
        <Textarea
          id="paid-note"
          className="mt-1.5"
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {(local ?? error) && (
        <p className="text-sm text-destructive" role="alert">
          {local ?? error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Back
        </Button>
        <Button
          disabled={busy}
          onClick={async () => {
            const cents = dollarsToCents(amount);
            if (cents === null) {
              setLocal("Enter the total paid in dollars, e.g. 392.40 (0 if nothing).");
              return;
            }
            setLocal(null);
            setBusy(true);
            try {
              await onDone(
                await reconcile({
                  data: {
                    id: o.id,
                    paidTotalCents: cents,
                    method: method || null,
                    reference: reference || null,
                    note: note || null,
                  },
                }),
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Record paid total"}
        </Button>
      </DialogFooter>
    </>
  );
}

function EditForm({
  o,
  error,
  update,
  onDone,
  onClose,
}: {
  o: StaffMiniOrderDetail;
  error: string | null;
  update: ReturnType<typeof useServerFn<typeof updateStaffMiniOrder>>;
  onDone: Done;
  onClose: () => void;
}) {
  const initial = {
    delivery_date: o.date,
    delivery_window_id: o.deliveryWindowId ?? "",
    delivery_address: o.address,
    postal_code: o.postalCode,
    unit_number: o.unitNumber ?? "",
    delivery_notes: o.deliveryNotes ?? "",
    delivery_contact_name: o.deliveryContactName ?? "",
    delivery_contact_mobile: o.deliveryContactMobile ?? "",
    customer_notes: o.customerNotes ?? "",
    internal_notes: o.internalNotes ?? "",
  };
  const [v, setV] = useState(initial);
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loadWindows = useServerFn(getMiniBuffetWindows);
  const windows = useQuery({
    queryKey: ["mini-buffet-windows", v.delivery_date],
    queryFn: () => loadWindows({ data: { date: v.delivery_date } }),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(v.delivery_date),
  });
  const set = (k: keyof typeof initial) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async () => {
    const changes: Record<string, string> = {};
    for (const k of Object.keys(initial) as (keyof typeof initial)[]) {
      if (v[k] !== initial[k]) changes[k] = v[k];
    }
    // A new date needs a window for that day.
    if (changes["delivery_date"] && !changes["delivery_window_id"]) {
      if (!v.delivery_window_id) {
        setLocal("Choose a delivery window for the new date.");
        return;
      }
      changes["delivery_window_id"] = v.delivery_window_id;
    }
    if (Object.keys(changes).length === 0) {
      setLocal("Nothing has changed.");
      return;
    }
    setLocal(null);
    setBusy(true);
    try {
      await onDone(await update({ data: { id: o.id, changes, reason: reason || null } }));
    } finally {
      setBusy(false);
    }
  };

  const field = (k: keyof typeof initial, label: string, type = "text") => (
    <div>
      <Label htmlFor={`edit-${k}`}>{label}</Label>
      <Input id={`edit-${k}`} type={type} className="mt-1.5 h-10" value={v[k]} onChange={set(k)} />
    </div>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Edit delivery details <span className="font-mono">({o.reference})</span>
        </DialogTitle>
        <DialogDescription>
          Delivery date, window, address, contact and notes only. Packages and pax can't be edited.
          If a new date changes the delivery fee on an order that has been paid, the database
          refuses the change.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("delivery_date", "Delivery date", "date")}
        <div>
          <Label htmlFor="edit-window">Delivery window</Label>
          <select
            id="edit-window"
            className="mt-1.5 h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
            value={v.delivery_window_id}
            onChange={set("delivery_window_id")}
          >
            <option value="">{windows.isPending ? "Loading…" : "Choose a window"}</option>
            {windows.data?.windows.map((w) => (
              <option key={w.id} value={w.id} disabled={!w.available}>
                {deliveryWindowLabel({ window_start: w.start_time, window_end: w.end_time })}
                {w.available ? "" : " (not available)"}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">{field("delivery_address", "Street address or block")}</div>
        {field("unit_number", "Unit number")}
        {field("postal_code", "Postal code")}
        {field("delivery_contact_name", "Delivery contact name")}
        {field("delivery_contact_mobile", "Delivery contact mobile", "tel")}
      </div>
      {(["delivery_notes", "customer_notes", "internal_notes"] as const).map((k) => (
        <div key={k}>
          <Label htmlFor={`edit-${k}`}>
            {k === "delivery_notes"
              ? "Delivery notes"
              : k === "customer_notes"
                ? "Customer notes"
                : "Internal notes (staff only)"}
          </Label>
          <Textarea
            id={`edit-${k}`}
            className="mt-1.5"
            rows={2}
            maxLength={1000}
            value={v[k]}
            onChange={set(k)}
          />
        </div>
      ))}
      <div>
        <Label htmlFor="edit-reason">Reason for the change (optional)</Label>
        <Input
          id="edit-reason"
          className="mt-1.5 h-10"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      {(local ?? error) && (
        <p className="text-sm text-destructive" role="alert">
          {local ?? error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Back
        </Button>
        <Button disabled={busy} onClick={submit}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </>
  );
}
