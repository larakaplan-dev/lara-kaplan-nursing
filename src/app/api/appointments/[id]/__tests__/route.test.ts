import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))
vi.mock('@/lib/calendarSync', () => ({ pushAppointment: vi.fn().mockResolvedValue({ synced: true }) }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { pushAppointment } from '@/lib/calendarSync'
import { PATCH } from '../route'

const ID = '44444444-4444-4444-8444-444444444444'
const PATIENT_ID = '11111111-1111-4111-8111-111111111111'
const APPT = { id: ID, consult_type: 'Clinic', status: 'completed', starts_at: '2026-12-28T09:00:00.000Z' }

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
function patch(body: unknown) {
  return new NextRequest(new URL(`http://localhost/api/appointments/${ID}`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => vi.clearAllMocks())

describe('PATCH /api/appointments/[id]', () => {
  it('updates status and audits the change', async () => {
    const client = makeClient({ data: APPT, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await PATCH(patch({ status: 'completed' }), ctx(ID))

    expect(res.status).toBe(200)
    expect((await res.json()).appointment.status).toBe('completed')
    expect(client._chain.update).toHaveBeenCalledWith({ status: 'completed' })
    expect(logAudit).toHaveBeenCalledWith('UPDATE', 'appointments', ID, expect.any(String), { status: 'completed' })
  })

  it('pushes the change (including a cancellation) to Outlook', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: { ...APPT, status: 'cancelled' }, error: null }))

    await PATCH(patch({ status: 'cancelled' }), ctx(ID))

    expect(pushAppointment).toHaveBeenCalledWith(ID)
  })

  it('still saves the change when Outlook sync fails', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: APPT, error: null }))
    vi.mocked(pushAppointment).mockResolvedValueOnce({ synced: false, reason: 'error' })

    const res = await PATCH(patch({ status: 'completed' }), ctx(ID))

    expect(res.status).toBe(200)
  })

  it('replaces the linked patients when patient_ids is given', async () => {
    const client = makeClient({ data: APPT, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    await PATCH(patch({ patient_ids: [PATIENT_ID] }), ctx(ID))

    expect(client._chain.delete).toHaveBeenCalled()
    expect(client._chain.insert).toHaveBeenCalledWith([{ appointment_id: ID, patient_id: PATIENT_ID }])
  })

  it('rejects a non-UUID id and an unknown status', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: APPT, error: null }))
    expect((await PATCH(patch({ status: 'completed' }), ctx('abc'))).status).toBe(400)
    expect((await PATCH(patch({ status: 'bogus' }), ctx(ID))).status).toBe(400)
  })
})
