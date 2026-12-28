import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Clock, MapPin, ShoppingBag, StickyNote } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { FoodAccess } from "@/components/food/access";
import { SPECIFIC_TIME_NOTICE } from "@/components/food/food-order-details";
import { Detail, type FoodIdentity } from "@/components/food/food-identity";
import { useCheckoutAddress } from "@/components/food/use-checkout-address";
import { Stepper } from "@/components/food/menu-browser";
import { PriceBreakdown, PricedLines } from "@/components/food/price-breakdown";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addressLines, formatSgPhone, type SavedAddress } from "@/lib/account";
import {
  belowMinimumMessage,
  dateFlagLabel,
  formatWindow,
  minimumLabel,
  minimumShortfalls,
  orderDateRange,
  orderInputSchema,
  pickupTimes,
  setCartQuantity,
  shortfallMessage,
  type BelowMinimumItem,
  type CartLine,
  type CustomerFoodOrder,
  type OkQuote,
  type OrderInput,
  type OrderType,
} from "@/lib/food-orders";
import {
  createGuestFoodOrder,
  createMyFoodOrder,
  getDeliveryWindows,
  quoteGuestFoodOrder,
  quoteMyFoodOrder,
} from "@/lib/food-orders.functions";
import { formatDateLong, formatTime12, isoDate, localDate } from "@/lib/reservations";
import { cn } from "@/lib/utils";

const NO_MINIMUMS: Record<string, number> = {};
const NO_ADDRESSES: SavedAddress[] = [];

export type FoodCreated = { order: CustomerFoodOrder; access: FoodAccess };

type DeliveryTime =
  { kind: "window"; id: string; start: string } | { kind: "specific"; time: string };

/** Waits until a value has stopped changing, so typing an address doesn't re-quote on every key. */
function useSettled<T>(value: T, ms = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

export function FoodCheckout({
  type,
  identity,
  cart,
  minimums = NO_MINIMUMS,
  onCartChange,
  onChangeIdentity,
  onBackToMenu,
  onCreated,
}: {
  type: OrderType;
  identity: FoodIdentity;
  cart: CartLine[];
  /** Each item's minimum quantity from the menu (guidance only; the database decides). */
  minimums?: Record<string, number>;
  onCartChange: (cart: CartLine[]) => void;
  onChangeIdentity: () => void;
  onBackToMenu: () => void;
  onCreated: (c: FoodCreated) => void;
}) {
  const range = useMemo(() => orderDateRange(), []);
  const [date, setDate] = useState<string | null>(null);
  const [month, setMonth] = useState<Date>(() => localDate(range.first));
  const [pickup, setPickup] = useState<string>("");
  const [deliveryTime, setDeliveryTime] = useState<DeliveryTime | null>(null);
  const [specificDraft, setSpecificDraft] = useState("");
  const savedAddresses = identity.kind === "account" ? identity.addresses : NO_ADDRESSES;
  // The saved address fills the fields; the customer may edit them for this order only.
  const addr = useCheckoutAddress(savedAddresses, identity.kind === "guest");
  const address = addr.fields;
  const instructions = addr.instructions;
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);

  const isDelivery = type === "DELIVERY";
  // Items whose total across cart lines is below their minimum. Shown and used to hold back
  // the order button; the database still refuses such an order on its own.
  const shortfalls = useMemo(() => minimumShortfalls(cart, minimums), [cart, minimums]);
  const loadWindows = useServerFn(getDeliveryWindows);
  const windowsQuery = useQuery({
    queryKey: ["delivery-windows", date],
    queryFn: () => loadWindows({ data: { date: date! } }),
    enabled: isDelivery && Boolean(date),
  });

  // A chosen window that isn't offered on the newly chosen day is cleared.
  useEffect(() => {
    if (deliveryTime?.kind !== "window" || !windowsQuery.data) return;
    const w = windowsQuery.data.windows.find((x) => x.id === deliveryTime.id);
    if (!w || !w.available) setDeliveryTime(null);
  }, [windowsQuery.data, deliveryTime]);

  // Only the customer's choices. The database prices them and checks every rule.
  const draft = useMemo((): { order: OrderInput; timeHint: string | null } | null => {
    if (!date || cart.length === 0) return null;
    const items = cart.map((l) => ({
      menu_item_id: l.menuItemId,
      quantity: l.quantity,
      option_ids: l.optionIds,
      ...(l.notes ? { notes: l.notes } : {}),
    }));
    const customerNotes = notes.trim() ? { customer_notes: notes.trim() } : {};
    let candidate: unknown;
    let timeHint: string | null = null;
    if (!isDelivery) {
      if (!pickup) return null;
      candidate = {
        order_type: "TAKEAWAY",
        fulfilment_date: date,
        pickup_time: pickup,
        items,
        ...customerNotes,
      };
    } else {
      if (!deliveryTime) return null;
      const when =
        deliveryTime.kind === "window"
          ? { delivery_window_id: deliveryTime.id }
          : { specific_time: deliveryTime.time };
      timeHint = deliveryTime.kind === "window" ? deliveryTime.start : deliveryTime.time;
      // An unedited saved address is sent by id (the database reads it from the customer's
      // own record); an edited or typed address is sent as typed, for this order only.
      const where =
        addr.useSavedId && addr.selected
          ? { saved_address_id: addr.selected.id }
          : {
              delivery_address: address.address.trim(),
              postal_code: address.postalCode.trim(),
              ...(address.unitNumber.trim() ? { unit_number: address.unitNumber.trim() } : {}),
            };
      if (
        "delivery_address" in where &&
        (where.delivery_address.length < 5 || !/^\d{6}$/.test(where.postal_code))
      ) {
        return null;
      }
      candidate = {
        order_type: "DELIVERY",
        fulfilment_date: date,
        ...when,
        ...where,
        ...(instructions.trim() ? { delivery_instructions: instructions.trim() } : {}),
        items,
        ...customerNotes,
      };
    }
    const parsed = orderInputSchema.safeParse(candidate);
    return parsed.success ? { order: parsed.data, timeHint } : null;
  }, [
    date,
    cart,
    notes,
    isDelivery,
    pickup,
    deliveryTime,
    addr.useSavedId,
    addr.selected,
    address,
    instructions,
  ]);

  const settled = useSettled(draft);
  const draftKey = JSON.stringify(draft);
  const settledKey = JSON.stringify(settled);

  // A new set of choices is a new order attempt.
  useEffect(() => {
    requestId.current = null;
    setSubmitError(null);
  }, [draftKey]);

  const quoteMine = useServerFn(quoteMyFoodOrder);
  const quoteGuest = useServerFn(quoteGuestFoodOrder);
  const quoteQuery = useQuery({
    queryKey: ["food-quote", identity.kind, settledKey],
    queryFn: () =>
      identity.kind === "account" ? quoteMine({ data: settled! }) : quoteGuest({ data: settled! }),
    enabled: settled !== null,
    // Always ask again: the answer depends on the time of day (same-day cutoffs).
    staleTime: 0,
  });
  const quoteFresh = settledKey === draftKey && !quoteQuery.isFetching;
  const quote = quoteFresh && quoteQuery.data?.ok ? quoteQuery.data.quote : null;

  const createMine = useServerFn(createMyFoodOrder);
  const createGuest = useServerFn(createGuestFoodOrder);

  const place = async () => {
    if (!draft || !quote || shortfalls.length > 0) return;
    setSubmitting(true);
    setSubmitError(null);
    requestId.current ??= crypto.randomUUID();
    try {
      const result =
        identity.kind === "account"
          ? await createMine({ data: { ...draft, requestId: requestId.current } })
          : await createGuest({
              data: { ...draft, contact: identity.contact, requestId: requestId.current },
            });
      if (!result.ok) {
        setSubmitError(result.message);
        if (result.reason !== "duplicate_request") requestId.current = null;
        return;
      }
      onCreated({
        order: result.order,
        access:
          identity.kind === "account"
            ? { kind: "mine" }
            : {
                kind: "guest",
                mobile: identity.contact.guest_mobile,
                email: identity.contact.guest_email,
              },
      });
    } catch {
      setSubmitError("We couldn't place this order just now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const missing: string[] = [];
  if (cart.length === 0) missing.push("add something to your cart");
  if (!date) missing.push(isDelivery ? "choose a delivery date" : "choose a pickup date");
  if (!isDelivery && !pickup) missing.push("choose a pickup time");
  if (isDelivery && (!deliveryTime || (deliveryTime.kind === "specific" && !deliveryTime.time))) {
    missing.push("choose a delivery window or time");
  }
  if (
    isDelivery &&
    !addr.useSavedId &&
    (address.address.trim().length < 5 || !/^\d{6}$/.test(address.postalCode.trim()))
  ) {
    missing.push("enter the delivery address and 6-digit postal code");
  }

  return (
    <div className="space-y-8">
      <WhoSummary identity={identity} onChange={onChangeIdentity} />

      <Section icon={<ShoppingBag className="size-5" />} title="Your cart">
        {cart.length === 0 ? (
          <p className="text-sm text-muted-foreground">Your cart is empty.</p>
        ) : (
          <ul
            className="divide-y divide-border rounded-xl border border-border bg-card"
            aria-label="Cart"
          >
            {cart.map((l) => (
              <li key={l.key} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{l.name}</p>
                  {l.optionNames.length > 0 && (
                    <p className="text-xs text-muted-foreground">{l.optionNames.join(", ")}</p>
                  )}
                  {l.notes && <p className="text-xs italic text-muted-foreground">“{l.notes}”</p>}
                  {(minimums[l.menuItemId] ?? 1) > 1 && (
                    <p className="text-xs text-muted-foreground">
                      {minimumLabel(minimums[l.menuItemId]!)}, all options together
                    </p>
                  )}
                </div>
                <Stepper
                  value={l.quantity}
                  min={0}
                  label={l.name}
                  onChange={(n) => onCartChange(setCartQuantity(cart, l.key, n))}
                />
              </li>
            ))}
          </ul>
        )}
        {shortfalls.length > 0 && (
          <div
            className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            role="status"
            data-testid="minimum-shortfalls"
          >
            <p className="font-semibold">Below the minimum quantity</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {shortfalls.map((s) => (
                <li key={s.menuItemId}>{shortfallMessage(s)}</li>
              ))}
            </ul>
            <p className="mt-1 text-xs">
              Different options of the same item count together. You can add more here or from the
              menu.
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={onBackToMenu}
          className="mt-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Add more from the menu
        </button>
      </Section>

      <Section
        icon={<CalendarDays className="size-5" />}
        title={isDelivery ? "Delivery date" : "Pickup date"}
      >
        <div className="flex justify-center rounded-xl border border-border bg-card p-2 sm:justify-start">
          <Calendar
            mode="single"
            className="[--cell-size:2.6rem] sm:[--cell-size:2.75rem]"
            selected={date ? localDate(date) : undefined}
            onSelect={(d) => setDate(d ? isoDate(d) : null)}
            month={month}
            onMonthChange={setMonth}
            startMonth={localDate(range.first)}
            endMonth={localDate(range.last)}
            disabled={[{ before: localDate(range.first) }, { after: localDate(range.last) }]}
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Order up to 60 days ahead. Same-day lunch orders (up to 2:00 PM) close at 9:00 AM;
          same-day evening orders close at 2:00 PM.
        </p>
      </Section>

      {isDelivery ? (
        <Section icon={<Clock className="size-5" />} title="Delivery time">
          {!date ? (
            <p className="text-sm text-muted-foreground">Choose a date to see delivery windows.</p>
          ) : windowsQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Loading delivery windows…</p>
          ) : windowsQuery.isError || !windowsQuery.data ? (
            <p className="text-sm text-destructive" role="alert">
              We couldn't load delivery windows.{" "}
              <button type="button" className="underline" onClick={() => windowsQuery.refetch()}>
                Try again
              </button>
            </p>
          ) : (
            <div className="space-y-3">
              {dateFlagLabel(windowsQuery.data.date_flag) && (
                <p className="rounded-lg bg-brass/10 px-3 py-2 text-sm">
                  {formatDateLong(windowsQuery.data.date)} is{" "}
                  {dateFlagLabel(windowsQuery.data.date_flag)?.toLowerCase()}: a holiday delivery
                  surcharge applies.
                </p>
              )}
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Standard delivery windows</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {windowsQuery.data.windows.map((w) => {
                    const selected = deliveryTime?.kind === "window" && deliveryTime.id === w.id;
                    return (
                      <label
                        key={w.id}
                        className={cn(
                          "flex min-h-12 cursor-pointer flex-col justify-center rounded-lg border px-3 py-2 text-sm",
                          selected ? "border-primary bg-primary/5" : "border-border bg-card",
                          !w.available && "cursor-not-allowed opacity-50",
                        )}
                      >
                        <input
                          type="radio"
                          name="delivery-time"
                          className="sr-only"
                          disabled={!w.available}
                          checked={selected}
                          onChange={() =>
                            setDeliveryTime({ kind: "window", id: w.id, start: w.start_time })
                          }
                        />
                        <span className="font-medium">
                          {formatWindow(w.start_time, w.end_time)}
                        </span>
                        {!w.available && <span className="text-xs">Not available this day</span>}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div
                className={cn(
                  "rounded-lg border p-3",
                  deliveryTime?.kind === "specific"
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card",
                )}
              >
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="radio"
                    name="delivery-time"
                    className="size-4 accent-primary"
                    checked={deliveryTime?.kind === "specific"}
                    onChange={() =>
                      setDeliveryTime(
                        specificDraft
                          ? { kind: "specific", time: specificDraft }
                          : { kind: "specific", time: "" },
                      )
                    }
                  />
                  Request a specific delivery time
                </label>
                {deliveryTime?.kind === "specific" && (
                  <div className="mt-3 space-y-2">
                    <Label htmlFor="specific-time">Requested time</Label>
                    <Input
                      id="specific-time"
                      type="time"
                      className="h-11 w-40"
                      value={specificDraft}
                      onChange={(e) => {
                        setSpecificDraft(e.target.value);
                        setDeliveryTime({ kind: "specific", time: e.target.value });
                      }}
                    />
                    <p className="text-sm text-muted-foreground" data-testid="specific-time-notice">
                      {SPECIFIC_TIME_NOTICE}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </Section>
      ) : (
        <Section icon={<Clock className="size-5" />} title="Pickup time">
          <Label htmlFor="pickup-time" className="sr-only">
            Pickup time
          </Label>
          <select
            id="pickup-time"
            className="h-11 w-full max-w-xs rounded-md border border-input bg-card px-3 text-sm"
            value={pickup}
            onChange={(e) => setPickup(e.target.value)}
          >
            <option value="">Choose a time</option>
            {pickupTimes().map((t) => (
              <option key={t} value={t}>
                {formatTime12(t)}
              </option>
            ))}
          </select>
          <p className="mt-2 text-xs text-muted-foreground">
            Collect from PU3 Restaurant. Pickup times are every 15 minutes; PU3 confirms the time
            when your order is placed.
          </p>
        </Section>
      )}

      {isDelivery && (
        <Section icon={<MapPin className="size-5" />} title="Delivery address">
          <div className="space-y-2">
            {savedAddresses.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="sr-only">Choose a delivery address</legend>
                {savedAddresses.map((a) => {
                  const lines = addressLines(a);
                  return (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                    >
                      <input
                        type="radio"
                        name="address"
                        className="mt-1 size-4 accent-primary"
                        checked={addr.choice === a.id}
                        onChange={() => addr.selectSaved(a.id)}
                      />
                      <span>
                        <span className="font-medium">
                          {a.label}
                          {a.isDefault && (
                            <span className="ml-2 text-xs text-muted-foreground">Default</span>
                          )}
                        </span>
                        <span className="block">{lines.line1}</span>
                        <span className="block text-muted-foreground">{lines.line2}</span>
                      </span>
                    </label>
                  );
                })}
                <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                  <input
                    type="radio"
                    name="address"
                    className="size-4 accent-primary"
                    checked={addr.choice === "other"}
                    onChange={() => addr.selectOther()}
                  />
                  <span className="font-medium">Use another address</span>
                </label>
              </fieldset>
            )}
            {addr.selected && (
              <p className="text-xs text-muted-foreground" data-testid="address-source">
                {addr.edited ? (
                  <>
                    Edited for this order only; your saved “{addr.selected.label}” address isn't
                    changed.{" "}
                    <button
                      type="button"
                      className="font-medium text-primary underline-offset-4 hover:underline"
                      onClick={() => addr.selectSaved(addr.selected!.id)}
                    >
                      Use the saved address again
                    </button>
                  </>
                ) : (
                  <>
                    Filled in from your saved “{addr.selected.label}” address. You can change it for
                    this order.
                  </>
                )}
              </p>
            )}
            <div
              className="grid gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-2"
              data-testid="address-fields"
            >
              <div className="sm:col-span-2">
                <Label htmlFor="addr-address">Street address or block</Label>
                <Input
                  id="addr-address"
                  className="mt-1.5 h-11"
                  autoComplete="street-address"
                  value={address.address}
                  onChange={(e) => addr.setField("address", e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="addr-unit">
                  Unit number <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="addr-unit"
                  className="mt-1.5 h-11"
                  placeholder="#05-12"
                  value={address.unitNumber}
                  onChange={(e) => addr.setField("unitNumber", e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="addr-postal">Postal code</Label>
                <Input
                  id="addr-postal"
                  className="mt-1.5 h-11"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={6}
                  value={address.postalCode}
                  onChange={(e) => addr.setField("postalCode", e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="addr-instructions">
                Delivery instructions{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id="addr-instructions"
                className="mt-1.5"
                rows={2}
                maxLength={500}
                placeholder="e.g. call on arrival, leave with security"
                value={instructions}
                onChange={(e) => addr.setInstructions(e.target.value)}
              />
            </div>
          </div>
        </Section>
      )}

      <Section icon={<StickyNote className="size-5" />} title="Order notes" optional>
        <Label htmlFor="order-notes" className="sr-only">
          Order notes
        </Label>
        <Textarea
          id="order-notes"
          rows={2}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Anything PU3 should know about this order"
        />
      </Section>

      <section
        aria-label="Order summary"
        className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6"
      >
        <h2 className="text-xl font-semibold">Order summary</h2>
        {draft === null ? (
          <p className="mt-2 text-sm text-muted-foreground">
            To see PU3's price, {missing.join(", ") || "complete the details above"}.
          </p>
        ) : !quoteFresh || quoteQuery.isPending ? (
          <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
            Getting PU3's price…
          </p>
        ) : quoteQuery.isError || !quoteQuery.data ? (
          <p className="mt-2 text-sm text-destructive" role="alert">
            We couldn't price this order just now.{" "}
            <button type="button" className="underline" onClick={() => quoteQuery.refetch()}>
              Try again
            </button>
          </p>
        ) : !quoteQuery.data.ok ? (
          <RefusalNote
            message={quoteQuery.data.message}
            belowMinimum={quoteQuery.data.belowMinimum}
          />
        ) : (
          <QuoteSummary quote={quoteQuery.data.quote} />
        )}
        {submitError && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {submitError}
          </p>
        )}
        <Button
          className="mt-4 h-12 w-full text-base"
          disabled={!quote || submitting || shortfalls.length > 0}
          onClick={place}
        >
          {submitting
            ? "Placing your order…"
            : quote && quote.status === "PENDING_REVIEW"
              ? "Send order for PU3 review"
              : "Place order"}
        </Button>
        {shortfalls.length > 0 && (
          <p
            className="mt-2 text-center text-xs text-destructive"
            data-testid="place-blocked-minimum"
          >
            Reach the minimum quantity for {shortfalls.map((s) => s.name).join(", ")} to place this
            order.
          </p>
        )}
        {quote && quote.status === "PENDING_REVIEW" && (
          <p className="mt-2 text-center text-xs text-muted-foreground">
            No payment is taken now. You'll only be asked to pay after PU3 approves.
          </p>
        )}
      </section>
    </div>
  );
}

/** What the database said this exact order costs and whether it needs PU3's review first. */
export function QuoteSummary({ quote }: { quote: OkQuote }) {
  const d = quote.delivery;
  const specific = Boolean(d?.is_specific_time);
  const restricted = Boolean(d?.restricted);
  const feeLabel = d
    ? d.fee_breakdown.basis === "SPECIFIC_TIME"
      ? "specific time"
      : "standard"
    : undefined;
  return (
    <div className="mt-3 space-y-4" data-testid="order-quote">
      <p className="text-sm">
        {quote.order_type === "TAKEAWAY" ? "Pickup" : "Delivery"} on{" "}
        <span className="font-medium">{formatDateLong(quote.fulfilment_date)}</span>,{" "}
        <span className="font-medium">
          {quote.order_type === "TAKEAWAY"
            ? formatTime12(quote.fulfilment_time)
            : specific && d?.requested_time
              ? `${formatTime12(d.requested_time)} (specific time)`
              : formatWindow(d?.window_start ?? null, d?.window_end ?? null)}
        </span>
        {d && (
          <>
            {" "}
            to {d.delivery_address}
            {d.unit_number ? `, ${d.unit_number}` : ""}, Singapore {d.postal_code}
          </>
        )}
      </p>
      <PricedLines
        lines={quote.items.map((i) => ({
          name: i.item_name,
          quantity: i.quantity,
          modifiers: i.modifiers,
          notes: i.notes,
          lineTotalCents: i.line_total_cents,
          gstApplicable: i.gst_applicable,
        }))}
        gstRateBp={quote.gst_rate_bp}
      />
      <PriceBreakdown
        subtotalCents={quote.subtotal_cents}
        deliveryFeeCents={quote.delivery_fee_cents}
        extraDeliveryFeeCents={quote.extra_delivery_fee_cents}
        gstRateBp={quote.gst_rate_bp}
        gstCents={quote.gst_cents}
        totalCents={quote.total_cents}
        totalIsFinal={quote.total_is_final}
        isDelivery={quote.order_type === "DELIVERY"}
        {...(feeLabel ? { feeLabel } : {})}
        dateFlag={d?.date_flag ?? null}
        className="border-t border-border pt-3"
      />
      {(specific || restricted) && (
        <div className="space-y-2" aria-label="Reviews needed">
          {specific && restricted && (
            <p className="text-sm font-medium">
              This order needs two approvals from PU3 before payment opens.
            </p>
          )}
          {specific && (
            <ReviewNote title="Specific-time request">{SPECIFIC_TIME_NOTICE}</ReviewNote>
          )}
          {restricted && (
            <ReviewNote title="Delivery quote required">
              This address needs a delivery quote from PU3. Any extra delivery charge is added only
              after PU3 reviews it, and you'll only be asked to pay once the final total is
              confirmed.
            </ReviewNote>
          )}
        </div>
      )}
      {quote.status === "AWAITING_PAYMENT" && (
        <p className="text-sm text-muted-foreground">
          Once placed, your order will be ready for payment.
        </p>
      )}
    </div>
  );
}

/**
 * The database's refusal. When it named items below their minimum quantity, each is listed
 * from that structured answer; otherwise the plain message for the reason code is shown.
 */
export function RefusalNote({
  message,
  belowMinimum,
}: {
  message: string;
  belowMinimum?: BelowMinimumItem[] | undefined;
}) {
  return (
    <div
      className="mt-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
      role="alert"
      data-testid="quote-refusal"
    >
      {belowMinimum && belowMinimum.length > 0 ? (
        <ul className="space-y-1" aria-label="Items below their minimum quantity">
          {belowMinimum.map((i) => (
            <li key={i.menu_item_id}>{belowMinimumMessage(i)}</li>
          ))}
        </ul>
      ) : (
        message
      )}
    </div>
  );
}

function ReviewNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-brass/60 bg-brass/10 p-3 text-sm">
      <p className="font-semibold">{title}</p>
      <p className="mt-0.5">{children}</p>
    </div>
  );
}

function WhoSummary({ identity, onChange }: { identity: FoodIdentity; onChange: () => void }) {
  const who =
    identity.kind === "account"
      ? { name: identity.name, email: identity.email, mobile: identity.mobile, tag: "PU3 account" }
      : {
          name: identity.contact.guest_name,
          email: identity.contact.guest_email,
          mobile: identity.contact.guest_mobile,
          tag: "Guest",
        };
  return (
    <section aria-label="Your details" className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-sm font-semibold">
          Ordering as {who.name}{" "}
          <span className="font-normal text-muted-foreground">· {who.tag}</span>
        </p>
        <button
          type="button"
          onClick={onChange}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Change
        </button>
      </div>
      <dl className="divide-y divide-border text-sm">
        <Detail label="Email">{who.email}</Detail>
        <Detail label="Mobile">{formatSgPhone(who.mobile)}</Detail>
      </dl>
    </section>
  );
}

function Section({
  icon,
  title,
  optional,
  children,
}: {
  icon?: ReactNode;
  title: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        {icon && (
          <span className="text-primary" aria-hidden="true">
            {icon}
          </span>
        )}
        {title}
        {optional && <span className="text-sm font-normal text-muted-foreground">(optional)</span>}
      </h2>
      {children}
    </section>
  );
}
