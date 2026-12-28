import {
  STATUS_LABELS,
  STATUS_TONES,
  type ReservationStatus,
  type StatusTone,
} from "@/lib/reservations";
import { cn } from "@/lib/utils";

const TONE_CLASSES: Record<StatusTone, string> = {
  good: "bg-primary/10 text-primary",
  action: "bg-brass/30 text-brass-foreground",
  waiting: "bg-secondary text-secondary-foreground",
  closed: "bg-muted text-muted-foreground",
  info: "bg-brass/15 text-brass-foreground",
};

export function ReservationStatusBadge({
  status,
  className,
}: {
  status: ReservationStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONE_CLASSES[STATUS_TONES[status]],
        className,
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
