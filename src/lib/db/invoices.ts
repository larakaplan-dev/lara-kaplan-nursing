import { createAdminClient } from '@/lib/supabase/admin'
import type { Invoice, InvoiceServiceLine, InvoiceVaccineLine } from '@/types'

type UpdateInvoiceInput = Partial<Pick<Invoice, 'status' | 'payment_method' | 'notes' | 'invoice_date' | 'patient_id' | 'patient_name' | 'patient_dob'>>

// SQLSTATEs raised by create_invoice_with_lines / replace_invoice_lines
// (see 20261223100000_parent_scoped_invoices.sql)
const INVOICE_RPC_ERRORS: Record<string, { status: number; message?: string }> = {
  // The unique index on invoice_vaccine_lines.vaccination_record_id is the only one these RPCs can hit.
  '23505': { status: 409, message: 'A vaccination on this invoice is already billed on another invoice' },
  LK006: { status: 409 }, // invoice is not a draft
  LK007: { status: 422 }, // patient or vaccination does not belong to the invoice's parent
  P0002: { status: 404 }, // invoice not found
}

/** HTTP status and message for an error raised by an invoice RPC. Unknown errors are 500. */
export function invoiceRpcError(error: { message: string; code?: string }): { status: number; message: string } {
  const mapped = error.code ? INVOICE_RPC_ERRORS[error.code] : undefined
  return { status: mapped?.status ?? 500, message: mapped?.message ?? error.message }
}

/** Invoice ids on which a Patient is attributed on at least one line (ADR-0001). */
async function invoiceIdsForPatient(patientId: string): Promise<string[]> {
  const db = createAdminClient()
  const [services, vaccines] = await Promise.all([
    db.from('invoice_service_lines').select('invoice_id').eq('patient_id', patientId),
    db.from('invoice_vaccine_lines').select('invoice_id').eq('patient_id', patientId),
  ])
  const rows = [...(services.data ?? []), ...(vaccines.data ?? [])] as { invoice_id: string }[]
  return [...new Set(rows.map(r => r.invoice_id))]
}

/** patient_id must be a validated UUID: it is interpolated into a PostgREST filter. */
export async function listInvoices(opts: {
  patient_id?: string
  status?: string
  limit?: number
} = {}) {
  const { patient_id, status, limit = 50 } = opts
  const db = createAdminClient()
  let q = db
    .from('invoices')
    .select('*', { count: 'exact' })
    .order('invoice_date', { ascending: false })
    .limit(limit)
  if (patient_id) {
    // A multi-patient invoice has no single header patient, so match on its lines too
    const ids = await invoiceIdsForPatient(patient_id)
    q = ids.length > 0
      ? q.or(`patient_id.eq.${patient_id},id.in.(${ids.join(',')})`)
      : q.eq('patient_id', patient_id)
  }
  if (status) q = q.eq('status', status)
  return q
}

export async function getInvoiceWithLines(id: string): Promise<{
  data: (Invoice & { service_lines: InvoiceServiceLine[]; vaccine_lines: InvoiceVaccineLine[] }) | null
  error: { message: string; code?: string } | null
}> {
  const db = createAdminClient()
  const [invoiceRes, serviceRes, vaccineRes] = await Promise.all([
    db.from('invoices').select('*').eq('id', id).single(),
    db.from('invoice_service_lines').select('*').eq('invoice_id', id).order('sort_order'),
    db.from('invoice_vaccine_lines').select('*').eq('invoice_id', id).order('sort_order'),
  ])
  if (invoiceRes.error) return { data: null, error: invoiceRes.error }

  const serviceLines = (serviceRes.data ?? []) as InvoiceServiceLine[]
  const vaccineLines = (vaccineRes.data ?? []) as InvoiceVaccineLine[]

  // Resolve per-line Patient names (ADR-0001) in one query
  const patientIds = [...new Set(
    [...serviceLines, ...vaccineLines].flatMap(l => (l.patient_id ? [l.patient_id] : [])),
  )]
  const names = new Map<string, string>()
  if (patientIds.length > 0) {
    const { data: patients } = await db.from('patients').select('id, baby_name').in('id', patientIds)
    for (const p of (patients ?? []) as { id: string; baby_name: string | null }[]) {
      names.set(p.id, p.baby_name || 'Unnamed baby')
    }
  }
  const withName = <T extends { patient_id: string | null }>(l: T) => ({
    ...l,
    patient_name: l.patient_id ? names.get(l.patient_id) ?? null : null,
  })

  return {
    data: {
      ...invoiceRes.data as Invoice,
      service_lines: serviceLines.map(withName),
      vaccine_lines: vaccineLines.map(withName),
    },
    error: null,
  }
}

export function createInvoiceWithLines(payload: {
  invoice: object
  service_lines: object[]
  vaccine_lines: object[]
}) {
  return createAdminClient()
    .rpc('create_invoice_with_lines', {
      p_invoice: payload.invoice,
      p_service_lines: payload.service_lines,
      p_vaccine_lines: payload.vaccine_lines,
    })
    .single()
}

/** A null lines array leaves that line type unchanged; an empty array removes all of it. */
export function replaceInvoiceLines(id: string, lines: {
  service_lines?: object[]
  vaccine_lines?: object[]
}) {
  return createAdminClient()
    .rpc('replace_invoice_lines', {
      p_invoice_id: id,
      p_service_lines: lines.service_lines ?? null,
      p_vaccine_lines: lines.vaccine_lines ?? null,
    })
    .single()
}

export function getInvoiceStatus(id: string) {
  return createAdminClient().from('invoices').select('status').eq('id', id).single()
}

export function updateInvoice(id: string, input: UpdateInvoiceInput) {
  return createAdminClient().from('invoices').update(input).eq('id', id).select().single()
}
