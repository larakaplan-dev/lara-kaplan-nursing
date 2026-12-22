import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { InventoryManager } from './InventoryManager'
import type { VaccineCatalog } from '@/types'

const CATALOG: VaccineCatalog[] = [
  { id: 'v1', name: 'Hexaxim', nappi_code: null, icd10_code: null, default_price_cents: 90000, tariff_code: '88454', active: true, age_group_labels: [] },
  { id: 'v2', name: 'MMR',     nappi_code: null, icd10_code: null, default_price_cents: 70000, tariff_code: '88454', active: true, age_group_labels: [] },
]

// Same shape GET /api/vaccine-lots returns: lot columns + vaccine_name + status
function lotRow(o: {
  id: string; vaccine_name: string; batch_number: string; expiry_date: string; remaining_quantity: number
  status: { state: 'active' | 'depleted' | 'expired'; lowStock: boolean; expiringSoon: boolean }
}) {
  return {
    vaccine_id: 'v1', initial_quantity: 10, active: true,
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...o,
  }
}

const LOTS = [
  lotRow({ id: 'l1', vaccine_name: 'Hexaxim', batch_number: 'HX-OK',  expiry_date: '2027-06-30', remaining_quantity: 20,
    status: { state: 'active', lowStock: false, expiringSoon: false } }),
  lotRow({ id: 'l2', vaccine_name: 'Hexaxim', batch_number: 'HX-LOW', expiry_date: '2027-06-30', remaining_quantity: 3,
    status: { state: 'active', lowStock: true, expiringSoon: false } }),
  lotRow({ id: 'l3', vaccine_name: 'MMR',     batch_number: 'MM-SOON', expiry_date: '2027-01-05', remaining_quantity: 12,
    status: { state: 'active', lowStock: false, expiringSoon: true } }),
  lotRow({ id: 'l4', vaccine_name: 'MMR',     batch_number: 'MM-EXP', expiry_date: '2026-12-01', remaining_quantity: 6,
    status: { state: 'expired', lowStock: false, expiringSoon: true } }),
  lotRow({ id: 'l5', vaccine_name: 'Hexaxim', batch_number: 'HX-EMPTY', expiry_date: '2027-06-30', remaining_quantity: 0,
    status: { state: 'depleted', lowStock: true, expiringSoon: false } }),
]

type Call = { url: string; method: string; body?: unknown }

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

function mockFetch(handlers: Record<string, (body: unknown) => { status?: number; json: unknown }> = {}) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(init.body as string) : undefined
    calls.push({ url, method, body })

    const custom = handlers[`${method} ${url}`]
    if (custom) {
      const { status = 200, json } = custom(body)
      return { ok: status < 400, status, json: () => Promise.resolve(json) }
    }
    if (method === 'GET' && url === '/api/vaccine-lots') return { ok: true, status: 200, json: () => Promise.resolve({ lots: LOTS }) }
    if (method === 'GET' && url === '/api/vaccines') return { ok: true, status: 200, json: () => Promise.resolve({ vaccines: CATALOG }) }
    throw new Error(`Unhandled fetch: ${method} ${url}`)
  }))
  return calls
}

function rowFor(batch: string) {
  return screen.getByText(batch).closest('tr') as HTMLElement
}

describe('InventoryManager', () => {
  beforeEach(() => vi.unstubAllGlobals())

  it('shows alert badges on active lots and lists depleted lots separately', async () => {
    mockFetch()
    render(<InventoryManager />, { wrapper: wrapper() })

    await screen.findByText('HX-OK')
    expect(within(rowFor('HX-LOW')).getByText(/low stock/i)).toBeInTheDocument()
    expect(within(rowFor('MM-SOON')).getByText(/expiring soon/i)).toBeInTheDocument()
    expect(within(rowFor('MM-EXP')).getByText(/^expired$/i)).toBeInTheDocument()
    expect(within(rowFor('HX-OK')).queryByText(/low stock|expiring soon|expired/i)).not.toBeInTheDocument()

    const depleted = screen.getByRole('region', { name: /depleted lots/i })
    expect(within(depleted).getByText('HX-EMPTY')).toBeInTheDocument()
    const active = screen.getByRole('region', { name: /active lots/i })
    expect(within(active).queryByText('HX-EMPTY')).not.toBeInTheDocument()
  })

  it('receives a new Vaccine Lot from the inline form and refreshes the list', async () => {
    const calls = mockFetch({
      'POST /api/vaccine-lots': () => ({ status: 201, json: { lot: { id: 'l9' } } }),
    })
    const user = userEvent.setup()
    render(<InventoryManager />, { wrapper: wrapper() })
    await screen.findByText('HX-OK')

    await user.click(screen.getByRole('button', { name: /receive lot/i }))
    const form = screen.getByRole('form', { name: /receive vaccine lot/i })
    await user.click(within(form).getByRole('combobox', { name: /vaccine/i }))
    await user.click(await screen.findByRole('option', { name: 'MMR' }))
    await user.type(within(form).getByLabelText(/batch number/i), 'MM-NEW')
    await user.type(within(form).getByLabelText(/expiry date/i), '2027-09-30')
    await user.type(within(form).getByLabelText(/doses/i), '10')
    await user.click(within(form).getByRole('button', { name: /^receive$/i }))

    const post = calls.find(c => c.method === 'POST' && c.url === '/api/vaccine-lots')
    expect(post?.body).toEqual({ vaccine_id: 'v2', batch_number: 'MM-NEW', expiry_date: '2027-09-30', quantity: 10 })
    // list refetched after receiving
    await vi.waitFor(() =>
      expect(calls.filter(c => c.method === 'GET' && c.url === '/api/vaccine-lots')).toHaveLength(2))
    expect(screen.queryByRole('form', { name: /receive vaccine lot/i })).not.toBeInTheDocument()
  })

  it('shows the API error when the batch was already received, keeping the form open', async () => {
    mockFetch({
      'POST /api/vaccine-lots': () => ({ status: 409, json: { error: 'This batch number has already been received for this vaccine' } }),
    })
    const user = userEvent.setup()
    render(<InventoryManager />, { wrapper: wrapper() })
    await screen.findByText('HX-OK')

    await user.click(screen.getByRole('button', { name: /receive lot/i }))
    const form = screen.getByRole('form', { name: /receive vaccine lot/i })
    await user.click(within(form).getByRole('combobox', { name: /vaccine/i }))
    await user.click(await screen.findByRole('option', { name: 'Hexaxim' }))
    await user.type(within(form).getByLabelText(/batch number/i), 'HX-OK')
    await user.type(within(form).getByLabelText(/expiry date/i), '2027-06-30')
    await user.type(within(form).getByLabelText(/doses/i), '5')
    await user.click(within(form).getByRole('button', { name: /^receive$/i }))

    expect(await within(form).findByRole('alert')).toHaveTextContent(/already been received/i)
    expect(screen.getByRole('form', { name: /receive vaccine lot/i })).toBeInTheDocument()
  })

  it('records wastage on a lot with a reason and refreshes the list', async () => {
    const calls = mockFetch({
      'POST /api/vaccine-lots/l1/movements': () => ({ status: 201, json: { lot: { id: 'l1', remaining_quantity: 18 } } }),
    })
    const user = userEvent.setup()
    render(<InventoryManager />, { wrapper: wrapper() })
    await screen.findByText('HX-OK')

    await user.click(within(rowFor('HX-OK')).getByRole('button', { name: /adjust stock/i }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('combobox', { name: /movement/i }))
    await user.click(await screen.findByRole('option', { name: /wastage/i }))
    await user.type(within(dialog).getByLabelText(/doses removed/i), '2')
    await user.type(within(dialog).getByLabelText(/reason/i), 'Vial dropped')
    await user.click(within(dialog).getByRole('button', { name: /record/i }))

    const post = calls.find(c => c.method === 'POST' && c.url === '/api/vaccine-lots/l1/movements')
    expect(post?.body).toEqual({ movement_type: 'wastage', doses: 2, reason: 'Vial dropped' })
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.filter(c => c.method === 'GET' && c.url === '/api/vaccine-lots')).toHaveLength(2)
  })

  it('sends a signed delta for a count adjustment and shows a 409 without closing', async () => {
    const calls = mockFetch({
      'POST /api/vaccine-lots/l2/movements': () => ({ status: 409, json: { error: 'Not enough doses in this lot for that movement' } }),
    })
    const user = userEvent.setup()
    render(<InventoryManager />, { wrapper: wrapper() })
    await screen.findByText('HX-LOW')

    await user.click(within(rowFor('HX-LOW')).getByRole('button', { name: /adjust stock/i }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('combobox', { name: /movement/i }))
    await user.click(await screen.findByRole('option', { name: /count adjustment/i }))
    await user.type(within(dialog).getByLabelText(/change in doses/i), '-5')
    await user.type(within(dialog).getByLabelText(/reason/i), 'Stock count')
    await user.click(within(dialog).getByRole('button', { name: /record/i }))

    const post = calls.find(c => c.method === 'POST' && c.url === '/api/vaccine-lots/l2/movements')
    expect(post?.body).toEqual({ movement_type: 'adjustment', quantity_delta: -5, reason: 'Stock count' })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/not enough doses/i)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it("shows a lot's Stock Movement history, including for depleted lots", async () => {
    mockFetch({
      'GET /api/vaccine-lots/l5/movements': () => ({
        json: {
          movements: [
            { id: 'm2', lot_id: 'l5', vaccination_record_id: null, movement_type: 'wastage', quantity_delta: -1,
              reason: 'Vial dropped', created_at: '2026-12-20T08:00:00Z' },
            { id: 'm1', lot_id: 'l5', vaccination_record_id: null, movement_type: 'receive', quantity_delta: 10,
              reason: null, created_at: '2026-12-01T08:00:00Z' },
          ],
        },
      }),
    })
    const user = userEvent.setup()
    render(<InventoryManager />, { wrapper: wrapper() })
    await screen.findByText('HX-EMPTY')

    await user.click(within(rowFor('HX-EMPTY')).getByRole('button', { name: /history/i }))
    const dialog = await screen.findByRole('dialog')

    const wastage = (await within(dialog).findByText('Vial dropped')).closest('tr') as HTMLElement
    expect(within(wastage).getByText(/wastage/i)).toBeInTheDocument()
    expect(within(wastage).getByText('-1')).toBeInTheDocument()
    const received = within(dialog).getByText(/received/i).closest('tr') as HTMLElement
    expect(within(received).getByText('+10')).toBeInTheDocument()
  })

  it('does not offer stock adjustment on depleted lots', async () => {
    mockFetch()
    render(<InventoryManager />, { wrapper: wrapper() })
    await screen.findByText('HX-EMPTY')
    expect(within(rowFor('HX-EMPTY')).queryByRole('button', { name: /adjust stock/i })).not.toBeInTheDocument()
  })
})
