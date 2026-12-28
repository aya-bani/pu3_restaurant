import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { z } from "zod";

import type { FoodAccess } from "@/components/food/access";
import { FoodOrderDetails } from "@/components/food/food-order-details";
import { rememberFoodOrder, rememberedFoodOrder } from "@/components/food/remembered-order";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSessionState } from "@/components/use-session-state";
import { lovable } from "@/integrations/lovable";
import { rememberFoodOrderAfterSignIn } from "@/lib/after-sign-in";
import { foodLookupSchema, foodReferenceFromUrl, type CustomerFoodOrder } from "@/lib/food-orders";
import { getMyFoodOrder, lookupGuestFoodOrder } from "@/lib/food-orders.functions";
import { fieldErrors } from "@/lib/tingkat";

// One Delivery/Takeaway order's page, /food-order?ref=PU3D-…: where a new order lands, and
// where guests find an order later. The reference alone shows nothing private: the details
// appear only for the signed-in customer whose orders include it, for the order just placed or
// found in this tab (kept in memory), or once a guest gives the reference + mobile + email,
// all three matching. A wrong value gives the same message whichever it was.
const searchSchema = z.object({ ref: z.string().max(20).optional().catch(undefined) });

export const Route = createFileRoute("/food-order")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Find my food order — PU3 Restaurant" },
      {
        name: "description",
        content: "Check or cancel your PU3 Delivery or Takeaway order.",
      },
      { property: "og:title", content: "Find my food order — PU3 Restaurant" },
      {
        property: "og:description",
        content: "Check or cancel your PU3 Delivery or Takeaway order.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LookupPage,
});

const NOT_FOUND =
  "We couldn't find an order with those details. Please check your reference, mobile number and email.";

const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

function LookupPage() {
  const reference = foodReferenceFromUrl(Route.useSearch().ref);
  const navigate = useNavigate();
  const session = useSessionState();
  const [, setRemembered] = useState(0);
  const remembered = rememberedFoodOrder(reference);
  const mine = useServerFn(getMyFoodOrder);
  const signedInLookup = useQuery({
    queryKey: ["food-order-page", reference],
    enabled: Boolean(reference) && !remembered && session === "signed-in",
    retry: false,
    queryFn: async () => (await mine({ data: { reference: reference! } })).order,
  });

  const shown: { order: CustomerFoodOrder; access: FoodAccess; justCreated: boolean } | null =
    remembered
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
            to="/order-food"
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Order food
          </Link>
        }
      />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {shown ? (
          <div className="space-y-4">
            <FoodOrderDetails
              key={shown.order.reference}
              initial={shown.order}
              access={shown.access}
              justCreated={shown.justCreated}
            />
            <div className="space-y-3 text-sm">
              {shown.access.kind === "mine" ? (
                <Link to="/account" className={linkClass}>
                  See all my orders
                </Link>
              ) : (
                <>
                  <p className="text-muted-foreground">
                    To come back to this order later, use this page's link or{" "}
                    <span className="font-medium text-foreground">Find my order</span> with your
                    reference, mobile and email.
                  </p>
                  {session === "signed-out" && (
                    <SignInForOrder reference={shown.order.reference}>
                      Or sign in with Google using the same email — with the same mobile on your PU3
                      account, this order also shows in My account.
                    </SignInForOrder>
                  )}
                </>
              )}
              {shown.justCreated && (
                <Link to="/order-food" className={`block ${linkClass}`}>
                  Start another order
                </Link>
              )}
              <button
                type="button"
                onClick={() => void navigate({ to: "/food-order", search: {} })}
                className="block text-muted-foreground underline-offset-4 hover:underline"
              >
                Look up another order
              </button>
            </div>
          </div>
        ) : checking ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : (
          <LookupForm
            key={reference ?? ""}
            reference={reference}
            onFound={(found) => {
              rememberFoodOrder({ ...found, justCreated: false });
              setRemembered((n) => n + 1);
              void navigate({ to: "/food-order", search: { ref: found.order.reference } });
            }}
          />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function SignInForOrder({ reference, children }: { reference: string; children: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const google = async () => {
    setBusy(true);
    setError(null);
    // Only the reference is kept for the way back; contact details never leave memory.
    rememberFoodOrderAfterSignIn(reference);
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

type Found = { order: CustomerFoodOrder; access: { kind: "guest"; mobile: string; email: string } };

function LookupForm({
  reference,
  onFound,
}: {
  reference: string | undefined;
  onFound: (found: Found) => void;
}) {
  const lookup = useServerFn(lookupGuestFoodOrder);
  const [values, setValues] = useState({ reference: reference ?? "", mobile: "", email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = foodLookupSchema.safeParse(values);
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
      <h1 className="text-3xl font-semibold">Find my food order</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {reference ? "To see this order, enter" : "Enter"} the reference from your Delivery or
        Takeaway order with the mobile number and email you ordered with. Ordered while signed in?{" "}
        <Link to="/account" className="font-medium text-primary underline-offset-4 hover:underline">
          See My account
        </Link>
        .
      </p>
      <form noValidate onSubmit={submit} className="mt-6 space-y-4">
        {field("reference", "Order reference", {
          placeholder: "PU3D-XXXXXXXX",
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
          {busy ? "Looking up…" : "Find order"}
        </Button>
      </form>
    </div>
  );
}
