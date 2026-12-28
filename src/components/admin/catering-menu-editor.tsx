import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { perPaxInclusive, type CateringPackage } from "@/lib/catering";
import {
  initialMenuPicks,
  menuPickProblems,
  menuSelectionsPayload,
  type StaffActionResult,
  type StaffCateringSelection,
} from "@/lib/staff-catering";
import { cn } from "@/lib/utils";

/**
 * Staff change of an order's dishes. The same choose-count rules as the customer builder; the
 * database re-checks the picks and re-prices the order, so no total is worked out here.
 */
export function CateringMenuEditor({
  pkg,
  current,
  gstRateBp,
  warning = null,
  onClose,
  onSave,
}: {
  pkg: CateringPackage;
  current: readonly StaffCateringSelection[];
  gstRateBp: number;
  /** Shown above the form when the order is confirmed or invoiced (never blocks saving). */
  warning?: string | null;
  onClose: () => void;
  onSave: (
    selections: ReturnType<typeof menuSelectionsPayload>,
    reason: string,
  ) => Promise<StaffActionResult>;
}) {
  const [picks, setPicks] = useState(() => initialMenuPicks(pkg.courses, current));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problems = menuPickProblems(pkg.courses, picks);
  const ready = problems.length === 0 && reason.trim() !== "";

  const save = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const result = await onSave(menuSelectionsPayload(pkg.courses, picks), reason.trim());
      if (!result.ok) setError(result.message);
    } catch {
      setError("That didn't work. Please refresh and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit menu selections</DialogTitle>
          <DialogDescription>
            {pkg.name}. Surcharges are per pax including GST. The price is re-calculated by the
            database when you save.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {warning && (
            <p
              className="rounded-lg border border-brass bg-brass/20 p-3 text-sm font-medium"
              role="alert"
              data-testid="reprice-warning"
            >
              {warning}
            </p>
          )}
          {pkg.courses.map((course) => {
            const chosen = picks[course.id] ?? [];
            const atCap = chosen.length >= course.chooseCount;
            return (
              <fieldset key={course.id} aria-label={course.name}>
                <legend className="flex w-full justify-between text-sm font-semibold">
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
                    const single = course.chooseCount === 1;
                    const extra =
                      o.surchargeCents !== 0
                        ? `${o.surchargeCents > 0 ? "+" : ""}${perPaxInclusive(o.surchargeCents, gstRateBp)}`
                        : null;
                    return (
                      <label
                        key={o.id}
                        className={cn(
                          "flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm",
                          on && "border-primary bg-primary/5",
                          !single && !on && atCap && "cursor-not-allowed opacity-50",
                        )}
                      >
                        <input
                          type={single ? "radio" : "checkbox"}
                          name={`menu-${course.id}`}
                          checked={on}
                          disabled={!single && !on && atCap}
                          onChange={(e) =>
                            setPicks((s) => {
                              const cur = s[course.id] ?? [];
                              if (single) return { ...s, [course.id]: [o.id] };
                              return {
                                ...s,
                                [course.id]: e.target.checked
                                  ? [...cur, o.id]
                                  : cur.filter((x) => x !== o.id),
                              };
                            })
                          }
                        />
                        <span className="flex-1">{o.name}</span>
                        {extra && <span className="text-muted-foreground">{extra}</span>}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
          <div>
            <Label htmlFor="menu-edit-reason">Reason for this change</Label>
            <Textarea
              id="menu-edit-reason"
              className="mt-1.5"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {problems.length > 0 && (
            <p className="text-sm text-destructive" role="status">
              {problems.join(" ")}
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
            <Button type="submit" disabled={busy || !ready}>
              {busy ? "Saving…" : "Save menu"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
