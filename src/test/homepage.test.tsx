import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ state: "signed-out" }));

vi.mock("@/components/use-session-state", () => ({ useSessionState: () => session.state }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  Link: ({
    to,
    hash,
    children,
    search: _s,
    activeOptions: _a,
    ...rest
  }: {
    to: string;
    hash?: string;
    children: ReactNode;
    search?: unknown;
    activeOptions?: unknown;
  }) => (
    <a href={hash ? `${to}#${hash}` : to} {...rest}>
      {children}
    </a>
  ),
}));

const { Route: Home } = await import("@/routes/index");
const { Route: Tingkat } = await import("@/routes/ramadan-tingkat");
const { SiteHeader } = await import("@/components/site-chrome");
const Page = (r: { options: unknown }) => (r.options as { component: () => ReactNode }).component;

const hrefs = (root: HTMLElement) =>
  new Set([...root.querySelectorAll("a")].map((a) => a.getAttribute("href")));
const DEST = ["/", "/reserve", "/#delivery", "/catering", "/mini-buffet", "/ramadan-tingkat"];
const MANAGE = ["/reservation", "/food-order", "/catering/request"];

beforeEach(() => {
  session.state = "signed-out";
});

describe("public homepage", () => {
  const view = () => {
    const H = Page(Home);
    return render(<H />);
  };

  it("renders the PU3 homepage with the five services", () => {
    view();
    expect(screen.getByRole("heading", { level: 1, name: "PU3 Restaurant" })).toBeInTheDocument();
    const cards = within(screen.getByRole("region", { name: "How can we help?" }));
    for (const t of [
      "Reservations",
      "Delivery & Takeaway",
      "Catering",
      "Mini Buffet",
      "Ramadan Tingkat",
    ])
      expect(cards.getByRole("heading", { name: t })).toBeInTheDocument();
  });

  it("points each CTA at its existing route", () => {
    view();
    const cards = within(screen.getByRole("region", { name: "How can we help?" }));
    const to = (name: RegExp) => cards.getByRole("link", { name }).getAttribute("href");
    expect(to(/Reservations/)).toBe("/reserve");
    expect(to(/Catering/)).toBe("/catering");
    expect(to(/Mini Buffet/)).toBe("/mini-buffet");
    expect(to(/Ramadan Tingkat/)).toBe("/ramadan-tingkat");
    expect(screen.getByRole("link", { name: "Reserve a Table" })).toHaveAttribute(
      "href",
      "/reserve",
    );
  });

  it("gates Delivery & Takeaway as coming soon, with no link to the order form", () => {
    view();
    const cards = within(screen.getByRole("region", { name: "How can we help?" }));
    expect(cards.queryByRole("link", { name: /Delivery & Takeaway/ })).toBeNull();
    expect(cards.getByText("Online ordering coming soon")).toBeInTheDocument();
    expect(cards.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute(
      "href",
      "https://wa.me/6592720034",
    );
    expect(screen.queryByRole("link", { name: /Order Delivery/ })).toBeNull();
    expect(hrefs(document.body).has("/order-food")).toBe(false);
    expect(
      screen.getByText(/Delivery & Takeaway: online ordering coming soon/),
    ).toBeInTheDocument();
  });

  it("offers the manage-existing lookups on the page and in the footer", () => {
    view();
    const section = screen.getByRole("region", { name: "Manage an existing booking or order" });
    expect([...hrefs(section)].sort()).toEqual([...MANAGE].sort());
    const footerManage = screen.getByRole("navigation", {
      name: "Manage an existing booking or order",
    });
    expect([...hrefs(footerManage)].sort()).toEqual([...MANAGE].sort());
  });

  it("shows Catering in the hero, header and footer, and the address", () => {
    view();
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Catering" })).toHaveAttribute(
      "href",
      "/catering",
    );
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "Catering" })).toHaveAttribute(
      "href",
      "/catering",
    );
    expect(screen.getAllByText(/111 Somerset Road, #02-20/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/9272 0034/).length).toBeGreaterThan(0);
  });

  it("footer lists every destination and the account link", () => {
    view();
    const set = hrefs(screen.getByRole("contentinfo"));
    for (const d of [...DEST, "/sign-in"]) expect(set.has(d)).toBe(true);
  });
});

describe("header", () => {
  it("desktop nav has the key destinations and Sign In when signed out", () => {
    render(<SiteHeader />);
    const set = hrefs(screen.getByRole("navigation", { name: "Main" }));
    for (const d of DEST) expect(set.has(d)).toBe(true);
    expect(set.has("/order-food")).toBe(false);
    expect(
      screen.getByRole("link", { name: "Delivery & Takeaway — Coming Soon" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Sign In" })[0]).toHaveAttribute("href", "/sign-in");
  });

  it("shows My Account when signed in", () => {
    session.state = "signed-in";
    render(<SiteHeader />);
    expect(screen.getAllByRole("link", { name: "My Account" })[0]).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.queryByRole("link", { name: "Sign In" })).not.toBeInTheDocument();
  });

  it("mobile menu exposes the same destinations", () => {
    render(<SiteHeader />);
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const set = hrefs(screen.getByRole("navigation", { name: "Mobile" }));
    for (const d of [...DEST, "/sign-in"]) expect(set.has(d)).toBe(true);
  });

  it("keeps a page's own header action", () => {
    render(<SiteHeader action={<button>Sign out</button>} />);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});

describe("other pages", () => {
  it("Mini Buffet stays Coming Soon on the public site while the live switch is off", async () => {
    const site = await import("@/lib/public-site");
    expect(site.MINI_BUFFET_ORDERING_LIVE).toBe(false);
    const H = Page(Home);
    render(<H />);
    const cards = within(screen.getByRole("region", { name: "How can we help?" }));
    expect(cards.getByText(/Online ordering is coming soon/)).toBeInTheDocument();
  });

  it("Ramadan Tingkat keeps its page and order link", () => {
    const T = Page(Tingkat);
    render(<T />);
    expect(screen.getByRole("heading", { level: 1, name: /Ramadan Tingkat/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Order your tingkat" })).toHaveAttribute(
      "href",
      "/order",
    );
  });

  it("admin shell does not use the public header", async () => {
    const src = (await import("node:fs")).readFileSync(
      "src/components/admin/admin-shell.tsx",
      "utf8",
    );
    expect(src).not.toContain("site-chrome");
  });
});
