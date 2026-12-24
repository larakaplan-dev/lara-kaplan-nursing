import { render, screen, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React, { Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import InvoiceDetailPage from './page'

vi.mock('next/dynamic', () => ({ default: () => () => null }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { toast } from 'sonner'

const INVOICE_ID = '33333333-3333-4333-8333-333333333333'

const baseInvoice = {
  id: INVOICE_ID,
  invoice_number: 'INV-001',
  invoice_date: '2026-05-28',
  patient_name: 'Jane Smith',
  patient_dob: null,
  medical_aid_name: null,
  medical_aid_number: null,
  main_member_name: null,
  main_member_id: null,
  services_total_cents: 60000,
  vaccines_total_cents: 0,
  grand_total_cents: 60000,
  status: 'sent',
  paid_at: null,
  payment_method: null,
  service_lines: [
    { id: 's1', patient_id: 'ava', patient_name: 'Ava', service_date: '2026-05-28', description: 'Consult', icd10_code: null, procedure_code: '88005', unit_price_cents: 30000, quantity: 1, total_cents: 30000 },
    { id: 's2', patient_id: 'ben', patient_name: 'Ben', service_date: '2026-05-28', description: 'Review', icd10_code: null, procedure_code: '88006', unit_price_cents: 30000, quantity: 1, total_cents: 30000 },
  ],
  vaccine_lines: [],
}

/** Serves the invoice and records PUT bodies. */
function mockApi(invoice: Record<string, unknown>, putResponse: { ok: boolean; body?: unknown } = { ok: true }) {
  const puts: Record<string, unknown>[] = []
  global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      puts.push(JSON.parse(init.body as string))
      return Promise.resolve({ ok: putResponse.ok, json: () => Promise.resolve(putResponse.body ?? { invoice }) })
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ invoice }) })
  }) as typeof global.fetch
  return { puts }
}

async function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // React 19: `use(params)` suspends on first render; flush it inside an async act
  await act(async () => {
    render(
      <QueryClientProvider client={qc}>
        <Suspense fallback={null}>
          <InvoiceDetailPage params={Promise.resolve({ id: INVOICE_ID })} />
        </Suspense>
      </QueryClientProvider>,
    )
  })
  await screen.findByText('INV-001')
}

async function chooseStatus(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('combobox'))
  await user.click(await screen.findByRole('option', { name: label }))
}

beforeEach(() => vi.clearAllMocks())

describe('Invoice detail — marking paid', () => {
  it('asks for a payment method before saving, then sends it with the status', async () => {
    const user = userEvent.setup()
    const { puts } = mockApi(baseInvoice)
    await renderPage()

    await chooseStatus(user, 'Paid')
    expect(puts).toHaveLength(0)

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Cash at Clinic' }))

    await vi.waitFor(() => expect(puts).toEqual([{ status: 'paid', payment_method: 'Cash at Clinic' }]))
  })

  it.each(['EFT / Card', 'Cash'])('offers %s as a payment method', async (method) => {
    const user = userEvent.setup()
    mockApi(baseInvoice)
    await renderPage()

    await chooseStatus(user, 'Paid')

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: method })).toBeInTheDocument()
  })

  it('does not change status when the prompt is dismissed', async () => {
    const user = userEvent.setup()
    const { puts } = mockApi(baseInvoice)
    await renderPage()

    await chooseStatus(user, 'Paid')
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /cancel/i }))

    expect(puts).toHaveLength(0)
  })

  it('changes to other statuses immediately, without a prompt', async () => {
    const user = userEvent.setup()
    const { puts } = mockApi({ ...baseInvoice, status: 'draft' })
    await renderPage()

    await chooseStatus(user, 'Sent')

    await vi.waitFor(() => expect(puts).toEqual([{ status: 'sent' }]))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('reports an error when the update is rejected', async () => {
    const user = userEvent.setup()
    mockApi(baseInvoice, { ok: false, body: { error: 'nope' } })
    await renderPage()

    await chooseStatus(user, 'Paid')
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cash' }))

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(toast.success).not.toHaveBeenCalled()
  })
})

describe('Invoice detail — display', () => {
  it('shows the payment method alongside Total Paid and Total Due on a paid invoice', async () => {
    mockApi({ ...baseInvoice, status: 'paid', paid_at: '2026-05-30T10:00:00Z', payment_method: 'EFT / Card' })
    await renderPage()

    expect(screen.getByText('Total Paid')).toBeInTheDocument()
    expect(screen.getByText('Total Due')).toBeInTheDocument()
    expect(screen.getByText('Payment Method')).toBeInTheDocument()
    expect(screen.getByText('EFT / Card')).toBeInTheDocument()
  })

  it('does not show a payment method for an unpaid invoice', async () => {
    mockApi(baseInvoice)
    await renderPage()

    expect(screen.queryByText('Payment Method')).not.toBeInTheDocument()
  })

  it('shows which patient each line is for when several patients are billed', async () => {
    mockApi(baseInvoice)
    await renderPage()

    expect(screen.getByRole('columnheader', { name: 'Patient' })).toBeInTheDocument()
    expect(screen.getByText('Ava')).toBeInTheDocument()
    expect(screen.getByText('Ben')).toBeInTheDocument()
  })

  it('omits the patient column for a zero-patient invoice', async () => {
    mockApi({
      ...baseInvoice,
      service_lines: [{ ...baseInvoice.service_lines[0], patient_id: null, patient_name: null, description: 'Ante natal class' }],
    })
    await renderPage()

    expect(screen.getByText('Ante natal class')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Patient' })).not.toBeInTheDocument()
  })
})

describe('Invoice detail — editing', () => {
  it('links a draft invoice to its editor', async () => {
    mockApi({ ...baseInvoice, status: 'draft' })
    await renderPage()

    expect(screen.getByRole('link', { name: /edit/i })).toHaveAttribute('href', `/invoices/${INVOICE_ID}/edit`)
  })

  it.each(['sent', 'paid'])('does not offer editing once the invoice is %s', async (status) => {
    mockApi({ ...baseInvoice, status })
    await renderPage()

    expect(screen.queryByRole('link', { name: /edit/i })).not.toBeInTheDocument()
  })
})

describe('Invoice detail — emailing the parent', () => {
  it('opens the email composer for the invoice parent and shows the sent history section', async () => {
    const user = userEvent.setup()
    mockApi({ ...baseInvoice, parent_id: '22222222-2222-4222-8222-222222222222' })
    await renderPage()

    expect(screen.getByRole('heading', { name: /sent emails/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /email parent/i }))

    expect(await screen.findByRole('dialog', { name: /send email/i })).toBeInTheDocument()
  })
})
