import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { InvoiceBuilder } from '@/components/invoices/InvoiceForm'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('next/dynamic', () => ({
  default: () => () => null,
}))

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(data) })
}

function makeFetchMock(codes: unknown[] = []) {
  return vi.fn().mockImplementation((url: string) => {
    if (url.includes('/api/procedure-codes')) return jsonResponse({ codes })
    if (url.includes('/api/vaccines')) return jsonResponse({ vaccines: [] })
    if (url.includes('/api/parents')) return jsonResponse({ parents: [] })
    return jsonResponse({})
  })
}

function renderBuilder(props: React.ComponentProps<typeof InvoiceBuilder> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <InvoiceBuilder {...props} />
    </QueryClientProvider>
  )
}

describe('InvoiceBuilder — service line price', () => {
  beforeEach(() => {
    global.fetch = makeFetchMock() as typeof global.fetch
  })

  it('service line price is an editable number input, not static text', async () => {
    const user = userEvent.setup()
    renderBuilder()

    const [addService] = screen.getAllByRole('button', { name: /^add$/i })
    await user.click(addService)

    // Must be input[type=number] (spinbutton role), not a <p>
    expect(screen.getByRole('spinbutton')).toBeInTheDocument()
  })

  it('editing service line price updates grand total immediately', async () => {
    const user = userEvent.setup()
    renderBuilder()

    const [addService] = screen.getAllByRole('button', { name: /^add$/i })
    await user.click(addService)

    const priceInput = screen.getByRole('spinbutton')
    await user.clear(priceInput)
    await user.type(priceInput, '100')

    // Grand total must reflect R 100.00
    expect(screen.getAllByText('R 100.00').length).toBeGreaterThanOrEqual(1)
  })

  it('typing a multi-digit price is not garbled by toFixed reformatting', async () => {
    const user = userEvent.setup()
    renderBuilder()

    const [addService] = screen.getAllByRole('button', { name: /^add$/i })
    await user.click(addService)

    const priceInput = screen.getByRole('spinbutton')
    // Simulate what a user does: select-all then type a new value
    await user.tripleClick(priceInput)
    await user.type(priceInput, '350')

    // If toFixed(2) re-formats after every keypress, the cursor is pushed to
    // the end of "X.00" and subsequent digits append there, mangling the value.
    // The correct result is R 350.00, not something like R 3.50 or R 3 501.00.
    expect(screen.getAllByText('R 350.00').length).toBeGreaterThanOrEqual(1)
  })
})

describe('InvoiceBuilder — service code dropdown', () => {
  it('lists every procedure code regardless of category', async () => {
    const user = userEvent.setup()
    const codes = [
      { code: '88005', description: 'Consultation 5-15 min', price_cents: 12270, category: 'consultation' },
      { code: '88020', description: 'Specimen Collection', price_cents: 5000, category: 'Consult Add on' },
      { code: '88454', description: 'Vaccine supply (Sec 22A permit)', price_cents: 3000, category: 'vaccine' },
    ]
    global.fetch = makeFetchMock(codes) as typeof global.fetch
    renderBuilder()

    const [addService] = await screen.findAllByRole('button', { name: /^add$/i })
    await user.click(addService)

    const comboboxes = screen.getAllByRole('combobox')
    const codeSelect = comboboxes.find(el => el.textContent?.includes(codes[0].code))
    if (!codeSelect) throw new Error('No enabled combobox found for the service code select')
    await user.click(codeSelect)

    for (const c of codes) {
      expect(await screen.findByRole('option', { name: new RegExp(c.code) })).toBeInTheDocument()
    }
  })
})

// ── Parent-scoped invoices (ADR-0001) ─────────────────────────────────────────

const PARENT = { id: 'parent-1', client_name: 'Jane Smith', medical_aid_name: null, medical_aid_number: null, main_member_name: null, main_member_id: null }
const AVA = { id: 'patient-ava', parent_id: 'parent-1', baby_name: 'Ava', baby_dob: '2025-01-01' }
const BEN = { id: 'patient-ben', parent_id: 'parent-1', baby_name: 'Ben', baby_dob: '2023-06-01' }
const CONSULT = { code: '88005', description: 'Consultation', price_cents: 30000, category: 'consultation' }

/** Fetch mock for the parent-scoped builder; records invoice POST bodies. */
function makeParentFetch(opts: { patients?: unknown[]; unbilled?: unknown[] } = {}) {
  const posts: Record<string, unknown>[] = []
  const puts: { url: string; body: Record<string, unknown> }[] = []
  const fn = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      puts.push({ url, body: JSON.parse(init.body as string) })
      return jsonResponse({ invoice: { id: 'inv-9', invoice_number: 'INV-009' } })
    }
    if (init?.method === 'POST' && url === '/api/invoices') {
      posts.push(JSON.parse(init.body as string))
      return jsonResponse({ invoice: { id: 'inv-1', invoice_number: 'INV-001' } })
    }
    if (url.includes('/unbilled-vaccinations')) return jsonResponse({ vaccinations: opts.unbilled ?? [] })
    if (url.includes('/api/procedure-codes')) return jsonResponse({ codes: [CONSULT] })
    if (url.includes('/api/vaccines')) return jsonResponse({ vaccines: [] })
    if (url.includes('/api/patients')) return jsonResponse({ patients: opts.patients ?? [] })
    if (url.includes('/api/parents')) return jsonResponse({ parents: [PARENT] })
    return jsonResponse({})
  })
  global.fetch = fn as typeof global.fetch
  return { fn, posts, puts }
}

describe('InvoiceBuilder — zero-patient invoice', () => {
  it('saves an invoice for a parent with no patient selected', async () => {
    const user = userEvent.setup()
    const { posts } = makeParentFetch()
    renderBuilder({ preselectedParentId: PARENT.id })

    await screen.findByText('Jane Smith')
    const [addService] = await screen.findAllByRole('button', { name: /^add$/i })
    await user.click(addService)
    await user.click(screen.getByRole('button', { name: /save invoice/i }))

    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].parent_id).toBe(PARENT.id)
    expect(posts[0].patient_id ?? null).toBeNull()
    expect(posts[0].patient_name).toBe('Jane Smith')
  })
})

describe('InvoiceBuilder — per-line patient attribution', () => {
  it('attributes each line to the patient chosen for it', async () => {
    const user = userEvent.setup()
    const { posts } = makeParentFetch({ patients: [AVA, BEN] })
    renderBuilder({ preselectedParentId: PARENT.id })

    const [addService] = await screen.findAllByRole('button', { name: /^add$/i })
    await user.click(addService)
    await user.click(addService)

    const [firstLine, secondLine] = await screen.findAllByRole('combobox', { name: /patient for service line/i })
    await user.click(firstLine)
    await user.click(await screen.findByRole('option', { name: 'Ava' }))
    await user.click(secondLine)
    await user.click(await screen.findByRole('option', { name: 'Ben' }))

    await user.click(screen.getByRole('button', { name: /save invoice/i }))

    await vi.waitFor(() => expect(posts).toHaveLength(1))
    const lines = posts[0].service_lines as { patient_id: string | null }[]
    expect(lines.map(l => l.patient_id)).toEqual([AVA.id, BEN.id])
  })

  it('saves a multi-patient invoice under the parent, with no single header patient', async () => {
    const user = userEvent.setup()
    const { posts } = makeParentFetch({ patients: [AVA, BEN] })
    renderBuilder({ preselectedParentId: PARENT.id })

    const [addService] = await screen.findAllByRole('button', { name: /^add$/i })
    await user.click(addService)
    await user.click(addService)
    const [first, second] = await screen.findAllByRole('combobox', { name: /patient for service line/i })
    await user.click(first)
    await user.click(await screen.findByRole('option', { name: 'Ava' }))
    await user.click(second)
    await user.click(await screen.findByRole('option', { name: 'Ben' }))
    await user.click(screen.getByRole('button', { name: /save invoice/i }))

    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].patient_id ?? null).toBeNull()
    expect(posts[0].patient_name).toBe('Jane Smith')
  })

  it('saves a single-patient invoice under that patient', async () => {
    const user = userEvent.setup()
    const { posts } = makeParentFetch({ patients: [AVA, BEN] })
    renderBuilder({ preselectedParentId: PARENT.id })

    const [addService] = await screen.findAllByRole('button', { name: /^add$/i })
    await user.click(addService)
    await user.click(await screen.findByRole('combobox', { name: /patient for service line/i }))
    await user.click(await screen.findByRole('option', { name: 'Ben' }))
    await user.click(screen.getByRole('button', { name: /save invoice/i }))

    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].patient_id).toBe(BEN.id)
    expect(posts[0].patient_name).toBe('Ben')
    expect(posts[0].patient_dob).toBe(BEN.baby_dob)
  })

  it('offers no patient selector when the parent has no patients', async () => {
    const user = userEvent.setup()
    makeParentFetch({ patients: [] })
    renderBuilder({ preselectedParentId: PARENT.id })

    const [addService] = await screen.findAllByRole('button', { name: /^add$/i })
    await user.click(addService)

    expect(screen.queryByRole('combobox', { name: /patient for service line/i })).not.toBeInTheDocument()
  })
})

describe('InvoiceBuilder — unbilled vaccinations', () => {
  const MMR = { id: 'vax-1', patient_id: AVA.id, patient_name: 'Ava', vaccine_name: 'MMR', administered_date: '2026-05-01', price_cents: 90000, nappi_code: '123', administered_by_third_party: false }
  const HEXAXIM = { id: 'vax-2', patient_id: BEN.id, patient_name: 'Ben', vaccine_name: 'Hexaxim', administered_date: '2026-05-02', price_cents: 150000, nappi_code: null, administered_by_third_party: false }

  it('lists the parent\'s unbilled vaccinations tagged by patient', async () => {
    makeParentFetch({ patients: [AVA, BEN], unbilled: [MMR, HEXAXIM] })
    renderBuilder({ preselectedParentId: PARENT.id })

    expect(await screen.findByRole('button', { name: /bill mmr for ava/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /bill hexaxim for ben/i })).toBeInTheDocument()
  })

  it('bills a vaccination onto the invoice, linked to its source record and patient', async () => {
    const user = userEvent.setup()
    const { posts } = makeParentFetch({ patients: [AVA, BEN], unbilled: [MMR, HEXAXIM] })
    renderBuilder({ preselectedParentId: PARENT.id })

    await user.click(await screen.findByRole('button', { name: /bill mmr for ava/i }))

    // No longer offered once on the invoice
    expect(screen.queryByRole('button', { name: /bill mmr for ava/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /save invoice/i }))
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].vaccine_lines).toEqual([
      expect.objectContaining({
        vaccination_record_id: MMR.id,
        patient_id: AVA.id,
        vaccine_name: 'MMR',
        unit_price_cents: 90000,
        vaccine_date: '2026-05-01',
      }),
    ])
    expect(posts[0].grand_total_cents).toBe(90000)
  })

  it('releases a vaccination back to unbilled when its line is removed', async () => {
    const user = userEvent.setup()
    makeParentFetch({ patients: [AVA, BEN], unbilled: [MMR] })
    renderBuilder({ preselectedParentId: PARENT.id })

    await user.click(await screen.findByRole('button', { name: /bill mmr for ava/i }))
    await user.click(screen.getByRole('button', { name: /remove vaccine line/i }))

    expect(await screen.findByRole('button', { name: /bill mmr for ava/i })).toBeInTheDocument()
  })

  it('pre-bills the chosen patient\'s unbilled vaccinations when opened from the chart shortcut', async () => {
    const { posts } = makeParentFetch({ patients: [AVA, BEN], unbilled: [MMR, HEXAXIM] })
    const user = userEvent.setup()
    renderBuilder({ preselectedParentId: PARENT.id, billUnbilledForPatientId: AVA.id })

    // Ava's MMR is already on the invoice; Ben's Hexaxim is still on offer
    expect(await screen.findByRole('button', { name: /bill hexaxim for ben/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /bill mmr for ava/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /save invoice/i }))
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].vaccine_lines).toEqual([expect.objectContaining({ vaccination_record_id: MMR.id })])
  })

  it('does not re-add a pre-billed vaccination after the user removes it', async () => {
    const user = userEvent.setup()
    makeParentFetch({ patients: [AVA], unbilled: [MMR] })
    renderBuilder({ preselectedParentId: PARENT.id, billUnbilledForPatientId: AVA.id })

    await user.click(await screen.findByRole('button', { name: /remove vaccine line/i }))

    expect(await screen.findByRole('button', { name: /bill mmr for ava/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove vaccine line/i })).not.toBeInTheDocument()
  })

  it('still allows a manual non-stock vaccine line with no vaccination record', async () => {
    const user = userEvent.setup()
    const { posts } = makeParentFetch({ patients: [AVA], unbilled: [MMR] })
    renderBuilder({ preselectedParentId: PARENT.id })

    const [, addVaccine] = await screen.findAllByRole('button', { name: /^add$/i })
    await user.click(addVaccine)
    await user.click(screen.getByRole('button', { name: /save invoice/i }))

    await vi.waitFor(() => expect(posts).toHaveLength(1))
    const [line] = posts[0].vaccine_lines as Record<string, unknown>[]
    expect(line.vaccination_record_id ?? null).toBeNull()
  })
})

describe('InvoiceBuilder — editing a draft', () => {
  const DRAFT = {
    id: 'inv-9',
    parent_id: PARENT.id,
    patient_id: AVA.id,
    invoice_date: '2026-05-28',
    status: 'draft',
    service_lines: [
      { id: 's1', invoice_id: 'inv-9', patient_id: AVA.id, patient_name: 'Ava', service_date: '2026-05-28', description: 'Consult', icd10_code: null, procedure_code: '88005', unit_price_cents: 30000, quantity: 1, total_cents: 30000, sort_order: 0 },
    ],
    vaccine_lines: [
      { id: 'v1', invoice_id: 'inv-9', patient_id: AVA.id, patient_name: 'Ava', vaccination_record_id: 'vax-1', vaccine_date: '2026-05-01', tariff_code: '88454', vaccine_name: 'MMR', icd10_code: null, nappi_code: '123', unit_price_cents: 90000, quantity: 1, total_cents: 90000, sort_order: 0 },
    ],
  } as unknown as React.ComponentProps<typeof InvoiceBuilder>['invoice']

  it('loads the draft\'s lines and saves them back with PUT, not as a new invoice', async () => {
    const user = userEvent.setup()
    const { posts, puts } = makeParentFetch({ patients: [AVA] })
    renderBuilder({ invoice: DRAFT })

    expect(await screen.findByDisplayValue('Consult')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    await vi.waitFor(() => expect(puts).toHaveLength(1))
    expect(posts).toHaveLength(0)
    expect(puts[0].url).toBe('/api/invoices/inv-9')
    expect(puts[0].body).toMatchObject({
      invoice_date: '2026-05-28',
      patient_id: AVA.id,
      patient_name: 'Ava',
      service_lines: [expect.objectContaining({ description: 'Consult', patient_id: AVA.id })],
      vaccine_lines: [expect.objectContaining({ vaccination_record_id: 'vax-1', patient_id: AVA.id })],
    })
  })

  it('releases a removed vaccination back to unbilled and drops its line on save', async () => {
    const user = userEvent.setup()
    const { puts } = makeParentFetch({ patients: [AVA], unbilled: [] })
    renderBuilder({ invoice: DRAFT })

    await user.click(await screen.findByRole('button', { name: /remove vaccine line/i }))

    expect(await screen.findByRole('button', { name: /bill mmr for ava/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await vi.waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0].body.vaccine_lines).toEqual([])
  })

  it('does not let the parent be changed on an existing invoice', async () => {
    makeParentFetch({ patients: [AVA] })
    renderBuilder({ invoice: DRAFT })

    expect((await screen.findByText('Jane Smith')).closest('button')).toBeDisabled()
  })
})
