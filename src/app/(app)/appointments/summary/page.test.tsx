import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SummaryPage from './page'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const ROWS = [
  { appointment_id: 'a1', date: '2026-12-02', parent_name: 'Jane Smith', patient_names: [], consult_type: 'Ante natal class',
    notes: 'Couple, 2nd baby', invoice_id: 'i1', invoice_number: 'INV-1', fee_cents: 30000, payment_status: 'Paid Cash' },
  { appointment_id: 'a3', date: '2026-12-09', parent_name: 'Amy Lee', patient_names: ['Mia'], consult_type: 'Clinic',
    notes: null, invoice_id: 'i3', invoice_number: 'INV-3', fee_cents: 45000, payment_status: 'Unpaid' },
  { appointment_id: 'a5', date: '2026-12-11', parent_name: 'Zed Park', patient_names: [], consult_type: 'Clinic',
    notes: null, invoice_id: null, invoice_number: null, fee_cents: 0, payment_status: 'Unpaid' },
]
const SNAPSHOT = {
  total: 3,
  by_consult_type: { 'Ante natal class': 1, Bris: 0, 'Consult Vaccine': 0, Clinic: 2 },
  billed_cents: 75000, paid_eft_card_cents: 0, paid_cash_cents: 30000, paid_cash_at_clinic_cents: 0, unpaid_cents: 45000,
}

function mockApi() {
  const urls: string[] = []
  global.fetch = vi.fn().mockImplementation((url: string) => {
    urls.push(url)
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ month: '2026-12', snapshot: SNAPSHOT, rows: ROWS }) })
  }) as typeof global.fetch
  return { urls }
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><SummaryPage /></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('Monthly Appointments Summary', () => {
  it('shows snapshot cards for the current month', async () => {
    const { urls } = mockApi()
    renderPage()

    expect(await screen.findByText('Total Billed')).toBeInTheDocument()
    expect(urls[0]).toBe('/api/appointments/summary?month=2026-12')
    expect(screen.getByTestId('card-total-appointments')).toHaveTextContent('3')
    expect(screen.getByTestId('card-consult-Clinic')).toHaveTextContent('2')
    expect(screen.getByTestId('card-total-billed')).toHaveTextContent('750.00')
    expect(screen.getByTestId('card-paid-cash')).toHaveTextContent('300.00')
    expect(screen.getByTestId('card-unpaid')).toHaveTextContent('450.00')
  })

  it('renders each appointment as a row linking to the appointment and invoice', async () => {
    mockApi()
    renderPage()

    const antenatal = (await screen.findByText('Jane Smith')).closest('tr') as HTMLElement
    expect(within(antenatal).getByText('Ante natal class')).toBeInTheDocument()
    expect(within(antenatal).getByText('Paid Cash')).toBeInTheDocument()
    expect(within(antenatal).getByRole('link', { name: 'INV-1' })).toHaveAttribute('href', '/invoices/i1')
    expect(within(antenatal).getByRole('link', { name: /2 dec/i })).toHaveAttribute('href', '/appointments?appointment=a1')

    const noInvoice = screen.getByText('Zed Park').closest('tr') as HTMLElement
    expect(within(noInvoice).queryByRole('link', { name: /INV/ })).toBeNull()
  })

  it('navigates to the previous month', async () => {
    const user = userEvent.setup()
    const { urls } = mockApi()
    renderPage()
    await screen.findByText('Jane Smith')

    await user.click(screen.getByRole('button', { name: /previous month/i }))

    await vi.waitFor(() => expect(urls).toContain('/api/appointments/summary?month=2026-11'))
  })

  it('exports the displayed rows as a CSV download', async () => {
    const user = userEvent.setup()
    mockApi()
    let blob: Blob | undefined
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return 'blob:x' })
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderPage()
    await screen.findByText('Jane Smith')

    await user.click(screen.getByRole('button', { name: /export csv/i }))

    expect(click).toHaveBeenCalled()
    const text = await blob!.text()
    expect(text).toContain('2026-12-02,Jane Smith,,Ante natal class,"Couple, 2nd baby",INV-1,300.00,Paid Cash')
  })
})
