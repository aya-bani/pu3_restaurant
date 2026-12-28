import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bike, ShoppingBag, Store } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { FoodCheckout, type FoodCreated } from "@/components/food/checkout";
import { FoodIdentityStep, type FoodIdentity } from "@/components/food/food-identity";
import { EmptyMenu, MenuBrowser } from "@/components/food/menu-browser";
import {
  rememberFoodOrder,
  rememberGuestIdentity,
  rememberedGuestIdentity,
} from "@/components/food/remembered-order";
import { PageHero } from "@/components/page-hero";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import {
  addToCart,
  cartCount,
  cartEstimateCents,
  cartEstimateInclGstCents,
  minimumQuantities,
  minimumShortfalls,
  ORDER_TYPES,
  shortfallMessage,
  type CartLine,
  type OrderType,
} from "@/lib/food-orders";
import { getFoodGstRate, getFoodMenu } from "@/lib/food-orders.functions";
import { PHOTOS } from "@/lib/food-photos";
import { DELIVERY_COMING_SOON, DELIVERY_ORDERING_LIVE } from "@/lib/public-site";
import { formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/order-food")({
  head: () => ({
    meta: [
      { title: "Order Delivery or Takeaway — PU3 Restaurant" },
      {
        name: "description",
        content: "Order PU3 Restaurant food for delivery or takeaway in Singapore.",
      },
      { property: "og:title", content: "Order Delivery or Takeaway — PU3 Restaurant" },
      {
        property: "og:description",
        content: "Order PU3 Restaurant food for delivery or takeaway in Singapore.",
      },
      { property: "og:type", content: "website" },
    ],
  }),
  component: OrderFoodPage,
});

// The cart and order type survive a Google sign-in round trip (same tab) but nothing else:
// prices are never stored, they always come from the database's quote.
const STORAGE_KEY = "pu3:food-cart";

type Saved = { type: OrderType | null; cart: CartLine[] };

function readSaved(): Saved {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return { type: null, cart: [] };
    const v = JSON.parse(raw) as Partial<Saved>;
    return {
      type: ORDER_TYPES.includes(v.type as OrderType) ? (v.type as OrderType) : null,
      // A cart saved before GST flags were kept is dropped rather than guessed at.
      cart: Array.isArray(v.cart)
        ? v.cart.filter(
            (l) => l && typeof l.key === "string" && typeof l.gstApplicable === "boolean",
          )
        : [],
    };
  } catch {
    return { type: null, cart: [] };
  }
}

function writeSaved(s: Saved) {
  try {
    if (!s.type && s.cart.length === 0) window.sessionStorage.removeItem(STORAGE_KEY);
    else window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Private mode without storage: the cart just isn't kept across a reload.
  }
}

type Step = "menu" | "checkout";

function OrderFoodPage() {
  const [loaded, setLoaded] = useState(false);
  const [type, setType] = useState<OrderType | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [step, setStep] = useState<Step>("menu");
  const [identity, setIdentity] = useState<FoodIdentity | null>(rememberedGuestIdentity);
  const [created, setCreated] = useState<FoodCreated | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    // Only a cart in progress (e.g. back from Google sign-in) skips the Delivery / Takeaway choice.
    const s = readSaved();
    if (s.type && s.cart.length > 0) {
      setType(s.type);
      setCart(s.cart);
      setStep("checkout");
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded && !created) writeSaved({ type, cart });
  }, [loaded, type, cart, created]);

  const loadMenu = useServerFn(getFoodMenu);
  const menuQuery = useQuery({ queryKey: ["food-menu"], queryFn: () => loadMenu() });
  // The database's GST rate, so menu and cart prices can be shown GST-inclusive. If it can't
  // be read the menu still works, with prices labelled as before GST.
  const loadGstRate = useServerFn(getFoodGstRate);
  const hasMenu = (menuQuery.data ?? []).some((c) => c.items.length > 0);
  const gstQuery = useQuery({
    queryKey: ["food-gst-rate"],
    queryFn: () => loadGstRate(),
    enabled: hasMenu,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const gstRateBp = gstQuery.data?.gstRateBp ?? null;
  // Each item's minimum quantity from today's menu, for guidance only: the database checks it.
  const minimums = useMemo(() => minimumQuantities(menuQuery.data ?? []), [menuQuery.data]);

  // The new order gets its own address (/food-order?ref=…), so a reload or a shared link
  // still finds it; the details themselves travel in memory only.
  const onCreated = (c: FoodCreated) => {
    setCreated(c);
    writeSaved({ type: null, cart: [] });
    rememberFoodOrder({ ...c, justCreated: true });
    rememberGuestIdentity(identity);
    window.scrollTo({ top: 0 });
    void navigate({ to: "/food-order", search: { ref: c.order.reference } });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader
        action={
          <Link
            to="/food-order"
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Find my order
          </Link>
        }
      />
      <PageHero
        title={<>Delivery &amp; Takeaway</>}
        lead="Order for today or up to 60 days ahead. Prices, fees and GST are confirmed by PU3 before you place your order."
        photo={PHOTOS.ambengSolo}
      >
        {!DELIVERY_ORDERING_LIVE && (
          <p
            className="max-w-lg rounded-lg border border-brass/60 bg-brass/15 px-4 py-3 text-sm font-medium text-night-foreground"
            role="note"
          >
            {DELIVERY_COMING_SOON}: online payment isn't connected yet, so orders placed here can't
            be paid or confirmed online.
          </p>
        )}
      </PageHero>
      <main className="mx-auto w-full max-w-3xl min-h-[50vh] flex-1 px-4 py-6 pb-28 sm:px-6 sm:py-10">
        {!loaded ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : created ? (
          <p className="text-muted-foreground">Opening your order…</p>
        ) : !type ? (
          <TypeChooser onChoose={setType} />
        ) : (
          <div className="space-y-6">
            <TypeSwitch type={type} onChange={setType} />
            {step === "checkout" ? (
              identity ? (
                <FoodCheckout
                  key={`${type}-${identity.kind}`}
                  type={type}
                  identity={identity}
                  cart={cart}
                  minimums={minimums}
                  onCartChange={setCart}
                  onChangeIdentity={() => {
                    setIdentity(null);
                    rememberGuestIdentity(null);
                  }}
                  onBackToMenu={() => setStep("menu")}
                  onCreated={onCreated}
                />
              ) : (
                <div className="space-y-4">
                  <FoodIdentityStep onChoose={setIdentity} />
                  <button
                    type="button"
                    onClick={() => setStep("menu")}
                    className="text-sm text-muted-foreground underline-offset-4 hover:underline"
                  >
                    Back to the menu
                  </button>
                </div>
              )
            ) : menuQuery.isPending ? (
              <p className="text-muted-foreground">Loading the menu…</p>
            ) : menuQuery.isError || !menuQuery.data ? (
              <div role="alert" className="text-sm text-destructive">
                We couldn't load the menu.{" "}
                <button type="button" className="underline" onClick={() => menuQuery.refetch()}>
                  Try again
                </button>
              </div>
            ) : !hasMenu ? (
              <EmptyMenu />
            ) : gstQuery.isPending ? (
              <p className="text-sm text-muted-foreground" role="status">
                Loading the menu…
              </p>
            ) : (
              <MenuBrowser
                menu={menuQuery.data}
                gstRateBp={gstRateBp}
                cart={cart}
                onAdd={(line) => setCart((c) => addToCart(c, line))}
              />
            )}
          </div>
        )}
      </main>
      {loaded && !created && type && step === "menu" && cart.length > 0 && (
        <CartBar
          cart={cart}
          gstRateBp={gstRateBp}
          minimums={minimums}
          onCheckout={() => setStep("checkout")}
        />
      )}
      <SiteFooter />
    </div>
  );
}

function TypeChooser({ onChoose }: { onChoose: (t: OrderType) => void }) {
  return (
    <section aria-label="How would you like your food?">
      <h2 className="text-2xl font-semibold">How would you like your food?</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <TypeCard
          icon={<Bike className="size-7" />}
          title="Delivery"
          text="Delivered to your door in a time window you choose. Delivery fee and GST shown before you order."
          onClick={() => onChoose("DELIVERY")}
        />
        <TypeCard
          icon={<Store className="size-7" />}
          title="Takeaway"
          text="Collect from PU3 Restaurant at a time you choose. No delivery fee."
          onClick={() => onChoose("TAKEAWAY")}
        />
      </div>
    </section>
  );
}

function TypeCard({
  icon,
  title,
  text,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start rounded-2xl border border-border bg-card p-5 text-left shadow-soft transition-colors hover:border-primary/60 sm:p-6"
    >
      <span
        className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="mt-3 text-xl font-semibold">{title}</span>
      <span className="mt-1 text-sm text-muted-foreground">{text}</span>
    </button>
  );
}

function TypeSwitch({ type, onChange }: { type: OrderType; onChange: (t: OrderType) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Order type"
      className="inline-flex rounded-full border border-border bg-card p-1"
    >
      {ORDER_TYPES.map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={type === t}
          onClick={() => onChange(t)}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm font-medium",
            type === t
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t === "DELIVERY" ? "Delivery" : "Takeaway"}
        </button>
      ))}
    </div>
  );
}

function CartBar({
  cart,
  gstRateBp,
  minimums,
  onCheckout,
}: {
  cart: CartLine[];
  gstRateBp: number | null;
  minimums: Record<string, number>;
  onCheckout: () => void;
}) {
  const count = cartCount(cart);
  const shortfalls = minimumShortfalls(cart, minimums);
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 p-3 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-1 sm:px-6">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">
            {count} item{count === 1 ? "" : "s"} ·{" "}
            <span data-testid="cart-estimate">
              {gstRateBp === null
                ? formatSGD(cartEstimateCents(cart))
                : formatSGD(cartEstimateInclGstCents(cart, gstRateBp))}
            </span>{" "}
            <span className="font-normal text-muted-foreground">
              {gstRateBp === null ? "before GST" : "incl. GST"}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            {gstRateBp === null
              ? "Before GST and fees · exact total at checkout"
              : `${formatSGD(cartEstimateCents(cart))} before GST · delivery fee and exact total at checkout`}
          </p>
          {shortfalls.length > 0 && (
            <p
              className="mt-0.5 text-xs font-medium text-destructive"
              data-testid="cart-minimum-warning"
            >
              Below minimum: {shortfalls.map(shortfallMessage).join(" ")}
            </p>
          )}
        </div>
        <Button className="h-11" onClick={onCheckout}>
          <ShoppingBag className="size-4" aria-hidden="true" />
          Review order
        </Button>
      </div>
    </div>
  );
}
