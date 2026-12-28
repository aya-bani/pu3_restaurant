import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";

import type { SessionState } from "@/components/use-session-state";
import { adminForCustomerPath, isStaffDevice, rememberStaffDevice } from "@/lib/staff-links";

/**
 * For signed-in staff looking at the customer site: a slim bar back to the matching staff
 * section. Customers never see it. It is a shortcut only; the admin pages check access.
 */
export function StaffBar({ session }: { session: SessionState }) {
  const [target, setTarget] = useState<ReturnType<typeof adminForCustomerPath> | null>(null);

  useEffect(() => {
    if (session === "signed-out") rememberStaffDevice(false);
    setTarget(
      session === "signed-in" && isStaffDevice()
        ? adminForCustomerPath(window.location.pathname)
        : null,
    );
  }, [session]);

  if (!target) return null;
  return (
    <aside aria-label="Staff shortcut" className="bg-brass text-brass-foreground">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2 text-sm sm:px-6">
        <p className="truncate font-medium">Staff view of the customer site</p>
        <Link
          to={target.to}
          className="inline-flex shrink-0 items-center gap-1 font-bold underline-offset-4 hover:underline"
        >
          {target.label}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </aside>
  );
}
