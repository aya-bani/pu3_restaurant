import { AlertTriangle, Copy } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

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
import { formatSgPhone } from "@/lib/account";
import { approvalMessage, type StaffReservation } from "@/lib/staff-reservations";

export const APPROVAL_WARNING =
  "Approving this request starts the customer's 15-minute deposit window immediately.";

/**
 * Approving a reviewed request starts the customer's 15-minute deposit window at once and
 * nothing notifies them automatically. So staff copy a ready message, contact the customer,
 * and confirm they have done so before the approval is sent. The database still decides
 * whether the approval is allowed.
 */
export function ApproveReservationDialog({
  reservation: r,
  open,
  origin,
  pending,
  error,
  onOpenChange,
  onApprove,
}: {
  reservation: Pick<
    StaffReservation,
    "name" | "reference" | "date" | "startTime" | "pax" | "isLinkedCustomer" | "mobile" | "email"
  >;
  open: boolean;
  origin: string;
  pending: boolean;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onApprove: (note: string | null) => void;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  const [contacted, setContacted] = useState(false);
  const message = approvalMessage(r, origin);

  // Every opening starts unacknowledged.
  useEffect(() => {
    if (open) {
      setNote("");
      setContacted(false);
    }
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast.success("Message copied");
    } catch {
      toast.error("Couldn't copy — select the message and copy it instead.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Approve {r.reference}?</DialogTitle>
          <DialogDescription>
            Contact the customer first. The customer is not notified automatically.
          </DialogDescription>
        </DialogHeader>

        <p
          role="note"
          className="flex gap-2 rounded-md border border-brass bg-brass/15 p-3 text-sm font-semibold"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {APPROVAL_WARNING}
        </p>

        <div>
          <Label htmlFor={`${id}-message`}>Message for the customer</Label>
          <Textarea
            id={`${id}-message`}
            readOnly
            rows={8}
            className="mt-1.5 text-sm"
            value={message}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Send to{" "}
              {[r.mobile ? formatSgPhone(r.mobile) : null, r.email].filter(Boolean).join(" · ") ||
                "the customer"}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
              <Copy className="size-4" aria-hidden="true" /> Copy message
            </Button>
          </div>
        </div>

        <div>
          <Label htmlFor={`${id}-note`}>Staff note (optional)</Label>
          <Textarea
            id={`${id}-note`}
            className="mt-1.5"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <label className="flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            checked={contacted}
            onChange={(e) => setContacted(e.target.checked)}
          />
          I have contacted the customer.
        </label>

        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Back
          </Button>
          <Button
            disabled={!contacted || pending}
            onClick={() => contacted && onApprove(note.trim() || null)}
          >
            {pending ? "Approving…" : "Approve & Start 15-Min Deposit Window"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
