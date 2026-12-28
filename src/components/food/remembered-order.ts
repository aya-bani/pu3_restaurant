import type { CustomerFoodOrder } from "@/lib/food-orders";
import type { FoodAccess } from "./access";
import type { FoodIdentity } from "./food-identity";

// Hands a food order to its own page (/food-order?ref=…): one just placed, or one a guest just
// found with their details. Kept only in memory, like contact details: a reload starts again
// from the reference alone, which shows nothing private.

export type RememberedFoodOrder = {
  order: CustomerFoodOrder;
  access: FoodAccess;
  justCreated: boolean;
};

const remembered = new Map<string, RememberedFoodOrder>();

// A guest's contact details, kept for "Start another order" in the same visit. Memory only:
// never in storage or the address bar, and gone on reload.
let guestIdentity: Extract<FoodIdentity, { kind: "guest" }> | null = null;

export function rememberGuestIdentity(identity: FoodIdentity | null) {
  guestIdentity = identity?.kind === "guest" ? identity : null;
}

export function rememberedGuestIdentity(): FoodIdentity | null {
  return guestIdentity;
}

export function rememberFoodOrder(o: RememberedFoodOrder) {
  remembered.set(o.order.reference, o);
}

export function rememberedFoodOrder(
  reference: string | undefined,
): RememberedFoodOrder | undefined {
  return reference ? remembered.get(reference) : undefined;
}
