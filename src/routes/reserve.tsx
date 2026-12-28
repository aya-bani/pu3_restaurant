import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Clock, Minus, Plus, UserRound, Users } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { MY_ACCOUNT_KEY } from "@/components/account/address-book";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import type { ReservationAccess } from "@/components/reservations/access";
import { rememberBooking } from "@/components/reservations/remembered-booking";
import { Note } from "@/components/reservations/reservation-details";
import { PageHero } from "@/components/page-hero";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { useSessionState } from "@/components/use-session-state";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { lovable } from "@/integrations/lovable";
import { formatSgPhone } from "@/lib/account";
import { getMyAccount } from "@/lib/account.functions";
import { rememberAfterSignIn } from "@/lib/after-sign-in";
import { PHOTOS } from "@/lib/food-photos";
import {
  availabilityLevel,
  BOOKING_TIMES,
  bookingKind,
  bookingWindow,
  formatDateLong,
  formatTime12,
  guestDetailsSchema,
  isoDate,
  localDate,
  preorderMessage,
  reasonMessage,
  RECOMMENDED_TIMES,
  type Availability,
  type BookingKind,
  type CustomerReservation,
  type GuestDetails,
} from "@/lib/reservations";
import {
  checkReservationAvailability,
  createGuestReservation,
  createMyReservation,
  getClosedReservationDates,
} from "@/lib/reservations.functions";
import { fieldErrors, formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/reserve")({
  head: () => ({
    meta: [
      { title: "Reserve a table — PU3 Restaurant" },
      {
        name: "description",
        content:
          "Book a table at PU3 Restaurant, Singapore. Lunch and dinner, up to 3 months ahead.",
      },
      { property: "og:title", content: "Reserve a table — PU3 Restaurant" },
      {
        property: "og:description",
        content:
          "Book a table at PU3 Restaurant, Singapore. Lunch and dinner, up to 3 months ahead.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ReservePage,
});

type Identity =
  | { kind: "account"; name: string; email: string; mobile: string }
  | { kind: "guest"; details: GuestDetails };

function ReservePage() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader
        action={
          <Link
            to="/reservation"
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Find my booking
          </Link>
        }
      />
      <PageHero
        title="Reserve a table"
        lead="Lunch and dinner from 10:30 AM, last booking 7:30 PM. Each table is yours for 90 minutes."
        photo={PHOTOS.platterBasic}
      />
      <main className="mx-auto w-full max-w-5xl min-h-[50vh] flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {identity ? (
          <BookingStep
            identity={identity}
            onChangeIdentity={() => setIdentity(null)}
            onCreated={(c) => {
              rememberBooking({ ...c, justCreated: true });
              void navigate({ to: "/reservation", search: { ref: c.reservation.reference } });
            }}
          />
        ) : (
          <div className="mx-auto max-w-3xl">
            <IdentityStep onChoose={setIdentity} />
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

// ===== Step 1: who is booking =====

function IdentityStep({ onChoose }: { onChoose: (i: Identity) => void }) {
  const session = useSessionState();
  const [guest, setGuest] = useState(false);

  if (session === "checking") return <p className="text-muted-foreground">Loading…</p>;
  if (guest) return <GuestDetailsForm onBack={() => setGuest(false)} onDone={onChoose} />;
  if (session === "signed-in") {
    return <SignedInChoice onChoose={onChoose} onGuest={() => setGuest(true)} />;
  }
  return <SignedOutChoice onGuest={() => setGuest(true)} />;
}

function StepCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-8">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function SignedOutChoice({ onGuest }: { onGuest: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const google = async () => {
    setBusy(true);
    setError(null);
    rememberAfterSignIn("/reserve");
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/sign-in`,
    });
    if (result.error) {
      setError("Sign-in didn't complete. Please try again, or continue as a guest.");
      setBusy(false);
      return;
    }
    if (!result.redirected) setBusy(false);
  };

  return (
    <StepCard title="How would you like to book?">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col rounded-xl border border-border bg-background p-5">
          <p className="text-lg font-semibold">With your PU3 account</p>
          <p className="mt-1 flex-1 text-sm text-muted-foreground">
            Your details are filled in, and your bookings are saved in My account.
          </p>
          <div className="mt-4">
            <GoogleSignInButton busy={busy} onClick={google} />
          </div>
        </div>
        <div className="flex flex-col rounded-xl border border-border bg-background p-5">
          <p className="text-lg font-semibold">As a guest</p>
          <p className="mt-1 flex-1 text-sm text-muted-foreground">
            No account needed. You'll give your name, mobile and email.
          </p>
          <Button variant="outline" className="mt-4 h-11 w-full" onClick={onGuest}>
            <UserRound className="size-4" aria-hidden="true" />
            Continue as guest
          </Button>
        </div>
      </div>
      {error && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </StepCard>
  );
}

function SignedInChoice({
  onChoose,
  onGuest,
}: {
  onChoose: (i: Identity) => void;
  onGuest: () => void;
}) {
  const load = useServerFn(getMyAccount);
  const query = useQuery({ queryKey: MY_ACCOUNT_KEY, queryFn: () => load() });
  const data = query.data;

  if (query.isPending) return <p className="text-muted-foreground">Loading your details…</p>;
  if (!data) {
    return (
      <StepCard title="How would you like to book?">
        <p className="text-sm text-destructive">We couldn't load your account.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button onClick={() => query.refetch()}>Try again</Button>
          <Button variant="outline" onClick={onGuest}>
            Continue as guest
          </Button>
        </div>
      </StepCard>
    );
  }
  if (!data.linked) {
    return (
      <StepCard title="Finish setting up your account">
        <p className="text-sm text-muted-foreground">
          You're signed in{data.email ? ` as ${data.email}` : ""}, but your PU3 account isn't set up
          yet. Add your mobile number to book with your account, or book as a guest.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button asChild className="h-11">
            <Link to="/sign-in" onClick={() => rememberAfterSignIn("/reserve")}>
              Finish setting up
            </Link>
          </Button>
          <Button variant="outline" className="h-11" onClick={onGuest}>
            Continue as guest
          </Button>
        </div>
      </StepCard>
    );
  }
  const c = data.customer;
  return (
    <StepCard title="Booking with your PU3 account">
      <dl className="divide-y divide-border rounded-xl border border-border text-sm">
        <Detail label="Name">{c.fullName}</Detail>
        <Detail label="Email">{c.email}</Detail>
        <Detail label="Mobile">{formatSgPhone(c.phone)}</Detail>
      </dl>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          className="h-11"
          onClick={() =>
            onChoose({ kind: "account", name: c.fullName, email: c.email, mobile: c.phone })
          }
        >
          Continue
        </Button>
        <button
          type="button"
          onClick={onGuest}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Book as a guest instead
        </button>
      </div>
    </StepCard>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 p-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}

function GuestDetailsForm({
  onBack,
  onDone,
}: {
  onBack: () => void;
  onDone: (i: Identity) => void;
}) {
  const [values, setValues] = useState({ name: "", mobile: "", email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = guestDetailsSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    onDone({ kind: "guest", details: parsed.data });
  };

  const field = (
    key: keyof typeof values,
    label: string,
    props: React.ComponentProps<typeof Input>,
  ) => (
    <div>
      <Label htmlFor={`guest-${key}`}>{label}</Label>
      <Input
        id={`guest-${key}`}
        className="mt-1.5 h-11"
        value={values[key]}
        onChange={(e) => {
          setValues((v) => ({ ...v, [key]: e.target.value }));
          setErrors((er) => ({ ...er, [key]: "" }));
        }}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `guest-${key}-error` : undefined}
        {...props}
      />
      {errors[key] && (
        <p id={`guest-${key}-error`} className="mt-1 text-sm text-destructive" role="alert">
          {errors[key]}
        </p>
      )}
    </div>
  );

  return (
    <StepCard title="Your details">
      <form noValidate onSubmit={submit} className="space-y-4">
        {field("name", "Name", { autoComplete: "name" })}
        {field("mobile", "Singapore mobile number", {
          type: "tel",
          inputMode: "tel",
          autoComplete: "tel-national",
          placeholder: "9123 4567",
        })}
        {field("email", "Email", { type: "email", autoComplete: "email" })}
        <p className="text-xs text-muted-foreground">
          We use these only for this booking. You'll need your mobile and email with the booking
          reference to find or cancel it.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" className="h-11">
            Continue
          </Button>
          <button
            type="button"
            onClick={onBack}
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            Back
          </button>
        </div>
      </form>
    </StepCard>
  );
}

// ===== Step 2: date, guests, time =====

const KIND_SUBMIT: Record<BookingKind, string> = {
  instant: "Confirm booking",
  deposit: "Book and pay deposit",
  review: "Send booking request",
  inquiry: "Send large-party inquiry",
};

function BookingStep({
  identity,
  onChangeIdentity,
  onCreated,
}: {
  identity: Identity;
  onChangeIdentity: () => void;
  onCreated: (c: { reservation: CustomerReservation; access: ReservationAccess }) => void;
}) {
  const queryClient = useQueryClient();
  const check = useServerFn(checkReservationAvailability);
  const loadClosed = useServerFn(getClosedReservationDates);
  const createGuest = useServerFn(createGuestReservation);
  const createMine = useServerFn(createMyReservation);

  const bookable = useMemo(() => bookingWindow(), []);
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState<Date>(() => localDate(bookable.first));
  const [pax, setPax] = useState(2);
  const [time, setTime] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const monthKey = isoDate(month).slice(0, 7);
  const closedQuery = useQuery({
    queryKey: ["reservation-closed-dates", monthKey],
    queryFn: () => loadClosed({ data: { month: monthKey } }),
    staleTime: 10 * 60_000,
  });
  const closed = useMemo(
    () => new Map((closedQuery.data ?? []).map((c) => [c.date, c.note])),
    [closedQuery.data],
  );

  const ready = date !== null && time !== null && pax >= 1;
  const availabilityKey = ["reservation-availability", date, time, pax] as const;
  const availabilityFn = () => check({ data: { date: date!, time: time!, pax } });
  const availability = useQuery({
    queryKey: availabilityKey,
    queryFn: availabilityFn,
    enabled: ready,
    staleTime: 20_000,
  });

  const submit = async () => {
    if (!ready) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Always ask again right before booking; the booking itself checks once more.
      const fresh: Availability = await queryClient.fetchQuery({
        queryKey: availabilityKey,
        queryFn: availabilityFn,
        staleTime: 0,
      });
      if (!fresh.available) {
        setSubmitError(reasonMessage(fresh.reason, pax));
        return;
      }
      const booking = { date: date!, time: time!, pax, notes: notes.trim() || null, requestId };
      const result =
        identity.kind === "guest"
          ? await createGuest({ data: { ...booking, guest: identity.details } })
          : await createMine({ data: booking });
      if (!result.ok) {
        setSubmitError(result.message);
        void availability.refetch();
        return;
      }
      if (identity.kind === "account") {
        void queryClient.invalidateQueries({ queryKey: ["my-reservations"] });
      }
      onCreated({
        reservation: result.reservation,
        access:
          identity.kind === "guest"
            ? { kind: "guest", mobile: identity.details.mobile, email: identity.details.email }
            : { kind: "mine" },
      });
    } catch {
      setSubmitError("We couldn't make this booking just now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const who = identity.kind === "guest" ? identity.details : identity;
  const a = availability.data;
  const kind = a ? bookingKind(a) : null;
  const closedThisMonth = [...closed.entries()].filter(([d]) => d.startsWith(monthKey));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm">
        <p>
          Booking for <span className="font-semibold">{who.name}</span>{" "}
          <span className="text-muted-foreground">
            · {formatSgPhone(who.mobile)} · {who.email}
          </span>
        </p>
        <button
          type="button"
          onClick={onChangeIdentity}
          className="text-muted-foreground underline-offset-4 hover:underline"
        >
          Change
        </button>
      </div>

      <div className="grid gap-8 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-14">
        <Section icon={<CalendarDays className="size-5" />} title="Date">
          <div className="flex justify-center rounded-xl border border-border bg-card p-2 sm:w-fit sm:p-4">
            <Calendar
              mode="single"
              className="bg-transparent [--cell-size:2.6rem] sm:[--cell-size:3rem]"
              selected={date ? localDate(date) : undefined}
              onSelect={(d) => {
                setDate(d ? isoDate(d) : null);
                setSubmitError(null);
              }}
              month={month}
              onMonthChange={setMonth}
              startMonth={localDate(bookable.first)}
              endMonth={localDate(bookable.last)}
              disabled={[
                { before: localDate(bookable.first) },
                { after: localDate(bookable.last) },
                (d: Date) => closed.has(isoDate(d)),
              ]}
              modifiers={{ closed: (d: Date) => closed.has(isoDate(d)) }}
              modifiersClassNames={{ closed: "line-through opacity-60" }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Book up to 3 months ahead.
            {closedQuery.isFetching ? " Checking closed dates…" : ""}
          </p>
          {closedThisMonth.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm" aria-label="Dates closed for online booking">
              {closedThisMonth.map(([d, note]) => (
                <li key={d} className="text-muted-foreground">
                  <span className="font-medium text-foreground">{formatDateLong(d)}</span>: closed
                  for online booking{note ? ` — ${note}` : ""}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <div className="space-y-8">
          <Section icon={<Users className="size-5" />} title="Guests">
            <PaxPicker pax={pax} onChange={(n) => (setPax(n), setSubmitError(null))} />
            <p className="mt-2 text-xs text-muted-foreground">
              1–9 guests are confirmed instantly. 10–25 need a $50 deposit. 26–50 are reviewed by
              PU3. Over 50, send us a large-party inquiry.
            </p>
          </Section>

          <Section icon={<Clock className="size-5" />} title="Time">
            <p className="mb-2 text-sm text-muted-foreground">Popular times</p>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Popular times">
              {RECOMMENDED_TIMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={time === t}
                  onClick={() => (setTime(t), setSubmitError(null))}
                  className={cn(
                    "h-12 rounded-lg border text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden",
                    time === t
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:border-primary/60",
                  )}
                >
                  {formatTime12(t)}
                </button>
              ))}
            </div>
            <div className="mt-3 max-w-xs">
              <Label htmlFor="other-time">Another time</Label>
              <select
                id="other-time"
                className="mt-1.5 h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={time && !(RECOMMENDED_TIMES as readonly string[]).includes(time) ? time : ""}
                onChange={(e) => (setTime(e.target.value || null), setSubmitError(null))}
              >
                <option value="">Choose a time…</option>
                {BOOKING_TIMES.map((t) => (
                  <option key={t} value={t}>
                    {formatTime12(t)}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Every 15 minutes, 10:30 AM to 7:30 PM.
              </p>
            </div>
          </Section>

          <Section title="Notes" optional>
            <Textarea
              aria-label="Notes for PU3"
              placeholder="Occasion, high chair, dietary needs…"
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Section>
        </div>
      </div>

      <div className="sticky bottom-0 -mx-4 border-t border-border bg-background/95 px-4 py-4 backdrop-blur sm:static sm:mx-0 sm:rounded-2xl sm:border sm:bg-card sm:p-6">
        <AvailabilityPanel
          ready={ready}
          loading={availability.isFetching && !a}
          failed={availability.isError}
          availability={a}
          pax={pax}
          time={time}
          date={date}
        />
        {submitError && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {submitError}
          </p>
        )}
        <Button
          className="mt-4 h-12 w-full text-base"
          disabled={!ready || !a?.available || submitting}
          onClick={submit}
        >
          {submitting ? "Booking…" : kind ? KIND_SUBMIT[kind] : "Choose date, guests and time"}
        </Button>
      </div>
    </div>
  );
}

function Section({
  icon,
  title,
  optional,
  children,
}: {
  icon?: ReactNode;
  title: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 flex items-center gap-2 text-2xl font-medium">
        {icon && (
          <span className="text-primary" aria-hidden="true">
            {icon}
          </span>
        )}
        {title}
        {optional && <span className="text-sm font-normal text-muted-foreground">(optional)</span>}
      </h2>
      {children}
    </section>
  );
}

function PaxPicker({ pax, onChange }: { pax: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.min(500, Math.max(1, Math.round(n) || 1)));
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-12"
        aria-label="Fewer guests"
        onClick={() => set(pax - 1)}
        disabled={pax <= 1}
      >
        <Minus className="size-5" />
      </Button>
      <Input
        aria-label="Number of guests"
        type="number"
        inputMode="numeric"
        min={1}
        max={500}
        className="h-12 w-24 text-center text-lg font-semibold"
        value={pax}
        onChange={(e) => set(Number(e.target.value))}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-12"
        aria-label="More guests"
        onClick={() => set(pax + 1)}
      >
        <Plus className="size-5" />
      </Button>
    </div>
  );
}

function AvailabilityPanel({
  ready,
  loading,
  failed,
  availability: a,
  pax,
  time,
  date,
}: {
  ready: boolean;
  loading: boolean;
  failed: boolean;
  availability: Availability | undefined;
  pax: number;
  time: string | null;
  date: string | null;
}) {
  if (!ready) {
    return (
      <p className="text-sm text-muted-foreground">
        Choose a date, number of guests and time to check availability.
      </p>
    );
  }
  if (loading)
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Checking availability…
      </p>
    );
  if (failed || !a) {
    return (
      <p className="text-sm text-destructive" role="alert">
        We couldn't check availability. Please try again.
      </p>
    );
  }
  const summary = `${formatDateLong(date!)} · ${formatTime12(time!)} · ${pax} ${pax === 1 ? "guest" : "guests"}`;
  if (!a.available) {
    return (
      <div className="space-y-2" aria-live="polite">
        <p className="text-sm text-muted-foreground">{summary}</p>
        <Note icon={<span className="text-lg leading-none">×</span>} tone="warn" strong>
          <span className="font-semibold">Unavailable. </span>
          {reasonMessage(a.reason, pax)}
          {a.note ? ` ${a.note}` : ""}
        </Note>
      </div>
    );
  }
  const level = availabilityLevel(a, pax);
  const kind = bookingKind(a);
  const preorder = preorderMessage(time!, a.requires_preorder);
  return (
    <div className="space-y-2" aria-live="polite">
      <p className="text-sm text-muted-foreground">{summary}</p>
      <Note
        icon={<span className="text-lg leading-none">✓</span>}
        tone={kind === "instant" ? "good" : "brass"}
        strong
      >
        <span className="font-semibold">
          {level === "inquiry"
            ? "Large-party inquiry. "
            : level === "limited"
              ? "Limited availability. "
              : "Available. "}
        </span>
        {level === "limited" && a.remaining_capacity !== null && (
          <>Only about {a.remaining_capacity} seats left at this time. </>
        )}
        {kind === "instant" && "No deposit needed — your table is confirmed straight away."}
        {kind === "deposit" &&
          `A ${formatSGD(a.deposit_amount_cents)} deposit secures this booking. After booking, you'll have 15 minutes to pay and upload your payment proof.`}
        {kind === "review" &&
          `Groups of 26–50 are reviewed by PU3 — this sends a request, not a confirmed booking. We hold seats for 60 minutes while we review. If approved, a ${formatSGD(a.deposit_amount_cents || 5000)} deposit is needed.`}
        {kind === "inquiry" &&
          "Groups over 50 are arranged with PU3 directly. Send an inquiry and PU3 will contact you. Nothing is booked yet."}
      </Note>
      {preorder && (
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Food preorder: </span>
          {preorder}
        </p>
      )}
    </div>
  );
}
