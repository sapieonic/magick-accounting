import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { withPaise } from "@/components/ui/Money";
import { focusRing, transition } from "@/components/ui/styles";

interface TotalsSheetProps {
  /** `TotalsFigure`s; the first is usually the `lead`. */
  children: ReactNode;
  /** Names the region. Default "Totals". */
  "aria-label"?: string;
  className?: string;
}

/**
 * The page's totals on one cut pear sheet with a torn bottom edge (Hum): the
 * one loud surface on the page. Figures wrap evenly, the lead one widest.
 */
export default function TotalsSheet({ children, "aria-label": label = "Totals", className }: TotalsSheetProps) {
  return (
    <section aria-label={label} className={cn("torn-sheet", className)}>
      <div
        className={cn(
          "torn-sheet-body grain flex flex-wrap gap-x-6 gap-y-6 sm:gap-x-8 bg-accent px-5 pb-10 pt-6 text-accent-ink sm:px-7 sm:pt-7",
          // Blue focus on pear is ~1.5:1 in dark; every ring on the sheet is ink (12:1), in both themes.
          "[&_:focus-visible]:!outline-accent-ink"
        )}
      >
        {children}
      </div>
    </section>
  );
}

interface TotalsFigureProps {
  label: ReactNode;
  /** A pre-formatted amount (its paisa is set quieter) or a count. */
  value: ReactNode;
  /** One line under the figure: what it counts, or what's left out. */
  note?: ReactNode;
  /** A link or button that acts on the figure (e.g. "Review"). */
  action?: ReactNode;
  /** The large figure; use once per sheet, first. */
  lead?: boolean;
  className?: string;
}

/**
 * Tracking for the smaller figures, which run 22-34px: none under 24px, -0.02em
 * from 24px up (ledger.md), worked out from the figure's own size.
 */
const FIGURE_TRACKING = "tracking-[clamp(-0.02em,calc((24px_-_1em)*100),0em)]";

/**
 * One figure on a `TotalsSheet`. Figures never clip: they are nowrap and sized
 * from the figure's own width (container query units), so long totals shrink.
 */
export function TotalsFigure({ label, value, note, action, lead = false, className }: TotalsFigureProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1 [container-type:inline-size]",
        lead ? "basis-[340px] grow-[2]" : "basis-[120px] grow",
        className
      )}
    >
      <span className="text-sm text-accent-ink/80">{label}</span>
      <span
        className={cn(
          "figure font-semibold",
          lead ? "text-[clamp(32px,14cqi,52px)] tracking-[-0.02em]" : cn("text-[clamp(22px,15cqi,34px)]", FIGURE_TRACKING)
        )}
      >
        {withPaise(value)}
      </span>
      {note && (
        <span data-figure-note="" className="text-sm leading-5 text-accent-ink/80">
          {note}
        </span>
      )}
      {action && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{action}</div>}
    </div>
  );
}

/**
 * The text-link look for actions on the sheet: ink, underlined, 40px target.
 * Pear behind blue text would fail contrast, so links on the sheet stay ink.
 */
export const totalsLinkClass = cn(
  "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-control text-sm font-semibold text-accent-ink underline decoration-2 underline-offset-[3px] hover:decoration-[3px]",
  transition,
  focusRing
);

/**
 * The one loud pill on the sheet (coral card stock): for the figure that needs
 * a look, e.g. "See why" on rejected expenses.
 */
export const totalsLoudClass = cn(
  "stock grain mb-1 inline-flex min-h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-cat-coral px-4 text-sm font-semibold text-cat-coral-ink",
  "[--stock-edge:var(--cat-coral-edge)] transition-[translate,box-shadow] duration-140",
  focusRing
);
