import { z } from "zod";

// Deposit proof for reservations: a private file, never a public link. The database decides
// whether a booking may receive a proof and where the file goes; these are only the shapes
// the browser and server share.

export const DEPOSIT_PROOF_BUCKET = "reservation-deposit-proofs";
export const DEPOSIT_PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const DEPOSIT_PROOF_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
] as const;

const reference = z.string().trim().min(1).max(20);
const contentType = z.enum(DEPOSIT_PROOF_CONTENT_TYPES);

/** A guest proves the booking is theirs with the mobile number or email used to book. */
export const guestProofUploadSchema = z.object({
  reference,
  contentType,
  contact: z.string().trim().min(1).max(255),
});

/** A signed-in customer is matched through their account, so no contact is sent. */
export const myProofUploadSchema = z.object({ reference, contentType });

export type ProofUploadRefusal = "unsupported_file_type" | "not_available" | "too_many_files";

export type ProofUploadTicket =
  { allowed: true; path: string; token: string } | { allowed: false; reason: ProofUploadRefusal };
