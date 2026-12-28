import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, FileUp } from "lucide-react";
import { useState, type ChangeEvent } from "react";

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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { importMenuCsv, previewMenuCsv } from "@/lib/menu-admin.functions";
import {
  IMPORT_COLUMN_HELP,
  MAX_IMPORT_BYTES,
  MENU_IMPORT_EXAMPLE,
  type ImportPreview,
  type ImportSummary,
} from "@/lib/menu-import";
import { formatSGD } from "@/lib/tingkat";
import { cn } from "@/lib/utils";
import { MENU_CATALOGUE_KEY } from "./menu-dialogs";

type Plan = Extract<ImportPreview, { allowed: true }>;

function downloadExample() {
  const blob = new Blob([MENU_IMPORT_EXAMPLE + "\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "pu3-menu-import-example.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Paste or choose a CSV, preview what would change, choose what happens to items that already
 * exist, then confirm. Nothing is written until staff confirm, and the server checks the file
 * again when they do.
 */
export function MenuImport() {
  const qc = useQueryClient();
  const preview = useServerFn(previewMenuCsv);
  const apply = useServerFn(importMenuCsv);
  const [csv, setCsv] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [updateKeys, setUpdateKeys] = useState<Set<string>>(new Set());
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const reset = (text: string) => {
    setCsv(text);
    setPlan(null);
    setUpdateKeys(new Set());
    setChecked(false);
    setError(null);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setError("That file is too large (500 KB at most).");
      return;
    }
    reset(await file.text());
    setSummary(null);
  };

  const runPreview = async () => {
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const r = await preview({ data: { csv } });
      if (!r.allowed) setError("You need “Manage settings” to import a menu.");
      else {
        setPlan(r);
        setUpdateKeys(new Set());
        setChecked(false);
      }
    } catch {
      setError("The preview didn't load. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    setBusy(true);
    try {
      const r = await apply({ data: { csv, updateKeys: [...updateKeys], confirm: true } });
      if (!r.ok) setError(r.message);
      else {
        setSummary(r.summary);
        setPlan(null);
        setCsv("");
        await qc.invalidateQueries({ queryKey: MENU_CATALOGUE_KEY });
        await qc.invalidateQueries({ queryKey: ["food-menu"] });
      }
    } catch {
      setError("The import didn't finish. Check the catalogue before trying again.");
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const newItems = plan?.items.filter((i) => i.status === "new") ?? [];
  const duplicates = plan?.items.filter((i) => i.status === "duplicate") ?? [];
  const toUpdate = duplicates.filter((d) => updateKeys.has(d.key)).length;
  const writes = newItems.length + toUpdate;
  const canImport = plan !== null && plan.errors.length === 0 && writes > 0 && checked && !busy;

  return (
    <div className="space-y-6">
      {summary && <ImportResult summary={summary} />}

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 className="text-lg font-semibold">1. Your menu file</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A CSV with one row per item, or one row per modifier option of an item. Prices are in
          dollars <strong className="text-foreground">before GST</strong>. Nothing is saved until
          you confirm.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={downloadExample}>
            <Download className="size-4" aria-hidden="true" />
            Download example CSV
          </Button>
          <Button type="button" variant="outline" asChild>
            <label className="cursor-pointer">
              <FileUp className="size-4" aria-hidden="true" />
              Choose CSV file
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} />
            </label>
          </Button>
        </div>
        <div className="mt-3">
          <Label htmlFor="menu-csv">Or paste the CSV here</Label>
          <Textarea
            id="menu-csv"
            className="mt-1.5 font-mono text-xs"
            rows={8}
            value={csv}
            spellCheck={false}
            onChange={(e) => reset(e.target.value)}
            placeholder={MENU_IMPORT_EXAMPLE.split("\n").slice(0, 3).join("\n")}
          />
        </div>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium">Column format</summary>
          <table className="mt-2 w-full text-left text-xs">
            <tbody className="divide-y divide-border">
              {IMPORT_COLUMN_HELP.map((c) => (
                <tr key={c.column}>
                  <th className="py-1.5 pr-3 font-mono font-medium whitespace-nowrap">
                    {c.column}
                  </th>
                  <td className="py-1.5 text-muted-foreground">{c.help}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        {error && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button className="mt-4" onClick={runPreview} disabled={busy || !csv.trim()}>
          {busy && !plan ? "Checking…" : "Preview import"}
        </Button>
      </section>

      {plan && (
        <section
          className="rounded-xl border border-border bg-card p-4 sm:p-5"
          aria-label="Import preview"
        >
          <h2 className="text-lg font-semibold">2. Preview</h2>
          <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-4" data-testid="import-counts">
            <li>
              <span className="block text-2xl font-semibold">{plan.rowCount}</span> rows read
            </li>
            <li>
              <span className="block text-2xl font-semibold">{newItems.length}</span> new items
            </li>
            <li>
              <span className="block text-2xl font-semibold">{duplicates.length}</span> already on
              the menu
            </li>
            <li>
              <span className="block text-2xl font-semibold">{plan.errors.length}</span> errors
            </li>
          </ul>

          {plan.errors.length > 0 && (
            <div className="mt-4" role="alert" data-testid="import-errors">
              <p className="text-sm font-semibold text-destructive">
                Fix these rows and preview again. Nothing will be imported while any row has an
                error.
              </p>
              <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm">
                {plan.errors.map((e, i) => (
                  <li key={i}>
                    <span className="font-mono text-xs text-muted-foreground">
                      {e.row ? `Row ${e.row}` : "File"}
                    </span>{" "}
                    {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {plan.newCategories.length > 0 && (
            <p className="mt-4 text-sm">
              New categories: <strong>{plan.newCategories.join(", ")}</strong>
            </p>
          )}

          {newItems.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold">New items</h3>
              <div className="mt-1 overflow-x-auto">
                <table className="w-full min-w-[32rem] text-sm" data-testid="import-new">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1.5 pr-3">Category</th>
                      <th className="py-1.5 pr-3">Item</th>
                      <th className="py-1.5 pr-3 text-right">Price before GST</th>
                      <th className="py-1.5 pr-3 text-right">Minimum</th>
                      <th className="py-1.5 pr-3">Modifiers</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {newItems.map((i) => (
                      <tr key={i.key}>
                        <td className="py-1.5 pr-3">{i.category}</td>
                        <td className="py-1.5 pr-3 font-medium">
                          {i.name}
                          {!i.gstApplicable && (
                            <span className="text-xs text-muted-foreground"> · no GST</span>
                          )}
                          {!i.isAvailable && (
                            <span className="text-xs text-muted-foreground"> · sold out</span>
                          )}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">
                          {formatSGD(i.basePriceCents)}
                        </td>
                        <td
                          className={cn(
                            "py-1.5 pr-3 text-right tabular-nums",
                            i.minimumQuantity > 1 && "font-semibold",
                          )}
                          data-testid="import-new-minimum"
                        >
                          {i.minimumQuantity}
                        </td>
                        <td className="py-1.5 pr-3 text-xs text-muted-foreground">
                          {i.groups.map((g) => `${g.name} (${g.options.length})`).join(", ") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {duplicates.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold">Already on the menu</h3>
              <p className="text-xs text-muted-foreground">
                These are skipped unless you tick them. Updating sets the description, price, GST,
                availability and minimum quantity from the file (a blank minimum means 1) and adds
                or reprices the modifiers it lists; nothing is removed or deactivated.
              </p>
              <ul className="mt-2 divide-y divide-border text-sm" data-testid="import-duplicates">
                {duplicates.map((d) => (
                  <li key={d.key} className="py-2">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={updateKeys.has(d.key)}
                        onChange={(e) => {
                          const next = new Set(updateKeys);
                          if (e.target.checked) next.add(d.key);
                          else next.delete(d.key);
                          setUpdateKeys(next);
                          setChecked(false);
                        }}
                        aria-label={`Update ${d.name} in ${d.category}`}
                      />
                      <span>
                        <span className="font-medium">
                          {d.category} › {d.name}
                        </span>{" "}
                        <span className="text-xs text-muted-foreground">
                          {updateKeys.has(d.key) ? "will be updated" : "will be skipped"} · now{" "}
                          {formatSGD(d.existingPriceCents ?? 0)}, file {formatSGD(d.basePriceCents)}{" "}
                          (before GST)
                        </span>
                        {d.existingMinimumQuantity !== null &&
                          d.existingMinimumQuantity !== d.minimumQuantity && (
                            <span
                              className="mt-1 block w-fit rounded bg-brass/25 px-1.5 py-0.5 text-xs font-semibold"
                              data-testid="import-minimum-change"
                            >
                              Minimum quantity changes: {d.existingMinimumQuantity} →{" "}
                              {d.minimumQuantity}
                            </span>
                          )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {plan.errors.length === 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <h2 className="text-lg font-semibold">3. Confirm</h2>
              {writes === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Nothing to import: every item is already on the menu and none is ticked for
                  update.
                </p>
              ) : (
                <>
                  <label className="mt-2 flex cursor-pointer items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-primary"
                      checked={checked}
                      onChange={(e) => setChecked(e.target.checked)}
                    />
                    <span>
                      I've checked the preview. Add {newItems.length} new item
                      {newItems.length === 1 ? "" : "s"}
                      {toUpdate ? ` and update ${toUpdate}` : ""}; prices are before GST.
                    </span>
                  </label>
                  <Button
                    className="mt-3"
                    disabled={!canImport}
                    onClick={() => setConfirming(true)}
                  >
                    Import {writes} item{writes === 1 ? "" : "s"}
                  </Button>
                </>
              )}
            </div>
          )}
        </section>
      )}

      <AlertDialog open={confirming} onOpenChange={(o) => !o && !busy && setConfirming(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import into the live menu?</AlertDialogTitle>
            <AlertDialogDescription>
              {newItems.length} new item{newItems.length === 1 ? "" : "s"}
              {plan?.newCategories.length
                ? `, ${plan.newCategories.length} new categor${plan.newCategories.length === 1 ? "y" : "ies"}`
                : ""}
              {toUpdate ? `, ${toUpdate} updated` : ""}. New items are active, so customers can
              order them straight away.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Not yet</AlertDialogCancel>
            <Button onClick={runImport} disabled={busy}>
              {busy ? "Importing…" : "Yes, import"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ImportResult({ summary: s }: { summary: ImportSummary }) {
  return (
    <section
      className="rounded-xl border border-primary/40 bg-primary/5 p-4"
      role="status"
      data-testid="import-summary"
    >
      <h2 className="font-semibold">
        {s.failures.length ? "Import finished with problems" : "Import complete"}
      </h2>
      <p className="mt-1 text-sm">
        {s.itemsCreated} item{s.itemsCreated === 1 ? "" : "s"} added, {s.itemsUpdated} updated,{" "}
        {s.itemsSkipped} skipped · {s.categoriesCreated} categor
        {s.categoriesCreated === 1 ? "y" : "ies"} added · {s.groupsCreated} modifier group
        {s.groupsCreated === 1 ? "" : "s"} and {s.optionsCreated} option
        {s.optionsCreated === 1 ? "" : "s"} added, {s.optionsUpdated} option price
        {s.optionsUpdated === 1 ? "" : "s"} changed.
      </p>
      {s.failures.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm text-destructive">
          {s.failures.map((f, i) => (
            <li key={i}>
              {f.item}: {f.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
