import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { listInvoices, createInvoiceWithLines, invoiceRpcError } from '@/lib/db/invoices'
import type { Invoice } from '@/types'

const LineSchema = z.looseObject({
  patient_id: z.string().uuid('line patient_id must be a valid UUID').nullable().optional(),
})

const CreateInvoiceSchema = z.object({
  service_lines: z.array(LineSchema).optional(),
  vaccine_lines: z.array(LineSchema).optional(),
  patient_id: z.string().uuid('patient_id must be a valid UUID').nullable().optional(),
  parent_id: z.string().uuid('parent_id must be a valid UUID'),
  invoice_date: z.string().min(1, 'invoice_date is required'),
  patient_name: z.string().nullable().optional(),
})

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const patientId = searchParams.get('patient_id') ?? undefined
  if (patientId && !z.string().uuid().safeParse(patientId).success) {
    return NextResponse.json({ error: 'Invalid patient_id' }, { status: 400 })
  }
  const { data, error, count } = await listInvoices({
    patient_id: patientId,
    status: searchParams.get('status') ?? undefined,
    limit: parseInt(searchParams.get('limit') || '50'),
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ invoices: data, total: count })
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const parsed = CreateInvoiceSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  const { service_lines, vaccine_lines, ...invoiceData } = body
  const { data: invoiceRaw, error } = await createInvoiceWithLines({
    invoice: invoiceData,
    service_lines: service_lines ?? [],
    vaccine_lines: vaccine_lines ?? [],
  })
  if (error) {
    const { status, message } = invoiceRpcError(error)
    return NextResponse.json({ error: message }, { status })
  }

  const invoice = invoiceRaw as Invoice
  await logAudit('CREATE', 'invoices', invoice.id, `${invoice.invoice_number} · ${invoice.patient_name}`)
  return NextResponse.json({ invoice }, { status: 201 })
}
