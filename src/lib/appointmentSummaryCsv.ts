import type { SummaryRow } from '@/lib/appointmentSummary'

const HEADER = ['Date', 'Parent', 'Patients', 'Consult Type', 'Notes', 'Invoice', 'Fee (R)', 'Payment Status']

function cell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/** CSV for Excel: CRLF line endings and a UTF-8 BOM. */
export function summaryToCsv(rows: SummaryRow[]): string {
  const lines = rows.map(r => [
    r.date,
    r.parent_name,
    r.patient_names.join('; '),
    r.consult_type,
    r.notes ?? '',
    r.invoice_number ?? '',
    (r.fee_cents / 100).toFixed(2),
    r.payment_status,
  ].map(cell).join(','))
  return '\uFEFF' + [HEADER.join(','), ...lines].join('\r\n')
}
