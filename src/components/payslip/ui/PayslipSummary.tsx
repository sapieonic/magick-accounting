import type { ReactNode } from "react";
import Panel from "@/components/ui/Panel";
import { cn } from "@/components/ui/cn";
import { withPaise } from "@/components/ui/Money";
import { amountInWords, formatInvoiceDate, formatRupees } from "@/lib/invoice";
import { PAYEE_TYPE_LABELS } from "@/lib/payslip";
import { formatMonthKey } from "@/lib/month";
import type { PayeeType, PayslipTotals } from "@/types/payslip";

interface PayslipSummaryProps {
  payeeType: PayeeType;
  payeeName: string;
  payPeriod: string;
  payDate: string;
  totals: PayslipTotals;
  /** Generate action. */
  children?: ReactNode;
  className?: string;
}

function Row({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="min-w-0 text-ink-3">{label}</dt>
      <dd className="num whitespace-nowrap text-right text-ink">{withPaise(value)}</dd>
    </div>
  );
}

/** Live preview of who is paid, for when, and the net pay, beside the form. */
export default function PayslipSummary({
  payeeType,
  payeeName,
  payPeriod,
  payDate,
  totals,
  children,
  className,
}: PayslipSummaryProps) {
  const negative = totals.netPay < 0;
  return (
    <Panel
      title="Summary"
      meta={PAYEE_TYPE_LABELS[payeeType]}
      className={className}
      bodyClassName="gap-4 [container-type:inline-size]"
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
        <div className="col-span-2 min-w-0">
          <dt className="cap text-ink-3">Pay to</dt>
          <dd className={cn("ell mt-0.5 text-sm", payeeName ? "font-medium text-ink" : "text-ink-3")}>
            {payeeName || `No ${PAYEE_TYPE_LABELS[payeeType].toLowerCase()} yet`}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="cap text-ink-3">Period</dt>
          <dd className="mt-0.5 text-ink">{payPeriod ? formatMonthKey(payPeriod) : "—"}</dd>
        </div>
        <div className="min-w-0">
          <dt className="cap text-ink-3">Paid on</dt>
          <dd className="num mt-0.5 text-ink">{payDate ? formatInvoiceDate(payDate) : "—"}</dd>
        </div>
      </dl>

      <dl className="border-t border-rule-2 pt-2 text-sm">
        <Row label="Gross earnings" value={formatRupees(totals.grossEarnings)} />
        <Row
          label="Total deductions"
          value={totals.totalDeductions > 0 ? `-${formatRupees(totals.totalDeductions)}` : formatRupees(0)}
        />
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-rule pt-3">
          <dt className="text-sm font-medium text-ink">Net pay</dt>
          <dd className={cn("figure text-[clamp(22px,9cqi,30px)] font-medium", negative ? "text-danger" : "text-ink")}>
            {withPaise(negative ? `-${formatRupees(-totals.netPay)}` : formatRupees(totals.netPay))}
          </dd>
        </div>
      </dl>
      <p className={cn("-mt-2 text-xs [text-wrap:pretty]", negative ? "text-danger" : "text-ink-3")}>
        {negative ? "Deductions are more than the gross earnings." : amountInWords(totals.netPay)}
      </p>

      {children}
    </Panel>
  );
}
