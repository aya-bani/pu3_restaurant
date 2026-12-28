import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN_SECTIONS } from "@/lib/permissions";
import {
  adminForCustomerPath,
  customerPageForAdminPath,
  isStaffDevice,
  rememberStaffDevice,
} from "@/lib/staff-links";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const { StaffBar } = await import("@/components/staff-bar");

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/reserve");
});

describe("customer page ↔ staff section", () => {
  it.each([
    ["/", "/admin"],
    ["/reserve", "/admin/reservations"],
    ["/reservation", "/admin/reservations"],
    ["/order-food", "/admin/orders"],
    ["/food-order", "/admin/orders"],
    ["/order", "/admin/tingkat"],
    ["/confirmation/abc", "/admin/tingkat"],
    ["/mini-buffet/order", "/admin/mini-buffet"],
    ["/catering/request", "/admin/catering"],
    ["/account", "/admin"],
  ])("%s opens %s", (path, to) => {
    expect(adminForCustomerPath(path).to).toBe(to);
    expect(ADMIN_SECTIONS.some((s) => s.to === to)).toBe(true);
  });

  it.each([
    ["/admin", "/"],
    ["/admin/reservations/some-id", "/reserve"],
    ["/admin/orders", "/order-food"],
    ["/admin/catering/some-id", "/catering"],
    ["/admin/tingkat", "/ramadan-tingkat"],
    ["/admin/audit", "/"],
  ])("%s shows customers' %s", (path, to) => {
    expect(customerPageForAdminPath(path)).toBe(to);
  });
});

describe("staff bar on the customer site", () => {
  it("is never shown to a signed-in customer", () => {
    render(<StaffBar session="signed-in" />);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("takes signed-in staff to the matching section", () => {
    rememberStaffDevice(true);
    render(<StaffBar session="signed-in" />);
    expect(screen.getByRole("link", { name: "Open Reservations" })).toHaveAttribute(
      "href",
      "/admin/reservations",
    );
  });

  it("forgets the device once signed out, so the next person doesn't see it", () => {
    rememberStaffDevice(true);
    render(<StaffBar session="signed-out" />);
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(isStaffDevice()).toBe(false);
  });

  it("waits while the session is still being checked", () => {
    rememberStaffDevice(true);
    render(<StaffBar session="checking" />);
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(isStaffDevice()).toBe(true);
  });
});
