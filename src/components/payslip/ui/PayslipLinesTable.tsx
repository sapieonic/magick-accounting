"use client";

import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import Button, { IconButton } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { inputClass, panelPadX } from "@/components/ui/styles";
import Money from "@/components/ui/Money";
import { formatRupees } from "@/lib/invoice";
import { MAX_PAYSLIP_AMOUNT, MAX_PAYSLIP_LINES, PAYSLIP_LIMITS, sumPayslipAmounts } from "@/lib/payslip";

export interface PayslipRow {
  /** Stable React key, so removing a row doesn't shift state onto its neighbour. */
  id: string;
  label: string;
  amount: string;
}

let nextRowId = 0;
export const newPayslipRow = (label = ""): PayslipRow => ({ id: `pay-${++nextRowId}`, label, amount: "" });

/** The rows as payslip lines, amounts as typed (blank or invalid count as 0). */
export function rowsToLines(rows: PayslipRow[]) {
  return rows.map((r) => ({ label: r.label.trim(), amount: parseFloat(r.amount) || 0 }));
}

/** Sum of the rows' amounts, rounded as the payslip rounds them. */
export function rowsTotal(rows: PayslipRow[]): number {
  return sumPayslipAmounts(rowsToLines(rows).map((l) => l.amount));
}

interface PayslipLinesTableProps {
  /** "Earning" / "Deduction": names the rows for assistive tech and the add button. */
  noun: string;
  rows: PayslipRow[];
  /** Offered on the label inputs (they still take any text). */
  suggestions: string[];
  /** Fewest rows to keep (earnings keep one; deductions may be empty). */
  minRows?: number;
  /** Label of the total line, e.g. "Gross earnings". */
  totalLabel: string;
  onChange: (index: number, patch: Partial<PayslipRow>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}

/**
 * Label · amount · remove on one line from 420px of table width; below that
 * the label takes its own line so it isn't cut short (container query).
 */
const rowGrid = cn(
  "grid grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-x-2 gap-y-2 [grid-template-areas:'label_label'_'amt_del']",
  "[@container(min-width:420px)]:grid-cols-[minmax(0,1fr)_minmax(6.5rem,8.5rem)_2.75rem]",
  "[@container(min-width:420px)]:[grid-template-areas:'label_amt_del']"
);
const numInput = cn(inputClass, "num text-right");

/** Editable list of earnings or deductions: label · amount · remove, with a total. */
export default function PayslipLinesTable({
  noun,
  rows,
  suggestions,
  minRows = 0,
  totalLabel,
  onChange,
  onAdd,
  onRemove,
}: PayslipLinesTableProps) {
  const listId = useId();
  const lower = noun.toLowerCase();
  return (
    <div className="[container-type:inline-size]">
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      {rows.length > 0 && (
        <div aria-hidden="true" className={cn(
            rowGrid,
            "cap hidden border-y border-rule-2 bg-sunk py-2 text-ink-3 [@container(min-width:420px)]:grid",
            panelPadX
          )}
        >
          <span className="[grid-area:label]">Component</span>
          <span className="text-right [grid-area:amt]">Amount (₹)</span>
        </div>
      )}

      <ol>
        {rows.map((row, i) => {
          const n = i + 1;
          return (
            <li
              key={row.id}
              className={cn(
                rowGrid,
                "border-b border-rule-2 py-3 first:border-t [@container(min-width:420px)]:py-2 [@container(min-width:420px)]:first:border-t-0",
                panelPadX
              )}
            >
              <input
                type="text"
                list={listId}
                maxLength={PAYSLIP_LIMITS.label}
                value={row.label}
                onChange={(e) => onChange(i, { label: e.target.value })}
                placeholder={`${noun} name`}
                aria-label={`${noun} ${n} name`}
                className={cn(inputClass, "[grid-area:label]")}
              />
              <input
                type="number"
                min="0"
                max={MAX_PAYSLIP_AMOUNT}
                step="0.01"
                inputMode="decimal"
                value={row.amount}
                onChange={(e) => onChange(i, { amount: e.target.value })}
                placeholder="0.00"
                aria-label={`${noun} ${n} amount in rupees`}
                className={cn(numInput, "[grid-area:amt]")}
              />
              <IconButton
                icon={Trash2}
                variant="ghost-danger"
                aria-label={`Remove ${lower} ${n}`}
                onClick={() => onRemove(i)}
                disabled={rows.length <= minRows}
                className="justify-self-end [grid-area:del]"
              />
            </li>
          );
        })}
      </ol>

      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-3", panelPadX)}>
        <Button
          variant="ghost"
          size="sm"
          icon={Plus}
          onClick={onAdd}
          disabled={rows.length >= MAX_PAYSLIP_LINES}
          className="-ml-3"
        >
          Add {lower}
        </Button>
        <p className="flex items-baseline gap-3 text-sm">
          <span className="text-ink-3">{totalLabel}</span>
          <Money value={formatRupees(rowsTotal(rows))} className="font-medium text-ink" />
        </p>
      </div>
    </div>
  );
}
