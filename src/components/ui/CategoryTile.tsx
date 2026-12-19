import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { focusRing } from "@/components/ui/styles";

/** The five card-stock hues a category can take (Hum). */
export const CATEGORY_HUES = ["blue", "coral", "mint", "pear", "sand"] as const;
export type CategoryHue = (typeof CATEGORY_HUES)[number];

/**
 * The hue for a category id: a stable hash (FNV-1a) of the id, so a category
 * keeps its colour on every page, in every session, whatever order the
 * categories load in. No id (uncategorised) is sand, the quietest hue.
 * Client-safe.
 */
export function categoryHue(id: string | null | undefined): CategoryHue {
  if (!id) return "sand";
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return CATEGORY_HUES[(hash >>> 0) % CATEGORY_HUES.length];
}

/* Literal class lists, so Tailwind generates them. */
const HUE: Record<CategoryHue, { fill: string; edge: string; stock: string }> = {
  blue: {
    fill: "bg-cat-blue text-cat-blue-ink",
    edge: "shadow-[0_3px_0_rgb(var(--cat-blue-edge))]",
    stock: "[--stock-edge:var(--cat-blue-edge)]",
  },
  coral: {
    fill: "bg-cat-coral text-cat-coral-ink",
    edge: "shadow-[0_3px_0_rgb(var(--cat-coral-edge))]",
    stock: "[--stock-edge:var(--cat-coral-edge)]",
  },
  mint: {
    fill: "bg-cat-mint text-cat-mint-ink",
    edge: "shadow-[0_3px_0_rgb(var(--cat-mint-edge))]",
    stock: "[--stock-edge:var(--cat-mint-edge)]",
  },
  pear: {
    fill: "bg-cat-pear text-cat-pear-ink",
    edge: "shadow-[0_3px_0_rgb(var(--cat-pear-edge))]",
    stock: "[--stock-edge:var(--cat-pear-edge)]",
  },
  sand: {
    fill: "bg-cat-sand text-cat-sand-ink",
    edge: "shadow-[0_3px_0_rgb(var(--cat-sand-edge))]",
    stock: "[--stock-edge:var(--cat-sand-edge)]",
  },
};

interface CategoryTileProps {
  /** The category's name, printed on the tile. */
  name: ReactNode;
  /** Picks the hue (`categoryHue`); null or missing is sand. */
  categoryId?: string | null;
  /** A quieter figure after the name, e.g. "42%". */
  share?: ReactNode;
  /**
   * Makes the tile a card-stock toggle button (40px, presses down), e.g. a
   * filter. Without it the tile is a static 28px label (ledger rows).
   */
  onClick?: () => void;
  /** With `onClick`: the toggle's state (aria-pressed). */
  pressed?: boolean;
  /** With `onClick`: an accessible name when the visible text isn't enough. */
  "aria-label"?: string;
  title?: string;
  className?: string;
}

/**
 * A category as a cut card-stock tile in its own hue (Hum): a static label in
 * ledger rows, or with `onClick` a pressable toggle (the "Where it went" row).
 * The colour only tells categories apart; the name always says which.
 */
export default function CategoryTile({
  name,
  categoryId,
  share,
  onClick,
  pressed,
  "aria-label": ariaLabel,
  title,
  className,
}: CategoryTileProps) {
  const hue = HUE[categoryHue(categoryId)];
  const content = (
    <>
      <span className="ell min-w-0">{name}</span>
      {share != null && <span className="num shrink-0 font-medium">{share}</span>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={pressed}
        aria-label={ariaLabel}
        title={title}
        className={cn(
          // The 4px edge sits under the tile, so it keeps that much room below.
          "stock grain mb-1 inline-flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-control px-4 text-sm font-semibold",
          "transition-[translate,box-shadow] duration-140",
          // Picked: an ink ring inside the edge, so it never relies on colour alone (aria-pressed says it too).
          pressed && "[--stock-ring:inset_0_0_0_2px_rgb(var(--ink))]",
          hue.fill,
          hue.stock,
          focusRing,
          className
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      title={title}
      className={cn(
        "grain mb-[3px] inline-flex min-h-7 max-w-full items-center gap-2 rounded-[10px] px-3 text-[13px] font-semibold",
        hue.fill,
        hue.edge,
        className
      )}
    >
      {content}
    </span>
  );
}
