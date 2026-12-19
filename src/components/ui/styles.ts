/**
 * Shared Ledger class strings. Primitives build on these so a page never
 * re-types a long class list: use the component when one exists, and these
 * helpers only for native elements (inputs, selects, plain links).
 */
import { cn } from "@/components/ui/cn";

/** Hover/press colour transition used by every interactive surface. */
export const transition = "transition-[background-color,border-color,color,box-shadow,transform,translate] duration-140 ease-out";

/** Visible focus ring for custom controls (native :focus-visible is global too). */
export const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** `focusRing` for a visual box placed right after an `sr-only` `peer` input that takes the focus. */
export const peerFocusRing =
  "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus";

/** A 24px minimum target (WCAG 2.5.8) for a small inline control. */
export const target24 = "inline-flex min-h-6 items-center";

/**
 * Form controls get the `control-line` border (>= 3:1, WCAG 1.4.11); hover raises contrast.
 * Focus is an opaque 2px blue (focus) ring outside the border, independent of the border colour, so it
 * still shows on an invalid (danger border) or auto-filled control.
 */
const control = cn(
  "rounded-control border border-control-line bg-surface text-sm text-ink placeholder:text-ink-3",
  "hover:border-ink-3 focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_rgb(var(--focus))]",
  "disabled:cursor-not-allowed disabled:bg-sunk disabled:text-ink-3",
  "aria-[invalid=true]:border-danger",
  transition
);

/** Text/number/date input, 44px tall. */
export const inputClass = cn(control, "h-11 w-full px-3");

/** Native select, 44px tall. */
export const selectClass = cn(control, "h-11 w-full cursor-pointer pl-3 pr-8");

/**
 * Narrow native select beside another control (the currency before an amount):
 * tighter padding and no `w-full`, so the caller sets its width.
 */
export const compactSelectClass = cn(control, "h-11 cursor-pointer pl-2 pr-6");

/** Multi-line textarea. */
export const textareaClass = cn(control, "min-h-[88px] w-full px-3 py-2.5 leading-normal");

/**
 * Fields that auto-fill set (AI extracted): tinted. The border stays `control-line`
 * (>= 3:1); the Field's "from receipt" aside says where the value came from.
 */
export const aiFilledClass = "!bg-accent-soft/50";

/** Ledger list row: hairline top rule and hover tint. */
export const rowClass = cn("border-t border-rule-2 hover:bg-hover", transition);

/** Selected row: soft pear fill with a 3px ink indicator (>= 3:1; pear alone is too light to mark it). */
export const rowSelectedClass = "!bg-accent-soft shadow-[inset_3px_0_0_rgb(var(--ink))]";

/** Inline text link in blue (Hum keeps pear for fills, never text). */
export const linkClass = cn(
  "font-medium text-link hover:text-ink",
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-link",
  transition
);

/**
 * Link-styled `<button>` (or a link that acts like one): 40px hit area, 13px text, icon gap.
 * A ghost Button's ink text can't be recoloured (cn has no tailwind-merge), so use this instead.
 */
export const textButtonClass = cn(linkClass, "inline-flex min-h-10 items-center gap-1.5 rounded-control text-[13px]");

/** Small inline link with a 24px minimum target (WCAG 2.5.8). */
export const inlineLinkClass = cn(linkClass, target24);

/**
 * Side padding of a panel's head, body and footer (`--panel-pad-x`); reuse it
 * for edge-to-edge rows inside a flush panel.
 */
export const panelPadX = "px-[var(--panel-pad-x)]";

/** Left side only of `panelPadX`, for rows whose trailing icon buttons sit closer to the edge. */
export const panelPadL = "pl-[var(--panel-pad-x)]";

/**
 * Side padding of ledger rows and their heads: `panelPadX`, or inside a trip
 * cluster (`nested`) 22px more on the left, so the rows indent under the trip.
 */
export function ledgerPad(nested = false): string {
  return nested ? "pl-[calc(var(--panel-pad-x)+22px)] pr-[var(--panel-pad-x)]" : panelPadX;
}

/** Ruled surface: 1px rule, 20px radius, no shadow. */
export const panelClass = "rounded-panel border border-rule bg-surface";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "ghost-danger";
export type ButtonSize = "sm" | "md";

/** Cream card stock: a hairline ring and the paper edge below. */
const creamStock = "stock grain bg-surface [--stock-ring:inset_0_0_0_1px_rgb(var(--rule))] [--stock-edge:var(--paper-edge)]";

const buttonVariants: Record<ButtonVariant, string> = {
  /** Pear card stock with its deeper pear edge: the page's one action. */
  primary: "stock grain bg-accent font-semibold text-accent-ink [--stock-edge:var(--accent-line)] hover:bg-accent-hover",
  secondary: cn(creamStock, "font-semibold text-ink hover:bg-hover"),
  ghost: "font-medium text-ink-2 hover:bg-tint-2 hover:text-ink",
  danger: cn(creamStock, "font-semibold text-danger hover:bg-danger-soft"),
  /** Quiet destructive control (delete icon in a row): ink until hovered. */
  "ghost-danger": "font-medium text-ink-2 hover:bg-danger-soft hover:text-danger",
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: "h-10 gap-1.5 px-3 text-[13px]",
  md: "h-11 gap-2 px-4 text-sm",
};

/** Class list for a Button; exported for the rare element that cannot be one. */
export function buttonClass({
  variant = "primary",
  size = "md",
  fullWidth = false,
}: { variant?: ButtonVariant; size?: ButtonSize; fullWidth?: boolean } = {}): string {
  return cn(
    "inline-flex shrink-0 cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-stock no-underline",
    // Card stock presses down (.stock); a ghost button, which has none, still gives a little.
    (variant === "ghost" || variant === "ghost-danger") && "active:scale-[0.98]",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    transition,
    focusRing,
    buttonVariants[variant],
    buttonSizes[size],
    fullWidth && "w-full"
  );
}

/** Square icon-only button. */
export function iconButtonClass({
  variant = "ghost",
  size = "md",
}: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  return cn(
    "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-control",
    (variant === "ghost" || variant === "ghost-danger") && "active:scale-[0.98]",
    "disabled:pointer-events-none disabled:opacity-50",
    transition,
    focusRing,
    buttonVariants[variant],
    size === "sm" ? "h-10 w-10" : "h-11 w-11"
  );
}

/** A panel, section or card title (h2/h3): 15px, medium, primary ink. */
export const sectionTitleClass = "text-[15px] font-medium text-ink";

/** A dashed prompt that invites an action (add a receipt, register assets, add expenses). */
export const dashedPromptClass = "border border-dashed border-control-line bg-tint";

/** Glyph tile sizes: box (px square, radius) and the icon inside it. */
export const GLYPH_SIZES = {
  sm: { box: "h-[26px] w-[26px] rounded-md", icon: 14 },
  md: { box: "h-7 w-7 rounded-md", icon: 15 },
  lg: { box: "h-8 w-8 rounded-lg", icon: 16 },
  xl: { box: "h-9 w-9 rounded-lg", icon: 18 },
} as const;

export type GlyphSize = keyof typeof GLYPH_SIZES;

/**
 * The neutral tile behind category, travel-type and asset icons: the icon
 * tells them apart, not colour. `muted` for the catch-all ("other", unknown).
 */
export function glyphTileClass(size: GlyphSize = "md", muted = false): string {
  return cn(
    "inline-flex shrink-0 items-center justify-center bg-sunk ring-1 ring-inset ring-rule-2",
    GLYPH_SIZES[size].box,
    muted ? "text-ink-3" : "text-ink-2"
  );
}

/** lucide-react stroke width used across the app. */
export const ICON_STROKE = 1.5;
