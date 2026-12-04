// Shared payslip types — used by the form page, the generate API route and
// the PDF template. One shape covers employees (salary slip) and interns
// (stipend slip); `payeeType` decides which payee fields apply.

export const PAYEE_TYPES = ["employee", "intern"] as const;

export type PayeeType = (typeof PAYEE_TYPES)[number];

/** How the net pay reached the payee. */
export const PAYSLIP_PAYMENT_MODES = ["Bank transfer", "UPI", "Cheque", "Cash"] as const;

export type PayslipPaymentMode = (typeof PAYSLIP_PAYMENT_MODES)[number];

/** One earning or deduction row (e.g. "Basic", 25000). */
export interface PayslipLine {
  label: string;
  amount: number;
}

export interface PayslipCompany {
  name: string;
  /** Multi-line address (free text, newlines allowed). */
  address: string;
}

/**
 * Optional details about the person being paid. Which of these apply depends
 * on `payeeType` (see `PAYEE_FIELDS` in `@/lib/payslip`); the parser drops the
 * rest, so an intern's slip never prints a PF number and vice versa.
 */
export interface PayslipPayee {
  name: string;
  /** Employee ID, or intern ID. */
  payeeId?: string;
  /** Designation for an employee, role for an intern. */
  designation?: string;
  department?: string;
  /** ISO date (YYYY-MM-DD): date of joining, or internship start. */
  joiningDate?: string;
  /** ISO date (YYYY-MM-DD): internship end. Interns only. */
  endDate?: string;
  /** College or institution. Interns only. */
  institution?: string;
  location?: string;
  pan?: string;
  /** Universal Account Number (EPFO). Employees only. */
  uan?: string;
  /** PF account number. Employees only. */
  pfNumber?: string;
  /** ESI insurance number. Employees only. */
  esiNumber?: string;
}

/** Text keys of `PayslipPayee` other than the name. */
export type PayeeFieldKey = Exclude<keyof PayslipPayee, "name">;

export interface PayslipAttendance {
  /** Working days in the pay period. */
  workingDays: number;
  /** Days paid for; loss-of-pay days are the difference. */
  paidDays: number;
}

/** Where the net pay was sent: the payee's account. */
export interface PayslipBank {
  bankName: string;
  accountNumber: string;
  ifsc: string;
}

export interface PayslipData {
  payeeType: PayeeType;
  /** Pay period as a "YYYY-MM" month key. */
  payPeriod: string;
  /** ISO date (YYYY-MM-DD) the pay was credited. */
  payDate: string;
  company: PayslipCompany;
  payee: PayslipPayee;
  attendance?: PayslipAttendance;
  /** At least one row. Amounts are what is paid this period, not monthly rates. */
  earnings: PayslipLine[];
  /** May be empty (an intern's stipend often has none). */
  deductions: PayslipLine[];
  paymentMode?: PayslipPaymentMode;
  bank?: PayslipBank;
  /** Free text printed at the foot of the slip. */
  notes?: string;
}

export interface PayslipTotals {
  grossEarnings: number;
  totalDeductions: number;
  netPay: number;
}
