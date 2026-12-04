import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { ReactNode } from "react";
import type { PayslipData, PayslipLine } from "@/types/payslip";
import { amountInWords, formatAmount, formatInvoiceDate, formatRupees } from "@/lib/invoice";
import {
  PAYEE_FIELDS,
  PAYEE_TYPE_LABELS,
  computePayslipTotals,
  formatDays,
  lossOfPayDays,
  payeeFieldKind,
  payeeFieldLabel,
  payslipTitle,
} from "@/lib/payslip";
import { formatMonthKey } from "@/lib/month";
import { styles, LOGO_PATH, MetaRow, MUTED, LINE, HEADER_BG, textLines } from "@/components/invoice/pdfBase";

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
    flexDirection: "row",
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  cellLabel: { flex: 1, fontSize: 8.5, paddingRight: 8 },
  cellAmount: { width: AMOUNT_W, fontSize: 8.5, textAlign: "right" },
  emptyNote: { flex: 1, fontSize: 8.5, color: MUTED, fontStyle: "italic" },
  totalCell: styles.balanceRow,
  totalLabel: { flex: 1, fontWeight: 700 },
  totalAmount: { width: AMOUNT_W, textAlign: "right", fontWeight: 700 },

  net: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderTopWidth: 1.5,
    borderTopColor: HEADER_BG,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  netLabel: { flex: 1, fontSize: 11, fontWeight: 700 },
  netValue: { fontSize: 13, fontWeight: 700 },

  notes: { marginTop: 18 },
  notesLine: { fontSize: 8.5, color: MUTED, marginTop: 2, lineHeight: 1.4 },
});

/** One row of the two columns: earnings on the left, deductions on the right. */
function Halves({ children: [left, right], wrap }: { children: [ReactNode, ReactNode]; wrap?: boolean }) {
  return (
    <View style={local.splitRow} wrap={wrap}>
      <View style={{ width: HALF }}>{left}</View>
      <View style={{ width: HALF, marginLeft: GAP }}>{right}</View>
    </View>
  );
}

function SplitCell({ line }: { line?: PayslipLine }) {
  return (
    <View style={local.cell}>
      <Text style={local.cellLabel}>{line?.label ?? " "}</Text>
      <Text style={local.cellAmount}>{line ? formatAmount(line.amount) : " "}</Text>
    </View>
  );
}

function TotalCell({ label, amount }: { label: string; amount: number }) {
  return (
    <View style={local.totalCell}>
      <Text style={local.totalLabel}>{label}</Text>
      <Text style={local.totalAmount}>{formatAmount(amount)}</Text>
    </View>
  );
}

function HeadCell({ label }: { label: string }) {
  return (
    <View style={styles.tHead}>
      <Text style={[styles.th, { flex: 1 }]}>{label}</Text>
      <Text style={[styles.th, { width: AMOUNT_W, textAlign: "right" }]}>Amount</Text>
    </View>
  );
}

export function PayslipDocument({ data }: { data: PayslipData }) {
  const totals = computePayslipTotals(data);
  const title = payslipTitle(data.payeeType);
  const period = formatMonthKey(data.payPeriod);
  const addressLines = textLines(data.company.address);
  const details = PAYEE_FIELDS[data.payeeType]
    .map((key) => {
      const value = data.payee[key];
      if (!value) return null;
      return {
        key,
        label: payeeFieldLabel(key, data.payeeType),
        value: payeeFieldKind(key) === "date" ? formatInvoiceDate(value) : value,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);
  const rowCount = Math.max(data.earnings.length, data.deductions.length, 1);
  const bank = data.bank;
  const notesLines = textLines(data.notes);

  return (
    <Document title={`${title} ${data.payee.name} ${period}`}>
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <Image src={LOGO_PATH} style={styles.logo} />
          <View style={styles.headerRight}>
            <Text style={styles.docTitle}>{title.toUpperCase()}</Text>
            <Text style={styles.invoiceNo}>For {period}</Text>
            <Text style={styles.balanceLabel}>Net pay</Text>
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
            <MetaRow label="Pay period" value={period} />
            <MetaRow label="Pay date" value={formatInvoiceDate(data.payDate)} />
            {data.attendance ? (
              <>
                <MetaRow label="Working days" value={formatDays(data.attendance.workingDays)} />
                <MetaRow label="Paid days" value={formatDays(data.attendance.paidDays)} />
                <MetaRow label="Loss of pay days" value={formatDays(lossOfPayDays(data.attendance))} />
              </>
            ) : null}
          </View>
        </View>

        {/* Earnings | Deductions */}
        <View style={local.splitHead}>
          <Halves>
            <HeadCell label="Earnings" />
            <HeadCell label="Deductions" />
          </Halves>
        </View>
        {Array.from({ length: rowCount }, (_, i) => (
          <Halves key={i} wrap={false}>
            <SplitCell line={data.earnings[i]} />
            {i === 0 && data.deductions.length === 0 ? (
              <View style={local.cell}>
                <Text style={local.emptyNote}>No deductions</Text>
              </View>
            ) : (
              <SplitCell line={data.deductions[i]} />
            )}
          </Halves>
        ))}

        {/* Totals, net pay and payment details stay on one page. Their text is
            length-capped by the parser, so the block always fits on one. */}
        <View wrap={false}>
          <Halves>
            <TotalCell label="Gross earnings" amount={totals.grossEarnings} />
            <TotalCell label="Total deductions" amount={totals.totalDeductions} />
          </Halves>

          <View style={local.net}>
            <Text style={local.netLabel}>Net pay</Text>
            <Text style={local.netValue}>{formatRupees(totals.netPay)}</Text>
          </View>

          <View style={styles.words}>
            <Text style={styles.wordsLabel}>Net pay in words:</Text>
            <Text style={styles.wordsValue}>{amountInWords(totals.netPay)}</Text>
          </View>

          {data.paymentMode || bank ? (
            <View style={styles.payment}>
              <Text style={styles.paymentTitle}>Payment details</Text>
              {data.paymentMode ? (
                <Text style={styles.paymentLine}>Payment mode: {data.paymentMode}</Text>
              ) : null}
              {bank?.bankName ? <Text style={styles.paymentLine}>Bank: {bank.bankName}</Text> : null}
              {bank?.accountNumber ? (
                <Text style={styles.paymentLine}>Account number: {bank.accountNumber}</Text>
              ) : null}
              {bank?.ifsc ? <Text style={styles.paymentLine}>IFSC: {bank.ifsc}</Text> : null}
            </View>
          ) : null}
        </View>

        {/* Notes flow on their own, so they may continue on the next page. */}
        {notesLines.length > 0 ? (
          <View style={local.notes}>
            <Text style={styles.paymentTitle} minPresenceAhead={24}>
              Notes
            </Text>
            {/* One Text, so its widow and orphan control keeps 2+ lines together across a break. */}
            <Text style={local.notesLine}>{notesLines.join("\n")}</Text>
          </View>
        ) : null}

        {/* Footer */}
        <Text style={styles.footer} fixed>
          This is a computer-generated {title.toLowerCase()} and does not require a signature.
        </Text>
      </Page>
    </Document>
  );
}
