import { Monitor } from "lucide-react";
import { expenseSourceLabel, type ExpenseSource } from "@/lib/expense";
import { cn } from "@/components/ui/cn";
import { ICON_STROKE } from "@/components/ui/styles";

/** The Telegram logo (a paper plane in a circle), drawn in `currentColor`. */
export function TelegramLogo({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      className={className}
    >
      <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
    </svg>
  );
}

/**
 * Where an expense was added: the Telegram logo for the bot, a monitor for
 * the portal (the web app). Renders nothing for older expenses whose source
 * wasn't recorded. Sized like `PaymentMark`, to sit in a ledger sub-line.
 */
export default function SourceMark({
  source,
  decorative = false,
  className,
}: {
  source: ExpenseSource | string | null | undefined;
  /** The words beside it already name the source, so the mark stays visual. */
  decorative?: boolean;
  className?: string;
}) {
  const label = expenseSourceLabel(source);
  if (!label) return null;
  const telegram = source === "telegram";
  return (
    <span
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      title={label}
      data-source={source}
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center",
        // Telegram keeps its brand blue (the `telegram` token, darkened in light
        // mode for contrast) so the logo reads at a glance; the portal mark is
        // a neutral chip like the company payment mark.
        telegram ? "text-telegram" : "rounded-full bg-sunk text-ink-2 ring-1 ring-inset ring-rule",
        className
      )}
    >
      {telegram ? <TelegramLogo size={14} /> : <Monitor aria-hidden="true" size={12} strokeWidth={ICON_STROKE} />}
    </span>
  );
}
