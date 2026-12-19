"use client";

import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/components/ui/cn";
import { focusRing, transition } from "@/components/ui/styles";

export interface PillOption<T extends string> {
  value: T;
  label: string;
  /** A count after the label; leave it out when no true figure is known. */
  count?: number;
}

interface PillGroupProps<T extends string> {
  options: PillOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group, e.g. "Status". */
  "aria-label": string;
  className?: string;
}

/**
 * One-of-several filter as a row of rounded pills (Hum): a radiogroup, each
 * pill a radio with `aria-checked`. Tab reaches the picked pill only; arrow
 * keys, Home and End move and pick. The picked one is ink with paper text.
 * 44px tall like the inputs beside it, wraps.
 */
export default function PillGroup<T extends string>({
  options,
  value,
  onChange,
  "aria-label": label,
  className,
}: PillGroupProps<T>) {
  const groupRef = useRef<HTMLDivElement>(null);
  const checkedIndex = options.findIndex((option) => option.value === value);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = options.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = index === 0 ? last : index - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    onChange(options[next].value);
    groupRef.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
  };

  return (
    <div ref={groupRef} role="radiogroup" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((option, index) => {
        const checked = option.value === value;
        // Roving tabindex: the picked pill, or the first when none is.
        const tabbable = checkedIndex === -1 ? index === 0 : checked;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={tabbable ? 0 : -1}
            // Read as "Approved, 7", not "Approved7".
            aria-label={option.count != null ? `${option.label}, ${option.count}` : undefined}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              "inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold",
              transition,
              focusRing,
              checked
                ? "border-ink bg-ink text-background"
                : "border-control-line bg-surface text-ink hover:border-ink-3 hover:bg-sunk"
            )}
          >
            {option.label}
            {option.count != null && (
              <span className={cn("num font-medium", checked ? "text-background/80" : "text-ink-3")}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
