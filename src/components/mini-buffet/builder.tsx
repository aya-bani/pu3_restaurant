import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarDays,
  Clock,
  Gift,
  MapPin,
  Minus,
  Plus,
  StickyNote,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { MY_ACCOUNT_KEY } from "@/components/account/address-book";
import { useCheckoutAddress } from "@/components/food/use-checkout-address";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSessionState } from "@/components/use-session-state";
import { lovable } from "@/integrations/lovable";
import { addressLines, formatSgPhone, sortAddresses, type SavedAddress } from "@/lib/account";
import { getMyAccount } from "@/lib/account.functions";
import { rememberAfterSignIn } from "@/lib/after-sign-in";
import { addDays, dateFlagLabel, formatWindow, gstPercent, withGst } from "@/lib/food-orders";
import {
  addPackage,
  BUILDER_BANNER,
  COMPLIMENTARY_LINE,
  displayPackageCents,
  miniGuestContactSchema,
  miniOrderInputSchema,
  paxProblem,
  removePackage,
  setPax,
  type MiniGuestContact,
  type MiniOrder,
  type MiniOrderInput,
  type MiniPackage,
  type MiniPackagesData,
  type PackageChoice,
} from "@/lib/mini-buffet";
import {
  createGuestMiniBuffet,
  createMyMiniBuffet,
  getMiniBuffetWindows,
  quoteGuestMiniBuffet,
  quoteMyMiniBuffet,
} from "@/lib/mini-buffet.functions";
import { formatDateLong, isoDate, localDate, sgDateString } from "@/lib/reservations";
import { submissionIdFor, type SubmissionId } from "@/lib/submission-id";
import { fieldErrors, formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";
import type { MiniAccess } from "./remembered";
import { MiniSummary, PackageContents } from "./summary";

export type MiniCreated = { order: MiniOrder; access: MiniAccess };

const NO_ADDRESSES: SavedAddress[] = [];

function useSettled<T>(value: T, ms = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

function Section({
  icon,
  title,
  children,
  optional,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  optional?: boolean;
}) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 flex items-center gap-2 text-xl font-semibold">
        <span className="text-primary" aria-hidden="true">
          {icon}
        </span>
        {title}
        {optional && <span className="text-sm font-normal text-muted-foreground">(optional)</span>}
      </h2>
      {children}
    </section>
  );
}

/** The packages, the order form and PU3's live price. Prices only ever come from the database. */
export function MiniBuffetBuilder({
  data,
  onCreated,
}: {
  data: MiniPackagesData;
  onCreated: (c: MiniCreated) => void;
}) {
  const { packages } = data;
  const leadDays = data.pricing.min_lead_days;
  const today = sgDateString();
  const earliest = useMemo(() => addDays(today, leadDays), [today, leadDays]);

  const [choices, setChoices] = useState<PackageChoice[]>([]);
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState<Date>(() => localDate(earliest));
  const [windowId, setWindowId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactMobile, setContactMobile] = useState("");
  const [guestValues, setGuestValues] = useState({
    customer_name: "",
    customer_mobile: "",
    customer_email: "",
  });
  const [guestErrors, setGuestErrors] = useState<Record<string, string>>({});
  const [asGuest, setAsGuest] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submission = useRef<SubmissionId | null>(null);

  // ----- who is ordering -----
  const session = useSessionState();
  const loadAccount = useServerFn(getMyAccount);
  const accountQuery = useQuery({
    queryKey: MY_ACCOUNT_KEY,
    queryFn: () => loadAccount(),
    enabled: session === "signed-in",
  });
  const account =
    session === "signed-in" && !asGuest && accountQuery.data?.linked ? accountQuery.data : null;
  const guest = account === null;
  const savedAddresses = useMemo(
    () => (account ? sortAddresses(account.addresses) : NO_ADDRESSES),
    [account],
  );
  // While the session or account is still loading, don't start in "other address": the saved
  // default must still be able to fill the form when the account arrives.
  const accountLoading =
    session === "checking" || (session === "signed-in" && !asGuest && accountQuery.isPending);
  const addr = useCheckoutAddress(savedAddresses, guest && !accountLoading);

  // ----- delivery windows -----
  const loadWindows = useServerFn(getMiniBuffetWindows);
  const windowsQuery = useQuery({
    queryKey: ["mini-buffet-windows", date],
    queryFn: () => loadWindows({ data: { date: date! } }),
    enabled: Boolean(date),
  });
  useEffect(() => {
    if (!windowId || !windowsQuery.data) return;
    const w = windowsQuery.data.windows.find((x) => x.id === windowId);
    if (!w || !w.available) setWindowId(null);
  }, [windowsQuery.data, windowId]);

  const problems = choices
    .map((c) => {
      const p = packages.find((x) => x.code === c.code);
      return p ? paxProblem(p, c.pax) : null;
    })
    .filter((m): m is string => m !== null);

  // Only the customer's choices. The database prices them and checks every rule.
  const draft = useMemo((): MiniOrderInput | null => {
    if (choices.length === 0 || !date || !windowId || problems.length > 0) return null;
    const where =
      addr.useSavedId && addr.selected
        ? { saved_address_id: addr.selected.id }
        : {
            delivery_address: addr.fields.address.trim(),
            postal_code: addr.fields.postalCode.trim(),
            ...(addr.fields.unitNumber.trim()
              ? { unit_number: addr.fields.unitNumber.trim() }
              : {}),
          };
    if (
      "delivery_address" in where &&
      (where.delivery_address.length < 5 || !/^\d{6}$/.test(where.postal_code))
    ) {
      return null;
    }
    const parsed = miniOrderInputSchema.safeParse({
      packages: choices.map((c) => ({ package_code: c.code, pax: c.pax })),
      delivery_date: date,
      delivery_window_id: windowId,
      ...where,
      ...(addr.instructions.trim() ? { delivery_notes: addr.instructions.trim() } : {}),
      ...(contactName.trim() ? { delivery_contact_name: contactName.trim() } : {}),
      ...(contactMobile.trim() ? { delivery_contact_mobile: contactMobile.trim() } : {}),
      ...(notes.trim() ? { customer_notes: notes.trim() } : {}),
    });
    return parsed.success ? parsed.data : null;
  }, [
    choices,
    date,
    windowId,
    problems.length,
    addr.useSavedId,
    addr.selected,
    addr.fields,
    addr.instructions,
    contactName,
    contactMobile,
    notes,
  ]);

  const settled = useSettled(draft);
  const draftKey = JSON.stringify(draft);
  const settledKey = JSON.stringify(settled);
  useEffect(() => setSubmitError(null), [draftKey]);

  const quoteMine = useServerFn(quoteMyMiniBuffet);
  const quoteGuest = useServerFn(quoteGuestMiniBuffet);
  const quoteQuery = useQuery({
    queryKey: ["mini-buffet-quote", guest ? "guest" : "account", settledKey],
    queryFn: () =>
      guest ? quoteGuest({ data: { order: settled! } }) : quoteMine({ data: { order: settled! } }),
    enabled: settled !== null,
    staleTime: 0,
  });
  const quoteFresh = settledKey === draftKey && !quoteQuery.isFetching;
  const quote = quoteFresh && quoteQuery.data?.ok ? quoteQuery.data.quote : null;

  const createMine = useServerFn(createMyMiniBuffet);
  const createGuest = useServerFn(createGuestMiniBuffet);

  const place = async () => {
    if (!draft || !quote) return;
    let contact: MiniGuestContact | null = null;
    if (guest) {
      const parsed = miniGuestContactSchema.safeParse(guestValues);
      if (!parsed.success) {
        setGuestErrors(fieldErrors(parsed.error));
        setSubmitError("Please check your contact details.");
        return;
      }
      contact = parsed.data;
    }
    setSubmitting(true);
    setSubmitError(null);
    // The same payload sent again keeps its request id (no second order); any change gets a new one.
    submission.current = submissionIdFor(submission.current, { draft, contact, guest });
    const requestId = submission.current.id;
    try {
      const result =
        guest && contact
          ? await createGuest({ data: { order: draft, contact, requestId } })
          : await createMine({ data: { order: draft, requestId } });
      if (!result.ok) {
        setSubmitError(result.message);
        return;
      }
      onCreated({
        order: result.order,
        access:
          guest && contact
            ? { kind: "guest", mobile: contact.customer_mobile, email: contact.customer_email }
            : { kind: "mine" },
      });
    } catch {
      setSubmitError("We couldn't place this order just now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const missing: string[] = [];
  if (choices.length === 0) missing.push("add a package");
  if (!date) missing.push("choose a delivery date");
  else if (!windowId) missing.push("choose a delivery window");
  if (
    !addr.useSavedId &&
    (addr.fields.address.trim().length < 5 || !/^\d{6}$/.test(addr.fields.postalCode.trim()))
  ) {
    missing.push("enter the delivery address and 6-digit postal code");
  }

  const googleSignIn = async () => {
    rememberAfterSignIn("/mini-buffet");
    await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/sign-in`,
    });
  };

  return (
    <div className="space-y-10">
      <p
        role="status"
        data-testid="payment-not-live"
        className="rounded-xl border border-brass/60 bg-brass/10 p-4 text-sm font-medium"
      >
        {BUILDER_BANNER}
      </p>

      <Section icon={<Users className="size-5" />} title="Choose your packages">
        <p className="mb-3 text-sm text-muted-foreground">
          Minimum {packages[0]?.min_pax ?? 15} pax per package, in steps of{" "}
          {packages[0]?.pax_step ?? 5}. You can combine different packages in one order. Prices
          include {gstPercent(data.pricing.gst_rate_bp)} GST.
        </p>
        <ul className="grid gap-4 lg:grid-cols-3" aria-label="Packages">
          {packages.map((p) => (
            <PackageCard
              key={p.code}
              p={p}
              chosen={choices.some((c) => c.code === p.code)}
              onAdd={() => setChoices((c) => addPackage(c, p))}
            />
          ))}
        </ul>
      </Section>

      <Section icon={<Users className="size-5" />} title="Your order">
        {choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add a package above to begin.</p>
        ) : (
          <ul
            className="divide-y divide-border rounded-xl border border-border bg-card"
            aria-label="Selected packages"
          >
            {choices.map((c) => {
              const p = packages.find((x) => x.code === c.code)!;
              const problem = paxProblem(p, c.pax);
              return (
                <li
                  key={c.code}
                  className="flex flex-wrap items-center gap-3 p-3"
                  data-testid="selected-package"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {problem ? (
                        <span className="text-destructive" role="alert">
                          {problem}
                        </span>
                      ) : (
                        <>
                          {formatSGD(withGst(displayPackageCents(p, c.pax), p.gst_rate_bp))} incl.
                          GST
                          <span> (PU3's quote below is the final price)</span>
                        </>
                      )}
                    </p>
                  </div>
                  <PaxStepper
                    label={p.name}
                    value={c.pax}
                    min={p.min_pax}
                    step={p.pax_step}
                    onChange={(n) =>
                      setChoices((cs) => cs.map((x) => (x.code === c.code ? { ...x, pax: n } : x)))
                    }
                    onStep={(n) => setChoices((cs) => setPax(cs, p, n))}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-10"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => setChoices((cs) => removePackage(cs, c.code))}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <p
          className="mt-3 flex items-center gap-2 rounded-lg bg-primary/5 px-3 py-2 text-sm font-medium"
          data-testid="complimentary-note"
        >
          <Gift className="size-4 text-primary" aria-hidden="true" />
          {COMPLIMENTARY_LINE}
          <span className="font-normal text-muted-foreground">· one per order, included free</span>
        </p>
      </Section>

      <Section icon={<CalendarDays className="size-5" />} title="Delivery date">
        <div className="flex justify-center rounded-xl border border-border bg-card p-2 sm:justify-start">
          <Calendar
            mode="single"
            className="[--cell-size:2.6rem] sm:[--cell-size:2.75rem]"
            selected={date ? localDate(date) : undefined}
            onSelect={(d) => {
              setDate(d ? isoDate(d) : null);
              setWindowId(null);
            }}
            month={month}
            onMonthChange={setMonth}
            startMonth={localDate(today)}
            disabled={[{ before: localDate(earliest) }]}
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground" data-testid="lead-note">
          Mini Buffet needs at least {leadDays === 1 ? "1 day's" : `${leadDays} days'`} notice, so
          same-day orders aren't available. The earliest delivery date is {formatDateLong(earliest)}
          .
        </p>
      </Section>

      <Section icon={<Clock className="size-5" />} title="Delivery window">
        {!date ? (
          <p className="text-sm text-muted-foreground">Choose a date to see delivery windows.</p>
        ) : windowsQuery.isPending ? (
          <p className="text-sm text-muted-foreground">Loading delivery windows…</p>
        ) : windowsQuery.isError || !windowsQuery.data ? (
          <p className="text-sm text-destructive" role="alert">
            We couldn't load delivery windows.{" "}
            <button type="button" className="underline" onClick={() => windowsQuery.refetch()}>
              Try again
            </button>
          </p>
        ) : (
          <div className="space-y-3">
            {dateFlagLabel(windowsQuery.data.date_flag) && (
              <p className="rounded-lg bg-brass/10 px-3 py-2 text-sm">
                {formatDateLong(windowsQuery.data.date)} is{" "}
                {dateFlagLabel(windowsQuery.data.date_flag)?.toLowerCase()}: a holiday delivery
                surcharge applies.
              </p>
            )}
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Standard delivery windows</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {windowsQuery.data.windows.map((w) => (
                  <label
                    key={w.id}
                    className={cn(
                      "flex min-h-12 cursor-pointer flex-col justify-center rounded-lg border px-3 py-2 text-sm",
                      windowId === w.id ? "border-primary bg-primary/5" : "border-border bg-card",
                      !w.available && "cursor-not-allowed opacity-50",
                    )}
                  >
                    <input
                      type="radio"
                      name="mini-window"
                      className="sr-only"
                      disabled={!w.available}
                      checked={windowId === w.id}
                      onChange={() => setWindowId(w.id)}
                    />
                    <span className="font-medium">{formatWindow(w.start_time, w.end_time)}</span>
                    {!w.available && <span className="text-xs">Not available this day</span>}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="text-xs text-muted-foreground">
              Mini Buffet is delivery only, in the standard windows above.
            </p>
          </div>
        )}
      </Section>

      <Section icon={<MapPin className="size-5" />} title="Delivery address">
        <div className="space-y-2">
          {savedAddresses.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="sr-only">Choose a delivery address</legend>
              {savedAddresses.map((a) => {
                const lines = addressLines(a);
                return (
                  <label
                    key={a.id}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                  >
                    <input
                      type="radio"
                      name="mini-address"
                      className="mt-1 size-4 accent-primary"
                      checked={addr.choice === a.id}
                      onChange={() => addr.selectSaved(a.id)}
                    />
                    <span>
                      <span className="font-medium">
                        {a.label}
                        {a.isDefault && (
                          <span className="ml-2 text-xs text-muted-foreground">Default</span>
                        )}
                      </span>
                      <span className="block">{lines.line1}</span>
                      <span className="block text-muted-foreground">{lines.line2}</span>
                    </span>
                  </label>
                );
              })}
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                <input
                  type="radio"
                  name="mini-address"
                  className="size-4 accent-primary"
                  checked={addr.choice === "other"}
                  onChange={() => addr.selectOther()}
                />
                <span className="font-medium">Use another address</span>
              </label>
            </fieldset>
          )}
          {addr.selected && (
            <p className="text-xs text-muted-foreground" data-testid="address-source">
              {addr.edited ? (
                <>
                  Edited for this order only; your saved “{addr.selected.label}” address isn't
                  changed.{" "}
                  <button
                    type="button"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                    onClick={() => addr.selectSaved(addr.selected!.id)}
                  >
                    Use the saved address again
                  </button>
                </>
              ) : (
                <>
                  Filled in from your saved “{addr.selected.label}” address. You can change it for
                  this order.
                </>
              )}
            </p>
          )}
          <div
            className="grid gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-2"
            data-testid="address-fields"
          >
            <div className="sm:col-span-2">
              <Label htmlFor="mb-address">Street address or block</Label>
              <Input
                id="mb-address"
                className="mt-1.5 h-11"
                autoComplete="street-address"
                value={addr.fields.address}
                onChange={(e) => addr.setField("address", e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="mb-unit">
                Unit number <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="mb-unit"
                className="mt-1.5 h-11"
                placeholder="#05-12"
                value={addr.fields.unitNumber}
                onChange={(e) => addr.setField("unitNumber", e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="mb-postal">Postal code</Label>
              <Input
                id="mb-postal"
                className="mt-1.5 h-11"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={6}
                value={addr.fields.postalCode}
                onChange={(e) => addr.setField("postalCode", e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="mb-instructions">
              Delivery instructions{" "}
              <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id="mb-instructions"
              className="mt-1.5"
              rows={2}
              maxLength={500}
              placeholder="e.g. call on arrival, leave with security"
              value={addr.instructions}
              onChange={(e) => addr.setInstructions(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="mb-dc-name">
                Delivery contact name{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="mb-dc-name"
                className="mt-1.5 h-11"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="mb-dc-mobile">
                Delivery contact mobile{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="mb-dc-mobile"
                className="mt-1.5 h-11"
                type="tel"
                inputMode="tel"
                value={contactMobile}
                onChange={(e) => setContactMobile(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Some locations may require additional confirmation from PU3.
          </p>
        </div>
      </Section>

      <Section icon={<User className="size-5" />} title="Your details">
        {session === "checking" || (session === "signed-in" && accountQuery.isPending) ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : account ? (
          <div className="space-y-3">
            <dl
              className="divide-y divide-border rounded-xl border border-border text-sm"
              data-testid="account-contact"
            >
              <ContactRow label="Name">{account.customer.fullName}</ContactRow>
              <ContactRow label="Email">{account.customer.email}</ContactRow>
              <ContactRow label="Mobile">{formatSgPhone(account.customer.phone)}</ContactRow>
            </dl>
            <button
              type="button"
              onClick={() => setAsGuest(true)}
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Order as a guest instead
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {session === "signed-in" && !accountQuery.data?.linked && !asGuest && (
              <p className="text-sm text-muted-foreground">
                Your PU3 account isn't set up yet, so you'll order as a guest.
              </p>
            )}
            {session === "signed-out" && (
              <div className="rounded-xl border border-border p-4">
                <p className="text-sm text-muted-foreground">
                  Sign in to use your saved details and addresses, or continue as a guest below.
                </p>
                <div className="mt-3 max-w-xs">
                  <GoogleSignInButton busy={false} onClick={googleSignIn} />
                </div>
              </div>
            )}
            {(
              [
                ["customer_name", "Name", { autoComplete: "name" }],
                [
                  "customer_mobile",
                  "Singapore mobile number",
                  {
                    type: "tel",
                    inputMode: "tel",
                    autoComplete: "tel-national",
                    placeholder: "9123 4567",
                  },
                ],
                ["customer_email", "Email", { type: "email", autoComplete: "email" }],
              ] as const
            ).map(([key, label, props]) => (
              <div key={key}>
                <Label htmlFor={`mb-${key}`}>{label}</Label>
                <Input
                  id={`mb-${key}`}
                  className="mt-1.5 h-11"
                  value={guestValues[key]}
                  onChange={(e) => {
                    setGuestValues((v) => ({ ...v, [key]: e.target.value }));
                    setGuestErrors((er) => ({ ...er, [key]: "" }));
                  }}
                  aria-invalid={Boolean(guestErrors[key])}
                  {...props}
                />
                {guestErrors[key] && (
                  <p className="mt-1 text-sm text-destructive" role="alert">
                    {guestErrors[key]}
                  </p>
                )}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              You'll need your mobile and email with the order reference to find or cancel this
              order.
            </p>
          </div>
        )}
      </Section>

      <Section icon={<StickyNote className="size-5" />} title="Special requests or notes" optional>
        <Label htmlFor="mb-notes" className="sr-only">
          Special requests or notes
        </Label>
        <Textarea
          id="mb-notes"
          rows={3}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <p className="mt-1.5 text-xs text-muted-foreground">
          Let PU3 know if there is anything we should be aware of for your order. Requests are
          subject to review and availability.
        </p>
      </Section>

      <section
        aria-label="Order summary"
        className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6"
      >
        <h2 className="text-xl font-semibold">Order summary</h2>
        {problems.length > 0 ? (
          <p className="mt-2 text-sm text-destructive" role="alert" data-testid="quote-blocked">
            {problems[0]}
          </p>
        ) : draft === null ? (
          <p className="mt-2 text-sm text-muted-foreground">
            To see PU3's price, {missing.join(", ") || "complete the details above"}.
          </p>
        ) : !quoteFresh || quoteQuery.isPending ? (
          <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
            Getting PU3's price…
          </p>
        ) : quoteQuery.isError || !quoteQuery.data ? (
          <p className="mt-2 text-sm text-destructive" role="alert">
            We couldn't price this order just now.{" "}
            <button type="button" className="underline" onClick={() => quoteQuery.refetch()}>
              Try again
            </button>
          </p>
        ) : !quoteQuery.data.ok ? (
          <p
            className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            role="alert"
            data-testid="quote-refusal"
          >
            {quoteQuery.data.message}
          </p>
        ) : (
          <div className="mt-3">
            <p className="mb-2 text-sm text-muted-foreground">
              {formatDateLong(quoteQuery.data.quote.delivery_date)} ·{" "}
              {formatWindow(quoteQuery.data.quote.window_start, quoteQuery.data.quote.window_end)}
              {dateFlagLabel(quoteQuery.data.quote.date_flag)
                ? ` · ${dateFlagLabel(quoteQuery.data.quote.date_flag)}`
                : ""}
            </p>
            <MiniSummary
              t={{
                packages: quoteQuery.data.quote.packages,
                totalPax: quoteQuery.data.quote.total_pax,
                foodSubtotalCents: quoteQuery.data.quote.food_subtotal_cents,
                deliveryFeeCents: quoteQuery.data.quote.delivery_fee_cents,
                gstRateBp: quoteQuery.data.quote.gst_rate_bp,
                gstCents: quoteQuery.data.quote.gst_cents,
                totalCents: quoteQuery.data.quote.total_cents,
                complimentary: quoteQuery.data.quote.complimentary_teh_tarik_3l,
              }}
            />
          </div>
        )}
        {submitError && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {submitError}
          </p>
        )}
        <Button
          type="button"
          className="mt-5 h-12 w-full text-base"
          disabled={!quote || submitting || problems.length > 0}
          onClick={place}
        >
          {submitting ? "Placing order…" : "Place order (no payment yet)"}
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">
          Online payment isn't available yet. Placing an order saves your request as “awaiting
          online payment”; nothing is charged and it isn't confirmed.
        </p>
      </section>
    </div>
  );
}

function ContactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 p-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}

function PackageCard({ p, chosen, onAdd }: { p: MiniPackage; chosen: boolean; onAdd: () => void }) {
  const base = withGst(p.base_15_pax_cents, p.gst_rate_bp);
  const step = withGst(p.add_5_pax_cents, p.gst_rate_bp);
  return (
    <li
      className="flex flex-col rounded-xl border border-border bg-card p-5"
      data-testid="package-card"
    >
      <h3 className="text-xl font-semibold">{p.name}</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Minimum {p.min_pax} pax · in steps of {p.pax_step}
      </p>
      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-muted-foreground">Base package ({p.min_pax} pax)</dt>
          <dd>
            <span className="text-lg font-semibold tabular-nums" data-testid="base-price">
              {formatSGD(base)}
            </span>{" "}
            <span className="text-xs text-muted-foreground">incl. GST</span>
            <span className="block text-xs text-muted-foreground">
              {formatSGD(p.base_15_pax_cents)} before GST
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Each additional {p.pax_step} pax</dt>
          <dd>
            <span className="text-lg font-semibold tabular-nums" data-testid="step-price">
              {formatSGD(step)}
            </span>{" "}
            <span className="text-xs text-muted-foreground">incl. GST</span>
            <span className="block text-xs text-muted-foreground">
              {formatSGD(p.add_5_pax_cents)} before GST
            </span>
          </dd>
        </div>
      </dl>
      <div className="mt-3 flex-1">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Included
        </p>
        <PackageContents items={p.included_items} />
      </div>
      <Button
        type="button"
        className="mt-4 h-11"
        variant={chosen ? "outline" : "default"}
        disabled={chosen}
        onClick={onAdd}
        aria-label={chosen ? `${p.name} added` : `Add ${p.name}`}
      >
        {chosen ? "Added — change pax below" : "Add package"}
      </Button>
    </li>
  );
}

/** The next valid pax above / below a value (an unusual typed value snaps to the step). */
const stepUp = (v: number, min: number, step: number) =>
  v < min ? min : min + (Math.floor((v - min) / step) + 1) * step;
const stepDown = (v: number, min: number, step: number) =>
  v <= min ? min : min + (Math.ceil((v - min) / step) - 1) * step;

function PaxStepper({
  label,
  value,
  min,
  step,
  onChange,
  onStep,
}: {
  label: string;
  value: number;
  min: number;
  step: number;
  onChange: (n: number) => void;
  onStep: (n: number) => void;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Pax for ${label}`}>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-10"
        aria-label={`${step} fewer pax for ${label}`}
        disabled={value <= min}
        onClick={() => onStep(stepDown(value, min, step))}
      >
        <Minus className="size-4" aria-hidden="true" />
      </Button>
      <Input
        type="number"
        inputMode="numeric"
        className="h-10 w-20 text-center tabular-nums"
        aria-label={`Pax for ${label}`}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-10"
        aria-label={`${step} more pax for ${label}`}
        onClick={() => onStep(stepUp(value, min, step))}
      >
        <Plus className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
