import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { PayslipData, PayslipLine } from "@/types/payslip";
import { amountInWords, formatAmount, formatInvoiceDate, formatRupees } from "@/lib/invoice";
import {
  PAYEE_DATE_FIELDS,
  PAYEE_FIELDS,
  PAYEE_TYPE_LABELS,
  computePayslipTotals,
  formatDays,
  formatPayPeriod,
  lossOfPayDays,
  payeeFieldLabel,
  payslipTitle,
} from "@/lib/payslip";
import { styles, LOGO_PATH, MetaRow } from "@/components/invoice/pdfBase";

const MUTED = "#7b8087";
const LINE = "#e4e6e9";

// Earnings and deductions sit side by side: 2 × 257 + 11 gap = 525, the
// A4 width minus the page's horizontal padding.
const HALF = 257;
const GAP = 11;
const AMOUNT_W = 90;

const local = StyleSheet.create({
  payeeBlock: { width: 270 },
  detailRow: { flexDirection: "row", paddingVertical: 2.5 },
  detailLabel: { width: 100, color: MUTED },
  detailValue: { flex: 1, fontWeight: 700 },

  splitHead: { flexDirection: "row", marginTop: 22 },
  splitRow: { flexDirection: "row" },
  cell: {
    width: HALF,
    flexDirection: "row",
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  cellLabel: { flex: 1, fontSize: 8.5, paddingRight: 8 },
  cellAmount: { width: AMOUNT_W, fontSize: 8.5, textAlign: "right" },
  emptyNote: { flex: 1, fontSize: 8.5, color: MUTED, fontStyle: "italic" },
  totalCell: {
    width: HALF,
    flexDirection: "row",
    paddingVertical: 7,
    paddingHorizontal: 6,
    backgroundColor: "#f1f2f4",
  },
  totalLabel: { flex: 1, fontWeight: 700 },
  totalAmount: { width: AMOUNT_W, textAlign: "right", fontWeight: 700 },

  net: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderTopWidth: 1.5,
    borderTopColor: "#3f444b",
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  netLabel: { flex: 1, fontSize: 11, fontWeight: 700 },
  netValue: { fontSize: 13, fontWeight: 700 },

  notes: { marginTop: 18 },
  notesLine: { fontSize: 8.5, color: MUTED, marginTop: 2 },
});

function SplitCell({ line, gap }: { line?: PayslipLine; gap?: boolean }) {
  return (
    <View style={[local.cell, gap ? { marginLeft: GAP } : {}]}>
      <Text style={local.cellLabel}>{line?.label ?? " "}</Text>
      <Text style={local.cellAmount}>{line ? formatAmount(line.amount) : " "}</Text>
    </View>
  );
}

export function PayslipDocument({ data }: { data: PayslipData }) {
  const totals = computePayslipTotals(data);
  const title = payslipTitle(data.payeeType);
  const period = formatPayPeriod(data.payPeriod);
  const addressLines = data.company.address
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const details = PAYEE_FIELDS[data.payeeType]
    .map((key) => {
      const value = data.payee[key];
      if (!value) return null;
      return {
        key,
        label: payeeFieldLabel(key, data.payeeType),
        value: PAYEE_DATE_FIELDS.has(key) ? formatInvoiceDate(value) : value,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);
  const rowCount = Math.max(data.earnings.length, data.deductions.length, 1);
  const bank = data.bank;
  const notesLines = (data.notes ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <Document title={`${title} ${data.payee.name} ${period}`}>
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <Image src={LOGO_PATH} style={styles.logo} />
          <View style={styles.headerRight}>
            <Text style={styles.docTitle}>{title.toUpperCase()}</Text>
            <Text style={styles.invoiceNo}>For {period}</Text>
            <Text style={styles.balanceLabel}>Net Pay</Text>
            <Text style={styles.balanceValue}>{formatRupees(totals.netPay)}</Text>
          </View>
        </View>

        {/* Company */}
        <View style={styles.seller}>
          <Text style={styles.sellerName}>{data.company.name}</Text>
          {addressLines.map((line, i) => (
            <Text key={i} style={styles.sellerLine}>
              {line}
            </Text>
          ))}
        </View>

        {/* Payee + pay period */}
        <View style={styles.midRow}>
          <View style={local.payeeBlock}>
            <Text style={styles.partyLabel}>{PAYEE_TYPE_LABELS[data.payeeType].toUpperCase()}</Text>
            <Text style={[styles.customerName, { marginBottom: 4 }]}>{data.payee.name}</Text>
            {details.map((d) => (
              <View key={d.key} style={local.detailRow}>
                <Text style={local.detailLabel}>{d.label}</Text>
                <Text style={local.detailValue}>{d.value}</Text>
              </View>
            ))}
          </View>
          <View style={styles.metaTable}>
            <MetaRow label="Pay Period :" value={period} />
            <MetaRow label="Pay Date :" value={formatInvoiceDate(data.payDate)} />
            {data.attendance ? (
              <>
                <MetaRow label="Working Days :" value={formatDays(data.attendance.workingDays)} />
                <MetaRow label="Paid Days :" value={formatDays(data.attendance.paidDays)} />
                <MetaRow label="Loss Of Pay Days :" value={formatDays(lossOfPayDays(data.attendance))} />
              </>
            ) : null}
          </View>
        </View>

        {/* Earnings | Deductions */}
        <View style={local.splitHead}>
          <View style={[styles.tHead, { width: HALF }]}>
            <Text style={[styles.th, { flex: 1 }]}>Earnings</Text>
            <Text style={[styles.th, { width: AMOUNT_W, textAlign: "right" }]}>Amount</Text>
          </View>
          <View style={[styles.tHead, { width: HALF, marginLeft: GAP }]}>
            <Text style={[styles.th, { flex: 1 }]}>Deductions</Text>
            <Text style={[styles.th, { width: AMOUNT_W, textAlign: "right" }]}>Amount</Text>
          </View>
        </View>
        {Array.from({ length: rowCount }, (_, i) => (
          <View key={i} style={local.splitRow} wrap={false}>
            <SplitCell line={data.earnings[i]} />
            {i === 0 && data.deductions.length === 0 ? (
              <View style={[local.cell, { marginLeft: GAP }]}>
                <Text style={local.emptyNote}>No deductions</Text>
              </View>
            ) : (
              <SplitCell line={data.deductions[i]} gap />
            )}
          </View>
        ))}

        {/* Totals, net pay and payment details stay on one page. */}
        <View wrap={false}>
          <View style={local.splitRow}>
            <View style={local.totalCell}>
              <Text style={local.totalLabel}>Gross Earnings</Text>
              <Text style={local.totalAmount}>{formatAmount(totals.grossEarnings)}</Text>
            </View>
            <View style={[local.totalCell, { marginLeft: GAP }]}>
              <Text style={local.totalLabel}>Total Deductions</Text>
              <Text style={local.totalAmount}>{formatAmount(totals.totalDeductions)}</Text>
            </View>
          </View>

          <View style={local.net}>
            <Text style={local.netLabel}>Net Pay</Text>
            <Text style={local.netValue}>{formatRupees(totals.netPay)}</Text>
          </View>

          <View style={styles.words}>
            <Text style={styles.wordsLabel}>Net Pay In Words:</Text>
            <Text style={styles.wordsValue}>{amountInWords(totals.netPay)}</Text>
          </View>

          {data.paymentMode || bank ? (
            <View style={styles.payment}>
              <Text style={styles.paymentTitle}>Payment Details</Text>
              {data.paymentMode ? (
                <Text style={styles.paymentLine}>Payment Mode: {data.paymentMode}</Text>
              ) : null}
              {bank?.bankName ? <Text style={styles.paymentLine}>Bank: {bank.bankName}</Text> : null}
              {bank?.accountNumber ? (
                <Text style={styles.paymentLine}>Account Number: {bank.accountNumber}</Text>
              ) : null}
              {bank?.ifsc ? <Text style={styles.paymentLine}>IFSC: {bank.ifsc}</Text> : null}
            </View>
          ) : null}

          {notesLines.length > 0 ? (
            <View style={local.notes}>
              <Text style={styles.paymentTitle}>Notes</Text>
              {notesLines.map((line, i) => (
                <Text key={i} style={local.notesLine}>
                  {line}
                </Text>
              ))}
            </View>
          ) : null}
        </View>

        {/* Footer */}
        <Text style={styles.footer} fixed>
          This is a computer-generated {title.toLowerCase()} and does not require a signature.
        </Text>
      </Page>
    </Document>
  );
}
