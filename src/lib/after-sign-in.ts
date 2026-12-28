// Where a customer goes after Google sign-in. Google always returns to /sign-in (the address
// Lovable already allows); a page that sends someone to sign in can ask to be returned to.
// Only known pages are accepted, so this can never become an open redirect.

const KEY = "pu3:after-sign-in";
const ALLOWED = ["/reserve", "/order-food", "/catering", "/mini-buffet"] as const;
const RESERVATION = /^\/reservation\?ref=(PU3R-[A-Z0-9]{1,15})$/;
const CATERING = /^\/catering\/request\?ref=(PU3C-[A-Z0-9]{1,15})$/;
const MINI = /^\/mini-buffet\/order\?ref=(PU3M-[A-Z2-9]{8})$/;
const FOOD = /^\/food-order\?ref=(PU3[DT]-[A-Z2-9]{8})$/;

export type AfterSignInTarget =
  | { to: (typeof ALLOWED)[number] | "/account" }
  | { to: "/reservation"; search: { ref: string } }
  | { to: "/catering/request"; search: { ref: string } }
  | { to: "/food-order"; search: { ref: string } }
  | { to: "/mini-buffet/order"; search: { ref: string } };

function save(value: string) {
  try {
    window.sessionStorage.setItem(KEY, value);
  } catch {
    // Private mode without storage: the customer simply lands on /account.
  }
}

export function rememberAfterSignIn(path: (typeof ALLOWED)[number]) {
  save(path);
}

/** Return to one booking's page after sign-in (only its reference is kept, never contact details). */
export function rememberReservationAfterSignIn(reference: string) {
  const path = `/reservation?ref=${reference.trim().toUpperCase()}`;
  if (RESERVATION.test(path)) save(path);
}

/** Return to one catering request after sign-in (only its reference is kept). */
export function rememberCateringAfterSignIn(reference: string) {
  const path = `/catering/request?ref=${reference.trim().toUpperCase()}`;
  if (CATERING.test(path)) save(path);
}

/** Return to one food order's page after sign-in (only its reference is kept). */
export function rememberFoodOrderAfterSignIn(reference: string) {
  const path = `/food-order?ref=${reference.trim().toUpperCase()}`;
  if (FOOD.test(path)) save(path);
}

/** Return to one Mini Buffet order's page after sign-in (only its reference is kept). */
export function rememberMiniBuffetAfterSignIn(reference: string) {
  const path = `/mini-buffet/order?ref=${reference.trim().toUpperCase()}`;
  if (MINI.test(path)) save(path);
}

/** Reads and clears the saved destination; /account when there is none. */
export function takeAfterSignIn(): AfterSignInTarget {
  try {
    const saved = window.sessionStorage.getItem(KEY) ?? "";
    window.sessionStorage.removeItem(KEY);
    const reservation = RESERVATION.exec(saved);
    if (reservation) return { to: "/reservation", search: { ref: reservation[1]! } };
    const catering = CATERING.exec(saved);
    if (catering) return { to: "/catering/request", search: { ref: catering[1]! } };
    const food = FOOD.exec(saved);
    if (food) return { to: "/food-order", search: { ref: food[1]! } };
    const mini = MINI.exec(saved);
    if (mini) return { to: "/mini-buffet/order", search: { ref: mini[1]! } };
    return (ALLOWED as readonly string[]).includes(saved)
      ? { to: saved as (typeof ALLOWED)[number] }
      : { to: "/account" };
  } catch {
    return { to: "/account" };
  }
}
