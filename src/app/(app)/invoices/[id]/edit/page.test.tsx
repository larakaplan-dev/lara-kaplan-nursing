import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import EditInvoicePage from './page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('next/dynamic', () => ({ default: () => () => null }))

const ID = '33333333-3333-4333-8333-333333333333'

function mockInvoice(status: string) {
  global.fetch = vi.fn().mockImplementation((url: string) => {
    const body = url.includes('/api/invoices/')
      ? { invoice: { id: ID, invoice_number: 'INV-001', parent_id: 'parent-1', patient_id: null, invoice_date: '2026-05-28', status, service_lines: [], vaccine_lines: [] } }
      : url.includes('/api/parents') ? { parents: [] }
      : url.includes('/api/procedure-codes') ? { codes: [] }
      : url.includes('/api/vaccines') ? { vaccines: [] }
      : {}
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
  }) as typeof global.fetch
}

async function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    render(
      <QueryClientProvider client={qc}>
        <Suspense fallback={null}>
          <EditInvoicePage params={Promise.resolve({ id: ID })} />
        </Suspense>
      </QueryClientProvider>,
    )
  })
}

describe('Edit invoice page', () => {
  it('opens a draft in the builder', async () => {
    mockInvoice('draft')
    await renderPage()

    expect(await screen.findByRole('button', { name: /save changes/i })).toBeInTheDocument()
  })

  it.each(['sent', 'paid'])('explains that a %s invoice can no longer be edited', async (status) => {
    mockInvoice(status)
    await renderPage()

    expect(await screen.findByText(/only draft invoices can be edited/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument()
  })
})
