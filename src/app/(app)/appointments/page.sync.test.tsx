import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AppointmentsPage from './page'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))

const ANTENATAL = {
  id: 'a1', parent_id: 'p1', starts_at: '2026-12-16T08:00:00.000Z', consult_type: 'Ante natal class',
  status: 'scheduled', notes: null, parents: { client_name: 'Jane Smith' }, appointment_patients: [],
}
const DENTIST = { id: 'evt-9', subject: 'Dentist', starts_at: '2026-12-30T07:00:00.000Z', ends_at: '2026-12-30T08:00:00.000Z' }

type Sync = { synced: true; updated: number } | { synced: false; reason: string }

function mockApi(sync: Sync = { synced: true, updated: 0 }) {
  const calls: { url: string; method: string; body?: unknown }[] = []
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : undefined })
    const json = url === '/api/appointments/sync' ? { sync, unlinked: [DENTIST] }
      : url.startsWith('/api/parents?') ? { parents: [{ id: 'p-jane', client_name: 'Jane Smith' }] }
      : url.startsWith('/api/appointments/external/') ? { appointment: { id: 'a-new' } }
      : url.startsWith('/api/appointments?') ? { appointments: [ANTENATAL] }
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

describe('Appointments calendar — Outlook sync', () => {
  it('syncs the visible range on load and shows unlinked Outlook events as external blocks', async () => {
    const { calls } = mockApi()
    renderPage()

    expect(await screen.findByRole('button', { name: /dentist.*not linked/i })).toBeInTheDocument()
    expect(calls).toContainEqual(expect.objectContaining({
      url: '/api/appointments/sync', method: 'POST', body: { from: '2026-12-01', to: '2027-01-01' },
    }))
  })

  it('syncs again when the refresh button is pressed', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi()
    renderPage()
    await screen.findByRole('button', { name: /dentist/i })
    const before = calls.filter(c => c.url === '/api/appointments/sync').length

    await user.click(screen.getByRole('button', { name: /sync outlook/i }))

    await vi.waitFor(() => expect(calls.filter(c => c.url === '/api/appointments/sync').length).toBe(before + 1))
  })

  it('keeps showing appointments and prompts to reconnect when Outlook has expired', async () => {
    mockApi({ synced: false, reason: 'reconnect_required' })
    renderPage()

    expect(await screen.findByRole('button', { name: /ante natal class.*jane smith/i })).toBeInTheDocument()
    expect(await screen.findByText(/reconnect outlook/i)).toBeInTheDocument()
  })

  it('links an unlinked Outlook event to an existing parent', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /dentist.*not linked/i }))

    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/search parents/i), 'Jane')
    await user.click(await within(dialog).findByRole('button', { name: 'Jane Smith' }))
    await user.click(within(dialog).getByRole('button', { name: 'Clinic' }))
    await user.click(within(dialog).getByRole('button', { name: /^link$/i }))

    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: '/api/appointments/external/evt-9/link', method: 'POST',
      body: { parent_id: 'p-jane', consult_type: 'Clinic' },
    })))
  })

  it('creates a new parent while linking an unlinked Outlook event', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /dentist.*not linked/i }))

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /create new parent/i }))
    await user.type(within(dialog).getByLabelText(/new parent name/i), 'Amy Lee')
    await user.click(within(dialog).getByRole('button', { name: 'Bris' }))
    await user.click(within(dialog).getByRole('button', { name: /^link$/i }))

    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: '/api/appointments/external/evt-9/link', method: 'POST',
      body: { new_parent: { client_name: 'Amy Lee' }, consult_type: 'Bris' },
    })))
  })

  it('does not offer to link until a parent and consult type are chosen', async () => {
    const user = userEvent.setup()
    mockApi()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /dentist.*not linked/i }))

    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: /^link$/i })).toBeDisabled()
  })
})
