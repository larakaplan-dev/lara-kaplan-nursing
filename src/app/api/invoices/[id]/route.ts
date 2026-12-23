import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import type { Invoice } from '@/types'
import { getInvoiceStatus, getInvoiceWithLines, invoiceRpcError, replaceInvoiceLines, updateInvoice } from '@/lib/db/invoices'

const UUID = z.string().uuid()

const LineSchema = z.looseObject({
  patient_id: z.string().uuid('line patient_id must be a valid UUID').nullable().optional(),
})

const UpdateInvoiceSchema = z.object({
  status: z.enum(['draft', 'sent', 'paid']).optional(),
  payment_method: z.enum(['EFT / Card', 'Cash', 'Cash at Clinic']).optional(),
  notes: z.string().nullable().optional(),
  invoice_date: z.string().optional(),
  // Who the invoice is billed to; editable only while a draft, together with the lines
  patient_id: z.string().uuid('patient_id must be a valid UUID').nullable().optional(),
  patient_name: z.string().min(1).optional(),
  patient_dob: z.string().nullable().optional(),
  service_lines: z.array(LineSchema).optional(),
  vaccine_lines: z.array(LineSchema).optional(),
}).refine(
  (v) => v.status !== 'paid' || v.payment_method !== undefined,
  { message: 'payment_method is required when marking an invoice paid', path: ['payment_method'] },
)

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const { data, error } = await getInvoiceWithLines(id)
  if (error) {
    const status = error.code === 'PGRST116' ? 404 : 500
    return NextResponse.json({ error: error.message }, { status })
  }
  return NextResponse.json({ invoice: data })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })
  const body = await req.json()

  const parsed = UpdateInvoiceSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 })

  const { service_lines, vaccine_lines, ...fields } = parsed.data

  const editsDraftOnly = !!service_lines || !!vaccine_lines
    || fields.patient_id !== undefined || fields.patient_name !== undefined || fields.patient_dob !== undefined

  let replaced: Invoice | null = null
  if (editsDraftOnly) {
    const { data: current, error: statusError } = await getInvoiceStatus(id)
    if (statusError) {
      const status = statusError.code === 'PGRST116' ? 404 : 500
      return NextResponse.json({ error: statusError.message }, { status })
    }
    if (current.status !== 'draft') {
      return NextResponse.json({ error: 'Line items and billed patients can only be edited while the invoice is a draft' }, { status: 409 })
    }
  }

  if (service_lines || vaccine_lines) {
    const { data: rpcData, error: rpcError } = await replaceInvoiceLines(id, { service_lines, vaccine_lines })
    if (rpcError) {
      const { status, message } = invoiceRpcError(rpcError)
      return NextResponse.json({ error: message }, { status })
    }
    replaced = rpcData as Invoice
  }

  if (replaced && Object.keys(fields).length === 0) {
    await logAudit('UPDATE', 'invoices', id, `${replaced.invoice_number} · ${replaced.patient_name}`, { lines: 'replaced' })
    return NextResponse.json({ invoice: replaced })
  }

  const { data, error } = await updateInvoice(id, fields)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit('UPDATE', 'invoices', id,
    `${data.invoice_number} · ${data.patient_name}`,
    body.status ? { status: body.status } : undefined)
  return NextResponse.json({ invoice: data })
}
