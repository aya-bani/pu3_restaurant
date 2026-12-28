import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AddressList } from "@/components/account/address-book";
import type { SavedAddress } from "@/lib/account";

const address = (over: Partial<SavedAddress>): SavedAddress => ({
  id: "a",
  label: "Home",
  recipientName: null,
  recipientPhone: null,
  address: "Blk 1 Test Road",
  postalCode: "521123",
  unitNumber: null,
  instructions: null,
  isDefault: false,
  createdAt: "2026-12-01T00:00:00Z",
  ...over,
});

const noop = () => {};

describe("saved address list", () => {
  const list = [
    address({ id: "home", label: "Home" }),
    address({
      id: "office",
      label: "Office",
      isDefault: true,
      unitNumber: "#08-45",
      recipientName: "Aisha",
      recipientPhone: "91234567",
      createdAt: "2026-12-02T00:00:00Z",
    }),
    address({ id: "gym", label: "Gym", createdAt: "2026-12-03T00:00:00Z" }),
  ];

  it("shows exactly one default, first, with no 'Set as default' button on it", () => {
    render(
      <AddressList
        addresses={list}
        busy={false}
        onEdit={noop}
        onDelete={noop}
        onMakeDefault={noop}
      />,
    );
    expect(screen.getAllByText("Default")).toHaveLength(1);
    const cards = screen.getAllByRole("article");
    expect(cards[0]).toHaveAccessibleName("Office, default address");
    expect(within(cards[0]!).queryByRole("button", { name: "Set as default" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Set as default" })).toHaveLength(2);
    expect(within(cards[0]!).getByText("Blk 1 Test Road, #08-45")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("For Aisha · 9123 4567")).toBeInTheDocument();
  });

  it("sends the chosen address to each action", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onMakeDefault = vi.fn();
    render(
      <AddressList
        addresses={list}
        busy={false}
        onEdit={onEdit}
        onDelete={onDelete}
        onMakeDefault={onMakeDefault}
      />,
    );
    const gym = screen.getByRole("article", { name: "Gym" });
    fireEvent.click(within(gym).getByRole("button", { name: "Edit" }));
    fireEvent.click(within(gym).getByRole("button", { name: "Set as default" }));
    fireEvent.click(within(gym).getByRole("button", { name: "Delete" }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: "gym" }));
    expect(onMakeDefault).toHaveBeenCalledWith(expect.objectContaining({ id: "gym" }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: "gym" }));
  });

  it("disables actions while saving and explains an empty list", () => {
    const { rerender } = render(
      <AddressList addresses={list} busy onEdit={noop} onDelete={noop} onMakeDefault={noop} />,
    );
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    rerender(
      <AddressList
        addresses={[]}
        busy={false}
        onEdit={noop}
        onDelete={noop}
        onMakeDefault={noop}
      />,
    );
    expect(screen.getByText(/No saved addresses yet/)).toBeInTheDocument();
  });
});
