import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { VaccinationsTab } from './VaccinationsTab'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
import type { VaccineCatalog } from '@/types'

const PATIENT_ID = '87654321-4321-4321-8321-210987654321'

const CATALOG: VaccineCatalog[] = [
  { id: 'v1', name: 'Rotavirus', nappi_code: 'NAPPI1', icd10_code: null, default_price_cents: 50000, tariff_code: '88454', active: true, age_group_labels: ['6 Weeks'] },
  { id: 'v2', name: 'DTaP',      nappi_code: 'NAPPI2', icd10_code: null, default_price_cents: 60000, tariff_code: '88454', active: true, age_group_labels: ['6 Weeks', '10 Weeks', '14 Weeks'] },
  { id: 'v3', name: 'MMR',       nappi_code: 'NAPPI3', icd10_code: null, default_price_cents: 70000, tariff_code: '88454', active: true, age_group_labels: ['9 Months'] },
  { id: 'v4', name: 'Custom Vax', nappi_code: null,     icd10_code: null, default_price_cents: 10000, tariff_code: '88454', active: true, age_group_labels: [] },
]

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

// Same shape GET /api/vaccine-lots returns. Dates are far past/future because
// the dialog defaults the administered date to the real "today".
function lot(o: { id: string; vaccine_id: string; batch_number: string; expiry_date: string; remaining_quantity: number; active?: boolean }) {
  return {
    initial_quantity: 10, active: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    vaccine_name: CATALOG.find(v => v.id === o.vaccine_id)?.name ?? null,
    status: { state: 'active', lowStock: false, expiringSoon: false },
    ...o,
  }
}

const LOTS = [
  lot({ id: 'l-rgood',  vaccine_id: 'v1', batch_number: 'R-GOOD',  expiry_date: '2099-12-31', remaining_quantity: 5 }),
  lot({ id: 'l-rexp',   vaccine_id: 'v1', batch_number: 'R-EXP',   expiry_date: '2020-01-01', remaining_quantity: 5 }),
  lot({ id: 'l-rempty', vaccine_id: 'v1', batch_number: 'R-EMPTY', expiry_date: '2099-12-31', remaining_quantity: 0 }),
  lot({ id: 'l-dgood',  vaccine_id: 'v2', batch_number: 'D-GOOD',  expiry_date: '2099-06-30', remaining_quantity: 8 }),
]

function mockFetch(opts: {
  postOk?: (vaccineName: string) => boolean
  records?: unknown[]
  lots?: () => unknown[]
} = {}) {
  const postOk = opts.postOk ?? (() => true)
  const getLots = opts.lots ?? (() => LOTS)
  const calls: { url: string; method: string; body?: unknown }[] = []

  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(init.body as string) : undefined
    calls.push({ url, method, body })

    if (url === `/api/patients/${PATIENT_ID}/vaccinations` && method === 'GET') {
      return { json: () => Promise.resolve({ records: opts.records ?? [] }) }
    }
    if (url === '/api/vaccine-lots' && method === 'GET') {
      return { ok: true, json: () => Promise.resolve({ lots: getLots() }) }
    }
    if (url === '/api/vaccine-lots' && method === 'POST') {
      // Mirrors the real route: returns the created lot row
      const created = {
        id: 'l-new', vaccine_id: body.vaccine_id, batch_number: body.batch_number, expiry_date: body.expiry_date,
        initial_quantity: body.quantity, remaining_quantity: body.quantity, active: true,
        created_at: '2026-12-22T00:00:00Z', updated_at: '2026-12-22T00:00:00Z',
      }
      return { ok: true, status: 201, json: () => Promise.resolve({ lot: created }) }
    }
    if (url === `/api/patients/${PATIENT_ID}/vaccinations` && method === 'PUT') {
      return { ok: true, json: () => Promise.resolve({ record: {} }) }
    }
    if (url === '/api/vaccines' && method === 'GET') {
      return { json: () => Promise.resolve({ vaccines: CATALOG }) }
    }
    if (url === `/api/patients/${PATIENT_ID}/vaccinations` && method === 'POST') {
      const ok = postOk(body.vaccine_name)
      return { ok, json: () => Promise.resolve(ok ? { record: {} } : { error: 'Failed' }) }
    }
    throw new Error(`Unhandled fetch: ${method} ${url}`)
  }))

  return calls
}

// Practice rows must draw from a Vaccine Lot (#32) before Save All is enabled.
async function chooseGoodLots(user: ReturnType<typeof userEvent.setup>) {
  for (const [name, batch] of [['Rotavirus', /R-GOOD/], ['DTaP', /D-GOOD/]] as const) {
    const trigger = screen.queryByRole('combobox', { name: new RegExp(`vaccine lot for ${name}`, 'i') })
    if (!trigger) continue
    await user.click(trigger)
    await user.click(await screen.findByRole('option', { name: batch }))
  }
}

describe('VaccinationsTab — Add by Age Group', () => {
  beforeEach(() => {
    mockFetch()
  })

  it('only lists age groups that have active vaccines assigned', async () => {
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /add by age group/i }))
    await user.click(screen.getByRole('combobox'))

    expect(await screen.findByRole('option', { name: '6 Weeks' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '10 Weeks' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '9 Months' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Birth' })).not.toBeInTheDocument()
  })

  it('auto-populates one row per vaccine in the selected age group, pre-filled from the catalog', async () => {
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /add by age group/i }))
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: '6 Weeks' }))

    expect(await screen.findByText('Rotavirus')).toBeInTheDocument()
    expect(screen.getByText('DTaP')).toBeInTheDocument()
    expect(screen.queryByText('MMR')).not.toBeInTheDocument()
  })

  it('includes a vaccine in every age group it is assigned to (many-to-many)', async () => {
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /add by age group/i }))
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: '10 Weeks' }))

    expect(await screen.findByText('DTaP')).toBeInTheDocument()
    expect(screen.queryByText('Rotavirus')).not.toBeInTheDocument()
  })

  it('allows removing a row before saving', async () => {
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /add by age group/i }))
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: '6 Weeks' }))

    const rotavirusRow = (await screen.findByText('Rotavirus')).closest('[data-testid="batch-row"]') as HTMLElement
    await user.click(within(rotavirusRow).getByRole('button', { name: /remove/i }))

    expect(screen.queryByText('Rotavirus')).not.toBeInTheDocument()
    expect(screen.getByText('DTaP')).toBeInTheDocument()
  })

  it('saves one request per remaining row and reports success', async () => {
    const calls = mockFetch()
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /add by age group/i }))
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: '6 Weeks' }))
    await screen.findByText('Rotavirus')
    await chooseGoodLots(user)

    await user.click(screen.getByRole('button', { name: /save all/i }))

    const posts = await vi.waitFor(() => {
      const p = calls.filter(c => c.method === 'POST')
      expect(p.length).toBe(2)
      return p
    })
    const names = posts.map(p => (p.body as { vaccine_name: string }).vaccine_name).sort()
    expect(names).toEqual(['DTaP', 'Rotavirus'])
  })

  it('reports partial failure, distinguishing succeeded from failed vaccines', async () => {
    mockFetch({ postOk: name => name !== 'DTaP' })
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /add by age group/i }))
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: '6 Weeks' }))
    await screen.findByText('Rotavirus')
    await chooseGoodLots(user)

    await user.click(screen.getByRole('button', { name: /save all/i }))

    // Failed row remains for retry; succeeded row is gone.
    expect(await screen.findByText('DTaP')).toBeInTheDocument()
    expect(screen.queryByText('Rotavirus')).not.toBeInTheDocument()
  })

  it('leaves the existing one-at-a-time Record Vaccine flow unaffected', async () => {
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /^record vaccine$/i }))
    expect(await screen.findByRole('heading', { name: /record vaccination/i })).toBeInTheDocument()
  })

  it('shows and submits the vaccination price in rands, not raw cents', async () => {
    const user = userEvent.setup()
    const calls = mockFetch()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByRole('button', { name: /^record vaccine$/i }))
    await screen.findByRole('heading', { name: /record vaccination/i })

    // Selecting a catalog vaccine (default_price_cents: 50000) should populate
    // the price field as rands ("500.00"), never the raw cents value.
    const [vaccineSelect] = screen.getAllByRole('combobox')
    await user.click(vaccineSelect)
    await user.click(await screen.findByRole('option', { name: 'Rotavirus' }))

    const priceInput = screen.getByPlaceholderText('e.g. 750.00')
    expect(priceInput).toHaveValue(500)

    // Practice vaccinations must draw from a Vaccine Lot (#32)
    await user.click(screen.getByRole('combobox', { name: /vaccine lot/i }))
    await user.click(await screen.findByRole('option', { name: /R-GOOD/ }))

    const dateInput = document.querySelectorAll('input[type="date"]')[0] as HTMLInputElement
    fireEvent.change(dateInput, { target: { value: '2026-01-01' } })
    // fireEvent.submit (rather than clicking the submit button) sidesteps a
    // jsdom-only quirk where its native step-mismatch check misfires on
    // whole-number values with step="0.01" due to floating-point rounding.
    const form = document.querySelector('form') as HTMLFormElement
    fireEvent.submit(form)

    const postCall = await vi.waitFor(() => {
      const call = calls.find(c => c.method === 'POST')
      if (!call) throw new Error('POST not made yet')
      return call
    })
    expect((postCall.body as { price_cents: number }).price_cents).toBe(50000)
  })
})

describe('VaccinationsTab — Vaccine Lots', () => {
  async function openRecordDialogFor(user: ReturnType<typeof userEvent.setup>, vaccineName: string) {
    await user.click(await screen.findByRole('button', { name: /^record vaccine$/i }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getAllByRole('combobox')[0])
    await user.click(await screen.findByRole('option', { name: vaccineName }))
    return dialog
  }

  it("offers only the selected vaccine's lots, disabling expired and empty ones", async () => {
    mockFetch()
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const dialog = await openRecordDialogFor(user, 'Rotavirus')
    await user.click(within(dialog).getByRole('combobox', { name: /vaccine lot/i }))

    expect(await screen.findByRole('option', { name: /R-GOOD/ })).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('option', { name: /R-EXP/ })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('option', { name: /R-EMPTY/ })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByRole('option', { name: /D-GOOD/ })).not.toBeInTheDocument()
  })

  it('auto-fills batch and expiry from the chosen lot and submits the lot id', async () => {
    const calls = mockFetch()
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const dialog = await openRecordDialogFor(user, 'Rotavirus')
    await user.click(within(dialog).getByRole('combobox', { name: /vaccine lot/i }))
    await user.click(await screen.findByRole('option', { name: /R-GOOD/ }))

    expect(within(dialog).getByLabelText(/batch number/i)).toHaveValue('R-GOOD')
    expect(within(dialog).getByLabelText(/batch number/i)).toHaveAttribute('readonly')
    expect(within(dialog).getByLabelText(/expiry date/i)).toHaveValue('2099-12-31')

    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)

    const post = await vi.waitFor(() => {
      const c = calls.find(c => c.method === 'POST' && c.url.endsWith('/vaccinations'))
      if (!c) throw new Error('no POST yet')
      return c
    })
    expect(post.body).toMatchObject({ vaccine_id: 'v1', vaccine_lot_id: 'l-rgood', administered_by_third_party: false })
  })

  it('hides the lot picker for third-party vaccinations and sends no lot', async () => {
    const calls = mockFetch()
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const dialog = await openRecordDialogFor(user, 'Rotavirus')
    await user.click(within(dialog).getByLabelText(/administered by third party/i))

    expect(within(dialog).queryByRole('combobox', { name: /vaccine lot/i })).not.toBeInTheDocument()
    const batch = within(dialog).getByLabelText(/batch number/i)
    expect(batch).not.toHaveAttribute('readonly')
    await user.type(batch, 'EXT-77')
    expect(within(dialog).getByRole('button', { name: /^record vaccination$/i })).toBeEnabled()

    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)
    const post = await vi.waitFor(() => {
      const c = calls.find(c => c.method === 'POST' && c.url.endsWith('/vaccinations'))
      if (!c) throw new Error('no POST yet')
      return c
    })
    expect(post.body).toMatchObject({ administered_by_third_party: true, batch_number: 'EXT-77', vaccine_lot_id: null })
  })

  it('receives a new lot inline without losing the form, then selects it', async () => {
    let received = false
    const NEW_LOT = lot({ id: 'l-new', vaccine_id: 'v1', batch_number: 'R-NEW', expiry_date: '2099-03-31', remaining_quantity: 10 })
    const calls = mockFetch({ lots: () => (received ? [...LOTS, NEW_LOT] : LOTS) })
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const dialog = await openRecordDialogFor(user, 'Rotavirus')
    const dateInput = dialog.querySelector('input[name="administered_date"]') as HTMLInputElement
    fireEvent.change(dateInput, { target: { value: '2026-11-01' } })

    await user.click(within(dialog).getByRole('button', { name: /receive new lot/i }))
    const receive = within(dialog).getByRole('form', { name: /receive vaccine lot/i })
    await user.type(within(receive).getByLabelText(/batch number/i), 'R-NEW')
    await user.type(within(receive).getByLabelText(/expiry date/i), '2099-03-31')
    await user.type(within(receive).getByLabelText(/doses/i), '10')
    received = true
    await user.click(within(receive).getByRole('button', { name: /^receive$/i }))

    const post = calls.find(c => c.method === 'POST' && c.url === '/api/vaccine-lots')
    expect(post?.body).toMatchObject({ vaccine_id: 'v1', batch_number: 'R-NEW' })

    await vi.waitFor(() => expect(within(dialog).getByLabelText(/^batch number$/i)).toHaveValue('R-NEW'))
    expect(within(dialog).queryByRole('form', { name: /receive vaccine lot/i })).not.toBeInTheDocument()
    expect(dateInput).toHaveValue('2026-11-01')
  })

  it('will not submit a practice vaccination until a lot is chosen', async () => {
    const calls = mockFetch()
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const dialog = await openRecordDialogFor(user, 'Rotavirus')
    expect(within(dialog).getByRole('button', { name: /^record vaccination$/i })).toBeDisabled()
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)

    await new Promise(r => setTimeout(r, 20))
    expect(calls.some(c => c.method === 'POST')).toBe(false)
  })
})

describe('VaccinationsTab — Add by Age Group draws from Vaccine Lots', () => {
  async function openBatchFor6Weeks(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: /add by age group/i }))
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: '6 Weeks' }))
    await screen.findByText('Rotavirus')
  }

  it('requires a lot on every practice row before saving, and sends each lot id', async () => {
    const calls = mockFetch()
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })
    await openBatchFor6Weeks(user)

    const save = screen.getByRole('button', { name: /save all/i })
    expect(save).toBeDisabled()

    await user.click(screen.getByRole('combobox', { name: /vaccine lot for rotavirus/i }))
    expect(await screen.findByRole('option', { name: /R-EXP/ })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('option', { name: /R-GOOD/ }))
    expect(save).toBeDisabled()

    await user.click(screen.getByRole('combobox', { name: /vaccine lot for dtap/i }))
    await user.click(await screen.findByRole('option', { name: /D-GOOD/ }))
    expect(save).toBeEnabled()

    await user.click(save)
    const posts = await vi.waitFor(() => {
      const p = calls.filter(c => c.method === 'POST' && c.url.endsWith('/vaccinations'))
      expect(p.length).toBe(2)
      return p
    })
    const byName = Object.fromEntries(posts.map(p => [(p.body as { vaccine_name: string }).vaccine_name, p.body]))
    expect(byName.Rotavirus).toMatchObject({ vaccine_lot_id: 'l-rgood', batch_number: 'R-GOOD', expiry_date: '2099-12-31' })
    expect(byName.DTaP).toMatchObject({ vaccine_lot_id: 'l-dgood' })
  })

  it('does not need a lot on a row marked third-party', async () => {
    const calls = mockFetch()
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })
    await openBatchFor6Weeks(user)

    await user.click(screen.getByRole('button', { name: /remove dtap/i }))
    const row = screen.getByText('Rotavirus').closest('[data-testid="batch-row"]') as HTMLElement
    await user.click(within(row).getByLabelText(/administered by third party/i))
    expect(within(row).queryByRole('combobox', { name: /vaccine lot/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /save all/i }))
    const post = await vi.waitFor(() => {
      const c = calls.find(c => c.method === 'POST' && c.url.endsWith('/vaccinations'))
      if (!c) throw new Error('no POST yet')
      return c
    })
    expect(post.body).toMatchObject({ administered_by_third_party: true, vaccine_lot_id: null })
  })
})

describe('VaccinationsTab — editing a Vaccination', () => {
  function record(o: Partial<{ id: string; vaccine_lot_id: string | null; batch_number: string | null; expiry_date: string | null }>) {
    return {
      id: 'rec-1', patient_id: PATIENT_ID, questionnaire_id: null, vaccine_id: 'v1', vaccine_name: 'Rotavirus',
      age_group_label: '6 Weeks', administered_date: '2026-12-01', batch_number: 'R-GOOD', expiry_date: '2099-12-31',
      site: 'Oral', nappi_code: 'NAPPI1', price_cents: 50000, administered_by_third_party: false,
      third_party_notes: null, vaccine_lot_id: 'l-rgood', ocr_imported: false, created_at: '2026-12-01T00:00:00Z',
      ...o,
    }
  }

  async function openEdit(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByTitle('Edit'))
    return screen.findByRole('dialog')
  }

  it('pre-selects the current lot and sends the new lot when it is changed', async () => {
    const SECOND = lot({ id: 'l-r2', vaccine_id: 'v1', batch_number: 'R-SECOND', expiry_date: '2099-08-31', remaining_quantity: 3 })
    const calls = mockFetch({ records: [record({})], lots: () => [...LOTS, SECOND] })
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const dialog = await openEdit(user)
    expect(within(dialog).getByRole('combobox', { name: /vaccine lot/i })).toHaveTextContent('R-GOOD')

    await user.click(within(dialog).getByRole('combobox', { name: /vaccine lot/i }))
    await user.click(await screen.findByRole('option', { name: /R-SECOND/ }))
    expect(within(dialog).getByLabelText(/batch number/i)).toHaveValue('R-SECOND')

    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)
    const put = await vi.waitFor(() => {
      const c = calls.find(c => c.method === 'PUT')
      if (!c) throw new Error('no PUT yet')
      return c
    })
    expect(put.body).toMatchObject({ recordId: 'rec-1', vaccine_lot_id: 'l-r2' })
  })

  it('lets a legacy practice record with no lot be edited without choosing one', async () => {
    const calls = mockFetch({ records: [record({ vaccine_lot_id: null, batch_number: 'OLD-1', expiry_date: null })] })
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const dialog = await openEdit(user)
    expect(within(dialog).getByRole('button', { name: /save changes/i })).toBeEnabled()

    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement)
    const put = await vi.waitFor(() => {
      const c = calls.find(c => c.method === 'PUT')
      if (!c) throw new Error('no PUT yet')
      return c
    })
    expect(put.body).toMatchObject({ recordId: 'rec-1', batch_number: 'OLD-1' })
    expect(put.body).not.toHaveProperty('vaccine_lot_id')
  })
})

describe('VaccinationsTab — deleting a billed Vaccination', () => {
  it("shows the server's reason when deletion is refused", async () => {
    const rec = {
      id: 'rec-9', patient_id: PATIENT_ID, questionnaire_id: null, vaccine_id: 'v1', vaccine_name: 'Rotavirus',
      age_group_label: '6 Weeks', administered_date: '2026-12-01', batch_number: 'R-GOOD', expiry_date: '2099-12-31',
      site: null, nappi_code: null, price_cents: null, administered_by_third_party: false, third_party_notes: null,
      vaccine_lot_id: 'l-rgood', ocr_imported: false, created_at: '2026-12-01T00:00:00Z',
    }
    mockFetch({ records: [rec] })
    const realFetch = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        return { ok: false, status: 409, json: () => Promise.resolve({ error: 'Vaccination is on an invoice and cannot be deleted' }) }
      }
      return realFetch(url, init)
    }))
    vi.stubGlobal('confirm', vi.fn(() => true)) // happy-dom has no window.confirm
    const user = userEvent.setup()
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    await user.click(await screen.findByTitle('Delete'))

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Vaccination is on an invoice and cannot be deleted'))
  })
})

describe('VaccinationsTab — billing status', () => {
  const rec = (o: Record<string, unknown>) => ({
    patient_id: PATIENT_ID, vaccine_id: null, age_group_label: '6 Weeks', administered_date: '2026-05-01',
    batch_number: null, expiry_date: null, site: null, nappi_code: null, price_cents: null,
    administered_by_third_party: false, third_party_notes: null, vaccine_lot_id: null, ocr_imported: false,
    created_at: '2026-05-01T00:00:00Z', invoice_id: null, ...o,
  })
  const BILLED = rec({ id: 'r1', vaccine_name: 'DTaP', invoice_id: 'inv-1' })
  const UNBILLED = rec({ id: 'r2', vaccine_name: 'Rotavirus' })
  const THIRD_PARTY = rec({ id: 'r3', vaccine_name: 'Hexaxim', administered_by_third_party: true })

  const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement

  it('links a billed vaccination to its invoice', async () => {
    mockFetch({ records: [BILLED, UNBILLED] })
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })
    await screen.findByText('DTaP')

    expect(within(rowOf('DTaP')).getByRole('link', { name: /billed/i })).toHaveAttribute('href', '/invoices/inv-1')
  })

  it('marks an unbilled practice vaccination as unbilled', async () => {
    mockFetch({ records: [BILLED, UNBILLED] })
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })
    await screen.findByText('Rotavirus')

    expect(within(rowOf('Rotavirus')).getByText('Unbilled')).toBeInTheDocument()
  })

  it('shows no billing status for a third-party administration', async () => {
    mockFetch({ records: [THIRD_PARTY] })
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })
    await screen.findByText('Hexaxim')

    expect(within(rowOf('Hexaxim')).queryByText('Unbilled')).not.toBeInTheDocument()
    expect(within(rowOf('Hexaxim')).queryByText(/^billed$/i)).not.toBeInTheDocument()
  })

  it('offers a one-click invoice for the unbilled vaccinations', async () => {
    mockFetch({ records: [BILLED, UNBILLED] })
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })

    const link = await screen.findByRole('link', { name: /create invoice from unbilled vaccines/i })
    expect(link).toHaveAttribute('href', `/invoices/new?patient=${PATIENT_ID}&billUnbilled=1`)
  })

  it('hides the shortcut when nothing is unbilled', async () => {
    mockFetch({ records: [BILLED, THIRD_PARTY] })
    render(<VaccinationsTab patientId={PATIENT_ID} />, { wrapper: wrapper() })
    await screen.findByText('DTaP')

    expect(screen.queryByRole('link', { name: /create invoice from unbilled vaccines/i })).not.toBeInTheDocument()
  })
})
