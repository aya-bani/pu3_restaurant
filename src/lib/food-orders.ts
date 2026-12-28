import { z } from "zod";

import { mobileSchema } from "./account";
import { formatTime12, sgDateString } from "./reservations";

// Shared, browser-safe pieces of Delivery + Takeaway ordering. Every rule (menu prices, GST,
// delivery fees, cutoffs, Friday windows, holiday flags, restricted locations, review, totals,
// cancellation outcome and status) is decided by the database (`food_order_evaluate` and the
// staff functions). This file only names the database's answers and words them for people.
// Where a rule is restated here it is for display, never for deciding.

export const ORDER_TYPES = ["DELIVERY", "TAKEAWAY"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const FOOD_ORDER_STATUSES = [
  "DRAFT",
  "PENDING_REVIEW",
  "AWAITING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
  "CANCELLED",
  "PAYMENT_FAILED",
] as const;
export type FoodOrderStatus = (typeof FOOD_ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "NOT_REQUESTED",
  "AWAITING_PAYMENT",
  "PAID",
  "FAILED",
  "REFUNDED",
] as const;
export type FoodPaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REVIEW_STATUSES = ["NOT_REQUIRED", "PENDING", "APPROVED", "REJECTED"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const FOOD_CANCELLATION_OUTCOMES = [
  "NOT_APPLICABLE",
  "REFUND_ELIGIBLE",
  "CREDIT_NOTE_PREFERRED",
] as const;
export type FoodCancellationOutcome = (typeof FOOD_CANCELLATION_OUTCOMES)[number];

// ===== Dates and times (display; the database checks) =====

/** Orders may be placed up to this many days ahead (display; the database's setting decides). */
export const MAX_ADVANCE_DAYS = 60;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function orderDateRange(at: Date = new Date()) {
  const first = sgDateString(at);
  return { first, last: addDays(first, MAX_ADVANCE_DAYS) };
}

/**
 * Pickup times offered in the picker: every 15 minutes (the database's pickup step). The
 * range is a display choice only — PU3's kitchen pickup hours aren't recorded in the system
 * yet, and the database accepts any time on the step, so this list never decides anything.
 */
export const PICKUP_STEP_MINUTES = 15;
export const PICKUP_DISPLAY_FROM = "10:00";
export const PICKUP_DISPLAY_TO = "20:00";

export function pickupTimes(from = PICKUP_DISPLAY_FROM, to = PICKUP_DISPLAY_TO): string[] {
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number) as [number, number];
    return h * 60 + m;
  };
  const out: string[] = [];
  for (let m = toMin(from); m <= toMin(to); m += PICKUP_STEP_MINUTES) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  return out;
}

export function formatWindow(start: string | null, end: string | null): string {
  if (!start || !end) return "";
  return `${formatTime12(start)} – ${formatTime12(end)}`;
}

// ===== Menu (from get_food_menu) =====

const menuOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  price_delta_cents: z.number().int(),
});
const menuOptionGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  min_select: z.number().int(),
  max_select: z.number().int(),
  options: z.array(menuOptionSchema),
});
const menuItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  base_price_cents: z.number().int(),
  gst_applicable: z.boolean(),
  is_available: z.boolean(),
  /** Fewest of this item one order may hold, all its option combinations counted together. */
  minimum_quantity: z.number().int().min(1).default(1),
  option_groups: z.array(menuOptionGroupSchema),
});
const menuCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  items: z.array(menuItemSchema),
});
export const menuSchema = z.array(menuCategorySchema);
export type MenuCategory = z.infer<typeof menuCategorySchema>;
export type MenuItem = z.infer<typeof menuItemSchema>;
export type MenuOptionGroup = z.infer<typeof menuOptionGroupSchema>;

/**
 * An optional group with a single option (min 0, max 1), e.g. "No Beef Option: Change to
 * Sambal Sotong and Sambal Telur". Shown as one checkbox the customer can tick and untick;
 * any other group keeps its usual controls. `get_food_menu` lists active options only.
 */
export function isOptionalSingleOption(g: MenuOptionGroup): boolean {
  return g.min_select === 0 && g.max_select === 1 && g.options.length === 1;
}

/** A menu item's choices are valid when each group has between its min and max picked. */
export function optionProblems(item: MenuItem, chosen: readonly string[]): string[] {
  const problems: string[] = [];
  for (const g of item.option_groups) {
    const n = g.options.filter((o) => chosen.includes(o.id)).length;
    if (n < g.min_select) {
      problems.push(
        g.min_select === 1
          ? `Choose a ${g.name.toLowerCase()}`
          : `Choose at least ${g.min_select} for ${g.name}`,
      );
    } else if (n > g.max_select) {
      problems.push(`Choose up to ${g.max_select} for ${g.name}`);
    }
  }
  return problems;
}

// ===== Cart (kept in the browser; never trusted for prices) =====

export type CartLine = {
  key: string;
  menuItemId: string;
  name: string;
  categoryName: string;
  optionIds: string[];
  optionNames: string[];
  quantity: number;
  notes: string | null;
  /** Menu price before GST, for display while browsing only. The backend quote replaces it. */
  displayUnitCents: number;
  /** The menu's GST flag for this item, so the browsing estimate can show GST-inclusive. */
  gstApplicable: boolean;
};

export function cartLineKey(
  menuItemId: string,
  optionIds: readonly string[],
  notes: string | null,
) {
  return [menuItemId, [...optionIds].sort().join("+"), notes ?? ""].join("|");
}

/** Adds a line, merging with an identical one (same item, choices and note). */
export function addToCart(cart: readonly CartLine[], line: Omit<CartLine, "key">): CartLine[] {
  const key = cartLineKey(line.menuItemId, line.optionIds, line.notes);
  const existing = cart.find((l) => l.key === key);
  if (existing) {
    return cart.map((l) =>
      l.key === key ? { ...l, quantity: Math.min(99, l.quantity + line.quantity) } : l,
    );
  }
  return [...cart, { ...line, key }];
}

export function setCartQuantity(
  cart: readonly CartLine[],
  key: string,
  quantity: number,
): CartLine[] {
  if (quantity <= 0) return cart.filter((l) => l.key !== key);
  return cart.map((l) => (l.key === key ? { ...l, quantity: Math.min(99, quantity) } : l));
}

export function cartCount(cart: readonly CartLine[]): number {
  return cart.reduce((n, l) => n + l.quantity, 0);
}

/** A browsing estimate of item prices before GST and fees. Never shown as the total. */
export function cartEstimateCents(cart: readonly CartLine[]): number {
  return cart.reduce((sum, l) => sum + l.displayUnitCents * l.quantity, 0);
}

/**
 * The same browsing estimate with GST added at the database's rate, line by line, only on
 * items the menu marks as GST-applicable. Still an estimate: the quote's total wins.
 */
export function cartEstimateInclGstCents(cart: readonly CartLine[], gstRateBp: number): number {
  return cart.reduce((sum, l) => {
    const line = l.displayUnitCents * l.quantity;
    return sum + (l.gstApplicable ? withGst(line, gstRateBp) : line);
  }, 0);
}

// ===== Minimum quantities (guidance only; food_order_evaluate decides) =====
// An item's minimum applies to its total across cart lines, whatever options each line has
// (5 with white rice + 5 with brown rice meets a minimum of 10). These helpers only tell the
// customer early; the database checks again on every quote and order.

/** Total quantity per menu item across every cart line. */
export function quantitiesByItem(cart: readonly CartLine[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of cart) out.set(l.menuItemId, (out.get(l.menuItemId) ?? 0) + l.quantity);
  return out;
}

/** Each menu item's minimum, only for items with one above 1. */
export function minimumQuantities(menu: readonly MenuCategory[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of menu.flatMap((c) => c.items)) {
    if (item.minimum_quantity > 1) out[item.id] = item.minimum_quantity;
  }
  return out;
}

export type MinimumShortfall = {
  menuItemId: string;
  name: string;
  minimum: number;
  quantity: number;
};

/** Items in the cart whose total is below their minimum, in cart order. */
export function minimumShortfalls(
  cart: readonly CartLine[],
  minimums: Readonly<Record<string, number>>,
): MinimumShortfall[] {
  const totals = quantitiesByItem(cart);
  const out: MinimumShortfall[] = [];
  for (const [menuItemId, quantity] of totals) {
    const minimum = minimums[menuItemId] ?? 1;
    if (quantity < minimum) {
      const name = cart.find((l) => l.menuItemId === menuItemId)!.name;
      out.push({ menuItemId, name, minimum, quantity });
    }
  }
  return out;
}

/** "Minimum 10 per order", shown with items that have a minimum above 1. */
export function minimumLabel(minimum: number): string {
  return `Minimum ${minimum} per order`;
}

/** "7 of 10 selected". */
export function minimumProgress(quantity: number, minimum: number): string {
  return `${quantity} of ${minimum} selected`;
}

/** One line for a cart guidance note: "Vegetarian Set Meal: 7 of 10 selected — add 3 more." */
export function shortfallMessage(s: MinimumShortfall): string {
  const more = s.minimum - s.quantity;
  return `${s.name}: ${minimumProgress(s.quantity, s.minimum)} — add ${more} more.`;
}

/** An item the database refused as below its minimum (`below_minimum_items`). */
export const belowMinimumItemSchema = z.object({
  menu_item_id: z.string(),
  item_name: z.string(),
  minimum_quantity: z.number().int(),
  quantity: z.number().int(),
});
export type BelowMinimumItem = z.infer<typeof belowMinimumItemSchema>;

/** Reads `below_minimum_items` from a refusal; anything malformed is dropped, not guessed at. */
export function parseBelowMinimumItems(value: unknown): BelowMinimumItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const r = belowMinimumItemSchema.safeParse(v);
    return r.success ? [r.data] : [];
  });
}

/** "Vegetarian Set Meal requires a minimum of 10 per order. You currently have 6." */
export function belowMinimumMessage(i: BelowMinimumItem): string {
  return `${i.item_name} requires a minimum of ${i.minimum_quantity} per order. You currently have ${i.quantity}.`;
}

// ===== What the browser sends to quote_food_order / create_food_order =====
// Only choices: items, options, quantities, notes, when, where and who. Any price, fee or
// total is left out (and the database ignores one anyway).

const uuid = z.string().uuid();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();

export const orderItemInputSchema = z.object({
  menu_item_id: uuid,
  quantity: z.number().int().min(1).max(99),
  option_ids: z.array(uuid).max(30),
  notes: optionalText(300),
});

const when = {
  fulfilment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
};

export const orderInputSchema = z.discriminatedUnion("order_type", [
  z.object({
    order_type: z.literal("TAKEAWAY"),
    ...when,
    pickup_time: z.string().regex(/^\d{2}:\d{2}$/),
    items: z.array(orderItemInputSchema).min(1).max(50),
    customer_notes: optionalText(1000),
  }),
  z
    .object({
      order_type: z.literal("DELIVERY"),
      ...when,
      delivery_window_id: uuid.optional(),
      specific_time: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .optional(),
      saved_address_id: uuid.optional(),
      delivery_address: optionalText(300),
      postal_code: optionalText(6),
      unit_number: optionalText(30),
      delivery_instructions: optionalText(500),
      items: z.array(orderItemInputSchema).min(1).max(50),
      customer_notes: optionalText(1000),
    })
    .refine((o) => Boolean(o.delivery_window_id) !== Boolean(o.specific_time), {
      message: "Choose a delivery window or a specific time",
    })
    .refine((o) => Boolean(o.saved_address_id) || Boolean(o.delivery_address && o.postal_code), {
      message: "Enter a delivery address",
    }),
]);
export type OrderInput = z.infer<typeof orderInputSchema>;

export const guestContactSchema = z.object({
  guest_name: z.string().trim().min(1, "Please enter your name.").max(100, "Name is too long."),
  guest_mobile: mobileSchema,
  guest_email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Please enter your email.")
    .max(255)
    .email("Please enter a valid email address."),
});
export type GuestContact = z.infer<typeof guestContactSchema>;

/** Only used to word a cutoff refusal (a window's start time); never sent to the database. */
const timeHint = z
  .string()
  .regex(/^\d{2}:\d{2}$/)
  .nullable()
  .optional();

export const guestOrderSchema = z.object({
  order: orderInputSchema,
  contact: guestContactSchema,
  requestId: uuid,
  timeHint,
});
export const myOrderSchema = z.object({ order: orderInputSchema, requestId: uuid, timeHint });
export const quoteRequestSchema = z.object({ order: orderInputSchema, timeHint });
export const deliveryWindowsQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const referenceSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^PU3[DT]-[A-Z2-9]{8}$/, "Enter your order reference, e.g. PU3D-ABCD2345");

/** Optional cancellation reason; an empty or missing one is sent as null. */
const cancelReason = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v) => v || null);

/** A food order reference from the address bar, or nothing if it isn't one. */
export function foodReferenceFromUrl(ref: string | undefined): string | undefined {
  const r = ref?.trim().toUpperCase();
  return r && /^PU3[DT]-[A-Z2-9]{8}$/.test(r) ? r : undefined;
}

export const foodLookupSchema = z.object({
  reference: referenceSchema,
  mobile: mobileSchema,
  email: guestContactSchema.shape.guest_email,
});
export type FoodLookup = z.infer<typeof foodLookupSchema>;
export const foodCancelSchema = foodLookupSchema.extend({
  reason: cancelReason,
});
export const myFoodCancelSchema = z.object({
  reference: referenceSchema,
  reason: cancelReason,
});
export const myFoodReferenceSchema = z.object({ reference: referenceSchema });

/** Guest delivery address as typed (the database repeats every check). */
export const deliveryAddressSchema = z.object({
  address: z.string().trim().min(5, "Enter the street address or block").max(300),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a 6-digit postal code"),
  unitNumber: z.string().trim().max(30, "Unit number is too long"),
  instructions: z.string().trim().max(500, "Keep instructions under 500 characters"),
});

// ===== The database's answers =====

const modifierSchema = z.object({
  option_id: z.string().optional(),
  group: z.string().nullable().optional(),
  name: z.string(),
  price_delta_cents: z.number().int(),
});
export type OrderModifier = z.infer<typeof modifierSchema>;

const quoteLineSchema = z.object({
  menu_item_id: z.string(),
  item_name: z.string(),
  category_name: z.string(),
  unit_price_cents: z.number().int(),
  modifiers: z.array(modifierSchema),
  modifiers_total_cents: z.number().int(),
  quantity: z.number().int(),
  gst_applicable: z.boolean(),
  line_total_cents: z.number().int(),
  notes: z.string().nullable(),
});

const quoteDeliverySchema = z.object({
  delivery_address: z.string(),
  postal_code: z.string(),
  unit_number: z.string().nullable(),
  delivery_instructions: z.string().nullable(),
  saved_address_id: z.string().nullable(),
  delivery_window_id: z.string().nullable(),
  window_start: z.string().nullable(),
  window_end: z.string().nullable(),
  is_specific_time: z.boolean(),
  requested_time: z.string().nullable(),
  date_flag: z.enum(["PUBLIC_HOLIDAY", "EVE_OF_PUBLIC_HOLIDAY"]).nullable(),
  fee_breakdown: z.object({
    base_cents: z.number().int(),
    basis: z.enum(["STANDARD", "SPECIFIC_TIME"]),
    holiday_surcharge_cents: z.number().int(),
    date_flag: z.string().nullable(),
  }),
  restricted: z.boolean(),
});

export const quoteSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(false),
    reason: z.string(),
    below_minimum_items: z.unknown().optional(),
  }),
  z.object({
    ok: z.literal(true),
    order_type: z.enum(ORDER_TYPES),
    fulfilment_date: z.string(),
    fulfilment_time: z.string(),
    status: z.enum(FOOD_ORDER_STATUSES),
    review_reason: z.string().nullable(),
    payment_required_now: z.boolean(),
    total_is_final: z.boolean(),
    subtotal_cents: z.number().int(),
    delivery_fee_cents: z.number().int(),
    extra_delivery_fee_cents: z.number().int(),
    gst_rate_bp: z.number().int(),
    gst_cents: z.number().int(),
    total_cents: z.number().int(),
    items: z.array(quoteLineSchema),
    delivery: quoteDeliverySchema.nullable(),
  }),
]);
export type Quote = z.infer<typeof quoteSchema>;
export type OkQuote = Extract<Quote, { ok: true }>;

const customerOrderRaw = z.object({
  order_reference: z.string(),
  order_type: z.enum(ORDER_TYPES),
  status: z.enum(FOOD_ORDER_STATUSES),
  review_reason: z.string().nullable(),
  fulfilment_date: z.string(),
  fulfilment_time: z.string(),
  guest_name: z.string(),
  subtotal_cents: z.number().int(),
  delivery_fee_cents: z.number().int(),
  extra_delivery_fee_cents: z.number().int(),
  gst_rate_bp: z.number().int(),
  gst_cents: z.number().int(),
  total_cents: z.number().int(),
  total_is_final: z.boolean(),
  payment_status: z.enum(PAYMENT_STATUSES),
  payment_due: z.boolean(),
  customer_notes: z.string().nullable(),
  created_at: z.string(),
  cancelled_at: z.string().nullable(),
  cancellation_financial_outcome: z.enum(FOOD_CANCELLATION_OUTCOMES).nullable(),
  delivery: z
    .object({
      delivery_address: z.string(),
      postal_code: z.string(),
      unit_number: z.string().nullable(),
      delivery_instructions: z.string().nullable(),
      window_start: z.string().nullable(),
      window_end: z.string().nullable(),
      is_specific_time: z.boolean(),
      requested_time: z.string().nullable(),
      specific_time_status: z.enum(REVIEW_STATUSES),
      restricted_status: z.enum(REVIEW_STATUSES),
    })
    .nullable(),
  items: z.array(
    z.object({
      item_name: z.string(),
      category_name: z.string(),
      quantity: z.number().int(),
      unit_price_cents: z.number().int(),
      modifiers: z.array(modifierSchema),
      line_total_cents: z.number().int(),
      notes: z.string().nullable(),
    }),
  ),
});

export type CustomerFoodOrder = {
  reference: string;
  type: OrderType;
  status: FoodOrderStatus;
  reviewReason: string | null;
  date: string;
  time: string;
  name: string;
  subtotalCents: number;
  deliveryFeeCents: number;
  extraDeliveryFeeCents: number;
  gstRateBp: number;
  gstCents: number;
  totalCents: number;
  totalIsFinal: boolean;
  paymentStatus: FoodPaymentStatus;
  paymentDue: boolean;
  customerNotes: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancellationOutcome: FoodCancellationOutcome | null;
  delivery: {
    address: string;
    postalCode: string;
    unitNumber: string | null;
    instructions: string | null;
    windowStart: string | null;
    windowEnd: string | null;
    isSpecificTime: boolean;
    requestedTime: string | null;
    specificTimeStatus: ReviewStatus;
    restrictedStatus: ReviewStatus;
  } | null;
  items: {
    name: string;
    categoryName: string;
    quantity: number;
    unitPriceCents: number;
    modifiers: OrderModifier[];
    lineTotalCents: number;
    notes: string | null;
  }[];
};

export function toCustomerFoodOrder(raw: unknown): CustomerFoodOrder {
  const o = customerOrderRaw.parse(raw);
  return {
    reference: o.order_reference,
    type: o.order_type,
    status: o.status,
    reviewReason: o.review_reason,
    date: o.fulfilment_date,
    time: o.fulfilment_time.slice(0, 5),
    name: o.guest_name,
    subtotalCents: o.subtotal_cents,
    deliveryFeeCents: o.delivery_fee_cents,
    extraDeliveryFeeCents: o.extra_delivery_fee_cents,
    gstRateBp: o.gst_rate_bp,
    gstCents: o.gst_cents,
    totalCents: o.total_cents,
    totalIsFinal: o.total_is_final,
    paymentStatus: o.payment_status,
    paymentDue: o.payment_due,
    customerNotes: o.customer_notes,
    createdAt: o.created_at,
    cancelledAt: o.cancelled_at,
    cancellationOutcome: o.cancellation_financial_outcome,
    delivery: o.delivery && {
      address: o.delivery.delivery_address,
      postalCode: o.delivery.postal_code,
      unitNumber: o.delivery.unit_number,
      instructions: o.delivery.delivery_instructions,
      windowStart: o.delivery.window_start,
      windowEnd: o.delivery.window_end,
      isSpecificTime: o.delivery.is_specific_time,
      requestedTime: o.delivery.requested_time,
      specificTimeStatus: o.delivery.specific_time_status,
      restrictedStatus: o.delivery.restricted_status,
    },
    items: o.items.map((i) => ({
      name: i.item_name,
      categoryName: i.category_name,
      quantity: i.quantity,
      unitPriceCents: i.unit_price_cents,
      modifiers: i.modifiers,
      lineTotalCents: i.line_total_cents,
      notes: i.notes,
    })),
  };
}

export const deliveryWindowsSchema = z.object({
  date: z.string(),
  date_flag: z.enum(["PUBLIC_HOLIDAY", "EVE_OF_PUBLIC_HOLIDAY"]).nullable(),
  windows: z.array(
    z.object({
      id: z.string(),
      start_time: z.string(),
      end_time: z.string(),
      available: z.boolean(),
    }),
  ),
});
export type DeliveryWindows = z.infer<typeof deliveryWindowsSchema>;

// ===== Wording =====

/** When an order is collected or delivered, in words. */
export function fulfilmentLabel(o: Pick<CustomerFoodOrder, "type" | "time" | "delivery">): string {
  if (o.type === "TAKEAWAY") return `Pickup at ${formatTime12(o.time)}`;
  if (o.delivery?.isSpecificTime && o.delivery.requestedTime) {
    return `Delivery at ${formatTime12(o.delivery.requestedTime)} (specific time)`;
  }
  return `Delivery ${formatWindow(o.delivery?.windowStart ?? o.time, o.delivery?.windowEnd ?? null)}`;
}

/** Plain words for the database's refusal codes. `time` is the chosen fulfilment time. */
export function orderReasonMessage(
  reason: string | null | undefined,
  time?: string | null,
): string {
  switch (reason) {
    case "same_day_cutoff_passed": {
      const lunch = time ? time.slice(0, 5) <= "14:00" : null;
      if (lunch === true) {
        return "Same-day orders for lunch (delivery windows up to 2:00 PM, or pickup by 2:00 PM) must be placed before 9:00 AM. Please choose a later time or another day.";
      }
      if (lunch === false) {
        return "Same-day orders for the evening (after 2:00 PM) must be placed before 2:00 PM. Please choose another day.";
      }
      return "It's too late to order for that time today. Please choose a later time or another day.";
    }
    case "time_in_past":
      return "That time has already passed today. Please choose a later time.";
    case "date_in_past":
      return "That date has passed. Please choose today or a later date.";
    case "too_far_ahead":
      return `Orders can be placed up to ${MAX_ADVANCE_DAYS} days ahead. Please choose an earlier date.`;
    case "delivery_window_unavailable":
      return "That delivery window isn't available on the day you chose (for example, 12–2 PM on Fridays). Please choose another window.";
    case "invalid_delivery_window":
      return "That delivery window is no longer offered. Please choose another.";
    case "delivery_time_required":
      return "Choose a delivery window or request a specific time.";
    case "pickup_time_required":
      return "Choose a pickup time.";
    case "invalid_pickup_time":
      return "Pickup times are every 15 minutes. Please choose one from the list.";
    case "invalid_address":
      return "Please check the delivery address: we need the street or block and a 6-digit postal code.";
    case "invalid_items":
      return "Please check your cart (1–99 of each item, up to 50 lines).";
    case "item_unavailable":
      return "Something in your cart is no longer available. Please remove it and try again.";
    case "invalid_item_options":
      return "Some choices in your cart are no longer valid. Please remove the item and add it again.";
    case "below_minimum_quantity":
      return "Some items in your cart are below their minimum order quantity. Please add more and try again.";
    case "invalid_contact":
      return "Please check your name, Singapore mobile number and email.";
    case "duplicate_request":
      return "This order was already sent. Please check your orders before trying again.";
    case "not_linked":
      return "Please finish setting up your PU3 account, or continue as a guest.";
    default:
      return "We couldn't price this order just now. Please try again.";
  }
}

export const FOOD_STATUS_LABELS: Record<FoodOrderStatus, string> = {
  DRAFT: "Draft",
  PENDING_REVIEW: "Being reviewed",
  AWAITING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  CONFIRMED: "Confirmed",
  PREPARING: "Preparing",
  READY: "Ready",
  OUT_FOR_DELIVERY: "Out for delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  PAYMENT_FAILED: "Payment failed",
};

export const FOOD_STATUS_TONES: Record<FoodOrderStatus, "good" | "warn" | "muted" | "bad"> = {
  DRAFT: "muted",
  PENDING_REVIEW: "warn",
  AWAITING_PAYMENT: "warn",
  PAID: "good",
  CONFIRMED: "good",
  PREPARING: "good",
  READY: "good",
  OUT_FOR_DELIVERY: "good",
  COMPLETED: "muted",
  CANCELLED: "bad",
  PAYMENT_FAILED: "bad",
};

export const PAYMENT_STATUS_LABELS: Record<FoodPaymentStatus, string> = {
  NOT_REQUESTED: "Not requested yet",
  AWAITING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  FAILED: "Failed",
  REFUNDED: "Refunded",
};

export const FOOD_OUTCOME_LABELS: Record<FoodCancellationOutcome, string> = {
  NOT_APPLICABLE: "Nothing was paid",
  REFUND_ELIGIBLE: "Refund eligible",
  CREDIT_NOTE_PREFERRED: "Credit note preferred",
};

/** What the database's recorded cancellation outcome means for the customer. */
export function foodOutcomeMessage(outcome: FoodCancellationOutcome): string {
  switch (outcome) {
    case "NOT_APPLICABLE":
      return "No payment had been taken, so nothing is owed either way.";
    case "REFUND_ELIGIBLE":
      return "Eligible for a monetary refund once payment processing is connected/processed.";
    case "CREDIT_NOTE_PREFERRED":
      return "PU3 will normally issue a credit note instead of a cash refund. Management may review exceptions.";
  }
}

/** Statuses a customer may try to cancel from (display only; the database decides). */
const CUSTOMER_CANCELLABLE: FoodOrderStatus[] = [
  "PENDING_REVIEW",
  "AWAITING_PAYMENT",
  "PAYMENT_FAILED",
  "PAID",
  "CONFIRMED",
];

export function canCustomerCancelFood(
  o: Pick<CustomerFoodOrder, "status" | "date" | "time">,
  now: number = Date.now(),
): boolean {
  return (
    CUSTOMER_CANCELLABLE.includes(o.status) &&
    Date.parse(`${o.date}T${o.time.slice(0, 5)}:00+08:00`) > now
  );
}

/** The reviews still open on an order (both can apply at once). */
export function pendingReviews(o: Pick<CustomerFoodOrder, "status" | "delivery">) {
  const open = o.status === "PENDING_REVIEW";
  return {
    specificTime: open && o.delivery?.specificTimeStatus === "PENDING",
    restricted: open && o.delivery?.restrictedStatus === "PENDING",
  };
}

/** Why a closed order was closed by a review, if it was. */
export function rejectedReview(o: Pick<CustomerFoodOrder, "status" | "delivery">) {
  if (o.status !== "CANCELLED") return null;
  if (o.delivery?.restrictedStatus === "REJECTED") return "restricted" as const;
  if (o.delivery?.specificTimeStatus === "REJECTED") return "specificTime" as const;
  return null;
}

/** Holiday wording for a quote's date flag. */
export function dateFlagLabel(flag: string | null | undefined): string | null {
  if (flag === "PUBLIC_HOLIDAY") return "Public holiday rate";
  if (flag === "EVE_OF_PUBLIC_HOLIDAY") return "Eve of public holiday rate";
  return null;
}

// ===== GST-inclusive display =====
// The database stores menu prices and fees before GST and adds GST itself. Customers are
// shown GST-inclusive amounts first; these helpers only add the database's own rate for
// display and never decide what is taxable or what the order costs.

/** An amount before GST plus GST at `rateBp`, rounded to the cent the way the database rounds. */
export function withGst(cents: number, rateBp: number): number {
  const gst = Math.sign(cents) * Math.round((Math.abs(cents) * rateBp) / 10000);
  return cents + gst;
}

/**
 * Splits a database total into GST-inclusive rows that add up to it exactly. Delivery fees and
 * PU3's extra charges always carry GST in the database; the items row is what remains of the
 * database's total, so it reflects the database's own GST flags and rounding.
 */
export function inclGstRows(p: {
  totalCents: number;
  deliveryFeeCents: number;
  extraDeliveryFeeCents: number;
  gstRateBp: number;
}) {
  const deliveryFee = withGst(p.deliveryFeeCents, p.gstRateBp);
  const extraDeliveryFee = withGst(p.extraDeliveryFeeCents, p.gstRateBp);
  return { items: p.totalCents - deliveryFee - extraDeliveryFee, deliveryFee, extraDeliveryFee };
}

/**
 * A read-only quote used only to learn the database's current GST rate for the menu (the menu
 * itself doesn't carry it): takeaway a week ahead at noon, with the first available item and
 * the fewest modifiers each group requires. Nothing is created. Empty when the menu has no item
 * that can be quoted that way.
 */
export function gstRateProbeOrders(menu: MenuCategory[], todaySg: string, limit = 3): OrderInput[] {
  const date = new Date(`${todaySg}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 7);
  const fulfilment_date = date.toISOString().slice(0, 10);
  const out: OrderInput[] = [];
  for (const item of menu.flatMap((c) => c.items)) {
    if (out.length >= limit) break;
    if (!item.is_available) continue;
    // Quoted at the item's own minimum, so an item sold only in larger numbers is still priced.
    const quantity = Math.max(1, item.minimum_quantity);
    if (quantity > 99) continue;
    const groups = item.option_groups;
    if (groups.some((g) => g.options.length < g.min_select)) continue;
    out.push({
      order_type: "TAKEAWAY",
      fulfilment_date,
      pickup_time: "12:00",
      items: [
        {
          menu_item_id: item.id,
          quantity,
          option_ids: groups.flatMap((g) => g.options.slice(0, g.min_select).map((o) => o.id)),
        },
      ],
    } as OrderInput);
  }
  return out;
}

export function gstPercent(bp: number): string {
  return `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 2)}%`;
}
