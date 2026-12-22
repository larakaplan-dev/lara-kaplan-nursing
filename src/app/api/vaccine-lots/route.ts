import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { listVaccineLots, receiveVaccineLot } from '@/lib/db/vaccineLots'
import { lotStatus, practiceToday } from '@/lib/vaccineLots'
import type { VaccineLot } from '@/types'

type LotRow = VaccineLot & { vaccine_catalog: { name: string } | null }

export async function GET() {
  const { data, error } = await listVaccineLots()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const today = practiceToday()
  const lots = ((data ?? []) as LotRow[]).map(({ vaccine_catalog, ...lot }) => ({
    ...lot,
    vaccine_name: vaccine_catalog?.name ?? null,
    status: lotStatus(lot, today),
  }))
  return NextResponse.json({ lots })
}

const ReceiveLotSchema = z.object({
  vaccine_id: z.string().uuid('vaccine_id must be a valid UUID'),
  batch_number: z.string().trim().min(1, 'batch_number is required'),
  expiry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expiry_date must be YYYY-MM-DD'),
  quantity: z.number().int().positive('quantity must be a positive whole number'),
  reason: z.string().nullable().optional(),
})

export async function POST(req: NextRequest) {
  const parsed = ReceiveLotSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 })

  const { data: lot, error } = await receiveVaccineLot(parsed.data)
  if (error?.code === '23505') {
    return NextResponse.json({ error: 'This batch number has already been received for this vaccine' }, { status: 409 })
  }
  if (error || !lot) return NextResponse.json({ error: error?.message ?? 'Failed to receive lot' }, { status: 500 })

  await logAudit('CREATE', 'vaccine_lots', lot.id,
    `${lot.batch_number} · exp ${lot.expiry_date} · ${lot.initial_quantity} doses`)
  return NextResponse.json({ lot }, { status: 201 })
}
