import { useMutation } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { placeOrder } from "@/lib/orders.functions";
import {
  PAX_OPTIONS,
  PROGRAMME,
  fieldErrors,
  formatSGD,
  isPax,
  orderSchema,
  priceCentsForPax,
  type OrderInput,
  type Pax,
} from "@/lib/tingkat";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/order")({
  validateSearch: (s: Record<string, unknown>): { pax?: Pax } => {
    const n = Number(s["pax"]);
    return isPax(n) ? { pax: n } : {};
  },
  head: () => ({
    meta: [
      { title: "Order Ramadan Tingkat 2027 — PU3 Restaurant" },
      {
        name: "description",
        content:
          "Choose a Ramadan Tingkat package for 2 to 6 pax and tell PU3 Restaurant where to deliver.",
      },
      { property: "og:title", content: "Order Ramadan Tingkat 2027 — PU3 Restaurant" },
      {
        property: "og:description",
        content: "Choose a package for 2 to 6 pax and tell us where to deliver.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: OrderPage,
});

const STEP_LABELS = ["Package", "Your details", "Review"] as const;

const EMPTY = {
  fullName: "",
  email: "",
  phone: "",
  address: "",
  postalCode: "",
  unitNumber: "",
  instructions: "",
};
type FormKey = keyof typeof EMPTY;

function OrderPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pax, setPax] = useState<Pax | null>(search.pax ?? null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const place = useServerFn(placeOrder);
  const mutation = useMutation({
    mutationFn: (input: OrderInput) => place({ data: input }),
    onSuccess: (result) => {
      navigate({ to: "/confirmation/$token", params: { token: result.token } });
    },
    onError: () => {
      toast.error("We couldn't save your order. Please try again.");
    },
  });

  const set = (key: FormKey) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!(key in e)) return e;
      const rest = { ...e };
      delete rest[key];
      return rest;
    });
  };

  const goTo = (next: 1 | 2 | 3) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const reviewDetails = () => {
    const parsed = orderSchema.safeParse({ ...form, pax });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    goTo(3);
  };

  const submit = () => {
    if (pax == null) return;
    mutation.mutate({ ...form, pax });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-3xl font-semibold sm:text-4xl">Order your tingkat</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {PROGRAMME.dates} · {PROGRAMME.days} · {PROGRAMME.deliveryDays} delivery days
        </p>

        <ol className="mt-6 grid grid-cols-3 gap-2" aria-label="Order steps">
          {STEP_LABELS.map((label, i) => {
            const n = i + 1;
            return (
              <li key={label} aria-current={step === n ? "step" : undefined}>
                <div className={cn("h-1 rounded-full", n <= step ? "bg-primary" : "bg-border")} />
                <p
                  className={cn(
                    "mt-2 text-xs font-semibold",
                    n <= step ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {n}. {label}
                </p>
              </li>
            );
          })}
        </ol>

        {step === 1 && (
          <section className="mt-8">
            <h2 className="text-xl font-semibold">How many are you ordering for?</h2>
            <div role="radiogroup" aria-label="Package size" className="mt-4 grid gap-3">
              {PAX_OPTIONS.map((option) => {
                const selected = pax === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`${option} pax, ${formatSGD(priceCentsForPax(option))} nett`}
                    onClick={() => setPax(option)}
                    className={cn(
                      "grid min-h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-xl border bg-card px-4 py-3 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-primary ring-1 ring-primary"
                        : "border-border hover:border-primary/60",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 items-center justify-center rounded-full border",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input",
                      )}
                      aria-hidden="true"
                    >
                      {selected && <Check className="size-4" />}
                    </span>
                    <span className="font-display text-xl font-semibold">{option} pax</span>
                    <span className="text-right">
                      <span className="block text-lg font-bold text-primary">
                        {formatSGD(priceCentsForPax(option))}
                      </span>
                      <span className="block text-xs text-muted-foreground">nett</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <Button
              className="mt-6 h-12 w-full text-base"
              disabled={pax == null}
              onClick={() => goTo(2)}
            >
              Continue
            </Button>
          </section>
        )}

        {step === 2 && (
          <form
            className="mt-8 space-y-8"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              reviewDetails();
            }}
          >
            <fieldset className="space-y-4">
              <legend className="font-display text-xl font-semibold">Contact details</legend>
              <Field id="fullName" label="Full name" error={errors["fullName"]}>
                <Input
                  id="fullName"
                  autoComplete="name"
                  maxLength={100}
                  value={form.fullName}
                  onChange={(e) => set("fullName")(e.target.value)}
                  aria-invalid={"fullName" in errors}
                  className="h-11"
                />
              </Field>
              <Field id="phone" label="Mobile number" error={errors["phone"]}>
                <Input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={20}
                  placeholder="8-digit Singapore number"
                  value={form.phone}
                  onChange={(e) => set("phone")(e.target.value)}
                  aria-invalid={"phone" in errors}
                  className="h-11"
                />
              </Field>
              <Field id="email" label="Email" error={errors["email"]}>
                <Input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  maxLength={255}
                  value={form.email}
                  onChange={(e) => set("email")(e.target.value)}
                  aria-invalid={"email" in errors}
                  className="h-11"
                />
              </Field>
            </fieldset>

            <fieldset className="space-y-4">
              <legend className="font-display text-xl font-semibold">Delivery</legend>
              <Field id="address" label="Delivery address" error={errors["address"]}>
                <Input
                  id="address"
                  autoComplete="street-address"
                  maxLength={300}
                  placeholder="Block and street name"
                  value={form.address}
                  onChange={(e) => set("address")(e.target.value)}
                  aria-invalid={"address" in errors}
                  className="h-11"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="postalCode" label="Postal code" error={errors["postalCode"]}>
                  <Input
                    id="postalCode"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={6}
                    value={form.postalCode}
                    onChange={(e) => set("postalCode")(e.target.value)}
                    aria-invalid={"postalCode" in errors}
                    className="h-11"
                  />
                </Field>
                <Field
                  id="unitNumber"
                  label="Unit number"
                  hint="Leave blank for landed homes"
                  error={errors["unitNumber"]}
                >
                  <Input
                    id="unitNumber"
                    maxLength={20}
                    placeholder="#00-00"
                    value={form.unitNumber}
                    onChange={(e) => set("unitNumber")(e.target.value)}
                    aria-invalid={"unitNumber" in errors}
                    className="h-11"
                  />
                </Field>
              </div>
              <Field
                id="instructions"
                label="Delivery instructions"
                hint="Optional"
                error={errors["instructions"]}
              >
                <Textarea
                  id="instructions"
                  rows={3}
                  maxLength={500}
                  placeholder="e.g. leave at the door, call on arrival"
                  value={form.instructions}
                  onChange={(e) => set("instructions")(e.target.value)}
                  aria-invalid={"instructions" in errors}
                />
              </Field>
            </fieldset>

            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <Button type="button" variant="outline" className="h-12" onClick={() => goTo(1)}>
                Back
              </Button>
              <Button type="submit" className="h-12 text-base">
                Review order
              </Button>
            </div>
          </form>
        )}

        {step === 3 && pax != null && (
          <section className="mt-8">
            <h2 className="text-xl font-semibold">Order summary</h2>
            <div className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
              <SummaryRow label="Package">
                {PROGRAMME.name}, {pax} pax
                <span className="block text-sm text-muted-foreground">
                  {PROGRAMME.deliveryDays} delivery days · {PROGRAMME.dates}
                </span>
              </SummaryRow>
              <SummaryRow label="Contact">
                {form.fullName.trim()}
                <span className="block text-sm text-muted-foreground">
                  {form.phone.trim()} · {form.email.trim()}
                </span>
              </SummaryRow>
              <SummaryRow label="Deliver to">
                {form.address.trim()}
                {form.unitNumber.trim() && `, ${form.unitNumber.trim()}`}
                <span className="block text-sm text-muted-foreground">
                  Singapore {form.postalCode.trim()}
                </span>
              </SummaryRow>
              {form.instructions.trim() && (
                <SummaryRow label="Instructions">{form.instructions.trim()}</SummaryRow>
              )}
              <div className="flex items-baseline justify-between gap-4 p-4">
                <span className="font-semibold">Total</span>
                <span className="font-display text-2xl font-semibold text-primary">
                  {formatSGD(priceCentsForPax(pax))}{" "}
                  <span className="font-sans text-sm font-medium text-muted-foreground">nett</span>
                </span>
              </div>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              No payment is taken now. Our team will contact you about payment after you place your
              order.
            </p>
            <div className="mt-6 grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <Button
                type="button"
                variant="outline"
                className="h-12"
                disabled={mutation.isPending}
                onClick={() => goTo(2)}
              >
                Edit
              </Button>
              <Button className="h-12 text-base" disabled={mutation.isPending} onClick={submit}>
                {mutation.isPending ? "Placing order…" : "Place order"}
              </Button>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 p-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
        {label}
      </p>
      <p className="min-w-0 break-words font-medium">{children}</p>
    </div>
  );
}
