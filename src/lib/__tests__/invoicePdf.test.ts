// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/db/invoices', () => ({ getInvoiceWithLines: vi.fn() }))

import { getInvoiceWithLines } from '@/lib/db/invoices'
import { renderInvoicePdf } from '../invoicePdf'

const INVOICE = {
  id: 'i1', invoice_number: 'INV-007', invoice_date: '2026-12-28', patient_name: 'Jane Smith', patient_dob: null,
  medical_aid_name: null, medical_aid_number: null, main_member_name: null, main_member_id: null,
  services_total_cents: 45000, vaccines_total_cents: 0, grand_total_cents: 45000,
  status: 'paid', paid_at: '2026-12-28T10:00:00Z', payment_method: 'Cash at Clinic',
  service_lines: [{
    service_date: '2026-12-28', description: 'Consultation', icd10_code: null, procedure_code: '0190',
    unit_price_cents: 45000, quantity: 1, patient_id: null, patient_name: null,
  }],
  vaccine_lines: [],
}

describe('renderInvoicePdf', () => {
  it('renders a PDF buffer and names it after the invoice', async () => {
    vi.mocked(getInvoiceWithLines).mockResolvedValue({ data: INVOICE as never, error: null })

    const pdf = await renderInvoicePdf('i1')

    expect(pdf).not.toBeNull()
    expect(pdf!.buffer.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf!.filename).toBe('invoice-INV-007-Jane-Smith.pdf')
    expect(pdf!.invoice.invoice_number).toBe('INV-007')
  }, 30_000)

  it('returns null for an unknown invoice', async () => {
    vi.mocked(getInvoiceWithLines).mockResolvedValue({ data: null, error: { message: 'nope', code: 'PGRST116' } })
    expect(await renderInvoicePdf('missing')).toBeNull()
  })
})
