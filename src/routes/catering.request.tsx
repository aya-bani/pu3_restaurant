import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { z } from "zod";

import { CateringRequestDetails } from "@/components/catering/request-details";
import {
  rememberCateringOrder,
  rememberedCateringOrder,
  type CateringAccess,
} from "@/components/catering/remembered-order";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSessionState } from "@/components/use-session-state";
import { lovable } from "@/integrations/lovable";
import { rememberCateringAfterSignIn } from "@/lib/after-sign-in";
import {
  cateringLookupSchema,
  cateringReferenceFromUrl,
  type CustomerCateringOrder,
} from "@/lib/catering";
import { getMyCateringOrder, lookupGuestCatering } from "@/lib/catering.functions";
import { fieldErrors } from "@/lib/tingkat";

// One catering request's page, /catering/request?ref=PU3C-…. The reference alone shows
// nothing private: the details appear only for the signed-in customer whose requests include
// it (the database decides), for the request just sent or found in this tab (kept in memory),
// or once a guest gives the reference + mobile + email, all three matching.
const searchSchema = z.object({ ref: z.string().max(20).optional().catch(undefined) });

export const Route = createFileRoute("/catering/request")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Find my catering request — PU3 Restaurant" },
      { name: "description", content: "Check or cancel your PU3 catering request." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RequestPage,
});

const NOT_FOUND =
  "We couldn't find a request with those details. Please check your reference, mobile number and email.";

function RequestPage() {
  const reference = cateringReferenceFromUrl(Route.useSearch().ref);
  const navigate = useNavigate();
  const session = useSessionState();
  const [, setRemembered] = useState(0);
  const remembered = rememberedCateringOrder(reference);
  const mine = useServerFn(getMyCateringOrder);
  const signedInLookup = useQuery({
    queryKey: ["catering-request-page", reference],
    enabled: Boolean(reference) && !remembered && session === "signed-in",
    retry: false,
    queryFn: async () => (await mine({ data: { reference: reference! } })).order,
  });

  const shown: {
    order: CustomerCateringOrder;
    access: CateringAccess;
    justCreated: boolean;
  } | null = remembered
    ? remembered
    : signedInLookup.data
      ? { order: signedInLookup.data, access: { kind: "mine" }, justCreated: false }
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
            to="/catering"
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Catering
          </Link>
        }
      />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {shown ? (
          <div className="space-y-4">
            <CateringRequestDetails
              key={shown.order.reference}
              initial={shown.order}
              access={shown.access}
              justCreated={shown.justCreated}
            />
            <div className="space-y-3 text-sm">
              {shown.access.kind === "mine" ? (
                <Link
                  to="/account"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  See all my requests
                </Link>
              ) : (
                <>
                  <p className="text-muted-foreground">
                    To come back to this request later, use this page's link with your mobile and
                    email.
                  </p>
                  {session === "signed-out" && (
                    <SignInForRequest reference={shown.order.reference}>
                      Or sign in with Google using the same email to see it in My account.
                    </SignInForRequest>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => void navigate({ to: "/catering/request", search: {} })}
                className="block text-muted-foreground underline-offset-4 hover:underline"
              >
                Look up another request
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
              rememberCateringOrder({ ...found, justCreated: false });
              setRemembered((n) => n + 1);
              void navigate({ to: "/catering/request", search: { ref: found.order.reference } });
            }}
          />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function SignInForRequest({ reference, children }: { reference: string; children: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const google = async () => {
    setBusy(true);
    setError(null);
    // Only the reference is kept for the way back; contact details never leave memory.
    rememberCateringAfterSignIn(reference);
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
  order: CustomerCateringOrder;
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
  const lookup = useServerFn(lookupGuestCatering);
  const [values, setValues] = useState({ reference: reference ?? "", mobile: "", email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = cateringLookupSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setError(null);
    setBusy(true);
    try {
      const { order } = await lookup({ data: parsed.data });
      if (!order) {
        setError(NOT_FOUND);
        return;
      }
      onFound({
        order,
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
        {...props}
      />
      {errors[key] && (
        <p className="mt-1 text-sm text-destructive" role="alert">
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
            Catering reference
          </p>
          <h1 className="mt-1 font-mono text-2xl font-bold tracking-wider text-primary sm:text-3xl">
            {reference}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            To keep your request private, enter the mobile number and email you used to see it.
            Requested with your PU3 account?{" "}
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
          <h1 className="text-3xl font-semibold">Find my catering request</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Enter the reference with the mobile number and email you used.
          </p>
        </>
      )}
      <form noValidate onSubmit={submit} className="mt-6 space-y-4">
        {field("reference", "Request reference", {
          placeholder: "PU3C-XXXXXXXX",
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
          {busy ? "Looking up…" : "Find request"}
        </Button>
      </form>
      {reference && signedOut && (
        <div className="mt-6">
          <SignInForRequest reference={reference}>
            Or sign in with Google. Requests made with your PU3 account show straight away.
          </SignInForRequest>
        </div>
      )}
    </div>
  );
}
