// The bridge between the customer site and the Operations System: which staff section looks
// after a customer page, and which customer page a staff section is about. Shortcuts only:
// every admin page still checks access on the server.
import type { AdminSection } from "./permissions";

export type CustomerPage =
  "/" | "/reserve" | "/order-food" | "/catering" | "/mini-buffet" | "/ramadan-tingkat";

const TO_ADMIN: readonly [prefix: string, to: AdminSection["to"], label: string][] = [
  ["/reserve", "/admin/reservations", "Open Reservations"],
  ["/reservation", "/admin/reservations", "Open Reservations"],
  ["/order-food", "/admin/orders", "Open Delivery & Takeaway"],
  ["/food-order", "/admin/orders", "Open Delivery & Takeaway"],
  ["/mini-buffet", "/admin/mini-buffet", "Open Mini Buffet"],
  ["/catering", "/admin/catering", "Open Catering"],
  ["/ramadan-tingkat", "/admin/tingkat", "Open Tingkat"],
  ["/order", "/admin/tingkat", "Open Tingkat"],
  ["/change-request", "/admin/tingkat", "Open Tingkat"],
  ["/confirmation", "/admin/tingkat", "Open Tingkat"],
];

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The staff section behind a customer page; Operations Home when none is closer. */
export function adminForCustomerPath(path: string): { to: AdminSection["to"]; label: string } {
  const hit = TO_ADMIN.find(([prefix]) => under(path, prefix));
  return hit ? { to: hit[1], label: hit[2] } : { to: "/admin", label: "Open Operations Home" };
}

const TO_CUSTOMER: readonly [prefix: string, to: CustomerPage][] = [
  ["/admin/reservations", "/reserve"],
  ["/admin/orders", "/order-food"],
  ["/admin/menu", "/order-food"],
  ["/admin/mini-buffet", "/mini-buffet"],
  ["/admin/catering", "/catering"],
  ["/admin/tingkat", "/ramadan-tingkat"],
];

/** The customer page a staff section is about; the homepage when there isn't one. */
export function customerPageForAdminPath(path: string): CustomerPage {
  return TO_CUSTOMER.find(([prefix]) => under(path, prefix))?.[1] ?? "/";
}

// Remembers, on this browser only, that the signed-in person has staff access, so the customer
// site can offer the way back to the dashboard without asking the server on every page. It
// grants nothing, and is forgotten on sign-out.
const KEY = "pu3:staff-device";

export function rememberStaffDevice(isStaff: boolean) {
  try {
    if (isStaff) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable: the shortcut just isn't shown.
  }
}

export function isStaffDevice(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
