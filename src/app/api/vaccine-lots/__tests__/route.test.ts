import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { GET, POST } from '../route'

const VACCINE_ID = '33333333-3333-4333-8333-333333333333'
const LOT_ID     = '44444444-4444-4444-8444-444444444444'

function post(body: unknown) {
  return new NextRequest(new URL('http://localhost/api/vaccine-lots'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => vi.clearAllMocks())

describe('GET /api/vaccine-lots', () => {
  afterEach(() => vi.useRealTimers())

  it('lists lots with vaccine name and alert status as of today in South Africa', async () => {
    // 23:30 UTC on 21 Dec is already 22 Dec in Johannesburg (UTC+2)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-21T23:30:00Z'))

    const rows = [
      { id: LOT_ID, vaccine_id: VACCINE_ID, batch_number: 'HX1', expiry_date: '2026-12-21',
        initial_quantity: 10, remaining_quantity: 4, active: true, vaccine_catalog: { name: 'Hexaxim' } },
    ]
    const client = makeClient({ data: rows, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await GET()

    expect(res.status).toBe(200)
    const { lots } = await res.json()
    expect(lots).toHaveLength(1)
    expect(lots[0]).toMatchObject({
      id: LOT_ID,
      batch_number: 'HX1',
      vaccine_name: 'Hexaxim',
      status: { state: 'expired', lowStock: true, expiringSoon: true },
    })
  })
})

describe('POST /api/vaccine-lots', () => {
  it('receives a new Vaccine Lot through the atomic RPC and audits it', async () => {
    const lot = {
      id: LOT_ID,
      vaccine_id: VACCINE_ID,
      batch_number: 'HX1234',
      expiry_date: '2027-06-30',
      initial_quantity: 10,
      remaining_quantity: 10,
      active: true,
    }
    const client = makeClient({ data: null, error: null }, { data: lot, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await POST(post({
      vaccine_id: VACCINE_ID,
      batch_number: 'HX1234',
      expiry_date: '2027-06-30',
      quantity: 10,
    }))

    expect(res.status).toBe(201)
    expect((await res.json()).lot).toEqual(lot)
    expect(client.rpc).toHaveBeenCalledWith('receive_vaccine_lot', {
      p_vaccine_id: VACCINE_ID,
      p_batch_number: 'HX1234',
      p_expiry_date: '2027-06-30',
      p_quantity: 10,
      p_reason: null,
    })
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'vaccine_lots', LOT_ID, expect.stringContaining('HX1234'))
  })

  it('returns 409 when the batch number already exists for that Vaccine', async () => {
    const client = makeClient(
      { data: null, error: null },
      {
        data: null,
        error: {
          code: '23505',
          message: 'duplicate key value violates unique constraint "vaccine_lots_vaccine_id_batch_number_key"',
        },
      },
    )
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await POST(post({
      vaccine_id: VACCINE_ID, batch_number: 'HX1234', expiry_date: '2027-06-30', quantity: 10,
    }))

    expect(res.status).toBe(409)
    expect(logAudit).not.toHaveBeenCalled()
  })
})
