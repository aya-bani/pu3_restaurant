import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  itemWarnings,
  moveInOrder,
  selectRule,
  type AdminCategory,
  type AdminGroup,
  type AdminItem,
  type AdminOption,
  type MenuTable,
} from "@/lib/menu-admin";
import { deleteMenuEntry, reorderMenuRows, setMenuRowActive } from "@/lib/menu-admin.functions";
import { cn } from "@/lib/utils";
import {
  CategoryDialog,
  GroupDialog,
  ItemDialog,
  OptionDialog,
  PriceText,
  useMenuAction,
} from "./menu-dialogs";

type Editing =
  | { kind: "category"; category: AdminCategory | null }
  | { kind: "item"; item: AdminItem | null; categoryId: string }
  | { kind: "group"; group: AdminGroup | null; item: AdminItem }
  | { kind: "option"; option: AdminOption | null; group: AdminGroup; item: AdminItem };

type Removing = { table: MenuTable; id: string; name: string; note: string };

type Ctx = {
  gstRateBp: number | null;
  canSeeOrderHistory: boolean;
  busy: boolean;
  edit: (e: Editing) => void;
  remove: (r: Removing) => void;
  toggle: (table: MenuTable, id: string, name: string, isActive: boolean) => void;
  move: (
    table: MenuTable,
    siblings: { id: string; displayOrder: number }[],
    id: string,
    dir: "up" | "down",
  ) => void;
};

export function CatalogueEditor({
  categories,
  gstRateBp,
  canSeeOrderHistory,
}: {
  categories: AdminCategory[];
  gstRateBp: number | null;
  canSeeOrderHistory: boolean;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<Removing | null>(null);
  const setActive = useServerFn(setMenuRowActive);
  const reorder = useServerFn(reorderMenuRows);
  const del = useServerFn(deleteMenuEntry);
  const { run, busy } = useMenuAction();

  const ctx: Ctx = {
    gstRateBp,
    canSeeOrderHistory,
    busy,
    edit: setEditing,
    remove: setRemoving,
    toggle: (table, id, name, isActive) =>
      void run(
        () => setActive({ data: { table, id, isActive } }),
        `${name} ${isActive ? "activated" : "deactivated"}`,
      ),
    move: (table, siblings, id, dir) => {
      const changes = moveInOrder(siblings, id, dir);
      if (changes.length) void run(() => reorder({ data: { table, changes } }), "Order saved");
    },
  };

  const confirmRemove = async () => {
    if (!removing) return;
    const r = await run(
      () => del({ data: { table: removing.table, id: removing.id } }),
      `${removing.name} removed`,
    );
    if (r.ok) setRemoving(null);
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Prices are entered and stored <strong className="text-foreground">before GST</strong>.
          {gstRateBp !== null
            ? ` Customers see GST-inclusive prices (GST ${gstRateBp / 100}%).`
            : " Customers see GST-inclusive prices."}{" "}
          Deactivate rather than delete anything that may already be on past orders.
        </p>
        <Button onClick={() => setEditing({ kind: "category", category: null })}>
          <Plus className="size-4" aria-hidden="true" />
          Add category
        </Button>
      </div>

      {categories.length === 0 ? (
        <div
          className="rounded-lg border border-dashed border-border p-8 text-center"
          role="status"
        >
          <p className="text-lg font-semibold">The menu is empty</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Customers see “Our online menu is being prepared” until a category with an active item
            exists. Add a category, or load PU3's menu with Bulk import.
          </p>
        </div>
      ) : (
        <ol className="space-y-4">
          {categories.map((c) => (
            <CategoryCard key={c.id} category={c} siblings={categories} ctx={ctx} />
          ))}
        </ol>
      )}

      {editing?.kind === "category" && (
        <CategoryDialog category={editing.category} onClose={() => setEditing(null)} />
      )}
      {editing?.kind === "item" && (
        <ItemDialog
          item={editing.item}
          categoryId={editing.categoryId}
          categories={categories}
          gstRateBp={gstRateBp}
          onClose={() => setEditing(null)}
        />
      )}
      {editing?.kind === "group" && (
        <GroupDialog group={editing.group} item={editing.item} onClose={() => setEditing(null)} />
      )}
      {editing?.kind === "option" && (
        <OptionDialog
          option={editing.option}
          group={editing.group}
          item={editing.item}
          gstRateBp={gstRateBp}
          onClose={() => setEditing(null)}
        />
      )}

      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && !busy && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>{removing?.note}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
            <Button variant="destructive" onClick={confirmRemove} disabled={busy}>
              {busy ? "Removing…" : "Yes, remove"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Badge({ tone, children }: { tone: "muted" | "warn" | "info"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        tone === "muted" && "bg-muted text-muted-foreground",
        tone === "warn" && "bg-destructive/10 text-destructive",
        tone === "info" && "bg-brass/25 text-brass-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** Up / down / edit / activate / remove for one row. */
function RowActions({
  name,
  index,
  count,
  isActive,
  ctx,
  onUp,
  onDown,
  onEdit,
  onToggle,
  onRemove,
  removeDisabled,
}: {
  name: string;
  index: number;
  count: number;
  isActive: boolean;
  ctx: Ctx;
  onUp: () => void;
  onDown: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onRemove: () => void;
  removeDisabled?: string | undefined;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        size="icon"
        variant="ghost"
        className="size-8"
        aria-label={`Move ${name} up`}
        disabled={ctx.busy || index === 0}
        onClick={onUp}
      >
        <ArrowUp className="size-4" aria-hidden="true" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="size-8"
        aria-label={`Move ${name} down`}
        disabled={ctx.busy || index === count - 1}
        onClick={onDown}
      >
        <ArrowDown className="size-4" aria-hidden="true" />
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-8"
        aria-label={`Edit ${name}`}
        onClick={onEdit}
      >
        <Pencil className="size-3.5" aria-hidden="true" />
        Edit
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-8"
        aria-label={`${isActive ? "Deactivate" : "Activate"} ${name}`}
        disabled={ctx.busy}
        onClick={onToggle}
      >
        {isActive ? "Deactivate" : "Activate"}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="size-8 text-destructive hover:text-destructive"
        aria-label={`Remove ${name}`}
        title={removeDisabled ?? `Remove ${name}`}
        disabled={ctx.busy || Boolean(removeDisabled)}
        onClick={onRemove}
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

function CategoryCard({
  category: c,
  siblings,
  ctx,
}: {
  category: AdminCategory;
  siblings: AdminCategory[];
  ctx: Ctx;
}) {
  const index = siblings.findIndex((s) => s.id === c.id);
  const activeItems = c.items.filter((i) => i.isActive).length;
  return (
    <li
      className={cn("rounded-xl border border-border bg-card", !c.isActive && "opacity-80")}
      aria-label={`Category ${c.name}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {c.name}
            {!c.isActive && <Badge tone="muted">Inactive · hidden from customers</Badge>}
          </h2>
          {c.description && <p className="text-sm text-muted-foreground">{c.description}</p>}
          <p className="mt-0.5 text-xs text-muted-foreground">
            {c.items.length} item{c.items.length === 1 ? "" : "s"} · {activeItems} active
          </p>
        </div>
        <RowActions
          name={c.name}
          index={index}
          count={siblings.length}
          isActive={c.isActive}
          ctx={ctx}
          onUp={() => ctx.move("menu_categories", siblings, c.id, "up")}
          onDown={() => ctx.move("menu_categories", siblings, c.id, "down")}
          onEdit={() => ctx.edit({ kind: "category", category: c })}
          onToggle={() => ctx.toggle("menu_categories", c.id, c.name, !c.isActive)}
          onRemove={() =>
            ctx.remove({
              table: "menu_categories",
              id: c.id,
              name: c.name,
              note: "This removes the empty category for good. Deactivating it instead hides it from customers and can be undone.",
            })
          }
          removeDisabled={
            c.items.length > 0
              ? "Only an empty category can be removed. Move or remove its items, or deactivate it."
              : undefined
          }
        />
      </div>
      {c.items.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">No items yet.</p>
      ) : (
        <ol className="divide-y divide-border">
          {c.items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              siblings={c.items}
              categoryActive={c.isActive}
              ctx={ctx}
            />
          ))}
        </ol>
      )}
      <div className="border-t border-border p-3">
        <Button
          size="sm"
          variant="outline"
          onClick={() => ctx.edit({ kind: "item", item: null, categoryId: c.id })}
        >
          <Plus className="size-4" aria-hidden="true" />
          Add item to {c.name}
        </Button>
      </div>
    </li>
  );
}

function itemRemoveBlock(item: AdminItem, canSeeOrderHistory: boolean): string | undefined {
  if (!canSeeOrderHistory) {
    return "You can't see past orders, so this item can't be checked for order history. Deactivate it instead.";
  }
  if (item.orderedCount) {
    return `This item is on ${item.orderedCount} past order line${item.orderedCount === 1 ? "" : "s"}. Deactivate it instead.`;
  }
  return undefined;
}

function ItemRow({
  item,
  siblings,
  categoryActive,
  ctx,
}: {
  item: AdminItem;
  siblings: AdminItem[];
  categoryActive: boolean;
  ctx: Ctx;
}) {
  const [open, setOpen] = useState(false);
  const index = siblings.findIndex((s) => s.id === item.id);
  const warnings = itemWarnings(item);
  const shown = item.isActive && categoryActive;
  return (
    <li className="p-4" aria-label={`Item ${item.name}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {item.name}
            {!item.isActive && <Badge tone="muted">Inactive</Badge>}
            {item.isActive && !categoryActive && (
              <Badge tone="muted">Hidden (category inactive)</Badge>
            )}
            {!item.isAvailable && <Badge tone="info">Sold out</Badge>}
            {!item.gstApplicable && <Badge tone="info">No GST</Badge>}
            {item.minimumQuantity > 1 && (
              <span data-testid="item-minimum-badge">
                <Badge tone="info">Minimum {item.minimumQuantity} per order</Badge>
              </span>
            )}
            {item.orderedCount ? (
              <Badge tone="muted">
                On {item.orderedCount} past order{item.orderedCount === 1 ? "" : "s"}
              </Badge>
            ) : null}
          </p>
          {item.description && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{item.description}</p>
          )}
          <p className="mt-1 text-sm" data-testid="item-price">
            <PriceText
              cents={item.basePriceCents}
              gstApplicable={item.gstApplicable}
              gstRateBp={ctx.gstRateBp}
            />
          </p>
          {shown && warnings.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs text-destructive" role="alert">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </div>
        <RowActions
          name={item.name}
          index={index}
          count={siblings.length}
          isActive={item.isActive}
          ctx={ctx}
          onUp={() => ctx.move("menu_items", siblings, item.id, "up")}
          onDown={() => ctx.move("menu_items", siblings, item.id, "down")}
          onEdit={() => ctx.edit({ kind: "item", item, categoryId: item.categoryId })}
          onToggle={() => ctx.toggle("menu_items", item.id, item.name, !item.isActive)}
          onRemove={() =>
            ctx.remove({
              table: "menu_items",
              id: item.id,
              name: item.name,
              note: "This item has never been ordered. Removing it also removes its modifier groups and options. Deactivating it instead hides it from customers and can be undone.",
            })
          }
          removeDisabled={itemRemoveBlock(item, ctx.canSeeOrderHistory)}
        />
      </div>
      <button
        type="button"
        className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? (
          <ChevronDown className="size-4" aria-hidden="true" />
        ) : (
          <ChevronRight className="size-4" aria-hidden="true" />
        )}
        Modifiers for {item.name} ({item.groups.length})
      </button>
      {open && <ModifierEditor item={item} ctx={ctx} />}
    </li>
  );
}

function ModifierEditor({ item, ctx }: { item: AdminItem; ctx: Ctx }) {
  return (
    <div className="mt-2 space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      {item.groups.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No modifier groups. Add one for choices like protein or add-ons.
        </p>
      )}
      {item.groups.map((g, gi) => (
        <section
          key={g.id}
          aria-label={`Modifier group ${g.name}`}
          className="rounded-lg border border-border bg-card p-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              {g.name}
              <span className="font-normal text-muted-foreground">
                {selectRule(g.minSelect, g.maxSelect)}
              </span>
              {!g.isActive && <Badge tone="muted">Inactive</Badge>}
            </p>
            <RowActions
              name={g.name}
              index={gi}
              count={item.groups.length}
              isActive={g.isActive}
              ctx={ctx}
              onUp={() => ctx.move("menu_modifier_groups", item.groups, g.id, "up")}
              onDown={() => ctx.move("menu_modifier_groups", item.groups, g.id, "down")}
              onEdit={() => ctx.edit({ kind: "group", group: g, item })}
              onToggle={() => ctx.toggle("menu_modifier_groups", g.id, g.name, !g.isActive)}
              onRemove={() =>
                ctx.remove({
                  table: "menu_modifier_groups",
                  id: g.id,
                  name: g.name,
                  note: `This removes “${g.name}” and its ${g.options.length} option${g.options.length === 1 ? "" : "s"}. Past orders keep their own copy of the choices made. Deactivating it instead can be undone.`,
                })
              }
            />
          </div>
          <ol className="mt-2 divide-y divide-border">
            {g.options.map((o, oi) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  {o.name}
                  <PriceText
                    cents={o.priceDeltaCents}
                    gstApplicable={item.gstApplicable}
                    gstRateBp={ctx.gstRateBp}
                    delta
                  />
                  {!o.isActive && <Badge tone="muted">Inactive</Badge>}
                </p>
                <RowActions
                  name={o.name}
                  index={oi}
                  count={g.options.length}
                  isActive={o.isActive}
                  ctx={ctx}
                  onUp={() => ctx.move("menu_modifier_options", g.options, o.id, "up")}
                  onDown={() => ctx.move("menu_modifier_options", g.options, o.id, "down")}
                  onEdit={() => ctx.edit({ kind: "option", option: o, group: g, item })}
                  onToggle={() => ctx.toggle("menu_modifier_options", o.id, o.name, !o.isActive)}
                  onRemove={() =>
                    ctx.remove({
                      table: "menu_modifier_options",
                      id: o.id,
                      name: o.name,
                      note: "Past orders keep their own copy of this choice. Deactivating it instead can be undone.",
                    })
                  }
                />
              </li>
            ))}
          </ol>
          <Button
            size="sm"
            variant="ghost"
            className="mt-1"
            onClick={() => ctx.edit({ kind: "option", option: null, group: g, item })}
          >
            <Plus className="size-4" aria-hidden="true" />
            Add option to {g.name}
          </Button>
        </section>
      ))}
      <Button
        size="sm"
        variant="outline"
        onClick={() => ctx.edit({ kind: "group", group: null, item })}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add modifier group
      </Button>
    </div>
  );
}
