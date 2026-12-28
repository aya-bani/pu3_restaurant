import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { CateringCatalogue, CustomerCateringOrder } from "@/lib/catering";
import { ADJUSTMENT_KINDS } from "@/lib/staff-catering";

// The public Catering form and request page offer no extra tables or chairs; staff keep
// those adjustment kinds for anything agreed with the customer.
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/components/use-session-state", () => ({ useSessionState: () => "signed-out" }));
vi.mock("@/integrations/lovable", () => ({ lovable: { auth: { signInWithOAuth: vi.fn() } } }));
vi.mock("@/lib/account.functions", () => ({ getMyAccount: vi.fn() }));
vi.mock("@/lib/catering.functions", () => ({
  quoteGuestCatering: vi.fn(),
  quoteMyCatering: vi.fn(),
  createGuestCatering: vi.fn(),
  createMyCatering: vi.fn(),
  cancelGuestCatering: vi.fn(),
  cancelMyCatering: vi.fn(),
}));

const { CateringBuilder } = await import("@/components/catering/builder");
const { CateringRequestDetails } = await import("@/components/catering/request-details");

const catalogue: CateringCatalogue = {
  pricing: {
    gstRateBp: 900,
    setupFeeStandardCents: 15000,
    setupFeeLateCents: 20000,
    setupLateFromMinutes: 1260,
    depositBp: 5000,
    balanceDueDaysBefore: 7,
    preferredLeadDays: 14,
    urgentWorkingDays: 3,
  },
  packages: [
    {
      id: "p1",
      code: "A",
      name: "Package A",
      courseLabel: null,
      basePriceCents: 2000,
      minPax: 50,
      paxStep: 1,
      maxPax: null,
      courses: [
        {
          id: "c1",
          name: "Main",
          chooseCount: 1,
          options: [{ id: "o1", name: "Rendang", surchargeCents: 0 }],
        },
      ],
    },
  ],
};

const ADVERTISED =
  /extra tables?|extra chairs?|table rental|chair rental|second buffet|rent .*(table|chair)/i;

const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("public Catering setup section", () => {
  it("shows Standard / No-table setup and a neutral special-requests box, with no table or chair controls", () => {
    wrap(<CateringBuilder catalogue={catalogue} packageCode="A" onPackageChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: /^Standard setup/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^No-table setup/ })).toBeInTheDocument();
    expect(
      screen.getByLabelText("Special requests or additional requirements (optional)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Additional arrangements are subject to review and availability/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/(tables|chairs)( requested)? \(optional\)/i)).toBeNull();
    expect(document.getElementById("catering-tables")).toBeNull();
    expect(document.getElementById("catering-chairs")).toBeNull();
    // Only setup choices and free text remain: no number field asks for tables or chairs.
    const numeric = [...document.querySelectorAll('input[inputmode="numeric"]')].map((i) => i.id);
    expect(numeric.filter((id) => /table|chair/.test(id))).toEqual([]);
    expect(document.body.textContent).not.toMatch(ADVERTISED);
    expect(document.body.textContent).not.toMatch(/quote separately/i);
  });

  it("the customer request page doesn't list table or chair requests", () => {
    const order = {
      reference: "PU3C-1",
      status: "PENDING_REVIEW",
      paymentStatus: "NOT_DUE",
      paymentTerms: "DEPOSIT_50",
      contactName: "Sam",
      companyName: null,
      corporateNeeds: [],
      poNumber: null,
      paymentDueOn: null,
      eventDate: "2030-01-10",
      serveTime: "12:00",
      collectionTime: "15:00",
      collectionNextDay: false,
      eventType: null,
      venueName: "Hall",
      venueAddress: "1 Road",
      postalCode: "123456",
      unitNumber: null,
      setupType: "STANDARD",
      extraTables: 3,
      extraChairs: 20,
      setupOther: "Please call on arrival",
      packageCode: "A",
      packageName: "Package A",
      pax: 50,
      customerNotes: null,
      createdAt: "2029-12-01T00:00:00Z",
      basePricePerPaxCents: 2000,
      optionsPerPaxCents: 0,
      pricePerPaxCents: 2000,
      foodSubtotalCents: 100000,
      setupFeeCents: 15000,
      adjustmentsCents: 0,
      gstRateBp: 900,
      gstCents: 10350,
      totalCents: 125350,
      depositDueCents: 62675,
      balanceAfterDepositCents: 62675,
      paidCents: 0,
      balanceDueOn: "2030-01-03",
      priceIsFinal: false,
      cancelledAt: null,
      cancellationOutcome: null,
      cancellationAmountPayableCents: 0,
      selections: [],
      adjustments: [],
    } as unknown as CustomerCateringOrder;
    render(
      <CateringRequestDetails initial={order} access={{ kind: "mine" }} justCreated={false} />,
    );
    expect(screen.getByText(/Please call on arrival/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(ADVERTISED);
  });
});

describe("staff adjustments", () => {
  it("keep the internal kinds, including extra tables and chairs", () => {
    expect(ADJUSTMENT_KINDS.map((k) => k.id)).toEqual([
      "DISCOUNT",
      "EXTRA_TABLES",
      "EXTRA_CHAIRS",
      "ACCESS_SURCHARGE",
      "OTHER",
    ]);
  });
});
