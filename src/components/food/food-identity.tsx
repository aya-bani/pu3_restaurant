import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { UserRound } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { MY_ACCOUNT_KEY } from "@/components/account/address-book";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { formatSgPhone, sortAddresses, type SavedAddress } from "@/lib/account";
import { getMyAccount } from "@/lib/account.functions";
import { rememberAfterSignIn } from "@/lib/after-sign-in";
import { guestContactSchema, type GuestContact } from "@/lib/food-orders";
import { fieldErrors } from "@/lib/tingkat";

/** Who is ordering: their linked PU3 account (Stage 1), or a guest with contact details. */
export type FoodIdentity =
  | { kind: "account"; name: string; email: string; mobile: string; addresses: SavedAddress[] }
  | { kind: "guest"; contact: GuestContact };

type SessionState = "checking" | "signed-out" | "signed-in";

function useSessionState(): SessionState {
  const [state, setState] = useState<SessionState>("checking");
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setState(data.session ? "signed-in" : "signed-out");
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      if (active) setState(s ? "signed-in" : "signed-out");
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return state;
}

export function IdentityCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6"
    >
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function FoodIdentityStep({ onChoose }: { onChoose: (i: FoodIdentity) => void }) {
  const session = useSessionState();
  const [guest, setGuest] = useState(false);

  if (session === "checking") return <p className="text-muted-foreground">Loading…</p>;
  if (guest) return <GuestContactForm onBack={() => setGuest(false)} onDone={onChoose} />;
  if (session === "signed-in") {
    return <SignedInChoice onChoose={onChoose} onGuest={() => setGuest(true)} />;
  }
  return <SignedOutChoice onGuest={() => setGuest(true)} />;
}

function SignedOutChoice({ onGuest }: { onGuest: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const google = async () => {
    setBusy(true);
    setError(null);
    rememberAfterSignIn("/order-food");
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
    <IdentityCard title="Who is ordering?">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col rounded-xl border border-border p-4">
          <p className="font-semibold">With your PU3 account</p>
          <p className="mt-1 flex-1 text-sm text-muted-foreground">
            Your details and saved addresses are filled in, and your orders are kept in My account.
            Your cart is kept while you sign in.
          </p>
          <div className="mt-4">
            <GoogleSignInButton busy={busy} onClick={google} />
          </div>
        </div>
        <div className="flex flex-col rounded-xl border border-border p-4">
          <p className="font-semibold">As a guest</p>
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
    </IdentityCard>
  );
}

function SignedInChoice({
  onChoose,
  onGuest,
}: {
  onChoose: (i: FoodIdentity) => void;
  onGuest: () => void;
}) {
  const load = useServerFn(getMyAccount);
  const query = useQuery({ queryKey: MY_ACCOUNT_KEY, queryFn: () => load() });
  const data = query.data;

  if (query.isPending) return <p className="text-muted-foreground">Loading your details…</p>;
  if (!data) {
    return (
      <IdentityCard title="Who is ordering?">
        <p className="text-sm text-destructive">We couldn't load your account.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button onClick={() => query.refetch()}>Try again</Button>
          <Button variant="outline" onClick={onGuest}>
            Continue as guest
          </Button>
        </div>
      </IdentityCard>
    );
  }
  if (!data.linked) {
    return (
      <IdentityCard title="Finish setting up your account">
        <p className="text-sm text-muted-foreground">
          You're signed in{data.email ? ` as ${data.email}` : ""}, but your PU3 account isn't set up
          yet. Add your mobile number to order with your account, or order as a guest.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button asChild className="h-11">
            <Link to="/sign-in" onClick={() => rememberAfterSignIn("/order-food")}>
              Finish setting up
            </Link>
          </Button>
          <Button variant="outline" className="h-11" onClick={onGuest}>
            Continue as guest
          </Button>
        </div>
      </IdentityCard>
    );
  }
  const c = data.customer;
  return (
    <IdentityCard title="Ordering with your PU3 account">
      <dl className="divide-y divide-border rounded-xl border border-border text-sm">
        <Detail label="Name">{c.fullName}</Detail>
        <Detail label="Email">{c.email}</Detail>
        <Detail label="Mobile">{formatSgPhone(c.phone)}</Detail>
      </dl>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          className="h-11"
          onClick={() =>
            onChoose({
              kind: "account",
              name: c.fullName,
              email: c.email,
              mobile: c.phone,
              addresses: sortAddresses(data.addresses),
            })
          }
        >
          Continue
        </Button>
        <button
          type="button"
          onClick={onGuest}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Order as a guest instead
        </button>
      </div>
    </IdentityCard>
  );
}

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 p-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}

function GuestContactForm({
  onBack,
  onDone,
}: {
  onBack: () => void;
  onDone: (i: FoodIdentity) => void;
}) {
  const [values, setValues] = useState({ guest_name: "", guest_mobile: "", guest_email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = guestContactSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    onDone({ kind: "guest", contact: parsed.data });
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
    <IdentityCard title="Your details">
      <form noValidate onSubmit={submit} className="space-y-4">
        {field("guest_name", "Name", { autoComplete: "name" })}
        {field("guest_mobile", "Singapore mobile number", {
          type: "tel",
          inputMode: "tel",
          autoComplete: "tel-national",
          placeholder: "9123 4567",
        })}
        {field("guest_email", "Email", { type: "email", autoComplete: "email" })}
        <p className="text-xs text-muted-foreground">
          We use these only for this order. You'll need your mobile and email with the order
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
    </IdentityCard>
  );
}
