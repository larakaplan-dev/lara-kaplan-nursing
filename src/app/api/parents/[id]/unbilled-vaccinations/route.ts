import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { listUnbilledVaccinationsForParent } from '@/lib/db/unbilledVaccinations'

const UUID = z.string().uuid()

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: RouteContext) {
  const { id } = await params
  if (!UUID.safeParse(id).success) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })

  const { data, error } = await listUnbilledVaccinationsForParent(id)
  if (error) {
    const status = error.code === 'PGRST116' ? 404 : 500
    return NextResponse.json({ error: error.message }, { status })
  }
  return NextResponse.json({ vaccinations: data })
}
