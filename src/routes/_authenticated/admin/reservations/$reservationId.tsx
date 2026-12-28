import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, FileText } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { NoPermission } from "@/components/admin/admin-shell";
import { ApproveReservationDialog } from "@/components/admin/approve-reservation-dialog";
import { RESERVATION_TODOS_KEY } from "@/components/admin/reservation-todos";
import { ReservationStatusBadge } from "@/components/reservations/status-badge";
import { useNow } from "@/components/reservations/use-now";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSgPhone } from "@/lib/account";
import { formatDateLong, formatDateTime, formatTime12 } from "@/lib/reservations";
import {
  approveReservationReview,
  getReservationDetail,
  openDepositProof,
  rejectReservationDeposit,
  rejectReservationReview,
  verifyReservationDeposit,
} from "@/lib/staff-reservations.functions";
import {
  STAFF_OUTCOME_LABELS,
  staffDepositLabel,
  staffHoldState,
  type StaffActionResult,
  type StaffReservationDetail,
} from "@/lib/staff-reservations";
import { formatSGD } from "@/lib/tingkat";

export const Route = createFileRoute("/_authenticated/admin/reservations/$reservationId")({
  head: () => ({
    meta: [
      { title: "Reservation — PU3 Operations System" },
      { name: "description", content: "Reservation details for PU3 Restaurant staff." },
      { property: "og:title", content: "Reservation — PU3 Operations System" },
      { property: "og:description", content: "Reservation details for PU3 Restaurant staff." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ReservationDetailPage,
});

const idSchema = z.string().uuid();

function ReservationDetailPage() {
  const { reservationId } = Route.useParams();
  const valid = idSchema.safeParse(reservationId).success;
  const load = useServerFn(getReservationDetail);
  const query = useQuery({
    queryKey: ["admin-reservation", reservationId],
    queryFn: () => load({ data: { id: reservationId } }),
    enabled: valid,
  });
  const back = (
    <Link
      to="/admin/reservations"
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Reservations
    </Link>
  );

  if (!valid)
    return (
      <div>
        {back}
        <p className="text-muted-foreground">This reservation isn't available.</p>
      </div>
    );
  if (query.isPending) return <p className="text-muted-foreground">Loading reservation…</p>;
  if (!query.data) {
    return (
      <div>
        {back}
        <p className="text-destructive">This reservation didn't load.</p>
        <Button className="mt-3" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!query.data.allowed) return <NoPermission what="reservations" />;
  const r = query.data.reservation;
  if (!r)
    return (
      <div>
        {back}
        <p className="text-muted-foreground">This reservation isn't available.</p>
      </div>
    );

  return (
    <div className="space-y-6">
      <div>
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-2xl font-semibold sm:text-3xl">{r.reference}</h1>
          <ReservationStatusBadge status={r.status} />
        </div>
        <p className="mt-1 text-muted-foreground">
          {formatDateLong(r.date)} · {formatTime12(r.startTime)}–{formatTime12(r.endTime)} · {r.pax}{" "}
          guests
        </p>
      </div>

      <Actions r={r} canManage={query.data.canManage} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Customer">
          <Row label="Name">{r.name}</Row>
          <Row label="Email">{r.email ?? "—"}</Row>
          <Row label="Mobile">{r.mobile ? formatSgPhone(r.mobile) : "—"}</Row>
          <Row label="Account">{r.isLinkedCustomer ? "Linked PU3 account" : "Guest"}</Row>
          <Row label="Booked by">{r.createdBy}</Row>
        </Panel>

        <Panel title="Booking">
          <Row label="Reference">
            <span className="font-mono">{r.reference}</span>
          </Row>
          <Row label="Date">{formatDateLong(r.date)}</Row>
          <Row label="Time">
            {formatTime12(r.startTime)} – {formatTime12(r.endTime)}
          </Row>
          <Row label="Guests">{r.pax}</Row>
          <Row label="Status">
            <ReservationStatusBadge status={r.status} />
          </Row>
          <Row label="Food preorder">
            {r.requiresPreorder
              ? "Required (6:15 PM or later)"
              : r.startTime === "18:00"
                ? "Optional"
                : "Not needed"}
          </Row>
        </Panel>

        <Panel title="Deposit">
          <Row label="Deposit">
            {r.requiresDeposit ? `${formatSGD(r.depositAmountCents)} required` : "Not required"}
          </Row>
          {r.requiresDeposit && (
            <>
              <Row label="Status">{staffDepositLabel(r)}</Row>
              <Row label="Proof file">{r.hasDepositProof ? "Uploaded" : "None yet"}</Row>
              <Row label="Transaction ref.">{r.transactionReference ?? "—"}</Row>
              <Row label="Submitted">{when(r.depositSubmittedAt)}</Row>
              <Row label="Verified">
                {r.depositVerifiedAt
                  ? `${formatDateTime(r.depositVerifiedAt)} by ${r.depositVerifiedBy ?? "PU3 staff"}`
                  : "—"}
              </Row>
            </>
          )}
          {r.hasDepositProof && (
            <div className="p-3">
              <ProofViewer id={r.id} kind={r.depositProofKind} />
            </div>
          )}
        </Panel>

        <Panel title="Timing">
          <HoldRow r={r} />
          <Row label="Review hold released">{when(r.reviewHoldReleasedAt)}</Row>
          <Row label="Reviewed">
            {r.reviewedAt
              ? `${formatDateTime(r.reviewedAt)} by ${r.reviewedBy ?? "PU3 staff"}`
              : "—"}
          </Row>
          {r.reviewReason && <Row label="Staff note">{r.reviewReason}</Row>}
          <Row label="Created">{formatDateTime(r.createdAt)}</Row>
          <Row label="Last updated">{formatDateTime(r.updatedAt)}</Row>
        </Panel>

        {r.cancelledAt && (
          <Panel title="Cancellation">
            <Row label="Cancelled by">{r.cancelledBy}</Row>
            <Row label="When">{formatDateTime(r.cancelledAt)}</Row>
            <Row label="Reason">{r.cancellationReason ?? "—"}</Row>
            <Row label="Deposit outcome">
              {r.cancellationOutcome
                ? STAFF_OUTCOME_LABELS[r.cancellationOutcome]
                : "Not recorded (staff cancellation)"}
            </Row>
            <p className="p-3 text-xs text-muted-foreground">
              Outcome is a label only. No refund or credit note is created by this system.
            </p>
          </Panel>
        )}

        <Panel title="Notes">
          <Row label="Customer notes">
            <span className="whitespace-pre-line">{r.customerNotes ?? "—"}</span>
          </Row>
          <Row label="Internal notes">
            <span className="whitespace-pre-line">{r.internalNotes ?? "—"}</span>
          </Row>
        </Panel>
      </div>
    </div>
  );
}

function when(iso: string | null) {
  return iso ? formatDateTime(iso) : "—";
}

function HoldRow({ r }: { r: StaffReservationDetail }) {
  const now = useNow(true, 15_000);
  const hold = staffHoldState(r, now);
  return (
    <Row label="Hold">
      {hold ? (
        <span className={hold.held ? undefined : "font-semibold text-destructive"}>
          {hold.label}
          {r.holdExpiresAt ? ` (until ${formatDateTime(r.holdExpiresAt)})` : ""}
        </span>
      ) : (
        "—"
      )}
    </Row>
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
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 p-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}

// ===== Proof viewer: bytes come from the server; no storage link ever reaches the page =====

function ProofViewer({
  id,
  kind,
}: {
  id: string;
  kind: StaffReservationDetail["depositProofKind"];
}) {
  const open = useServerFn(openDepositProof);
  const [file, setFile] = useState<{ url: string; type: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url);
    },
    [file],
  );

  const show = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await open({ data: { id } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const bytes = Uint8Array.from(atob(result.base64), (ch) => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: result.contentType }));
      setFile({ url, type: result.contentType, name: result.fileName });
    } catch {
      setError("The payment proof couldn't be opened. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" onClick={show} disabled={busy}>
        <FileText className="size-4" aria-hidden="true" />
        {busy ? "Opening…" : "View payment proof"}
      </Button>
      {error && (
        <p className="mt-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Dialog open={file !== null} onOpenChange={(o) => !o && setFile(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Payment proof</DialogTitle>
            <DialogDescription>
              Check the amount, date and recipient before verifying.
            </DialogDescription>
          </DialogHeader>
          {file && kind === "image" && (
            <img
              src={file.url}
              alt="Uploaded payment proof"
              className="max-h-[70vh] w-full rounded object-contain"
            />
          )}
          {file && kind === "pdf" && (
            <iframe
              title="Uploaded payment proof"
              src={file.url}
              className="h-[70vh] w-full rounded border"
            />
          )}
          {file && kind !== "image" && kind !== "pdf" && (
            <p className="text-sm text-muted-foreground">
              This file type (for example HEIC) may not preview in the browser. Download it to view.
            </p>
          )}
          <DialogFooter>
            {file && (
              <Button asChild variant="outline">
                <a href={file.url} download={file.name}>
                  Download
                </a>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ===== Actions: only what the current status allows, only for reservations.manage =====

type Dialogs = "approve" | "reject" | "verify" | "reject-deposit" | null;

function Actions({ r, canManage }: { r: StaffReservationDetail; canManage: boolean }) {
  const queryClient = useQueryClient();
  const approve = useServerFn(approveReservationReview);
  const reject = useServerFn(rejectReservationReview);
  const verify = useServerFn(verifyReservationDeposit);
  const rejectDeposit = useServerFn(rejectReservationDeposit);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [text, setText] = useState("");
  const [allowResubmission, setAllowResubmission] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(r.status === "PENDING_REVIEW", 15_000);

  const mutation = useMutation({
    mutationFn: async ({
      kind,
      note = null,
    }: {
      kind: Exclude<Dialogs, null>;
      note?: string | null;
    }): Promise<StaffActionResult> => {
      switch (kind) {
        case "approve":
          // The same approval call as before; the dialog only gates when it is sent.
          return approve({ data: { id: r.id, note } });
        case "reject":
          return reject({ data: { id: r.id, reason: text } });
        case "verify":
          return verify({ data: { id: r.id } });
        case "reject-deposit":
          return rejectDeposit({ data: { id: r.id, reason: text, allowResubmission } });
      }
    },
    onSuccess: async (result, { kind }) => {
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success(
        {
          approve: "Approved — the customer now has 15 minutes to pay the deposit",
          reject: "Request declined",
          verify: "Deposit verified — booking confirmed",
          "reject-deposit": "Deposit proof rejected",
        }[kind],
      );
      setDialog(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-reservation", r.id] }),
        queryClient.invalidateQueries({ queryKey: ["admin-reservations"] }),
        queryClient.invalidateQueries({ queryKey: RESERVATION_TODOS_KEY }),
      ]);
    },
    onError: () => setError("That didn't work. Please refresh and try again."),
  });

  const openDialog = (d: Exclude<Dialogs, null>) => {
    setText("");
    setError(null);
    setAllowResubmission(true);
    setDialog(d);
  };

  const available: {
    id: Exclude<Dialogs, null>;
    label: string;
    variant?: "outline" | "destructive";
  }[] = [];
  if (r.status === "PENDING_REVIEW") {
    available.push(
      { id: "approve", label: "Approve" },
      { id: "reject", label: "Reject", variant: "outline" },
    );
  } else if (r.status === "LARGE_PARTY_INQUIRY") {
    available.push({ id: "reject", label: "Decline inquiry", variant: "outline" });
  } else if (r.status === "DEPOSIT_SUBMITTED") {
    available.push(
      { id: "verify", label: "Verify deposit" },
      { id: "reject-deposit", label: "Reject proof", variant: "outline" },
    );
  }

  const hold = staffHoldState(r, now);
  const lapsedReview = r.status === "PENDING_REVIEW" && hold && !hold.held;

  if (available.length === 0 && !lapsedReview) return null;

  return (
    <section aria-label="Actions" className="rounded-lg border border-brass bg-brass/10 p-4">
      {r.status === "PENDING_REVIEW" && (
        <p className="text-sm">
          {hold?.held
            ? `Request for ${r.pax} guests. ${hold.label}.`
            : `Request for ${r.pax} guests. The 60-minute hold has lapsed, so capacity will be re-checked when you approve; approval fails if the seats were taken.`}
        </p>
      )}
      {r.status === "DEPOSIT_SUBMITTED" && (
        <p className="text-sm">
          Open the payment proof and check it before verifying. Seats stay held meanwhile.
        </p>
      )}
      {r.status === "LARGE_PARTY_INQUIRY" && (
        <p className="text-sm">
          Large parties are arranged with the customer directly. There's no online approval for
          these yet.
        </p>
      )}
      {canManage ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {available.map((a) => (
            <Button key={a.id} variant={a.variant} onClick={() => openDialog(a.id)}>
              {a.label}
            </Button>
          ))}
        </div>
      ) : (
        available.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            You can view this reservation. Actions need the “Manage reservations” permission.
          </p>
        )
      )}

      <ApproveReservationDialog
        reservation={r}
        open={dialog === "approve"}
        origin={typeof window === "undefined" ? "" : window.location.origin}
        pending={mutation.isPending}
        error={error}
        onOpenChange={(o) => !o && setDialog(null)}
        onApprove={(note) => {
          setError(null);
          mutation.mutate({ kind: "approve", note });
        }}
      />

      <Dialog
        open={dialog !== null && dialog !== "approve"}
        onOpenChange={(o) => !o && !mutation.isPending && setDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "reject" && `Decline ${r.reference}?`}
              {dialog === "verify" && `Verify the deposit for ${r.reference}?`}
              {dialog === "reject-deposit" && `Reject the payment proof for ${r.reference}?`}
            </DialogTitle>
            <DialogDescription>
              {dialog === "reject" &&
                "The customer's request is closed and its seats are released."}
              {dialog === "verify" &&
                "The booking becomes confirmed. Make sure you've checked the payment proof."}
              {dialog === "reject-deposit" &&
                "Tell the customer why. You can give them a fresh 15 minutes to upload a new proof, or close the booking."}
            </DialogDescription>
          </DialogHeader>
          {(dialog === "reject" || dialog === "reject-deposit") && (
            <div>
              <Label htmlFor="action-text">Reason (required)</Label>
              <Textarea
                id="action-text"
                className="mt-1.5"
                maxLength={500}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
          )}
          {dialog === "reject-deposit" && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={allowResubmission}
                onChange={(e) => setAllowResubmission(e.target.checked)}
              />
              Let the customer upload a new proof (15 more minutes)
            </label>
          )}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={mutation.isPending}>
              Back
            </Button>
            <Button
              variant={
                dialog === "reject" || dialog === "reject-deposit" ? "destructive" : "default"
              }
              disabled={
                mutation.isPending ||
                ((dialog === "reject" || dialog === "reject-deposit") && text.trim() === "")
              }
              onClick={() => dialog && mutation.mutate({ kind: dialog })}
            >
              {mutation.isPending ? "Saving…" : "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
