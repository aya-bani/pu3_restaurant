import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Clock, Hourglass, Info } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  canCustomerCancel,
  depositPhrase,
  cancellationPreview,
  effectiveStatus,
  formatCountdown,
  formatDateLong,
  formatTime12,
  holdRemainingMs,
  outcomeMessage,
  OUTCOME_LABELS,
  preorderMessage,
  reviewHoldActive,
  type CustomerReservation,
} from "@/lib/reservations";
import {
  cancelGuestReservation,
  cancelMyReservation,
  getMyReservation,
  lookupReservation,
} from "@/lib/reservations.functions";
import { formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";
import { MY_RESERVATIONS_KEY, reservationKey, type ReservationAccess } from "./access";
import { DepositInstructions } from "./deposit-instructions";
import { DepositProofForm } from "./deposit-proof-form";
import { ReservationStatusBadge } from "./status-badge";
import { useNow } from "./use-now";

/** Keeps one booking fresh from the database, starting from what the caller already has. */
export function useLiveReservation(initial: CustomerReservation, access: ReservationAccess) {
  const queryClient = useQueryClient();
  const lookup = useServerFn(lookupReservation);
  const mine = useServerFn(getMyReservation);
  const key = reservationKey(initial.reference);
  const query = useQuery({
    queryKey: key,
    initialData: initial,
    staleTime: 15_000,
    queryFn: async () => {
      const found =
        access.kind === "guest"
          ? (
              await lookup({
                data: { reference: initial.reference, mobile: access.mobile, email: access.email },
              })
            ).reservation
          : (await mine({ data: { reference: initial.reference } })).reservation;
      // A booking never disappears; keep what we had if a refresh comes back empty.
      return found ?? queryClient.getQueryData<CustomerReservation>(key) ?? initial;
    },
  });
  return {
    reservation: query.data,
    refreshing: query.isFetching,
    refresh: () => query.refetch(),
    replace: (r: CustomerReservation) => {
      queryClient.setQueryData(key, r);
      if (access.kind === "mine") {
        void queryClient.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY });
      }
    },
  };
}

/** Everything a customer can see and do with one booking. */
export function ReservationDetails({
  initial,
  access,
  justCreated = false,
}: {
  initial: CustomerReservation;
  access: ReservationAccess;
  justCreated?: boolean;
}) {
  const { reservation: r, refresh, replace } = useLiveReservation(initial, access);
  const holding =
    (r.status === "AWAITING_DEPOSIT" || r.status === "PENDING_REVIEW") && r.holdExpiresAt != null;
  const now = useNow(holding);
  const status = effectiveStatus(r, now);
  const remaining = holdRemainingMs(r.holdExpiresAt, now);

  // When a hold runs out on screen, ask the database what is true now.
  const refreshedFor = useRef<string | null>(null);
  useEffect(() => {
    if (holding && remaining === 0 && refreshedFor.current !== r.holdExpiresAt) {
      refreshedFor.current = r.holdExpiresAt;
      void refresh();
    }
  }, [holding, remaining, r.holdExpiresAt, refresh]);

  const preorder = preorderMessage(r.startTime, r.requiresPreorder);

  return (
    <article
      aria-label={`Reservation ${r.reference}`}
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
    >
      <header className="border-b border-border bg-primary/5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Reservation reference
          </p>
          <ReservationStatusBadge status={status} />
        </div>
        <p className="mt-1 font-mono text-2xl font-bold tracking-wider text-primary sm:text-3xl">
          {r.reference}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Keep this reference. You'll need it with your mobile and email to find this booking.
        </p>
      </header>

      <div className="space-y-5 p-5 sm:p-6">
        <StatusMessage
          r={r}
          status={status}
          remaining={remaining}
          now={now}
          justCreated={justCreated}
        />

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
          <Fact label="Date" wide>
            {formatDateLong(r.date)}
          </Fact>
          <Fact label="Time">
            {formatTime12(r.startTime)} – {formatTime12(r.endTime)}
          </Fact>
          <Fact label="Guests">{r.pax}</Fact>
          <Fact label="Name">{r.name}</Fact>
          {r.requiresDeposit && (
            <Fact label="Deposit">
              {formatSGD(r.depositAmountCents)} · {depositLabel(r.depositStatus)}
            </Fact>
          )}
        </dl>

        {preorder && (
          <Note icon={<Info className="size-4" />} tone={r.requiresPreorder ? "brass" : "muted"}>
            {preorder}
          </Note>
        )}

        {r.customerNotes && (
          <div className="text-sm">
            <p className="text-muted-foreground">Your notes</p>
            <p className="mt-0.5 whitespace-pre-line">{r.customerNotes}</p>
          </div>
        )}

        {status === "AWAITING_DEPOSIT" && remaining > 0 && (
          <section
            aria-labelledby={`deposit-${r.reference}`}
            className="rounded-xl border border-brass/60 bg-brass/10 p-4 sm:p-5"
          >
            <h2 id={`deposit-${r.reference}`} className="text-lg font-semibold">
              Pay the {formatSGD(r.depositAmountCents)} deposit
            </h2>
            <p className="mt-1 text-sm">
              Pay the {formatSGD(r.depositAmountCents)} deposit to PU3 by PayNow or OCBC bank
              transfer, then upload your payment screenshot or PDF here before the timer ends.
            </p>
            <Countdown ms={remaining} />
            <DepositInstructions reservation={r} />
            <div className="mt-4">
              <DepositProofForm
                reservation={r}
                access={access}
                onSubmitted={(next) => {
                  replace(next);
                  toast.success("Payment proof received");
                }}
                onUnavailable={() => void refresh()}
              />
            </div>
          </section>
        )}

        <CancelSection r={r} access={access} now={now} onCancelled={replace} />
      </div>
    </article>
  );
}

function depositLabel(status: string): string {
  switch (status) {
    case "PENDING":
      return "waiting for payment proof";
    case "SUBMITTED":
      return "proof received, being checked";
    case "VERIFIED":
      return "received";
    case "REJECTED":
      return "not accepted";
    default:
      return "not required";
  }
}

function StatusMessage({
  r,
  status,
  remaining,
  now,
  justCreated,
}: {
  r: CustomerReservation;
  status: CustomerReservation["status"];
  remaining: number;
  now: number;
  justCreated: boolean;
}) {
  switch (status) {
    case "CONFIRMED":
      return (
        <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
          {justCreated ? "You're booked — your table is confirmed. " : "Your table is confirmed. "}
          {r.depositStatus === "VERIFIED"
            ? "Your deposit has been received. "
            : "No deposit is needed. "}
          We look forward to seeing you.
        </Note>
      );
    case "AWAITING_DEPOSIT":
      return (
        <Note icon={<Hourglass className="size-5" />} tone="brass" strong>
          Your table is held for {formatCountdown(remaining)} while you pay the deposit. It isn't
          confirmed until PU3 verifies your payment.
        </Note>
      );
    case "DEPOSIT_SUBMITTED":
      return (
        <Note icon={<CheckCircle2 className="size-5" />} tone="good" strong>
          Payment proof received. PU3 will verify your deposit. Your table stays held while we
          check.
        </Note>
      );
    case "PENDING_REVIEW":
      return (
        <Note icon={<Clock className="size-5" />} tone="muted" strong>
          Your reservation request is being reviewed by PU3. It is not confirmed yet.{" "}
          {reviewHoldActive(r, now) ? (
            <>
              We're holding seats for you for the next {Math.ceil(remaining / 60_000)} minutes while
              we review.
            </>
          ) : (
            <>
              Our provisional seat hold has ended, but your request is still with PU3 — we'll check
              availability again before approving.
            </>
          )}{" "}
          If we approve it, you'll be asked to pay a {depositPhrase(r.depositAmountCents)} within 15
          minutes to secure the table.
        </Note>
      );
    case "LARGE_PARTY_INQUIRY":
      return (
        <Note icon={<Info className="size-5" />} tone="muted" strong>
          Thank you — groups of more than 50 need a manual review. PU3 will contact you to arrange
          your booking. This is an inquiry, not a confirmed booking.
        </Note>
      );
    case "EXPIRED":
      return (
        <Note icon={<AlertTriangle className="size-5" />} tone="warn" strong>
          Your reservation hold has expired, so the seats are no longer held for you.{" "}
          <Link to="/reserve" className="font-semibold underline underline-offset-4">
            Make a new booking
          </Link>
          .
        </Note>
      );
    case "CANCELLED":
      return (
        <Note icon={<Info className="size-5" />} tone="muted" strong>
          This reservation was cancelled.
          {r.cancellationOutcome && (
            <>
              {" "}
              <span className="font-semibold">{OUTCOME_LABELS[r.cancellationOutcome]}.</span>{" "}
              {outcomeMessage(r.cancellationOutcome, r.depositAmountCents)}
            </>
          )}
        </Note>
      );
    case "REJECTED":
      return (
        <Note icon={<Info className="size-5" />} tone="muted" strong>
          Sorry — PU3 couldn't accept this booking request. Please contact us or try another date or
          time.
        </Note>
      );
  }
}

function Countdown({ ms }: { ms: number }) {
  return (
    <p className="mt-3 flex items-baseline gap-2" role="timer" aria-live="off">
      <span className="text-sm text-muted-foreground">Time left</span>
      <span className="font-mono text-3xl font-bold tabular-nums text-brass-foreground">
        {formatCountdown(ms)}
      </span>
    </p>
  );
}

function CancelSection({
  r,
  access,
  now,
  onCancelled,
}: {
  r: CustomerReservation;
  access: ReservationAccess;
  now: number;
  onCancelled: (r: CustomerReservation) => void;
}) {
  const cancelGuest = useServerFn(cancelGuestReservation);
  const cancelMine = useServerFn(cancelMyReservation);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canCustomerCancel(r, now)) return null;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const input = { reference: r.reference, reason: reason.trim() || null };
      const result =
        access.kind === "guest"
          ? await cancelGuest({ data: { ...input, mobile: access.mobile, email: access.email } })
          : await cancelMine({ data: input });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onCancelled(result.reservation);
      setOpen(false);
      toast.success("Your reservation is cancelled");
    } catch {
      setError("We couldn't cancel just now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-t border-border pt-4">
      <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
        Cancel reservation
      </Button>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel reservation {r.reference}?</AlertDialogTitle>
            <AlertDialogDescription>
              {formatDateLong(r.date)} at {formatTime12(r.startTime)} for {r.pax}{" "}
              {r.pax === 1 ? "guest" : "guests"}. {cancellationPreview(r, now)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div>
            <Label htmlFor={`reason-${r.reference}`}>
              Reason <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id={`reason-${r.reference}`}
              className="mt-1.5"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep reservation</AlertDialogCancel>
            <Button variant="destructive" onClick={confirm} disabled={busy}>
              {busy ? "Cancelling…" : "Yes, cancel"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn(wide && "col-span-2")}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

const NOTE_TONES = {
  good: "border-primary/30 bg-primary/5 text-foreground [&_svg]:text-primary",
  brass: "border-brass/60 bg-brass/10 text-foreground [&_svg]:text-brass-foreground",
  muted: "border-border bg-muted/50 text-foreground [&_svg]:text-muted-foreground",
  warn: "border-destructive/40 bg-destructive/5 text-foreground [&_svg]:text-destructive",
};

export function Note({
  icon,
  tone,
  strong,
  children,
}: {
  icon: ReactNode;
  tone: keyof typeof NOTE_TONES;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role={strong ? "status" : undefined}
      className={cn(
        "flex gap-3 rounded-xl border p-3.5 text-sm leading-relaxed",
        strong && "text-[0.95rem]",
        NOTE_TONES[tone],
      )}
    >
      <span className="mt-0.5 shrink-0" aria-hidden="true">
        {icon}
      </span>
      <div>{children}</div>
    </div>
  );
}
