import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { EmailComposerDialog } from './EmailComposerDialog'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const INVOICE = { id: '33333333-3333-4333-8333-333333333333', invoice_number: 'INV-1', status: 'draft', patient_name: 'Mia Smith', grand_total_cents: 45000 }
const APPOINTMENT = { id: '44444444-4444-4444-8444-444444444444', starts_at: '2026-12-28T08:00:00.000Z' }

const T_INVOICE = { id: 't-inv', name: 'Invoice', category: 'invoice', is_default: true,
  subject_template: 'Invoice {{invoice_number}} from {{practice_name}}',
  body_template: 'Dear {{parent_name}}, invoice {{invoice_number}} for {{invoice_total}}.' }
const T_RECEIPT = { id: 't-rec', name: 'Payment receipt', category: 'invoice', is_default: false,
  subject_template: 'Receipt for {{invoice_number}}', body_template: 'Thanks {{parent_name}}.' }
const T_APPT = { id: 't-appt', name: 'Appointment confirmation', category: 'appointment', is_default: true,
  subject_template: 'Appointment on {{appointment_date}}',
  body_template: 'Dear {{parent_name}}, {{appointment_date}} at {{appointment_time}}, {{practice_address}}.' }
const T_BROKEN = { id: 't-bad', name: 'Broken', category: 'invoice', is_default: false,
  subject_template: 'Hello', body_template: 'Your code is {{mystery_value}}' }

type Call = { url: string; method: string; body?: unknown }
function mockApi(templates: unknown[]) {
  const calls: Call[] = []
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : undefined })
    const json = url.startsWith('/api/email-templates') ? { templates }
      : method === 'GET' ? { parent: { id: PARENT_ID, client_name: 'Jane Smith', email: 'jane@example.com' } }
      : { email: { id: 'e1' } }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(json) })
  }) as typeof global.fetch
  return calls
}

function renderComposer(props: { invoice?: typeof INVOICE; appointment?: typeof APPOINTMENT }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <EmailComposerDialog open parentId={PARENT_ID} onClose={vi.fn()} {...props} />
    </QueryClientProvider>,
  )
}

beforeEach(() => vi.clearAllMocks())

describe('EmailComposerDialog — templates', () => {
  it('pre-fills from the default template for an invoice, resolving placeholders from the parent and invoice', async () => {
    const calls = mockApi([T_INVOICE, T_RECEIPT])
    renderComposer({ invoice: INVOICE })

    await vi.waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Invoice INV-1 from Lara Kaplan, Reg. Nurse & Midwife'))
    expect(screen.getByLabelText('Message')).toHaveValue('Dear Jane Smith, invoice INV-1 for R 450.00.')
    expect(calls.map(c => c.url)).toContain('/api/email-templates?category=invoice')
  })

  it('re-resolves the preview when another template is chosen, and records the template when sent', async () => {
    const user = userEvent.setup()
    const calls = mockApi([T_INVOICE, T_RECEIPT])
    renderComposer({ invoice: INVOICE })
    await screen.findByLabelText('Template')

    await user.selectOptions(screen.getByLabelText('Template'), 'Payment receipt')
    expect(screen.getByLabelText('Subject')).toHaveValue('Receipt for INV-1')
    expect(screen.getByLabelText('Message')).toHaveValue('Thanks Jane Smith.')

    await user.click(screen.getByRole('button', { name: /send email/i }))
    await vi.waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({
      invoice_id: INVOICE.id, template_id: 't-rec', subject: 'Receipt for INV-1',
    }))
  })

  it('lets the practitioner edit the resolved text before sending', async () => {
    const user = userEvent.setup()
    const calls = mockApi([T_INVOICE])
    renderComposer({ invoice: INVOICE })
    await screen.findByLabelText('Template')

    await user.type(screen.getByLabelText('Message'), ' Many thanks.')
    await user.click(screen.getByRole('button', { name: /send email/i }))

    await vi.waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({
      body: 'Dear Jane Smith, invoice INV-1 for R 450.00. Many thanks.',
    }))
  })

  it('composes an appointment confirmation with only date, time and clinic details, logged against the appointment', async () => {
    const user = userEvent.setup()
    const calls = mockApi([T_APPT])
    renderComposer({ appointment: APPOINTMENT })

    await vi.waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Appointment on Monday 28 December 2026'))
    expect(screen.getByLabelText('Message')).toHaveValue('Dear Jane Smith, Monday 28 December 2026 at 10:00, 96 William Road Norwood.')
    expect(calls.map(c => c.url)).toContain('/api/email-templates?category=appointment')

    await user.click(screen.getByRole('button', { name: /send email/i }))
    await vi.waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toEqual({
      appointment_id: APPOINTMENT.id, template_id: 't-appt',
      subject: 'Appointment on Monday 28 December 2026',
      body: 'Dear Jane Smith, Monday 28 December 2026 at 10:00, 96 William Road Norwood.',
    }))
  })

  it('warns about unresolved placeholders and blocks sending until they are fixed', async () => {
    const user = userEvent.setup()
    mockApi([{ ...T_BROKEN, is_default: true }])
    renderComposer({ invoice: INVOICE })

    expect(await screen.findByText(/fill in or remove before sending.*\{\{mystery_value\}\}/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /send email/i })).toBeDisabled()

    await user.clear(screen.getByLabelText('Message'))
    await user.type(screen.getByLabelText('Message'), 'Fixed text')
    expect(screen.getByRole('button', { name: /send email/i })).toBeEnabled()
  })
})
