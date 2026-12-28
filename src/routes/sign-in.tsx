import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { MY_ACCOUNT_KEY } from "@/components/account/address-book";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { linkAccountSchema } from "@/lib/account";
import { takeAfterSignIn } from "@/lib/after-sign-in";
import { getMyAccount, linkMyCustomerAccount } from "@/lib/account.functions";
import { fieldErrors } from "@/lib/tingkat";

// Customer sign-in. Separate from /auth (staff), and never sends anyone to /admin.
export const Route = createFileRoute("/sign-in")({
  head: () => ({
    meta: [
      { title: "Sign in — PU3 Restaurant" },
      {
        name: "description",
        content: "Sign in to your PU3 Restaurant account to save addresses and preferences.",
      },
      { property: "og:title", content: "Sign in — PU3 Restaurant" },
      {
        property: "og:description",
        content: "Sign in to your PU3 Restaurant account to save addresses and preferences.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SignInPage,
});

type SessionState = "checking" | "signed-out" | "signed-in";

function SignInPage() {
  const [session, setSession] = useState<SessionState>("checking");

  // Returning from Google lands here; carry on once the session exists.
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session ? "signed-in" : "signed-out");
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      if (active) setSession(s ? "signed-in" : "signed-out");
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10 sm:px-6 sm:py-16">
        {session === "checking" && <p className="text-muted-foreground">Loading…</p>}
        {session === "signed-out" && <GoogleStep />}
        {session === "signed-in" && <SignedInStep />}
      </main>
      <SiteFooter />
    </div>
  );
}

function GoogleStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/sign-in`,
    });
    if (result.error) {
      setError("Sign-in didn't complete. Please try again.");
      setBusy(false);
      return;
    }
    // Either the page is leaving for Google, or the session is already set and this page
    // moves on by itself when the sign-in event arrives.
    if (!result.redirected) setBusy(false);
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-8 shadow-soft">
      <h1 className="text-3xl font-semibold">Sign in</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Use your Google account to save delivery addresses and manage your PU3 preferences.
      </p>
      <div className="mt-6">
        <GoogleSignInButton busy={busy} onClick={signIn} />
      </div>
      {error && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <p className="mt-6 text-sm text-muted-foreground">
        No account needed to order.{" "}
        <Link to="/order" className="font-medium text-primary underline-offset-4 hover:underline">
          Order Ramadan Tingkat as a guest
        </Link>
        .
      </p>
    </div>
  );
}

function SignedInStep() {
  const load = useServerFn(getMyAccount);
  const query = useQuery({ queryKey: MY_ACCOUNT_KEY, queryFn: () => load() });

  if (query.isPending) return <p className="text-muted-foreground">Loading your account…</p>;
  if (!query.data) {
    return (
      <div>
        <p className="text-destructive">We couldn't load your account.</p>
        <Button className="mt-3" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (query.data.linked) return <AfterSignIn />;
  return <MobileStep email={query.data.email} />;
}

/** Signed in and linked: back to the page that sent them (e.g. /reserve), else /account. */
function AfterSignIn() {
  const [to] = useState(takeAfterSignIn);
  if (to.to === "/catering/request")
    return <Navigate to="/catering/request" search={to.search} replace />;
  if (to.to === "/food-order") return <Navigate to="/food-order" search={to.search} replace />;
  if (to.to === "/mini-buffet/order")
    return <Navigate to="/mini-buffet/order" search={to.search} replace />;
  return to.to === "/reservation" ? (
    <Navigate to="/reservation" search={to.search} replace />
  ) : (
    <Navigate to={to.to} replace />
  );
}

function MobileStep({ email }: { email: string | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const link = useServerFn(linkMyCustomerAccount);
  const [mobile, setMobile] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (value: string) => link({ data: { mobile: value } }),
    onSuccess: async (result) => {
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success("Your PU3 account is ready");
      await queryClient.invalidateQueries({ queryKey: MY_ACCOUNT_KEY });
      const next = takeAfterSignIn();
      if (next.to === "/catering/request")
        navigate({ to: next.to, search: next.search, replace: true });
      else if (next.to === "/food-order")
        navigate({ to: next.to, search: next.search, replace: true });
      else if (next.to === "/mini-buffet/order")
        navigate({ to: next.to, search: next.search, replace: true });
      else if (next.to === "/reservation")
        navigate({ to: next.to, search: next.search, replace: true });
      else navigate({ to: next.to, replace: true });
    },
    onError: () => setError("We couldn't set up your account just now. Please try again."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = linkAccountSchema.safeParse({ mobile });
    if (!parsed.success) {
      setError(fieldErrors(parsed.error)["mobile"] ?? "Enter a valid mobile number.");
      return;
    }
    setError(null);
    mutation.mutate(mobile);
  };

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-8 shadow-soft">
      <h1 className="text-3xl font-semibold">One last step</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {email ? (
          <>
            You're signed in as <span className="font-medium text-foreground">{email}</span>.{" "}
          </>
        ) : null}
        Add the Singapore mobile number you use with PU3. If it matches orders you placed before
        with this email, we'll connect them to your account.
      </p>
      <form noValidate onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <Label htmlFor="mobile">Mobile number</Label>
          <Input
            id="mobile"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="9123 4567"
            className="mt-1.5"
            value={mobile}
            onChange={(e) => {
              setMobile(e.target.value);
              setError(null);
            }}
            aria-invalid={error != null}
            aria-describedby={error ? "mobile-error" : undefined}
          />
          {error && (
            <p id="mobile-error" className="mt-1 text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" className="h-11 w-full" disabled={mutation.isPending}>
          {mutation.isPending ? "Setting up…" : "Continue"}
        </Button>
      </form>
      <button
        type="button"
        onClick={signOut}
        className="mt-6 text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        Not you? Sign out
      </button>
    </div>
  );
}
