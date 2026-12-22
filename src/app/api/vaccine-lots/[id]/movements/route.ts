import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { listStockMovements, recordStockMovement } from '@/lib/db/vaccineLots'

const UUID = z.string().uuid()
const Reason = z.string().trim().min(1, 'reason is required')

// Wastage and write-offs take a positive dose count to remove;
// adjustments (count corrections) take a signed, non-zero delta.
const MovementSchema = z.discriminatedUnion('movement_type', [
  z.object({
    movement_type: z.enum(['wastage', 'expired_write_off']),
    doses: z.number().int().positive('doses must be a positive whole number'),
    reason: Reason,
  }),
  z.object({
    movement_type: z.literal('adjustment'),
    quantity_delta: z.number().int().refine((n) => n !== 0, 'quantity_delta cannot be zero'),
    reason: Reason,
  }),
])

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const { data, error } = await listStockMovements(id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ movements: data ?? [] })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const parsed = MovementSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 })

  const input = parsed.data
  const quantity_delta = input.movement_type === 'adjustment' ? input.quantity_delta : -input.doses

  const { data: lot, error } = await recordStockMovement({
    lot_id: id,
    movement_type: input.movement_type,
    quantity_delta,
    reason: input.reason,
  })
  if (error?.code === '23514') {
    return NextResponse.json({ error: 'Not enough doses in this lot for that movement' }, { status: 409 })
  }
  if (error?.code === 'P0002') return NextResponse.json({ error: 'Vaccine lot not found' }, { status: 404 })
  if (error || !lot) return NextResponse.json({ error: error?.message ?? 'Failed to record movement' }, { status: 500 })

  await logAudit('UPDATE', 'vaccine_lots', id,
    `${lot.batch_number} · ${input.movement_type} ${quantity_delta} · ${input.reason}`,
    { movement_type: input.movement_type, quantity_delta })
  return NextResponse.json({ lot }, { status: 201 })
}
