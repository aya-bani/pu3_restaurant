import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// WhatsApp and phone links are plain external anchors: WhatsApp opens a new top-level page
// (wa.me refuses to load inside the app preview frame) and neither goes through the router.
const nav = vi.hoisted(() => ({ go: vi.fn() }));

vi.mock("@/components/use-session-state", () => ({ useSessionState: () => "signed-out" }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  // Router links are marked so the tests can tell them apart from plain anchors.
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
    <a
      data-router-link=""
      href={hash ? `${to}#${hash}` : to}
      onClick={(e) => {
        e.preventDefault();
        nav.go(to);
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));

const { Route: Home } = await import("@/routes/index");
const { WhatsAppLink, PhoneLink } = await import("@/components/contact-links");
const Page = (r: { options: unknown }) => (r.options as { component: () => ReactNode }).component;

const whatsappLinks = () =>
  [...document.querySelectorAll<HTMLAnchorElement>("a")].filter((a) =>
    a.getAttribute("href")?.includes("wa.me"),
  );
const phoneLinks = () =>
  [...document.querySelectorAll<HTMLAnchorElement>("a")].filter((a) =>
    a.getAttribute("href")?.startsWith("tel:"),
  );

function expectExternalWhatsApp(min: number) {
  const links = whatsappLinks();
  expect(links.length).toBeGreaterThanOrEqual(min);
  for (const a of links) {
    expect(a.getAttribute("href")).toBe("https://wa.me/6592720034");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(a.hasAttribute("data-router-link")).toBe(false);
  }
  for (const a of phoneLinks()) {
    expect(a.getAttribute("href")).toBe("tel:+6592720034");
    expect(a.hasAttribute("data-router-link")).toBe(false);
  }
}

beforeEach(() => nav.go.mockClear());

describe("WhatsApp and phone links", () => {
  it("the shared components render plain external anchors", () => {
    render(
      <>
        <WhatsAppLink>Chat</WhatsAppLink>
        <PhoneLink>Call</PhoneLink>
      </>,
    );
    const wa = screen.getByRole("link", { name: "Chat" });
    expect(wa).toHaveAttribute("href", "https://wa.me/6592720034");
    expect(wa).toHaveAttribute("target", "_blank");
    expect(wa).toHaveAttribute("rel", "noopener noreferrer");
    const tel = screen.getByRole("link", { name: "Call" });
    expect(tel).toHaveAttribute("href", "tel:+6592720034");
    expect(tel).not.toHaveAttribute("target");
  });

  it("homepage (Delivery coming-soon card, Find us, footer) opens WhatsApp outside the app", () => {
    const H = Page(Home);
    render(<H />);
    // Delivery card, Find us button, footer.
    expectExternalWhatsApp(3);
    expect(phoneLinks().length).toBeGreaterThanOrEqual(2);
  });

  it("clicking a contact action never triggers router navigation, and internal links still do", () => {
    const H = Page(Home);
    render(<H />);
    // jsdom can't open external pages; stop the browser default so only the app's own
    // handling of the click is observed.
    const stopExternal = (e: Event) => {
      if (!(e.target as Element).closest("[data-router-link]")) e.preventDefault();
    };
    document.addEventListener("click", stopExternal);
    for (const a of [...whatsappLinks(), ...phoneLinks()]) fireEvent.click(a);
    expect(nav.go).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Reserve a Table" }));
    expect(nav.go).toHaveBeenCalledWith("/reserve");
    fireEvent.click(screen.getAllByRole("link", { name: "Catering" })[0]!);
    expect(nav.go).toHaveBeenLastCalledWith("/catering");
    document.removeEventListener("click", stopExternal);
  });
});
