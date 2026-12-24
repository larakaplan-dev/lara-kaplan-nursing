import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AppointmentsPage from './page'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))

const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const PATIENT_ID = '11111111-1111-4111-8111-111111111111'

const ANTENATAL = {
  id: 'a1', parent_id: PARENT_ID, starts_at: '2026-12-16T08:00:00.000Z', consult_type: 'Ante natal class',
  status: 'scheduled', notes: null, parents: { client_name: 'Jane Smith' }, appointment_patients: [],
}
const CLINIC = {
  id: 'a2', parent_id: PARENT_ID, starts_at: '2026-12-17T09:00:00.000Z', consult_type: 'Clinic',
  status: 'scheduled', notes: 'Weight check', parents: { client_name: 'Amy Lee' },
  appointment_patients: [{ patient_id: PATIENT_ID, patients: { id: PATIENT_ID, baby_name: 'Mia' } }],
}
const CODES = [{ id: 'c1', code: '0190', description: 'Consultation', price_cents: 45000, category: 'Consult' }]

function mockApi() {
  const calls: { url: string; method: string; body?: unknown }[] = []
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : undefined })
    const json = url.startsWith('/api/procedure-codes') ? { codes: CODES }
      : url.startsWith('/api/appointments') ? { appointments: [ANTENATAL, CLINIC], appointment: CLINIC, invoice: { id: 'inv-9' } }
      : {}
    return Promise.resolve({ ok: true, json: () => Promise.resolve(json) })
  }) as typeof global.fetch
  return { calls }
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppointmentsPage /></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('Appointments calendar', () => {
  it('loads the visible month and lists its appointments', async () => {
    const { calls } = mockApi()
    renderPage()

    expect(await screen.findByRole('button', { name: /ante natal class.*jane smith/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /clinic.*amy lee/i })).toBeInTheDocument()
    expect(calls[0].url).toBe('/api/appointments?from=2026-12-01&to=2027-01-01')
  })

  it('switches to the week view and reloads for that week', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi()
    renderPage()
    await screen.findByRole('button', { name: /jane smith/i })

    await user.click(screen.getByRole('button', { name: 'Week' }))

    await vi.waitFor(() => expect(calls.map(c => c.url)).toContain('/api/appointments?from=2026-12-14&to=2026-12-21'))
  })

  it('opens a drawer linking to each patient chart', async () => {
    const user = userEvent.setup()
    mockApi()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /clinic.*amy lee/i }))

    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByRole('link', { name: 'Mia' })).toHaveAttribute('href', `/patients/${PATIENT_ID}`)
  })

  it('shows no patient links for a zero-patient ante natal class', async () => {
    const user = userEvent.setup()
    mockApi()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /ante natal class.*jane smith/i }))

    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).queryAllByRole('link', { name: /./ }).filter(l => l.getAttribute('href')?.startsWith('/patients'))).toHaveLength(0)
    expect(within(drawer).getByText(/no patients/i)).toBeInTheDocument()
  })

  it('changes the status from the drawer', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /clinic.*amy lee/i }))

    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Completed' }))

    await vi.waitFor(() => expect(calls).toContainEqual(
      expect.objectContaining({ url: '/api/appointments/a2', method: 'PATCH', body: { status: 'completed' } }),
    ))
  })

  it('offers Create Invoice linked to the appointment', async () => {
    const user = userEvent.setup()
    mockApi()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /clinic.*amy lee/i }))

    const link = within(await screen.findByRole('dialog')).getByRole('link', { name: /create invoice/i })
    expect(link).toHaveAttribute('href', `/invoices/new?parent=${PARENT_ID}&appointment=a2`)
  })

  it('records a quick cash receipt with the chosen payment method and fee', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /clinic.*amy lee/i }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /quick cash/i }))

    await user.click(await screen.findByRole('button', { name: 'Consultation (R 450.00)' }))
    await user.click(screen.getByRole('button', { name: 'Cash at Clinic' }))

    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: '/api/appointments/a2/quick-receipt', method: 'POST',
      body: {
        payment_method: 'Cash at Clinic',
        service_lines: [{
          patient_id: PATIENT_ID, service_date: '2026-12-17', description: 'Consultation',
          procedure_code: '0190', unit_price_cents: 45000, quantity: 1, total_cents: 45000,
        }],
        services_total_cents: 45000,
        grand_total_cents: 45000,
      },
    })))
  })
})
