import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomerReservation } from "@/lib/reservations";

// My account shows a guest booking made before signing in (listed by the database for the
// account) exactly like any other reservation: same row, same details, same actions.
const fns = vi.hoisted(() => ({
  list: vi.fn(),
  mine: vi.fn(),
  cancelMine: vi.fn(),
  cancelGuest: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/reservation-proof.functions", () => ({
  requestGuestDepositProofUpload: vi.fn(),
  requestMyDepositProofUpload: vi.fn(),
}));
vi.mock("@/lib/reservations.functions", () => ({
  getMyReservations: fns.list,
  getMyReservation: fns.mine,
  lookupReservation: vi.fn(),
  submitGuestDepositProof: vi.fn(),
  submitMyDepositProof: vi.fn(),
  cancelGuestReservation: fns.cancelGuest,
  cancelMyReservation: fns.cancelMine,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ uploadToSignedUrl: vi.fn() }) } },
}));

const { MyReservations } = await import("@/components/reservations/my-reservations");

const booking = (over: Partial<CustomerReservation> = {}): CustomerReservation => ({
  reference: "PU3R-GUEST234",
  name: "Farah",
  date: "2027-01-10",
  startTime: "12:00",
  endTime: "13:30",
  pax: 12,
  status: "AWAITING_DEPOSIT",
  requiresDeposit: true,
  depositAmountCents: 5000,
  depositStatus: "PENDING",
  holdExpiresAt: new Date(Date.now() + 12 * 60_000).toISOString(),
  requiresPreorder: false,
  customerNotes: null,
  createdAt: new Date().toISOString(),
  hasDepositProof: false,
  cancelledAt: null,
  cancellationOutcome: null,
  ...over,
});

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MyReservations />
    </QueryClientProvider>,
  );

const open = async (reference: string) => {
  const row = (await screen.findByText(reference)).closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: "View details" }));
  return screen.findByRole("article", { name: `Reservation ${reference}` });
};

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockReset();
});

describe("earlier guest bookings in My account", () => {
  it("an active one looks like any booking, with the deposit timer, upload and cancel", async () => {
    const r = booking();
    fns.list.mockResolvedValue([r]);
    fns.mine.mockResolvedValue({ reservation: r });
    show();
    const details = await open(r.reference);
    expect(within(details).getByRole("timer")).toBeInTheDocument();
    expect(
      within(details).getByRole("form", { name: "Deposit payment proof" }),
    ).toBeInTheDocument();
    expect(within(details).getByRole("button", { name: "Cancel reservation" })).toBeInTheDocument();
    // No internal wording anywhere on the page.
    expect(document.body.textContent).not.toMatch(/unlinked|recover|customer_id|guest booking/i);
  });

  it("an expired one says Expired, has no countdown or upload, and offers a new booking", async () => {
    const r = booking({
      status: "EXPIRED",
      holdExpiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    fns.list.mockResolvedValue([r]);
    fns.mine.mockResolvedValue({ reservation: r });
    show();
    const row = (await screen.findByText(r.reference)).closest("li")!;
    expect(within(row).getByText("Expired")).toBeInTheDocument();
    const details = await open(r.reference);
    expect(within(details).getByText("Expired")).toBeInTheDocument();
    expect(within(details).getByText(/Your reservation hold has expired/)).toBeInTheDocument();
    expect(within(details).queryByRole("timer")).toBeNull();
    expect(within(details).queryByText(/Time left/)).toBeNull();
    expect(within(details).queryByRole("form", { name: "Deposit payment proof" })).toBeNull();
    expect(within(details).queryByRole("button", { name: "Cancel reservation" })).toBeNull();
    expect(within(details).getByRole("link", { name: "Make a new booking" })).toHaveAttribute(
      "href",
      "/reserve",
    );
  });

  it("a lapsed hold the list still calls awaiting deposit is shown as Expired, without a timer", async () => {
    const r = booking({ holdExpiresAt: new Date(Date.now() - 1000).toISOString() });
    fns.list.mockResolvedValue([r]);
    fns.mine.mockResolvedValue({ reservation: { ...r, status: "EXPIRED" } });
    show();
    const row = (await screen.findByText(r.reference)).closest("li")!;
    expect(within(row).getByText("Expired")).toBeInTheDocument();
    const details = await open(r.reference);
    expect(within(details).queryByRole("timer")).toBeNull();
  });

  it("proof already sent shows as received, with no upload form", async () => {
    const r = booking({
      status: "DEPOSIT_SUBMITTED",
      depositStatus: "SUBMITTED",
      holdExpiresAt: null,
      hasDepositProof: true,
    });
    fns.list.mockResolvedValue([r]);
    fns.mine.mockResolvedValue({ reservation: r });
    show();
    const details = await open(r.reference);
    expect(within(details).getByText(/Payment proof received/)).toBeInTheDocument();
    expect(within(details).getByText(/proof received, being checked/)).toBeInTheDocument();
    expect(within(details).queryByRole("form", { name: "Deposit payment proof" })).toBeNull();
  });

  it("cancelling sends only the reference: the server adds the account's own details", async () => {
    const r = booking();
    fns.list.mockResolvedValue([r]);
    fns.mine.mockResolvedValue({ reservation: r });
    fns.cancelMine.mockResolvedValue({ ok: true, reservation: { ...r, status: "CANCELLED" } });
    show();
    const details = await open(r.reference);
    fireEvent.click(within(details).getByRole("button", { name: "Cancel reservation" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, cancel" }));
    await vi.waitFor(() =>
      expect(fns.cancelMine).toHaveBeenCalledWith({
        data: { reference: r.reference, reason: null },
      }),
    );
    expect(fns.cancelGuest).not.toHaveBeenCalled();
  });
});
