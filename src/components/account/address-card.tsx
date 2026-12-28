import { Building2, Home, MapPin } from "lucide-react";
import type { ReactNode } from "react";

import { addressLines, formatSgPhone, type SavedAddress } from "@/lib/account";
import { cn } from "@/lib/utils";

function LabelIcon({ label }: { label: string }) {
  const Icon = label === "Home" ? Home : label === "Office" ? Building2 : MapPin;
  return <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />;
}

/**
 * One saved address. Used on the customer's account page and in the staff customer view,
 * and meant for a future "Deliver to saved address" choice at checkout.
 */
export function AddressCard({
  address,
  actions,
  className,
}: {
  address: SavedAddress;
  actions?: ReactNode;
  className?: string;
}) {
  const { line1, line2 } = addressLines(address);
  const recipient = [address.recipientName, formatSgPhone(address.recipientPhone)]
    .filter(Boolean)
    .join(" · ");
  return (
    <article
      aria-label={`${address.label}${address.isDefault ? ", default address" : ""}`}
      className={cn(
        "rounded-xl border bg-card p-4",
        address.isDefault ? "border-primary ring-1 ring-primary" : "border-border",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <LabelIcon label={address.label} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold break-words">{address.label}</h3>
            {address.isDefault && (
              <span className="rounded-full bg-brass/30 px-2 py-0.5 text-xs font-semibold text-brass-foreground">
                Default
              </span>
            )}
          </div>
          <p className="mt-1 text-sm break-words">{line1}</p>
          <p className="text-sm text-muted-foreground">{line2}</p>
          {recipient && <p className="mt-1 text-sm text-muted-foreground">For {recipient}</p>}
          {address.instructions && (
            <p className="mt-1 text-sm break-words text-muted-foreground">
              Note: {address.instructions}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="mt-3 flex flex-wrap gap-2 pl-8">{actions}</div>}
    </article>
  );
}
