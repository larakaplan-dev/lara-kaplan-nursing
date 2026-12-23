import { describe, it, expect } from 'vitest'
import { selectUnbilled } from './unbilledVaccinations'

const vax = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  patient_id: 'p1',
  vaccine_name: 'MMR',
  administered_date: '2026-05-01',
  administered_by_third_party: false,
  ...over,
})

describe('selectUnbilled', () => {
  it('keeps practice vaccinations that are not on any invoice line', () => {
    const result = selectUnbilled([vax('a'), vax('b')], [])
    expect(result.map(v => v.id)).toEqual(['a', 'b'])
  })

  it('excludes third-party administrations', () => {
    const result = selectUnbilled([vax('a'), vax('b', { administered_by_third_party: true })], [])
    expect(result.map(v => v.id)).toEqual(['a'])
  })

  it('excludes vaccinations already billed on an invoice line', () => {
    const result = selectUnbilled([vax('a'), vax('b')], ['b'])
    expect(result.map(v => v.id)).toEqual(['a'])
  })

  it('returns an empty list when nothing is unbilled', () => {
    expect(selectUnbilled([vax('a', { administered_by_third_party: true }), vax('b')], ['b'])).toEqual([])
  })
})
