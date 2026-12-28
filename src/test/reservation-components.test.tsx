import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomerReservation } from "@/lib/reservations";

// Server functions and the browser storage client are stood in for: these tests check what
// the customer sees and which calls the screen makes, not the database.
const fns = vi.hoisted(() => ({
  requestGuest: vi.fn(),
  requestMine: vi.fn(),
  submitGuest: vi.fn(),
  submitMine: vi.fn(),
  lookup: vi.fn(),
  mine: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/reserve">{children}</a>,
}));
vi.mock("@/lib/reservation-proof.functions", () => ({
  requestGuestDepositProofUpload: fns.requestGuest,
  requestMyDepositProofUpload: fns.requestMine,
}));
vi.mock("@/lib/reservations.functions", () => ({
  submitGuestDepositProof: fns.submitGuest,
  submitMyDepositProof: fns.submitMine,
  lookupReservation: fns.lookup,
  getMyReservation: fns.mine,
  cancelGuestReservation: vi.fn(),
  cancelMyReservation: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ uploadToSignedUrl: fns.upload }) } },
}));

const { DepositProofForm } = await import("@/components/reservations/deposit-proof-form");
const { ReservationDetails } = await import("@/components/reservations/reservation-details");

const GUEST = { kind: "guest", mobile: "90001111", email: "a@b.co" } as const;
const PATH = "55555555-5555-4555-8555-555555555555/proof-1.png";

const booking = (over: Partial<CustomerReservation> = {}): CustomerReservation => ({
  reference: "PU3R-ABCD2345",
  name: "Aisha",
  date: "2027-01-10",
  startTime: "12:00",
  endTime: "13:30",
  pax: 12,
  status: "AWAITING_DEPOSIT",
  requiresDeposit: true,
  depositAmountCents: 5000,
  depositStatus: "PENDING",
  holdExpiresAt: new Date(Date.now() + 14 * 60_000).toISOString(),
  requiresPreorder: false,
  customerNotes: null,
  createdAt: new Date().toISOString(),
  hasDepositProof: false,
  cancelledAt: null,
  cancellationOutcome: null,
  ...over,
});

const withQuery = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockReset();
});

describe("deposit proof form", () => {
  it("can't submit without a file, even with a transaction reference typed", () => {
    render(
      <DepositProofForm
        reservation={booking()}
        access={GUEST}
        onSubmitted={vi.fn()}
        onUnavailable={vi.fn()}
      />,
    );
    const button = screen.getByRole("button", { name: "Submit payment proof" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Transaction reference/), {
      target: { value: "PAYNOW-123" },
    });
    expect(button).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Deposit payment proof" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/choose/i);
    expect(fns.requestGuest).not.toHaveBeenCalled();
    expect(fns.submitGuest).not.toHaveBeenCalled();
  });

  it("refuses an unsupported file before uploading anything", () => {
    render(
      <DepositProofForm
        reservation={booking()}
        access={GUEST}
        onSubmitted={vi.fn()}
        onUnavailable={vi.fn()}
      />,
    );
    const gif = new File(["x"], "proof.gif", { type: "image/gif" });
    fireEvent.change(screen.getByLabelText(/Payment proof/), { target: { files: [gif] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/JPEG, PNG/);
    fireEvent.click(screen.getByRole("button", { name: "Submit payment proof" }));
    expect(fns.requestGuest).not.toHaveBeenCalled();
  });

  it("asks for an upload link, uploads to it, then records the proof", async () => {
    fns.requestGuest.mockResolvedValue({ allowed: true, path: PATH, token: "t0k" });
    fns.upload.mockResolvedValue({ data: {}, error: null });
    const submitted = booking({ status: "DEPOSIT_SUBMITTED", depositStatus: "SUBMITTED" });
    fns.submitGuest.mockResolvedValue({ ok: true, reservation: submitted });
    const onSubmitted = vi.fn();
    render(
      <DepositProofForm
        reservation={booking()}
        access={GUEST}
        onSubmitted={onSubmitted}
        onUnavailable={vi.fn()}
      />,
    );
    const png = new File(["png"], "proof.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/Payment proof/), { target: { files: [png] } });
    fireEvent.change(screen.getByLabelText(/Transaction reference/), {
      target: { value: " PN-9 " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit payment proof" }));

    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(submitted));
    expect(fns.requestGuest).toHaveBeenCalledWith({
      data: { reference: "PU3R-ABCD2345", contentType: "image/png", contact: "90001111" },
    });
    expect(fns.upload).toHaveBeenCalledWith(PATH, "t0k", png, { contentType: "image/png" });
    expect(fns.submitGuest).toHaveBeenCalledWith({
      data: {
        reference: "PU3R-ABCD2345",
        path: PATH,
        transactionReference: "PN-9",
        contact: "90001111",
      },
    });
  });

  it("tells the customer when the hold has gone and refreshes the booking", async () => {
    fns.requestGuest.mockResolvedValue({ allowed: false, reason: "not_available" });
    const onUnavailable = vi.fn();
    render(
      <DepositProofForm
        reservation={booking()}
        access={GUEST}
        onSubmitted={vi.fn()}
        onUnavailable={onUnavailable}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Payment proof/), {
      target: { files: [new File(["p"], "p.pdf", { type: "application/pdf" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit payment proof" }));
    await waitFor(() => expect(onUnavailable).toHaveBeenCalled());
    expect(screen.getByRole("alert")).toHaveTextContent(/hold may have expired/);
    expect(fns.upload).not.toHaveBeenCalled();
  });
});

describe("reservation details", () => {
  it("shows the deposit countdown and form while the 15-minute hold runs", () => {
    withQuery(<ReservationDetails initial={booking()} access={GUEST} justCreated />);
    expect(screen.getByRole("timer")).toHaveTextContent(/1[34]:\d\d/);
    expect(screen.getByRole("form", { name: "Deposit payment proof" })).toBeInTheDocument();
    expect(screen.getByText(/isn't confirmed until PU3 verifies your payment/)).toBeInTheDocument();
  });

  it("shows PU3's payment details, the reference to use and the bill offset", () => {
    withQuery(
      <ReservationDetails
        initial={booking({ name: "Sarah Tan", date: "2026-12-18" })}
        access={GUEST}
      />,
    );
    const howTo = screen.getByRole("region", { name: "How to pay the deposit" });
    expect(howTo).toHaveTextContent("Deposit amount$50");
    expect(howTo).toHaveTextContent("UEN 201226420H");
    expect(howTo).toHaveTextContent("PU3 Restaurant Pte. Ltd.");
    expect(howTo).toHaveTextContent("Account 647-098508-001");
    expect(howTo).toHaveTextContent("Customer name + reservation date");
    expect(howTo).toHaveTextContent("Yours: Sarah Tan 18 Dec");
    expect(howTo).toHaveTextContent("Example: Sarah Tan 18 Dec");
    expect(howTo).toHaveTextContent(
      "Your $50 deposit will be offset against your final restaurant bill.",
    );
    // The proof file is still required alongside the instructions.
    expect(screen.getByRole("button", { name: "Submit payment proof" })).toBeDisabled();
  });

  it("explains an expired deposit hold and asks the database again", async () => {
    const expired = booking({ holdExpiresAt: new Date(Date.now() - 1000).toISOString() });
    fns.lookup.mockResolvedValue({ reservation: { ...expired, status: "EXPIRED" } });
    withQuery(<ReservationDetails initial={expired} access={GUEST} />);
    expect(screen.getByText(/Your reservation hold has expired/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Deposit payment proof" })).toBeNull();
    await waitFor(() =>
      expect(fns.lookup).toHaveBeenCalledWith({
        data: { reference: "PU3R-ABCD2345", mobile: "90001111", email: "a@b.co" },
      }),
    );
  });

  it("a review request is clearly not confirmed, with or without its seat hold", () => {
    const pending = booking({
      pax: 30,
      status: "PENDING_REVIEW",
      depositStatus: "PENDING",
      holdExpiresAt: new Date(Date.now() + 59 * 60_000).toISOString(),
    });
    const { unmount } = withQuery(<ReservationDetails initial={pending} access={GUEST} />);
    expect(
      screen.getByText(/Your reservation request is being reviewed by PU3\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/holding seats for you for the next \d+ minutes/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Deposit payment proof" })).toBeNull();
    unmount();

    fns.lookup.mockResolvedValue({ reservation: null });
    const lapsed = { ...pending, holdExpiresAt: new Date(Date.now() - 1000).toISOString() };
    withQuery(<ReservationDetails initial={lapsed} access={GUEST} />);
    expect(
      screen.getByText(/Your reservation request is being reviewed by PU3\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/provisional seat hold has ended/)).toBeInTheDocument();
  });

  it("a party over 50 is an inquiry, not a booking", () => {
    const inquiry = booking({
      pax: 60,
      status: "LARGE_PARTY_INQUIRY",
      requiresDeposit: false,
      depositStatus: "NOT_REQUIRED",
      holdExpiresAt: null,
    });
    withQuery(<ReservationDetails initial={inquiry} access={GUEST} />);
    expect(screen.getByText(/This is an inquiry, not a confirmed booking/)).toBeInTheDocument();
  });

  it("shows the recorded cancellation outcome as a label, never a refund", () => {
    const cancelled = booking({
      status: "CANCELLED",
      depositStatus: "VERIFIED",
      holdExpiresAt: null,
      cancelledAt: new Date().toISOString(),
      cancellationOutcome: "CREDIT_NOTE_ELIGIBLE",
    });
    withQuery(<ReservationDetails initial={cancelled} access={GUEST} />);
    expect(screen.getByText(/This reservation was cancelled/)).toHaveTextContent(
      /No refund is made automatically/,
    );
    expect(screen.queryByRole("button", { name: /cancel/i })).toBeNull();
  });
});
