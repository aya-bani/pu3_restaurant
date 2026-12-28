import { cn } from "@/lib/utils";

/** The kawung flower (four batik seeds meeting at a point), used as PU3's small mark. */
export function KawungMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <g fill="currentColor">
        <ellipse cx="9.2" cy="9.2" rx="8" ry="4.3" transform="rotate(45 9.2 9.2)" />
        <ellipse cx="22.8" cy="9.2" rx="8" ry="4.3" transform="rotate(-45 22.8 9.2)" />
        <ellipse cx="9.2" cy="22.8" rx="8" ry="4.3" transform="rotate(-45 9.2 22.8)" />
        <ellipse cx="22.8" cy="22.8" rx="8" ry="4.3" transform="rotate(45 22.8 22.8)" />
      </g>
    </svg>
  );
}

/** PU3's name as set across the customer site and the Operations System. */
export function Wordmark({
  sub,
  tone = "light",
  className,
}: {
  sub: string;
  tone?: "light" | "night";
  className?: string;
}) {
  const night = tone === "night";
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <KawungMark className="size-7 shrink-0 text-brass" />
      <span className="flex min-w-0 flex-col">
        <span
          className={cn(
            "font-display text-xl leading-none font-semibold tracking-tight",
            night ? "text-night-foreground" : "text-primary",
          )}
        >
          PU3
        </span>
        <span
          className={cn(
            "mt-1 truncate text-xs leading-none font-medium",
            night ? "text-night-muted" : "text-muted-foreground",
          )}
        >
          {sub}
        </span>
      </span>
    </span>
  );
}
