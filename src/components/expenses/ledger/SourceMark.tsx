import { Monitor } from "lucide-react";
import { expenseSourceLabel, type ExpenseSource } from "@/lib/expense";
import { cn } from "@/components/ui/cn";
import { ICON_STROKE } from "@/components/ui/styles";
import TelegramLogo from "@/components/ui/TelegramLogo";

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
      {telegram ? <TelegramLogo aria-hidden="true" size={16} /> : <Monitor aria-hidden="true" size={12} strokeWidth={ICON_STROKE} />}
    </span>
  );
}
