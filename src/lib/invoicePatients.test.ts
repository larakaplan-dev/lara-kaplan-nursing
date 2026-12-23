import { describe, it, expect } from 'vitest'
import { describeInvoicePatients } from './invoicePatients'

const names = { ava: 'Ava', ben: 'Ben' }

describe('describeInvoicePatients', () => {
  it('treats an invoice with no patient on any line as zero-patient, billed to the parent', () => {
    const r = describeInvoicePatients({
      serviceLines: [{ patient_id: null }],
      vaccineLines: [],
      patientNames: names,
      parentName: 'Jane Smith',
    })
    expect(r.patientCount).toBe(0)
    expect(r.patientName).toBe('Jane Smith')
  })

  it('names the patient when exactly one patient is billed', () => {
    const r = describeInvoicePatients({
      serviceLines: [{ patient_id: 'ava' }],
      vaccineLines: [{ patient_id: 'ava' }],
      patientNames: names,
      parentName: 'Jane Smith',
    })
    expect(r.patientCount).toBe(1)
    expect(r.patientName).toBe('Ava')
    expect(r.patientIds).toEqual(['ava'])
  })

  it('bills the parent when several patients appear, counting each once across both line types', () => {
    const r = describeInvoicePatients({
      serviceLines: [{ patient_id: 'ava' }, { patient_id: 'ben' }],
      vaccineLines: [{ patient_id: 'ava' }],
      patientNames: names,
      parentName: 'Jane Smith',
    })
    expect(r.patientCount).toBe(2)
    expect(r.patientName).toBe('Jane Smith')
  })

  it('uses the default patient for lines without one (legacy single-patient invoices)', () => {
    const r = describeInvoicePatients({
      serviceLines: [{ patient_id: null }],
      vaccineLines: [],
      defaultPatientId: 'ava',
      patientNames: names,
      parentName: 'Jane Smith',
    })
    expect(r.patientCount).toBe(1)
    expect(r.patientName).toBe('Ava')
  })

  it('resolves a per-line display name, leaving unattributed lines null', () => {
    const r = describeInvoicePatients({
      serviceLines: [{ patient_id: 'ben' }, { patient_id: null }],
      vaccineLines: [{ patient_id: 'ava' }],
      patientNames: names,
      parentName: 'Jane Smith',
    })
    expect(r.serviceLineNames).toEqual(['Ben', null])
    expect(r.vaccineLineNames).toEqual(['Ava'])
  })

  it('falls back to a placeholder for a patient with no name', () => {
    const r = describeInvoicePatients({
      serviceLines: [{ patient_id: 'x' }],
      vaccineLines: [],
      patientNames: { x: null },
      parentName: 'Jane Smith',
    })
    expect(r.patientName).toBe('Unnamed baby')
  })
})
