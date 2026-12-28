import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  attentionItems,
  isAllCaughtUp,
  orderQueueItems,
  reservationQueueItems,
  tingkatSnapshot,
  type ModuleQueue,
} from "@/lib/operations";
import type { OrderCounts } from "@/lib/staff-orders";
import type { ReservationCounts } from "@/lib/staff-reservations";

// Operations Home and the moved Tingkat page, with server functions and the router stood
// in for. Links render as plain anchors whose href shows the route and view.
const fns = vi.hoisted(() => ({
  staff: vi.fn(),
  todos: vi.fn(),
  foodTodos: vi.fn(),
  cateringTodos: vi.fn(),
  miniTodos: vi.fn(),
  dashboard: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: ReactNode;
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search)}` : to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/staff.functions", () => ({ getStaffContext: fns.staff }));
vi.mock("@/lib/staff-reservations.functions", () => ({ getReservationTodos: fns.todos }));
vi.mock("@/lib/staff-catering.functions", () => ({ getCateringTodos: fns.cateringTodos }));
vi.mock("@/lib/staff-mini-buffet.functions", () => ({ getMiniOrderTodos: fns.miniTodos }));
vi.mock("@/lib/staff-orders.functions", () => ({ getFoodOrderTodos: fns.foodTodos }));
vi.mock("@/lib/admin.functions", () => ({
  getAdminDashboard: fns.dashboard,
  updateOrderStatus: vi.fn(),
  updatePaymentStatus: vi.fn(),
  setChangeRequestResolved: vi.fn(),
}));

const { Route: HomeRoute } = await import("@/routes/_authenticated/admin/index");
const { Route: TingkatRoute } = await import("@/routes/_authenticated/admin/tingkat");

const counts = (over: Partial<ReservationCounts> = {}): ReservationCounts => ({
  review: 2,
  deposits: 3,
  large: 1,
  depositFollowUps: 0,
  todayBookings: 4,
  todayGuests: 18,
  ...over,
});

const foodCounts = (over: Partial<OrderCounts> = {}): OrderCounts => ({
  specificReviews: 0,
  restrictedQuotes: 0,
  awaitingPayment: 0,
  paymentFailed: 0,
  paidToConfirm: 0,
  todayOrders: 0,
  ...over,
});

const order = (n: number, status: string, paymentStatus: string | null) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  orderNumber: `RT27-000${n}`,
  pax: 4,
  priceCents: 50000,
  address: "Blk 1 Test Road",
  postalCode: "521123",
  unitNumber: null,
  instructions: null,
  status,
  createdAt: "2026-12-01T00:00:00Z",
  customerName: `Customer ${n}`,
  customerEmail: `c${n}@example.com`,
  customerPhone: "91234567",
  paymentId: `10000000-0000-4000-8000-00000000000${n}`,
  paymentStatus,
});

const DASHBOARD = {
  isAdmin: true,
  me: { name: "Owner", email: null, avatarUrl: null },
  orders: [
    order(1, "ORDER SUBMITTED", "UNPAID"),
    order(2, "CONFIRMED", "PAID"),
    order(3, "CANCELLED", "UNPAID"),
    order(4, "COMPLETED", "PAID"),
  ],
  changeRequests: [
    {
      id: "c1",
      message: "Change address",
      status: "OPEN",
      createdAt: "2026-12-02T00:00:00Z",
      orderNumber: "RT27-0001",
      customerName: "Customer 1",
      customerPhone: "91234567",
    },
  ],
};

const ADMIN = { isAdmin: true, permissions: [] as string[] };

function renderPage(Component: () => ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Component />
    </QueryClientProvider>,
  );
}

const Home = HomeRoute.options.component as () => ReactNode;
const Tingkat = TingkatRoute.options.component as () => ReactNode;

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockReset();
  fns.foodTodos.mockResolvedValue({ allowed: true, ...foodCounts() });
  fns.miniTodos.mockResolvedValue({
    allowed: true,
    awaitingPayment: 0,
    paymentFailed: 0,
    upcomingConfirmed: 0,
    preparing: 0,
    outForDelivery: 0,
  });
  fns.cateringTodos.mockResolvedValue({
    allowed: true,
    urgent: 0,
    fresh: 0,
    corporate: 0,
    paymentAttention: 0,
    overdue: 0,
    invoiceIssues: 0,
    upcomingLogistics: 0,
    upcomingOverlaps: 0,
    weekEvents: 0,
    weekPax: 0,
    awaitingDeposit: 0,
  });
});

describe("Operations Home queues (pure)", () => {
  it("maps reservation counts to cards that link to the matching view", () => {
    const items = reservationQueueItems(counts({ depositFollowUps: 5 }));
    expect(items.map((i) => [i.id, i.count, i.link])).toEqual([
      ["reservations.review", 2, { to: "/admin/reservations", search: { view: "review" } }],
      ["reservations.deposits", 3, { to: "/admin/reservations", search: { view: "deposits" } }],
      ["reservations.large", 1, { to: "/admin/reservations", search: { view: "large" } }],
      ["reservations.followups", 5, { to: "/admin/reservations", search: { view: "closed" } }],
      ["reservations.today", 4, { to: "/admin/reservations", search: { view: "today" } }],
    ]);
  });

  it("is caught up only when every module has answered and no action is waiting", () => {
    const ready = (c: ReservationCounts): ModuleQueue => ({
      id: "reservations",
      title: "Reservations",
      status: "ready",
      items: reservationQueueItems(c),
      open: { label: "Open", link: { to: "/admin/tingkat" } },
    });
    const empty = counts({ review: 0, deposits: 0, large: 0, todayBookings: 9 });
    expect(isAllCaughtUp([ready(empty)])).toBe(true); // today's bookings are info, not work
    expect(isAllCaughtUp([ready(counts())])).toBe(false);
    expect(attentionItems([ready(counts())]).map((i) => i.id)).toEqual([
      "reservations.review",
      "reservations.deposits",
      "reservations.large",
    ]);
    expect(isAllCaughtUp([{ ...ready(empty), status: "loading" }])).toBe(false);
    expect(isAllCaughtUp([{ ...ready(empty), status: "error" }])).toBe(false);
  });

  it("maps Delivery + Takeaway counts to queues; awaiting payment and today are info only", () => {
    const items = orderQueueItems(
      foodCounts({
        specificReviews: 2,
        restrictedQuotes: 1,
        paidToConfirm: 3,
        paymentFailed: 1,
        awaitingPayment: 7,
        todayOrders: 4,
      }),
    );
    expect(items.map((i) => [i.id, i.count, i.kind, i.link])).toEqual([
      ["orders.specific", 2, "action", { to: "/admin/orders", search: { view: "review" } }],
      ["orders.restricted", 1, "action", { to: "/admin/orders", search: { view: "review" } }],
      ["orders.confirm", 3, "action", { to: "/admin/orders", search: { view: "paid" } }],
      ["orders.failed", 1, "action", { to: "/admin/orders", search: { view: "closed" } }],
      ["orders.awaiting", 7, "info", { to: "/admin/orders", search: { view: "payment" } }],
      ["orders.today", 4, "info", { to: "/admin/orders", search: { view: "today" } }],
    ]);
  });

  it("summarises Tingkat with the dashboard's own definitions", () => {
    expect(tingkatSnapshot(DASHBOARD.orders as never, DASHBOARD.changeRequests)).toEqual({
      activeOrders: 2,
      pendingPayments: 1, // the cancelled unpaid order doesn't count
      openChangeRequests: 1,
    });
  });
});

describe("/admin: PU3 Operations Home", () => {
  it("shows reservation action cards with counts, linked to the right views", async () => {
    fns.staff.mockResolvedValue({ access: ADMIN });
    fns.todos.mockResolvedValue({ allowed: true, ...counts() });
    fns.dashboard.mockResolvedValue(DASHBOARD);
    renderPage(Home);

    expect(
      screen.getByRole("heading", { level: 1, name: "PU3 Operations Home" }),
    ).toBeInTheDocument();
    expect(screen.getByText("What needs attention right now?")).toBeInTheDocument();
    const attention = await screen.findByRole("list", { name: "Needs attention" });
    const card = (name: string) => within(attention).getByRole("link", { name });
    expect(card("Requests awaiting review: 2 waiting")).toHaveAttribute(
      "href",
      "/admin/reservations?view=review",
    );
    expect(card("Deposit proofs to verify: 3 waiting")).toHaveAttribute(
      "href",
      "/admin/reservations?view=deposits",
    );
    expect(card("Large-party inquiries: 1 waiting")).toHaveAttribute(
      "href",
      "/admin/reservations?view=large",
    );
    await waitFor(() =>
      expect(card("Tingkat change requests: 1 waiting")).toHaveAttribute("href", "/admin/tingkat"),
    );
    // Nothing with zero waiting is raised as work.
    expect(
      within(attention).queryByRole("link", { name: /Cancellations with a deposit/ }),
    ).toBeNull();
    expect(screen.queryByText("You're all caught up")).toBeNull();
  });

  it("shows a small Tingkat summary and link, never the full Tingkat dashboard", async () => {
    fns.staff.mockResolvedValue({ access: ADMIN });
    fns.todos.mockResolvedValue({ allowed: true, ...counts() });
    fns.dashboard.mockResolvedValue(DASHBOARD);
    renderPage(Home);

    const tingkat = await screen.findByRole("article", { name: "Ramadan Tingkat" });
    await waitFor(() =>
      expect(
        within(tingkat).getByRole("link", { name: "Active Tingkat orders: 2" }),
      ).toBeInTheDocument(),
    );
    expect(
      within(tingkat).getByRole("link", { name: "Tingkat payments pending: 1" }),
    ).toBeInTheDocument();
    expect(within(tingkat).getByRole("link", { name: /Open Tingkat Orders/ })).toHaveAttribute(
      "href",
      "/admin/tingkat",
    );
    // No order table, package counts, revenue or status controls on Home.
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Orders" })).toBeNull();
    expect(screen.queryByText("Confirmed revenue")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText("Customer 1")).toBeNull();
  });

  it("says 'You're all caught up' when nothing is waiting", async () => {
    fns.staff.mockResolvedValue({ access: ADMIN });
    fns.todos.mockResolvedValue({
      allowed: true,
      ...counts({ review: 0, deposits: 0, large: 0, depositFollowUps: 0 }),
    });
    fns.dashboard.mockResolvedValue({ ...DASHBOARD, changeRequests: [] });
    renderPage(Home);
    expect(await screen.findByRole("status")).toHaveTextContent("You're all caught up");
    expect(screen.queryByRole("list", { name: "Needs attention" })).toBeNull();
  });

  it("non-admin reservation staff get reservation queues only; Tingkat is never loaded", async () => {
    fns.staff.mockResolvedValue({ access: { isAdmin: false, permissions: ["reservations.read"] } });
    fns.todos.mockResolvedValue({ allowed: true, ...counts() });
    renderPage(Home);
    await screen.findByRole("list", { name: "Needs attention" });
    expect(screen.queryByRole("article", { name: "Ramadan Tingkat" })).toBeNull();
    expect(screen.queryByText(/Open Tingkat Orders/)).toBeNull();
    expect(fns.dashboard).not.toHaveBeenCalled();
  });

  it("shows Delivery + Takeaway queues next to Reservations and Tingkat for admins", async () => {
    fns.staff.mockResolvedValue({ access: ADMIN });
    fns.todos.mockResolvedValue({ allowed: true, ...counts() });
    fns.foodTodos.mockResolvedValue({
      allowed: true,
      ...foodCounts({ specificReviews: 1, restrictedQuotes: 2, awaitingPayment: 5 }),
    });
    fns.dashboard.mockResolvedValue(DASHBOARD);
    renderPage(Home);
    const attention = await screen.findByRole("list", { name: "Needs attention" });
    await waitFor(() =>
      expect(
        within(attention).getByRole("link", { name: "Specific-time requests: 1 waiting" }),
      ).toHaveAttribute("href", "/admin/orders?view=review"),
    );
    expect(
      within(attention).getByRole("link", { name: "Delivery quotes required: 2 waiting" }),
    ).toBeInTheDocument();
    // Awaiting payment is the customer's move, not staff work.
    expect(within(attention).queryByRole("link", { name: /Awaiting payment/ })).toBeNull();
    expect(await screen.findByRole("article", { name: "Delivery & Takeaway" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Reservations" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Ramadan Tingkat" })).toBeInTheDocument();
  });

  it("shows Mini Buffet queues with links to the matching filter", async () => {
    fns.staff.mockResolvedValue({ access: { isAdmin: false, permissions: ["orders.read"] } });
    fns.miniTodos.mockResolvedValue({
      allowed: true,
      awaitingPayment: 4,
      paymentFailed: 1,
      upcomingConfirmed: 3,
      preparing: 2,
      outForDelivery: 1,
    });
    renderPage(Home);
    const attention = await screen.findByRole("list", { name: "Needs attention" });
    expect(
      within(attention).getByRole("link", { name: "Payment exceptions: 1 waiting" }),
    ).toHaveAttribute("href", "/admin/mini-buffet?view=closed");
    const panel = await screen.findByRole("article", { name: "Mini Buffet" });
    const link = (n: string) => within(panel).getByRole("link", { name: n });
    expect(link("Awaiting payment: 4")).toHaveAttribute("href", "/admin/mini-buffet?view=payment");
    expect(link("Upcoming paid orders: 3")).toHaveAttribute("href", "/admin/mini-buffet?view=paid");
    expect(link("Preparing: 2")).toHaveAttribute("href", "/admin/mini-buffet?view=preparing");
    expect(link("Out for delivery: 1")).toHaveAttribute("href", "/admin/mini-buffet?view=out");
  });

  it("orders-only staff get the food queues and never load reservations or Tingkat", async () => {
    fns.staff.mockResolvedValue({ access: { isAdmin: false, permissions: ["orders.read"] } });
    fns.foodTodos.mockResolvedValue({ allowed: true, ...foodCounts({ paidToConfirm: 2 }) });
    renderPage(Home);
    const attention = await screen.findByRole("list", { name: "Needs attention" });
    expect(
      within(attention).getByRole("link", { name: "Paid orders to confirm: 2 waiting" }),
    ).toHaveAttribute("href", "/admin/orders?view=paid");
    expect(fns.todos).not.toHaveBeenCalled();
    expect(fns.dashboard).not.toHaveBeenCalled();
  });

  it("staff without reservation access load no reservation counts", async () => {
    fns.staff.mockResolvedValue({ access: { isAdmin: false, permissions: ["audit.read"] } });
    renderPage(Home);
    expect(
      await screen.findByText(/No operational queues are assigned to you/),
    ).toBeInTheDocument();
    expect(fns.todos).not.toHaveBeenCalled();
    expect(fns.foodTodos).not.toHaveBeenCalled();
    expect(fns.dashboard).not.toHaveBeenCalled();
  });

  it("doesn't claim 'all caught up' when the server refuses the counts", async () => {
    fns.staff.mockResolvedValue({ access: { isAdmin: false, permissions: ["reservations.read"] } });
    fns.todos.mockResolvedValue({ allowed: false });
    renderPage(Home);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Reservations queues couldn't be loaded/,
    );
    expect(screen.queryByText("You're all caught up")).toBeNull();
  });
});

describe("/admin/tingkat: the existing Tingkat dashboard", () => {
  it("renders the unchanged dashboard: stats, packages, orders with status controls, change requests", async () => {
    fns.dashboard.mockResolvedValue(DASHBOARD);
    renderPage(Tingkat);
    expect(await screen.findByRole("heading", { name: "Orders" })).toBeInTheDocument();
    expect(screen.getByText("Confirmed revenue")).toBeInTheDocument();
    expect(screen.getByText("Pending payments")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Change requests" })).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: /Order status for RT27-0001/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: /Payment status for RT27-0001/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText("PU3 Operations Home")).toBeNull();
  });

  it("keeps the 5-second refresh and the admin-only message", async () => {
    fns.dashboard.mockResolvedValue({ isAdmin: false, me: DASHBOARD.me });
    renderPage(Tingkat);
    expect(
      await screen.findByRole("heading", { name: "Tingkat orders are for admins" }),
    ).toBeInTheDocument();
    const source = (await import("@/routes/_authenticated/admin/tingkat?raw")) as {
      default: string;
    };
    expect(source.default).toContain("refetchInterval: 5000");
  });
});
