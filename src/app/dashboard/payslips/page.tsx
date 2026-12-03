"use client";

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, GraduationCap, UserRound } from "lucide-react";
import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/download";
import { dateKey, monthKey } from "@/lib/month";
import { useAuth } from "@/contexts/AuthContext";
import { useTitle } from "@/hooks/useTitle";
import { useToast } from "@/components/ui/Toast";
import { FormSkeleton } from "@/components/ui/Skeleton";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Field, { inputClass, selectClass, textareaClass } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";
import { binder } from "@/components/ui/binder";
import { linkClass, panelClass } from "@/components/ui/styles";
import FormSection, { FieldGrid, SectionRow } from "@/components/ui/FormSection";
import PayslipLinesTable, { newPayslipRow, rowsToLines, type PayslipRow } from "@/components/payslip/ui/PayslipLinesTable";
import PayslipSummary from "@/components/payslip/ui/PayslipSummary";
import {
  BANK_TRANSFER,
  DEDUCTION_SUGGESTIONS,
  DEFAULT_PAYSLIP_LINES,
  EARNING_SUGGESTIONS,
  PAYEE_DATE_FIELDS,
  PAYEE_FIELDS,
  PAYEE_TYPE_LABELS,
  PAYSLIP_LIMITS,
  PAYSLIP_PAYMENT_MODES,
  computePayslipTotals,
  MONTH_NAMES,
  parsePayslip,
  payeeFieldLabel,
  payslipFilename,
  payslipTitle,
} from "@/lib/payslip";
import type { PayeeFieldKey, PayeeType } from "@/types/payslip";

const numClass = cn(inputClass, "num");
const required = (
  <span aria-hidden="true" className="text-danger">
    {" "}
    *
  </span>
);

const TYPE_OPTIONS = [
  { value: "employee" as const, label: "Employee", icon: UserRound },
  { value: "intern" as const, label: "Intern", icon: GraduationCap },
];

const PLACEHOLDERS: Partial<Record<PayeeFieldKey, string | Record<PayeeType, string>>> = {
  payeeId: { employee: "e.g. MV-014", intern: "e.g. INT-07" },
  designation: { employee: "e.g. Software engineer", intern: "e.g. Design intern" },
  department: "e.g. Engineering",
  institution: "e.g. IIT Hyderabad",
  location: "e.g. Hyderabad",
  pan: "ABCDE1234F",
  uan: "12 digits",
  pfNumber: "e.g. TS/HYD/0012345/000/0000014",
  esiNumber: "10 digits",
};
const NUMERIC_FIELDS: ReadonlySet<PayeeFieldKey> = new Set<PayeeFieldKey>(["payeeId", "pan", "uan", "pfNumber", "esiNumber"]);

function placeholderFor(key: PayeeFieldKey, type: PayeeType): string | undefined {
  const p = PLACEHOLDERS[key];
  return typeof p === "string" || p === undefined ? p : p[type];
}

const presetRows = (type: PayeeType, kind: "earnings" | "deductions") =>
  DEFAULT_PAYSLIP_LINES[type][kind].map((label) => newPayslipRow(label));

/** Rows still exactly as a type's preset left them: same names, no amounts typed. */
const isUntouched = (rows: PayslipRow[], preset: string[]) =>
  rows.length === preset.length && rows.every((r, i) => r.label === preset[i] && !r.amount.trim());

/** The pay period's month and year as two selects: `<input type="month">` is a plain text box in Firefox and Safari. */
const MONTH_OPTIONS = MONTH_NAMES.map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }));

function yearOptions(selected: number): number[] {
  const now = new Date().getFullYear();
  const years = Array.from({ length: 7 }, (_, i) => now - 5 + i);
  return years.includes(selected) ? years : [...years, selected].sort((a, b) => a - b);
}

type PayeeState = Record<PayeeFieldKey | "name", string>;
const EMPTY_PAYEE: PayeeState = {
  name: "",
  payeeId: "",
  designation: "",
  department: "",
  joiningDate: "",
  endDate: "",
  institution: "",
  location: "",
  pan: "",
  uan: "",
  pfNumber: "",
  esiNumber: "",
};

export default function PayslipsPage() {
  useTitle("Payslips");
  const router = useRouter();
  const { isAdmin } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [payeeType, setPayeeType] = useState<PayeeType>("employee");
  const [slip, setSlip] = useState({
    payPeriod: monthKey(new Date()),
    payDate: dateKey(new Date()),
    workingDays: "",
    paidDays: "",
    paymentMode: PAYSLIP_PAYMENT_MODES[0] as string,
    notes: "",
  });
  const [company, setCompany] = useState({ name: process.env.NEXT_PUBLIC_APP_NAME || "", address: "" });
  const [payee, setPayee] = useState<PayeeState>(EMPTY_PAYEE);
  const [bank, setBank] = useState({ bankName: "", accountNumber: "", ifsc: "" });
  const [earnings, setEarnings] = useState<PayslipRow[]>(() => presetRows("employee", "earnings"));
  const [deductions, setDeductions] = useState<PayslipRow[]>(() => presetRows("employee", "deductions"));

  const bindSlip = binder(slip, setSlip);
  const bindCompany = binder(company, setCompany);
  const bindPayee = binder(payee, setPayee);
  const bindBank = binder(bank, setBank);

  useEffect(() => {
    if (!isAdmin) router.replace("/dashboard");
  }, [isAdmin, router]);

  // The company on the slip is the one on invoices: reuse the saved defaults.
  useEffect(() => {
    if (!isAdmin) return;
    async function loadDefaults() {
      try {
        const { settings } = await api.get("/api/invoice-settings");
        setCompany((prev) => ({
          name: settings.sellerName || prev.name,
          address: settings.sellerAddress || prev.address,
        }));
      } catch {
        toast("Failed to load company details", "error");
      } finally {
        setLoading(false);
      }
    }
    loadDefaults();
  }, [isAdmin, toast]);

  /** Switching type swaps in that type's starting rows, unless the rows were edited. */
  const changeType = (next: PayeeType) => {
    if (next === payeeType) return;
    setPayeeType(next);
    const preset = DEFAULT_PAYSLIP_LINES[payeeType];
    if (isUntouched(earnings, preset.earnings) && isUntouched(deductions, preset.deductions)) {
      setEarnings(presetRows(next, "earnings"));
      setDeductions(presetRows(next, "deductions"));
    }
  };

  const rowHandlers = (set: Dispatch<SetStateAction<PayslipRow[]>>, minRows: number) => ({
    onChange: (i: number, patch: Partial<PayslipRow>) =>
      set((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r))),
    onAdd: () => set((prev) => [...prev, newPayslipRow()]),
    onRemove: (i: number) => set((prev) => (prev.length <= minRows ? prev : prev.filter((_, idx) => idx !== i))),
  });

  const totals = useMemo(
    () => computePayslipTotals({ earnings: rowsToLines(earnings), deductions: rowsToLines(deductions) }),
    [earnings, deductions]
  );

  const buildPayload = () => {
    const toLines = (rows: PayslipRow[]) => rows.map((r) => ({ label: r.label, amount: r.amount }));
    const byBank = slip.paymentMode === BANK_TRANSFER;
    return {
      payeeType,
      payPeriod: slip.payPeriod,
      payDate: slip.payDate,
      company,
      payee: Object.fromEntries(
        (["name", ...PAYEE_FIELDS[payeeType]] as const).map((key) => [key, payee[key]])
      ),
      attendance: { workingDays: slip.workingDays, paidDays: slip.paidDays },
      earnings: toLines(earnings),
      deductions: toLines(deductions),
      paymentMode: slip.paymentMode,
      bank: byBank ? bank : undefined,
      notes: slip.notes,
    };
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    // The server runs the same parser; checking here gives the same message without a round trip.
    const data = parsePayslip(buildPayload());
    if (typeof data === "string") return toast(data, "error");

    setGenerating(true);
    try {
      const blob = await api.postBlob("/api/payslips/generate", data);
      downloadBlob(blob, payslipFilename(data));
      toast(`${payslipTitle(payeeType)} PDF generated`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to generate payslip", "error");
    } finally {
      setGenerating(false);
    }
  };

  if (!isAdmin) return null;
  if (loading) return <FormSkeleton />;

  const typeLabel = PAYEE_TYPE_LABELS[payeeType];
  const title = payslipTitle(payeeType);
  const [periodYear, periodMonth] = slip.payPeriod.split("-");
  const setPeriod = (year: string, month: string) => setSlip((prev) => ({ ...prev, payPeriod: `${year}-${month}` }));

  return (
    <div className="flex animate-fade-in flex-col gap-6">
      <PageHeader
        title="Generate payslip"
        meta="Fill in the pay for one employee or intern and download the slip as a PDF. Nothing is stored."
      />

      <form onSubmit={handleGenerate} className="flex flex-wrap items-start gap-6">
        <div
          className={cn(
            panelClass,
            "min-w-0 grow-[2] basis-[min(560px,100%)] divide-y divide-rule-2 overflow-hidden"
          )}
        >
          <FormSection
            title="Pay period"
            description="An employee gets a payslip with salary components; an intern gets a stipend slip."
          >
            <SegmentedControl
              aria-label="Slip for"
              options={TYPE_OPTIONS}
              value={payeeType}
              onChange={changeType}
              className="self-start"
            />
            <FieldGrid min={150}>
              <Field label={<>Month{required}</>}>
                <select
                  value={periodMonth}
                  onChange={(e) => setPeriod(periodYear, e.target.value)}
                  className={selectClass}
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={<>Year{required}</>}>
                <select
                  value={periodYear}
                  onChange={(e) => setPeriod(e.target.value, periodMonth)}
                  className={cn(selectClass, "num")}
                >
                  {yearOptions(Number(periodYear)).map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={<>Pay date{required}</>}>
                <input type="date" required {...bindSlip("payDate")} className={numClass} />
              </Field>
              <Field label="Working days" optional>
                <input
                  type="number"
                  min="0"
                  max="31"
                  step="0.5"
                  {...bindSlip("workingDays")}
                  placeholder="e.g. 22"
                  className={cn(numClass, "text-right")}
                />
              </Field>
              <Field label="Paid days" optional hint="Blank means all working days. The rest print as loss of pay.">
                <input
                  type="number"
                  min="0"
                  max="31"
                  step="0.5"
                  {...bindSlip("paidDays")}
                  placeholder={slip.workingDays || "e.g. 21"}
                  className={cn(numClass, "text-right")}
                />
              </Field>
            </FieldGrid>
          </FormSection>

          <FormSection title={typeLabel} description={`Only the filled-in details are printed on the ${title.toLowerCase()}.`}>
            <FieldGrid>
              <Field label={<>{typeLabel} name{required}</>}>
                <input
                  type="text"
                  required
                  maxLength={PAYSLIP_LIMITS.text}
                  {...bindPayee("name")}
                  placeholder={payeeType === "intern" ? "e.g. Rahul Verma" : "e.g. Priya Sharma"}
                  className={inputClass}
                />
              </Field>
              {PAYEE_FIELDS[payeeType].map((key) => (
                <Field key={key} label={payeeFieldLabel(key, payeeType)}>
                  <input
                    type={PAYEE_DATE_FIELDS.has(key) ? "date" : "text"}
                    maxLength={PAYEE_DATE_FIELDS.has(key) ? undefined : PAYSLIP_LIMITS.text}
                    {...bindPayee(key)}
                    placeholder={placeholderFor(key, payeeType)}
                    className={PAYEE_DATE_FIELDS.has(key) || NUMERIC_FIELDS.has(key) ? numClass : inputClass}
                  />
                </Field>
              ))}
            </FieldGrid>
          </FormSection>

          <SectionRow min={360}>
            <FormSection
              title="Earnings"
              description="What is paid for this month. Rows left blank are left off."
              flush
            >
              <PayslipLinesTable
                noun="Earning"
                rows={earnings}
                suggestions={EARNING_SUGGESTIONS}
                minRows={1}
                totalLabel="Gross earnings"
                {...rowHandlers(setEarnings, 1)}
              />
            </FormSection>
            <FormSection title="Deductions" description="Withheld from the earnings, e.g. PF, professional tax, TDS." flush>
              <PayslipLinesTable
                noun="Deduction"
                rows={deductions}
                suggestions={DEDUCTION_SUGGESTIONS}
                totalLabel="Total deductions"
                {...rowHandlers(setDeductions, 0)}
              />
            </FormSection>
          </SectionRow>

          <SectionRow>
            <FormSection title="Payment" description={`How the net pay reached the ${typeLabel.toLowerCase()}.`}>
              <Field label="Payment mode">
                <select {...bindSlip("paymentMode")} className={selectClass}>
                  {PAYSLIP_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
              {slip.paymentMode === BANK_TRANSFER && (
                <>
                  <Field label="Bank">
                    <input
                      type="text"
                      maxLength={PAYSLIP_LIMITS.text}
                      {...bindBank("bankName")}
                      placeholder="e.g. HDFC Bank"
                      className={inputClass}
                    />
                  </Field>
                  <FieldGrid min={160}>
                    <Field label="Account number">
                      <input type="text" maxLength={PAYSLIP_LIMITS.text} {...bindBank("accountNumber")} className={numClass} />
                    </Field>
                    <Field label="IFSC">
                      <input type="text" maxLength={PAYSLIP_LIMITS.text} {...bindBank("ifsc")} className={numClass} />
                    </Field>
                  </FieldGrid>
                </>
              )}
            </FormSection>
            <FormSection
              title="Company"
              description={
                <>
                  Defaults from{" "}
                  <Link href="/dashboard/admin/settings" className={linkClass}>
                    Settings → Invoice defaults
                  </Link>
                  .
                </>
              }
            >
              <Field label={<>Company name{required}</>}>
                <input type="text" required maxLength={PAYSLIP_LIMITS.text} {...bindCompany("name")} className={inputClass} />
              </Field>
              <Field label="Address" hint={`One line per row, up to ${PAYSLIP_LIMITS.addressLines} lines.`}>
                <textarea
                  rows={3}
                  maxLength={PAYSLIP_LIMITS.address}
                  {...bindCompany("address")}
                  className={cn(textareaClass, "resize-none")}
                />
              </Field>
            </FormSection>
          </SectionRow>

          <FormSection>
            <Field
              label="Notes"
              optional
              hint={`Printed at the foot of the slip, e.g. arrears or a loss-of-pay reason. Up to ${PAYSLIP_LIMITS.notesLines} lines.`}
            >
              <textarea
                rows={2}
                maxLength={PAYSLIP_LIMITS.notes}
                {...bindSlip("notes")}
                className={cn(textareaClass, "resize-none")}
              />
            </Field>
          </FormSection>
        </div>

        <PayslipSummary
          // <main> is the scroll container, so top-6 sits 24px below the header.
          className="grow basis-[min(320px,100%)] lg:sticky lg:top-6"
          payeeType={payeeType}
          payeeName={payee.name.trim()}
          payPeriod={slip.payPeriod}
          payDate={slip.payDate}
          totals={totals}
        >
          <Button type="submit" icon={FileText} loading={generating} fullWidth>
            {generating ? "Generating…" : `Generate ${title.toLowerCase()}`}
          </Button>
        </PayslipSummary>
      </form>
    </div>
  );
}
