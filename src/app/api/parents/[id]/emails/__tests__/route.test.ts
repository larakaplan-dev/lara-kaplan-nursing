import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))
vi.mock('@/lib/invoicePdf', () => ({ renderInvoicePdf: vi.fn() }))
vi.mock('@/lib/graph/client', async orig => ({ ...(await orig<typeof import('@/lib/graph/client')>()), sendMail: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { renderInvoicePdf } from '@/lib/invoicePdf'
import { sendMail, GraphReconnectRequired } from '@/lib/graph/client'
import { POST } from '../route'

const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const INVOICE_ID = '33333333-3333-4333-8333-333333333333'
const EMAIL_ID = '66666666-6666-4666-8666-666666666666'

const PDF = {
  buffer: Buffer.from('%PDF-1.7 test'), filename: 'invoice-INV-1-Jane.pdf',
  invoice: { id: INVOICE_ID, parent_id: PARENT_ID, invoice_number: 'INV-1', status: 'draft' },
}

function setup(parent: unknown = { id: PARENT_ID, client_name: 'Jane Smith', email: 'jane@example.com' }) {
  const chains = {
    parents: makeChain({ data: parent, error: null }),
    invoices: makeChain({ data: { id: INVOICE_ID }, error: null }),
    sent_emails: makeChain({ data: { id: EMAIL_ID }, error: null }),
  } as Record<string, ReturnType<typeof makeChain>>
  vi.mocked(createAdminClient).mockReturnValue({ from: vi.fn((t: string) => chains[t]) } as never)
  return chains
}

const ctx = (id = PARENT_ID) => ({ params: Promise.resolve({ id }) })
const post = (body: unknown) => new NextRequest(new URL(`http://localhost/api/parents/${PARENT_ID}/emails`), {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
const BODY = { invoice_id: INVOICE_ID, subject: 'Invoice INV-1', body: 'Dear Jane, please find your invoice.' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(renderInvoicePdf).mockResolvedValue(PDF as never)
  vi.mocked(sendMail).mockResolvedValue(undefined)
})

describe('POST /api/parents/[id]/emails', () => {
  it('sends the invoice PDF to the parent, logs it, moves a draft to sent, and audits', async () => {
    const chains = setup()

    const res = await POST(post(BODY), ctx())

    expect(res.status).toBe(201)
    expect(sendMail).toHaveBeenCalledWith({
      to: 'jane@example.com', subject: 'Invoice INV-1', body: BODY.body,
      attachment: { filename: PDF.filename, contentType: 'application/pdf', content: PDF.buffer },
    })
    expect(chains.sent_emails.insert).toHaveBeenCalledWith(expect.objectContaining({
      parent_id: PARENT_ID, invoice_id: INVOICE_ID, recipient_email: 'jane@example.com',
      subject: 'Invoice INV-1', body_text: BODY.body, attachment_filename: PDF.filename, status: 'sent',
    }))
    expect(JSON.stringify((chains.sent_emails.insert as ReturnType<typeof vi.fn>).mock.calls[0][0])).not.toContain('%PDF')
    expect(chains.invoices.update).toHaveBeenCalledWith({ status: 'sent' })
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'sent_emails', EMAIL_ID, expect.stringContaining('jane@example.com'))
  })

  it('leaves a Paid invoice as Paid', async () => {
    const chains = setup()
    vi.mocked(renderInvoicePdf).mockResolvedValue({ ...PDF, invoice: { ...PDF.invoice, status: 'paid' } } as never)

    expect((await POST(post(BODY), ctx())).status).toBe(201)

    expect(sendMail).toHaveBeenCalled()
    expect(chains.invoices.update).not.toHaveBeenCalled()
  })

  it('sends a plain email without attachment when no invoice is linked', async () => {
    setup()
    await POST(post({ subject: 'Hello', body: 'Hi' }), ctx())
    expect(renderInvoicePdf).not.toHaveBeenCalled()
    expect(sendMail).toHaveBeenCalledWith({ to: 'jane@example.com', subject: 'Hello', body: 'Hi', attachment: undefined })
  })

  it('returns 422 NO_EMAIL and sends nothing when the parent has no email on file', async () => {
    setup({ id: PARENT_ID, client_name: 'Jane Smith', email: null })
    const res = await POST(post(BODY), ctx())
    expect(res.status).toBe(422)
    expect((await res.json()).code).toBe('NO_EMAIL')
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('rejects an invoice that belongs to another parent', async () => {
    setup()
    vi.mocked(renderInvoicePdf).mockResolvedValue({ ...PDF, invoice: { ...PDF.invoice, parent_id: '99999999-9999-4999-8999-999999999999' } } as never)
    expect((await POST(post(BODY), ctx())).status).toBe(422)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('logs a failed send, keeps the draft, and asks to reconnect when Outlook has expired', async () => {
    const chains = setup()
    vi.mocked(sendMail).mockRejectedValue(new GraphReconnectRequired())

    const res = await POST(post(BODY), ctx())

    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('RECONNECT_REQUIRED')
    expect(chains.sent_emails.insert).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }))
    expect(chains.invoices.update).not.toHaveBeenCalled()
  })

  it('rejects a missing subject or a non-UUID parent id', async () => {
    setup()
    expect((await POST(post({ body: 'x' }), ctx())).status).toBe(400)
    expect((await POST(post(BODY), ctx('abc'))).status).toBe(400)
  })
})
