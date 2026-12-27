import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/calendarSync', () => ({ syncFromOutlook: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { syncFromOutlook } from '@/lib/calendarSync'
import { POST } from '../route'

const UNLINKED = { id: 'evt-9', subject: 'Dentist', starts_at: '2026-12-30T07:00:00.000Z', ends_at: '2026-12-30T08:00:00.000Z' }

function setup(unlinked: unknown[] = [UNLINKED]) {
  const chain = makeChain({ data: unlinked, error: null })
  vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn(() => chain) } as never)
  return chain
}
const post = (body: unknown) => new NextRequest(new URL('http://localhost/api/appointments/sync'), {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
const RANGE = { from: '2026-12-01', to: '2027-01-01' }

beforeEach(() => vi.clearAllMocks())

describe('POST /api/appointments/sync', () => {
  it('pulls Outlook changes for the range and returns the unlinked external events in it', async () => {
    const chain = setup()
    vi.mocked(syncFromOutlook).mockResolvedValue({ synced: true, updated: 2 })

    const res = await POST(post(RANGE))

    expect(res.status).toBe(200)
    expect(syncFromOutlook).toHaveBeenCalledWith({ from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' })
    expect(chain.gte).toHaveBeenCalledWith('starts_at', '2026-12-01')
    expect(chain.lt).toHaveBeenCalledWith('starts_at', '2027-01-01')
    expect(await res.json()).toEqual({ sync: { synced: true, updated: 2 }, unlinked: [UNLINKED] })
  })

  it('still returns 200 with the stored unlinked events when Outlook is disconnected', async () => {
    setup()
    vi.mocked(syncFromOutlook).mockResolvedValue({ synced: false, reason: 'reconnect_required' })

    const res = await POST(post(RANGE))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ sync: { synced: false, reason: 'reconnect_required' }, unlinked: [UNLINKED] })
  })

  it('rejects a malformed range', async () => {
    setup()
    expect((await POST(post({ from: 'nope', to: RANGE.to }))).status).toBe(400)
    expect(syncFromOutlook).not.toHaveBeenCalled()
  })
})
