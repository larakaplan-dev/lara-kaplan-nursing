import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { GET } from '../route'

const PARENT_ID = '22222222-2222-4222-8222-222222222222'

function get(id: string) {
  return GET(
    new NextRequest(new URL(`http://localhost/api/parents/${id}/unbilled-vaccinations`)),
    { params: Promise.resolve({ id }) },
  )
}

type Result = { data: unknown; error: { message: string; code?: string } | null }

/** Routes each table to its own canned result. */
function mockTables(tables: Record<string, Result>) {
  const from = vi.fn((table: string) => makeChain(tables[table] ?? { data: [], error: null }))
  vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>)
  return from
}

const PATIENT_A = '11111111-1111-4111-8111-111111111111'
const PATIENT_B = '44444444-4444-4444-8444-444444444444'

const vax = (id: string, patient_id: string, over: Record<string, unknown> = {}) => ({
  id,
  patient_id,
  vaccine_name: 'MMR',
  administered_date: '2026-05-01',
  administered_by_third_party: false,
  ...over,
})

beforeEach(() => vi.clearAllMocks())

describe('GET /api/parents/[id]/unbilled-vaccinations', () => {
  it('returns 400 for an invalid parent id', async () => {
    const res = await get('not-a-uuid')
    expect(res.status).toBe(400)
    expect(createAdminClient).not.toHaveBeenCalled()
  })

  it('returns unbilled practice vaccinations across all of the parent\'s patients, tagged by patient', async () => {
    mockTables({
      parents: { data: { id: PARENT_ID }, error: null },
      patients: { data: [{ id: PATIENT_A, baby_name: 'Ava' }, { id: PATIENT_B, baby_name: 'Ben' }], error: null },
      vaccination_records: {
        data: [
          vax('v1', PATIENT_A),
          vax('v2', PATIENT_B),
          vax('v3', PATIENT_A, { administered_by_third_party: true }),
          vax('v4', PATIENT_B),
        ],
        error: null,
      },
      invoice_vaccine_lines: { data: [{ vaccination_record_id: 'v4' }], error: null },
    })

    const res = await get(PARENT_ID)

    expect(res.status).toBe(200)
    const { vaccinations } = await res.json()
    expect(vaccinations.map((v: { id: string }) => v.id)).toEqual(['v1', 'v2'])
    expect(vaccinations.map((v: { patient_name: string }) => v.patient_name)).toEqual(['Ava', 'Ben'])
  })

  it('returns 404 when the parent does not exist', async () => {
    mockTables({ parents: { data: null, error: { message: 'not found', code: 'PGRST116' } } })
    const res = await get(PARENT_ID)
    expect(res.status).toBe(404)
  })

  it('returns an empty list when the parent has no patients (pre-birth)', async () => {
    mockTables({
      parents: { data: { id: PARENT_ID }, error: null },
      patients: { data: [], error: null },
    })
    const res = await get(PARENT_ID)
    expect(res.status).toBe(200)
    expect((await res.json()).vaccinations).toEqual([])
  })
})
