import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { DEPOSIT_PROOF_BUCKET, type ProofUploadTicket } from "./reservation-proof";
import { listedBookingContact, type ConfirmedEmailLoader } from "./reservations.server";
import type { AppSupabaseClient } from "./supabase-client-type";

// Nobody can write into the proof bucket directly. The database first confirms the caller
// holds a booking that is waiting for its deposit and names the one path the file may take;
// only then does the server issue a one-off upload link for exactly that path.

const answerSchema = z.union([
  z.object({ allowed: z.literal(true), path: z.string() }),
  z.object({
    allowed: z.literal(false),
    reason: z.enum(["unsupported_file_type", "not_available", "too_many_files"]),
  }),
]);

const PROOF_PATH =
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/proof-[1-9]\.(jpg|png|webp|heic|heif|pdf)$/;

/** Issues the upload link; returns null when storage refuses. */
export type UploadSigner = (path: string) => Promise<string | null>;

export const signWithStorage: UploadSigner = async (path) => {
  const { data, error } = await supabaseAdmin.storage
    .from(DEPOSIT_PROOF_BUCKET)
    .createSignedUploadUrl(path);
  if (error) {
    console.error("deposit proof upload link failed", error.message);
    return null;
  }
  return data.token;
};

/** A client that acts as a signed-out visitor: it can only call the public booking functions. */
export function guestClient(): AppSupabaseClient {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  return createClient<Database>(process.env["SUPABASE_URL"]!, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

export async function issueDepositProofUpload(
  supabase: AppSupabaseClient,
  sign: UploadSigner,
  input: { reference: string; contentType: string; contact?: string },
): Promise<ProofUploadTicket> {
  const { data, error } = await supabase.rpc("request_reservation_deposit_upload", {
    _reference: input.reference,
    _content_type: input.contentType,
    ...(input.contact ? { _contact: input.contact } : {}),
  });
  if (error) {
    console.error("request_reservation_deposit_upload failed", error.message);
    throw new Error("We couldn't prepare the upload. Please try again.");
  }
  const answer = answerSchema.parse(data);
  if (!answer.allowed) return { allowed: false, reason: answer.reason };
  // Only ever sign the path shape the database hands out.
  if (!PROOF_PATH.test(answer.path)) {
    throw new Error("We couldn't prepare the upload. Please try again.");
  }
  const token = await sign(answer.path);
  if (!token) throw new Error("We couldn't prepare the upload. Please try again.");
  return { allowed: true, path: answer.path, token };
}

/**
 * Upload link for a signed-in customer's booking: their own first, else a guest booking listed
 * in their reservations (see `listedBookingContact`), asked with the account's confirmed email.
 * The database still names the one path, and every file rule above still applies.
 */
export async function issueMyDepositProofUpload(
  supabase: AppSupabaseClient,
  sign: UploadSigner,
  confirmedEmail: ConfirmedEmailLoader,
  input: { reference: string; contentType: string },
): Promise<ProofUploadTicket> {
  const first = await issueDepositProofUpload(supabase, sign, input);
  if (first.allowed || first.reason !== "not_available") return first;
  const contact = await listedBookingContact(supabase, input.reference, confirmedEmail);
  if (!contact) return first;
  return issueDepositProofUpload(supabase, sign, { ...input, contact: contact.email });
}
