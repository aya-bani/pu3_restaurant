import { useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ADDRESS_LABELS,
  addressFieldsSchema,
  formatSgPhone,
  labelChoiceFor,
  labelFromChoice,
  type AddressFieldsInput,
  type AddressLabelChoice,
  type SavedAddress,
} from "@/lib/account";
import { fieldErrors } from "@/lib/tingkat";
import { cn } from "@/lib/utils";

export type AddressFormValues = AddressFieldsInput & { makeDefault: boolean };

type TextKey =
  "recipientName" | "recipientPhone" | "address" | "postalCode" | "unitNumber" | "instructions";

function initialValues(existing: SavedAddress | null) {
  const label = labelChoiceFor(existing?.label ?? "Home");
  return {
    choice: label.choice,
    custom: label.custom,
    text: {
      recipientName: existing?.recipientName ?? "",
      recipientPhone: existing?.recipientPhone ? formatSgPhone(existing.recipientPhone) : "",
      address: existing?.address ?? "",
      postalCode: existing?.postalCode ?? "",
      unitNumber: existing?.unitNumber ?? "",
      instructions: existing?.instructions ?? "",
    } satisfies Record<TextKey, string>,
  };
}

/**
 * Add or edit a saved address. Checks the fields for clear messages; the server and the
 * database check them again.
 */
export function AddressForm({
  existing,
  offerDefault,
  busy,
  serverError,
  onSubmit,
  onCancel,
}: {
  existing: SavedAddress | null;
  offerDefault: boolean;
  busy: boolean;
  serverError: string | null;
  onSubmit: (values: AddressFormValues) => void;
  onCancel: () => void;
}) {
  const [start] = useState(() => initialValues(existing));
  const [choice, setChoice] = useState<AddressLabelChoice>(start.choice);
  const [custom, setCustom] = useState(start.custom);
  const [text, setText] = useState(start.text);
  const [makeDefault, setMakeDefault] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = (key: TextKey) => (value: string) => {
    setText((t) => ({ ...t, [key]: value }));
    setErrors((e) => {
      if (!(key in e)) return e;
      const rest = { ...e };
      delete rest[key];
      return rest;
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const values = { ...text, label: labelFromChoice(choice, custom) };
    const parsed = addressFieldsSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    onSubmit({ ...values, makeDefault });
  };

  return (
    <form noValidate onSubmit={submit} className="space-y-5">
      <fieldset>
        <legend className="text-sm font-medium">Save as</legend>
        <div role="radiogroup" aria-label="Address name" className="mt-2 flex flex-wrap gap-2">
          {ADDRESS_LABELS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={choice === option}
              onClick={() => setChoice(option)}
              className={cn(
                "h-9 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                choice === option
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card hover:border-primary/60",
              )}
            >
              {option}
            </button>
          ))}
        </div>
        {choice === "Other" && (
          <div className="mt-3">
            <Field
              id="addr-custom"
              label="Name this address"
              hint="Optional, e.g. Mum's place"
              error={errors["label"]}
            >
              <Input
                id="addr-custom"
                value={custom}
                maxLength={40}
                onChange={(e) => setCustom(e.target.value)}
              />
            </Field>
          </div>
        )}
      </fieldset>

      <Field id="addr-address" label="Street address or block" error={errors["address"]}>
        <Input
          id="addr-address"
          autoComplete="street-address"
          value={text.address}
          onChange={(e) => set("address")(e.target.value)}
          aria-invalid={"address" in errors}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id="addr-unit"
          label="Unit number"
          hint="Optional, e.g. #08-45"
          error={errors["unitNumber"]}
        >
          <Input
            id="addr-unit"
            value={text.unitNumber}
            onChange={(e) => set("unitNumber")(e.target.value)}
            aria-invalid={"unitNumber" in errors}
          />
        </Field>
        <Field id="addr-postal" label="Postal code" error={errors["postalCode"]}>
          <Input
            id="addr-postal"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={text.postalCode}
            onChange={(e) => set("postalCode")(e.target.value)}
            aria-invalid={"postalCode" in errors}
          />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id="addr-recipient"
          label="Recipient name"
          hint="Optional"
          error={errors["recipientName"]}
        >
          <Input
            id="addr-recipient"
            autoComplete="name"
            value={text.recipientName}
            onChange={(e) => set("recipientName")(e.target.value)}
            aria-invalid={"recipientName" in errors}
          />
        </Field>
        <Field
          id="addr-recipient-phone"
          label="Recipient mobile"
          hint="Optional"
          error={errors["recipientPhone"]}
        >
          <Input
            id="addr-recipient-phone"
            type="tel"
            inputMode="tel"
            value={text.recipientPhone}
            onChange={(e) => set("recipientPhone")(e.target.value)}
            aria-invalid={"recipientPhone" in errors}
          />
        </Field>
      </div>

      <Field
        id="addr-instructions"
        label="Delivery instructions"
        hint="Optional, e.g. call on arrival"
        error={errors["instructions"]}
      >
        <Textarea
          id="addr-instructions"
          rows={3}
          value={text.instructions}
          onChange={(e) => set("instructions")(e.target.value)}
          aria-invalid={"instructions" in errors}
        />
      </Field>

      {offerDefault && (
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={makeDefault}
            onChange={(e) => setMakeDefault(e.target.checked)}
            className="size-4 accent-primary"
          />
          Make this my default address
        </label>
      )}

      {serverError && (
        <p className="text-sm text-destructive" role="alert">
          {serverError}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : existing ? "Save changes" : "Save address"}
        </Button>
      </div>
    </form>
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
    <div>
      <Label htmlFor={id}>{label}</Label>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-1.5">{children}</div>
      {error && (
        <p className="mt-1 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
