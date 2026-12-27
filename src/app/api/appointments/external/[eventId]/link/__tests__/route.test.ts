import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))
vi.mock('@/lib/graph/client', async orig => ({
  ...(await orig<typeof import('@/lib/graph/client')>()),
  createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(),
}))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { createEvent } from '@/lib/graph/client'
import { POST } from '../route'

const EVENT_ID = 'AAMkAGI2-evt-9'
const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const APPT_ID = '44444444-4444-4444-8444-444444444444'
const EXTERNAL = { id: EVENT_ID, subject: 'Dentist', starts_at: '2026-12-30T07:00:00.000Z', ends_at: '2026-12-30T08:00:00.000Z' }

function setup(external: unknown = EXTERNAL) {
  const chains = {
    external_calendar_events: makeChain({ data: external, error: external ? null : { message: 'none', code: 'PGRST116' } }),
    appointments: makeChain({ data: { id: APPT_ID, parent_id: PARENT_ID, consult_type: 'Clinic', starts_at: EXTERNAL.starts_at }, error: null }),
    parents: makeChain({ data: { id: PARENT_ID, client_name: 'Jane Smith' }, error: null }),
  } as Record<string, ReturnType<typeof makeChain>>
  vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn((t: string) => chains[t]) } as never)
  return chains
}
const ctx = (eventId = EVENT_ID) => ({ params: Promise.resolve({ eventId }) })
const post = (body: unknown) => new NextRequest(new URL('http://localhost/api/appointments/external/x/link'), {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

beforeEach(() => vi.clearAllMocks())

describe('POST /api/appointments/external/[eventId]/link', () => {
  it('promotes an unlinked Outlook event to an appointment for an existing parent, without duplicating the event', async () => {
    const chains = setup()

    const res = await POST(post({ parent_id: PARENT_ID, consult_type: 'Clinic' }), ctx())

    expect(res.status).toBe(201)
    expect(chains.appointments.insert).toHaveBeenCalledWith(expect.objectContaining({
      parent_id: PARENT_ID, consult_type: 'Clinic', starts_at: EXTERNAL.starts_at, external_event_id: EVENT_ID,
    }))
    expect(chains.external_calendar_events.delete).toHaveBeenCalled()
    expect(chains.external_calendar_events.eq).toHaveBeenCalledWith('id', EVENT_ID)
    expect(createEvent).not.toHaveBeenCalled()
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'appointments', APPT_ID, expect.any(String))
    expect((await res.json()).appointment.id).toBe(APPT_ID)
  })

  it('creates the parent first when linking to a new client', async () => {
    const chains = setup()

    const res = await POST(post({ new_parent: { client_name: 'Jane Smith', contact_number: '0821234567' }, consult_type: 'Bris' }), ctx())

    expect(res.status).toBe(201)
    expect(chains.parents.insert).toHaveBeenCalledWith([{ client_name: 'Jane Smith', contact_number: '0821234567' }])
    expect(chains.appointments.insert).toHaveBeenCalledWith(expect.objectContaining({ parent_id: PARENT_ID, external_event_id: EVENT_ID }))
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'parents', PARENT_ID, 'Jane Smith')
  })

  it('returns 404 and creates nothing for an unknown external event', async () => {
    const chains = setup(null)

    const res = await POST(post({ parent_id: PARENT_ID, consult_type: 'Clinic' }), ctx())

    expect(res.status).toBe(404)
    expect(chains.appointments.insert).not.toHaveBeenCalled()
  })

  it('requires either an existing parent or a new one, not neither and not both', async () => {
    setup()
    expect((await POST(post({ consult_type: 'Clinic' }), ctx())).status).toBe(400)
    expect((await POST(post({ parent_id: PARENT_ID, new_parent: { client_name: 'X' }, consult_type: 'Clinic' }), ctx())).status).toBe(400)
  })
})
