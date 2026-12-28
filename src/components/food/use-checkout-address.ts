import { useEffect, useState } from "react";

import type { SavedAddress } from "@/lib/account";

// The Delivery address in checkout. A signed-in customer's saved address fills the address
// fields; they may then edit them for this order only. The fields are replaced only when a
// saved address is chosen (by the customer, or as the default once their addresses are known),
// never on an ordinary re-render or refetch. Guests always type the address.

/** The address fields of an order (the Stage 1 saved-address fields that an order uses). */
export type AddressFields = { address: string; postalCode: string; unitNumber: string };

export const EMPTY_ADDRESS: AddressFields = { address: "", postalCode: "", unitNumber: "" };

/** What a saved address puts in the checkout fields. */
export function savedAddressFields(a: SavedAddress): AddressFields {
  return { address: a.address, postalCode: a.postalCode, unitNumber: a.unitNumber ?? "" };
}

/** The address to select first: the default, else the first one listed. */
export function preferredAddress(addresses: readonly SavedAddress[]): SavedAddress | undefined {
  return addresses.find((a) => a.isDefault) ?? addresses[0];
}

const sameFields = (a: AddressFields, b: AddressFields) =>
  a.address.trim() === b.address.trim() &&
  a.postalCode.trim() === b.postalCode.trim() &&
  a.unitNumber.trim() === b.unitNumber.trim();

type Applied = { id: string; fields: AddressFields; instructions: string };

const appliedFrom = (a: SavedAddress): Applied => ({
  id: a.id,
  fields: savedAddressFields(a),
  instructions: a.instructions ?? "",
});

type State = {
  choice: string | null;
  fields: AddressFields;
  instructions: string;
  applied: Applied | null;
};

/**
 * Selects a saved address: its values replace the fields. Instructions the customer typed
 * themselves are kept; ones that came from the previously selected address (or none) follow
 * the newly selected address.
 */
function withSaved(s: State, a: SavedAddress): State {
  const keepTyped = s.instructions.trim() !== "" && s.instructions !== s.applied?.instructions;
  return {
    choice: a.id,
    fields: savedAddressFields(a),
    instructions: keepTyped ? s.instructions : (a.instructions ?? ""),
    applied: appliedFrom(a),
  };
}

export type CheckoutAddress = {
  /** A saved address id, "other" (typed by hand), or null while no saved address is chosen. */
  choice: string | null;
  fields: AddressFields;
  instructions: string;
  /** The saved address whose values are in the fields, if one is selected. */
  selected: SavedAddress | null;
  /** The customer changed the selected saved address's fields for this order. */
  edited: boolean;
  /** The saved address can be sent as is (by id): selected and not edited. */
  useSavedId: boolean;
  selectSaved: (id: string) => void;
  selectOther: () => void;
  setField: (name: keyof AddressFields, value: string) => void;
  setInstructions: (value: string) => void;
};

export function useCheckoutAddress(
  savedAddresses: readonly SavedAddress[],
  guest: boolean,
): CheckoutAddress {
  const [state, setState] = useState<State>(() => {
    const blank: State = {
      choice: guest ? "other" : null,
      fields: EMPTY_ADDRESS,
      instructions: "",
      applied: null,
    };
    const first = guest ? undefined : preferredAddress(savedAddresses);
    return first ? withSaved(blank, first) : blank;
  });

  // Saved addresses that arrive or change after the first render. Only resolves a selection
  // that is missing (nothing chosen yet, or the chosen address is gone) or refreshes an
  // unedited one whose saved values changed; a manual edit is never overwritten here.
  useEffect(() => {
    if (guest || savedAddresses.length === 0) return;
    setState((s) => {
      const current =
        s.choice && s.choice !== "other"
          ? savedAddresses.find((a) => a.id === s.choice)
          : undefined;
      const untouched = sameFields(s.fields, s.applied?.fields ?? EMPTY_ADDRESS);
      let next: SavedAddress | undefined;
      if (s.choice === null && untouched) next = preferredAddress(savedAddresses);
      else if (s.choice !== null && s.choice !== "other" && !current) {
        next = preferredAddress(savedAddresses);
      } else if (current && s.applied && untouched) {
        const fresh = appliedFrom(current);
        if (
          !sameFields(fresh.fields, s.applied.fields) ||
          fresh.instructions !== s.applied.instructions
        ) {
          next = current;
        }
      }
      return next ? withSaved(s, next) : s;
    });
  }, [savedAddresses, guest]);

  const selected =
    state.choice && state.choice !== "other"
      ? (savedAddresses.find((a) => a.id === state.choice) ?? null)
      : null;
  const edited = Boolean(
    selected && state.applied && !sameFields(state.fields, state.applied.fields),
  );

  return {
    choice: state.choice,
    fields: state.fields,
    instructions: state.instructions,
    selected,
    edited,
    useSavedId: Boolean(selected) && !edited,
    selectSaved: (id) => {
      const a = savedAddresses.find((x) => x.id === id);
      if (a) setState((s) => withSaved(s, a));
    },
    selectOther: () =>
      setState((s) => ({
        choice: "other",
        fields: EMPTY_ADDRESS,
        instructions: s.instructions === s.applied?.instructions ? "" : s.instructions,
        applied: null,
      })),
    setField: (name, value) => setState((s) => ({ ...s, fields: { ...s.fields, [name]: value } })),
    setInstructions: (value) => setState((s) => ({ ...s, instructions: value })),
  };
}
