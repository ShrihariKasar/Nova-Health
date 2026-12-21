// Front desk receipt lines (Job A Task 6, 7 Dec 2026): printed from the visit the server holds, never from a browser
// invoice copy. The receipt number is the server's (OPD-R######); without one the slip says so and makes none up.
// Pure, so it can be tested without a browser; printing is printDeskReceipt in deskFees.ts.

/** The visit fields a receipt needs (a subset of SharedQueueToken). */
export interface ReceiptVisit {
  patient: string;
  uhid: string;
  invoiceNo?: string;
  paymentMode?: string;
  totalFee?: number;
  feeLines?: Array<{ label: string; amount: number }>;
}

export const deskReceiptLines = (t: ReceiptVisit, format: (n: number) => string): Array<[string, string]> => {
  const charged = (t.feeLines || []).filter((l) => l.amount > 0);
  const total = t.totalFee ?? charged.reduce((s, l) => s + l.amount, 0);
  return [
    ['Patient', t.patient],
    ['UHID', t.uhid],
    ['Receipt', t.invoiceNo || '—'],
    ...(charged.length ? charged.map((l): [string, string] => [l.label, format(l.amount)]) : [['Consultation and desk charges', format(total)] as [string, string]]),
    ['Total paid', format(total)],
    ['Mode', t.paymentMode || '—'],
  ];
};
