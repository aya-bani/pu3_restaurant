import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { StaffActionResult } from "@/lib/staff-catering";

// One dialog for every catering action: a title, what it does, a few fields, and a button.
// The database still decides whether the action is allowed; its own message is shown as is.

export type DialogField =
  | {
      name: string;
      label: string;
      type: "text" | "textarea" | "date" | "money" | "number" | "time";
      required?: boolean;
      hint?: string;
      placeholder?: string;
    }
  | { name: string; label: string; type: "checkbox"; hint?: string }
  | {
      name: string;
      label: string;
      type: "select";
      options: readonly { value: string; label: string }[];
      required?: boolean;
    };

export type DialogValues = Record<string, string | boolean>;

export function CateringActionDialog({
  title,
  description,
  fields,
  initial,
  submitLabel,
  destructive,
  warn,
  onClose,
  onSubmit,
}: {
  title: string;
  description: ReactNode;
  fields: readonly DialogField[];
  initial: DialogValues;
  submitLabel: string;
  destructive?: boolean;
  /** A caution shown while the values stand (e.g. the invoice total differs). */
  warn?: (v: DialogValues) => string | null;
  onClose: () => void;
  onSubmit: (v: DialogValues) => Promise<StaffActionResult>;
}) {
  const [values, setValues] = useState<DialogValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (name: string, v: string | boolean) => {
    setValues((s) => ({ ...s, [name]: v }));
    setError(null);
  };
  const missing = fields.find(
    (f) => "required" in f && f.required && String(values[f.name] ?? "").trim() === "",
  );
  const caution = warn?.(values) ?? null;

  const submit = async () => {
    if (missing) {
      setError(`${missing.label} is required.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onSubmit(values);
      if (!result.ok) setError(result.message);
    } catch {
      setError("That didn't work. Please refresh and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {fields.map((f) => {
            const id = `cat-dlg-${f.name}`;
            if (f.type === "checkbox") {
              return (
                <label key={f.name} className="flex items-center gap-3 text-sm">
                  <input
                    id={id}
                    type="checkbox"
                    checked={Boolean(values[f.name])}
                    onChange={(e) => set(f.name, e.target.checked)}
                  />
                  {f.label}
                </label>
              );
            }
            return (
              <div key={f.name}>
                <Label htmlFor={id}>
                  {f.label}
                  {"required" in f && f.required ? "" : " (optional)"}
                </Label>
                {f.type === "textarea" ? (
                  <Textarea
                    id={id}
                    className="mt-1.5"
                    value={String(values[f.name] ?? "")}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                ) : f.type === "select" ? (
                  <select
                    id={id}
                    className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={String(values[f.name] ?? "")}
                    onChange={(e) => set(f.name, e.target.value)}
                  >
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={id}
                    className="mt-1.5 h-10"
                    type={f.type === "money" ? "text" : f.type === "number" ? "number" : f.type}
                    inputMode={f.type === "money" ? "decimal" : undefined}
                    placeholder={f.type === "money" ? "0.00" : f.placeholder}
                    value={String(values[f.name] ?? "")}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                )}
                {"hint" in f && f.hint && (
                  <p className="mt-1 text-xs text-muted-foreground">{f.hint}</p>
                )}
              </div>
            );
          })}
          {caution && (
            <p className="rounded-lg bg-brass/20 p-3 text-sm" role="status">
              {caution}
            </p>
          )}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={busy}>
              {busy ? "Working…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
