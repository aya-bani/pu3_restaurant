import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomerFoodOrder } from "@/lib/food-orders";

// /food-order?ref=…: the reference alone shows nothing private; the signed-in owner sees the
// order without retyping contact details; a just-placed order shows from memory.
const h = vi.hoisted(() => ({
  ref: undefined as string | undefined,
  session: "signed-out",
  mine: vi.fn(),
  lookup: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => ({ ref: h.ref }) }),
  useNavigate: () => vi.fn(),
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/use-session-state", () => ({ useSessionState: () => h.session }));
vi.mock("@/integrations/lovable", () => ({ lovable: { auth: { signInWithOAuth: vi.fn() } } }));
vi.mock("@/lib/food-orders.functions", () => ({
  getMyFoodOrder: h.mine,
  lookupGuestFoodOrder: h.lookup,
}));
vi.mock("@/components/food/food-order-details", () => ({
  FoodOrderDetails: ({
    initial,
    access,
  }: {
    initial: CustomerFoodOrder;
    access: { kind: string };
  }) => (
    <div data-testid="order-details">
      {initial.reference} · {access.kind}
    </div>
  ),
}));

const { Route } = await import("@/routes/food-order");
const { rememberFoodOrder } = await import("@/components/food/remembered-order");
const Page = (Route as unknown as { options: { component: () => ReactNode } }).options.component;
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
const REF = "PU3D-ABCD2345";
const order = { reference: REF } as CustomerFoodOrder;

beforeEach(() => {
  vi.clearAllMocks();
  h.ref = REF;
  h.session = "signed-out";
});

describe("/food-order?ref=", () => {
  it("shows nothing private from the reference alone and asks a guest for mobile and email", () => {
    show();
    expect(screen.queryByTestId("order-details")).toBeNull();
    expect(screen.getByLabelText("Mobile number")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(h.mine).not.toHaveBeenCalled();
    expect(h.lookup).not.toHaveBeenCalled();
  });

  it("shows the signed-in owner's order without retyping contact details", async () => {
    h.session = "signed-in";
    h.mine.mockResolvedValue({ order });
    show();
    expect(await screen.findByTestId("order-details")).toHaveTextContent(`${REF} · mine`);
    expect(h.mine).toHaveBeenCalledWith({ data: { reference: REF } });
  });

  it("falls back to the lookup form when the signed-in customer doesn't own it", async () => {
    h.session = "signed-in";
    h.mine.mockResolvedValue({ order: null });
    show();
    await waitFor(() => expect(screen.getByLabelText("Mobile number")).toBeInTheDocument());
    expect(screen.queryByTestId("order-details")).toBeNull();
  });

  it("shows a just-placed order from memory, with a way to start another", () => {
    h.ref = "PU3T-ZZZZ2345";
    rememberFoodOrder({
      order: { reference: "PU3T-ZZZZ2345" } as CustomerFoodOrder,
      access: { kind: "guest", mobile: "91234567", email: "a@example.com" },
      justCreated: true,
    });
    show();
    expect(screen.getByTestId("order-details")).toHaveTextContent("PU3T-ZZZZ2345 · guest");
    expect(screen.getByRole("link", { name: "Start another order" })).toHaveAttribute(
      "href",
      "/order-food",
    );
    expect(h.mine).not.toHaveBeenCalled();
  });

  it("ignores a malformed reference", () => {
    h.ref = "PU3D-<script>";
    show();
    expect(screen.getByLabelText("Order reference")).toHaveValue("");
  });
});
