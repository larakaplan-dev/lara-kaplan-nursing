import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { InvoiceDocument } from './InvoiceDocument'
import type { InvoicePDFData } from '@/types'
import type { PracticeConfig } from '@/lib/practiceConfig'

vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  View: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  Image: () => null,
  StyleSheet: { create: (s: unknown) => s },
}))

const config: PracticeConfig = {
  practice: { number: '1234', clinic: 'Test Clinic', phone: '000', email: 'test@test.com' },
  banking: { accountName: 'Test Account', bank: 'Test Bank', accountNumber: '987654', branchCode: '5678' },
}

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

describe('InvoiceDocument — PAID stamp', () => {
  it('does not show PAID stamp when isPaid is false', () => {
    render(<InvoiceDocument config={config} data={{ ...baseData, isPaid: false, paidAt: null }} />)
    expect(screen.queryByText('PAID')).not.toBeInTheDocument()
  })

  it('shows PAID stamp when isPaid is true', () => {
    render(<InvoiceDocument config={config} data={{ ...baseData, isPaid: true, paidAt: '2026-03-20' }} />)
    expect(screen.getByText('PAID')).toBeInTheDocument()
  })

  it('shows formatted payment date on the stamp', () => {
    render(<InvoiceDocument config={config} data={{ ...baseData, isPaid: true, paidAt: '2026-03-20' }} />)
    expect(screen.getByText('20/03/2026')).toBeInTheDocument()
  })
})

describe('InvoiceDocument — practice and banking details', () => {
  it('prints the configured banking details', () => {
    render(<InvoiceDocument config={config} data={baseData} />)
    for (const value of ['Test Account', 'Test Bank', '987654', '5678']) {
      expect(screen.getByText(value)).toBeInTheDocument()
    }
  })

  it('prints the practice number and contact details', () => {
    render(<InvoiceDocument config={config} data={baseData} />)
    expect(screen.getByText('Practice No. 1234')).toBeInTheDocument()
    expect(screen.getByText('Test Clinic · 000 · test@test.com')).toBeInTheDocument()
  })
})
