import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { EmailTemplatesManager } from './EmailTemplatesManager'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const INVOICE_T = { id: 't1', name: 'Invoice', category: 'invoice', is_default: true, subject_template: 'Invoice {{invoice_number}}', body_template: 'Dear {{parent_name}}' }
const RECEIPT_T = { id: 't2', name: 'Payment receipt', category: 'invoice', is_default: false, subject_template: 'Receipt', body_template: 'Thanks' }
const APPT_T = { id: 't3', name: 'Appointment confirmation', category: 'appointment', is_default: true, subject_template: 'Appointment {{appointment_date}}', body_template: 'See you' }

type Call = { url: string; method: string; body?: unknown }
function mockApi() {
  const calls: Call[] = []
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : undefined })
    const json = method === 'GET' ? { templates: [INVOICE_T, RECEIPT_T, APPT_T] } : { template: INVOICE_T, success: true }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(json) })
  }) as typeof global.fetch
  return calls
}
function renderManager() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><EmailTemplatesManager /></QueryClientProvider>)
}
const row = (name: string) => screen.getByRole('listitem', { name })

beforeEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals() })

describe('EmailTemplatesManager', () => {
  it('lists templates by category and marks each category default', async () => {
    mockApi()
    renderManager()

    expect(await screen.findByText('Payment receipt')).toBeInTheDocument()
    expect(within(row('Invoice')).getByText('Default')).toBeInTheDocument()
    expect(within(row('Payment receipt')).queryByText('Default')).not.toBeInTheDocument()
    expect(screen.getByText('Appointment confirmation')).toBeInTheDocument()
  })

  it('creates a template, inserting clickable variable chips at the cursor', async () => {
    const user = userEvent.setup()
    const calls = mockApi()
    renderManager()
    await screen.findByText('Payment receipt')

    await user.click(screen.getByRole('button', { name: /new template/i }))
    await user.type(screen.getByLabelText('Name'), 'Follow-up')
    await user.type(screen.getByLabelText('Subject'), 'Hello')
    await user.type(screen.getByLabelText('Message'), 'Dear ')
    await user.click(screen.getByRole('button', { name: 'parent_name' }))
    await user.click(screen.getByRole('button', { name: /save template/i }))

    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: '/api/email-templates', method: 'POST',
      body: { name: 'Follow-up', category: 'general', subject_template: 'Hello', body_template: 'Dear {{parent_name}}' },
    })))
  })

  it('offers only POPIA-safe variable chips for appointment templates', async () => {
    const user = userEvent.setup()
    mockApi()
    renderManager()
    await screen.findByText('Payment receipt')
    await user.click(screen.getByRole('button', { name: /new template/i }))

    await user.selectOptions(screen.getByLabelText('Category'), 'appointment')

    expect(screen.getByRole('button', { name: 'appointment_time' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'invoice_total' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'invoice_number' })).not.toBeInTheDocument()
  })

  it('edits an existing template', async () => {
    const user = userEvent.setup()
    const calls = mockApi()
    renderManager()
    await screen.findByText('Payment receipt')

    await user.click(within(row('Payment receipt')).getByRole('button', { name: /edit/i }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Receipt v2')
    await user.click(screen.getByRole('button', { name: /save template/i }))

    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: '/api/email-templates/t2', method: 'PATCH', body: expect.objectContaining({ name: 'Receipt v2' }),
    })))
  })

  it('duplicates, designates a default, and deletes after confirmation', async () => {
    const user = userEvent.setup()
    const calls = mockApi()
    vi.stubGlobal('confirm', vi.fn(() => true))
    renderManager()
    await screen.findByText('Payment receipt')

    await user.click(within(row('Payment receipt')).getByRole('button', { name: /duplicate/i }))
    await user.click(within(row('Payment receipt')).getByRole('button', { name: /make default/i }))
    await user.click(within(row('Payment receipt')).getByRole('button', { name: /delete/i }))

    await vi.waitFor(() => {
      expect(calls).toContainEqual(expect.objectContaining({ url: '/api/email-templates/t2/duplicate', method: 'POST' }))
      expect(calls).toContainEqual(expect.objectContaining({ url: '/api/email-templates/t2', method: 'PATCH', body: { is_default: true } }))
      expect(calls).toContainEqual(expect.objectContaining({ url: '/api/email-templates/t2', method: 'DELETE' }))
    })
  })

  it('does not delete when the confirmation is declined', async () => {
    const user = userEvent.setup()
    const calls = mockApi()
    vi.stubGlobal('confirm', vi.fn(() => false))
    renderManager()
    await screen.findByText('Payment receipt')

    await user.click(within(row('Payment receipt')).getByRole('button', { name: /delete/i }))

    expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(0)
  })
})
