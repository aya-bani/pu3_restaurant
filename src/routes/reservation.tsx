import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { z } from "zod";

import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { ReservationDetails } from "@/components/reservations/reservation-details";
import {
  referenceFromUrl,
  rememberBooking,
  rememberedBooking,
} from "@/components/reservations/remembered-booking";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSessionState } from "@/components/use-session-state";
import { lovable } from "@/integrations/lovable";
import { rememberReservationAfterSignIn } from "@/lib/after-sign-in";
import { guestLookupSchema } from "@/lib/reservations";
import { getMyReservation, lookupReservation } from "@/lib/reservations.functions";
import { fieldErrors } from "@/lib/tingkat";

// One booking's page, /reservation?ref=PU3R-…: where a new booking lands, and where guests
// find a booking later. The reference alone shows nothing private. The details appear only
// for the signed-in customer whose reservations include it (the database decides), for the
// booking just made or found in this tab (kept in memory), or once a guest gives the
// reference + mobile + email, all three matching. A wrong value gives the same message
// whichever it was.
const searchSchema = z.object({ ref: z.string().max(20).optional().catch(undefined) });

export const Route = createFileRoute("/reservation")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Find my booking — PU3 Restaurant" },
      {
        name: "description",
        content: "Check, pay the deposit for, or cancel your PU3 reservation.",
      },
      { property: "og:title", content: "Find my booking — PU3 Restaurant" },
      {
        property: "og:description",
        content: "Check, pay the deposit for, or cancel your PU3 reservation.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LookupPage,
});

const NOT_FOUND =
  "We couldn't find a booking with those details. Please check your reference, mobile number and email.";

function LookupPage() {
  const reference = referenceFromUrl(Route.useSearch().ref);
  const navigate = useNavigate();
  const session = useSessionState();
  // Bumped when a lookup remembers a booking; the address may not change (same reference).
  const [, setRemembered] = useState(0);
  const remembered = rememberedBooking(reference);
  const mine = useServerFn(getMyReservation);
  const signedInLookup = useQuery({
    queryKey: ["reservation-page", reference],
    enabled: Boolean(reference) && !remembered && session === "signed-in",
    retry: false,
    queryFn: async () => (await mine({ data: { reference: reference! } })).reservation,
  });

  const shown = remembered
    ? remembered
    : signedInLookup.data
      ? { reservation: signedInLookup.data, access: { kind: "mine" as const }, justCreated: false }
      : null;
  const checking =
    Boolean(reference) &&
    !shown &&
    (session === "checking" || (session === "signed-in" && signedInLookup.isPending));

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader
        action={
          <Link
            to="/reserve"
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Reserve a table
          </Link>
        }
      />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {shown ? (
          <div className="space-y-4">
            <ReservationDetails
              key={shown.reservation.reference}
              initial={shown.reservation}
              access={shown.access}
              justCreated={shown.justCreated}
            />
            <div className="space-y-3 text-sm">
              {shown.access.kind === "mine" ? (
                <Link
                  to="/account"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  See all my reservations
                </Link>
              ) : (
                <>
                  <p className="text-muted-foreground">
                    To come back to this booking later, use this page's link or{" "}
                    <span className="font-medium text-foreground">Find my booking</span> with your
                    reference, mobile and email.
                  </p>
                  {session === "signed-out" && (
                    <SignInForBooking reference={shown.reservation.reference}>
                      Or sign in with Google using the same email — with the same mobile on your PU3
                      account, this booking also shows in My account.
                    </SignInForBooking>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => void navigate({ to: "/reservation", search: {} })}
                className="block text-muted-foreground underline-offset-4 hover:underline"
              >
                Look up another booking
              </button>
            </div>
          </div>
        ) : checking ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : (
          <LookupForm
            key={reference ?? ""}
            reference={reference}
            signedOut={session === "signed-out"}
            onFound={(found) => {
              rememberBooking({ ...found, justCreated: false });
              setRemembered((n) => n + 1);
              void navigate({ to: "/reservation", search: { ref: found.reservation.reference } });
            }}
          />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function SignInForBooking({ reference, children }: { reference: string; children: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const google = async () => {
    setBusy(true);
    setError(null);
    // Only the reference is kept for the way back; contact details never leave memory.
    rememberReservationAfterSignIn(reference);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/sign-in`,
    });
    if (result.error) {
      setError("Sign-in didn't complete. Please try again.");
      setBusy(false);
      return;
    }
    if (!result.redirected) setBusy(false);
  };
  return (
    <div className="rounded-xl border border-border p-4">
      <p className="text-muted-foreground">{children}</p>
      <div className="mt-3 max-w-xs">
        <GoogleSignInButton busy={busy} onClick={google} />
      </div>
      {error && (
        <p className="mt-2 text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

type Found = {
  reservation: NonNullable<Awaited<ReturnType<typeof lookupReservation>>["reservation"]>;
  access: { kind: "guest"; mobile: string; email: string };
};

function LookupForm({
  reference,
  signedOut,
  onFound,
}: {
  reference: string | undefined;
  signedOut: boolean;
  onFound: (found: Found) => void;
}) {
  const lookup = useServerFn(lookupReservation);
  const [values, setValues] = useState({ reference: reference ?? "", mobile: "", email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = guestLookupSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setError(null);
    setBusy(true);
    try {
      const { reservation } = await lookup({ data: parsed.data });
      if (!reservation) {
        setError(NOT_FOUND);
        return;
      }
      onFound({
        reservation,
        access: { kind: "guest", mobile: parsed.data.mobile, email: parsed.data.email },
      });
    } catch {
      setError("We couldn't look that up just now. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const field = (
    key: keyof typeof values,
    label: string,
    props: React.ComponentProps<typeof Input>,
  ) => (
    <div>
      <Label htmlFor={`lookup-${key}`}>{label}</Label>
      <Input
        id={`lookup-${key}`}
        className="mt-1.5 h-11"
        value={values[key]}
        onChange={(e) => {
          setValues((v) => ({ ...v, [key]: e.target.value }));
          setErrors((er) => ({ ...er, [key]: "" }));
          setError(null);
        }}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `lookup-${key}-error` : undefined}
        {...props}
      />
      {errors[key] && (
        <p id={`lookup-${key}-error`} className="mt-1 text-sm text-destructive" role="alert">
          {errors[key]}
        </p>
      )}
    </div>
  );

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-8">
      {reference ? (
        <>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Reservation reference
          </p>
          <h1 className="mt-1 font-mono text-2xl font-bold tracking-wider text-primary sm:text-3xl">
            {reference}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            To keep your booking private, enter the mobile number and email you booked with to see
            it. Booked with your PU3 account?{" "}
            <Link
              to="/account"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              See My account
            </Link>
            .
          </p>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-semibold">Find my booking</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Enter the reference from your booking with the mobile number and email you booked with.
            Booked while signed in?{" "}
            <Link
              to="/account"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              See My account
            </Link>
            .
          </p>
        </>
      )}
      <form noValidate onSubmit={submit} className="mt-6 space-y-4">
        {field("reference", "Booking reference", {
          placeholder: "PU3R-XXXXXXXX",
          autoCapitalize: "characters",
          autoComplete: "off",
          spellCheck: false,
          className: "mt-1.5 h-11 font-mono uppercase",
        })}
        {field("mobile", "Mobile number", {
          type: "tel",
          inputMode: "tel",
          autoComplete: "tel-national",
          placeholder: "9123 4567",
        })}
        {field("email", "Email", { type: "email", autoComplete: "email" })}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" className="h-12 w-full text-base" disabled={busy}>
          {busy ? "Looking up…" : "Find booking"}
        </Button>
      </form>
      {reference && signedOut && (
        <div className="mt-6">
          <SignInForBooking reference={reference}>
            Or sign in with Google — bookings made with your PU3 account, or with the same email and
            mobile as your account, show straight away.
          </SignInForBooking>
        </div>
      )}
    </div>
  );
}
