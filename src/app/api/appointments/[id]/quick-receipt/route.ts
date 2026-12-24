import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { getAppointment } from '@/lib/db/appointments'
import { createInvoiceWithLines, invoiceRpcError } from '@/lib/db/invoices'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Invoice } from '@/types'

const UUID = z.string().uuid()

const QuickReceiptSchema = z.object({
  payment_method: z.enum(['Cash', 'Cash at Clinic']),
  service_lines: z.array(z.looseObject({})).min(1, 'at least one service line is required'),
  services_total_cents: z.number().int().nonnegative(),
  grand_total_cents: z.number().int().nonnegative(),
})

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const parsed = QuickReceiptSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  const { payment_method, service_lines, services_total_cents, grand_total_cents } = parsed.data

  const { data: appt, error: apptError } = await getAppointment(id)
  if (apptError || !appt) {
    const status = apptError?.code === 'PGRST116' ? 404 : 500
    return NextResponse.json({ error: apptError?.message ?? 'Failed' }, { status })
  }

  const { data: draftRaw, error: createError } = await createInvoiceWithLines({
    invoice: {
      parent_id: appt.parent_id,
      patient_name: appt.parents?.client_name ?? null,
      invoice_date: String(appt.starts_at).slice(0, 10),
      status: 'draft',
      services_total_cents,
      grand_total_cents,
    },
    service_lines,
    vaccine_lines: [],
  })
  if (createError) {
    const { status, message } = invoiceRpcError(createError)
    return NextResponse.json({ error: message }, { status })
  }
  const draft = draftRaw as Invoice

  const { data: paid, error: payError } = await createAdminClient()
    .from('invoices')
    .update({ appointment_id: id, status: 'paid', payment_method })
    .eq('id', draft.id)
    .select()
    .single()
  if (payError) return NextResponse.json({ error: payError.message }, { status: 500 })

  await logAudit('CREATE', 'invoices', draft.id, `${draft.invoice_number} · ${draft.patient_name}`, { appointment_id: id })
  return NextResponse.json({ invoice: paid }, { status: 201 })
}
