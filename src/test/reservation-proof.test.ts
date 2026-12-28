import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));

import { guestProofUploadSchema } from "@/lib/reservation-proof";
import { issueDepositProofUpload } from "@/lib/reservation-proof.server";
import { fail, fakeSupabase, ok } from "./fake-supabase";

const PATH = "3f2b1c9e-7a4d-4e1b-9c55-0a1b2c3d4e5f/proof-1.pdf";
const input = { reference: "PU3R-ABCD2345", contentType: "application/pdf", contact: "91234567" };

describe("deposit proof upload links", () => {
  it("issues no upload link when the database refuses the booking", async () => {
    const { client } = fakeSupabase({
      rpc: { request_reservation_deposit_upload: ok({ allowed: false, reason: "not_available" }) },
    });
    const sign = vi.fn(async () => "token");
    expect(await issueDepositProofUpload(client, sign, input)).toEqual({
      allowed: false,
      reason: "not_available",
    });
    expect(sign).not.toHaveBeenCalled();
  });

  it("signs exactly the path the database chose", async () => {
    const { client, calls } = fakeSupabase({
      rpc: { request_reservation_deposit_upload: ok({ allowed: true, path: PATH }) },
    });
    const sign = vi.fn(async () => "token-1");
    expect(await issueDepositProofUpload(client, sign, input)).toEqual({
      allowed: true,
      path: PATH,
      token: "token-1",
    });
    expect(sign).toHaveBeenCalledExactlyOnceWith(PATH);
    expect(calls[0]).toMatchObject({
      args: { _reference: "PU3R-ABCD2345", _content_type: "application/pdf", _contact: "91234567" },
    });
  });

  it("never signs a path outside a booking's proof folder", async () => {
    const { client } = fakeSupabase({
      rpc: { request_reservation_deposit_upload: ok({ allowed: true, path: "../other/file.pdf" }) },
    });
    const sign = vi.fn(async () => "token");
    await expect(issueDepositProofUpload(client, sign, input)).rejects.toThrow();
    expect(sign).not.toHaveBeenCalled();
  });

  it("issues no upload link when the database call fails", async () => {
    const { client } = fakeSupabase({
      rpc: { request_reservation_deposit_upload: fail("boom") },
    });
    const sign = vi.fn(async () => "token");
    await expect(issueDepositProofUpload(client, sign, input)).rejects.toThrow();
    expect(sign).not.toHaveBeenCalled();
  });

  it("accepts images and PDF only", () => {
    const base = { reference: "PU3R-ABCD2345", contact: "91234567" };
    expect(guestProofUploadSchema.safeParse({ ...base, contentType: "image/png" }).success).toBe(
      true,
    );
    expect(
      guestProofUploadSchema.safeParse({ ...base, contentType: "application/pdf" }).success,
    ).toBe(true);
    expect(guestProofUploadSchema.safeParse({ ...base, contentType: "text/html" }).success).toBe(
      false,
    );
    expect(
      guestProofUploadSchema.safeParse({ ...base, contentType: "image/png", contact: "" }).success,
    ).toBe(false);
  });
});
