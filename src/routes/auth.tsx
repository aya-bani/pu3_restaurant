import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { PHOTOS } from "@/lib/food-photos";
import { takeStaffReturn } from "@/lib/staff-return";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Staff sign in — PU3 Operations System" },
      { name: "description", content: "Sign in for PU3 Restaurant staff." },
      { property: "og:title", content: "Staff sign in — PU3 Operations System" },
      { property: "og:description", content: "Sign in for PU3 Restaurant staff." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Returning from Google lands here (a public page); go on once the session exists.
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) navigate({ href: takeStaffReturn(), replace: true });
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/auth`,
    });
    if (result.error) {
      setError("Sign-in didn't complete. Please try again.");
      setBusy(false);
      return;
    }
    if (result.redirected) return;
    navigate({ href: takeStaffReturn(), replace: true });
  };

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      <div className="relative isolate hidden overflow-hidden bg-night lg:block">
        <img
          src={PHOTOS.platterBasic.src}
          alt=""
          width={PHOTOS.platterBasic.width}
          height={PHOTOS.platterBasic.height}
          className="absolute inset-0 size-full object-cover"
        />
        <div
          className="absolute inset-0 bg-linear-to-t from-night via-night/20 to-transparent"
          aria-hidden="true"
        />
        <p className="absolute inset-x-10 bottom-10 max-w-sm font-display text-3xl leading-tight font-medium text-night-foreground">
          Every booking, order and event, in one place.
        </p>
      </div>
      <div className="mx-auto flex w-full max-w-md flex-col justify-center px-6 py-12">
        <Wordmark sub="Restaurant" />
        <h1 className="mt-8 text-4xl font-medium">Operations System</h1>
        <p className="mt-2 text-muted-foreground">
          Staff only. Sign in with your Google account to open the dashboard.
        </p>
        {/* Google's brand rules fix these colours, so they are not theme tokens. */}
        <Button
          type="button"
          onClick={signIn}
          disabled={busy}
          className="mt-6 h-11 w-full gap-[10px] border border-[#747775] bg-[#FFFFFF] px-3 text-sm font-medium text-[#1F1F1F] shadow-none hover:bg-[#F2F2F2]"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="size-[18px]"
          >
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
            />
          </svg>
          {busy ? "Signing in…" : "Continue with Google"}
        </Button>
        {error && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Link
          to="/"
          className="mt-6 w-fit text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Back to the ordering site
        </Link>
      </div>
    </div>
  );
}
