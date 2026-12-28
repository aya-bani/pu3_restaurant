/**
 * How a customer proves an order is theirs: their signed-in account, or (for a guest) the
 * mobile and email used to order. Kept only in memory, never in the URL or storage.
 */
export type FoodAccess = { kind: "mine" } | { kind: "guest"; mobile: string; email: string };

export const foodOrderKey = (reference: string) => ["food-order", reference] as const;
export const MY_FOOD_ORDERS_KEY = ["my-food-orders"] as const;
