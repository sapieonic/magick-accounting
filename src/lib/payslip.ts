// Client-safe payslip logic: field rules per payee type, validation of a
// request body, and the totals. Shared by the payslip page, the generate
// route and the PDF template. Money formatting comes from `@/lib/invoice`.
import { roundMoney } from "@/lib/asset";
import { MONTH_KEY, daysInMonth, isIsoDate } from "@/lib/month";
import type {
  PayeeFieldKey,
  PayeeType,
  PayslipAttendance,
  PayslipBank,
  PayslipData,
  PayslipLine,
  PayslipPayee,
  PayslipPaymentMode,
  PayslipTotals,
} from "@/types/payslip";
import { PAYEE_TYPES, PAYSLIP_PAYMENT_MODES } from "@/types/payslip";

/** Text of a string or number field; anything else (objects, booleans) reads as blank. */
const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

/** Upper bound on earnings or deductions rows; far more than any slip needs. */
export const MAX_PAYSLIP_LINES = 30;

/**
 * Text limits, enforced by the parser (and as `maxLength` on the form). A row
 * name and the payment details sit in PDF blocks that can't break across
 * pages, so they must stay short; the rest keeps the request small.
 */
export const PAYSLIP_LIMITS = {
  /** An earning or deduction name. */
  label: 80,
  /** Payee details, company name, bank fields. */
  text: 120,
  address: 300,
  notes: 500,
} as const;

/** Largest single earning or deduction: just under ₹10 crore. */
export const MAX_PAYSLIP_AMOUNT = 99_999_999.99;

/** The mode whose slip carries the payee's bank account. */
export const BANK_TRANSFER: PayslipPaymentMode = "Bank transfer";

/** Payee fields that apply to each type, in the order the form and PDF show them. */
export const PAYEE_FIELDS: Record<PayeeType, PayeeFieldKey[]> = {
  employee: ["payeeId", "designation", "department", "joiningDate", "location", "pan", "uan", "pfNumber", "esiNumber"],
  intern: ["payeeId", "designation", "department", "institution", "joiningDate", "endDate", "location", "pan"],
};

/** The same for every payee type, or one value per type. */
type ByType<T extends string> = T | Record<PayeeType, T>;

const byType = <T extends string>(value: ByType<T>, type: PayeeType): T =>
  typeof value === "string" ? value : value[type];

interface PayeeFieldDef {
  label: ByType<string>;
  placeholder?: ByType<string>;
  /** "date": an ISO date. "code": an ID or number, set in the tabular figure face. */
  kind: "text" | "date" | "code";
}

/** Everything the form, parser and PDF need to know about each payee field. */
const PAYEE_FIELD_DEFS: Record<PayeeFieldKey, PayeeFieldDef> = {
  payeeId: {
    label: { employee: "Employee ID", intern: "Intern ID" },
    placeholder: { employee: "e.g. MV-014", intern: "e.g. INT-07" },
    kind: "code",
  },
  designation: {
    label: { employee: "Designation", intern: "Role" },
    placeholder: { employee: "e.g. Software engineer", intern: "e.g. Design intern" },
    kind: "text",
  },
  department: { label: "Department", placeholder: "e.g. Engineering", kind: "text" },
  joiningDate: { label: { employee: "Date of joining", intern: "Start date" }, kind: "date" },
  endDate: { label: "End date", kind: "date" },
  institution: { label: "Institution", placeholder: "e.g. IIT Hyderabad", kind: "text" },
  location: { label: "Location", placeholder: "e.g. Hyderabad", kind: "text" },
  pan: { label: "PAN", placeholder: "ABCDE1234F", kind: "code" },
  uan: { label: "UAN", placeholder: "12 digits", kind: "code" },
  pfNumber: { label: "PF number", placeholder: "e.g. TS/HYD/0012345/000/0000014", kind: "code" },
  esiNumber: { label: "ESI number", placeholder: "10 digits", kind: "code" },
};

/** Label of a payee field for a payee type, e.g. "Employee ID" / "Intern ID". */
export function payeeFieldLabel(key: PayeeFieldKey, type: PayeeType): string {
  return byType(PAYEE_FIELD_DEFS[key].label, type);
}

/** Example shown in a payee field's empty input. */
export function payeeFieldPlaceholder(key: PayeeFieldKey, type: PayeeType): string | undefined {
  const placeholder = PAYEE_FIELD_DEFS[key].placeholder;
  return placeholder === undefined ? undefined : byType(placeholder, type);
}

export function payeeFieldKind(key: PayeeFieldKey): PayeeFieldDef["kind"] {
  return PAYEE_FIELD_DEFS[key].kind;
}

export const PAYEE_TYPE_LABELS: Record<PayeeType, string> = {
  employee: "Employee",
  intern: "Intern",
};

/** Heading of the slip: an employee gets a payslip, an intern a stipend slip. */
export function payslipTitle(type: PayeeType): string {
  return type === "intern" ? "Stipend slip" : "Payslip";
}

/** Rows a new slip starts with for each payee type (amounts left blank). */
export const DEFAULT_PAYSLIP_LINES: Record<PayeeType, { earnings: string[]; deductions: string[] }> = {
  employee: {
    earnings: ["Basic", "House rent allowance", "Special allowance"],
    deductions: ["Provident fund", "Professional tax", "Income tax (TDS)"],
  },
  intern: { earnings: ["Stipend"], deductions: [] },
};

/** Common components offered as suggestions on the label inputs. */
export const EARNING_SUGGESTIONS = [
  "Basic",
  "House rent allowance",
  "Special allowance",
  "Conveyance allowance",
  "Medical allowance",
  "Leave travel allowance",
  "Bonus",
  "Incentive",
  "Overtime",
  "Arrears",
  "Reimbursement",
  "Stipend",
];

export const DEDUCTION_SUGGESTIONS = [
  "Provident fund",
  "Employee state insurance",
  "Professional tax",
  "Income tax (TDS)",
  "Labour welfare fund",
  "Loss of pay",
  "Salary advance recovery",
  "Loan recovery",
];

/** Days are whole or half days; the parser rejects anything finer. */
const isHalfStep = (n: number) => Number.isInteger(n * 2);

/** Days, without a trailing ".0" (e.g. 22, 21.5). */
export function formatDays(n: number): string {
  return String(Math.round((Number(n) || 0) * 2) / 2);
}

/** Loss-of-pay days: working days not paid for. */
export function lossOfPayDays(attendance: PayslipAttendance): number {
  return Math.max(0, Math.round((attendance.workingDays - attendance.paidDays) * 2) / 2);
}

/** Sum of amounts to the paisa; negative or invalid amounts count as 0. */
function sumPayslipAmounts(amounts: number[]): number {
  return roundMoney(amounts.reduce((s, a) => s + Math.max(0, Number(a) || 0), 0));
}

/** Gross earnings, total deductions and net pay (gross − deductions). */
export function computePayslipTotals(data: Pick<PayslipData, "earnings" | "deductions">): PayslipTotals {
  const grossEarnings = sumPayslipAmounts(data.earnings.map((l) => l.amount));
  const totalDeductions = sumPayslipAmounts(data.deductions.map((l) => l.amount));
  return { grossEarnings, totalDeductions, netPay: roundMoney(grossEarnings - totalDeductions) };
}

/** A filename-safe "payslip-<name>-<YYYY-MM>.pdf". */
export function payslipFilename(data: Pick<PayslipData, "payeeType" | "payee" | "payPeriod">): string {
  const prefix = data.payeeType === "intern" ? "stipend-slip" : "payslip";
  const name = data.payee.name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${[prefix, name, data.payPeriod].filter(Boolean).join("-")}.pdf`;
}

/**
 * Rows with a zero or blank amount are dropped, so preset rows left empty
 * stay off the slip. A row with an amount must have a label.
 */
function parseLines(raw: unknown, kind: "earning" | "deduction"): PayslipLine[] | string {
  if (raw == null) return [];
  if (!Array.isArray(raw)) return `${kind === "earning" ? "Earnings" : "Deductions"} must be a list`;
  if (raw.length > MAX_PAYSLIP_LINES) {
    return `A payslip can have at most ${MAX_PAYSLIP_LINES} ${kind}s`;
  }
  const Kind = kind === "earning" ? "Earning" : "Deduction";
  const lines: PayslipLine[] = [];
  for (const it of raw) {
    const item = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
    const label = str(item.label);
    const rawAmount = typeof item.amount === "string" ? item.amount.trim() : item.amount;
    if (rawAmount == null || rawAmount === "") continue;
    if (typeof rawAmount !== "number" && typeof rawAmount !== "string") return `Every ${kind} amount must be a number`;
    const amount = Number(rawAmount);
    if (!Number.isFinite(amount)) return `Every ${kind} amount must be a number`;
    if (amount < 0) return `${Kind} amounts can't be negative`;
    if (amount > MAX_PAYSLIP_AMOUNT) return `${Kind} amounts must be under ₹10 crore`;
    // Round first, so a fraction of a paisa doesn't print as a ₹0.00 row.
    const rounded = roundMoney(amount);
    if (rounded === 0) continue;
    if (!label) return `Every ${kind} with an amount needs a label`;
    if (label.length > PAYSLIP_LIMITS.label) {
      return `${Kind} names can be at most ${PAYSLIP_LIMITS.label} characters`;
    }
    lines.push({ label, amount: rounded });
  }
  return lines;
}

function parseAttendance(raw: unknown, payPeriod: string): PayslipAttendance | undefined | string {
  if (!raw || typeof raw !== "object") return undefined;
  const a = raw as Record<string, unknown>;
  const blank = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");
  // Booleans, objects and the like are not a number of days.
  const days = (v: unknown) => (typeof v === "number" || typeof v === "string" ? Number(v) : NaN);
  if (blank(a.workingDays) && blank(a.paidDays)) return undefined;
  if (blank(a.workingDays)) return "Enter the working days for the paid days to count against";

  const workingDays = days(a.workingDays);
  // The pay period is validated before attendance is parsed.
  const maxDays = daysInMonth(payPeriod);
  if (!Number.isFinite(workingDays) || workingDays < 1 || workingDays > maxDays) {
    return `Working days must be between 1 and ${maxDays}`;
  }
  const paidDays = blank(a.paidDays) ? workingDays : days(a.paidDays);
  if (!Number.isFinite(paidDays) || paidDays < 0 || paidDays > workingDays) {
    return "Paid days must be between 0 and the working days";
  }
  if (!isHalfStep(workingDays) || !isHalfStep(paidDays)) return "Days must be whole or half days";
  return { workingDays, paidDays };
}

/** An object's own fields, or none for anything that isn't a plain object. */
function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/**
 * Validates and normalizes a raw request body into PayslipData, or returns an
 * error message. Payee fields that don't apply to the payee type are dropped.
 */
export function parsePayslip(body: unknown): PayslipData | string {
  if (!body || typeof body !== "object") return "Invalid request body";
  const b = body as Record<string, unknown>;

  const payeeType = str(b.payeeType) as PayeeType;
  if (!PAYEE_TYPES.includes(payeeType)) return "Choose whether this is for an employee or an intern";

  const payPeriod = str(b.payPeriod);
  if (!MONTH_KEY.test(payPeriod)) return "A valid pay period (month) is required";

  const payDate = str(b.payDate);
  if (!isIsoDate(payDate)) return "A valid pay date is required";

  const company = asRecord(b.company);
  const companyName = str(company.name);
  if (!companyName) return "Company name is required";
  const companyAddress = typeof company.address === "string" ? company.address.trim() : "";
  const tooLong = (value: string, label: string, max: number = PAYSLIP_LIMITS.text) =>
    value.length > max ? `${label} can be at most ${max} characters` : null;
  const companyError =
    tooLong(companyName, "Company name") ?? tooLong(companyAddress, "Company address", PAYSLIP_LIMITS.address);
  if (companyError) return companyError;

  const rawPayee = asRecord(b.payee);
  const typeLabel = PAYEE_TYPE_LABELS[payeeType];
  const name = str(rawPayee.name);
  if (!name) return `${typeLabel} name is required`;
  const nameError = tooLong(name, `${typeLabel} name`);
  if (nameError) return nameError;

  const payee: PayslipPayee = { name };
  for (const key of PAYEE_FIELDS[payeeType]) {
    let value = str(rawPayee[key]);
    if (!value) continue;
    const label = payeeFieldLabel(key, payeeType);
    if (payeeFieldKind(key) === "date" && !isIsoDate(value)) return `${label} is not a valid date`;
    const fieldError = tooLong(value, label);
    if (fieldError) return fieldError;
    if (key === "pan") value = value.toUpperCase();
    payee[key] = value;
  }
  if (payee.joiningDate && payee.endDate && payee.endDate < payee.joiningDate) {
    return "End date can't be before the start date";
  }

  const attendance = parseAttendance(b.attendance, payPeriod);
  if (typeof attendance === "string") return attendance;

  const earnings = parseLines(b.earnings, "earning");
  if (typeof earnings === "string") return earnings;
  if (earnings.length === 0) return "Add at least one earning with an amount";

  const deductions = parseLines(b.deductions, "deduction");
  if (typeof deductions === "string") return deductions;

  if (computePayslipTotals({ earnings, deductions }).netPay < 0) {
    return "Deductions can't be more than the gross earnings";
  }

  const paymentMode = str(b.paymentMode) as PayslipPaymentMode | "";
  if (paymentMode && !PAYSLIP_PAYMENT_MODES.includes(paymentMode)) {
    return `Payment mode must be one of: ${PAYSLIP_PAYMENT_MODES.join(", ")}`;
  }

  // Only a bank transfer has an account to print; other modes drop it.
  const rawBank = asRecord(b.bank);
  const bank: PayslipBank = {
    bankName: str(rawBank.bankName),
    accountNumber: str(rawBank.accountNumber),
    ifsc: str(rawBank.ifsc).toUpperCase(),
  };
  const bankError =
    tooLong(bank.bankName, "Bank") ?? tooLong(bank.accountNumber, "Account number") ?? tooLong(bank.ifsc, "IFSC");
  if (bankError) return bankError;
  const hasBank = paymentMode === BANK_TRANSFER && Boolean(bank.bankName || bank.accountNumber || bank.ifsc);

  const notes = typeof b.notes === "string" ? b.notes.trim() : "";
  const notesError = tooLong(notes, "Notes", PAYSLIP_LIMITS.notes);
  if (notesError) return notesError;

  return {
    payeeType,
    payPeriod,
    payDate,
    company: { name: companyName, address: companyAddress },
    payee,
    ...(attendance ? { attendance } : {}),
    earnings,
    deductions,
    ...(paymentMode ? { paymentMode } : {}),
    ...(hasBank ? { bank } : {}),
    ...(notes ? { notes } : {}),
  };
}
