import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { listAppointmentsForSummary } from '@/lib/db/appointments'
import { monthRange, summariseAppointments, type RawAppointmentRow } from '@/lib/appointmentSummary'

const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

export async function GET(req: NextRequest) {
  const month = MonthSchema.safeParse(new URL(req.url).searchParams.get('month'))
  if (!month.success) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 })

  const { data, error } = await listAppointmentsForSummary(monthRange(month.data))
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ month: month.data, ...summariseAppointments((data ?? []) as unknown as RawAppointmentRow[]) })
}
