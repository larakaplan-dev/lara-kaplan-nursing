import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { InvoiceDocument } from './InvoiceDocument'
import type { InvoicePDFData } from '@/types'

vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  View: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  Image: () => null,
  StyleSheet: { create: (s: unknown) => s },
}))

vi.mock('@/lib/practiceConfig', () => ({
  PRACTICE: {
    name: 'Test Practice',
    number: '1234',
    address: '1 Test St',
    clinic: 'Test Clinic',
    phone: '000',
    email: 'test@test.com',
  },
  BANKING: {
    accountName: 'Test Account',
    bank: 'Test Bank',
    accountNumber: '1234',
    branchCode: '5678',
  },
}))

const baseData: InvoicePDFData = {
  invoiceNumber: 'INV-001',
  invoiceDate: '2026-03-15',
  patientName: 'Baby Smith',
  patientDob: '2025-01-01',
  medicalAidName: null,
  medicalAidNumber: null,
  mainMemberName: null,
  mainMemberId: null,
  serviceLines: [],
  vaccineLines: [],
  servicesTotalCents: 0,
  vaccinesTotalCents: 0,
  grandTotalCents: 50000,
  isPaid: false,
  paidAt: null,
}

const svc = (patient_name: string | null, description = 'Consult') => ({
  service_date: '2026-03-15',
  description,
  icd10_code: '',
  procedure_code: '0001',
  unit_price_cents: 30000,
  quantity: 1,
  patient_name,
})

const vacc = (patient_name: string | null, vaccine_name = 'MMR') => ({
  vaccine_date: '2026-03-15',
  tariff_code: '8101',
  vaccine_name,
  icd10_code: '',
  nappi_code: '',
  unit_price_cents: 90000,
  quantity: 1,
  patient_name,
})

describe('InvoiceDocument — per-line patient attribution', () => {
  it('shows each line\'s patient when the invoice covers multiple patients', () => {
    render(<InvoiceDocument data={{
      ...baseData,
      patientName: 'Jane Smith',
      patientCount: 2,
      serviceLines: [svc('Ava')],
      vaccineLines: [vacc('Ben')],
    }} />)
    expect(screen.getByText('Ava')).toBeInTheDocument()
    expect(screen.getByText('Ben')).toBeInTheDocument()
  })

  it('does not repeat the patient on every line for a single-patient invoice', () => {
    render(<InvoiceDocument data={{
      ...baseData,
      patientCount: 1,
      serviceLines: [svc('Baby Smith')],
      vaccineLines: [vacc('Baby Smith')],
    }} />)
    expect(screen.getAllByText('Baby Smith')).toHaveLength(1)
  })

  it('formats a zero-patient invoice under the account holder, with no patient details', () => {
    render(<InvoiceDocument data={{
      ...baseData,
      patientName: 'Jane Smith',
      patientDob: null,
      patientCount: 0,
      serviceLines: [svc(null, 'Ante natal class')],
    }} />)
    expect(screen.getByText('Account Holder')).toBeInTheDocument()
    expect(screen.queryByText('Patient')).not.toBeInTheDocument()
    expect(screen.getByText('Jane Smith')).toBeInTheDocument()
    expect(screen.getByText('Ante natal class')).toBeInTheDocument()
  })
})

describe('InvoiceDocument — payment method', () => {
  it('shows the payment method on a paid invoice', () => {
    render(<InvoiceDocument data={{ ...baseData, isPaid: true, paidAt: '2026-03-20', paymentMethod: 'Cash at Clinic' }} />)
    expect(screen.getByText('Payment Method')).toBeInTheDocument()
    expect(screen.getByText('Cash at Clinic')).toBeInTheDocument()
  })

  it('omits the payment method on an unpaid invoice', () => {
    render(<InvoiceDocument data={{ ...baseData, isPaid: false, paymentMethod: null }} />)
    expect(screen.queryByText('Payment Method')).not.toBeInTheDocument()
  })

  it('omits the payment method row for a legacy paid invoice with none recorded', () => {
    render(<InvoiceDocument data={{ ...baseData, isPaid: true, paidAt: '2026-03-20', paymentMethod: null }} />)
    expect(screen.queryByText('Payment Method')).not.toBeInTheDocument()
  })
})

describe('InvoiceDocument — PAID stamp', () => {
  it('does not show PAID stamp when isPaid is false', () => {
    render(<InvoiceDocument data={{ ...baseData, isPaid: false, paidAt: null }} />)
    expect(screen.queryByText('PAID')).not.toBeInTheDocument()
  })

  it('shows PAID stamp when isPaid is true', () => {
    render(<InvoiceDocument data={{ ...baseData, isPaid: true, paidAt: '2026-03-20' }} />)
    expect(screen.getByText('PAID')).toBeInTheDocument()
  })

  it('shows formatted payment date on the stamp', () => {
    render(<InvoiceDocument data={{ ...baseData, isPaid: true, paidAt: '2026-03-20' }} />)
    expect(screen.getByText('20/03/2026')).toBeInTheDocument()
  })
})
