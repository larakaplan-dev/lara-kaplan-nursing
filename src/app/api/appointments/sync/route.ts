import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { syncFromOutlook } from '@/lib/calendarSync'
import { createAdminClient } from '@/lib/supabase/admin'

const RangeSchema = z.object({ from: z.iso.date(), to: z.iso.date() })

// Called on calendar load and on the manual refresh button. Sync problems never fail the request:
// the calendar keeps working from local data.
export async function POST(req: NextRequest) {
  const range = RangeSchema.safeParse(await req.json())
  if (!range.success) return NextResponse.json({ error: 'from and to must be YYYY-MM-DD' }, { status: 400 })
  const { from, to } = range.data

  const sync = await syncFromOutlook({ from: `${from}T00:00:00.000Z`, to: `${to}T00:00:00.000Z` })

  const { data, error } = await createAdminClient()
    .from('external_calendar_events')
    .select('id, subject, starts_at, ends_at')
    .gte('starts_at', from)
    .lt('starts_at', to)
    .order('starts_at', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ sync, unlinked: data })
}
