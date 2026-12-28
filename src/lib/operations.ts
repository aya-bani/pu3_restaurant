import type { CateringCounts, CateringView } from "./staff-catering";
import type { OrderCounts, OrderView } from "./staff-orders";
import type { MiniCounts, MiniView } from "./staff-mini-buffet";
import type { ReservationCounts, ReservationView } from "./staff-reservations";
import { summariseOrders, type OrderForSummary } from "./tingkat";

// Operations Home: each operational module (Reservations, Delivery / Takeaway and Tingkat
// today; Mini Buffet, Catering, Drivers and Invoicing later) reports its queues in the
// same shape, and the home page lists whatever needs a person. A module that doesn't exist
// yet reports nothing: there are no placeholder figures.

/** Where a queue card goes. Links are typed per module so each one stays a real route. */
export type QueueLink =
  | { to: "/admin/reservations"; search: { view: ReservationView } }
  | { to: "/admin/orders"; search: { view: OrderView } }
  | { to: "/admin/catering"; search: { view: CateringView } }
  | { to: "/admin/mini-buffet"; search: { view: MiniView } }
  | { to: "/admin/tingkat" };

export type QueueItem = {
  id: string;
  label: string;
  hint: string;
  count: number;
  link: QueueLink;
  /** "action" needs a person; "info" is context (e.g. today's bookings) and never alarms. */
  kind: "action" | "info";
  /** A short note under the count, e.g. "42 guests". */
  detail?: string;
};

export type ModuleQueue = {
  id: "reservations" | "orders" | "miniBuffet" | "catering" | "tingkat";
  title: string;
  status: "loading" | "error" | "ready";
  items: QueueItem[];
  open: { label: string; link: QueueLink };
};

/** Action items with something waiting, across every module the person can see. */
export function attentionItems(
  modules: readonly ModuleQueue[],
): (QueueItem & { module: string })[] {
  return modules.flatMap((m) =>
    m.status === "ready"
      ? m.items
          .filter((i) => i.kind === "action" && i.count > 0)
          .map((i) => ({ ...i, module: m.title }))
      : [],
  );
}

/** "All caught up" only when every visible module has answered and nothing is waiting. */
export function isAllCaughtUp(modules: readonly ModuleQueue[]): boolean {
  return modules.every((m) => m.status === "ready") && attentionItems(modules).length === 0;
}

const reservationsLink = (view: ReservationView): QueueLink => ({
  to: "/admin/reservations",
  search: { view },
});

/** Reservation queues from the server's counts, each linking to its Reservations view. */
export function reservationQueueItems(c: ReservationCounts): QueueItem[] {
  return [
    {
      id: "reservations.review",
      label: "Requests awaiting review",
      hint: "26–50 guests · approve or decline",
      count: c.review,
      link: reservationsLink("review"),
      kind: "action",
    },
    {
      id: "reservations.deposits",
      label: "Deposit proofs to verify",
      hint: "Check the payment, then confirm",
      count: c.deposits,
      link: reservationsLink("deposits"),
      kind: "action",
    },
    {
      id: "reservations.large",
      label: "Large-party inquiries",
      hint: "Over 50 guests · contact the customer",
      count: c.large,
      link: reservationsLink("large"),
      kind: "action",
    },
    {
      id: "reservations.followups",
      label: "Cancellations with a deposit",
      hint: "Last 7 days · credit note or staff review",
      count: c.depositFollowUps,
      link: reservationsLink("closed"),
      kind: "action",
    },
    {
      id: "reservations.today",
      label: "Bookings today",
      hint: "Confirmed or still being arranged",
      count: c.todayBookings,
      detail: `${c.todayGuests} ${c.todayGuests === 1 ? "guest" : "guests"}`,
      link: reservationsLink("today"),
      kind: "info",
    },
  ];
}

const ordersLink = (view: OrderView): QueueLink => ({ to: "/admin/orders", search: { view } });

/** Delivery + Takeaway queues from the server's counts, each linking to its Orders view. */
export function orderQueueItems(c: OrderCounts): QueueItem[] {
  return [
    {
      id: "orders.specific",
      label: "Specific-time requests",
      hint: "Check logistics, then approve or reject",
      count: c.specificReviews,
      link: ordersLink("review"),
      kind: "action",
    },
    {
      id: "orders.restricted",
      label: "Delivery quotes required",
      hint: "Restricted address · enter the real charge",
      count: c.restrictedQuotes,
      link: ordersLink("review"),
      kind: "action",
    },
    {
      id: "orders.confirm",
      label: "Paid orders to confirm",
      hint: "Payment received · confirm for the kitchen",
      count: c.paidToConfirm,
      link: ordersLink("paid"),
      kind: "action",
    },
    {
      id: "orders.failed",
      label: "Payment exceptions",
      hint: "Payment failed · contact the customer",
      count: c.paymentFailed,
      link: ordersLink("closed"),
      kind: "action",
    },
    {
      id: "orders.awaiting",
      label: "Awaiting payment",
      hint: "Customer has not paid yet",
      count: c.awaitingPayment,
      link: ordersLink("payment"),
      kind: "info",
    },
    {
      id: "orders.today",
      label: "Orders for today",
      hint: "Delivery and takeaway still in progress",
      count: c.todayOrders,
      link: ordersLink("today"),
      kind: "info",
    },
  ];
}

const miniLink = (view: MiniView): QueueLink => ({ to: "/admin/mini-buffet", search: { view } });

/** Mini Buffet queues from the server's counts, each linking to its filtered list. */
export function miniQueueItems(c: MiniCounts): QueueItem[] {
  return [
    {
      id: "mini.failed",
      label: "Payment exceptions",
      hint: "Payment failed · contact the customer",
      count: c.paymentFailed,
      link: miniLink("closed"),
      kind: "action",
    },
    {
      id: "mini.awaiting",
      label: "Awaiting payment",
      hint: "Customer has not paid yet",
      count: c.awaitingPayment,
      link: miniLink("payment"),
      kind: "info",
    },
    {
      id: "mini.upcoming",
      label: "Upcoming paid orders",
      hint: "Paid or confirmed · delivery still ahead",
      count: c.upcomingConfirmed,
      link: miniLink("paid"),
      kind: "info",
    },
    {
      id: "mini.preparing",
      label: "Preparing",
      hint: "In the kitchen now",
      count: c.preparing,
      link: miniLink("preparing"),
      kind: "info",
    },
    {
      id: "mini.out",
      label: "Out for delivery",
      hint: "On the road",
      count: c.outForDelivery,
      link: miniLink("out"),
      kind: "info",
    },
  ];
}

/** The Tingkat figures Operations Home shows, from the dashboard's own data. */
export type TingkatSnapshot = {
  activeOrders: number;
  pendingPayments: number;
  openChangeRequests: number;
};

/**
 * Summary figures from the Tingkat dashboard's existing data. Pending payments use
 * `summariseOrders`, the dashboard's own definition, so the two pages always agree.
 */
export function tingkatSnapshot(
  orders: readonly OrderForSummary[],
  changeRequests: readonly { status: string }[],
): TingkatSnapshot {
  return {
    activeOrders: orders.filter((o) => o.status !== "CANCELLED" && o.status !== "COMPLETED").length,
    pendingPayments: summariseOrders([...orders]).pendingPaymentCount,
    openChangeRequests: changeRequests.filter((r) => r.status === "OPEN").length,
  };
}

export function tingkatQueueItems(t: TingkatSnapshot): QueueItem[] {
  const link: QueueLink = { to: "/admin/tingkat" };
  return [
    {
      id: "tingkat.change-requests",
      label: "Tingkat change requests",
      hint: "Customer asked for a change",
      count: t.openChangeRequests,
      link,
      kind: "action",
    },
    {
      id: "tingkat.pending-payments",
      label: "Tingkat payments pending",
      hint: "Orders not yet paid",
      count: t.pendingPayments,
      link,
      kind: "info",
    },
    {
      id: "tingkat.active",
      label: "Active Tingkat orders",
      hint: "Not completed or cancelled",
      count: t.activeOrders,
      link,
      kind: "info",
    },
  ];
}

const cateringLink = (view: CateringView): QueueLink => ({
  to: "/admin/catering",
  search: { view },
});

/** Catering queues from the server's counts. Counts only: no customer or company details. */
export function cateringQueueItems(c: CateringCounts): QueueItem[] {
  return [
    {
      id: "catering.urgent",
      label: "Urgent or capacity requests",
      hint: "Short notice or inside 2 weeks · check availability",
      count: c.urgent,
      link: cateringLink("urgent"),
      kind: "action",
    },
    {
      id: "catering.new",
      label: "New catering requests",
      hint: "Review, then approve or ask for details",
      count: c.fresh,
      link: cateringLink("new"),
      kind: "action",
    },
    {
      id: "catering.corporate",
      label: "Corporate reviews",
      hint: "Company requirements to review",
      count: c.corporate,
      link: cateringLink("corporate"),
      kind: "action",
    },
    {
      id: "catering.payment",
      label: "Payment needs attention",
      hint: "Check the recorded payments",
      count: c.paymentAttention,
      link: cateringLink("balances"),
      kind: "action",
    },
    {
      id: "catering.overdue",
      label: "Overdue balances",
      hint: "Balance past its due date",
      count: c.overdue,
      link: cateringLink("balances"),
      kind: "action",
    },
    {
      id: "catering.overpaid",
      label: "Overpaid orders",
      hint: "Credit/refund reconciliation required",
      count: c.overpaid,
      link: cateringLink("balances"),
      kind: "action",
    },
    {
      id: "catering.invoices",
      label: "Invoice issues",
      hint: "Missing, outdated or not matching",
      count: c.invoiceIssues,
      link: cateringLink("invoices"),
      kind: "action",
    },
    {
      id: "catering.upcoming",
      label: "Upcoming events, next 14 days",
      hint: `${c.upcomingLogistics} with access notes · ${c.upcomingOverlaps} with overlapping times`,
      count: c.upcomingLogistics + c.upcomingOverlaps,
      link: cateringLink("upcoming"),
      kind: "action",
    },
    {
      id: "catering.week",
      label: "Events this week",
      hint: "Confirmed or completed",
      count: c.weekEvents,
      detail: `${c.weekPax} pax`,
      link: cateringLink("upcoming"),
      kind: "info",
    },
    {
      id: "catering.deposit",
      label: "Awaiting deposit",
      hint: "Approved, waiting for payment",
      count: c.awaitingDeposit,
      link: cateringLink("deposit"),
      kind: "info",
    },
  ];
}
