import { FOOD_STATUS_LABELS, FOOD_STATUS_TONES, type FoodOrderStatus } from "@/lib/food-orders";
import { cn } from "@/lib/utils";

const TONES = {
  good: "bg-primary/10 text-primary",
  warn: "bg-brass/30 text-brass-foreground",
  muted: "bg-muted text-muted-foreground",
  bad: "bg-destructive/10 text-destructive",
};

export function FoodStatusBadge({
  status,
  className,
}: {
  status: FoodOrderStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONES[FOOD_STATUS_TONES[status]],
        className,
      )}
    >
      {FOOD_STATUS_LABELS[status]}
    </span>
  );
}
