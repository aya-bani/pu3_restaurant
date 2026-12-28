import type { CustomerCateringOrder } from "@/lib/catering";

// Hands a catering request to its own page (/catering/request?ref=…): one just submitted, or
// one a guest just found with their details. Kept only in memory, like contact details: a
// reload starts again from the reference alone, which shows nothing private.

export type CateringAccess = { kind: "mine" } | { kind: "guest"; mobile: string; email: string };

export type RememberedCateringOrder = {
  order: CustomerCateringOrder;
  access: CateringAccess;
  justCreated: boolean;
};

const remembered = new Map<string, RememberedCateringOrder>();

export function rememberCateringOrder(o: RememberedCateringOrder) {
  remembered.set(o.order.reference, o);
}

export function rememberedCateringOrder(
  reference: string | undefined,
): RememberedCateringOrder | undefined {
  return reference ? remembered.get(reference) : undefined;
}
