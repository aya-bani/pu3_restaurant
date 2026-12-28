import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CateringMenuEditor } from "@/components/admin/catering-menu-editor";
import type { CateringPackage } from "@/lib/catering";
import {
  initialMenuPicks,
  menuPickProblems,
  menuSelectionsPayload,
  type StaffCateringSelection,
} from "@/lib/staff-catering";

const userEvent = {
  setup: () => ({
    click: async (el: HTMLElement) => {
      await act(async () => {
        fireEvent.click(el);
      });
    },
    type: async (el: HTMLElement, text: string) => {
      await act(async () => {
        fireEvent.change(el, { target: { value: text } });
      });
    },
  }),
};

const fns = vi.hoisted(() => ({
  detail: vi.fn(),
  update: vi.fn(),
  catalogue: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({
    options,
    useParams: () => ({ cateringId: "11111111-1111-4111-8111-111111111111" }),
  }),
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/staff.functions", () => ({ getStaffContext: vi.fn() }));
vi.mock("@/lib/catering.functions", () => ({ getCateringCatalogue: fns.catalogue }));
vi.mock("@/lib/staff-catering.functions", () => ({
  getCateringDetail: fns.detail,
  updateStaffCatering: fns.update,
  addStaffCateringAdjustment: vi.fn(),
  approveStaffCatering: vi.fn(),
  cancelStaffCatering: vi.fn(),
  completeStaffCatering: vi.fn(),
  confirmStaffCorporateCatering: vi.fn(),
  declineStaffCatering: vi.fn(),
  reconcileStaffCateringPaid: vi.fn(),
  recordStaffCateringInvoice: vi.fn(),
  requestStaffCateringDetails: vi.fn(),
  returnStaffCateringToReview: vi.fn(),
  voidStaffCateringAdjustment: vi.fn(),
}));

const pkg: CateringPackage = {
  id: "p1",
  code: "BUFFET_A",
  name: "Buffet A",
  courseLabel: null,
  basePriceCents: 2000,
  minPax: 20,
  paxStep: 5,
  maxPax: null,
  courses: [
    {
      id: "c-main",
      name: "Main",
      chooseCount: 1,
      options: [
        { id: "m1", name: "Chicken", surchargeCents: 0 },
        { id: "m2", name: "Beef", surchargeCents: 100 },
      ],
    },
    {
      id: "c-side",
      name: "Sides",
      chooseCount: 2,
      options: [
        { id: "s1", name: "Rice", surchargeCents: 0 },
        { id: "s2", name: "Salad", surchargeCents: 0 },
        { id: "s3", name: "Noodles", surchargeCents: 0 },
      ],
    },
  ],
};

let position = 0;
const sel = (
  courseId: string,
  optionId: string,
  courseName: string,
  optionName: string,
  surcharge = 0,
): StaffCateringSelection => ({
  position: ++position,
  courseId,
  optionId,
  courseName,
  optionName,
  surchargePerPaxCents: surcharge,
});
const current = [
  sel("c-main", "m1", "Main", "Chicken"),
  sel("c-side", "s1", "Sides", "Rice"),
  sel("c-side", "s2", "Sides", "Salad"),
];

describe("menu pick helpers", () => {
  it("preselects the order's current selections", () => {
    expect(initialMenuPicks(pkg.courses, current)).toEqual({
      "c-main": ["m1"],
      "c-side": ["s1", "s2"],
    });
  });
  it("reports incomplete courses and builds the payload", () => {
    expect(menuPickProblems(pkg.courses, { "c-main": [], "c-side": ["s1"] })).toHaveLength(2);
    expect(menuPickProblems(pkg.courses, { "c-main": ["m1"], "c-side": ["s1", "s2"] })).toEqual([]);
    expect(
      menuSelectionsPayload(pkg.courses, { "c-main": ["m2"], "c-side": ["s1", "s3"] }),
    ).toEqual([
      { course_id: "c-main", option_ids: ["m2"] },
      { course_id: "c-side", option_ids: ["s1", "s3"] },
    ]);
  });
});

describe("CateringMenuEditor", () => {
  const setup = (onSave = vi.fn().mockResolvedValue({ ok: true })) => {
    render(
      <CateringMenuEditor
        pkg={pkg}
        current={current}
        gstRateBp={900}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );
    return onSave;
  };
  const reason = async (u: ReturnType<typeof userEvent.setup>) =>
    u.type(screen.getByLabelText("Reason for this change"), "Customer asked");

  it("prefills current selections and shows per-pax surcharge", () => {
    setup();
    expect(screen.getByRole("radio", { name: /Chicken/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Rice/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Salad/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Noodles/ })).toBeDisabled();
    expect(screen.getByText("+$1.09/pax")).toBeInTheDocument();
  });

  it("saves a choose-1 change and a surcharge pick", async () => {
    const u = userEvent.setup();
    const onSave = setup();
    await u.click(screen.getByRole("radio", { name: /Beef/ }));
    await reason(u);
    await u.click(screen.getByRole("button", { name: "Save menu" }));
    expect(onSave).toHaveBeenCalledWith(
      [
        { course_id: "c-main", option_ids: ["m2"] },
        { course_id: "c-side", option_ids: ["s1", "s2"] },
      ],
      "Customer asked",
    );
  });

  it("saves a choose-2 change as exactly two distinct options", async () => {
    const u = userEvent.setup();
    const onSave = setup();
    await u.click(screen.getByRole("checkbox", { name: /Salad/ }));
    await u.click(screen.getByRole("checkbox", { name: /Noodles/ }));
    await reason(u);
    await u.click(screen.getByRole("button", { name: "Save menu" }));
    expect(onSave.mock.calls[0]?.[0]).toEqual([
      { course_id: "c-main", option_ids: ["m1"] },
      { course_id: "c-side", option_ids: ["s1", "s3"] },
    ]);
  });

  it("cannot submit an incomplete selection or without a reason", async () => {
    const u = userEvent.setup();
    const onSave = setup();
    await u.click(screen.getByRole("checkbox", { name: /Salad/ }));
    await reason(u);
    expect(screen.getByRole("button", { name: "Save menu" })).toBeDisabled();
    expect(screen.getByText(/Sides: choose 2/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows the backend's refusal cleanly", async () => {
    const u = userEvent.setup();
    setup(
      vi
        .fn()
        .mockResolvedValue({ ok: false, message: "A closed catering order cannot be changed" }),
    );
    await reason(u);
    await u.click(screen.getByRole("button", { name: "Save menu" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A closed catering order");
  });
});

const detail = (over: Record<string, unknown> = {}) => ({
  allowed: true,
  canManage: true,
  order: {
    id: "11111111-1111-4111-8111-111111111111",
    reference: "CAT-0001",
    status: "AWAITING_CUSTOMER",
    priority: "NORMAL",
    paymentStatus: "UNPAID",
    paymentTerms: "DEPOSIT_50",
    logisticsAttention: false,
    paymentAttention: false,
    contactName: "Sam",
    contactEmail: "sam@example.com",
    contactMobile: "91234567",
    companyName: null,
    corporate: false,
    eventDate: "2030-01-10",
    serveTime: "12:00",
    collectionTime: "15:00",
    collectionNextDay: false,
    packageName: "Buffet A",
    packageCode: "BUFFET_A",
    pax: 20,
    totalCents: 50000,
    depositDueCents: 25000,
    paidCents: 0,
    balanceDueOn: "2030-01-03",
    paymentDueOn: null,
    xeroInvoiceNumber: null,
    xeroInvoiceTotalCents: null,
    invoiceRecorded: false,
    invoiceNeedsUpdate: false,
    isLinkedCustomer: false,
    createdAt: "2029-12-01T00:00:00Z",
    updatedAt: "2029-12-01T00:00:00Z",
    reviewReasons: [],
    onsiteContactName: null,
    onsiteContactMobile: null,
    customerNotes: null,
    internalNotes: null,
    corporateNeeds: [],
    companyUen: null,
    billingAddress: null,
    poNumber: null,
    corporateNotes: null,
    quoteReference: null,
    signedApprovalReceivedAt: null,
    deliveryOrderSignedAt: null,
    eventType: null,
    venueName: "Hall",
    venueAddress: "1 Road",
    postalCode: "123456",
    unitNumber: null,
    setupType: "STANDARD",
    extraTables: 0,
    extraChairs: 0,
    setupOther: null,
    hasDirectLift: true,
    unloadingDistance: "UNDER_50M",
    difficultAccess: false,
    securityCheck: false,
    passExchange: false,
    escortRequired: false,
    accessNotes: null,
    basePricePerPaxCents: 2000,
    minPax: 20,
    optionsPerPaxCents: 0,
    pricePerPaxCents: 2000,
    foodSubtotalCents: 40000,
    setupFeeCents: 0,
    adjustmentsCents: 0,
    gstRateBp: 900,
    gstCents: 3600,
    priceLockedAt: null,
    invoiceRecordedAt: null,
    paymentLastReconciledAt: null,
    paymentLastReference: null,
    paymentLastMethod: null,
    paymentLastNote: null,
    declineReason: null,
    cancelledAt: null,
    cancelledByCustomer: false,
    cancellationReason: null,
    cancellationOutcome: null,
    cancellationAmountPayableCents: 0,
    selections: current,
    adjustments: [],
    overlapsWith: [],
    timeline: { available: false, entries: [] },
    ...over,
  },
});

const { Route } = await import("@/routes/_authenticated/admin/catering/$cateringId");
const Page = (Route as unknown as { options: { component: () => ReactNode } }).options.component;
const renderPage = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );

describe("catering detail menu editing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fns.catalogue.mockResolvedValue({
      pricing: { gstRateBp: 900 },
      packages: [pkg],
    });
  });

  it("lets a catering.manage user edit, and refreshes selections and totals after save", async () => {
    const u = userEvent.setup();
    const before = detail();
    const after = detail({
      totalCents: 55000,
      selections: [
        sel("c-main", "m2", "Main", "Beef", 100),
        sel("c-side", "s1", "Sides", "Rice"),
        sel("c-side", "s2", "Sides", "Salad"),
      ],
    });
    fns.detail.mockResolvedValueOnce(before).mockResolvedValue(after);
    fns.update.mockResolvedValue({ ok: true });
    renderPage();
    await u.click(await screen.findByRole("button", { name: "Edit menu selections" }));
    const dialog = await screen.findByRole("dialog");
    await u.click(await within(dialog).findByRole("radio", { name: /Beef/ }));
    await u.type(within(dialog).getByLabelText("Reason for this change"), "Upgrade");
    await u.click(within(dialog).getByRole("button", { name: "Save menu" }));
    expect(fns.update).toHaveBeenCalledWith({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        changes: {
          selections: [
            { course_id: "c-main", option_ids: ["m2"] },
            { course_id: "c-side", option_ids: ["s1", "s2"] },
          ],
        },
        reason: "Upgrade",
      },
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText(/Beef/)).toBeInTheDocument();
    expect(screen.getByTestId("admin-total")).toHaveTextContent("$550.00");
  });

  it("warns prominently when the backend flags the invoice as out of date", async () => {
    fns.detail.mockResolvedValue(
      detail({
        invoiceRecorded: true,
        invoiceNeedsUpdate: true,
        xeroInvoiceNumber: "INV-1",
        xeroInvoiceTotalCents: 50000,
        totalCents: 55000,
      }),
    );
    renderPage();
    expect(await screen.findByTestId("invoice-update-warning")).toHaveTextContent(
      /price changed after the Xero invoice/i,
    );
  });

  it("does not offer editing to a read-only catering.read user", async () => {
    fns.detail.mockResolvedValue({ ...detail(), canManage: false });
    renderPage();
    await screen.findByText("CAT-0001");
    expect(screen.queryByRole("button", { name: "Edit menu selections" })).not.toBeInTheDocument();
  });

  it("does not offer editing on a closed order", async () => {
    fns.detail.mockResolvedValue(detail({ status: "COMPLETED" }));
    renderPage();
    await screen.findByText("CAT-0001");
    expect(screen.queryByRole("button", { name: "Edit menu selections" })).not.toBeInTheDocument();
  });
});

describe("confirmed-order reprice warning and overpayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fns.catalogue.mockResolvedValue({ pricing: { gstRateBp: 900 }, packages: [pkg] });
  });
  const WARNING = /already been confirmed or invoiced/;

  it("warns, without blocking, before editing a confirmed order's menu or details", async () => {
    const u = userEvent.setup();
    fns.detail.mockResolvedValue(
      detail({ status: "CONFIRMED", priceLockedAt: "2029-12-02T00:00:00Z" }),
    );
    fns.update.mockResolvedValue({ ok: true });
    renderPage();
    await u.click(await screen.findByRole("button", { name: "Edit menu selections" }));
    const menu = await screen.findByRole("dialog");
    expect(within(menu).getByTestId("reprice-warning")).toHaveTextContent(WARNING);
    await u.type(within(menu).getByLabelText("Reason for this change"), "Agreed by phone");
    expect(within(menu).getByRole("button", { name: "Save menu" })).toBeEnabled();
    await u.click(within(menu).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await u.click(screen.getByRole("button", { name: "Edit details" }));
    expect(
      within(await screen.findByRole("dialog")).getByTestId("reprice-warning"),
    ).toHaveTextContent(WARNING);
  });

  it("warns on price adjustments of an invoiced order", async () => {
    const u = userEvent.setup();
    fns.detail.mockResolvedValue(detail({ status: "AWAITING_DEPOSIT", invoiceRecorded: true }));
    renderPage();
    await u.click(await screen.findByRole("button", { name: /Add (price )?adjustment/ }));
    expect(
      within(await screen.findByRole("dialog")).getByTestId("reprice-warning"),
    ).toBeInTheDocument();
  });

  it("does not warn on an unconfirmed, uninvoiced order", async () => {
    const u = userEvent.setup();
    fns.detail.mockResolvedValue(detail());
    renderPage();
    await u.click(await screen.findByRole("button", { name: "Edit details" }));
    expect(within(await screen.findByRole("dialog")).queryByTestId("reprice-warning")).toBeNull();
  });

  it("shows an overpayment instead of hiding it", async () => {
    fns.detail.mockResolvedValue(
      detail({ status: "CONFIRMED", totalCents: 50000, paidCents: 55000 }),
    );
    renderPage();
    expect(await screen.findByTestId("overpaid-warning")).toHaveTextContent(
      /Overpaid by \$50\.00\. Credit\/refund reconciliation required/,
    );
    expect(screen.getByText("Overpaid by")).toBeInTheDocument();
    expect(screen.queryByText("Balance outstanding")).toBeNull();
  });

  it("shows paid in full and outstanding balances normally", async () => {
    fns.detail.mockResolvedValueOnce(detail({ status: "CONFIRMED", paidCents: 50000 }));
    const { unmount } = renderPage();
    expect(await screen.findByText("Paid in full")).toBeInTheDocument();
    expect(screen.queryByTestId("overpaid-warning")).toBeNull();
    unmount();
    fns.detail.mockResolvedValueOnce(detail({ status: "CONFIRMED", paidCents: 25000 }));
    renderPage();
    expect(await screen.findByText("Balance outstanding")).toBeInTheDocument();
  });
});
