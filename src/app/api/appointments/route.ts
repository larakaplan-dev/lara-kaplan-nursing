import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { pushAppointment } from '@/lib/calendarSync'
import { CONSULT_TYPES, createAppointment, listAppointments } from '@/lib/db/appointments'

const CreateAppointmentSchema = z.object({
  parent_id: z.string().uuid('parent_id must be a valid UUID'),
  starts_at: z.string().min(1, 'starts_at is required'),
  consult_type: z.enum(CONSULT_TYPES),
  notes: z.string().nullable().optional(),
  patient_ids: z.array(z.string().uuid()).default([]),
})

const RangeSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
})

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const range = RangeSchema.safeParse({ from: searchParams.get('from'), to: searchParams.get('to') })
  if (!range.success) return NextResponse.json({ error: 'from and to must be YYYY-MM-DD' }, { status: 400 })

  const { data, error } = await listAppointments(range.data)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ appointments: data })
}

export async function POST(req: NextRequest) {
  const parsed = CreateAppointmentSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

  const { data, error } = await createAppointment(parsed.data)
  if (error || !data) return NextResponse.json({ error: error?.message ?? 'Failed' }, { status: 500 })

  await logAudit('CREATE', 'appointments', data.id, `${data.consult_type} · ${data.starts_at}`)
  await pushAppointment(data.id)
  return NextResponse.json({ appointment: data }, { status: 201 })
}
