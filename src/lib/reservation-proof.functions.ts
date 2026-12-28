import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { guestProofUploadSchema, myProofUploadSchema } from "./reservation-proof";
import { confirmedEmailLoader } from "./account-identity.server";
import {
  guestClient,
  issueDepositProofUpload,
  issueMyDepositProofUpload,
  signWithStorage,
} from "./reservation-proof.server";

// Step 1 of submitting deposit proof: get a one-off upload link for the booking's private
// proof file. The browser then uploads the file with that link and calls the database
// function `submit_reservation_deposit_proof` with the returned path.

export const requestGuestDepositProofUpload = createServerFn({ method: "POST" })
  .inputValidator((d) => guestProofUploadSchema.parse(d))
  .handler(async ({ data }) => issueDepositProofUpload(guestClient(), signWithStorage, data));

export const requestMyDepositProofUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => myProofUploadSchema.parse(d))
  .handler(async ({ data, context }) =>
    issueMyDepositProofUpload(
      context.supabase,
      signWithStorage,
      confirmedEmailLoader(context.supabase),
      data,
    ),
  );
