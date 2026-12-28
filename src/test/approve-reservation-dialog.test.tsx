import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApproveReservationDialog } from "@/components/admin/approve-reservation-dialog";

const request = {
  name: "Farah Lim",
  reference: "PU3R-REVW2345",
  date: "2026-12-18",
  startTime: "19:00",
  pax: 30,
  isLinkedCustomer: false,
  mobile: "91234567",
  email: "farah@example.com",
};

// The detail page's Approve button opens this dialog; the approval call is passed in.
function Harness({ onApprove }: { onApprove: (note: string | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Approve</button>
      <ApproveReservationDialog
        reservation={request}
        open={open}
        origin="https://pu3.example"
        pending={false}
        error={null}
        onOpenChange={setOpen}
        onApprove={onApprove}
      />
    </>
  );
}

const finalButton = () =>
  screen.getByRole("button", { name: "Approve & Start 15-Min Deposit Window" });

let writeText: ReturnType<typeof vi.fn>;
beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

describe("approving a pending review request", () => {
  it("opens a warning dialog instead of approving straight away", () => {
    const onApprove = vi.fn();
    render(<Harness onApprove={onApprove} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Approving this request starts the customer's 15-minute deposit window immediately.",
    );
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("can't approve until staff confirm they've contacted the customer", () => {
    const onApprove = vi.fn();
    render(<Harness onApprove={onApprove} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(finalButton()).toBeDisabled();
    fireEvent.click(finalButton());
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("offers a copyable message with the booking's real details and a safe link", () => {
    render(<Harness onApprove={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    const message = (screen.getByLabelText("Message for the customer") as HTMLTextAreaElement)
      .value;
    expect(message).toContain("Hi Farah Lim");
    expect(message).toContain("PU3R-REVW2345");
    expect(message).toContain("Friday, 18 December 2026 at 7:00 PM for 30 guests");
    expect(message).toContain("A $50 deposit is required");
    const url = message.match(/https:\/\/\S+/)?.[0];
    expect(url).toBe("https://pu3.example/reservation?ref=PU3R-REVW2345");
    expect(url).not.toMatch(/91234567|farah@example\.com|token/);

    fireEvent.click(screen.getByRole("button", { name: /Copy message/ }));
    expect(writeText).toHaveBeenCalledWith(message);
  });

  it("approves normally once acknowledged, passing any staff note", () => {
    const onApprove = vi.fn();
    render(<Harness onApprove={onApprove} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    fireEvent.change(screen.getByLabelText("Staff note (optional)"), {
      target: { value: " Called at 3pm " },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "I have contacted the customer." }));
    expect(finalButton()).toBeEnabled();
    fireEvent.click(finalButton());
    expect(onApprove).toHaveBeenCalledWith("Called at 3pm");
  });

  it("starts unacknowledged every time it opens", () => {
    render(<Harness onApprove={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "I have contacted the customer." }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(
      screen.getByRole("checkbox", { name: "I have contacted the customer." }),
    ).not.toBeChecked();
    expect(finalButton()).toBeDisabled();
  });
});
