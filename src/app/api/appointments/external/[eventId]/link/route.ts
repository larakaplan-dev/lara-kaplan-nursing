import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { CONSULT_TYPES, createAppointment } from '@/lib/db/appointments'
import { createParent } from '@/lib/db/parents'
import { createAdminClient } from '@/lib/supabase/admin'

const LinkSchema = z.object({
  parent_id: z.string().uuid().optional(),
  new_parent: z.object({
    client_name: z.string().min(1),
    contact_number: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
  }).optional(),
  consult_type: z.enum(CONSULT_TYPES),
  notes: z.string().nullable().optional(),
  patient_ids: z.array(z.string().uuid()).default([]),
}).refine(v => Boolean(v.parent_id) !== Boolean(v.new_parent), {
  message: 'Provide exactly one of parent_id or new_parent',
})

type RouteContext = { params: Promise<{ eventId: string }> }

// Promotes an unlinked Outlook event to a full Appointment. The Outlook event is adopted
// (external_event_id), never recreated, so the calendar does not get a duplicate.
export async function POST(req: NextRequest, { params }: RouteContext) {
  const { eventId } = await params
  const parsed = LinkSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  const supabase = createAdminClient()
  const { data: external, error: extError } = await supabase
    .from('external_calendar_events').select('id, starts_at').eq('id', eventId).single()
  if (extError || !external) return NextResponse.json({ error: 'External event not found' }, { status: 404 })

  const { parent_id: existingParentId, new_parent, ...rest } = parsed.data
  let parentId = existingParentId
  if (new_parent) {
    const { data: parent, error: parentError } = await createParent(new_parent)
    if (parentError || !parent) return NextResponse.json({ error: parentError?.message ?? 'Failed' }, { status: 500 })
    await logAudit('CREATE', 'parents', parent.id, parent.client_name)
    parentId = parent.id
  }

  const { data, error } = await createAppointment({
    ...rest, parent_id: parentId!, starts_at: external.starts_at, external_event_id: eventId,
  })
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'Failed' }, { status: 500 })

  await supabase.from('external_calendar_events').delete().eq('id', eventId)
  await logAudit('CREATE', 'appointments', data.id, `${data.consult_type} · ${data.starts_at}`)
  return NextResponse.json({ appointment: data }, { status: 201 })
}
