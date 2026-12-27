import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/graph/client', async orig => ({
  ...(await orig<typeof import('@/lib/graph/client')>()),
  deltaEvents: vi.fn(),
}))

import { createAdminClient } from '@/lib/supabase/admin'
import { deltaEvents } from '@/lib/graph/client'
import { syncFromOutlook } from '../calendarSync'

const RANGE = { from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' }

const linked = (over = {}) => ({
  id: 'appt-1', external_event_id: 'evt-1', starts_at: '2026-12-28T08:00:00.000Z', status: 'scheduled', ...over,
})

/** appointments = rows whose external_event_id matches; external = stored unlinked events */
function setupDb(appointments: unknown[] = [], external: unknown[] = []) {
  const chains = {
    appointments: makeChain({ data: appointments, error: null }),
    external_calendar_events: makeChain({ data: external, error: null }),
  } as Record<string, ReturnType<typeof makeChain>>
  vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn((t: string) => chains[t]) } as never)
  return chains
}

const delta = (events: unknown[]) =>
  vi.mocked(deltaEvents).mockResolvedValue({ events, deltaLink: 'dl-2' } as never)

beforeEach(() => vi.clearAllMocks())

describe('syncFromOutlook', () => {
  it('moves a linked appointment when its Outlook event time changed', async () => {
    const chains = setupDb([linked()])
    delta([{ id: 'evt-1', '@odata.etag': 'W/"v9"', start: { dateTime: '2026-12-28T10:15:00.0000000' } }])

    const result = await syncFromOutlook(RANGE)

    expect(deltaEvents).toHaveBeenCalledWith(RANGE)
    expect(chains.appointments.update).toHaveBeenCalledWith({
      starts_at: '2026-12-28T10:15:00.000Z', external_etag: 'W/"v9"',
    })
    expect(result).toMatchObject({ synced: true, updated: 1 })
  })

  it('ignores the echo of our own push when the time has not changed', async () => {
    const chains = setupDb([linked()])
    delta([{ id: 'evt-1', '@odata.etag': 'W/"v2"', start: { dateTime: '2026-12-28T08:00:00.0000000' } }])

    const result = await syncFromOutlook(RANGE)

    expect(chains.appointments.update).not.toHaveBeenCalled()
    expect(result).toMatchObject({ synced: true, updated: 0 })
  })

  it('marks an appointment cancelled, not deleted, when its Outlook event was deleted', async () => {
    const chains = setupDb([linked()])
    delta([{ id: 'evt-1', '@removed': { reason: 'deleted' } }])

    const result = await syncFromOutlook(RANGE)

    expect(chains.appointments.update).toHaveBeenCalledWith({
      status: 'cancelled', external_event_id: null, external_etag: null,
    })
    expect(chains.appointments.delete).not.toHaveBeenCalled()
    expect(result).toMatchObject({ synced: true, updated: 1 })
  })

  it('stores Outlook events that match no appointment as unlinked blocks', async () => {
    const chains = setupDb([])
    delta([{
      id: 'evt-9', subject: 'Dentist', '@odata.etag': 'W/"v1"',
      start: { dateTime: '2026-12-30T07:00:00.0000000' }, end: { dateTime: '2026-12-30T08:00:00.0000000' },
    }])

    const result = await syncFromOutlook(RANGE)

    expect(chains.external_calendar_events.upsert).toHaveBeenCalledWith([{
      id: 'evt-9', subject: 'Dentist', starts_at: '2026-12-30T07:00:00.000Z', ends_at: '2026-12-30T08:00:00.000Z',
    }])
    expect(chains.appointments.update).not.toHaveBeenCalled()
    expect(result).toMatchObject({ synced: true, updated: 0 })
  })

  it('drops an unlinked block when its Outlook event is deleted', async () => {
    const chains = setupDb([])
    delta([{ id: 'evt-9', '@removed': { reason: 'deleted' } }])

    await syncFromOutlook(RANGE)

    expect(chains.external_calendar_events.delete).toHaveBeenCalled()
    expect(chains.external_calendar_events.in).toHaveBeenCalledWith('id', ['evt-9'])
    expect(chains.external_calendar_events.upsert).not.toHaveBeenCalled()
  })
})
