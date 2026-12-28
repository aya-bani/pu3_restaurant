import { useServerFn } from "@tanstack/react-start";
import { FileUp } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { DEPOSIT_PROOF_BUCKET } from "@/lib/reservation-proof";
import {
  requestGuestDepositProofUpload,
  requestMyDepositProofUpload,
} from "@/lib/reservation-proof.functions";
import {
  PROOF_ACCEPT,
  proofContentType,
  proofFileProblem,
  type CustomerReservation,
} from "@/lib/reservations";
import { submitGuestDepositProof, submitMyDepositProof } from "@/lib/reservations.functions";
import { formatSGD } from "@/lib/tingkat";
import type { ReservationAccess } from "./access";

const REFUSALS: Record<string, string> = {
  unsupported_file_type: "Please upload a JPEG, PNG, WebP, HEIC or PDF file.",
  not_available:
    "This booking isn't waiting for a deposit any more — the hold may have expired. Please check your booking.",
  too_many_files: "Too many files have been uploaded for this booking. Please contact PU3.",
};

type Step = "idle" | "uploading" | "submitting";

/**
 * Deposit proof: the file is required; the typed transaction reference is optional and can
 * never submit on its own. The file goes straight into private storage through a one-off
 * upload link for the single path the database chose; nothing about storage is shown.
 */
export function DepositProofForm({
  reservation,
  access,
  onSubmitted,
  onUnavailable,
}: {
  reservation: CustomerReservation;
  access: ReservationAccess;
  onSubmitted: (r: CustomerReservation) => void;
  onUnavailable: () => void;
}) {
  const id = useId();
  const requestGuest = useServerFn(requestGuestDepositProofUpload);
  const requestMine = useServerFn(requestMyDepositProofUpload);
  const submitGuest = useServerFn(submitGuestDepositProof);
  const submitMine = useServerFn(submitMyDepositProof);
  const [file, setFile] = useState<File | null>(null);
  const [transactionReference, setTransactionReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const busy = step !== "idle";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = proofFileProblem(file);
    if (problem || !file) {
      setError(problem);
      return;
    }
    const contentType = proofContentType(file)!;
    setError(null);
    setStep("uploading");
    try {
      // 1. Ask for a one-off upload link for this booking's next proof file.
      const ticket =
        access.kind === "guest"
          ? await requestGuest({
              data: { reference: reservation.reference, contentType, contact: access.mobile },
            })
          : await requestMine({ data: { reference: reservation.reference, contentType } });
      if (!ticket.allowed) {
        setError(REFUSALS[ticket.reason] ?? REFUSALS["not_available"]!);
        if (ticket.reason === "not_available") onUnavailable();
        return;
      }
      // 2. Upload the file to that link (private bucket; no public URL exists).
      const upload = await supabase.storage
        .from(DEPOSIT_PROOF_BUCKET)
        .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType });
      if (upload.error) {
        setError("The upload didn't finish. Please check your connection and try again.");
        return;
      }
      // 3. Record the proof; the booking moves to "deposit submitted".
      setStep("submitting");
      const proof = {
        reference: reservation.reference,
        path: ticket.path,
        transactionReference: transactionReference.trim() || null,
      };
      const result =
        access.kind === "guest"
          ? await submitGuest({ data: { ...proof, contact: access.mobile } })
          : await submitMine({ data: proof });
      if (!result.ok) {
        setError(result.message);
        onUnavailable();
        return;
      }
      onSubmitted(result.reservation);
    } catch {
      setError("We couldn't send your payment proof. Please try again.");
    } finally {
      setStep("idle");
    }
  };

  return (
    <form noValidate onSubmit={submit} className="space-y-4" aria-label="Deposit payment proof">
      <div>
        <Label htmlFor={`${id}-file`} className="text-base">
          Payment proof <span className="text-destructive">*</span>
        </Label>
        <p id={`${id}-file-hint`} className="mt-0.5 text-sm text-muted-foreground">
          Screenshot or PDF of your {formatSGD(reservation.depositAmountCents)} payment. JPEG, PNG,
          WebP, HEIC or PDF, up to 5 MB.
        </p>
        <label
          htmlFor={`${id}-file`}
          className="mt-2 flex min-h-20 cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-border bg-background p-4 transition-colors hover:border-primary/60"
        >
          <FileUp className="size-6 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 text-sm">
            {file ? (
              <>
                <span className="block truncate font-medium">{file.name}</span>
                <span className="text-muted-foreground">
                  {(file.size / 1024 / 1024).toFixed(1)} MB · tap to change
                </span>
              </>
            ) : (
              <span className="font-medium">Choose a file or take a photo</span>
            )}
          </span>
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept={PROOF_ACCEPT}
          className="sr-only"
          aria-describedby={`${id}-file-hint`}
          onChange={(e) => {
            const chosen = e.target.files?.[0] ?? null;
            setFile(chosen);
            setError(chosen ? proofFileProblem(chosen) : null);
          }}
        />
      </div>
      <div>
        <Label htmlFor={`${id}-ref`}>
          Transaction reference{" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id={`${id}-ref`}
          className="mt-1.5 h-11"
          maxLength={200}
          value={transactionReference}
          onChange={(e) => setTransactionReference(e.target.value)}
          placeholder="e.g. the PayNow reference number"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Helps PU3 match your payment. A reference alone can't replace the proof file.
        </p>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="h-12 w-full text-base" disabled={busy || !file}>
        {step === "uploading"
          ? "Uploading…"
          : step === "submitting"
            ? "Sending…"
            : "Submit payment proof"}
      </Button>
    </form>
  );
}
