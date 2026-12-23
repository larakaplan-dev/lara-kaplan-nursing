import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import InvoicesPage from './page'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const inv = (o: Record<string, unknown>) => ({
  id: 'inv-1', invoice_number: 'INV-001', patient_name: 'Jane Smith', invoice_date: '2026-05-28',
  grand_total_cents: 60000, status: 'sent', payment_method: null, ...o,
})

function mockApi(invoices: unknown[]) {
  const puts: Record<string, unknown>[] = []
  global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      puts.push(JSON.parse(init.body as string))
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ invoices, total: invoices.length }) })
  }) as typeof global.fetch
  return { puts }
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><InvoicesPage /></QueryClientProvider>)
}

beforeEach(() => vi.clearAllMocks())

describe('Invoices list — marking paid', () => {
  it('asks for a payment method and sends it with the status', async () => {
    const user = userEvent.setup()
    const { puts } = mockApi([inv({})])
    renderPage()

    await user.click(await screen.findByRole('button', { name: /mark paid/i }))
    expect(puts).toHaveLength(0)

    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'EFT / Card' }))

    await vi.waitFor(() => expect(puts).toEqual([{ status: 'paid', payment_method: 'EFT / Card' }]))
  })

  it('marks a draft as sent immediately', async () => {
    const user = userEvent.setup()
    const { puts } = mockApi([inv({ status: 'draft' })])
    renderPage()

    await user.click(await screen.findByRole('button', { name: /mark sent/i }))

    await vi.waitFor(() => expect(puts).toEqual([{ status: 'sent' }]))
  })
})

describe('Invoices list — payment method', () => {
  it('shows how a paid invoice was settled', async () => {
    mockApi([inv({ status: 'paid', payment_method: 'Cash at Clinic' })])
    renderPage()

    expect(await screen.findByText('Cash at Clinic')).toBeInTheDocument()
  })

  it('shows nothing for an unpaid invoice', async () => {
    mockApi([inv({ status: 'sent' })])
    renderPage()

    await screen.findByText('INV-001')
    expect(screen.queryByText('Cash at Clinic')).not.toBeInTheDocument()
    expect(screen.queryByText('EFT / Card')).not.toBeInTheDocument()
  })
})
