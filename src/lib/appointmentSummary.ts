import { CONSULT_TYPES, type ConsultType } from '@/lib/db/appointments'

export type PaymentStatus = 'Unpaid' | 'Paid (EFT / Card)' | 'Paid Cash' | 'Paid Cash at Clinic'

export interface SummaryRow {
  appointment_id: string
  date: string
  parent_name: string
  patient_names: string[]
  consult_type: ConsultType
  notes: string | null
  invoice_id: string | null
  invoice_number: string | null
  fee_cents: number
  payment_status: PaymentStatus
}

export interface SummarySnapshot {
  total: number
  by_consult_type: Record<ConsultType, number>
  billed_cents: number
  paid_eft_card_cents: number
  paid_cash_cents: number
  paid_cash_at_clinic_cents: number
  unpaid_cents: number
}

export interface RawAppointmentRow {
  id: string
  starts_at: string
  consult_type: ConsultType
  notes: string | null
  parents: { client_name: string } | null
  appointment_patients: { patients: { baby_name: string | null } | null }[]
  invoices: {
    id: string
    invoice_number: string
    grand_total_cents: number
    status: string
    payment_method: string | null
  }[]
}

const PAID_STATUS: Record<string, PaymentStatus> = {
  'EFT / Card': 'Paid (EFT / Card)',
  Cash: 'Paid Cash',
  'Cash at Clinic': 'Paid Cash at Clinic',
}

/** First and exclusive-last date of a YYYY-MM month. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${month}-01`, to: `${next}-01` }
}

export function summariseAppointments(raw: RawAppointmentRow[]): { snapshot: SummarySnapshot; rows: SummaryRow[] } {
  const snapshot: SummarySnapshot = {
    total: raw.length,
    by_consult_type: Object.fromEntries(CONSULT_TYPES.map(t => [t, 0])) as Record<ConsultType, number>,
    billed_cents: 0,
    paid_eft_card_cents: 0,
    paid_cash_cents: 0,
    paid_cash_at_clinic_cents: 0,
    unpaid_cents: 0,
  }

  const rows = raw.map<SummaryRow>(a => {
    const invoice = a.invoices[0] ?? null
    const fee = invoice?.grand_total_cents ?? 0
    const paidStatus = invoice?.status === 'paid' && invoice.payment_method
      ? PAID_STATUS[invoice.payment_method]
      : undefined

    snapshot.by_consult_type[a.consult_type] += 1
    snapshot.billed_cents += fee
    if (paidStatus === 'Paid (EFT / Card)') snapshot.paid_eft_card_cents += fee
    else if (paidStatus === 'Paid Cash') snapshot.paid_cash_cents += fee
    else if (paidStatus === 'Paid Cash at Clinic') snapshot.paid_cash_at_clinic_cents += fee
    else snapshot.unpaid_cents += fee

    return {
      appointment_id: a.id,
      date: a.starts_at.slice(0, 10),
      parent_name: a.parents?.client_name ?? '',
      patient_names: a.appointment_patients.map(p => p.patients?.baby_name || 'Unnamed baby'),
      consult_type: a.consult_type,
      notes: a.notes,
      invoice_id: invoice?.id ?? null,
      invoice_number: invoice?.invoice_number ?? null,
      fee_cents: fee,
      payment_status: paidStatus ?? 'Unpaid',
    }
  })

  return { snapshot, rows }
}
