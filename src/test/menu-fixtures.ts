import type { AdminItem } from "@/lib/menu-admin";

export const CAT = "11111111-1111-4111-8111-111111111111";
export const ITEM = "22222222-2222-4222-8222-222222222222";

export const adminItem = (over: Partial<AdminItem> = {}): AdminItem => ({
  id: ITEM,
  categoryId: CAT,
  name: "Nasi Lemak",
  description: null,
  basePriceCents: 1200,
  gstApplicable: true,
  isActive: true,
  isAvailable: true,
  minimumQuantity: 1,
  displayOrder: 10,
  groups: [],
  orderedCount: 0,
  ...over,
});
