import type { ReactNode } from "react";

import type { FoodPhoto } from "@/lib/food-photos";
import { cn } from "@/lib/utils";

/**
 * The opening band of a customer page: night green and batik on the left, one of PU3's dishes
 * on the right. Every public service page starts with this, so they read as one restaurant.
 */
export function PageHero({
  title,
  lead,
  photo,
  photoClassName,
  children,
}: {
  title: ReactNode;
  lead: ReactNode;
  photo: FoodPhoto;
  /** Extra classes for the photo, e.g. an object-position. */
  photoClassName?: string;
  /** Actions or a note under the lead. */
  children?: ReactNode;
}) {
  return (
    <section className="relative isolate overflow-hidden bg-night text-night-foreground">
      <div className="absolute inset-0 -z-10 bg-batik opacity-60" aria-hidden="true" />
      <div className="mx-auto max-w-6xl">
        <div className="px-4 py-10 sm:px-6 sm:py-14 md:flex md:min-h-88 md:w-1/2 md:flex-col md:justify-center md:py-16 md:pr-10">
          <h1 className="text-4xl leading-[1.05] font-medium sm:text-5xl lg:text-6xl">{title}</h1>
          <div className="mt-4 max-w-lg text-base leading-relaxed text-night-muted sm:text-lg">
            {lead}
          </div>
          {children && <div className="mt-7">{children}</div>}
        </div>
      </div>
      <div className="relative h-52 sm:h-64 md:absolute md:inset-y-0 md:right-0 md:-z-10 md:h-auto md:w-[52%]">
        <img
          src={photo.src}
          alt=""
          width={photo.width}
          height={photo.height}
          fetchPriority="high"
          decoding="async"
          className={cn("absolute inset-0 size-full object-cover", photoClassName)}
        />
        <div
          className="absolute inset-0 bg-linear-to-b from-night to-transparent to-35% md:bg-linear-to-r"
          aria-hidden="true"
        />
      </div>
    </section>
  );
}
