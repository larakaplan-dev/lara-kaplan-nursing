import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { EmailComposerDialog } from './EmailComposerDialog'
import { toast } from 'sonner'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const INVOICE_ID = '33333333-3333-4333-8333-333333333333'
const INVOICE = { id: INVOICE_ID, invoice_number: 'INV-1', status: 'draft', patient_name: 'Jane Smith', grand_total_cents: 45000 }

type Call = { url: string; method: string; body?: unknown }
function mockApi(opts: { email?: string | null; sendResponse?: { ok: boolean; status: number; json: unknown } } = {}) {
  const calls: Call[] = []
  const email = 'email' in opts ? opts.email : 'jane@example.com'
  global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : undefined })
    if (method === 'GET') return Promise.resolve({ ok: true, json: () => Promise.resolve({ parent: { id: PARENT_ID, client_name: 'Jane Smith', email } }) })
    if (method === 'PATCH') return Promise.resolve({ ok: true, json: () => Promise.resolve({ parent: { id: PARENT_ID, email: 'new@example.com' } }) })
    const r = opts.sendResponse ?? { ok: true, status: 201, json: { email: { id: 'e1' } } }
    return Promise.resolve({ ok: r.ok, status: r.status, json: () => Promise.resolve(r.json) })
  }) as typeof global.fetch
  return calls
}

function renderComposer(onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <EmailComposerDialog open parentId={PARENT_ID} invoice={INVOICE} onClose={onClose} />
    </QueryClientProvider>,
  )
  return { onClose }
}

beforeEach(() => vi.clearAllMocks())

describe('EmailComposerDialog', () => {
  it('previews recipient, subject, body and attachment, and sends nothing until confirmed', async () => {
    const user = userEvent.setup()
    const calls = mockApi()
    const { onClose } = renderComposer()

    expect(await screen.findByText('jane@example.com')).toBeInTheDocument()
    expect(screen.getByLabelText('Subject')).toHaveValue('Invoice INV-1 from Lara Kaplan')
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toContain('Jane')
    expect(screen.getByText(/invoice-INV-1-Jane-Smith\.pdf/)).toBeInTheDocument()
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: /send email/i }))

    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: `/api/parents/${PARENT_ID}/emails`, method: 'POST',
      body: { invoice_id: INVOICE_ID, subject: 'Invoice INV-1 from Lara Kaplan', body: expect.stringContaining('Jane') },
    })))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toast.success).toHaveBeenCalled()
  })

  it('sends the subject and message as edited in the preview', async () => {
    const user = userEvent.setup()
    const calls = mockApi()
    renderComposer()
    await screen.findByText('jane@example.com')

    await user.clear(screen.getByLabelText('Subject'))
    await user.type(screen.getByLabelText('Subject'), 'Custom subject')
    await user.click(screen.getByRole('button', { name: /send email/i }))

    await vi.waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ subject: 'Custom subject' }))
  })

  it('asks for the email inline when the parent has none, saves it, then allows sending', async () => {
    const user = userEvent.setup()
    const calls = mockApi({ email: null })
    renderComposer()

    expect(await screen.findByLabelText('Parent email')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /send email/i })).toBeDisabled()

    await user.type(screen.getByLabelText('Parent email'), 'new@example.com')
    await user.click(screen.getByRole('button', { name: /save email/i }))

    await vi.waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      url: `/api/parents/${PARENT_ID}`, method: 'PATCH', body: { email: 'new@example.com' },
    })))
    await vi.waitFor(() => expect(screen.getByRole('button', { name: /send email/i })).toBeEnabled())
    expect(screen.getByText('new@example.com')).toBeInTheDocument()
  })

  it('tells the user to reconnect Outlook when the connection has expired', async () => {
    const user = userEvent.setup()
    mockApi({ sendResponse: { ok: false, status: 409, json: { error: 'Outlook connection expired', code: 'RECONNECT_REQUIRED' } } })
    const { onClose } = renderComposer()
    await screen.findByText('jane@example.com')

    await user.click(screen.getByRole('button', { name: /send email/i }))

    expect(await screen.findByText(/reconnect outlook in settings/i)).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
})
