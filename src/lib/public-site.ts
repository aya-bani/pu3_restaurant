// Public-site switches. Delivery & Takeaway ordering stays reachable at /order-food (for
// testing and existing orders), but isn't advertised as live until online payment exists:
// an order can't move past "awaiting payment" without it. Set to true when HitPay launches.
export const DELIVERY_ORDERING_LIVE = false;

// Mini Buffet's builder and order pages exist at /mini-buffet for internal and direct testing,
// but ordering isn't advertised as live until online payment exists. Flip to true with HitPay.
export const MINI_BUFFET_ORDERING_LIVE = false;

export const MINI_BUFFET_BLURB = MINI_BUFFET_ORDERING_LIVE
  ? "Group buffet packages for smaller gatherings, delivered to you."
  : "Group buffet packages for smaller gatherings. Online ordering is coming soon.";

export const DELIVERY_COMING_SOON = "Online ordering coming soon";

export type NavItem = {
  to:
    | "/"
    | "/reserve"
    | "/order-food"
    | "/catering"
    | "/mini-buffet"
    | "/ramadan-tingkat"
    | "/account"
    | "/sign-in";
  label: string;
  hash?: string;
};

/**
 * The public destinations, in the order shown in the header, drawer and footer. While online
 * ordering isn't live, Delivery & Takeaway points at the homepage note, not the order form.
 */
export const PUBLIC_NAV: readonly NavItem[] = [
  { to: "/", label: "Home" },
  { to: "/reserve", label: "Reserve" },
  DELIVERY_ORDERING_LIVE
    ? { to: "/order-food", label: "Delivery & Takeaway" }
    : { to: "/", hash: "delivery", label: "Delivery & Takeaway — Coming Soon" },
  { to: "/catering", label: "Catering" },
  { to: "/mini-buffet", label: "Mini Buffet" },
  { to: "/ramadan-tingkat", label: "Ramadan Tingkat" },
];

/** Find an existing booking or order (the lookups stay open while ordering is gated). */
export const MANAGE_LINKS = [
  { to: "/reservation", label: "Find a reservation" },
  { to: "/food-order", label: "Find a delivery / takeaway order" },
  { to: "/catering/request", label: "Find a catering request" },
] as const;
