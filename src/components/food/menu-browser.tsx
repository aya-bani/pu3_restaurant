import { Minus, Plus, UtensilsCrossed } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  isOptionalSingleOption,
  minimumLabel,
  minimumProgress,
  optionProblems,
  quantitiesByItem,
  withGst,
  type CartLine,
  type MenuCategory,
  type MenuItem,
} from "@/lib/food-orders";
import { formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";

/**
 * A menu amount as customers see it: GST-inclusive first, using the database's rate and the
 * item's own GST flag. Without a rate (it couldn't be read) the amount is labelled before GST.
 */
export function menuPrice(cents: number, gstApplicable: boolean, gstRateBp: number | null) {
  if (gstRateBp === null) return { main: formatSGD(cents), tag: "before GST", before: null };
  if (!gstApplicable) return { main: formatSGD(cents), tag: "no GST", before: null };
  return { main: formatSGD(withGst(cents, gstRateBp)), tag: "incl. GST", before: formatSGD(cents) };
}

/** Shown when the database's menu has no categories with items yet. */
export function EmptyMenu() {
  return (
    <div
      role="status"
      className="rounded-2xl border border-dashed border-border bg-card p-8 text-center"
    >
      <UtensilsCrossed className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
      <p className="mt-3 text-lg font-semibold">Our online menu is being prepared</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Online Delivery and Takeaway ordering opens once PU3's menu is loaded. Please check back
        soon.
      </p>
    </div>
  );
}

/** Categories and items exactly as `get_food_menu` returned them. */
export function MenuBrowser({
  menu,
  gstRateBp,
  onAdd,
  cart = [],
}: {
  menu: MenuCategory[];
  /** The database's GST rate, or null while unknown (prices are then shown before GST). */
  gstRateBp: number | null;
  onAdd: (line: Omit<CartLine, "key">) => void;
  /** What's already in the cart, to show progress towards an item's minimum quantity. */
  cart?: readonly CartLine[];
}) {
  const categories = menu.filter((c) => c.items.length > 0);
  const inCart = quantitiesByItem(cart);
  const [chosen, setChosen] = useState<{ item: MenuItem; category: MenuCategory } | null>(null);

  if (categories.length === 0) return <EmptyMenu />;

  return (
    <div>
      <nav
        aria-label="Menu categories"
        className="sticky top-0 z-10 -mx-4 mb-4 flex gap-2 overflow-x-auto bg-background/95 px-4 py-2 backdrop-blur sm:mx-0 sm:px-0"
      >
        {categories.map((c) => (
          <a
            key={c.id}
            href={`#cat-${c.id}`}
            className="shrink-0 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium whitespace-nowrap hover:border-primary/60"
          >
            {c.name}
          </a>
        ))}
      </nav>
      <p className="mb-4 text-xs text-muted-foreground" data-testid="menu-price-note">
        {gstRateBp === null
          ? "Prices shown are before GST. Your total including GST (and any delivery fee) is shown at checkout."
          : `Prices include GST (${(gstRateBp / 100).toFixed(gstRateBp % 100 === 0 ? 0 : 2)}%). Your exact total, including any delivery fee, is shown at checkout.`}
      </p>
      <div className="space-y-8">
        {categories.map((c) => (
          <section
            key={c.id}
            id={`cat-${c.id}`}
            aria-labelledby={`cat-h-${c.id}`}
            className="scroll-mt-16"
          >
            <h2 id={`cat-h-${c.id}`} className="text-xl font-semibold">
              {c.name}
            </h2>
            {c.description && <p className="text-sm text-muted-foreground">{c.description}</p>}
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {c.items.map((item) => {
                const price = menuPrice(item.base_price_cents, item.gst_applicable, gstRateBp);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={!item.is_available}
                      onClick={() => setChosen({ item, category: c })}
                      aria-label={`${item.name}, ${price.main} ${price.tag}${item.minimum_quantity > 1 ? `, ${minimumLabel(item.minimum_quantity).toLowerCase()}` : ""}${item.is_available ? "" : ", sold out"}`}
                      className={cn(
                        "flex h-full w-full items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors",
                        item.is_available
                          ? "hover:border-primary/60"
                          : "cursor-not-allowed opacity-60",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{item.name}</span>
                        {item.description && (
                          <span className="mt-0.5 line-clamp-3 block text-sm text-muted-foreground">
                            {item.description}
                          </span>
                        )}
                        <span className="mt-2 block text-sm tabular-nums">
                          <span className="font-semibold">{price.main}</span>{" "}
                          <span className="text-xs text-muted-foreground">{price.tag}</span>
                          {item.option_groups.length > 0 && (
                            <span className="text-muted-foreground"> · options</span>
                          )}
                        </span>
                        {price.before && (
                          <span className="block text-xs text-muted-foreground tabular-nums">
                            {price.before} before GST
                          </span>
                        )}
                        {item.minimum_quantity > 1 && (
                          <span
                            className="mt-2 inline-block rounded bg-brass/25 px-1.5 py-0.5 text-xs font-semibold"
                            data-testid="item-minimum"
                          >
                            {minimumLabel(item.minimum_quantity)}
                          </span>
                        )}
                      </span>
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-full",
                          item.is_available
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                        aria-hidden="true"
                      >
                        {item.is_available ? <Plus className="size-4" /> : "—"}
                      </span>
                    </button>
                    {!item.is_available && (
                      <p className="mt-1 px-1 text-xs text-muted-foreground">Sold out today</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {chosen && (
        <ItemDialog
          item={chosen.item}
          categoryName={chosen.category.name}
          gstRateBp={gstRateBp}
          alreadyInCart={inCart.get(chosen.item.id) ?? 0}
          onClose={() => setChosen(null)}
          onAdd={(line) => {
            onAdd(line);
            setChosen(null);
          }}
        />
      )}
    </div>
  );
}

function ItemDialog({
  item,
  categoryName,
  gstRateBp,
  alreadyInCart,
  onClose,
  onAdd,
}: {
  item: MenuItem;
  categoryName: string;
  gstRateBp: number | null;
  /** How many of this item (any options) the cart already holds. */
  alreadyInCart: number;
  onClose: () => void;
  onAdd: (line: Omit<CartLine, "key">) => void;
}) {
  // Preselect the first option of any group that needs exactly one choice.
  const [optionIds, setOptionIds] = useState<string[]>(() =>
    item.option_groups
      .filter((g) => g.min_select === 1 && g.max_select === 1 && g.options[0])
      .map((g) => g.options[0]!.id),
  );
  const minimum = item.minimum_quantity;
  // An item with no choices to make starts at what's still needed to reach its minimum; one
  // with options starts at 1, so the minimum can be split across different choices.
  const [quantity, setQuantity] = useState(() =>
    item.option_groups.length === 0 && minimum > 1
      ? Math.min(99, Math.max(1, minimum - alreadyInCart))
      : 1,
  );
  const total = alreadyInCart + quantity;
  const [notes, setNotes] = useState("");
  const [showProblems, setShowProblems] = useState(false);
  const problems = optionProblems(item, optionIds);
  const options = item.option_groups.flatMap((g) => g.options);
  const unit =
    item.base_price_cents +
    options.filter((o) => optionIds.includes(o.id)).reduce((s, o) => s + o.price_delta_cents, 0);
  const base = menuPrice(item.base_price_cents, item.gst_applicable, gstRateBp);
  const line = menuPrice(unit * quantity, item.gst_applicable, gstRateBp);

  const toggle = (groupId: string, optionId: string, single: boolean) => {
    const group = item.option_groups.find((g) => g.id === groupId)!;
    const inGroup = new Set(group.options.map((o) => o.id));
    setOptionIds((ids) => {
      if (single) return [...ids.filter((id) => !inGroup.has(id)), optionId];
      return ids.includes(optionId) ? ids.filter((id) => id !== optionId) : [...ids, optionId];
    });
  };

  const add = () => {
    if (problems.length) {
      setShowProblems(true);
      return;
    }
    onAdd({
      menuItemId: item.id,
      name: item.name,
      categoryName,
      optionIds,
      optionNames: options.filter((o) => optionIds.includes(o.id)).map((o) => o.name),
      quantity,
      notes: notes.trim() || null,
      displayUnitCents: unit,
      gstApplicable: item.gst_applicable,
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription>
            {item.description ?? categoryName} · {base.main} {base.tag}
            {base.before && ` (${base.before} before GST)`}
          </DialogDescription>
        </DialogHeader>
        {item.option_groups.map((g) => {
          // One optional option is a checkbox the customer can tick and untick again; a
          // one-option radio button could never be cleared.
          const tickBox = isOptionalSingleOption(g);
          const single = g.max_select === 1 && !tickBox;
          return (
            <fieldset key={g.id} className="space-y-2">
              <legend className="text-sm font-semibold">
                {g.name}{" "}
                <span className="font-normal text-muted-foreground">
                  {tickBox
                    ? "(optional, tick to choose)"
                    : g.min_select === 0
                      ? `(optional${g.max_select > 1 ? `, up to ${g.max_select}` : ""})`
                      : g.min_select === g.max_select
                        ? `(choose ${g.min_select})`
                        : `(choose ${g.min_select}–${g.max_select})`}
                </span>
              </legend>
              {g.options.map((o) => (
                <label
                  key={o.id}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type={single ? "radio" : "checkbox"}
                    name={`group-${g.id}`}
                    className={cn("accent-primary", tickBox ? "size-5" : "size-4")}
                    checked={optionIds.includes(o.id)}
                    onChange={() => toggle(g.id, o.id, single)}
                  />
                  <span className="flex-1">{o.name}</span>
                  {o.price_delta_cents !== 0 && (
                    <span className="text-right tabular-nums text-muted-foreground">
                      {o.price_delta_cents > 0 ? "+" : "−"}
                      {
                        menuPrice(Math.abs(o.price_delta_cents), item.gst_applicable, gstRateBp)
                          .main
                      }
                    </span>
                  )}
                </label>
              ))}
            </fieldset>
          );
        })}
        <div>
          <Label htmlFor={`notes-${item.id}`}>
            Note for the kitchen{" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id={`notes-${item.id}`}
            className="mt-1.5"
            rows={2}
            maxLength={300}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. less spicy"
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Quantity</span>
          <Stepper value={quantity} onChange={setQuantity} label={item.name} />
        </div>
        {minimum > 1 && (
          <div
            className={cn(
              "rounded-lg border p-3 text-sm",
              total >= minimum ? "border-primary/40 bg-primary/5" : "border-brass/60 bg-brass/10",
            )}
            data-testid="minimum-progress"
            aria-live="polite"
          >
            <p className="font-semibold">
              {minimumLabel(minimum)} · {minimumProgress(total, minimum)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {alreadyInCart > 0 && `${alreadyInCart} already in your cart. `}
              {item.option_groups.length > 0 &&
                "You can mix different options: they all count towards the minimum. "}
              {total < minimum
                ? `Add ${minimum - total} more before checkout.`
                : "Minimum reached."}
            </p>
          </div>
        )}
        {showProblems && problems.length > 0 && (
          <ul className="text-sm text-destructive" role="alert">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <div className="w-full space-y-1">
            <Button className="h-12 w-full text-base" onClick={add}>
              Add to cart · {line.main} {line.tag}
            </Button>
            {line.before && (
              <p className="text-center text-xs text-muted-foreground tabular-nums">
                {line.before} before GST
              </p>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Stepper({
  value,
  onChange,
  label,
  min = 1,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
  min?: number;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Quantity of ${label}`}>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-10"
        onClick={() => onChange(value - 1)}
        disabled={value <= min}
        aria-label={value <= 1 && min === 0 ? `Remove ${label}` : `One fewer ${label}`}
      >
        <Minus className="size-4" aria-hidden="true" />
      </Button>
      <span className="w-8 text-center font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-10"
        onClick={() => onChange(value + 1)}
        disabled={value >= 99}
        aria-label={`One more ${label}`}
      >
        <Plus className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
