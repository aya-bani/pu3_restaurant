import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { sortAddresses, type SavedAddress } from "@/lib/account";
import {
  addAddress,
  deleteAddress,
  setDefaultAddress,
  updateAddress,
} from "@/lib/account.functions";
import { AddressCard } from "./address-card";
import { AddressForm, type AddressFormValues } from "./address-form";

export const MY_ACCOUNT_KEY = ["my-account"] as const;

/** The list on its own, so it can be reused and tested without the server. */
export function AddressList({
  addresses,
  busy,
  onEdit,
  onDelete,
  onMakeDefault,
}: {
  addresses: readonly SavedAddress[];
  busy: boolean;
  onEdit: (address: SavedAddress) => void;
  onDelete: (address: SavedAddress) => void;
  onMakeDefault: (address: SavedAddress) => void;
}) {
  if (addresses.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        No saved addresses yet. Add one to check out faster later.
      </p>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {sortAddresses(addresses).map((a) => (
        <li key={a.id}>
          <AddressCard
            address={a}
            className="h-full"
            actions={
              <>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit(a)}>
                  Edit
                </Button>
                {!a.isDefault && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onMakeDefault(a)}
                  >
                    Set as default
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={() => onDelete(a)}
                >
                  Delete
                </Button>
              </>
            }
          />
        </li>
      ))}
    </ul>
  );
}

export function AddressBook({ addresses }: { addresses: readonly SavedAddress[] }) {
  const queryClient = useQueryClient();
  const add = useServerFn(addAddress);
  const update = useServerFn(updateAddress);
  const makeDefault = useServerFn(setDefaultAddress);
  const remove = useServerFn(deleteAddress);

  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [deleting, setDeleting] = useState<SavedAddress | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: MY_ACCOUNT_KEY });

  const save = useMutation({
    mutationFn: async (values: AddressFormValues) => {
      if (editing === "new") return add({ data: values });
      if (editing) return update({ data: { ...values, id: editing.id } });
      return { ok: false as const, message: "Nothing to save." };
    },
    onSuccess: (result) => {
      if (!result.ok) {
        setFormError(result.message);
        return;
      }
      toast.success(editing === "new" ? "Address saved" : "Address updated");
      setEditing(null);
    },
    onError: () => setFormError("We couldn't save this address. Please try again."),
    onSettled: refresh,
  });

  const defaultMutation = useMutation({
    mutationFn: (id: string) => makeDefault({ data: { id } }),
    onSuccess: (result) =>
      result.ok ? toast.success("Default address updated") : toast.error(result.message),
    onError: () => toast.error("We couldn't change your default address. Please try again."),
    onSettled: refresh,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: (result) => {
      if (result.ok) toast.success("Address deleted");
      else toast.error(result.message);
      setDeleting(null);
    },
    onError: () => toast.error("We couldn't delete this address. Please try again."),
    onSettled: refresh,
  });

  const busy = save.isPending || defaultMutation.isPending || deleteMutation.isPending;
  const open = (target: SavedAddress | "new") => {
    setFormError(null);
    setEditing(target);
  };

  return (
    <section aria-labelledby="addresses-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="addresses-heading" className="text-xl font-semibold">
            Saved addresses
          </h2>
          <p className="text-sm text-muted-foreground">
            Your default address is picked first when you order for delivery.
          </p>
        </div>
        <Button onClick={() => open("new")} disabled={busy}>
          <Plus className="size-4" aria-hidden="true" />
          Add address
        </Button>
      </div>

      <div className="mt-4">
        <AddressList
          addresses={addresses}
          busy={busy}
          onEdit={(a) => open(a)}
          onDelete={(a) => setDeleting(a)}
          onMakeDefault={(a) => defaultMutation.mutate(a.id)}
        />
      </div>

      <Dialog
        open={editing !== null}
        onOpenChange={(o) => !o && !save.isPending && setEditing(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add an address" : "Edit address"}</DialogTitle>
            <DialogDescription>Delivery addresses in Singapore.</DialogDescription>
          </DialogHeader>
          {editing !== null && (
            <AddressForm
              key={editing === "new" ? "new" : editing.id}
              existing={editing === "new" ? null : editing}
              offerDefault={editing === "new" ? addresses.length > 0 : !editing.isDefault}
              busy={save.isPending}
              serverError={formError}
              onCancel={() => setEditing(null)}
              onSubmit={(values) => {
                setFormError(null);
                save.mutate(values);
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleting?.label}"?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.isDefault && addresses.length > 1
                ? "This is your default address. Another saved address will become your default."
                : "This address will be removed from your account."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deleting) deleteMutation.mutate(deleting.id);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
