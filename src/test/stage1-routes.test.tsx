import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders: the existing Tingkat URLs must keep resolving to
// the same pages, and the Stage 1 pages must sit behind the right sign-in layout.
const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
const leaf = (path: string) => router.matchRoutes(path).at(-1)?.routeId;
const chain = (path: string) => router.matchRoutes(path).map((m) => m.routeId);

describe("existing Tingkat routes are unchanged", () => {
  it.each([
    ["/", "/"],
    ["/order", "/order"],
    ["/confirmation/2b1e4c64-3f0c-4f43-9c7e-6f1d8f0a1b2c", "/confirmation/$token"],
    ["/change-request", "/change-request"],
    ["/auth", "/auth"],
  ])("%s still opens %s", (path, routeId) => {
    expect(leaf(path)).toBe(routeId);
  });

  it("keeps /admin (now Operations Home) behind the staff sign-in", () => {
    expect(chain("/admin")).toEqual([
      rootRouteId,
      "/_authenticated",
      "/_authenticated/admin",
      "/_authenticated/admin/",
    ]);
  });
});

describe("Stage 1 routes", () => {
  it("serves customer sign-in at /sign-in, outside any signed-in layout", () => {
    expect(chain("/sign-in")).toEqual([rootRouteId, "/sign-in"]);
  });

  it("puts /account behind the customer layout, not the staff one", () => {
    expect(chain("/account")).toEqual([rootRouteId, "/_customer", "/_customer/account"]);
  });

  it.each([
    ["/admin/customers", "/_authenticated/admin/customers/"],
    [
      "/admin/customers/2b1e4c64-3f0c-4f43-9c7e-6f1d8f0a1b2c",
      "/_authenticated/admin/customers/$customerId",
    ],
    ["/admin/staff", "/_authenticated/admin/staff"],
    ["/admin/audit", "/_authenticated/admin/audit"],
  ])("puts %s inside the admin shell", (path, routeId) => {
    const ids = chain(path);
    expect(ids).toContain("/_authenticated");
    expect(ids).toContain("/_authenticated/admin");
    expect(ids.at(-1)).toBe(routeId);
  });
});

describe("Stage 2B reservation routes", () => {
  it.each([
    ["/reserve", "/reserve"],
    ["/reservation", "/reservation"],
  ])("serves %s publicly, outside any signed-in layout", (path, routeId) => {
    expect(chain(path)).toEqual([rootRouteId, routeId]);
  });

  it.each([
    ["/admin/reservations", "/_authenticated/admin/reservations/"],
    [
      "/admin/reservations/2b1e4c64-3f0c-4f43-9c7e-6f1d8f0a1b2c",
      "/_authenticated/admin/reservations/$reservationId",
    ],
  ])("puts %s inside the admin shell", (path, routeId) => {
    const ids = chain(path);
    expect(ids).toContain("/_authenticated");
    expect(ids).toContain("/_authenticated/admin");
    expect(ids.at(-1)).toBe(routeId);
  });
});

describe("Operations Home restructure", () => {
  it("/admin still opens, now as Operations Home inside the admin shell", () => {
    expect(chain("/admin")).toEqual([
      rootRouteId,
      "/_authenticated",
      "/_authenticated/admin",
      "/_authenticated/admin/",
    ]);
  });

  it("serves the Tingkat dashboard at /admin/tingkat, behind the staff sign-in", () => {
    expect(chain("/admin/tingkat")).toEqual([
      rootRouteId,
      "/_authenticated",
      "/_authenticated/admin",
      "/_authenticated/admin/tingkat",
    ]);
  });
});
