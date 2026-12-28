import type { MiniOrder } from "@/lib/mini-buffet";

// How a customer proves a Mini Buffet order is theirs: their signed-in account, or (for a guest)
// the mobile and email used to order. Kept only in memory, never in the URL or storage, so a
// reload starts again from the reference alone, which shows nothing private.
export type MiniAccess = { kind: "mine" } | { kind: "guest"; mobile: string; email: string };

export const miniOrderKey = (reference: string) => ["mini-buffet-order", reference] as const;
export const MY_MINI_ORDERS_KEY = ["my-mini-buffet-orders"] as const;

export type RememberedMiniOrder = { order: MiniOrder; access: MiniAccess; justCreated: boolean };

const remembered = new Map<string, RememberedMiniOrder>();

export function rememberMiniOrder(o: RememberedMiniOrder) {
  remembered.set(o.order.order_reference, o);
}

export function rememberedMiniOrder(
  reference: string | undefined,
): RememberedMiniOrder | undefined {
  return reference ? remembered.get(reference) : undefined;
}
