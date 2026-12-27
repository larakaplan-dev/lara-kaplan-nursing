import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { pushAppointment } from '@/lib/calendarSync'
import { APPOINTMENT_STATUSES, CONSULT_TYPES, updateAppointment } from '@/lib/db/appointments'

const UUID = z.string().uuid()

const UpdateAppointmentSchema = z.object({
  starts_at: z.string().min(1).optional(),
  consult_type: z.enum(CONSULT_TYPES).optional(),
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  notes: z.string().nullable().optional(),
  patient_ids: z.array(UUID).optional(),
})

type RouteContext = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const parsed = UpdateAppointmentSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  const { patient_ids, ...fields } = parsed.data
  const { data, error } = await updateAppointment(id, fields, patient_ids)
  if (error || !data) {
    const status = error?.code === 'PGRST116' ? 404 : 500
    return NextResponse.json({ error: error?.message ?? 'Failed' }, { status })
  }

  await logAudit('UPDATE', 'appointments', id, `${data.consult_type} · ${data.starts_at}`, parsed.data)
  await pushAppointment(id)
  return NextResponse.json({ appointment: data })
}
