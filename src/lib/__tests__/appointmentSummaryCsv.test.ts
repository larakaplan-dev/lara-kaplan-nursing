import { describe, it, expect } from 'vitest'
import { summaryToCsv } from '../appointmentSummaryCsv'
import type { SummaryRow } from '../appointmentSummary'

const row = (over: Partial<SummaryRow> = {}): SummaryRow => ({
  appointment_id: 'a1', date: '2026-12-02', parent_name: 'Jane Smith', patient_names: [],
  consult_type: 'Ante natal class', notes: null, invoice_id: '1', invoice_number: 'INV-1',
  fee_cents: 30050, payment_status: 'Paid Cash', ...over,
})

describe('summaryToCsv', () => {
  it('writes a header and one line per row with the fee in rands', () => {
    const csv = summaryToCsv([row()]).replace(/^\uFEFF/, '')
    expect(csv.split('\r\n')).toEqual([
      'Date,Parent,Patients,Consult Type,Notes,Invoice,Fee (R),Payment Status',
      '2026-12-02,Jane Smith,,Ante natal class,,INV-1,300.50,Paid Cash',
    ])
  })

  it('joins several patients and escapes commas, quotes and newlines', () => {
    const csv = summaryToCsv([row({
      parent_name: 'Smith, Jane', patient_names: ['Mia', 'Leo'], notes: 'Said "hi"\nbring card', invoice_number: null,
    })]).replace(/^\uFEFF/, '')
    expect(csv.split('\r\n')[1]).toBe('2026-12-02,"Smith, Jane",Mia; Leo,Ante natal class,"Said ""hi""\nbring card",,300.50,Paid Cash')
  })

  it('starts with a UTF-8 BOM so Excel reads accents correctly', () => {
    expect(summaryToCsv([]).startsWith('\uFEFF')).toBe(true)
  })
})
