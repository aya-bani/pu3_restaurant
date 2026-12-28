import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import { z } from "zod";

import { NoPermission } from "@/components/admin/admin-shell";
import {
  CateringActionDialog,
  type DialogField,
  type DialogValues,
} from "@/components/admin/catering-action-dialog";
import { CateringMenuEditor } from "@/components/admin/catering-menu-editor";
import { CATERING_TODOS_KEY } from "@/components/admin/catering-todos";
import { Button } from "@/components/ui/button";
import { formatSgPhone } from "@/lib/account";
import {
  CANCELLATION_OUTCOME_LABELS,
  PRIORITY_LABELS,
  STAFF_PAYMENT_LABELS,
  STAFF_STATUS_LABELS,
  UNLOADING_DISTANCES,
  corporateNeedLabel,
  formatCents,
  gstPercentLabel,
  setupLabel,
  unloadingLabel,
} from "@/lib/catering";
import { formatDateLong, formatDateTime, formatTime12 } from "@/lib/reservations";
import {
  addStaffCateringAdjustment,
  approveStaffCatering,
  cancelStaffCatering,
  completeStaffCatering,
  confirmStaffCorporateCatering,
  declineStaffCatering,
  getCateringDetail,
  reconcileStaffCateringPaid,
  recordStaffCateringInvoice,
  requestStaffCateringDetails,
  returnStaffCateringToReview,
  updateStaffCatering,
  voidStaffCateringAdjustment,
} from "@/lib/staff-catering.functions";
import {
  ADJUSTMENT_KINDS,
  balanceState,
  cateringActions,
  invoiceIssue,
  paymentPosition,
  needsRepriceWarning,
  REPRICE_WARNING,
  type AdjustmentKind,
  type CateringChanges,
  type StaffActionResult,
  type StaffCateringDetail,
} from "@/lib/staff-catering";
import { getCateringCatalogue } from "@/lib/catering.functions";
import { dollarsToCents } from "@/lib/staff-orders";
import { sgDateString } from "@/lib/reservations";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/catering/$cateringId")({
  head: () => ({
    meta: [
      { title: "Catering request — PU3 Operations System" },
      { name: "description", content: "Catering request details for PU3 staff." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CateringDetailPage,
});

const idSchema = z.string().uuid();

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-3 text-sm">{children}</div>
    </section>
  );
}

function KV({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 whitespace-pre-line break-words text-right">{children}</dd>
    </div>
  );
}

function RepriceWarning() {
  return (
    <p
      className="rounded-lg border border-brass bg-brass/20 p-3 font-medium text-foreground"
      role="alert"
      data-testid="reprice-warning"
    >
      {REPRICE_WARNING}
    </p>
  );
}

const yesNo = (v: boolean | null) => (v === null ? "Not answered" : v ? "Yes" : "No");
const centsToInput = (c: number) => (c / 100).toFixed(2);

type DialogKind =
  | "edit"
  | "menu"
  | "adjust"
  | "void"
  | "request"
  | "return"
  | "approve"
  | "invoice"
  | "corporate"
  | "reconcile"
  | "complete"
  | "decline"
  | "cancel";

function CateringDetailPage() {
  const { cateringId } = Route.useParams();
  const valid = idSchema.safeParse(cateringId).success;
  const load = useServerFn(getCateringDetail);
  const queryClient = useQueryClient();
  const key = ["admin-catering-order", cateringId] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => load({ data: { id: cateringId } }),
    enabled: valid,
  });
  const updateStaff = useServerFn(updateStaffCatering);
  const addAdjustment = useServerFn(addStaffCateringAdjustment);
  const voidAdjustment = useServerFn(voidStaffCateringAdjustment);
  const requestDetails = useServerFn(requestStaffCateringDetails);
  const returnToReview = useServerFn(returnStaffCateringToReview);
  const approve = useServerFn(approveStaffCatering);
  const recordInvoice = useServerFn(recordStaffCateringInvoice);
  const confirmCorporate = useServerFn(confirmStaffCorporateCatering);
  const reconcile = useServerFn(reconcileStaffCateringPaid);
  const complete = useServerFn(completeStaffCatering);
  const decline = useServerFn(declineStaffCatering);
  const cancel = useServerFn(cancelStaffCatering);
  const loadCatalogue = useServerFn(getCateringCatalogue);
  const [dialog, setDialog] = useState<{ kind: DialogKind; adjustmentId?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const catalogue = useQuery({
    queryKey: ["catering-catalogue"],
    queryFn: () => loadCatalogue(),
    enabled: dialog?.kind === "menu",
  });

  const back = (
    <Link
      to="/admin/catering"
      search={{}}
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Catering
    </Link>
  );
  const unavailable = (
    <div>
      {back}
      <p className="text-muted-foreground">This catering request isn't available.</p>
    </div>
  );
  if (!valid) return unavailable;
  if (query.isPending) return <p className="text-muted-foreground">Loading catering request…</p>;
  if (!query.data) {
    return (
      <div>
        {back}
        <p className="text-destructive">This request didn't load.</p>
        <Button className="mt-3" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!query.data.allowed) return <NoPermission what="catering" />;
  const o = query.data.order;
  if (!o) return unavailable;
  const canManage = query.data.canManage;
  const acts = cateringActions(o.status, o.corporate);
  const today = sgDateString();
  const bal = balanceState(o, today);
  const inv = invoiceIssue(o);
  const pay = paymentPosition(o);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: key }),
      queryClient.invalidateQueries({ queryKey: ["admin-catering"] }),
      queryClient.invalidateQueries({ queryKey: CATERING_TODOS_KEY }),
    ]);
  };
  /** Runs an action; on success closes the dialog and reloads, otherwise hands the message back. */
  const run =
    (call: () => Promise<StaffActionResult>, after?: (r: StaffActionResult) => void) =>
    async (): Promise<StaffActionResult> => {
      const result = await call();
      if (result.ok) {
        after?.(result);
        setDialog(null);
        await refresh();
      }
      return result;
    };

  const text = (v: DialogValues, k: string) => String(v[k] ?? "").trim();
  const orNull = (v: DialogValues, k: string) => text(v, k) || null;

  const dialogProps = buildDialog(dialog, o);

  return (
    <div className="space-y-6">
      <div>
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-2xl font-semibold sm:text-3xl">{o.reference}</h1>
          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold">
            {STAFF_STATUS_LABELS[o.status]}
          </span>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
            {STAFF_PAYMENT_LABELS[o.paymentStatus]}
          </span>
          {o.priority !== "STANDARD" && (
            <span className="rounded-full bg-brass/30 px-2.5 py-0.5 text-xs font-semibold text-brass-foreground">
              {PRIORITY_LABELS[o.priority]}
            </span>
          )}
        </div>
        <p className="mt-1 text-muted-foreground">
          {formatDateLong(o.eventDate)} · serving {formatTime12(o.serveTime)} · {o.packageName} ·{" "}
          {o.pax} pax
        </p>
        {notice && (
          <p className="mt-3 rounded-lg bg-muted p-3 text-sm" role="status">
            {notice}
          </p>
        )}
        {pay.kind === "OVERPAID" && (
          <p
            className="mt-3 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm font-medium"
            role="alert"
            data-testid="overpaid-warning"
          >
            Overpaid by {formatCents(pay.cents)}. Credit/refund reconciliation required — nothing is
            refunded or credited automatically.
          </p>
        )}
        {o.invoiceNeedsUpdate && (
          <p
            className="mt-3 rounded-lg border border-brass bg-brass/20 p-3 text-sm font-medium"
            role="alert"
            data-testid="invoice-update-warning"
          >
            The price changed after the Xero invoice was recorded. Update the invoice in Xero, then
            record it again here.
          </p>
        )}
        {(o.logisticsAttention ||
          o.overlapsWith.length > 0 ||
          o.paymentAttention ||
          bal !== "NONE") && (
          <ul className="mt-3 space-y-1 text-sm">
            {o.logisticsAttention && (
              <li className="rounded-lg bg-brass/20 p-2">
                Access or logistics need checking before this event.
              </li>
            )}
            {o.overlapsWith.length > 0 && (
              <li className="rounded-lg bg-brass/20 p-2">
                Overlaps in time with {o.overlapsWith.join(", ")}. This is only a planning flag.
              </li>
            )}
            {o.paymentAttention && (
              <li className="rounded-lg bg-destructive/10 p-2">
                Payment needs attention: the recorded payments don't add up as expected.
              </li>
            )}
            {bal === "OVERDUE" && (
              <li className="rounded-lg bg-destructive/10 p-2">The balance is overdue.</li>
            )}
            {bal === "SOON" && (
              <li className="rounded-lg bg-brass/20 p-2">The balance is due soon.</li>
            )}
          </ul>
        )}
      </div>

      {canManage ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Actions">
          {acts.edit && (
            <Button variant="outline" onClick={() => setDialog({ kind: "edit" })}>
              Edit details
            </Button>
          )}
          {acts.edit && (
            <Button variant="outline" onClick={() => setDialog({ kind: "menu" })}>
              Edit menu selections
            </Button>
          )}
          {acts.approve && <Button onClick={() => setDialog({ kind: "approve" })}>Approve</Button>}
          {acts.confirmCorporate && (
            <Button variant="outline" onClick={() => setDialog({ kind: "corporate" })}>
              Confirm corporate order
            </Button>
          )}
          {acts.requestDetails && (
            <Button variant="outline" onClick={() => setDialog({ kind: "request" })}>
              Request details
            </Button>
          )}
          {acts.returnToReview && (
            <Button variant="outline" onClick={() => setDialog({ kind: "return" })}>
              Return to review
            </Button>
          )}
          {acts.adjust && (
            <Button variant="outline" onClick={() => setDialog({ kind: "adjust" })}>
              Add adjustment
            </Button>
          )}
          {acts.invoice && (
            <Button variant="outline" onClick={() => setDialog({ kind: "invoice" })}>
              Record invoice
            </Button>
          )}
          {acts.reconcile && (
            <Button variant="outline" onClick={() => setDialog({ kind: "reconcile" })}>
              Reconcile payment
            </Button>
          )}
          {acts.complete && (
            <Button onClick={() => setDialog({ kind: "complete" })}>Mark completed</Button>
          )}
          {acts.decline && (
            <Button variant="outline" onClick={() => setDialog({ kind: "decline" })}>
              Decline
            </Button>
          )}
          {acts.cancel && (
            <Button variant="destructive" onClick={() => setDialog({ kind: "cancel" })}>
              Cancel order
            </Button>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          You can view this request. Changing it needs “Manage catering”.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Customer">
          <dl>
            <KV label="Name">{o.contactName}</KV>
            <KV label="Mobile">{formatSgPhone(o.contactMobile)}</KV>
            <KV label="Email">{o.contactEmail}</KV>
            <KV label="Account">{o.isLinkedCustomer ? "PU3 account" : "Guest"}</KV>
            {(o.onsiteContactName || o.onsiteContactMobile) && (
              <KV label="On-site contact">
                {[o.onsiteContactName, o.onsiteContactMobile].filter(Boolean).join(" · ")}
              </KV>
            )}
          </dl>
          {o.corporate && (
            <dl className="mt-3 border-t border-border pt-3">
              <KV label="Company">{o.companyName ?? "—"}</KV>
              {o.companyUen && <KV label="UEN">{o.companyUen}</KV>}
              {o.billingAddress && <KV label="Billing address">{o.billingAddress}</KV>}
              <KV label="Needs">{o.corporateNeeds.map(corporateNeedLabel).join(", ") || "—"}</KV>
              {o.poNumber && <KV label="PO number">{o.poNumber}</KV>}
              {o.quoteReference && <KV label="Quote reference">{o.quoteReference}</KV>}
              {o.paymentDueOn && <KV label="Payment due">{formatDateLong(o.paymentDueOn)}</KV>}
              {o.corporateNotes && <KV label="Procurement notes">{o.corporateNotes}</KV>}
            </dl>
          )}
        </Card>

        <Card title="Event and venue">
          <dl>
            <KV label="Date">{formatDateLong(o.eventDate)}</KV>
            <KV label="Serving">{formatTime12(o.serveTime)}</KV>
            <KV label="Collection">
              {formatTime12(o.collectionTime)}
              {o.collectionNextDay ? " (next day)" : ""}
            </KV>
            {o.eventType && <KV label="Event type">{o.eventType}</KV>}
            <KV label="Venue">{o.venueName}</KV>
            <KV label="Address">
              {o.venueAddress}
              {o.unitNumber ? `, ${o.unitNumber}` : ""}, Singapore {o.postalCode}
            </KV>
            <KV label="Setup">{setupLabel(o.setupType)}</KV>
            {(o.extraTables > 0 || o.extraChairs > 0 || o.setupOther) && (
              <KV label="Setup enquiries">
                {[
                  o.extraTables > 0 ? `${o.extraTables} extra tables` : null,
                  o.extraChairs > 0 ? `${o.extraChairs} extra chairs` : null,
                  o.setupOther,
                ]
                  .filter(Boolean)
                  .join("\n")}
              </KV>
            )}
          </dl>
          <dl
            aria-label="Access and logistics"
            className={cn(
              "mt-3 border-t border-border pt-3",
              o.logisticsAttention && "rounded-lg bg-brass/10 p-2",
            )}
          >
            <KV label="Direct lift">{yesNo(o.hasDirectLift)}</KV>
            <KV label="Unloading distance">{unloadingLabel(o.unloadingDistance)}</KV>
            <KV label="Difficult access">{yesNo(o.difficultAccess)}</KV>
            <KV label="Security check">{yesNo(o.securityCheck)}</KV>
            <KV label="Pass exchange">{yesNo(o.passExchange)}</KV>
            <KV label="Escort required">{yesNo(o.escortRequired)}</KV>
            {o.accessNotes && <KV label="Access notes">{o.accessNotes}</KV>}
          </dl>
        </Card>

        <Card title="Menu">
          {o.selections.length === 0 ? (
            <p className="text-muted-foreground">No selections.</p>
          ) : (
            <ul className="space-y-1">
              {o.selections.map((s) => (
                <li key={`${s.courseName}-${s.position}`} className="flex justify-between gap-4">
                  <span>
                    <span className="text-muted-foreground">{s.courseName}:</span> {s.optionName}
                  </span>
                  {s.surchargePerPaxCents !== 0 && (
                    <span className="tabular-nums">
                      {s.surchargePerPaxCents > 0 ? "+" : ""}
                      {formatCents(s.surchargePerPaxCents)}/pax
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Pricing">
          <dl>
            <KV label={`${o.packageName} (${formatCents(o.basePricePerPaxCents)}/pax × ${o.pax})`}>
              {formatCents(o.basePricePerPaxCents * o.pax)}
            </KV>
            {o.optionsPerPaxCents !== 0 && (
              <KV label="Option surcharges">{formatCents(o.optionsPerPaxCents * o.pax)}</KV>
            )}
            <KV label="Food subtotal">{formatCents(o.foodSubtotalCents)}</KV>
            <KV label="Setup and teardown">{formatCents(o.setupFeeCents)}</KV>
            <KV label="Adjustments">{formatCents(o.adjustmentsCents)}</KV>
            <KV label={`GST (${gstPercentLabel(o.gstRateBp)})`}>{formatCents(o.gstCents)}</KV>
            <KV label="Total incl. GST">
              <strong data-testid="admin-total">{formatCents(o.totalCents)}</strong>
            </KV>
            <KV label="Deposit (50%)">{formatCents(o.depositDueCents)}</KV>
            <KV label="Paid so far">{formatCents(o.paidCents)}</KV>
            {pay.kind === "OUTSTANDING" && (
              <KV label="Balance outstanding">{formatCents(pay.cents)}</KV>
            )}
            {pay.kind === "PAID_IN_FULL" && <KV label="Balance">Paid in full</KV>}
            {pay.kind === "OVERPAID" && (
              <KV label="Overpaid by">
                <strong className="text-destructive">{formatCents(pay.cents)}</strong>
              </KV>
            )}
            <KV label="Balance due by">{formatDateLong(o.balanceDueOn)}</KV>
            {o.priceLockedAt && <KV label="Price locked">{formatDateTime(o.priceLockedAt)}</KV>}
          </dl>
        </Card>

        <Card title="Xero invoice">
          <dl>
            <KV label="Invoice number">{o.xeroInvoiceNumber ?? "Not recorded"}</KV>
            <KV label="Recorded total">
              {o.xeroInvoiceTotalCents != null ? formatCents(o.xeroInvoiceTotalCents) : "—"}
            </KV>
            {o.invoiceRecordedAt && <KV label="Recorded">{formatDateTime(o.invoiceRecordedAt)}</KV>}
          </dl>
          {inv && (
            <p className="mt-2 rounded-lg bg-brass/20 p-2" role="status">
              {inv}.
            </p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Invoices are made in Xero by hand. This only records the number and total.
          </p>
        </Card>

        <Card title="Adjustments">
          {o.adjustments.length === 0 ? (
            <p className="text-muted-foreground">No adjustments.</p>
          ) : (
            <ul className="space-y-2">
              {o.adjustments.map((a) => (
                <li
                  key={a.id}
                  data-voided={a.voidedAt ? "true" : "false"}
                  className={cn("rounded-lg border border-border p-2", a.voidedAt && "opacity-60")}
                >
                  <div className="flex justify-between gap-3">
                    <span className={cn("font-medium", a.voidedAt && "line-through")}>
                      {a.label}
                    </span>
                    <span className={cn("tabular-nums", a.voidedAt && "line-through")}>
                      {formatCents(a.amountCents)}
                      {a.gstApplicable ? " + GST" : " (no GST)"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {ADJUSTMENT_KINDS.find((k) => k.id === a.kind)?.label ?? a.kind} · Internal
                    reason: {a.internalReason} · {a.createdBy ?? "PU3 staff"},{" "}
                    {formatDateTime(a.createdAt)}
                  </p>
                  {a.voidedAt && (
                    <p className="text-xs">
                      Voided by {a.voidedBy ?? "PU3 staff"}, {formatDateTime(a.voidedAt)}:{" "}
                      {a.voidReason}
                    </p>
                  )}
                  {!a.voidedAt && canManage && acts.adjust && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-1 h-8"
                      onClick={() => setDialog({ kind: "void", adjustmentId: a.id })}
                    >
                      Void
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Payment">
          <dl>
            <KV label="Status">{STAFF_PAYMENT_LABELS[o.paymentStatus]}</KV>
            <KV label="Recorded paid total">{formatCents(o.paidCents)}</KV>
            {o.paymentLastReconciledAt && (
              <KV label="Last reconciled">{formatDateTime(o.paymentLastReconciledAt)}</KV>
            )}
            {o.paymentLastMethod && <KV label="Method">{o.paymentLastMethod}</KV>}
            {o.paymentLastReference && <KV label="Reference">{o.paymentLastReference}</KV>}
            {o.paymentLastNote && <KV label="Note">{o.paymentLastNote}</KV>}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            Payments are recorded by hand as one running total of everything received so far.
          </p>
          {o.status === "CANCELLED" && (
            <p className="mt-2 rounded-lg bg-muted p-2" role="status">
              Cancellation outcome:{" "}
              {o.cancellationOutcome
                ? (CANCELLATION_OUTCOME_LABELS[o.cancellationOutcome] ?? o.cancellationOutcome)
                : "—"}
              . Amount payable: {formatCents(o.cancellationAmountPayableCents)}. This is a label
              only; nothing is refunded here.
            </p>
          )}
          {o.status === "DECLINED" && o.declineReason && (
            <p className="mt-2">Decline reason: {o.declineReason}</p>
          )}
        </Card>

        <Card title="Notes">
          <dl>
            <KV label="Customer notes">{o.customerNotes ?? "—"}</KV>
            <KV label="Internal notes">{o.internalNotes ?? "—"}</KV>
          </dl>
        </Card>
      </div>

      <Card title="Activity">
        {!o.timeline.available ? (
          <p className="text-muted-foreground">
            The activity history needs the “View audit log” permission.
          </p>
        ) : o.timeline.entries.length === 0 ? (
          <p className="text-muted-foreground">No activity recorded yet.</p>
        ) : (
          <ol className="space-y-2">
            {o.timeline.entries.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-3">
                <span className="text-muted-foreground">{formatDateTime(e.at)}</span>
                <span className="font-medium">{e.text}</span>
                <span className="text-muted-foreground">{e.actor}</span>
                {e.detail && <span className="basis-full text-muted-foreground">{e.detail}</span>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {dialog?.kind === "menu" && <MenuDialog />}
      {dialogProps && (
        <CateringActionDialog
          {...dialogProps.view}
          onClose={() => setDialog(null)}
          onSubmit={(v) => dialogProps.submit(v, { run, text, orNull, setNotice })()}
        />
      )}
    </div>
  );

  function MenuDialog() {
    if (catalogue.isPending) return null;
    const pkg = catalogue.data?.packages.find((p) => p.code === o!.packageCode);
    if (!pkg) {
      return (
        <CateringActionDialog
          title="Edit menu selections"
          description={
            <p>This package is no longer in the catalogue, so its dishes can't be edited here.</p>
          }
          fields={[]}
          initial={{}}
          submitLabel="Close"
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            setDialog(null);
            return { ok: true };
          }}
        />
      );
    }
    return (
      <CateringMenuEditor
        pkg={pkg}
        current={o!.selections}
        gstRateBp={catalogue.data!.pricing.gstRateBp}
        warning={needsRepriceWarning(o!) ? REPRICE_WARNING : null}
        onClose={() => setDialog(null)}
        onSave={(selections, reason) =>
          run(() => updateStaff({ data: { id: o!.id, changes: { selections }, reason } }))()
        }
      />
    );
  }

  // Each dialog's wording, fields and the call it makes. The database does the real checking.
  function buildDialog(
    d: { kind: DialogKind; adjustmentId?: string } | null,
    order: StaffCateringDetail,
  ) {
    if (!d || d.kind === "menu") return null;
    const id = order.id;
    const warn = needsRepriceWarning(order);
    type Helpers = {
      run: typeof run;
      text: typeof text;
      orNull: typeof orNull;
      setNotice: (s: string | null) => void;
    };
    type Spec = {
      view: {
        title: string;
        description: ReactNode;
        fields: readonly DialogField[];
        initial: DialogValues;
        submitLabel: string;
        destructive?: boolean;
        warn?: (v: DialogValues) => string | null;
      };
      submit: (v: DialogValues, h: Helpers) => () => Promise<StaffActionResult>;
    };
    const reasonField: DialogField = {
      name: "reason",
      label: "Reason",
      type: "textarea",
      required: true,
    };
    const noteField: DialogField = { name: "note", label: "Note", type: "textarea" };
    const money = (v: DialogValues, k: string) => dollarsToCents(String(v[k] ?? ""));
    const invalidAmount = (): StaffActionResult => ({
      ok: false,
      message: "Enter an amount like 12.50.",
    });

    switch (d.kind) {
      case "edit": {
        const f = (
          name: string,
          label: string,
          type: "text" | "date" | "time" | "number" | "textarea",
        ) => ({ name, label, type }) as DialogField;
        const fields: DialogField[] = [
          f("pax", "Pax", "number"),
          f("event_date", "Event date", "date"),
          f("serve_time", "Serving time", "time"),
          f("collection_time", "Collection time", "time"),
          { name: "collection_next_day", label: "Collect the next day", type: "checkbox" },
          f("venue_name", "Venue name", "text"),
          f("venue_address", "Venue address", "text"),
          f("postal_code", "Postal code", "text"),
          f("unit_number", "Unit number", "text"),
          f("contact_name", "Contact name", "text"),
          f("contact_email", "Contact email", "text"),
          f("contact_mobile", "Contact mobile", "text"),
          f("onsite_contact_name", "On-site contact name", "text"),
          f("onsite_contact_mobile", "On-site contact mobile", "text"),
          {
            name: "unloading_distance",
            label: "Unloading distance",
            type: "select",
            options: UNLOADING_DISTANCES.map((u) => ({ value: u.id, label: u.label })),
          },
          { name: "difficult_access", label: "Difficult access", type: "checkbox" },
          { name: "security_check", label: "Security check", type: "checkbox" },
          { name: "pass_exchange", label: "Pass exchange", type: "checkbox" },
          { name: "escort_required", label: "Escort required", type: "checkbox" },
          f("access_notes", "Access notes", "textarea"),
          f("internal_notes", "Internal notes", "textarea"),
          { ...reasonField, label: "Reason for this change" },
        ];
        const initial: DialogValues = {
          pax: String(order.pax),
          event_date: order.eventDate,
          serve_time: order.serveTime,
          collection_time: order.collectionTime,
          collection_next_day: order.collectionNextDay,
          venue_name: order.venueName,
          venue_address: order.venueAddress,
          postal_code: order.postalCode,
          unit_number: order.unitNumber ?? "",
          contact_name: order.contactName,
          contact_email: order.contactEmail,
          contact_mobile: order.contactMobile,
          onsite_contact_name: order.onsiteContactName ?? "",
          onsite_contact_mobile: order.onsiteContactMobile ?? "",
          unloading_distance: order.unloadingDistance,
          difficult_access: order.difficultAccess,
          security_check: order.securityCheck,
          pass_exchange: order.passExchange,
          escort_required: order.escortRequired,
          access_notes: order.accessNotes ?? "",
          internal_notes: order.internalNotes ?? "",
          reason: "",
        };
        return {
          view: {
            title: "Edit details",
            description: (
              <>
                {warn && <RepriceWarning />}
                <p>
                  Changes re-price the order where they affect the price. The database refuses
                  changes it doesn't allow (for example reducing pax after confirmation) and says
                  why.
                </p>
              </>
            ),
            fields,
            initial,
            submitLabel: "Save changes",
          },
          submit: (v, h) => () => {
            const changes: Record<string, unknown> = {};
            for (const [k, was] of Object.entries(initial)) {
              if (k === "reason") continue;
              const now = v[k];
              if (now === was) continue;
              if (k === "pax") changes[k] = Number(now);
              else if (typeof now === "boolean") changes[k] = now;
              else if (
                [
                  "unit_number",
                  "onsite_contact_name",
                  "onsite_contact_mobile",
                  "access_notes",
                  "internal_notes",
                ].includes(k)
              )
                changes[k] = h.orNull(v, k);
              else changes[k] = h.text(v, k);
            }
            if (Object.keys(changes).length === 0) {
              return Promise.resolve({
                ok: false,
                message: "Nothing has changed.",
              } as StaffActionResult);
            }
            return h.run(() =>
              updateStaff({
                data: { id, changes: changes as CateringChanges, reason: h.text(v, "reason") },
              }),
            )();
          },
        } satisfies Spec;
      }
      case "adjust":
        return {
          view: {
            title: "Add price adjustment",
            description: (
              <>
                {warn && <RepriceWarning />}
                <p>
                  Enter a positive amount before GST. A discount lowers the price; every other kind
                  adds to it. The label is shown to the customer; the reason stays internal.
                </p>
              </>
            ),
            fields: [
              {
                name: "kind",
                label: "Type",
                type: "select",
                options: ADJUSTMENT_KINDS.map((k) => ({ value: k.id, label: k.label })),
              },
              { name: "label", label: "Label shown to the customer", type: "text", required: true },
              { name: "amount", label: "Amount before GST ($)", type: "money", required: true },
              { name: "gst", label: "GST applies to this adjustment", type: "checkbox" },
              { ...reasonField, label: "Internal reason" },
            ],
            initial: { kind: "OTHER", label: "", amount: "", gst: true, reason: "" },
            submitLabel: "Add adjustment",
          },
          submit: (v, h) => () => {
            const cents = money(v, "amount");
            if (cents === null || cents <= 0) return Promise.resolve(invalidAmount());
            return h.run(() =>
              addAdjustment({
                data: {
                  id,
                  kind: String(v["kind"]) as AdjustmentKind,
                  label: h.text(v, "label"),
                  amountCents: cents,
                  gstApplicable: Boolean(v["gst"]),
                  reason: h.text(v, "reason"),
                },
              }),
            )();
          },
        } satisfies Spec;
      case "void":
        return {
          view: {
            title: "Void adjustment",
            description: (
              <>
                {warn && <RepriceWarning />}
                <p>
                  The adjustment stays on record, marked as voided, and the price is recalculated.
                </p>
              </>
            ),
            fields: [reasonField],
            initial: { reason: "" },
            submitLabel: "Void adjustment",
            destructive: true,
          },
          submit: (v, h) =>
            h.run(() =>
              voidAdjustment({
                data: { adjustmentId: d.adjustmentId ?? "", reason: h.text(v, "reason") },
              }),
            ),
        } satisfies Spec;
      case "request":
        return {
          view: {
            title: "Request details",
            description: (
              <p>
                Moves the request to “Waiting for the customer”. Your note is kept on the order.
              </p>
            ),
            fields: [
              { ...noteField, required: true, label: "What do you need from the customer?" },
            ],
            initial: { note: "" },
            submitLabel: "Request details",
          },
          submit: (v, h) => h.run(() => requestDetails({ data: { id, note: h.text(v, "note") } })),
        } satisfies Spec;
      case "return":
        return {
          view: {
            title: "Return to review",
            description: <p>Unlocks the price and puts the request back in the review queue.</p>,
            fields: [noteField],
            initial: { note: "" },
            submitLabel: "Return to review",
          },
          submit: (v, h) =>
            h.run(() => returnToReview({ data: { id, note: h.orNull(v, "note") } })),
        } satisfies Spec;
      case "approve":
        return {
          view: {
            title: "Approve this request?",
            description: (
              <p>
                Approving locks the price and moves the order toward the deposit and payment step.
                The customer will see that PU3 has approved the request.
              </p>
            ),
            fields: [noteField],
            initial: { note: "" },
            submitLabel: "Approve",
          },
          submit: (v, h) => h.run(() => approve({ data: { id, note: h.orNull(v, "note") } })),
        } satisfies Spec;
      case "invoice":
        return {
          view: {
            title: "Record Xero invoice",
            description: (
              <p>
                Enter the invoice number and total from Xero. Nothing is sent to Xero from here.
              </p>
            ),
            fields: [
              { name: "number", label: "Invoice number", type: "text", required: true },
              {
                name: "total",
                label: "Invoice total ($, including GST)",
                type: "money",
                required: true,
              },
            ],
            initial: {
              number: order.xeroInvoiceNumber ?? "",
              total: centsToInput(order.totalCents),
            },
            submitLabel: "Record invoice",
            warn: (v) => {
              const c = money(v, "total");
              return c !== null && c !== order.totalCents
                ? `This total (${formatCents(c)}) differs from the order total (${formatCents(order.totalCents)}).`
                : null;
            },
          },
          submit: (v, h) => () => {
            const cents = money(v, "total");
            if (cents === null) return Promise.resolve(invalidAmount());
            return h.run(() =>
              recordInvoice({
                data: { id, invoiceNumber: h.text(v, "number"), invoiceTotalCents: cents },
              }),
            )();
          },
        } satisfies Spec;
      case "corporate":
        return {
          view: {
            title: "Confirm corporate order",
            description: (
              <>
                <p>
                  This confirms the order on the company's approved credit terms. It skips the
                  standard 50% deposit step. Only use it once credit terms are agreed.
                </p>
              </>
            ),
            fields: [
              { name: "due", label: "Payment due date", type: "date", required: true },
              { name: "quote", label: "Quote reference", type: "text" },
              { name: "po", label: "PO number", type: "text" },
              { name: "signed", label: "Signed approval received on", type: "date" },
              noteField,
            ],
            initial: {
              due: order.paymentDueOn ?? "",
              quote: order.quoteReference ?? "",
              po: order.poNumber ?? "",
              signed: "",
              note: "",
            },
            submitLabel: "Confirm on credit terms",
          },
          submit: (v, h) =>
            h.run(() =>
              confirmCorporate({
                data: {
                  id,
                  paymentDueOn: h.text(v, "due"),
                  quoteReference: h.orNull(v, "quote"),
                  poNumber: h.orNull(v, "po"),
                  signedApprovalOn: h.orNull(v, "signed"),
                  note: h.orNull(v, "note"),
                },
              }),
            ),
        } satisfies Spec;
      case "reconcile":
        return {
          view: {
            title: "Reconcile payment",
            description: (
              <p>
                Enter the <strong>total received so far</strong>, across every payment, not just the
                latest one. It replaces the recorded total. This is manual: no payment is taken
                here. Reaching the 50% deposit confirms the order.
              </p>
            ),
            fields: [
              { name: "paid", label: "Total received so far ($)", type: "money", required: true },
              { name: "method", label: "Method (e.g. bank transfer)", type: "text" },
              { name: "reference", label: "Payment reference", type: "text" },
              noteField,
            ],
            initial: { paid: centsToInput(order.paidCents), method: "", reference: "", note: "" },
            submitLabel: "Save paid total",
          },
          submit: (v, h) => () => {
            const cents = money(v, "paid");
            if (cents === null) return Promise.resolve(invalidAmount());
            return h.run(() =>
              reconcile({
                data: {
                  id,
                  paidCents: cents,
                  method: h.orNull(v, "method"),
                  reference: h.orNull(v, "reference"),
                  note: h.orNull(v, "note"),
                },
              }),
            )();
          },
        } satisfies Spec;
      case "complete":
        return {
          view: {
            title: "Mark completed",
            description: <p>Use this after the event has been served and collected.</p>,
            fields: [
              { name: "signed", label: "Delivery order signed on", type: "date" },
              noteField,
            ],
            initial: { signed: "", note: "" },
            submitLabel: "Mark completed",
          },
          submit: (v, h) =>
            h.run(() =>
              complete({
                data: {
                  id,
                  deliveryOrderSignedOn: h.orNull(v, "signed"),
                  note: h.orNull(v, "note"),
                },
              }),
            ),
        } satisfies Spec;
      case "decline":
        return {
          view: {
            title: "Decline this request",
            description: <p>The customer sees that PU3 couldn't accept the request.</p>,
            fields: [reasonField],
            initial: { reason: "" },
            submitLabel: "Decline request",
            destructive: true,
          },
          submit: (v, h) => h.run(() => decline({ data: { id, reason: h.text(v, "reason") } })),
        } satisfies Spec;
      case "cancel":
        return {
          view: {
            title: "Cancel this order",
            description: (
              <p>
                The database works out the cancellation outcome and any amount payable from its own
                rules. It is shown after cancelling. It is a label only: nothing is refunded here.
              </p>
            ),
            fields: [reasonField],
            initial: { reason: "" },
            submitLabel: "Cancel order",
            destructive: true,
          },
          submit: (v, h) =>
            h.run(
              () => cancel({ data: { id, reason: h.text(v, "reason") } }),
              (r) => {
                if (r.ok) {
                  const label = r.outcome
                    ? (CANCELLATION_OUTCOME_LABELS[r.outcome] ?? r.outcome)
                    : null;
                  h.setNotice(
                    label
                      ? `Cancelled. Outcome: ${label}. Amount payable: ${formatCents(r.amountPayableCents ?? 0)}.`
                      : "Cancelled.",
                  );
                }
              },
            ),
        } satisfies Spec;
    }
  }
}
