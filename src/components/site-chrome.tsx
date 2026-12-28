import { Link } from "@tanstack/react-router";
import { Clock, MapPin, Menu, MessageCircle, Phone } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Wordmark } from "@/components/brand";
import { PhoneLink, WhatsAppLink } from "@/components/contact-links";
import { StaffBar } from "@/components/staff-bar";
import { useSessionState } from "@/components/use-session-state";
import { CONTACT, HOURS } from "@/lib/contact";
import { MANAGE_LINKS, PUBLIC_NAV, type NavItem } from "@/lib/public-site";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const SOON = " — Coming Soon";

function accountLink(session: ReturnType<typeof useSessionState>) {
  return session === "signed-in"
    ? ({ to: "/account", label: "My Account" } as const)
    : ({ to: "/sign-in", label: "Sign In" } as const);
}

/** A destination's label, with "Coming Soon" set as a small tag instead of a long tail. */
function NavLabel({ label }: { label: string }) {
  if (!label.endsWith(SOON)) return label;
  return (
    <>
      {label.slice(0, -SOON.length)}
      <span className="ml-1.5 rounded-sm bg-brass/30 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-brass-foreground">
        Soon
      </span>
    </>
  );
}

const navProps = (n: NavItem) => ({
  to: n.to,
  ...(n.hash ? { hash: n.hash } : {}),
  ...(n.label.endsWith(SOON) ? { "aria-label": n.label } : {}),
});

export function SiteHeader({ action }: { action?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const session = useSessionState();
  const account = accountLink(session);
  return (
    <>
      <StaffBar session={session} />
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3.5 sm:px-6">
          <Link to="/" aria-label="PU3 Restaurant home" className="min-w-0 shrink-0">
            <Wordmark sub="Restaurant" />
          </Link>
          <nav aria-label="Main" className="ml-6 hidden flex-1 items-center gap-5 lg:flex">
            {PUBLIC_NAV.map((n) => (
              <Link
                key={n.label}
                {...navProps(n)}
                className="border-b-2 border-transparent py-1 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground data-[status=active]:border-brass data-[status=active]:text-foreground"
                activeOptions={{ exact: true, includeHash: Boolean(n.hash) }}
              >
                <NavLabel label={n.label} />
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-3 lg:ml-0">
            {action}
            <Link
              to={account.to}
              className="hidden text-sm font-semibold text-primary underline-offset-4 hover:underline lg:inline"
            >
              {account.label}
            </Link>
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" className="lg:hidden" aria-label="Open menu">
                  <Menu className="size-5" aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="flex w-80 max-w-[88vw] flex-col">
                <SheetHeader>
                  <SheetTitle>PU3 Restaurant</SheetTitle>
                </SheetHeader>
                <nav aria-label="Mobile" className="mt-4 flex flex-col">
                  {[...PUBLIC_NAV, account].map((n: NavItem) => (
                    <SheetClose asChild key={n.label}>
                      <Link
                        {...navProps(n)}
                        className="flex min-h-13 items-center border-b border-border/70 text-lg font-medium text-foreground"
                      >
                        <NavLabel label={n.label} />
                      </Link>
                    </SheetClose>
                  ))}
                </nav>
                <div className="mt-auto grid gap-2 pt-6">
                  <Button asChild>
                    <WhatsAppLink>
                      <MessageCircle aria-hidden="true" />
                      WhatsApp us
                    </WhatsAppLink>
                  </Button>
                  <Button asChild variant="outline">
                    <PhoneLink>
                      <Phone aria-hidden="true" />
                      Call {CONTACT.phoneDisplay}
                    </PhoneLink>
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>
      <div className="h-2.5 bg-night bg-batik" aria-hidden="true" />
    </>
  );
}

const footerLink =
  "text-night-muted underline-offset-4 transition-colors hover:text-night-foreground hover:underline";

export function SiteFooter() {
  const account = accountLink(useSessionState());
  return (
    <footer className="relative isolate bg-night text-sm text-night-foreground">
      <div className="absolute inset-0 -z-10 bg-batik opacity-50" aria-hidden="true" />
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1.2fr_1fr] lg:py-16">
        <div className="space-y-4 sm:col-span-2 lg:col-span-1">
          <Wordmark sub="Malay cuisine · Muslim-owned" tone="night" />
          <address className="flex max-w-xs items-start gap-2.5 text-night-muted not-italic">
            <MapPin className="mt-0.5 size-4 shrink-0 text-brass" aria-hidden="true" />
            <span>{CONTACT.address}</span>
          </address>
          <p className="flex items-center gap-2.5 text-night-muted">
            <Clock className="size-4 shrink-0 text-brass" aria-hidden="true" />
            <span>
              {HOURS.open}. {HOURS.lastOrder}.
            </span>
          </p>
          <p className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <PhoneLink className={footerLink}>Call {CONTACT.phoneDisplay}</PhoneLink>
            <WhatsAppLink className={footerLink}>WhatsApp {CONTACT.phoneDisplay}</WhatsAppLink>
          </p>
          <p className="flex flex-wrap gap-x-5 gap-y-2">
            <a
              href={CONTACT.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className={footerLink}
            >
              Instagram
            </a>
            <a
              href={CONTACT.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className={footerLink}
            >
              Facebook
            </a>
          </p>
        </div>
        <nav aria-label="Manage an existing booking or order">
          <p className="font-display text-lg font-medium">Manage an existing booking or order</p>
          <ul className="mt-3 space-y-2.5">
            {MANAGE_LINKS.map((m) => (
              <li key={m.to}>
                <Link to={m.to} className={footerLink}>
                  {m.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Footer">
          <p className="font-display text-lg font-medium">Visit the site</p>
          <ul className="mt-3 space-y-2.5">
            {[...PUBLIC_NAV, account].map((n: NavItem) => (
              <li key={n.label}>
                <Link to={n.to} {...(n.hash ? { hash: n.hash } : {})} className={footerLink}>
                  {n.label}
                </Link>
              </li>
            ))}
            <li>
              <Link to="/change-request" className={footerLink}>
                Change a Tingkat order
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-night-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-night-muted sm:px-6">
          <p>PU3 Restaurant, Singapore</p>
          <Link to="/admin" className={footerLink}>
            Staff sign in
          </Link>
        </div>
      </div>
    </footer>
  );
}
