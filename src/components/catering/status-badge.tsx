import {
  CUSTOMER_PAYMENT_LABELS,
  CUSTOMER_STATUS_LABELS,
  type CateringPaymentStatus,
  type CateringStatus,
} from "@/lib/catering";
import { cn } from "@/lib/utils";

const TONE: Record<CateringStatus, string> = {
  PENDING_REVIEW: "bg-secondary text-secondary-foreground",
  CORPORATE_REVIEW: "bg-secondary text-secondary-foreground",
  AWAITING_CUSTOMER: "bg-brass/30 text-brass-foreground",
  AWAITING_DEPOSIT: "bg-brass/30 text-brass-foreground",
  CONFIRMED: "bg-primary/10 text-primary",
  COMPLETED: "bg-primary/10 text-primary",
  DECLINED: "bg-muted text-muted-foreground",
  CANCELLED: "bg-muted text-muted-foreground",
};

const pill =
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap";

export function CateringStatusBadge({
  status,
  className,
}: {
  status: CateringStatus;
  className?: string;
}) {
  return (
    <span className={cn(pill, TONE[status], className)}>{CUSTOMER_STATUS_LABELS[status]}</span>
  );
}

export function CateringPaymentBadge({
  status,
  className,
}: {
  status: CateringPaymentStatus;
  className?: string;
}) {
  return (
    <span className={cn(pill, "bg-muted text-muted-foreground", className)}>
      {CUSTOMER_PAYMENT_LABELS[status]}
    </span>
  );
}
