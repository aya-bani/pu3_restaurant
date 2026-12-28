import { describe, expect, it } from "vitest";

import {
  addPackage,
  COMPLIMENTARY_LINE,
  miniOrderInputSchema,
  miniReasonMessage,
  miniReferenceFromUrl,
  paxProblem,
  removePackage,
  type MiniPackage,
} from "@/lib/mini-buffet";
import { rememberMiniBuffetAfterSignIn, takeAfterSignIn } from "@/lib/after-sign-in";
import {
  dollarsToCents,
  miniActions,
  NEXT_STATUS,
  miniTimelineText,
} from "@/lib/staff-mini-buffet";

const pkg: MiniPackage = {
  id: "1",
  code: "MINI_BUFFET_NASI_AMBENG",
  name: "Nasi Ambeng",
  min_pax: 15,
  pax_step: 5,
  max_pax: null,
  base_15_pax_cents: 30000,
  add_5_pax_cents: 10000,
  included_items: ["Nasi Putih"],
  gst_rate_bp: 900,
};

describe("Mini Buffet package choices", () => {
  it("blocks below the minimum and off-step pax (guidance; the database decides)", () => {
    expect(paxProblem(pkg, 10)).toMatch(/at least 15/);
    expect(paxProblem(pkg, 17)).toMatch(/steps of 5/);
    expect(paxProblem(pkg, 15)).toBeNull();
    expect(paxProblem(pkg, 40)).toBeNull();
  });

  it("never adds the same package twice", () => {
    const once = addPackage([], pkg);
    expect(addPackage(once, pkg)).toEqual(once);
    expect(once).toEqual([{ code: pkg.code, pax: 15 }]);
    expect(removePackage(once, pkg.code)).toEqual([]);
  });

  it("sends only choices: no prices", () => {
    const parsed = miniOrderInputSchema.parse({
      packages: [{ package_code: pkg.code, pax: 20 }],
      delivery_date: "2030-01-02",
      delivery_window_id: "11111111-1111-4111-8111-111111111111",
      delivery_address: "8 Ben Tan Road",
      postal_code: "123456",
      total_cents: 1,
    });
    expect(JSON.stringify(parsed)).not.toMatch(/cents/);
  });

  it("states the complimentary item once, as a single line", () => {
    expect(COMPLIMENTARY_LINE).toBe("Complimentary: Hot Teh Tarik 3L × 1");
  });
});

describe("Mini Buffet wording", () => {
  it("turns refusal codes into friendly text, never raw codes", () => {
    for (const r of [
      "below_min_pax",
      "invalid_pax_step",
      "duplicate_package",
      "lead_time_too_short",
      "delivery_only",
      "invalid_delivery_window",
      "invalid_address",
      "something_new",
    ]) {
      const m = miniReasonMessage(r, { minLeadDays: 1 });
      expect(m).not.toMatch(/_/);
      expect(m.length).toBeGreaterThan(10);
    }
    expect(miniReasonMessage("lead_time_too_short", { minLeadDays: 1 })).toMatch(/1 day/);
  });

  it("accepts only a PU3M reference from the address bar", () => {
    expect(miniReferenceFromUrl("pu3m-abcd2345")).toBe("PU3M-ABCD2345");
    expect(miniReferenceFromUrl("PU3D-ABCD2345")).toBeUndefined();
    expect(miniReferenceFromUrl("PU3M-ABCD234")).toBeUndefined();
  });

  it("keeps only a validated reference across sign-in", () => {
    const store = new Map<string, string>();
    Object.defineProperty(window, "sessionStorage", {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
      configurable: true,
    });
    rememberMiniBuffetAfterSignIn("PU3M-ABCD2345");
    expect(takeAfterSignIn()).toEqual({
      to: "/mini-buffet/order",
      search: { ref: "PU3M-ABCD2345" },
    });
    rememberMiniBuffetAfterSignIn("PU3M-ABCD2345&mobile=91234567");
    expect(takeAfterSignIn()).toEqual({ to: "/account" });
  });
});

describe("Mini Buffet staff helpers", () => {
  it("offers only controls the database allows", () => {
    expect(miniActions({ status: "CONFIRMED" }, false)).toEqual([]);
    expect(miniActions({ status: "AWAITING_PAYMENT" }, true)).toEqual([
      "edit",
      "reconcile",
      "status",
      "cancel",
    ]);
    expect(miniActions({ status: "CANCELLED" }, true)).toEqual([]);
    expect(miniActions({ status: "COMPLETED" }, true)).toEqual(["reconcile"]);
    expect(NEXT_STATUS["CONFIRMED"]?.map((s) => s.to)).toEqual(["PREPARING"]);
    expect(NEXT_STATUS["PAID"]).toBeUndefined();
  });

  it("parses dollars and words audit entries", () => {
    expect(dollarsToCents("392.40")).toBe(39240);
    expect(dollarsToCents("$0")).toBe(0);
    expect(dollarsToCents("abc")).toBeNull();
    expect(miniTimelineText("mini_buffet_orders.payment_reconciled", {}).text).toBe(
      "Paid total reconciled",
    );
  });
});
