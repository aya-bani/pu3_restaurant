import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { withGst } from "@/lib/food-orders";
import {
  centsToInput,
  MAX_MINIMUM_QUANTITY,
  MAX_SELECT,
  MENU_LIMITS,
  MINIMUM_QUANTITY_HELP,
  parseDollars,
  parseMinimumQuantity,
  selectRule,
  type AdminCategory,
  type AdminGroup,
  type AdminItem,
  type AdminOption,
  type MenuActionResult,
} from "@/lib/menu-admin";
import {
  createMenuCategory,
  createMenuGroup,
  createMenuItem,
  createMenuOption,
  updateMenuCategory,
  updateMenuGroup,
  updateMenuItem,
  updateMenuOption,
} from "@/lib/menu-admin.functions";
import { formatSGD } from "@/lib/tingkat";

export const MENU_CATALOGUE_KEY = ["admin-menu"] as const;

/** Runs a menu change, then reloads the catalogue (and the customer menu cache) or shows why not. */
export function useMenuAction() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (
    action: () => Promise<MenuActionResult>,
    success: string,
  ): Promise<MenuActionResult> => {
    setBusy(true);
    try {
      const r = await action();
      if (r.ok) {
        toast.success(success);
        await qc.invalidateQueries({ queryKey: MENU_CATALOGUE_KEY });
        await qc.invalidateQueries({ queryKey: ["food-menu"] });
      } else toast.error(r.message);
      return r;
    } catch {
      const r = { ok: false as const, message: "That didn't save. Please try again." };
      toast.error(r.message);
      return r;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

/** A before-GST amount with its GST-inclusive equivalent at the database's rate. */
export function PriceText({
  cents,
  gstApplicable,
  gstRateBp,
  delta,
}: {
  cents: number;
  gstApplicable: boolean;
  gstRateBp: number | null;
  delta?: boolean;
}) {
  const sign = delta ? (cents < 0 ? "−" : "+") : "";
  const abs = Math.abs(cents);
  return (
    <span className="tabular-nums">
      <span className="font-medium">
        {sign}
        {formatSGD(abs)}
      </span>{" "}
      <span className="text-xs text-muted-foreground">before GST</span>
      {gstRateBp !== null && gstApplicable && (
        <span className="text-xs text-muted-foreground">
          {" "}
          · {sign}
          {formatSGD(withGst(abs, gstRateBp))} incl.
        </span>
      )}
      {!gstApplicable && <span className="text-xs text-muted-foreground"> · no GST</span>}
    </span>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="mt-1.5">{children}</div>
      {hint && !error && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Check({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

function FormDialog({
  title,
  description,
  busy,
  submitLabel,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  description?: string;
  busy: boolean;
  submitLabel: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ===== Category =====

export function CategoryDialog({
  category,
  onClose,
}: {
  category: AdminCategory | null;
  onClose: () => void;
}) {
  const create = useServerFn(createMenuCategory);
  const update = useServerFn(updateMenuCategory);
  const { run, busy } = useMenuAction();
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [isActive, setActive] = useState(category?.isActive ?? true);
  const [error, setError] = useState<string>();

  const save = async () => {
    if (!name.trim()) return setError("Enter a name");
    const fields = { name: name.trim(), description: description.trim() || null, isActive };
    const r = await run(
      () =>
        category ? update({ data: { id: category.id, ...fields } }) : create({ data: fields }),
      category ? "Category saved" : "Category added",
    );
    if (r.ok) onClose();
  };

  return (
    <FormDialog
      title={category ? `Edit ${category.name}` : "Add category"}
      busy={busy}
      submitLabel={category ? "Save category" : "Add category"}
      onClose={onClose}
      onSubmit={save}
    >
      <Field id="cat-name" label="Category name" error={error}>
        <Input
          id="cat-name"
          value={name}
          maxLength={MENU_LIMITS.categoryName}
          onChange={(e) => {
            setName(e.target.value);
            setError(undefined);
          }}
        />
      </Field>
      <Field
        id="cat-description"
        label="Description (optional)"
        hint="Shown under the category on the customer menu."
      >
        <Textarea
          id="cat-description"
          rows={2}
          value={description}
          maxLength={MENU_LIMITS.categoryDescription}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <Check
        id="cat-active"
        label="Active"
        hint="Inactive categories and everything in them are hidden from customers."
        checked={isActive}
        onChange={setActive}
      />
    </FormDialog>
  );
}

// ===== Item =====

export function ItemDialog({
  item,
  categoryId,
  categories,
  gstRateBp,
  onClose,
}: {
  item: AdminItem | null;
  categoryId: string;
  categories: AdminCategory[];
  gstRateBp: number | null;
  onClose: () => void;
}) {
  const create = useServerFn(createMenuItem);
  const update = useServerFn(updateMenuItem);
  const { run, busy } = useMenuAction();
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [price, setPrice] = useState(item ? centsToInput(item.basePriceCents) : "");
  const [category, setCategory] = useState(item?.categoryId ?? categoryId);
  const [gstApplicable, setGst] = useState(item?.gstApplicable ?? true);
  const [isAvailable, setAvailable] = useState(item?.isAvailable ?? true);
  const [isActive, setActive] = useState(item?.isActive ?? true);
  const [minimum, setMinimum] = useState(String(item?.minimumQuantity ?? 1));
  const [errors, setErrors] = useState<{ name?: string; price?: string; minimum?: string }>({});
  const cents = parseDollars(price);
  const minimumQuantity = parseMinimumQuantity(minimum);

  const save = async () => {
    const next: typeof errors = {};
    if (!name.trim()) next.name = "Enter a name";
    if (cents === null) next.price = "Enter a price like 12.00 (before GST)";
    if (minimumQuantity === null) {
      next.minimum = `Enter a whole number from 1 to ${MAX_MINIMUM_QUANTITY}`;
    }
    setErrors(next);
    if (next.name || next.price || next.minimum || cents === null || minimumQuantity === null) {
      return;
    }
    const fields = {
      categoryId: category,
      name: name.trim(),
      description: description.trim() || null,
      basePriceCents: cents,
      gstApplicable,
      isActive,
      isAvailable,
      minimumQuantity,
    };
    const r = await run(
      () => (item ? update({ data: { id: item.id, ...fields } }) : create({ data: fields })),
      item ? "Item saved" : "Item added",
    );
    if (r.ok) onClose();
  };

  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : "Add item"}
      description="Prices are stored before GST; customers see the GST-inclusive price."
      busy={busy}
      submitLabel={item ? "Save item" : "Add item"}
      onClose={onClose}
      onSubmit={save}
    >
      <Field id="item-name" label="Item name" error={errors.name}>
        <Input
          id="item-name"
          value={name}
          maxLength={MENU_LIMITS.itemName}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field id="item-description" label="Description (optional)">
        <Textarea
          id="item-description"
          rows={2}
          value={description}
          maxLength={MENU_LIMITS.itemDescription}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <Field
        id="item-price"
        label="Base price before GST (S$)"
        error={errors.price}
        hint={
          cents !== null ? (
            gstApplicable && gstRateBp !== null ? (
              <span data-testid="item-price-incl">
                Customers see {formatSGD(withGst(cents, gstRateBp))} incl. GST
              </span>
            ) : !gstApplicable ? (
              "No GST is added to this item."
            ) : (
              "GST is added at checkout."
            )
          ) : (
            "Enter the amount before GST, e.g. 12.00."
          )
        }
      >
        <Input
          id="item-price"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder="12.00"
        />
      </Field>
      <Field
        id="item-min-qty"
        label="Minimum quantity"
        error={errors.minimum}
        hint={
          <span data-testid="item-min-qty-help">
            {MINIMUM_QUANTITY_HELP} Normal items: 1. A set meal sold for groups, e.g. 10.
          </span>
        }
      >
        <Input
          id="item-min-qty"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_MINIMUM_QUANTITY}
          step={1}
          className="w-32"
          value={minimum}
          onChange={(e) => setMinimum(e.target.value)}
        />
      </Field>
      <Field id="item-category" label="Category">
        <select
          id="item-category"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.isActive ? "" : " (inactive)"}
            </option>
          ))}
        </select>
      </Field>
      <div className="space-y-3">
        <Check
          id="item-gst"
          label="GST applies"
          hint="Untick only for items PU3 sells without GST."
          checked={gstApplicable}
          onChange={setGst}
        />
        <Check
          id="item-available"
          label="Available today"
          hint="Unticked items stay on the menu, shown as sold out."
          checked={isAvailable}
          onChange={setAvailable}
        />
        <Check
          id="item-active"
          label="Active"
          hint="Inactive items are hidden from customers."
          checked={isActive}
          onChange={setActive}
        />
      </div>
      {item && (
        <p className="text-xs text-muted-foreground">
          Changing the price or minimum quantity affects new orders only. Past orders keep what they
          were placed with.
        </p>
      )}
    </FormDialog>
  );
}

// ===== Modifier group =====

export function GroupDialog({
  group,
  item,
  onClose,
}: {
  group: AdminGroup | null;
  item: AdminItem;
  onClose: () => void;
}) {
  const create = useServerFn(createMenuGroup);
  const update = useServerFn(updateMenuGroup);
  const { run, busy } = useMenuAction();
  const [name, setName] = useState(group?.name ?? "");
  const [minSelect, setMin] = useState(String(group?.minSelect ?? 0));
  const [maxSelect, setMax] = useState(String(group?.maxSelect ?? 1));
  const [isActive, setActive] = useState(group?.isActive ?? true);
  const [error, setError] = useState<{ name?: string; range?: string }>({});
  const min = /^\d{1,2}$/.test(minSelect) ? Number(minSelect) : NaN;
  const max = /^\d{1,2}$/.test(maxSelect) ? Number(maxSelect) : NaN;

  const save = async () => {
    const next: typeof error = {};
    if (!name.trim()) next.name = "Enter a name";
    if (Number.isNaN(min) || Number.isNaN(max) || min > MAX_SELECT || max < 1 || max > MAX_SELECT) {
      next.range = `Use whole numbers: fewest 0–${MAX_SELECT}, most 1–${MAX_SELECT}.`;
    } else if (max < min) next.range = "The most choices can't be fewer than the fewest.";
    setError(next);
    if (next.name || next.range) return;
    const fields = { name: name.trim(), minSelect: min, maxSelect: max, isActive };
    const r = await run(
      () =>
        group
          ? update({ data: { id: group.id, ...fields } })
          : create({ data: { itemId: item.id, ...fields } }),
      group ? "Modifier group saved" : "Modifier group added",
    );
    if (r.ok) onClose();
  };

  return (
    <FormDialog
      title={group ? `Edit ${group.name}` : `Add modifier group to ${item.name}`}
      description="For example Protein (choose 1) or Add-ons (optional, up to 3)."
      busy={busy}
      submitLabel={group ? "Save group" : "Add group"}
      onClose={onClose}
      onSubmit={save}
    >
      <Field id="group-name" label="Group name" error={error.name}>
        <Input
          id="group-name"
          value={name}
          maxLength={MENU_LIMITS.groupName}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="group-min" label="Fewest choices" hint="0 makes it optional">
          <Input
            id="group-min"
            inputMode="numeric"
            value={minSelect}
            onChange={(e) => setMin(e.target.value)}
          />
        </Field>
        <Field id="group-max" label="Most choices">
          <Input
            id="group-max"
            inputMode="numeric"
            value={maxSelect}
            onChange={(e) => setMax(e.target.value)}
          />
        </Field>
      </div>
      {error.range ? (
        <p className="text-xs text-destructive" role="alert">
          {error.range}
        </p>
      ) : (
        !Number.isNaN(min) &&
        !Number.isNaN(max) &&
        max >= min &&
        max >= 1 && (
          <p className="text-xs text-muted-foreground" data-testid="group-rule">
            Customers see: {selectRule(min, max)}
          </p>
        )
      )}
      <Check
        id="group-active"
        label="Active"
        hint="Inactive groups aren't offered to customers."
        checked={isActive}
        onChange={setActive}
      />
    </FormDialog>
  );
}

// ===== Modifier option =====

export function OptionDialog({
  option,
  group,
  item,
  gstRateBp,
  onClose,
}: {
  option: AdminOption | null;
  group: AdminGroup;
  item: AdminItem;
  gstRateBp: number | null;
  onClose: () => void;
}) {
  const create = useServerFn(createMenuOption);
  const update = useServerFn(updateMenuOption);
  const { run, busy } = useMenuAction();
  const [name, setName] = useState(option?.name ?? "");
  const [price, setPrice] = useState(option ? centsToInput(option.priceDeltaCents) : "0.00");
  const [isActive, setActive] = useState(option?.isActive ?? true);
  const [errors, setErrors] = useState<{ name?: string; price?: string }>({});
  const cents = parseDollars(price, { allowNegative: true });

  const save = async () => {
    const next: typeof errors = {};
    if (!name.trim()) next.name = "Enter a name";
    if (cents === null) next.price = "Enter an amount like 2.00, 0 or -1.00 (before GST)";
    else if (item.basePriceCents + cents < 0)
      next.price = "This would make the item cost less than $0.";
    setErrors(next);
    if (next.name || next.price || cents === null) return;
    const fields = { name: name.trim(), priceDeltaCents: cents, isActive };
    const r = await run(
      () =>
        option
          ? update({ data: { id: option.id, ...fields } })
          : create({ data: { groupId: group.id, ...fields } }),
      option ? "Option saved" : "Option added",
    );
    if (r.ok) onClose();
  };

  return (
    <FormDialog
      title={option ? `Edit ${option.name}` : `Add option to ${group.name}`}
      busy={busy}
      submitLabel={option ? "Save option" : "Add option"}
      onClose={onClose}
      onSubmit={save}
    >
      <Field id="option-name" label="Option name" error={errors.name}>
        <Input
          id="option-name"
          value={name}
          maxLength={MENU_LIMITS.optionName}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field
        id="option-price"
        label="Price adjustment before GST (S$)"
        error={errors.price}
        hint={
          cents !== null && cents !== 0 && item.gstApplicable && gstRateBp !== null
            ? `Customers see ${cents < 0 ? "−" : "+"}${formatSGD(withGst(Math.abs(cents), gstRateBp))} incl. GST`
            : "0 for no extra charge; negative to reduce the price."
        }
      >
        <Input
          id="option-price"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </Field>
      <Check
        id="option-active"
        label="Active"
        hint="Inactive options aren't offered to customers."
        checked={isActive}
        onChange={setActive}
      />
    </FormDialog>
  );
}
