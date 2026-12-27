import { describe, expect, it } from 'vitest'
import { toOutlookEvent } from '../calendarSync'

const appointment = {
  starts_at: '2026-12-28T08:00:00.000Z',
  consult_type: 'Consult Vaccine' as const,
  notes: 'Baby Mia has a fever, mother HIV positive',
  parentName: 'Jane van der Merwe',
}

describe('toOutlookEvent', () => {
  it('builds a POPIA-minimal event: parent initials, consult type and a one hour slot', () => {
    expect(toOutlookEvent(appointment)).toEqual({
      subject: 'Visit: JVDM · Consult Vaccine',
      start: '2026-12-28T08:00:00.000Z',
      end: '2026-12-28T09:00:00.000Z',
    })
  })

  it('never leaks notes or the full parent name into the event', () => {
    const json = JSON.stringify(toOutlookEvent(appointment))
    expect(json).not.toContain('fever')
    expect(json).not.toContain('HIV')
    expect(json).not.toContain('Mia')
    expect(json).not.toContain('Merwe')
  })
})

// ---- pushAppointment: the Graph HTTP seam and the DB client are mocked ----
import { beforeEach, vi } from 'vitest'
import { makeChain } from '@/test-helpers/supabase-mock'
import { createEvent, updateEvent, deleteEvent, GraphNotConnected, GraphReconnectRequired, GraphRequestError } from '@/lib/graph/client'
import { createAdminClient } from '@/lib/supabase/admin'
import { pushAppointment } from '../calendarSync'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/graph/client', async orig => ({
  ...(await orig<typeof import('@/lib/graph/client')>()),
  createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
}))

const APPT_ID = '11111111-1111-4111-8111-111111111111'
const stored = (over = {}) => ({
  id: APPT_ID, starts_at: '2026-12-28T08:00:00.000Z', consult_type: 'Consult Vaccine', status: 'scheduled',
  notes: 'private note', external_event_id: null, external_etag: null,
  parents: { client_name: 'Jane Smith' }, ...over,
})

function setupDb(appointment: unknown) {
  const appointments = makeChain({ data: appointment, error: null })
  vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn(() => appointments) } as never)
  return appointments
}

describe('pushAppointment', () => {
  beforeEach(() => vi.clearAllMocks())

  it('creates an Outlook event for a new appointment and stores its id and etag', async () => {
    const appointments = setupDb(stored())
    vi.mocked(createEvent).mockResolvedValue({ id: 'evt-1', '@odata.etag': 'W/"v1"' })

    const result = await pushAppointment(APPT_ID)

    expect(createEvent).toHaveBeenCalledWith({
      subject: 'Visit: JS · Consult Vaccine',
      start: '2026-12-28T08:00:00.000Z',
      end: '2026-12-28T09:00:00.000Z',
    })
    expect(appointments.update).toHaveBeenCalledWith({ external_event_id: 'evt-1', external_etag: 'W/"v1"' })
    expect(result).toEqual({ synced: true })
  })

  it('updates the existing Outlook event instead of creating a duplicate, refreshing the etag', async () => {
    const appointments = setupDb(stored({ external_event_id: 'evt-1', external_etag: 'W/"v1"', starts_at: '2026-12-29T10:30:00.000Z' }))
    vi.mocked(updateEvent).mockResolvedValue({ id: 'evt-1', '@odata.etag': 'W/"v2"' })

    const result = await pushAppointment(APPT_ID)

    expect(createEvent).not.toHaveBeenCalled()
    expect(updateEvent).toHaveBeenCalledWith('evt-1', {
      subject: 'Visit: JS · Consult Vaccine',
      start: '2026-12-29T10:30:00.000Z',
      end: '2026-12-29T11:30:00.000Z',
    })
    expect(appointments.update).toHaveBeenCalledWith({ external_etag: 'W/"v2"' })
    expect(result).toEqual({ synced: true })
  })

  it('removes the Outlook event and clears the link when the appointment is cancelled', async () => {
    const appointments = setupDb(stored({ status: 'cancelled', external_event_id: 'evt-1', external_etag: 'W/"v1"' }))

    const result = await pushAppointment(APPT_ID)

    expect(deleteEvent).toHaveBeenCalledWith('evt-1')
    expect(updateEvent).not.toHaveBeenCalled()
    expect(appointments.update).toHaveBeenCalledWith({ external_event_id: null, external_etag: null })
    expect(result).toEqual({ synced: true })
  })

  it('creates nothing in Outlook for a cancelled appointment that was never synced', async () => {
    setupDb(stored({ status: 'cancelled' }))

    const result = await pushAppointment(APPT_ID)

    expect(createEvent).not.toHaveBeenCalled()
    expect(deleteEvent).not.toHaveBeenCalled()
    expect(result).toEqual({ synced: true })
  })

  it.each([
    ['Outlook is not connected', new GraphNotConnected(), 'not_connected'],
    ['the Outlook connection has expired', new GraphReconnectRequired(), 'reconnect_required'],
    ['Graph is failing', new GraphRequestError(503, 'down'), 'error'],
  ])('degrades gracefully without throwing when %s', async (_label, failure, reason) => {
    const appointments = setupDb(stored())
    vi.mocked(createEvent).mockRejectedValue(failure)

    await expect(pushAppointment(APPT_ID)).resolves.toEqual({ synced: false, reason })
    expect(appointments.update).not.toHaveBeenCalled()
  })
})
