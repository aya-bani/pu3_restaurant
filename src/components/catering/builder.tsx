import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { MY_ACCOUNT_KEY } from "@/components/account/address-book";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { useCheckoutAddress } from "@/components/food/use-checkout-address";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSessionState } from "@/components/use-session-state";
import { lovable } from "@/integrations/lovable";
import { formatSgPhone, sortAddresses, type SavedAddress } from "@/lib/account";
import { getMyAccount } from "@/lib/account.functions";
import { rememberAfterSignIn } from "@/lib/after-sign-in";
import {
  CORPORATE_NEEDS,
  CORPORATE_NOTICE,
  LOGISTICS_NOTICE,
  SETUP_TYPES,
  UNLOADING_DISTANCES,
  cateringRefusal,
  formatCents,
  perPaxInclusive,
  reviewNotice,
  withGst,
  type CateringCatalogue,
  type CateringPackage,
  type CateringQuote,
  type CateringRefusal,
  type CateringRequest,
  type CorporateNeed,
} from "@/lib/catering";
import {
  createGuestCatering,
  createMyCatering,
  quoteGuestCatering,
  quoteMyCatering,
} from "@/lib/catering.functions";
import { sgDateString } from "@/lib/reservations";
import { cn } from "@/lib/utils";
import { rememberCateringOrder } from "./remembered-order";
import { submissionIdFor, type SubmissionId } from "@/lib/submission-id";
import { CateringPriceBreakdown } from "./price-breakdown";

const NO_ADDRESSES: SavedAddress[] = [];

function useSettled<T>(value: T, ms = 450): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

function Section({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6"
    >
      <h2 className="text-xl font-semibold">{title}</h2>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="mt-1.5">{children}</div>
      {hint && !error && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p className="mt-1 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
  disabled,
  detail,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  detail?: string;
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm",
        disabled && "cursor-not-allowed opacity-50",
        checked && "border-primary bg-primary/5",
      )}
    >
      <input
        type="checkbox"
        className="size-4 accent-[var(--primary)]"
        checked={checked}
        disabled={disabled ?? false}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="flex-1">{label}</span>
      {detail && <span className="text-muted-foreground">{detail}</span>}
    </label>
  );
}

function YesNo({
  name,
  label,
  value,
  onChange,
}: {
  name: string;
  label: string;
  value: boolean | null;
  onChange: (v: boolean) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{label}</legend>
      <div className="mt-1.5 flex gap-3">
        {[
          ["Yes", true],
          ["No", false],
        ].map(([t, v]) => (
          <label key={String(t)} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={name}
              checked={value === v}
              onChange={() => onChange(v as boolean)}
            />
            {t as string}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type Problem = { section: string; message: string };

type Linked = Extract<Awaited<ReturnType<typeof getMyAccount>>, { linked: true }>;

/**
 * Waits until it is known who is asking (signed out, or a signed-in customer with their
 * saved addresses), so the saved-address selection starts from the right state.
 */
export function CateringBuilder(props: {
  catalogue: CateringCatalogue;
  packageCode: string | null;
  onPackageChange: (code: string) => void;
}) {
  const session = useSessionState();
  const loadAccount = useServerFn(getMyAccount);
  const account = useQuery({
    queryKey: MY_ACCOUNT_KEY,
    queryFn: () => loadAccount(),
    enabled: session === "signed-in",
  });
  if (session === "checking" || (session === "signed-in" && account.isPending)) {
    return <p className="text-muted-foreground">Loading…</p>;
  }
  const linked = session === "signed-in" && account.data?.linked ? account.data : null;
  return <BuilderForm {...props} session={session} linked={linked} />;
}

function BuilderForm({
  catalogue,
  packageCode,
  onPackageChange,
  session,
  linked,
}: {
  catalogue: CateringCatalogue;
  packageCode: string | null;
  onPackageChange: (code: string) => void;
  session: "signed-out" | "signed-in" | "checking";
  linked: Linked | null;
}) {
  const navigate = useNavigate();
  const guest = !linked;
  const savedAddresses = useMemo(
    () => (linked ? sortAddresses(linked.addresses) : NO_ADDRESSES),
    [linked],
  );
  const addr = useCheckoutAddress(savedAddresses, guest);

  const pkg: CateringPackage | undefined = catalogue.packages.find((p) => p.code === packageCode);
  const pricing = catalogue.pricing;

  const [pax, setPax] = useState("");
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [eventDate, setEventDate] = useState("");
  const [serveTime, setServeTime] = useState("");
  const [collectionTime, setCollectionTime] = useState("");
  const [nextDay, setNextDay] = useState(false);
  const [eventType, setEventType] = useState("");
  const [venueName, setVenueName] = useState("");
  const [setupType, setSetupType] = useState<"STANDARD" | "NO_TABLE">("STANDARD");
  const [setupOther, setSetupOther] = useState("");
  const [lift, setLift] = useState<boolean | null>(null);
  const [distance, setDistance] = useState<CateringRequest["unloading_distance"]>("UNSURE");
  const [difficult, setDifficult] = useState(false);
  const [security, setSecurity] = useState(false);
  const [pass, setPass] = useState(false);
  const [escort, setEscort] = useState(false);
  const [accessNotes, setAccessNotes] = useState("");
  const [contact, setContact] = useState({ name: "", email: "", mobile: "" });
  const [onsite, setOnsite] = useState({ name: "", mobile: "" });
  const [corporate, setCorporate] = useState(false);
  const [company, setCompany] = useState({
    name: "",
    uen: "",
    billing: "",
    po: "",
    notes: "",
  });
  const [needs, setNeeds] = useState<CorporateNeed[]>([]);
  const [notes, setNotes] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const requestId = useRef<SubmissionId | null>(null);

  // A signed-in customer's details fill the contact fields once (editable for this request).
  const prefilled = useRef(false);
  useEffect(() => {
    if (linked && !prefilled.current) {
      prefilled.current = true;
      setContact({
        name: linked.customer.fullName,
        email: linked.customer.email,
        mobile: formatSgPhone(linked.customer.phone),
      });
    }
  }, [linked]);

  // Changing package clears menu picks (they belong to a package's courses).
  const lastPackage = useRef(packageCode);
  useEffect(() => {
    if (lastPackage.current !== packageCode) {
      lastPackage.current = packageCode;
      setPicked({});
    }
  }, [packageCode]);

  const paxNumber = pax.trim() === "" ? null : Number(pax);
  const minPax = pkg?.minPax ?? 50;
  const paxProblem =
    paxNumber === null
      ? "Enter how many guests."
      : !Number.isInteger(paxNumber) || paxNumber <= 0
        ? "Enter a whole number of guests."
        : paxNumber < minPax
          ? `Catering packages start from ${minPax} guests.`
          : pkg?.maxPax && paxNumber > pkg.maxPax
            ? `This package serves up to ${pkg.maxPax} guests online. Please contact PU3 for larger events.`
            : pkg && pkg.paxStep > 1 && paxNumber % pkg.paxStep !== 0
              ? `Please book in steps of ${pkg.paxStep} guests.`
              : null;

  const menuProblems =
    pkg?.courses.filter((c) => (picked[c.id]?.length ?? 0) !== c.chooseCount) ?? [];
  const today = sgDateString();
  const collectionProblem =
    serveTime && collectionTime && !nextDay && collectionTime <= serveTime
      ? "Collection is after serving time on the same day. Choose a later time, or choose next-day collection."
      : null;

  const venueAddress = addr.fields.address.trim();
  const postal = addr.fields.postalCode.trim();

  const request = useMemo((): CateringRequest | null => {
    if (!pkg || paxNumber === null) return null;
    return {
      package_code: pkg.code,
      pax: paxNumber,
      selections: pkg.courses.map((c) => ({ course_id: c.id, option_ids: picked[c.id] ?? [] })),
      event_date: eventDate,
      serve_time: serveTime,
      collection_time: collectionTime,
      collection_next_day: nextDay,
      event_type: eventType.trim() || null,
      venue_name: venueName.trim(),
      venue_address: venueAddress,
      postal_code: postal,
      unit_number: addr.fields.unitNumber.trim() || null,
      saved_address_id: addr.useSavedId && addr.selected ? addr.selected.id : null,
      setup_type: setupType,
      // Not offered on the public form; staff arrange these with the customer if agreed.
      extra_tables_requested: 0,
      extra_chairs_requested: 0,
      setup_other_request: setupOther.trim() || null,
      has_direct_lift: lift,
      unloading_distance: distance,
      difficult_access: difficult,
      security_check: security,
      pass_exchange: pass,
      escort_required: escort,
      access_notes: accessNotes.trim() || null,
      onsite_contact_name: onsite.name.trim() || null,
      onsite_contact_mobile: onsite.mobile.trim() || null,
      company_name: corporate ? company.name.trim() || null : null,
      corporate_needs: corporate ? needs : [],
      company_uen: corporate ? company.uen.trim() || null : null,
      billing_address: corporate ? company.billing.trim() || null : null,
      po_number: corporate ? company.po.trim() || null : null,
      corporate_notes: corporate ? company.notes.trim() || null : null,
      customer_notes: notes.trim() || null,
      contact_name: contact.name.trim() || null,
      contact_email: contact.email.trim() || null,
      contact_mobile: contact.mobile.trim() || null,
    };
  }, [
    pkg,
    paxNumber,
    picked,
    eventDate,
    serveTime,
    collectionTime,
    nextDay,
    eventType,
    venueName,
    venueAddress,
    postal,
    addr.fields.unitNumber,
    addr.useSavedId,
    addr.selected,
    setupType,
    setupOther,
    lift,
    distance,
    difficult,
    security,
    pass,
    escort,
    accessNotes,
    onsite,
    corporate,
    company,
    needs,
    notes,
    contact,
  ]);

  // Ask for an estimate once the parts that decide the price and the venue are filled in.
  const quotable =
    request !== null &&
    !paxProblem &&
    menuProblems.length === 0 &&
    Boolean(eventDate && serveTime && collectionTime) &&
    !collectionProblem &&
    venueName.trim().length > 0 &&
    venueAddress.length >= 5 &&
    /^\d{6}$/.test(postal);
  const settled = useSettled(quotable ? request : null);
  const quoteMine = useServerFn(quoteMyCatering);
  const quoteGuest = useServerFn(quoteGuestCatering);
  const quoteQuery = useQuery({
    queryKey: ["catering-quote", guest, settled],
    enabled: settled !== null,
    retry: false,
    queryFn: async () => {
      const call = guest ? quoteGuest : quoteMine;
      return call({ data: { order: settled! } });
    },
  });
  const quoteStale = quotable && settled !== request;
  const quote: CateringQuote | null =
    !quoteStale && quoteQuery.data?.ok ? quoteQuery.data.quote : null;
  const refusal: CateringRefusal | null =
    !quoteStale && quoteQuery.data && !quoteQuery.data.ok ? quoteQuery.data : null;

  const problems: Problem[] = [];
  if (!pkg) problems.push({ section: "package", message: "Choose a package." });
  if (paxProblem) problems.push({ section: "pax", message: paxProblem });
  for (const c of menuProblems) {
    problems.push({
      section: "menu",
      message: `${c.name}: choose ${c.chooseCount}.`,
    });
  }
  if (!eventDate) problems.push({ section: "event", message: "Choose the event date." });
  else if (eventDate < today)
    problems.push({ section: "event", message: "The event date can't be in the past." });
  if (!serveTime) problems.push({ section: "event", message: "Choose the serving time." });
  if (!collectionTime) problems.push({ section: "event", message: "Choose the collection time." });
  if (collectionProblem) problems.push({ section: "event", message: collectionProblem });
  if (!venueName.trim()) problems.push({ section: "venue", message: "Enter the venue name." });
  if (venueAddress.length < 5)
    problems.push({ section: "venue", message: "Enter the venue address." });
  if (!/^\d{6}$/.test(postal))
    problems.push({ section: "venue", message: "Enter a 6-digit postal code." });
  if (lift === null)
    problems.push({ section: "access", message: "Tell us whether there is a direct lift." });
  if (!contact.name.trim()) problems.push({ section: "contact", message: "Enter your name." });
  if (!/^\S+@\S+\.\S+$/.test(contact.email.trim()))
    problems.push({ section: "contact", message: "Enter a valid email." });
  if (contact.mobile.replace(/\D/g, "").length < 8)
    problems.push({ section: "contact", message: "Enter your mobile number." });
  if (corporate && !company.name.trim())
    problems.push({ section: "corporate", message: "Enter the company or organisation name." });
  const showProblem = (section: string) =>
    attempted ? problems.filter((p) => p.section === section) : [];
  const sectionError = (section: string) => {
    const shown = showProblem(section);
    return shown.length ? shown.map((p) => p.message).join(" ") : undefined;
  };

  const createMine = useServerFn(createMyCatering);
  const createGuest = useServerFn(createGuestCatering);

  const submit = async () => {
    setAttempted(true);
    setSubmitError(null);
    if (problems.length > 0 || !request) {
      document.getElementById(`catering-${problems[0]?.section ?? "package"}`)?.scrollIntoView();
      return;
    }
    // Same payload again (e.g. after a network error) keeps its id, so the database returns
    // the first request instead of making a second; any edit gets a fresh id.
    requestId.current = submissionIdFor(requestId.current, { guest, request });
    setSubmitting(true);
    try {
      const call = guest ? createGuest : createMine;
      const result = await call({ data: { order: request, requestId: requestId.current.id } });
      if (!result.ok) {
        const msg = "message" in result ? result.message : cateringRefusal(null).message;
        setSubmitError(msg);
        return;
      }
      const access = guest
        ? { kind: "guest" as const, mobile: contact.mobile.trim(), email: contact.email.trim() }
        : { kind: "mine" as const };
      rememberCateringOrder({ order: result.order, access, justCreated: true });
      void navigate({ to: "/catering/request", search: { ref: result.order.reference } });
    } catch {
      setSubmitError("We couldn't send your request just now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const [signInError, setSignInError] = useState<string | null>(null);
  const google = async () => {
    rememberAfterSignIn("/catering");
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/sign-in`,
    });
    if (result.error)
      setSignInError("Sign-in didn't complete. Please try again, or continue as a guest.");
  };

  const reviewLines = quote ? reviewNotice(quote) : [];
  const setupFeeLine = `${formatCents(withGst(pricing.setupFeeStandardCents, pricing.gstRateBp))} incl. GST (collection before ${formatLate(pricing.setupLateFromMinutes)}), or ${formatCents(withGst(pricing.setupFeeLateCents, pricing.gstRateBp))} incl. GST (collection at ${formatLate(pricing.setupLateFromMinutes)} or later, or next day)`;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Section id="catering-package" title="1. Package">
          <div className="grid gap-2 sm:grid-cols-2">
            {catalogue.packages.map((p) => (
              <label
                key={p.code}
                className={cn(
                  "flex cursor-pointer flex-col rounded-xl border border-border p-3 text-sm",
                  p.code === packageCode && "border-primary bg-primary/5",
                )}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <input
                    type="radio"
                    name="package"
                    checked={p.code === packageCode}
                    onChange={() => onPackageChange(p.code)}
                  />
                  {p.name}
                </span>
                <span className="mt-1 text-muted-foreground">
                  From {perPaxInclusive(p.basePriceCents, pricing.gstRateBp)} incl. GST
                </span>
              </label>
            ))}
          </div>
          {sectionError("package") && (
            <p className="text-sm text-destructive" role="alert">
              {sectionError("package")}
            </p>
          )}
        </Section>

        <Section id="catering-pax" title="2. Number of guests">
          <Field
            id="catering-pax-input"
            label="Pax"
            error={paxProblem && (attempted || pax !== "") ? paxProblem : undefined}
            hint={`Minimum ${minPax} pax`}
          >
            <Input
              id="catering-pax-input"
              className="h-11 max-w-40"
              type="number"
              inputMode="numeric"
              min={minPax}
              value={pax}
              onChange={(e) => setPax(e.target.value)}
            />
          </Field>
        </Section>

        <Section
          id="catering-menu"
          title="3. Menu"
          hint={pkg ? undefined : "Choose a package to see its menu."}
        >
          {pkg?.courses.map((course) => {
            const chosen = picked[course.id] ?? [];
            const atCap = chosen.length >= course.chooseCount;
            return (
              <fieldset key={course.id} aria-label={course.name}>
                <legend className="flex w-full items-baseline justify-between gap-3 text-sm font-semibold">
                  <span>{course.name}</span>
                  <span
                    className={cn(
                      "font-normal",
                      chosen.length === course.chooseCount
                        ? "text-primary"
                        : "text-muted-foreground",
                    )}
                  >
                    Selected {chosen.length} of {course.chooseCount}
                  </span>
                </legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {course.options.map((o) => {
                    const on = chosen.includes(o.id);
                    const extra =
                      o.surchargeCents !== 0
                        ? `${o.surchargeCents > 0 ? "+" : ""}${perPaxInclusive(o.surchargeCents, pricing.gstRateBp)}`
                        : undefined;
                    if (course.chooseCount === 1) {
                      return (
                        <label
                          key={o.id}
                          className={cn(
                            "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm",
                            on && "border-primary bg-primary/5",
                          )}
                        >
                          <input
                            type="radio"
                            name={`course-${course.id}`}
                            checked={on}
                            onChange={() => setPicked((s) => ({ ...s, [course.id]: [o.id] }))}
                          />
                          <span className="flex-1">{o.name}</span>
                          {extra && <span className="text-muted-foreground">{extra}</span>}
                        </label>
                      );
                    }
                    return (
                      <Check
                        key={o.id}
                        label={o.name}
                        checked={on}
                        disabled={!on && atCap}
                        {...(extra ? { detail: extra } : {})}
                        onChange={(v) =>
                          setPicked((s) => {
                            const cur = s[course.id] ?? [];
                            return {
                              ...s,
                              [course.id]: v ? [...cur, o.id] : cur.filter((x) => x !== o.id),
                            };
                          })
                        }
                      />
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
          {attempted && menuProblems.length > 0 && (
            <p className="text-sm text-destructive" role="alert">
              {menuProblems.map((c) => `${c.name}: choose ${c.chooseCount}.`).join(" ")}
            </p>
          )}
        </Section>

        <Section id="catering-event" title="4. Event">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="catering-date" label="Event date">
              <Input
                id="catering-date"
                className="h-11"
                type="date"
                min={today}
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
              />
            </Field>
            <Field id="catering-serve" label="Serving time">
              <Input
                id="catering-serve"
                className="h-11"
                type="time"
                value={serveTime}
                onChange={(e) => setServeTime(e.target.value)}
              />
            </Field>
            <Field id="catering-collect" label="Collection time">
              <Input
                id="catering-collect"
                className="h-11"
                type="time"
                value={collectionTime}
                onChange={(e) => setCollectionTime(e.target.value)}
              />
            </Field>
          </div>
          <Check label="Collect the next day" checked={nextDay} onChange={setNextDay} />
          <p className="text-sm text-muted-foreground">
            Collection is after serving time on the same day, unless you choose next-day collection.
          </p>
          {collectionProblem && (
            <p className="text-sm text-destructive" role="alert">
              {collectionProblem}
            </p>
          )}
          <Field id="catering-event-type" label="Type of event (optional)">
            <Input
              id="catering-event-type"
              className="h-11"
              maxLength={100}
              placeholder="e.g. Wedding, Family gathering, Office event"
              value={eventType}
              onChange={(e) => setEventType(e.target.value)}
            />
          </Field>
          {sectionError("event") && (
            <p className="text-sm text-destructive" role="alert">
              {sectionError("event")}
            </p>
          )}
        </Section>

        <Section id="catering-venue" title="5. Venue">
          {linked && savedAddresses.length > 0 && (
            <fieldset>
              <legend className="text-sm font-medium">Use a saved address</legend>
              <div className="mt-2 space-y-2">
                {savedAddresses.map((a) => (
                  <label
                    key={a.id}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm",
                      addr.choice === a.id && "border-primary bg-primary/5",
                    )}
                  >
                    <input
                      type="radio"
                      name="saved-address"
                      checked={addr.choice === a.id}
                      onChange={() => addr.selectSaved(a.id)}
                    />
                    <span>
                      <span className="font-medium">{a.label}</span>
                      <br />
                      <span className="text-muted-foreground">
                        {a.address}, Singapore {a.postalCode}
                      </span>
                    </span>
                  </label>
                ))}
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm">
                  <input
                    type="radio"
                    name="saved-address"
                    checked={addr.choice === "other"}
                    onChange={addr.selectOther}
                  />
                  Another address
                </label>
              </div>
              {addr.edited && (
                <p className="mt-2 text-sm text-muted-foreground">
                  You've changed this address for this request only. Your saved address isn't
                  changed.
                </p>
              )}
            </fieldset>
          )}
          <Field id="catering-venue-name" label="Venue name">
            <Input
              id="catering-venue-name"
              className="h-11"
              maxLength={150}
              placeholder="e.g. Home / Residence, Office, Event Hall"
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
            />
          </Field>
          <Field id="catering-address" label="Address">
            <Input
              id="catering-address"
              className="h-11"
              maxLength={300}
              autoComplete="street-address"
              value={addr.fields.address}
              onChange={(e) => addr.setField("address", e.target.value)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="catering-postal" label="Postal code">
              <Input
                id="catering-postal"
                className="h-11"
                inputMode="numeric"
                maxLength={6}
                value={addr.fields.postalCode}
                onChange={(e) => addr.setField("postalCode", e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field id="catering-unit" label="Unit number (optional)">
              <Input
                id="catering-unit"
                className="h-11"
                maxLength={30}
                placeholder="#00-00"
                value={addr.fields.unitNumber}
                onChange={(e) => addr.setField("unitNumber", e.target.value)}
              />
            </Field>
          </div>
          {sectionError("venue") && (
            <p className="text-sm text-destructive" role="alert">
              {sectionError("venue")}
            </p>
          )}
        </Section>

        <Section id="catering-setup" title="6. Setup">
          <div className="grid gap-2 sm:grid-cols-2">
            {SETUP_TYPES.map((s) => (
              <label
                key={s.id}
                className={cn(
                  "flex cursor-pointer flex-col rounded-xl border border-border p-3 text-sm",
                  setupType === s.id && "border-primary bg-primary/5",
                )}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <input
                    type="radio"
                    name="setup-type"
                    checked={setupType === s.id}
                    onChange={() => setSetupType(s.id)}
                  />
                  {s.label}
                </span>
                <span className="mt-1 text-muted-foreground">{s.hint}</span>
              </label>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Setup and teardown: {setupFeeLine}.</p>
          <Field
            id="catering-setup-other"
            label="Special requests or additional requirements (optional)"
          >
            <Textarea
              id="catering-setup-other"
              maxLength={1000}
              value={setupOther}
              onChange={(e) => setSetupOther(e.target.value)}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Let us know if there is anything else PU3 should be aware of for your event. Additional
            arrangements are subject to review and availability.
          </p>
        </Section>

        <Section id="catering-access" title="7. Access and logistics">
          <YesNo
            name="lift"
            label="Is there a direct lift to the serving area?"
            value={lift}
            onChange={setLift}
          />
          <Field
            id="catering-distance"
            label="How far is the unloading point from the serving area?"
          >
            <select
              id="catering-distance"
              className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={distance}
              onChange={(e) => setDistance(e.target.value as CateringRequest["unloading_distance"])}
            >
              {UNLOADING_DISTANCES.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-2 sm:grid-cols-2">
            <Check
              label="Access is difficult (stairs, narrow paths)"
              checked={difficult}
              onChange={setDifficult}
            />
            <Check label="Security check on arrival" checked={security} onChange={setSecurity} />
            <Check label="Pass exchange needed" checked={pass} onChange={setPass} />
            <Check label="We need an escort" checked={escort} onChange={setEscort} />
          </div>
          <Field id="catering-access-notes" label="Access notes (optional)">
            <Textarea
              id="catering-access-notes"
              maxLength={1000}
              placeholder="Loading bay, lift booking, parking, who to meet…"
              value={accessNotes}
              onChange={(e) => setAccessNotes(e.target.value)}
            />
          </Field>
          {quote?.logisticsAttention && (
            <p className="rounded-xl bg-muted p-3 text-sm" role="status">
              {LOGISTICS_NOTICE}
            </p>
          )}
          {sectionError("access") && (
            <p className="text-sm text-destructive" role="alert">
              {sectionError("access")}
            </p>
          )}
        </Section>

        <Section id="catering-contact" title="8. Your contact details">
          {session === "signed-out" && (
            <div className="rounded-xl border border-border p-3 text-sm">
              <p className="text-muted-foreground">
                Sign in to fill in your details and saved addresses, or continue below as a guest.
              </p>
              <div className="mt-3 max-w-xs">
                <GoogleSignInButton busy={false} onClick={google} />
              </div>
              {signInError && (
                <p className="mt-2 text-destructive" role="alert">
                  {signInError}
                </p>
              )}
            </div>
          )}
          {linked && (
            <p className="text-sm text-muted-foreground">
              Filled in from your PU3 account. You can change them for this request.
            </p>
          )}
          <Field id="catering-name" label="Your name">
            <Input
              id="catering-name"
              className="h-11"
              autoComplete="name"
              value={contact.name}
              onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="catering-email" label="Email">
              <Input
                id="catering-email"
                className="h-11"
                type="email"
                autoComplete="email"
                value={contact.email}
                onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))}
              />
            </Field>
            <Field id="catering-mobile" label="Mobile number">
              <Input
                id="catering-mobile"
                className="h-11"
                type="tel"
                autoComplete="tel-national"
                placeholder="9123 4567"
                value={contact.mobile}
                onChange={(e) => setContact((c) => ({ ...c, mobile: e.target.value }))}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="catering-onsite-name" label="On-site contact name (optional)">
              <Input
                id="catering-onsite-name"
                className="h-11"
                value={onsite.name}
                onChange={(e) => setOnsite((c) => ({ ...c, name: e.target.value }))}
              />
            </Field>
            <Field id="catering-onsite-mobile" label="On-site contact mobile (optional)">
              <Input
                id="catering-onsite-mobile"
                className="h-11"
                type="tel"
                value={onsite.mobile}
                onChange={(e) => setOnsite((c) => ({ ...c, mobile: e.target.value }))}
              />
            </Field>
          </div>
          <Field id="catering-notes" label="Anything else we should know? (optional)">
            <Textarea
              id="catering-notes"
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
          {sectionError("contact") && (
            <p className="text-sm text-destructive" role="alert">
              {sectionError("contact")}
            </p>
          )}
        </Section>

        <Section id="catering-corporate" title="9. Company or organisation">
          <Check
            label="Ordering for a company or organisation?"
            checked={corporate}
            onChange={setCorporate}
          />
          {corporate && (
            <div className="space-y-4">
              <Field id="catering-company" label="Company or organisation name">
                <Input
                  id="catering-company"
                  className="h-11"
                  maxLength={200}
                  value={company.name}
                  onChange={(e) => setCompany((c) => ({ ...c, name: e.target.value }))}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="catering-uen" label="UEN (optional)">
                  <Input
                    id="catering-uen"
                    className="h-11"
                    maxLength={20}
                    value={company.uen}
                    onChange={(e) => setCompany((c) => ({ ...c, uen: e.target.value }))}
                  />
                </Field>
                <Field id="catering-po" label="PO number (optional)">
                  <Input
                    id="catering-po"
                    className="h-11"
                    maxLength={60}
                    value={company.po}
                    onChange={(e) => setCompany((c) => ({ ...c, po: e.target.value }))}
                  />
                </Field>
              </div>
              <Field id="catering-billing" label="Billing address (optional)">
                <Textarea
                  id="catering-billing"
                  maxLength={300}
                  value={company.billing}
                  onChange={(e) => setCompany((c) => ({ ...c, billing: e.target.value }))}
                />
              </Field>
              <fieldset>
                <legend className="text-sm font-medium">What does your company need?</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {CORPORATE_NEEDS.map((n) => (
                    <Check
                      key={n.id}
                      label={n.label}
                      checked={needs.includes(n.id)}
                      onChange={(v) =>
                        setNeeds((s) => (v ? [...s, n.id] : s.filter((x) => x !== n.id)))
                      }
                    />
                  ))}
                </div>
              </fieldset>
              <Field id="catering-corp-notes" label="Procurement notes (optional)">
                <Textarea
                  id="catering-corp-notes"
                  maxLength={2000}
                  value={company.notes}
                  onChange={(e) => setCompany((c) => ({ ...c, notes: e.target.value }))}
                />
              </Field>
              <p className="rounded-xl bg-muted p-3 text-sm">{CORPORATE_NOTICE}</p>
            </div>
          )}
          {sectionError("corporate") && (
            <p className="text-sm text-destructive" role="alert">
              {sectionError("corporate")}
            </p>
          )}
        </Section>

        <div className="space-y-3 lg:hidden">{estimatePanel()}</div>

        <div className="space-y-3">
          {submitError && (
            <p className="text-sm text-destructive" role="alert">
              {submitError}
            </p>
          )}
          {attempted && problems.length > 0 && (
            <div className="rounded-xl border border-destructive/40 p-3 text-sm" role="alert">
              <p className="font-medium text-destructive">Please check:</p>
              <ul className="mt-1 list-disc pl-5">
                {problems.slice(0, 6).map((p) => (
                  <li key={p.message}>{p.message}</li>
                ))}
              </ul>
            </div>
          )}
          <Button type="submit" className="h-12 w-full text-base" disabled={submitting}>
            {submitting ? "Sending…" : "Send catering request"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            This is a request, not a booking. Nothing is confirmed until PU3 has reviewed and
            approved it.
          </p>
        </div>
      </form>

      <aside className="hidden lg:block">
        <div className="sticky top-6 space-y-3">{estimatePanel()}</div>
      </aside>
    </div>
  );

  function estimatePanel() {
    if (quote) {
      return (
        <>
          <CateringPriceBreakdown p={quote} />
          {reviewLines.map((l) => (
            <p key={l} className="rounded-xl bg-muted p-3 text-sm" role="status">
              {l}
            </p>
          ))}
        </>
      );
    }
    if (refusal && !quoteStale) {
      return (
        <p className="rounded-2xl border border-border bg-card p-5 text-sm" role="alert">
          {refusal.message}
        </p>
      );
    }
    return (
      <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
        {paxProblem && pax !== ""
          ? paxProblem
          : quoteStale || quoteQuery.isFetching
            ? "Updating your estimate…"
            : "Choose your package, guests, menu, date, times and venue to see your estimated price."}
      </p>
    );
  }
}

function formatLate(minutes: number) {
  const h = Math.floor(minutes / 60);
  return `${h > 12 ? h - 12 : h} ${h >= 12 ? "PM" : "AM"}`;
}
