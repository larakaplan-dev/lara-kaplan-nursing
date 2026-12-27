import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))
vi.mock('@/lib/calendarSync', () => ({ pushAppointment: vi.fn().mockResolvedValue({ synced: true }) }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { pushAppointment } from '@/lib/calendarSync'
import { GET, POST } from '../route'

const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const APPT = {
  id: '44444444-4444-4444-8444-444444444444',
  parent_id: PARENT_ID,
  starts_at: '2026-12-28T09:00:00.000Z',
  consult_type: 'Ante natal class',
  status: 'scheduled',
  notes: null,
}

function post(body: unknown) {
  return new NextRequest(new URL('http://localhost/api/appointments'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => vi.clearAllMocks())

describe('POST /api/appointments', () => {
  it('creates a zero-patient ante natal appointment and audits it', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: APPT, error: null }))

    const res = await POST(post({
      parent_id: PARENT_ID,
      starts_at: APPT.starts_at,
      consult_type: 'Ante natal class',
      patient_ids: [],
    }))

    expect(res.status).toBe(201)
    expect((await res.json()).appointment.consult_type).toBe('Ante natal class')
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'appointments', APPT.id, expect.any(String))
  })
})

describe('POST /api/appointments — Outlook sync', () => {
  const body = { parent_id: PARENT_ID, starts_at: APPT.starts_at, consult_type: 'Ante natal class', patient_ids: [] }

  it('pushes the new appointment to Outlook', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: APPT, error: null }))

    await POST(post(body))

    expect(pushAppointment).toHaveBeenCalledWith(APPT.id)
  })

  it('still creates the appointment when Outlook sync fails', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: APPT, error: null }))
    vi.mocked(pushAppointment).mockResolvedValueOnce({ synced: false, reason: 'reconnect_required' })

    const res = await POST(post(body))

    expect(res.status).toBe(201)
  })
})

describe('GET /api/appointments', () => {
  it('lists appointments within the requested date range', async () => {
    const client = makeClient({ data: [APPT], error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await GET(new NextRequest(
      new URL('http://localhost/api/appointments?from=2026-12-01&to=2027-01-01'),
    ))

    expect(res.status).toBe(200)
    expect((await res.json()).appointments).toEqual([APPT])
    expect(client._chain.gte).toHaveBeenCalledWith('starts_at', '2026-12-01')
    expect(client._chain.lt).toHaveBeenCalledWith('starts_at', '2027-01-01')
  })

  it('rejects a request without a valid date range', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: [], error: null }))
    const res = await GET(new NextRequest(new URL('http://localhost/api/appointments?from=nope')))
    expect(res.status).toBe(400)
  })
})
